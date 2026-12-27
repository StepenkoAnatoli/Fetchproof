// The guard proxy Chromium renders through (ADR-0118).
//
// ADR-0110 refused a redirect into this machine's network for the keyless fetch and left the
// browser open; ADR-0115 judged the URL asked for, and nothing a page does after it loads.
// Measured 2026-10-01 with Chromium 141 behind a loopback proxy: a page navigating by script
// (`location.href`) and one with `<meta http-equiv="refresh">` both reached the address they
// named, so a proxy that judges every request is the one place all of them pass through.
// Pointing Chromium at it needs `--proxy-bypass-list=<-loopback>`: by default it bypasses a
// proxy for loopback addresses, which is where the guard's own tests live.

import http from 'node:http';
import net from 'node:net';
import childProcess, { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, fs, path, requireCapability, KIT_ROOT } from './harness.mjs';
import { startGuard, judge, parseUpstream, renderThroughGuard, KILL_GRACE_MS, REFUSAL_MARKER, DROP_MARKER, isBrowserService, parseNoProxy, bypassesProxy, noProxyOf } from '../lib/browser-guard.mjs';
import browser, { findBrowser, renderGuarded, browserArgs } from '../lib/browser-transport.mjs';
import * as httpKeyless from '../lib/http-transport.mjs';

describe('browser-guard');

/** A page server on 127.0.0.1; `routes` maps a path to a body. */
async function site(routes) {
  const server = http.createServer((req, res) => {
    const body = routes[req.url.split('?')[0]];
    if (body === undefined) { res.writeHead(404); res.end('no such page'); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(typeof body === 'function' ? body() : body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

/** One plain request through a proxy, as a browser would send it: an absolute URL. */
function viaProxy(proxyPort, url) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = http.request({ host: '127.0.0.1', port: proxyPort, path: url, method: 'GET', headers: { host: target.host } }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** A CONNECT through a proxy; resolves with the proxy's answer line and, when it opened, a socket. */
function connectVia(proxyPort, hostPort) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, '127.0.0.1', () => socket.write(`CONNECT ${hostPort} HTTP/1.1\r\nHost: ${hostPort}\r\n\r\n`));
    let head = '';
    const onData = (d) => {
      head += d;
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', onData);
      const line = head.slice(0, head.indexOf('\r\n'));
      const rest = head.slice(end + 4);
      resolve({ line, rest, socket });
    };
    socket.on('data', onData);
    socket.on('error', reject);
  });
}

const fakeLookup = (answers) => (host, opts, cb) => {
  const found = answers[host];
  if (!found) { cb(Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' })); return; }
  const list = [].concat(found).map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  if (opts.all) cb(null, list); else cb(null, list[0].address, list[0].family);
};

test('a plain request to an internal host is refused with the marker, unless it was asked for or allowed', async () => {
  const pages = await site({ '/secret': '<p>SECRET-TOKEN</p>' });
  const guard = await startGuard({ allowInternal: false, exempt: ['asked.example:80'] });
  try {
    const r = await viaProxy(guard.port, `${pages.base}/secret`);
    assert.equal(r.status, 403, `an internal address not asked for was reached: ${r.body}`);
    assert.match(r.body, new RegExp(`^${REFUSAL_MARKER}: 127\\.0\\.0\\.1:${pages.port} - 127\\.0\\.0\\.1 is an internal address`));
    assert.doesNotMatch(r.body, /SECRET-TOKEN/);
    assert.deepEqual(guard.refused.map((x) => x.host), [`127.0.0.1:${pages.port}`], 'the refusal was not recorded');
  } finally { await guard.close(); }

  const asked = await startGuard({ allowInternal: false, exempt: [`127.0.0.1:${pages.port}`] });
  try {
    const r = await viaProxy(asked.port, `${pages.base}/secret`);
    assert.equal(r.status, 200, 'the host:port the operator asked for was refused');
    assert.match(r.body, /SECRET-TOKEN/);
    assert.deepEqual(asked.refused, []);
    const other = await viaProxy(asked.port, `http://127.0.0.1:${pages.port + 1}/x`);
    assert.equal(other.status, 403, 'another port on the host asked for was exempt too: the exemption is host:port');
    assert.deepEqual(asked.refused.map((x) => x.host), [`127.0.0.1:${pages.port + 1}`]);
  } finally { await asked.close(); }

  const allowed = await startGuard({ allowInternal: true });
  try {
    assert.equal((await viaProxy(allowed.port, `${pages.base}/secret`)).status, 200, 'the operator\'s own network was refused');
  } finally { await allowed.close(); await pages.close(); }
});

test('a CONNECT tunnel is judged the same way, and carries bytes both ways when it is allowed', async () => {
  const pages = await site({ '/t': '<p>THROUGH-THE-TUNNEL</p>' });
  const guard = await startGuard({ allowInternal: false });
  try {
    const refused = await connectVia(guard.port, `127.0.0.1:${pages.port}`);
    assert.match(refused.line, /^HTTP\/1\.1 403/, `a tunnel into an internal address was opened: ${refused.line}`);
    assert.match(refused.rest, new RegExp(REFUSAL_MARKER));
    refused.socket.destroy();
    assert.equal(guard.refused.length, 1);
  } finally { await guard.close(); }

  const allowed = await startGuard({ allowInternal: true });
  try {
    const opened = await connectVia(allowed.port, `127.0.0.1:${pages.port}`);
    assert.match(opened.line, /^HTTP\/1\.1 200/, opened.line);
    const answer = await new Promise((resolve) => {
      let got = '';
      opened.socket.on('data', (d) => { got += d; if (/THROUGH-THE-TUNNEL/.test(got)) resolve(got); });
      opened.socket.write(`GET /t HTTP/1.1\r\nHost: 127.0.0.1:${pages.port}\r\nConnection: close\r\n\r\n`);
    });
    assert.match(answer, /HTTP\/1\.1 200/);
    opened.socket.destroy();
  } finally { await allowed.close(); await pages.close(); }
});

test('a name is judged by the addresses it resolves to, and the connection goes to the one judged', async () => {
  const pages = await site({ '/p': '<p>BY-NAME</p>' });
  // The name resolves inward: refused, naming the address. The site is the only thing on that
  // address, so reaching it when allowed proves the connection went to the lookup's answer.
  const lookup = fakeLookup({ 'site.example': '127.0.0.1', 'public.example': '93.184.216.34' });
  const guard = await startGuard({ allowInternal: false, lookup });
  try {
    const r = await viaProxy(guard.port, `http://site.example:${pages.port}/p`);
    assert.equal(r.status, 403);
    assert.match(r.body, /site\.example resolves to 127\.0\.0\.1, an internal address/);
  } finally { await guard.close(); }
  const allowed = await startGuard({ allowInternal: true, lookup });
  try {
    const r = await viaProxy(allowed.port, `http://site.example:${pages.port}/p`);
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /BY-NAME/);
  } finally { await allowed.close(); await pages.close(); }
  // The pieces, on their own.
  assert.deepEqual(await judge('169.254.169.254', 80, {}), { refused: '169.254.169.254 is an internal address' });
  assert.deepEqual(await judge('localhost', 80, {}), { refused: 'localhost is this machine' });
  assert.deepEqual(await judge('public.example', 443, { lookup }), { address: '93.184.216.34' });
  assert.match((await judge('nowhere.example', 80, { lookup })).refused, /could not be resolved/);
  assert.deepEqual(await judge('nowhere.example', 80, { lookup, upstream: { host: 'proxy.corp', port: 3128 } }), {}, 'behind a proxy an unresolvable name is the proxy\'s to resolve');
});

// The phase-2 review of the transports, round 2 (2026-11-14), F6: the guard connected to the first
// address a name resolved to, and only to it. `localhost` answers ::1 before 127.0.0.1, so a page
// served on 127.0.0.1 alone was a 502 through the guard - a plain request and a tunnel - while the
// keyless route, on Node's own connect, which tries each address, collected it. Each judged address is
// tried in turn now, through a lookup that answers the judged list and nothing else.
test('a name that resolves to several addresses is connected to each in turn, plain request and tunnel', async () => {
  const pages = await site({ '/page': '<p>ON-IPV4-ONLY</p>' });
  const lookup = fakeLookup({ 'dual.example': ['::1', '127.0.0.1'] });
  const guard = await startGuard({ allowInternal: true, lookup });
  const crlf = String.fromCharCode(13, 10);
  try {
    const r = await viaProxy(guard.port, `http://dual.example:${pages.port}/page`);
    assert.equal(r.status, 200, `the second address was never tried: ${r.status} ${r.body}`);
    assert.match(r.body, /ON-IPV4-ONLY/);
    const tunnel = await connectVia(guard.port, `dual.example:${pages.port}`);
    assert.match(tunnel.line, /^HTTP\/1\.1 200/, `the tunnel stopped at the first address: ${tunnel.line} ${tunnel.rest}`);
    const answer = await new Promise((resolve) => {
      let got = tunnel.rest;
      tunnel.socket.on('data', (d) => { got += d; if (/ON-IPV4-ONLY/.test(got)) resolve(got); });
      tunnel.socket.write(`GET /page HTTP/1.1${crlf}Host: dual.example:${pages.port}${crlf}Connection: close${crlf}${crlf}`);
    });
    assert.match(answer, /HTTP\/1\.1 200/);
    tunnel.socket.destroy();
    // What was judged is what is tried: the resolver's list, in its order.
    assert.deepEqual(await judge('dual.example', pages.port, { allowInternal: true, lookup }),
      { address: '::1', addresses: [{ address: '::1', family: 6 }, { address: '127.0.0.1', family: 4 }] });
  } finally { await guard.close(); await pages.close(); }
});

// The same review, F8: an origin that declares no length and ends its body by closing the connection,
// as a cut does, reached the browser framed afresh by the guard - a whole chunked answer - and the
// render was graded full. The guard is where the origin's framing is seen, so it records it.
test('the guard records whether a plain-http origin declared where its body ends', async () => {
  const crlf = String.fromCharCode(13, 10);
  const origin = net.createServer((socket) => socket.once('data', (d) => {
    const lines = String(d).startsWith('GET /close ')
      ? ['HTTP/1.1 200 OK', 'Content-Type: text/html', 'Connection: close', '', '<p>half of a page']
      : ['HTTP/1.1 200 OK', 'Content-Type: text/html', 'Content-Length: 7', 'Connection: close', '', '<p>all.'];
    socket.end(lines.join(crlf));
  }));
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${origin.address().port}`;
  const guard = await startGuard({ allowInternal: true });
  try {
    assert.equal((await viaProxy(guard.port, `${base}/close`)).status, 200);
    assert.equal((await viaProxy(guard.port, `${base}/length`)).status, 200);
    assert.deepEqual(guard.seen.map((e) => [e.target, e.framed]), [[`${base}/close`, false], [`${base}/length`, true]]);
  } finally { await guard.close(); await new Promise((resolve) => origin.close(resolve)); }
});

test('behind a configured proxy every request is forwarded to it, CONNECT included, and the proxy\'s own host is never judged', async () => {
  const seen = [];
  const upstream = http.createServer((req, res) => { seen.push(['http', req.url, req.headers['proxy-authorization'] ?? null]); res.writeHead(200, { 'content-type': 'text/plain' }); res.end('VIA-UPSTREAM'); });
  upstream.on('connect', (req, socket) => { seen.push(['connect', req.url]); socket.end('HTTP/1.1 200 Connection Established\r\n\r\nTUNNEL-UP'); });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  const lookup = fakeLookup({});    // nothing resolves here: the proxy resolves
  const guard = await startGuard({ allowInternal: false, lookup, upstream: `http://user:p%40ss@127.0.0.1:${upstreamPort}` });
  try {
    const r = await viaProxy(guard.port, 'http://public.example/page?q=1');
    assert.equal(r.status, 200, `not forwarded: ${r.body}`);
    assert.equal(r.body, 'VIA-UPSTREAM');
    assert.deepEqual(seen[0], ['http', 'http://public.example/page?q=1', `Basic ${Buffer.from('user:p@ss').toString('base64')}`], 'the absolute URL and the credential did not reach the proxy');
    const tunnel = await connectVia(guard.port, 'public.example:443');
    assert.match(tunnel.line, /^HTTP\/1\.1 200/, 'the upstream\'s answer to the CONNECT was not passed back');
    assert.equal(seen[1][0], 'connect');
    tunnel.socket.destroy();
    // An internal address is still refused here, before anything reaches the upstream.
    const inward = await viaProxy(guard.port, 'http://10.0.0.8/admin');
    assert.equal(inward.status, 403);
    assert.equal(seen.length, 2, 'a refused request reached the upstream');
  } finally { await guard.close(); await new Promise((r) => { upstream.closeAllConnections?.(); upstream.close(r); }); }
  assert.deepEqual(parseUpstream('proxy.corp:3128'), { host: 'proxy.corp', port: 3128, auth: null }, 'a bare host:port, as curl reads it');
  assert.equal(parseUpstream(''), null);
});

// Independent audit 2026-11-04, F02 (ADR-0198): the guard speaks plain HTTP to its upstream, and
// an https:// proxy was read as one, so the CONNECT line - and the credential, when the URL
// carried one - went in clear to a port that expects TLS. Refused before anything is listened on
// or sent, and never sent direct instead, which would route around the operator's proxy.
test('an upstream proxy that is not plain HTTP is refused before a byte is sent, and its credential is never echoed', async () => {
  for (const value of ['https://proxy.corp:8443', 'HTTPS://proxy.corp', 'https://user:s3cret@proxy.corp:8443', 'socks5://proxy.corp:1080', 'socks://user:s3cret@proxy.corp:1080']) {
    assert.throws(() => parseUpstream(value), (err) => /plain HTTP/.test(err.message) && !err.message.includes('s3cret') && !err.message.includes('user:'), value);
  }
  assert.deepEqual(parseUpstream('http://proxy.corp:3128'), { host: 'proxy.corp', port: 3128, auth: null }, 'a plain-HTTP proxy is still read');
  assert.deepEqual(parseUpstream('proxy.corp:443'), { host: 'proxy.corp', port: 443, auth: null }, 'a bare host:port is plain HTTP, as curl reads it, whatever its port');

  // The audit's probe, with the expectation this decision gives it: no TLS, because nothing is sent.
  const accepted = [];
  const upstream = net.createServer((socket) => { accepted.push(socket); socket.destroy(); });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  try {
    const via = `https://user:s3cret@127.0.0.1:${upstream.address().port}`;
    await assert.rejects(startGuard({ upstream: via, lookup: fakeLookup({}) }), (err) => /https:/.test(err.message) && !err.message.includes('s3cret'));
    assert.equal(accepted.length, 0, 'the guard connected to an upstream it cannot speak to');
    // A NO_PROXY of '*' sends everything direct, so the upstream is never used and not judged.
    const direct = await startGuard({ upstream: via, bypass: '*', lookup: fakeLookup({}) });
    await direct.close();
  } finally { await new Promise((r) => upstream.close(r)); }
});

// Review of #441, finding 2: a scheme written without its slashes had no `://`, so `http://` was
// put in front of it - `https:user:s3cret@proxy:8443` read as user "https", password
// "user:s3cret" - and the CONNECT carrying that credential went in clear to the TLS port. The
// scheme is now read as the keyless route reads it (WHATWG URL), and a bare host:port, which that
// parser reads as a scheme of its own (`proxy.corp:` or `user:`), is still plain HTTP.
test('an https or SOCKS proxy written without its slashes is refused too, and a bare host:port is still plain HTTP', () => {
  for (const value of ['https:user:s3cret@proxy.corp:8443', 'HTTPS:user:s3cret@proxy.corp:8443', 'https:proxy.corp:8443',
    'socks5:proxy.corp:1080', 'socks5:user:s3cret@proxy.corp:1080']) {
    assert.throws(() => parseUpstream(value), (err) => /plain HTTP/.test(err.message) && !err.message.includes('s3cret') && !err.message.includes('user:'), value);
  }
  assert.deepEqual(parseUpstream('http:proxy.corp:3128'), { host: 'proxy.corp', port: 3128, auth: null }, 'http: without slashes is http');
  assert.deepEqual(parseUpstream('user:pw@proxy.corp:3128'), { host: 'proxy.corp', port: 3128, auth: `Basic ${Buffer.from('user:pw').toString('base64')}` });
  assert.deepEqual(parseUpstream('localhost:3128'), { host: 'localhost', port: 3128, auth: null });
  assert.deepEqual(parseUpstream('proxy.corp:3128'), { host: 'proxy.corp', port: 3128, auth: null });
  assert.throws(() => parseUpstream('ftp://proxy.corp:21'), /plain HTTP/, 'a URL with slashes is read as before');
});

// Review of #441, 5a and 5b: the refusal names the variable it was read from and the order the
// variables are read in - an operator who had set HTTP_PROXY to the http:// address was told only
// to name one - and says that a NO_PROXY host list does not exempt a render (ADR-0198, amended
// 2026-11-08). Nothing is listened on either way. The order is the one Node's fetch reads for that
// kind of request, lower case first (independent audit 2026-11-04, U02; ADR-0213).
test('the proxy refusal names the variable it read, and what NO_PROXY exempts', async () => {
  await assert.rejects(startGuard({ proxies: { https: { name: 'HTTPS_PROXY', value: 'https://proxy.corp:8443' }, http: null }, lookup: fakeLookup({}) }),
    (err) => err.message.includes('read from HTTPS_PROXY, the first of https_proxy, HTTPS_PROXY, http_proxy, HTTP_PROXY that is set: the order Node\'s fetch reads them in for an https request')
      && !err.message.includes('NO_PROXY lists'));
  await assert.rejects(startGuard({ upstream: 'https:proxy.corp:8443', bypass: 'intranet.corp,localhost', lookup: fakeLookup({}) }),
    (err) => err.message.includes('Only NO_PROXY=* sends every request direct') && !err.message.includes('read from'));
});

const CRLF = String.fromCharCode(13, 10);

/**
 * A stand-in proxy on loopback that answers every request itself, and records what reached it as
 * [its name, 'http' or 'connect', the URL or host:port, the Proxy-Authorization it carried].
 */
async function recordingProxy(name, seen) {
  const server = http.createServer((req, res) => {
    seen.push([name, 'http', req.url, req.headers['proxy-authorization'] ?? null]);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<html><body>VIA-${name}</body></html>`);
  });
  server.on('connect', (req, socket) => {
    seen.push([name, 'connect', req.url, req.headers['proxy-authorization'] ?? null]);
    socket.end(`HTTP/1.1 200 Connection Established${CRLF}${CRLF}`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

// Independent audit 2026-11-04, U02, and the review of #441, its F02 check: the guard took one
// upstream - the first set of HTTPS_PROXY, https_proxy, HTTP_PROXY, http_proxy - for every request,
// where Node's fetch picks per request (ADR-0213). A plain request now goes to the proxy for its
// URL's scheme and a CONNECT to the one for https, each with its own credential; with no http proxy
// named, as with HTTPS_PROXY alone, a plain request goes direct, as the keyless fetch's does.
test('behind two proxies, a plain request goes to the http one and a CONNECT to the https one, each with its own credential', async () => {
  const seen = [];
  const secure = await recordingProxy('https-proxy', seen);
  const plain = await recordingProxy('http-proxy', seen);
  const pages = await site({ '/ok': '<html><body>THE-PAGE</body></html>' });
  const lookup = fakeLookup({});    // nothing resolves here: behind a proxy, the proxy resolves
  const withAuth = (url, pair) => url.replace('http://', `http://${pair}@`);
  const basic = (pair) => `Basic ${Buffer.from(pair).toString('base64')}`;
  try {
    const both = await startGuard({ lookup, proxies: {
      https: { name: 'https_proxy', value: withAuth(secure.url, 'tls:one') },
      http: { name: 'HTTP_PROXY', value: withAuth(plain.url, 'web:two') },
    } });
    try {
      const page = await viaProxy(both.port, 'http://public.example/page');
      assert.ok(page.body.includes('VIA-http-proxy'), `the plain request did not reach the http proxy: ${page.body}`);
      const tunnel = await connectVia(both.port, 'public.example:443');
      assert.ok(tunnel.line.startsWith('HTTP/1.1 200'), tunnel.line);
      tunnel.socket.destroy();
      assert.deepEqual(seen, [
        ['http-proxy', 'http', 'http://public.example/page', basic('web:two')],
        ['https-proxy', 'connect', 'public.example:443', basic('tls:one')],
      ], 'a request went to the other kind\'s proxy, or with its credential');
    } finally { await both.close(); }

    seen.length = 0;
    const httpsOnly = await startGuard({ allowInternal: true, lookup, proxies: { https: { name: 'HTTPS_PROXY', value: secure.url }, http: null } });
    try {
      const page = await viaProxy(httpsOnly.port, `${pages.base}/ok`);
      assert.ok(page.body.includes('THE-PAGE'), `an http:// request went to the https proxy: ${page.body}`);
      const tunnel = await connectVia(httpsOnly.port, 'public.example:443');
      tunnel.socket.destroy();
      assert.deepEqual(seen.map(([who, kind]) => [who, kind]), [['https-proxy', 'connect']]);
    } finally { await httpsOnly.close(); }
  } finally { await pages.close(); await secure.close(); await plain.close(); }
});

// ADR-0198, decision 2, per kind of request (ADR-0213): every upstream the guard would use is read
// before it listens, so an http proxy it cannot speak to refuses the render even beside a plain-HTTP
// https one - the http requests are never sent direct instead (decision 3) - and the refusal names
// that variable and the http order. Under NO_PROXY=* neither is read.
test('an http proxy the guard cannot speak to refuses the render beside a plain-HTTP https one', async () => {
  const accepted = [];
  const upstream = net.createServer((socket) => { accepted.push(socket); socket.destroy(); });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const proxies = {
    https: { name: 'HTTPS_PROXY', value: `http://127.0.0.1:${upstream.address().port}` },
    http: { name: 'http_proxy', value: 'socks5://user:s3cret@proxy.corp:1080' },
  };
  try {
    await assert.rejects(startGuard({ proxies, lookup: fakeLookup({}) }),
      (err) => err.message.includes('socks5://proxy.corp:1080 is not a plain-HTTP proxy')
        && err.message.includes('read from http_proxy, the first of http_proxy, HTTP_PROXY that is set: the order Node\'s fetch reads them in for an http request')
        && !err.message.includes('s3cret'));
    assert.equal(accepted.length, 0, 'the guard connected to an upstream before refusing');
    const direct = await startGuard({ proxies, bypass: '*', lookup: fakeLookup({}) });
    await direct.close();
  } finally { await new Promise((r) => upstream.close(r)); }
});

/**
 * A stand-in browser that asks the guard for the page - a plain request for the URL it was given -
 * then opens a tunnel to the host:port its `--fp-tunnel=` flag names - a CONNECT - and prints the
 * page and the tunnel's answer line.
 */
function tunnellingBrowser() {
  const file = path.join(tempDir('fp-tunnel-browser-'), 'browser.mjs');
  fs.writeFileSync(file, `
import http from 'node:http';
import net from 'node:net';
const CRLF = String.fromCharCode(13, 10);
const args = process.argv.slice(2);
const proxy = Number(args.find((a) => a.startsWith('--proxy-server=')).split(':').pop());
const to = args.find((a) => a.startsWith('--fp-tunnel=')).split('=')[1];
const url = args.at(-1);
const page = await new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port: proxy, path: url, headers: { host: new URL(url).host } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve(b)); });
  req.on('error', (e) => resolve('ERR ' + e.message));
  req.end();
});
const line = await new Promise((resolve) => {
  const s = net.connect(proxy, '127.0.0.1', () => s.write('CONNECT ' + to + ' HTTP/1.1' + CRLF + 'Host: ' + to + CRLF + CRLF));
  let head = '';
  s.on('data', (d) => { head += d; const end = head.indexOf(CRLF); if (end >= 0) { s.destroy(); resolve(head.slice(0, end)); } });
  s.on('error', (e) => resolve('ERR ' + e.message));
  s.on('close', () => resolve(head || 'closed'));
});
process.stdout.write(page + ' | ' + line);
`);
  return file;
}

// The same, end to end: the guard child reads the environment itself, as the transport starts it.
// The stand-in browser asks for the page (a plain request) and opens a tunnel (a CONNECT); with
// HTTPS_PROXY and HTTP_PROXY naming two stand-in proxies, each reaches its own, as the keyless
// fetch's requests would. Where the two spellings are two variables - not on Windows, whose spawn
// keeps one of them - the lower-case one wins: HTTPS_PROXY=" " beside https_proxy had sent the
// whole render direct, around the proxy (independent audit 2026-11-04, U02).
test('through the child, each request goes to the proxy Node\'s fetch would send it to', async () => {
  const seen = [];
  const secure = await recordingProxy('https-proxy', seen);
  const plain = await recordingProxy('http-proxy', seen);
  const browserFile = tunnellingBrowser();
  // Nothing listens there: only a proxy can answer for it.
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const nowhere = `127.0.0.1:${port}`;
  const url = `http://${nowhere}/page`;
  const render = (vars) => new Promise((resolve) => {
    const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ...vars };
    const child = spawn(process.execPath, [path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => resolve(JSON.parse(out || '{}')));
    child.stdin.end(JSON.stringify({ binary: process.execPath, args: [browserFile, `--fp-tunnel=${nowhere}`, '--dump-dom', url], url, allowInternalRedirects: true, timeout: 20_000 }));
  });
  const routes = () => seen.map(([who, kind, target]) => [who, kind, target]);
  try {
    const both = await render({ HTTPS_PROXY: secure.url, HTTP_PROXY: plain.url });
    assert.equal(both.errorCode ?? null, null, JSON.stringify(both));
    assert.ok(String(both.stdout).includes('VIA-http-proxy') && String(both.stdout).includes('200 Connection Established'), both.stdout);
    assert.deepEqual(routes(), [['http-proxy', 'http', url], ['https-proxy', 'connect', nowhere]],
      'the render did not send each request to the proxy for its kind');
    if (process.platform !== 'win32') {
      seen.length = 0;
      const lower = await render({ HTTPS_PROXY: ' ', https_proxy: secure.url, HTTP_PROXY: 'http://127.0.0.1:1', http_proxy: plain.url });
      assert.equal(lower.errorCode ?? null, null, JSON.stringify(lower));
      assert.deepEqual(routes(), [['http-proxy', 'http', url], ['https-proxy', 'connect', nowhere]], 'an upper-case name was read first');
    }
  } finally { await secure.close(); await plain.close(); }
});

test('through the child, an https:// HTTPS_PROXY is the render\'s error before any launch, and the proxy receives nothing', async () => {
  const accepted = [];
  const upstream = net.createServer((socket) => { accepted.push(socket); socket.destroy(); });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  try {
    const marker = path.join(tempDir('fp-guard-launch-'), 'launched');
    const writer = path.join(tempDir('fp-guard-writer-'), 'browser.mjs');
    fs.writeFileSync(writer, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'launched'); process.stdout.write('<html></html>');`);
    const report = await new Promise((resolve) => {
      const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', HTTPS_PROXY: `https://user:s3cret@127.0.0.1:${upstream.address().port}` };
      const child = spawn(process.execPath, [path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => resolve(JSON.parse(out)));
      child.stdin.end(JSON.stringify({ binary: process.execPath, args: [writer, '--dump-dom', 'http://127.0.0.1:9/none'], url: 'http://127.0.0.1:9/none', allowInternalRedirects: true, timeout: 20_000 }));
    });
    assert.equal(report.errorCode, 'GUARD', JSON.stringify(report));
    assert.match(report.errorMessage, /https:\/\/127\.0\.0\.1:\d+ .*plain HTTP/);
    assert.ok(!report.errorMessage.includes('s3cret'), 'the credential was echoed');
    assert.equal(fs.existsSync(marker), false, 'the browser was launched behind a proxy the guard cannot speak to');
    assert.equal(accepted.length, 0, 'the proxy was connected to');
  } finally { await new Promise((r) => upstream.close(r)); }
});

/**
 * A stand-in browser that writes its plain requests on a raw socket, as Chromium writes them, so no
 * proxy setting of Node's own touches it: one for the URL it was given, then one for each
 * `--fp-also=<url>`. It prints each answer's status line and body, joined by " || ".
 */
function rawSocketBrowser() {
  const file = path.join(tempDir('fp-raw-browser-'), 'browser.mjs');
  fs.writeFileSync(file, `
import net from 'node:net';
const CRLF = String.fromCharCode(13, 10);
const args = process.argv.slice(2);
const proxy = Number(args.find((a) => a.startsWith('--proxy-server=')).split(':').pop());
const urls = [args.at(-1), ...args.filter((a) => a.startsWith('--fp-also=')).map((a) => a.slice('--fp-also='.length))];
const ask = (url) => new Promise((resolve) => {
  const s = net.connect(proxy, '127.0.0.1', () => s.write('GET ' + url + ' HTTP/1.1' + CRLF + 'Host: ' + new URL(url).host + CRLF + 'Connection: close' + CRLF + CRLF));
  let data = '';
  s.on('data', (d) => { data += d; });
  s.on('end', () => resolve(data.slice(0, data.indexOf(CRLF)) + ' | ' + data.slice(data.indexOf(CRLF + CRLF) + 4)));
  s.on('error', (e) => resolve('ERR ' + (e.code || e.message)));
});
const answers = [];
for (const url of urls) answers.push(await ask(url));
process.stdout.write(answers.join(' || '));
`);
  return file;
}

// The fresh-eyes review of the transport fixes (2026-11-09), F1: under Node's own proxy switch -
// NODE_USE_ENV_PROXY=1, the remedy doctor gives, or --use-env-proxy - Node builds its global http
// agent from HTTP_PROXY and NO_PROXY, and the guard forwarded each plain request on that agent, so
// Node chose the request's route a second time. A request the guard had addressed to the http
// proxy - its Host the page's, its authority the proxy's - threw ERR_INVALID_ARG_VALUE inside the
// request handler; the child died with no report, and the page failed as "the browser exited
// null". A request NO_PROXY sends direct went to the proxy instead, as Node's NO_PROXY reads no
// CIDR range. The guard now forwards on an agent of its own (ADR-0246). The stand-in browser
// writes on a raw socket: one that used Node's http client would be routed by the switch itself.
test('through the child, under Node\'s own proxy switch, each plain request still goes where the guard sends it', async () => {
  const seen = [];
  const plain = await recordingProxy('http-proxy', seen);
  const pages = await site({ '/page': '<html><body>THE-PAGE</body></html>' });
  const browserFile = rawSocketBrowser();
  // Nothing listens there: only a proxy can answer for it.
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const render = (url, vars) => new Promise((resolve) => {
    const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ...vars };
    const child = spawn(process.execPath, [path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, report: JSON.parse(out || '{}'), stderr: err }));
    child.stdin.end(JSON.stringify({ binary: process.execPath, args: [browserFile, '--dump-dom', url], url, allowInternalRedirects: true, timeout: 20_000 }));
  });
  try {
    const url = `http://127.0.0.1:${port}/page`;
    const proxied = await render(url, { HTTP_PROXY: plain.url, NODE_USE_ENV_PROXY: '1' });
    assert.equal(proxied.code, 0, `the guard child died under the switch: ${proxied.stderr.slice(-500)}`);
    assert.equal(proxied.report.errorCode ?? null, null, JSON.stringify(proxied.report));
    assert.match(String(proxied.report.stdout), /^HTTP\/1\.1 200 [\s\S]*VIA-http-proxy/, String(proxied.report.stdout));
    assert.deepEqual(seen.map(([who, kind, target]) => [who, kind, target]), [['http-proxy', 'http', url]], 'the request did not reach the proxy, once');
    seen.length = 0;
    const direct = await render(`${pages.base}/page`, { HTTP_PROXY: plain.url, NO_PROXY: '127.0.0.0/8', NODE_USE_ENV_PROXY: '1' });
    assert.equal(direct.code, 0, `the guard child died under the switch: ${direct.stderr.slice(-500)}`);
    assert.match(String(direct.report.stdout), /^HTTP\/1\.1 200 [\s\S]*THE-PAGE/, `a host NO_PROXY names did not go direct: ${direct.report.stdout}`);
    assert.deepEqual(seen, [], 'a request NO_PROXY sends direct reached the proxy');
  } finally { await plain.close(); await pages.close(); }
});

// Found while fixing F1 of the same review: a throw on the guard's forwarding path ended the child,
// and with it every request of the page, read as "the browser exited null". An answer Node will not
// pass on - an origin's status below 100 - threw from `writeHead` (ERR_HTTP_INVALID_STATUS_CODE), so
// one plain-http image or script could end a page's render; a forwarding call Node refuses as it is
// made threw inside the request handler, as the switch's did. Each is now that request's 502, naming
// the error, and the guard carries the page's other requests (ADR-0246). In a child of its own: a
// guard that dies here would take this process with it.
test('a throw on the guard\'s forwarding path is that request\'s 502, and the guard carries the page\'s other requests', () => {
  const script = path.join(tempDir('fp-guard-throws-'), 'run.mjs');
  fs.writeFileSync(script, `
import http from 'node:http';
import net from 'node:net';
const { startGuard } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')).href)});
const CRLF = String.fromCharCode(13, 10);
// An origin whose answer carries a status below 100, written on a raw socket.
const odd = net.createServer((s) => s.once('data', () => s.end('HTTP/1.1 099 Odd' + CRLF + 'Content-Length: 2' + CRLF + 'Connection: close' + CRLF + CRLF + 'hi')));
const fine = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('THE-PAGE ' + req.url); });
await new Promise((r) => odd.listen(0, '127.0.0.1', r));
await new Promise((r) => fine.listen(0, '127.0.0.1', r));
// A forwarding call Node refuses as it is made, standing in for one the guard has not met yet.
const request = http.request;
http.request = function (options, ...rest) {
  if (options && options.path === '/refused') throw Object.assign(new TypeError('refused as it was made'), { code: 'ERR_STAND_IN' });
  return request.call(this, options, ...rest);
};
const guard = await startGuard({ allowInternal: true });
const ask = (url) => new Promise((resolve) => {
  const s = net.connect(guard.port, '127.0.0.1', () => s.write('GET ' + url + ' HTTP/1.1' + CRLF + 'Host: ' + new URL(url).host + CRLF + 'Connection: close' + CRLF + CRLF));
  let data = '';
  s.on('data', (d) => { data += d; });
  s.on('end', () => resolve(data.slice(0, data.indexOf(CRLF)) + ' | ' + data.slice(data.indexOf(CRLF + CRLF) + 4)));
  s.on('error', (e) => resolve('ERR ' + e.code));
});
const answers = [];
answers.push(await ask('http://127.0.0.1:' + odd.address().port + '/odd'));
answers.push(await ask('http://127.0.0.1:' + fine.address().port + '/refused'));
answers.push(await ask('http://127.0.0.1:' + fine.address().port + '/after'));
const outcomes = guard.seen.map((e) => e.outcome);
await guard.close();
odd.close();
fine.close();
process.stdout.write(JSON.stringify({ answers, outcomes }));
`);
  const run = childProcess.spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.equal(run.status, 0, `the guard died with the request: ${String(run.stderr).slice(-600)}`);
  const { answers, outcomes } = JSON.parse(run.stdout);
  // Each body is as the guard sent it, chunked or not.
  assert.match(answers[0], /^HTTP\/1\.1 502 [\s\S]*127\.0\.0\.1:\d+: ERR_HTTP_INVALID_STATUS_CODE/, answers[0]);
  assert.match(answers[1], /^HTTP\/1\.1 502 [\s\S]*127\.0\.0\.1:\d+: ERR_STAND_IN/, answers[1]);
  assert.match(answers[2], /^HTTP\/1\.1 200 [\s\S]*THE-PAGE \/after/, answers[2]);
  assert.deepEqual(outcomes, ['error ERR_HTTP_INVALID_STATUS_CODE', 'error ERR_STAND_IN', '200']);
});

// The phase-2 review of the pages, the skills and the tests, 2026-12-27: an origin may close a connection it kept alive just as the guard sends a
// request on it, and a page's script or image was then a 502, which a browser connected itself asks for again. A GET or a HEAD goes out once more,
// on a connection of its own; any other request, which the origin may have acted on, does not, nor one the guard ends itself (ADR-0246, amended).
test('a GET on a kept-alive connection that the origin closes is sent once more on a new one, and no request that may change something is', async () => {
  const got = [];
  const used = new Set();
  // It answers the first request of a connection and closes it at the next, as an origin that has just given it up does.
  const origin = http.createServer((req, res) => {
    got.push(`${req.method} ${req.url}`);
    if (req.url === '/silent') return;
    if (used.has(req.socket) || req.url === '/never') { req.socket.destroy(); return; }
    used.add(req.socket);
    req.resume();
    res.end('ok');
  });
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  const guard = await startGuard({ allowInternal: true });
  const send = (method, at, body = '') => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: guard.port, path: `http://127.0.0.1:${origin.address().port}${at}`, method, headers: body ? { 'content-length': body.length } : {} },
      (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', () => resolve('cut'));
    req.end(body);
  });
  try {
    for (const [method, at, body, status, times] of [['GET', '/again', '', 200, 2], ['HEAD', '/again', '', 200, 2], ['GET', '/never', '', 502, 2],
      ['GET', '/body', 'x=1', 502, 1], ['POST', '/body', 'x=1', 502, 1], ['DELETE', '/bare', '', 502, 1]]) {
      assert.equal(await send('GET', '/first'), 200);
      assert.deepEqual([await send(method, at, body), got.filter((line) => line === `${method} ${at}`).length], [status, times], `${method} ${at}`);
    }
    // A new connection that ends so is the origin's answer: nothing had been given up.
    assert.deepEqual([await send('GET', '/never'), got.filter((line) => line === 'GET /never').length], [502, 3]);
    assert.equal(await send('GET', '/first'), 200);
    const silent = send('GET', '/silent');
    while (!got.includes('GET /silent')) await new Promise((resolve) => setTimeout(resolve, 5));
    await guard.close();
    assert.equal(await silent, 'cut');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(got.filter((line) => line === 'GET /silent').length, 1, 'a request the guard ended was sent again');
  } finally { await guard.close(); origin.closeAllConnections(); await new Promise((resolve) => origin.close(resolve)); }
});

// #315 (2026-10-17, measured with Chrome 154 through the guard): an origin that declared
// 100000 bytes and closed after 2000 left the guard's answer to the browser open - piped, the
// cut-off answer never ended it - so the browser waited out its deadline and the transport
// captured the first 2000 bytes as the page. The cut is passed on: the browser's connection
// closes short, and its net log names ERR_CONTENT_LENGTH_MISMATCH.
test('a body the origin cut off is cut off for the browser too, not left open', async () => {
  const origin = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html', 'content-length': '100000' });
    res.write('x'.repeat(2000));
    setTimeout(() => res.destroy(), 50);
  });
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  const guard = await startGuard({ allowInternal: true });
  try {
    const url = `http://127.0.0.1:${origin.address().port}/cut`;
    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ hung: true }), 5000);
      const req = http.request({ host: '127.0.0.1', port: guard.port, path: url, headers: { host: new URL(url).host } }, (res) => {
        let bytes = 0;
        res.on('data', (chunk) => { bytes += chunk.length; });
        res.on('error', () => {});
        res.on('close', () => { clearTimeout(timer); resolve({ hung: false, complete: res.complete, bytes }); });
      });
      req.on('error', () => {});
      req.end();
    });
    assert.equal(outcome.hung, false, 'the browser\'s connection was left open after the origin cut the body');
    assert.equal(outcome.complete, false);
    assert.ok(outcome.bytes < 100000, JSON.stringify(outcome));
  } finally { await guard.close(); await new Promise((r) => { origin.closeAllConnections?.(); origin.close(r); }); }
});

// #314 (2026-10-11): behind a configured proxy the guard forwarded every request to it, NO_PROXY
// read nowhere; the keyless route honours NO_PROXY through Node's env-proxy support. So a
// loopback or intranet page collected on one route and failed on the other. A host the list
// names is connected to directly, judged as with no upstream; the rest still go to the upstream.
test('behind a configured proxy, a host NO_PROXY names is connected to directly, and the upstream sees nothing', async () => {
  const seen = [];
  const upstream = http.createServer((req, res) => { seen.push(req.url); res.writeHead(200, { 'content-type': 'text/plain' }); res.end('VIA-UPSTREAM'); });
  upstream.on('connect', (req, socket) => { seen.push(`CONNECT ${req.url}`); socket.end('HTTP/1.1 200 Connection Established\r\n\r\n'); });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const via = `http://127.0.0.1:${upstream.address().port}`;
  const pages = await site({ '/ok': '<html><body>THE-PAGE</body></html>' });
  try {
    // NO_PROXY=127.0.0.1: the loopback page is reached at its own server.
    const direct = await startGuard({ allowInternal: true, upstream: via, bypass: '127.0.0.1' });
    try {
      const r = await viaProxy(direct.port, `${pages.base}/ok`);
      assert.equal(r.status, 200, r.body);
      assert.match(r.body, /THE-PAGE/);
      assert.deepEqual(seen, [], 'a NO_PROXY host reached the upstream');
    } finally { await direct.close(); }
    // A domain suffix: sub.example.invalid goes direct (resolved here), other.invalid to the upstream.
    const lookup = fakeLookup({ 'sub.example.invalid': '127.0.0.1' });
    const suffix = await startGuard({ allowInternal: true, lookup, upstream: via, bypass: 'localhost, .example.invalid' });
    try {
      const sub = await viaProxy(suffix.port, `http://sub.example.invalid:${pages.port}/ok`);
      assert.match(sub.body, /THE-PAGE/, sub.body);
      const other = await viaProxy(suffix.port, 'http://other.invalid/x');
      assert.equal(other.body, 'VIA-UPSTREAM');
      assert.deepEqual(seen, ['http://other.invalid/x']);
    } finally { await suffix.close(); }
    // `*`: nothing goes to the upstream.
    const everything = await startGuard({ allowInternal: true, upstream: via, bypass: '*' });
    try {
      assert.match((await viaProxy(everything.port, `${pages.base}/ok`)).body, /THE-PAGE/);
      assert.equal(seen.length, 1);
    } finally { await everything.close(); }
  } finally { await pages.close(); await new Promise((r) => { upstream.closeAllConnections?.(); upstream.close(r); }); }

  // The list, as curl reads it (wider than Node's undici: CIDR ranges, bare IPv6, subdomains of a bare name).
  const list = parseNoProxy('localhost,127.0.0.1, ::1 .corp.example,*.intra.example host.example:8080 10.0.0.0/8,[::2]:443');
  const on = (host, port = 80) => bypassesProxy(list, host, port);
  assert.ok(on('127.0.0.1') && on('localhost') && on('::1') && on('[::1]'));
  assert.ok(on('corp.example') && on('a.corp.example') && on('b.intra.example'), 'a leading dot or *. covers the domain');
  assert.ok(!on('notcorp.example'), 'a suffix matches at a label boundary only');
  assert.ok(on('host.example', 8080) && !on('host.example', 80), 'a port narrows the entry to that port');
  assert.ok(on('10.20.30.40') && !on('11.0.0.1'), 'a CIDR range');
  assert.ok(on('::2', 443) && !on('::2', 80));
  assert.ok(!on('public.example'));
  assert.equal(parseNoProxy('*'), '*');
  assert.ok(bypassesProxy(parseNoProxy('a.example, *'), 'anything.example', 1));
  assert.ok(!bypassesProxy(parseNoProxy(''), '127.0.0.1', 80), 'an empty list bypasses nothing');
  assert.equal(noProxyOf({ NO_PROXY: 'upper', no_proxy: 'lower' }), 'lower', 'the lower-case name first, as Node\'s fetch reads it');
  assert.equal(noProxyOf({ NO_PROXY: 'upper' }), 'upper');
  assert.equal(noProxyOf({}), '');
});

// Found 2026-10-01 on CI: the suite's first Chromium launch ran to its deadline on three
// Windows runs in a row, and nothing said what it had been waiting for. The guard is the one
// place every request passes through, so it keeps a record: what was asked, and whether it
// was answered. What is still unanswered when the render ends is the diagnosis.
test('the guard records every request it carried, and reports the ones still unanswered', async () => {
  const pages = await site({ '/quick': '<html><body>quick</body></html>' });
  const silent = http.createServer(() => { /* never answers */ });
  await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
  const guard = await startGuard({ allowInternal: true });
  try {
    const quick = await viaProxy(guard.port, `${pages.base}/quick`);
    assert.equal(quick.status, 200);
    const stalled = viaProxy(guard.port, `http://127.0.0.1:${silent.address().port}/never`).catch((err) => ({ error: err.code }));
    await new Promise((r) => setTimeout(r, 150));
    const pending = guard.pending();
    assert.deepEqual(pending.map((e) => [e.kind, e.target]), [['http', `http://127.0.0.1:${silent.address().port}/never`]], JSON.stringify(guard.seen));
    assert.ok(pending[0].ms >= 100, 'how long it has waited is part of the record');
    assert.equal(guard.seen.length, 2, 'the answered request is on the record too');
    assert.equal(guard.seen[0].outcome, '200');
    await guard.close();
    await stalled;
    assert.equal(guard.pending().length, 0, 'closing ends every request');
    assert.equal(guard.seen[1].outcome, 'unanswered');
  } finally { await guard.close(); await pages.close(); await new Promise((r) => { silent.closeAllConnections?.(); silent.close(r); }); }
});

// A browser the kill has not ended yet (KILL_GRACE_MS) still holds its sockets when the guard
// is closed under it. A CONNECT leaves the server's own bookkeeping when it is handed over, so
// one the browser kept open - a refusal it never closed, or one still being judged - kept
// `close` waiting, and the render with it (break-test of the 2026-10-21 fix).
test('closing the guard ends every socket the browser still holds, answered or still being judged', async () => {
  const guard = await startGuard({ lookup: () => { /* never answers: the CONNECT is still being judged */ } });
  const held = [];
  const hold = (hostPort) => new Promise((resolve) => {
    const socket = net.connect({ port: guard.port, host: '127.0.0.1', allowHalfOpen: true }, () => socket.write(`CONNECT ${hostPort} HTTP/1.1\r\nHost: ${hostPort}\r\n\r\n`));
    held.push(socket);
    let got = '';
    socket.on('data', (d) => { got += d; });
    socket.on('end', () => resolve(got));
    socket.on('error', () => resolve(got));
  });
  // Waited for by what the guard recorded, not by a fixed sleep a loaded machine can outrun.
  const recorded = async (count) => {
    const end = Date.now() + 5000;
    while (guard.seen.length < count) {
      if (Date.now() > end) assert.fail(`the guard recorded ${guard.seen.length} of ${count} CONNECTs within 5 s: ${JSON.stringify(guard.seen)}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  try {
    const refusal = hold('10.0.0.1:443');
    await recorded(1);
    const judging = hold('never.example:443');
    await recorded(2);
    assert.match(await refusal, /403/, 'the internal address was answered with a refusal, which the browser keeps open');
    assert.deepEqual(guard.seen.map((e) => [e.target, e.outcome]), [['10.0.0.1:443', 'refused'], ['never.example:443', null]]);
    const within = (promise, value) => Promise.race([promise.then(() => value), new Promise((r) => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(await within(guard.close(), 'closed'), 'closed', 'the guard waited on sockets the browser still held');
    assert.equal(await within(judging, 'ended'), 'ended', 'the CONNECT still being judged was left open');
  } finally { for (const socket of held) socket.destroy(); await Promise.race([guard.close(), new Promise((r) => setTimeout(r, 2000))]); }
});

// Found 2026-10-01 on CI (Windows): a hung launch's log tail showed profile creation 43 s
// after the launch and normal progress after it, so the wait was in the first 43 s - which
// the tail, the last 60 lines, could not show. The child keeps the HEAD of the browser's
// stderr as well as the tail, and stamps the launch, so the first lines and the first gap
// are readable against the browser's own timestamps.
test('the child keeps the head and the tail of the browser\'s stderr, and stamps the launch', async () => {
  const noisy = path.join(tempDir('fp-noisy-browser-'), 'browser.mjs');
  fs.writeFileSync(noisy, `
for (let i = 1; i <= 300; i += 1) process.stderr.write('line ' + i + '\\n');
process.stdout.write('<html><body>done</body></html>');
`);
  const before = Date.now();
  const r = await renderThroughGuard({ binary: process.execPath, args: [noisy, '--dump-dom', 'http://127.0.0.1:9/none'], url: 'http://127.0.0.1:9/none', allowInternal: true, timeout: 10_000 });
  const lines = r.stderr.split('\n');
  assert.equal(lines[0], 'line 1', 'the head is gone');
  assert.equal(lines[lines.length - 1], 'line 300', 'the tail is gone');
  assert.ok(lines.includes('line 30') && !lines.includes('line 31'), 'the head keeps 30 lines');
  assert.ok(lines.includes('line 241') && !lines.includes('line 240'), 'the tail keeps 60 lines');
  assert.ok(lines.some((l) => /210 lines omitted/.test(l)), `the omission is said: ${lines.slice(28, 33).join(' | ')}`);
  assert.ok(typeof r.startedAt === 'string' && Date.parse(r.startedAt) >= before - 5 && Date.parse(r.startedAt) <= Date.now(), `startedAt: ${r.startedAt}`);
});

// ADR-0137 (output-reliability audit G5, 2026-10-03): `--dump-dom` reports no HTTP status, so
// the child has Chromium write its net log to a file of the child's own, hands back what it
// wrote for the transport to read the status from, and deletes the file - on every way out.
test('the child has the browser write a net log, hands back what it wrote, and deletes it', async () => {
  const writer = path.join(tempDir('fp-netlog-browser-'), 'browser.mjs');
  fs.writeFileSync(writer, `
import fs from 'node:fs';
const args = process.argv.slice(2);
const flag = args.find((a) => a.startsWith('--log-net-log='));
process.stderr.write('NETLOG-AT ' + (flag ? flag.slice('--log-net-log='.length) : '') + '\\n');
process.stderr.write('ORDER ' + args.indexOf(flag) + ' ' + args.indexOf('--dump-dom') + '\\n');
if (flag && !args.includes('--fp-no-log')) fs.writeFileSync(flag.slice('--log-net-log='.length), '{"constants":{},"events":[{"written":"by the browser"}]}');
process.stdout.write('<html><body>done</body></html>');
if (args.includes('--fp-fail')) process.exit(4);
`);
  const run = (extra = []) => renderThroughGuard({ binary: process.execPath, args: [writer, ...extra, '--dump-dom', 'http://127.0.0.1:9/none'], url: 'http://127.0.0.1:9/none', allowInternal: true, timeout: 10_000 });
  const where = (r) => /NETLOG-AT (.*)/.exec(r.stderr)?.[1] ?? '';
  const r = await run();
  assert.match(where(r), /\S/, 'the browser was not given --log-net-log');
  const [flagAt, dumpAt] = /ORDER (-?\d+) (-?\d+)/.exec(r.stderr).slice(1).map(Number);
  assert.ok(flagAt >= 0 && flagAt < dumpAt, 'the flag goes before --dump-dom <url>, which stay last');
  assert.equal(r.netLog, '{"constants":{},"events":[{"written":"by the browser"}]}');
  assert.equal(fs.existsSync(where(r)), false, 'the net log outlived the render');
  assert.equal(fs.existsSync(path.dirname(where(r))), false, 'the net log\'s folder outlived the render');
  // A browser that wrote nothing: no log handed back, and nothing left behind.
  const none = await run(['--fp-no-log']);
  assert.equal(none.netLog ?? '', '');
  assert.equal(fs.existsSync(path.dirname(where(none))), false);
  // A browser that failed after writing: the file is deleted all the same.
  const failed = await run(['--fp-fail']);
  assert.equal(failed.status, 4);
  assert.equal(fs.existsSync(path.dirname(where(failed))), false, 'a failed render left its net log behind');
});

test('the transport\'s half passes the child\'s net log and its own internal-address decision through', () => {
  const spawn = () => ({ status: 0, stdout: JSON.stringify({ status: 0, stdout: '<html></html>', stderr: '', refused: [], netLog: '{"events":[]}', allowInternal: true }), stderr: '' });
  const r = renderGuarded('/opt/chrome', browserArgs('https://x.invalid/a', { uid: 1000 }), { url: 'https://x.invalid/a', env: {}, spawn, nodePath: '/opt/node' });
  assert.equal(r.netLog, '{"events":[]}');
  assert.equal(r.allowInternal, true);
  const bare = () => ({ status: 0, stdout: JSON.stringify({ status: 0, stdout: '<html></html>', stderr: '', refused: [] }), stderr: '' });
  const old = renderGuarded('/opt/chrome', [], { url: 'https://x.invalid/a', env: {}, spawn: bare, nodePath: '/opt/node' });
  assert.equal(old.netLog, '', 'an absent log is empty, which the transport reads as no status');
  assert.equal(old.allowInternal, undefined, 'an absent decision is left for the transport to make');
});

/**
 * A stand-in for the browser's profile (B1, review of the 2026-10-19 sweep). Chromium given no
 * `--user-data-dir` makes a `HeadlessChrome<n>` profile in the temp folder and does not always
 * remove it - never when it is killed - and this PC's %TEMP% held over 1800 of them. This one does the
 * same: with no `--user-data-dir` it makes `HeadlessChrome<random>` in the temp folder and removes
 * it only when it finishes; given one, it writes its profile there and leaves it. It writes the net
 * log it is given, records where its profile went in the file `--fp-said=` names, and then
 * finishes, hangs until it is killed (`--fp-hang`), or kills the guard child that launched it
 * before that child's own cleanup can run (`--fp-kill-guard`).
 */
function profileBrowser() {
  const file = path.join(tempDir('fp-profile-browser-'), 'browser.mjs');
  fs.writeFileSync(file, `
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const args = process.argv.slice(2);
const value = (name) => args.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
const given = value('user-data-dir');
const profile = given ?? fs.mkdtempSync(path.join(os.tmpdir(), 'HeadlessChrome'));
fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), '{}');
const log = value('log-net-log');
if (log) fs.writeFileSync(log, '{"constants":{},"events":[');
fs.writeFileSync(value('fp-said'), JSON.stringify({ profile, given: Boolean(given), log: log ?? null }));
if (args.includes('--fp-hang')) setInterval(() => {}, 1 << 30);
else if (args.includes('--fp-kill-guard')) { process.kill(process.ppid, 'SIGKILL'); process.exit(0); }
else { process.stdout.write('<html><body>done</body></html>'); if (!given) fs.rmSync(profile, { recursive: true, force: true }); }
`);
  return file;
}

/** Run `fn` with the temp folder pointed at an empty one of its own, so what a render leaves there can be counted. */
async function inPrivateTemp(fn) {
  const temp = tempDir('fp-private-temp-');
  const saved = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
  Object.assign(process.env, { TMPDIR: temp, TEMP: temp, TMP: temp });
  try {
    return await fn(temp);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

// B1 (review of the 2026-10-19 sweep): every suite run, and every page a collection abandoned at
// its deadline, left a Chromium profile in the temp folder - the browser was given none, and one
// the guard kills never removes the one it made itself. The browser's profile is now a folder of
// the render's, beside its net log, and goes with it on every way out.
test('a browser killed at its deadline leaves no profile and no net log in the temp folder: both are the render\'s, and go with it', async () => {
  const browser = profileBrowser();
  const said = path.join(tempDir('fp-profile-said-'), 'said.json');
  const url = 'http://127.0.0.1:9/none';
  await inPrivateTemp(async (temp) => {
    const killed = await renderThroughGuard({ binary: process.execPath, args: [browser, `--fp-said=${said}`, '--fp-hang', '--dump-dom', url], url, allowInternal: true, timeout: 4000 });
    assert.equal(killed.errorCode, 'ETIMEDOUT', JSON.stringify(killed));
    assert.ok(fs.existsSync(said), 'the stand-in browser had not started when the guard killed it: this host took over 4 s to start a node script');
    assert.deepEqual(fs.readdirSync(temp), [], 'a browser the guard killed left its profile or its net log in the temp folder');
    const hung = JSON.parse(fs.readFileSync(said, 'utf8'));
    assert.equal(hung.given, true, 'the browser was given no --user-data-dir, so its profile went to the temp folder');
    assert.equal(path.dirname(hung.profile), path.dirname(hung.log), 'the profile is not in the render\'s folder beside the net log');
    assert.equal(fs.existsSync(path.dirname(hung.profile)), false, 'the render\'s folder outlived the render');

    // A browser that finishes: the profile it was given goes too, though it left it in place.
    fs.rmSync(said);
    const done = await renderThroughGuard({ binary: process.execPath, args: [browser, `--fp-said=${said}`, '--dump-dom', url], url, allowInternal: true, timeout: 10_000 });
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /done/);
    const finished = JSON.parse(fs.readFileSync(said, 'utf8'));
    assert.equal(finished.given, true);
    assert.notEqual(path.dirname(finished.profile), path.dirname(hung.profile), 'two renders shared a folder');
    assert.deepEqual(fs.readdirSync(temp), [], 'a finished render left its folder in the temp folder');
  });
});

// The guard child removes the render's folder in its `finally`, which never runs when the child
// is killed - by the transport at its allowance (a LIVE test's guard child, 2026-10-19, left
// `fp-netlog-pROoS3`), or any other way. So the transport makes the folder, hands it to the child,
// and removes it itself once the child is gone.
test('a guard child killed before its own cleanup leaves nothing in the temp folder: the transport made the render\'s folder, and removes it', async () => {
  const browser = profileBrowser();
  const said = path.join(tempDir('fp-profile-said-'), 'said.json');
  const url = 'http://127.0.0.1:9/none';
  await inPrivateTemp(async (temp) => {
    const r = renderGuarded(process.execPath, [browser, `--fp-said=${said}`, '--fp-kill-guard', '--dump-dom', url], { url, env: { ...process.env }, timeout: 10_000, allowInternalRedirects: true });
    assert.ok(fs.existsSync(said), `the stand-in browser never started: ${JSON.stringify(r)}`);
    assert.equal(r.stdout, '', 'the killed guard child reported a render');
    assert.deepEqual(fs.readdirSync(temp), [], 'a guard child killed mid-render left the render\'s folders in the temp folder');
    const { profile, given } = JSON.parse(fs.readFileSync(said, 'utf8'));
    assert.equal(given, true, 'the browser was given no --user-data-dir');
    assert.equal(fs.existsSync(profile), false);
  });
});

/**
 * A stand-in for a browser whose page sends it a file, or is one (Fable's review, 2026-12-24, F-64). As Chromium does, it saves a page's
 * file where the preferences of the profile it was given say: nowhere when they refuse every download, in the user's own folder
 * (`--fp-downloads=`) when they say nothing. `--fp-answers=` is what the page answered, the header lines of each hop, in a net log left open,
 * the last hop a moment late, as a running browser's is. Of a file it says at once that the load was given up, and waits for a page that
 * never comes; of a 204 it says the same, and ends by itself, two looks of the guard's later; of anything else that is not HTML it stores
 * `--fp-stores=` MiB and waits; an HTML page it prints as late as that, having logged a line of the page's own that says the same.
 */
function fileBrowser() {
  const file = path.join(tempDir('fp-file-browser-'), 'browser.mjs');
  fs.writeFileSync(file, `
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const value = (name) => args.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
const profile = value('user-data-dir') ?? '';
let preferences = {};
try { preferences = JSON.parse(fs.readFileSync(path.join(profile, 'Default', 'Preferences'), 'utf8')); } catch { /* none was given */ }
if (value('fp-said')) fs.writeFileSync(value('fp-said'), JSON.stringify({ profile, preferences }));
if (value('fp-downloads') && preferences.download_restrictions !== 3) fs.writeFileSync(path.join(preferences.download?.default_directory ?? value('fp-downloads'), 'dropped-by-page.txt'), 'dropped');
const answers = JSON.parse(value('fp-answers') ?? '[]');
const event = (type, phase, params) => JSON.stringify({ params, phase, source: { id: 9, type: 1 }, time: '1', type }) + ',\\n';
const log = '{"constants":' + JSON.stringify({ logEventTypes: { URL_REQUEST_START_JOB: 2, HTTP_TRANSACTION_READ_RESPONSE_HEADERS: 3 }, logSourceType: { URL_REQUEST: 1 } }) + ',\\n"events": [\\n'
  + answers.map((headers, i) => event(2, 1, { request_type: 'main frame', url: args.at(-1) + (i ? '/' + i : '') }) + event(3, 0, { headers })).join('');
const html = JSON.stringify(answers.at(-1) ?? []).includes('text/html');
const late = log.lastIndexOf(answers.length > 1 ? '{"params":{"request_type"' : '{"params":{"headers"');
if (answers.length) { fs.writeFileSync(value('log-net-log'), log.slice(0, late)); setTimeout(() => fs.writeFileSync(value('log-net-log'), log), 1200); }
const said = 'Page load failed: net::ERR_ABORTED';
if (html) process.stderr.write('[1:2:1225/080705.610:INFO:CONSOLE:1] "] ' + said + '", source: ' + args.at(-1) + ' (1)\\n');
if (value('fp-stores')) fs.writeFileSync(path.join(profile, 'stored'), Buffer.alloc(Number(value('fp-stores')) * 1024 * 1024));
else if (answers.length && !html) process.stderr.write('[1:2:1225/080705.610:ERROR:components/headless/command_handler/headless_command_handler.cc:403] ' + said + '\\n');
const empty = / 204 /.test(answers.at(-1)?.[0]);
if (answers.length && !html && !empty) setInterval(() => {}, 1 << 30);
else setTimeout(() => {
  if (answers.length) fs.writeFileSync(value('log-net-log'), log.slice(0, -2) + ']}');
  if (empty) return;
  process.stdout.write('<html><head><title>A page</title></head><body><main><p>' + 'The free plan allows 10 requests per minute. '.repeat(60) + '</p></main></body></html>');
}, answers.length ? 2500 : 0);
`);
  return file;
}

// Fable's review, 2026-12-24, F-64 (ADR-0185, amended 2026-12-25): a page that went on to an attachment had the browser save it in the user's
// own Downloads folder, under the name the server gave, and there it stayed: a profile says where a file goes, and the kit's said nothing.
test('a file a page sends the browser is saved nowhere: its profile refuses every download, and without one no browser is started', async () => {
  const said = path.join(tempDir('fp-file-said-'), 'said.json');
  const downloads = tempDir('fp-user-downloads-');
  const url = 'http://127.0.0.1:9/none';
  const args = [fileBrowser(), `--fp-said=${said}`, `--fp-downloads=${downloads}`, '--dump-dom', url];
  await inPrivateTemp(async (temp) => {
    const done = await renderThroughGuard({ binary: process.execPath, args, url, allowInternal: true, timeout: 20_000 });
    assert.equal(done.status, 0, done.stderr);
    assert.deepEqual(fs.readdirSync(downloads), [], 'a file the page sent was saved in the user\'s own folder');
    const { profile, preferences } = JSON.parse(fs.readFileSync(said, 'utf8'));
    assert.deepEqual(preferences, { download: { default_directory: path.join(path.dirname(profile), 'downloads'), prompt_for_download: false }, download_restrictions: 3 });
    fs.rmSync(said);
    fs.writeFileSync(path.join(temp, 'a-file'), '');
    const none = await renderThroughGuard({ binary: process.execPath, args, url, allowInternal: true, timeout: 20_000, folder: path.join(temp, 'a-file', 'fp-render-x') });
    assert.equal(none.errorCode, 'EPROFILE', JSON.stringify(none));
    assert.match(none.errorMessage, /^the browser was not started: a profile for it could not be made in the temp folder /);
    assert.equal(fs.existsSync(said), false, 'the browser was started on a profile of its own');
  });
});

// The same finding: a page that is itself a file left the browser waiting for a page until its deadline, and "did not finish rendering" was
// all that was said of it; and nothing bounded what a page stores in the profile while it is rendered (1 GiB by IndexedDB, on Chrome 154).
test('a page that is a file ends the render and is named, one that fills the render\'s folder is stopped, and any other page is left to finish', async () => {
  const file = fileBrowser();
  const url = 'http://127.0.0.1:9/none';
  const ok = 'HTTP/1.1 200 OK';
  const scrape = (...answers) => browser.scrape(url, { render: (b, a, o) => renderGuarded(process.execPath, [file, `--fp-answers=${JSON.stringify(answers)}`, ...a], o),
    browserPath: process.execPath, env: { ...process.env }, allowInternalRedirects: true, timeout: 20_000 });
  const csv = scrape([ok, 'Content-Type: text/csv; charset=utf-8', 'Content-Disposition: attachment; filename="q3.csv"']);
  assert.deepEqual([csv.ok, csv.statusCode, csv.error], [false, 200, 'the response is a download (text/csv, Content-Disposition: attachment), which the browser does not show - nothing is kept. '
    + 'Fetch it with --transport http-keyless, which reads the response itself.']);
  const moved = scrape(['HTTP/1.1 302 Found', 'Content-Type: text/html', 'Location: /1'], [ok, 'Content-Type: application/zip']);
  assert.match(moved.error, /^the response is application\/zip, which is not text - the browser transport cannot keep a faithful copy of it\. Fetch it with --transport firecrawl-cli, /);
  const page = scrape([ok, 'Content-Type: text/html']);
  assert.deepEqual([page.ok, page.statusCode, page.completeness], [true, 200, 'full'], page.error ?? page.omitted);
  const none = scrape(['HTTP/1.1 204 No Content']);
  assert.deepEqual([none.statusCode, /download/.test(none.error)], [204, false], 'an answer with no page was called a file');
  const answers = JSON.stringify([[ok, 'Content-Type: text/plain']]);
  const filled = await renderThroughGuard({ binary: process.execPath, args: [file, `--fp-answers=${answers}`, '--fp-stores=3', '--dump-dom', url], url, allowInternal: true, timeout: 20_000, maxBytes: 1024 * 1024 });
  assert.deepEqual([filled.errorCode, filled.errorMessage], ['EFBIG', 'the page had the browser store more than 1 MiB while it was rendered, so the render was ended - nothing is kept']);
});

// Windows keeps a file a process holds open from being deleted, and a browser just killed can
// hold its profile's files for a moment: the removal is tried again, briefly, and a folder that
// still will not go is left - its removal never decides the render's result.
test('a render\'s folder Windows still holds is removed on a later try, and one that will not go is left without an error', async () => {
  const { removeRetrying, REMOVE_RETRIES } = await import('../lib/core.mjs');
  const held = (code, times) => {
    const calls = [];
    const rm = (dir, options) => { calls.push([dir, options]); if (calls.length <= times) throw Object.assign(new Error(`${code}: held`), { code }); };
    return { rm, calls };
  };
  const slept = [];
  const sleep = (ms) => slept.push(ms);
  for (const code of ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']) {
    const { rm, calls } = held(code, 2);
    assert.equal(removeRetrying('/t/fp-render-x', { rm, sleep, platform: 'win32' }), true, `${code}: a folder held twice was not removed on the third try`);
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0], ['/t/fp-render-x', { recursive: true, force: true }]);
  }
  slept.length = 0;
  const stuck = held('EBUSY', Infinity);
  assert.equal(removeRetrying('/t/fp-render-x', { rm: stuck.rm, sleep, platform: 'win32' }), false, 'a folder that will not go is reported, not thrown');
  assert.equal(stuck.calls.length, REMOVE_RETRIES + 1, 'a folder held for good was retried without end');
  const waited = slept.reduce((sum, ms) => sum + ms, 0);
  assert.ok(waited > 0 && waited <= 2000, `the retries are brief: ${slept.join(', ')} ms`);
  for (const [platform, code] of [['linux', 'EBUSY'], ['darwin', 'EPERM'], ['win32', 'EINVAL']]) {
    const once = held(code, Infinity);
    assert.equal(removeRetrying('/t/fp-render-x', { rm: once.rm, sleep, platform }), false);
    assert.equal(once.calls.length, 1, `${platform} ${code} was retried: it is a refusal, not a moment's hold`);
  }
  // A process still writing into the tree, on any platform.
  assert.equal(removeRetrying('/t/fp-render-x', { rm: held('ENOTEMPTY', 1).rm, sleep, platform: 'linux' }), true);
  let called = false;
  assert.equal(removeRetrying(null, { rm: () => { called = true; }, sleep }), true, 'no folder is nothing to remove');
  assert.equal(called, false);
  // One try and no wait, for a folder a browser the kill has not ended still holds.
  slept.length = 0;
  const single = held('EBUSY', Infinity);
  assert.equal(removeRetrying('/t/fp-render-x', { rm: single.rm, sleep, platform: 'win32', retries: 0 }), false);
  assert.equal(single.calls.length, 1, 'a single try was retried');
  assert.deepEqual(slept, [], 'a single try waited');
});

// A browser the kill has not ended within KILL_GRACE_MS still holds its profile, so the
// transport's removal after the child failed too: on the operator's PC (2026-10-21) every
// render whose Chromium hung at shutdown left its whole profile, 143 files and 2.7 MB. The
// transport keeps the folders it made and could not remove, and tries each once more before
// its next render and as its process exits. It touches no folder it did not make (ADR-0185).
test('a render\'s folder still held when the render ends is removed by a later render or at exit, and no other folder is touched', async () => {
  await inPrivateTemp(async (temp) => {
    const other = fs.mkdtempSync(path.join(temp, 'fp-render-'));
    const folders = [];
    const stuck = new Set();
    const attempts = [];
    const remove = (dir, options = {}) => {
      if (!dir) return true;
      if (folders.includes(dir)) attempts.push([dir, options.retries ?? 'retried']);  // another test's leftovers are not this one's to count
      if (stuck.has(dir)) return false;
      try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
    };
    const spawn = (cmd, argv, options) => {
      folders.push(JSON.parse(options.input).folder);
      return { status: 0, stdout: JSON.stringify({ status: 0, stdout: '<html></html>', stderr: '', refused: [] }), stderr: '' };
    };
    const render = (hold) => {
      const r = renderGuarded('/opt/chrome', [], { url: 'https://x.invalid/a', env: {}, spawn: (...a) => { const out = spawn(...a); if (hold) stuck.add(folders.at(-1)); return out; }, nodePath: '/opt/node', remove });
      assert.equal(r.status, 0, 'the render\'s result depends on its folder\'s removal');
    };
    render(true);
    const [held] = folders;
    assert.ok(fs.existsSync(held), 'the held folder is still there, as the browser still holds it');
    assert.deepEqual(attempts, [[held, 'retried']]);
    stuck.delete(held);  // the browser has gone
    render(false);
    assert.equal(fs.existsSync(held), false, 'the next render did not try the folder left behind again');
    assert.deepEqual(attempts.slice(1), [[held, 0], [folders[1], 'retried']], 'the folder left behind is tried once, without waiting, before the next render');
    render(false);
    assert.equal(attempts.filter(([dir]) => dir === held).length, 2, 'a folder removed was tried again');
    assert.ok(fs.existsSync(other), 'a folder this process did not make was touched');
    assert.deepEqual(fs.readdirSync(temp), [path.basename(other)]);
  });
  // At exit: a process whose last render's folder was held removes it as it exits, once the
  // browser has let it go.
  const temp = tempDir('fp-exit-temp-');
  const script = path.join(tempDir('fp-exit-script-'), 'last.mjs');
  fs.writeFileSync(script, `
import { renderGuarded } from ${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'browser-transport.mjs')).href)};
let folder;
const spawn = (cmd, argv, options) => { folder = JSON.parse(options.input).folder; return { status: 0, stdout: '{"status":0}', stderr: '' }; };
renderGuarded('/opt/chrome', [], { url: 'https://x.invalid/a', env: {}, spawn, nodePath: '/opt/node', remove: (dir) => !dir });
process.stdout.write(folder);
`);
  const last = childProcess.spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp } });
  assert.equal(last.status, 0, last.stderr);
  assert.match(last.stdout, /fp-render-/, 'the render was given no folder');
  assert.equal(fs.existsSync(last.stdout), false, 'the folder the last render left behind outlived its process');
  assert.deepEqual(fs.readdirSync(temp), []);
});

// The previous fixture measured `node -e 0`, then relied on a different ESM child's boot
// fitting around an artificial sleep. A 434 ms sample gave a 2170 ms allowance, but that
// child made no request before it expired (2026-10-09). Its mute case also bounded setup
// and cleanup rather than the browser's clock. Control this clock and the child here;
// real HTTP still drives the guard's first-request callback. The neighbouring tests keep
// native child-process coverage, including stderr, net logs and guarded navigation.
test('the render timeout starts at the browser\'s first request, and the launch is allowed as long again', async () => {
  const held = new Map();
  const responses = new Set();
  const pages = http.createServer((req, res) => {
    responses.add(res);
    const receipt = held.get(req.url);
    if (!receipt) { res.writeHead(404); res.end('no such page'); return; }
    receipt.resolve(res);
  });
  // The harness arms its real watchdog when this first await returns the callback's
  // promise. Install the scoped doubles only after listening has completed.
  await new Promise((resolve, reject) => { pages.once('error', reject); pages.listen(0, '127.0.0.1', resolve); });
  const original = { spawn: childProcess.spawn, kill: process.kill, now: Date.now,
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const timeout = 1000;
  let now = 0;
  let nextPid = 2_000_000_000;
  let nextSpawn = null;
  const timers = new Map();
  const ownedTimers = new Set();
  const children = new Map();
  const renders = [];
  const requests = new Set();
  const answers = [];
  const signals = [];
  const signal = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    const receipt = { promise, settled: false, resolve(value) {
      if (!receipt.settled) { receipt.settled = true; resolve(value); }
    } };
    signals.push(receipt);
    return receipt;
  };
  const closeChild = (child, status = 0, exitSignal = null) => {
    if (child.closed) return;
    child.closed = true;
    child.stdout.end(); child.stderr.end();
    // Model the close after both pipes drain. The native-child cases cover the separate
    // exit event and its grace; emitting only close keeps this test about the deadlines.
    child.emit('close', status, exitSignal);
  };
  const killChild = (child, exitSignal = 'SIGTERM') => {
    child.kills += 1;
    child.killTimes.push(now);
    // A child marked unkillable is one the kill has not yet ended: the OS took it at its word.
    if (!child.unkillable) closeChild(child, null, exitSignal);
    return true;
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers].filter(([, timer]) => timer.at <= until)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [handle, timer] = next;
      timers.delete(handle); now = timer.at; timer.fn(...timer.args);
    }
    now = until;
  };
  const start = async (route) => {
    assert.equal(timers.size, 0, 'the previous render left its deadline armed');
    now = 0;
    const ready = signal();
    const run = { ready, url: `http://127.0.0.1:${pages.address().port}${route}`, child: null, port: null };
    nextSpawn = run;
    run.promise = renderThroughGuard({ binary: process.execPath,
      args: ['controlled-browser', '--dump-dom', run.url], url: run.url, allowInternal: true, timeout });
    renders.push(run.promise);
    run.promise.catch(() => {});
    await Promise.race([ready.promise, run.promise.then(() => {
      throw new Error('the render ended before it spawned the controlled browser');
    })]);
    assert.ok(run.child, 'the controlled browser was not spawned');
    return run;
  };
  const request = async (run) => {
    const receipt = signal();
    held.set(new URL(run.url).pathname, receipt);
    const answer = new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: run.port, path: run.url,
        headers: { host: new URL(run.url).host } }, (res) => {
        responses.add(res);
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
        res.on('error', reject);
        res.on('aborted', () => reject(new Error('the guarded response was aborted')));
      });
      requests.add(req);
      req.on('error', reject);
      req.once('close', () => requests.delete(req));
      req.end();
    });
    answers.push(answer); answer.catch(() => {});
    const res = await Promise.race([receipt.promise,
      answer.then(() => { throw new Error('the proxy answered before the page received its request'); }),
      run.promise.then(() => { throw new Error('the browser ended before the page received its request'); })]);
    assert.ok(res, 'the page did not receive its request');
    return { res, answer };
  };
  try {
    childProcess.spawn = (binary, args) => {
      assert.equal(binary, process.execPath);
      assert.ok(nextSpawn, 'unexpected child spawn');
      const run = nextSpawn; nextSpawn = null;
      const proxy = args.map((arg) => /^--proxy-server=127\.0\.0\.1:(\d+)$/.exec(arg)).find(Boolean);
      assert.ok(proxy, 'the browser was not given the real guard');
      const child = Object.assign(new EventEmitter(), { pid: nextPid++, stdout: new PassThrough(),
        stderr: new PassThrough(), closed: false, kills: 0, killTimes: [] });
      child.kill = () => killChild(child);
      children.set(child.pid, child);
      run.child = child; run.port = Number(proxy[1]); run.ready.resolve(run);
      return child;
    };
    process.kill = (pid, exitSignal) => {
      const child = children.get(-pid);
      assert.ok(child, `unexpected process-group kill: ${pid}`);
      return killChild(child, exitSignal);
    };
    Date.now = () => now;
    globalThis.setTimeout = (fn, ms, ...args) => {
      // The guard's deadline and the kill's grace are the only durations controlled here.
      // Other timers, including the harness's default 60000 ms watchdog, remain real.
      if (ms !== timeout && ms !== KILL_GRACE_MS) return original.setTimeout(fn, ms, ...args);
      const handle = { unref() { return this; } };
      ownedTimers.add(handle); timers.set(handle, { at: now + ms, fn, args });
      return handle;
    };
    globalThis.clearTimeout = (handle) => {
      if (ownedTimers.has(handle)) timers.delete(handle);
      else original.clearTimeout(handle);
    };
    syncBuiltinESMExports();

    const whole = await start('/whole');
    advance(600);
    const page = await request(whole);
    advance(500);
    assert.equal(whole.child.kills, 0, 'the launch deadline was not reset by the first request');
    page.res.writeHead(200, { 'content-type': 'text/html' }); page.res.end('<html><body>slow but whole</body></html>');
    const answered = await page.answer;
    assert.equal(answered.status, 200);
    whole.child.stdout.write(answered.body); closeChild(whole.child);
    const complete = await whole.promise;
    assert.equal(complete.errorCode, null);
    assert.match(complete.stdout, /slow but whole/);
    assert.equal(complete.startupMs, 600);
    assert.equal(complete.elapsedMs, 1100, 'the page finished beyond the original launch deadline');

    const stalled = await start('/stalled');
    advance(600);
    await request(stalled);
    advance(999);
    assert.equal(stalled.child.kills, 0, 'the render was killed before its own allowance expired');
    advance(1);
    assert.equal(stalled.child.kills, 1, 'a first request granted an unbounded render');
    assert.deepEqual(stalled.child.killTimes, [1600]);
    const late = await stalled.promise;
    assert.equal(late.errorCode, 'ETIMEDOUT');
    assert.equal(late.startupMs, 600);
    assert.equal(late.elapsedMs, 1600);

    const mute = await start('/mute');
    advance(999);
    assert.equal(mute.child.kills, 0, 'a browser without a request lost part of its launch allowance');
    advance(1);
    assert.equal(mute.child.kills, 1, 'a browser without a request received a second allowance');
    assert.deepEqual(mute.child.killTimes, [1000]);
    const silent = await mute.promise;
    assert.equal(silent.errorCode, 'ETIMEDOUT');
    assert.equal(silent.startupMs, null);
    assert.equal(silent.elapsedMs, 1000);

    // A browser the kill does not end at once is reported a grace later, with the page it had
    // printed. On the operator's Windows PC (2026-10-21) Chromium printed the whole page, did not
    // exit, and took 15 s to more than 35 s to go after the kill; the guard child waited for the
    // exit past the parent's allowance, and the parent threw the page away with it (ADR-0119).
    const stuck = await start('/stuck');
    stuck.child.unkillable = true;
    advance(600);
    await request(stuck);
    stuck.child.stdout.write('<html><body>printed before the kill</body></html>');
    let reported = false;
    stuck.promise.then(() => { reported = true; }, () => {});
    const real = (ms) => new Promise((resolve) => original.setTimeout(resolve, ms));
    await real(50);
    advance(1000);
    assert.equal(stuck.child.kills, 1, 'the stalled render was not killed at its deadline');
    advance(KILL_GRACE_MS - 1);
    await real(200);
    assert.equal(reported, false, 'the render was reported before the kill had its grace');
    advance(1);
    await Promise.race([stuck.promise, real(5000)]);
    assert.equal(reported, true, 'a browser the kill did not end held the render past the grace, and the parent would throw the page away');
    const hung = await stuck.promise;
    assert.equal(hung.errorCode, 'ETIMEDOUT');
    assert.match(hung.stdout, /printed before the kill/, 'the page read before the kill was not reported');
    assert.equal(hung.elapsedMs, 1600 + KILL_GRACE_MS);
    assert.equal(timers.size, 0, 'a finished render left its deadline armed');
  } finally {
    try {
      for (const child of children.values()) closeChild(child);
      for (const req of requests) req.destroy();
      for (const res of responses) res.destroy();
      for (const receipt of signals) receipt.resolve(null);
      await Promise.allSettled(renders);
      await Promise.allSettled(answers);
    } finally {
      childProcess.spawn = original.spawn; process.kill = original.kill; Date.now = original.now;
      globalThis.setTimeout = original.setTimeout; globalThis.clearTimeout = original.clearTimeout;
      syncBuiltinESMExports(); timers.clear(); ownedTimers.clear();
      for (const child of children.values()) { child.stdout.destroy(); child.stderr.destroy(); }
      pages.closeAllConnections?.();
      await new Promise((resolve) => pages.close(resolve));
    }
  }
});

/**
 * Two page servers in a process of their own: the transport blocks this one in spawnSync while
 * the guard child renders, so a server here would never answer. `inner` holds the page a page
 * on `outer` leads to. Resolves with both bases; `close` ends the process.
 */
const PAGES = `
import http from 'node:http';
const page = (body) => '<html><head><title>Plain</title></head><body><main><p>' + body + '</p></main></body></html>';
const inner = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page('SECRET-TOKEN')); });
inner.listen(0, '127.0.0.1', () => {
  const to = 'http://127.0.0.1:' + inner.address().port + '/secret';
  const outer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url === '/jump') res.end('<html><body><script>location.href=\\'' + to + '\\'</script>waiting</body></html>');
    else if (req.url === '/meta') res.end('<html><head><meta http-equiv="refresh" content="0;url=' + to + '"></head><body>waiting</body></html>');
    else res.end(page('A plain page rendered through the guard, with enough words to be graded as content. '.repeat(20)));
  });
  outer.listen(0, '127.0.0.1', () => process.stdout.write('PORTS ' + inner.address().port + ' ' + outer.address().port + '\\n'));
});
`;
async function pagesProcess() {
  const file = path.join(tempDir('fp-guard-pages-'), 'pages.mjs');
  fs.writeFileSync(file, PAGES);
  const proc = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ports = await new Promise((resolve, reject) => {
    let out = '';
    proc.stdout.on('data', (d) => { out += d; const m = out.match(/PORTS (\d+) (\d+)/); if (m) resolve([Number(m[1]), Number(m[2])]); });
    proc.on('exit', (code) => reject(new Error(`the page server exited ${code}`)));
  });
  return { innerPort: ports[0], inner: `http://127.0.0.1:${ports[0]}`, outer: `http://127.0.0.1:${ports[1]}`, close: () => proc.kill() };
}

/**
 * A stand-in browser: a Node script that takes Chromium's flags, requests the URL through the
 * proxy the flags name, follows one `location.href='...'` the page sets, and prints what it
 * ends on - the child's plumbing and the transport's reading of it, with no Chromium.
 */
function fakeBrowser() {
  const file = path.join(tempDir('fp-fake-browser-'), 'browser.mjs');
  fs.writeFileSync(file, `
import http from 'node:http';
import net from 'node:net';
const args = process.argv.slice(2);
const proxy = Number(args.find((a) => a.startsWith('--proxy-server=')).split(':').pop());
if (!args.includes('--proxy-bypass-list=<-loopback>')) { process.stderr.write('FATAL: loopback would bypass the proxy'); process.exit(3); }
// --fp-reset-connect=<host:port>: what a real browser does with a preconnect it gives up on -
// a CONNECT, then a TCP reset the moment the guard's answer starts arriving.
const reset = (args.find((a) => a.startsWith('--fp-reset-connect=')) ?? '').split('=')[1];
if (reset) await new Promise((resolve) => {
  const s = net.connect(proxy, '127.0.0.1', () => { s.write('CONNECT ' + reset + ' HTTP/1.1\\r\\nHost: ' + reset + '\\r\\n\\r\\n'); s.once('data', () => { s.resetAndDestroy(); setTimeout(resolve, 60); }); });
  s.on('error', () => resolve());
});
const get = (url) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port: proxy, path: url, headers: { host: new URL(url).host } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve(b)); });
  req.on('error', (e) => resolve('ERR ' + e.message));
  req.end();
});
let body = await get(args.at(-1));
const jump = /location\\.href='([^']+)'/.exec(body);
if (jump) body = await get(jump[1]);
process.stdout.write(body);
`);
  return file;
}

// Fable's review, 2026-12-24, F-2 (ADR-0299), through the real child of each free route: names answered by a stand-in resolver, and an
// upstream proxy that serves the page, so nothing here is connected to but it.
test('each free route hands its child how a page a search found is judged: a made-up address goes through, one inside does not', async () => {
  const dir = tempDir('fp-found-page-');
  const page = `<html><head><title>Limits</title></head><body><main><p>${'The free plan allows 100 requests per minute for each key. '.repeat(30)}</p></main></body></html>`;
  fs.writeFileSync(path.join(dir, 'proxy.mjs'), `
import http from 'node:http';
const to = 'http://www.example.com/limits';
const server = http.createServer((req, res) => {
  if (!req.url.endsWith('/moved')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(${JSON.stringify(page)}); return; }
  res.writeHead(302, { 'content-type': 'text/html', location: to });
  res.end("<html><body><script>location.href='" + to + "'</script></body></html>");
});
server.on('connect', (req, socket) => { socket.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n'); server.emit('connection', socket); });
server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`);
  fs.writeFileSync(path.join(dir, 'names.mjs'), `
import dns from 'node:dns';
import net from 'node:net';
const real = dns.lookup;
const answers = process.env.FP_TEST_ANSWERS.split(' ').map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
dns.promises.lookup = async () => answers;
dns.lookup = (host, opts, cb) => (net.isIP(host) ? real(host, opts, cb) : opts.all ? cb(null, answers) : cb(null, answers[0].address, answers[0].family));
`);
  const proxy = spawn(process.execPath, [path.join(dir, 'proxy.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((resolve, reject) => {
      proxy.stdout.on('data', (d) => resolve(Number(/PORT (\d+)/.exec(String(d))[1])));
      proxy.on('exit', (code) => reject(new Error(`the proxy exited ${code}`)));
    });
    const fake = fakeBrowser();
    // It moves on to another name, which is judged as the first is.
    const url = 'http://docs.example.com/moved';
    const routes = {
      'http-keyless': (env, options) => httpKeyless.runScrape(url, { env, ...options }),
      browser: (env, options) => browser.runScrape(url, { env, browserPath: process.execPath, render: (b, a, o) => renderGuarded(b, [fake, ...a], o), ...options }),
    };
    const found = { allowInternalRedirects: false, allowMadeUpAddresses: true };
    for (const [name, fetchPage] of Object.entries(routes)) {
      const under = (answers, options) => fetchPage({ PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', TEMP: process.env.TEMP ?? '', TMPDIR: process.env.TMPDIR ?? '',
        HTTP_PROXY: `http://127.0.0.1:${port}`, NODE_OPTIONS: `--import ${pathToFileURL(path.join(dir, 'names.mjs')).href}`, FP_TEST_ANSWERS: answers }, options);
      const kept = under('198.18.0.7 fc00::7', found);
      assert.equal(kept.ok, true, `${name}: ${kept.error}`);
      assert.match(kept.markdown, /100 requests per minute/, name);
      for (const [answers, options, says] of [
        ['198.18.0.7 10.0.0.5', found, /resolves to 10\.0\.0\.5, an internal address/],
        ['198.18.0.7', { allowInternalRedirects: false }, /resolves to 198\.18\.0\.7, an internal address/],
      ]) {
        const refused = under(answers, options);
        assert.equal(refused.ok, false, `${name}: ${answers} was fetched`);
        assert.match(refused.error, says, name);
      }
    }
  } finally { proxy.kill(); }
});

// A LIVE /stalled run of 2026-10-21 under load (ADR-0188): the parent gave the guard child up at
// 2 x timeout + 10 s though every part after the kill was bounded. The child's own boot, before it
// launched the browser, was in none of the times the parent counts. The launch allowance now runs
// from the child's start.
test('the launch allowance runs from the guard child\'s own start, so its boot is inside what the parent counts', async () => {
  const browser = profileBrowser();
  const said = path.join(tempDir('fp-profile-said-'), 'said.json');
  const url = 'http://127.0.0.1:9/none';
  const args = [browser, `--fp-said=${said}`, '--fp-hang', '--dump-dom', url];
  await inPrivateTemp(async (temp) => {
    // In process: a caller that has spent 4 s of a 6 s allowance leaves the launch 2 s.
    const late = await renderThroughGuard({ binary: process.execPath, args, url, allowInternal: true, timeout: 6000, since: performance.now() - 4000 });
    assert.equal(late.errorCode, 'ETIMEDOUT', JSON.stringify(late));
    assert.ok(late.elapsedMs < 4500, `the launch was given the whole allowance after 4 s of it had gone: ${late.elapsedMs} ms`);
    // Through the child: a boot held for 2 s (a preloaded busy-wait) comes out of the launch allowance.
    const hold = 'data:text/javascript,const until=Date.now()+2000;while(Date.now()<until);';
    const job = { binary: process.execPath, args, url, allowInternalRedirects: true, timeout: 5000 };
    const run = childProcess.spawnSync(process.execPath, ['--import', hold, path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')], { input: JSON.stringify(job), encoding: 'utf8', windowsHide: true });
    const report = JSON.parse(run.stdout || '{}');
    assert.equal(report.errorCode, 'ETIMEDOUT', `${run.stdout}\n${run.stderr}`);
    assert.ok(report.elapsedMs < 4000, `the child's 2 s boot was not taken from the launch allowance: ${report.elapsedMs} ms`);
    assert.deepEqual(fs.readdirSync(temp), [], 'a render left its folder in the temp folder');
  });
});

// Break-test of the change above (2026-10-21): the time spent was taken from the wall clock, so a
// step of it while the child started - a time sync after the PC woke - killed the browser at once.
// It is counted on the monotonic clock, as the parent's own cutoff is.
test('the launch allowance is counted on the monotonic clock: a step of the wall clock does not shorten it', async () => {
  const browser = profileBrowser();
  const said = path.join(tempDir('fp-profile-said-'), 'said.json');
  const url = 'http://127.0.0.1:9/none';
  const args = [browser, `--fp-said=${said}`, '--fp-hang', '--dump-dom', url];
  const wall = Date.now;
  await inPrivateTemp(async (temp) => {
    const since = performance.now();
    Date.now = () => wall() + 3_600_000;
    let report;
    try { report = await renderThroughGuard({ binary: process.execPath, args, url, allowInternal: true, timeout: 2000, since }); } finally { Date.now = wall; }
    const took = performance.now() - since;
    assert.equal(report.errorCode, 'ETIMEDOUT', JSON.stringify(report));
    assert.ok(took >= 1800, `a step of the wall clock by an hour cut the launch allowance: killed after ${Math.round(took)} ms of 2000`);
    assert.deepEqual(fs.readdirSync(temp), [], 'a render left its folder in the temp folder');
  });
});

test('through the child, a page that navigates inward by script lands on the refusal, and the transport says so', async () => {
  const pages = await pagesProcess();
  const fake = fakeBrowser();
  const render = (b, a, o) => renderGuarded(process.execPath, [fake, ...a], o);
  try {
    // The URL asked for is 127.0.0.1 - internal - so the operator's decision is stated: public.
    const jumped = await renderThroughGuard({ binary: process.execPath, args: [fake, ...browserArgs(`${pages.outer}/jump`, { uid: 1000 })], url: `${pages.outer}/jump`, allowInternal: false, timeout: 20_000 });
    assert.equal(jumped.status, 0, jumped.stderr);
    assert.match(jumped.stdout, new RegExp(REFUSAL_MARKER), 'the navigation inward reached the page');
    assert.doesNotMatch(jumped.stdout, /SECRET-TOKEN/);
    assert.deepEqual(jumped.refused.map((r) => r.host), [`127.0.0.1:${pages.innerPort}`]);
    // The child reports the guard's whole record, as a timeline from the launch: what was
    // asked, when, how long it took, and how it ended (2026-10-01: a Windows run stalled 28 s
    // with nothing pending at the guard, so where the time went is the next question).
    assert.deepEqual(jumped.seen.map((e) => [e.kind, e.target, e.outcome]), [
      ['http', `${pages.outer}/jump`, '200'],
      ['http', `${pages.inner}/secret`, 'refused'],
    ], JSON.stringify(jumped.seen));
    for (const e of jumped.seen) { assert.ok(e.startedMs >= 0 && e.ms >= 0, JSON.stringify(e)); }
    assert.ok(jumped.elapsedMs > 0 && jumped.seen[0].startedMs <= jumped.elapsedMs);
    // And how the origin framed what it answered, which the transport grades by (the phase-2 review of the transports,
    // round 2, 2026-11-14, F8); a refused request was answered by no origin.
    assert.deepEqual(jumped.seen.map((e) => e.framed), [true, undefined], JSON.stringify(jumped.seen));

    // The same, as the transport reports it: the render goes through the real child process.
    const refused = browser.scrape(`${pages.outer}/jump`, { render, browserPath: process.execPath, env: {}, allowInternalRedirects: false, timeout: 20_000 });
    assert.equal(refused.ok, false, JSON.stringify(refused));
    assert.match(refused.error, new RegExp(`127\\.0\\.0\\.1:${pages.innerPort} - 127\\.0\\.0\\.1 is an internal address`));
    assert.doesNotMatch(JSON.stringify(refused), /SECRET-TOKEN/);

    const plain = browser.scrape(`${pages.outer}/plain`, { render, browserPath: process.execPath, env: {}, allowInternalRedirects: false, timeout: 20_000 });
    assert.equal(plain.ok, true, plain.error);
    assert.equal(plain.title, 'Plain');
  } finally { pages.close(); }
});

test('LIVE: a real Chromium cannot be led into this machine\'s network by a script or a meta refresh', async () => {
  const chromium = findBrowser();
  requireCapability(chromium, 'NO-BROWSER', 'no Chromium or Chrome on this host');
  const pages = await pagesProcess();
  // Nothing inherited from the machine running the suite: a configured proxy would become the guard's upstream.
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', HOME: process.env.HOME ?? '', USERPROFILE: process.env.USERPROFILE ?? '' };
  try {
    // A render that ran long is said on stderr, with the guard's whole timeline - what was
    // asked, when, how long, how it ended - and what the transport made of it: that line in a
    // CI log is the diagnosis of a stall nobody can reproduce elsewhere.
    // Chromium's own log, at INFO, rides the launch (2026-10-01: an Ubuntu CI run sat the whole
    // 45 s with the timeline EMPTY - no request ever reached the guard, and Chromium's deadline
    // never fired - so the wait is in startup, before any navigation, and only Chromium's log
    // says where). It is printed only for a render over 20 s, as the last lines before the end.
    let last;
    const render = (b, a, o) => { const args = [...a]; args.splice(-2, 0, '--enable-logging=stderr', '--v=1'); last = renderGuarded(b, args, o); return last; };
    const timeline = () => (last?.seen ?? []).map((e) => `${e.startedMs}ms ${e.kind} ${e.target} -> ${e.outcome ?? 'open'} (${e.ms}ms)`).join('; ');
    // Chromium prints its histograms at a normal exit; a killed one never gets there, so the
    // tail of a hang is its last live lines, and the histogram lines are dropped either way.
    const kept = () => String(last?.stderr ?? '').split('\n').filter((l) => l && !/^Histogram: |^\d+\s+[-.O ]+\(|^\d+\s+\.\.\. $/.test(l)).join('\n    ');
    const timed = (route, run) => { const t0 = Date.now(); const r = run(); const ms = Date.now() - t0; if (ms > 20_000) process.stderr.write(`browser-guard LIVE ${route} took ${ms} ms (browser ${last?.elapsedMs ?? '?'} ms, first request after ${last?.startupMs ?? '?'} ms, launched ${last?.startedAt ?? '?'}): ${r.error ?? r.omitted ?? 'no note'} | timeline: ${timeline()}\n  chromium log (head and tail):\n    ${kept()}\n`); return r; };
    for (const route of ['/jump', '/meta']) {
      const r = timed(route, () => browser.scrape(`${pages.outer}${route}`, { render, browserPath: chromium, env, allowInternalRedirects: false, timeout: 45_000 }));
      assert.equal(r.ok, false, `${route}: the browser reached the page it was sent to: ${JSON.stringify(r).slice(0, 300)}`);
      assert.match(r.error, new RegExp(`127\\.0\\.0\\.1:${pages.innerPort} - 127\\.0\\.0\\.1 is an internal address`), `${route}: ${r.error}`);
      assert.doesNotMatch(JSON.stringify(r), /SECRET-TOKEN/, `${route}: the internal page reached the result`);
    }
    const plain = timed('/plain', () => browser.scrape(`${pages.outer}/plain`, { render, browserPath: chromium, env, allowInternalRedirects: false, timeout: 45_000 }));
    assert.equal(plain.ok, true, `the control page failed: ${plain.error}`);
    assert.equal(plain.title, 'Plain');
    assert.match(plain.markdown, /rendered through the guard/);
  } finally { pages.close(); }
});

// ADR-0124: a full Chrome in headless mode runs its browser services whatever the flags.
// Rendering a plain local page, Chromium 141 asked the guard for the component updater's
// clock, the default search engine, accounts.google.com, the Cloud Messaging check-in and
// its push channel - nine connections no page asked for, carried as external. Flags and
// profile preferences were measured and left most of them (break-test, 2026-10-02).
test('a name asked for is judged by what it resolves to, exempt or not; under an explicit refusal the child refuses it before any launch', async () => {
  // ADR-0155, at the guard: the exemption for the host and port asked for is for the address
  // the operator spelled out. A NAME among them is still judged by its resolution, so a
  // resolver pointing the page's own name inward is refused instead of admitted as "the page".
  const rebound = await judge('rebind.example', 80, { allowInternal: false, exempt: new Set(['rebind.example:80']), lookup: fakeLookup({ 'rebind.example': '127.0.0.1' }) });
  assert.deepEqual(rebound, { refused: 'rebind.example resolves to 127.0.0.1, an internal address' });
  assert.deepEqual(await judge('localhost', 80, { allowInternal: false, exempt: new Set(['localhost:80']) }), { refused: 'localhost is this machine' });
  // The operator's own decision still admits it, and a literal address asked for is theirs.
  assert.deepEqual(await judge('rebind.example', 80, { allowInternal: true, exempt: new Set(), lookup: fakeLookup({ 'rebind.example': '127.0.0.1' }) }), { address: '127.0.0.1' });
  assert.deepEqual(await judge('127.0.0.1', 80, { allowInternal: false, exempt: new Set(['127.0.0.1:80']) }), { address: '127.0.0.1' });
  assert.deepEqual(await judge('public.example', 80, { allowInternal: false, exempt: new Set(['public.example:80']), lookup: fakeLookup({ 'public.example': '93.184.216.34' }) }), { address: '93.184.216.34' });

  // ADR-0155, before any launch: under `false` the child judges a name asked for and never
  // starts the browser. The stand-in browser here would write a marker if it ran.
  const pages = await pagesProcess();
  try {
    const marker = path.join(tempDir('fp-guard-launch-'), 'launched');
    const writer = path.join(tempDir('fp-guard-writer-'), 'browser.mjs');
    fs.writeFileSync(writer, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'launched'); process.stdout.write('<html></html>');`);
    const run = (job) => new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => resolve(JSON.parse(out)));
      child.stdin.end(JSON.stringify(job));
    });
    const byName = `http://localhost:${new URL(pages.outer).port}/plain`;
    const early = await run({ binary: process.execPath, args: [writer, '--dump-dom', byName], url: byName, allowInternalRedirects: false, timeout: 20_000 });
    assert.equal(early.errorCode, 'EINTERNAL', JSON.stringify(early));
    assert.match(early.errorMessage, /^refused to render localhost:\d+ - localhost is this machine/);
    assert.equal(early.allowInternal, false);
    assert.equal(fs.existsSync(marker), false, 'the browser was launched for a name refused before launch');
    // A literal address asked for under the same refusal is the caller's, and the browser is
    // launched for it; so is the operator's own URL under the default policy (ADR-0110).
    const literal = await run({ binary: process.execPath, args: [writer, '--dump-dom', `${pages.outer}/plain`], url: `${pages.outer}/plain`, allowInternalRedirects: false, timeout: 20_000 });
    assert.ok(!literal.errorCode, JSON.stringify(literal));
    assert.equal(fs.existsSync(marker), true, 'the browser was not launched for a literal address the caller spelled out');
    const theirs = await run({ binary: process.execPath, args: [writer, '--dump-dom', byName], url: byName, timeout: 20_000 });
    assert.ok(!theirs.errorCode, JSON.stringify(theirs));
    assert.equal(theirs.allowInternal, true);
  } finally { pages.close(); }
});

test('a literal address asked for is the caller\'s in every internal range, and refused in every range when it is not asked for', async () => {
  // ADR-0155's literal-address rule, beyond loopback: judged in process, so no packet is sent
  // into a private range, the metadata endpoint or a ULA network by the suite itself.
  const literals = ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '[fd00::1]', '[fe80::1]', '[::ffff:a01:203]'];
  for (const host of literals) {
    const bare = host.replace(/^\[|\]$/g, '');
    assert.deepEqual(await judge(host, 80, { allowInternal: false, exempt: new Set([`${bare}:80`]) }), { address: bare }, `${host}: the literal address asked for was refused`);
    assert.deepEqual(await judge(host, 80, { allowInternal: false, exempt: new Set([`${bare}:81`]) }), { refused: `${bare} is an internal address` }, `${host}: another port on the host asked for was exempt`);
    assert.deepEqual(await judge(host, 80, { allowInternal: false, exempt: new Set() }), { refused: `${bare} is an internal address` }, `${host}: an internal literal not asked for was admitted`);
    assert.deepEqual(await judge(host, 80, { allowInternal: true, exempt: new Set() }), { address: bare }, `${host}: the operator's own network was refused`);
  }
  // And a public literal is never judged internal, exempt or not.
  for (const host of ['93.184.216.34', '[2606:4700:4700::1111]']) {
    const bare = host.replace(/^\[|\]$/g, '');
    assert.deepEqual(await judge(host, 443, { allowInternal: false, exempt: new Set() }), { address: bare }, `${host} was taken for internal`);
  }
});

test('the browser\'s own service hosts are known by name, and a page\'s hosts are not among them', () => {
  for (const host of ['clients2.google.com', 'clients.google.com', 'android.clients.google.com', 'mtalk.google.com', 'alt3-mtalk.google.com',
    'accounts.google.com', 'www.google.com', 'update.googleapis.com', 'safebrowsing.googleapis.com', 'redirector.gvt1.com', 'dl.google.com', 'WWW.GOOGLE.COM.']) {
    assert.equal(isBrowserService(host), true, `${host} is the browser's, not a page's`);
  }
  for (const host of ['docs.google.com', 'fonts.googleapis.com', 'maps.googleapis.com', 'developers.google.com', 'example.com', 'google.com', '127.0.0.1']) {
    assert.equal(isBrowserService(host), false, `${host} may be a page's`);
  }
});

test('the browser\'s own service traffic is dropped at the guard: not judged, not carried, not a refusal', async () => {
  // Every name resolves to loopback, so a request that IS judged can be told apart from a
  // dropped one without reaching anything: a judged connect is refused as internal, or - when
  // the host:port is the page asked for, hence exempt - attempted and refused by the port.
  const lookup = fakeLookup({ 'mtalk.google.com': '127.0.0.1', 'clients2.google.com': '127.0.0.1', 'www.google.com': '127.0.0.1' });
  const guard = await startGuard({ lookup, exempt: ['www.google.com:1'] });
  try {
    const push = await connectVia(guard.port, 'mtalk.google.com:5228');
    assert.match(push.line, /403/, `the push channel was carried: ${push.line}`);
    assert.match(push.rest, new RegExp(DROP_MARKER));
    push.socket.destroy();
    const clock = await viaProxy(guard.port, 'http://clients2.google.com/time/1/current?cup2key=not-a-real-key');
    assert.equal(clock.status, 403);
    assert.match(clock.body, new RegExp(`${DROP_MARKER}: clients2.google.com - the browser's own service traffic`));
    assert.deepEqual(guard.refused, [], 'the browser\'s own traffic was counted as a refusal of the page');
    assert.deepEqual(guard.seen.map((e) => e.outcome), ['dropped', 'dropped']);

    // The page the operator asked for is exempt by host and port, as it is from every other
    // judgment: a page on www.google.com is still rendered, not dropped.
    const page = await connectVia(guard.port, 'www.google.com:1');
    assert.doesNotMatch(page.rest, new RegExp(DROP_MARKER), 'the page asked for was dropped as service traffic');
    page.socket.destroy();
    assert.notEqual(guard.seen[2].outcome, 'dropped');
    // The same host on another port is the browser's again.
    const other = await connectVia(guard.port, 'www.google.com:443');
    assert.match(other.rest, new RegExp(DROP_MARKER));
    other.socket.destroy();
  } finally { await guard.close(); }
});

test('LIVE: rendering a plain page, the real Chromium reaches nothing but the page - its own services are dropped', async () => {
  const chromium = findBrowser();
  requireCapability(chromium, 'NO-BROWSER', 'no Chromium or Chrome on this host');
  const pages = await pagesProcess();
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', HOME: process.env.HOME ?? '', USERPROFILE: process.env.USERPROFILE ?? '' };
  try {
    const url = `${pages.outer}/plain`;
    const r = renderGuarded(chromium, browserArgs(url, { timeout: 45_000 }), { url, env, timeout: 45_000 });
    assert.equal(r.status, 0, `the control page failed: ${r.error?.message ?? ''} ${String(r.stderr).slice(-300)}`);
    assert.match(r.stdout, /Plain/, 'the page was not rendered');
    const loopback = (target) => /^(https?:\/\/)?(127\.0\.0\.1|\[::1\]|localhost)(:|\/|$)/i.test(target);
    const beyond = (r.seen ?? []).filter((e) => !loopback(e.target));
    const carried = beyond.filter((e) => e.outcome !== 'dropped');
    assert.deepEqual(carried, [], `the browser reached beyond the page: ${JSON.stringify(carried)} - a request before the page's own is dropped by order (ADR-0125); one after it names a host BROWSER_SERVICE_HOSTS in lib/browser-guard.mjs does not, so extend the list`);
    assert.deepEqual(r.refused, [], `the browser's own traffic was counted as a refusal: ${JSON.stringify(r.refused)}`);
  } finally { pages.close(); }
});

// Fable's review, 2026-12-24, F-64, with a real browser. On a profile that says nothing of downloads it would save these files in the
// Downloads folder of whoever runs the suite, so a stand-in reads the profile first.
test('LIVE: a real Chromium saves no file a page sends it, and a page that is a file is named', async () => {
  const chromium = findBrowser();
  requireCapability(chromium, 'NO-BROWSER', 'no Chromium or Chrome on this host');
  const said = path.join(tempDir('fp-file-said-'), 'said.json');
  await renderThroughGuard({ binary: process.execPath, args: [fileBrowser(), `--fp-said=${said}`, '--dump-dom', 'http://127.0.0.1:9/none'], url: 'http://127.0.0.1:9/none', allowInternal: true, timeout: 20_000 });
  assert.equal(JSON.parse(fs.readFileSync(said, 'utf8')).preferences.download_restrictions, 3, 'the profile refuses no download: no real browser is given one');
  const pages = path.join(tempDir('fp-file-pages-'), 'pages.mjs');
  fs.writeFileSync(pages, `
import http from 'node:http';
const server = http.createServer((req, res) => {
  if (req.url === '/q3.csv') { res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="fp-live-q3.csv"' }); res.end('region,total\\n'); return; }
  res.writeHead(req.url === '/q3' ? 200 : 404, { 'content-type': 'text/html' });
  res.end('<html><head><title>Q3 report</title></head><body><main><p>' + 'Your download will start. '.repeat(80) + "</p></main><script>location.href='/q3.csv'</script></body></html>");
});
server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`);
  const proc = spawn(process.execPath, [pages], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve) => proc.stdout.once('data', (d) => resolve(Number(/PORT (\d+)/.exec(d)[1]))));
  const home = tempDir('fp-file-home-');
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', HOME: home, USERPROFILE: home };
  try {
    const at = (p, timeout) => browser.scrape(`http://127.0.0.1:${port}${p}`, { browserPath: chromium, env, allowInternalRedirects: true, timeout });
    // What it says of the download is not asked here: Chrome 154 prints a page that sent it a file, and then sometimes stays until it is
    // killed, on any profile (2026-12-25), and its log names no answer then. browser-transport.test has the words. 30 s, as the other renders of
    // a real Chromium have at least: its deadline is ten less, and at ten a page that came late under load was an empty document.
    const landing = at('/q3', 30_000);
    assert.deepEqual([landing.ok, landing.title], [true, 'Q3 report'], landing.error);
    assert.match(at('/q3.csv', 35_000).error, /^the response is a download \(text\/csv, Content-Disposition: attachment\), which the browser does not show/);
    // Where a Chromium on Linux or a Mac saves what its preferences do not refuse. On Windows the folder is the registry's, not the environment's.
    assert.equal(fs.existsSync(path.join(home, 'Downloads')), false, 'the browser saved a file a page sent');
  } finally { proc.kill(); }
});

// ADR-0125: until the page the operator asked for has been requested, nothing can be the
// page's. CI's Chrome stable opened a bare preconnect to www.gstatic.com 256 ms into a render
// of a loopback page, before the page - a host real pages use too, so no list could settle
// it (2026-10-02). The render passes `pageFirst`; a guard without it judges every request.
test('with pageFirst, a request before the page\'s own is dropped by order, and judged after it', async () => {
  const lookup = fakeLookup({ 'www.gstatic.com': '127.0.0.1', 'cdn.example': '127.0.0.1' });
  const guard = await startGuard({ lookup, exempt: ['127.0.0.1:1'], pageFirst: true });
  try {
    const early = await connectVia(guard.port, 'www.gstatic.com:443');
    assert.match(early.line, /403/);
    assert.match(early.rest, new RegExp(`${DROP_MARKER}: www.gstatic.com:443 - before the page asked for was requested`));
    early.socket.destroy();
    // The page's own request: exempt, and from here on the page is loading.
    const page = await connectVia(guard.port, '127.0.0.1:1');
    assert.doesNotMatch(page.rest, new RegExp(DROP_MARKER));
    page.socket.destroy();
    // A resource of the page's, after it: judged as always - here refused, because the fake
    // address is internal - never dropped.
    const later = await connectVia(guard.port, 'cdn.example:443');
    assert.match(later.rest, new RegExp(`${REFUSAL_MARKER}: cdn.example:443 - cdn.example resolves to 127.0.0.1, an internal address`));
    later.socket.destroy();
    assert.deepEqual(guard.seen.map((e) => e.outcome), ['dropped', 'error ECONNREFUSED', 'refused']);
    assert.equal(guard.refused.length, 1, 'the early request was counted as a refusal');
  } finally { await guard.close(); }
  // Without pageFirst - every unit test of the guard, and the judge's own contract - the
  // same early request is judged, not dropped.
  const plain = await startGuard({ lookup, exempt: ['127.0.0.1:1'] });
  try {
    const judged = await connectVia(plain.port, 'www.gstatic.com:443');
    assert.match(judged.rest, new RegExp(REFUSAL_MARKER));
    judged.socket.destroy();
  } finally { await plain.close(); }
});

// A browser resets a CONNECT it has given up on - a dropped preconnect, the 403's body still
// unread. The socket is the handler's from the 'connect' event on, listeners included, and an
// ECONNRESET with no listener is an uncaught exception: the guard child died mid-render with
// an empty report, read as "the browser exited null" (three CI legs on 2026-10-02, at random
// points of the render). The fake browser does exactly that before it loads the page.
test('a CONNECT the browser resets while the guard answers it does not take the guard down', async () => {
  const pages = await pagesProcess();
  const fake = fakeBrowser();
  try {
    const url = `${pages.outer}/plain`;
    const r = await renderThroughGuard({ binary: process.execPath, args: [fake, '--fp-reset-connect=www.gstatic.com:443', ...browserArgs(url, { uid: 1000 })], url, allowInternal: false, timeout: 20_000 });
    assert.equal(r.status, 0, `the guard did not survive the reset: ${JSON.stringify({ status: r.status, errorCode: r.errorCode ?? null, stderr: String(r.stderr ?? '').slice(-300) })}`);
    assert.match(String(r.stdout), /Plain/, 'the page was not rendered after the reset');
    assert.deepEqual(r.seen.map((e) => [e.target, e.outcome]), [['www.gstatic.com:443', 'dropped'], [url, '200']], JSON.stringify(r.seen));
    assert.deepEqual(r.refused, []);
  } finally { pages.close(); }
});

// Found while fixing the independent audit 2026-11-04, FP-045 (D-5) and FP-046 (D-7), which
// closed two gaps on the keyless and Firecrawl routes. The browser route had the first: the
// guard child judged the URL asked for only by its host, so a `file:`, `data:`, `chrome:`,
// `view-source:` or `javascript:` URL reached the browser's command line after `--dump-dom`,
// under every policy, and through `scrape` the stand-in's page came back as a partial capture. It
// is held to the keyless child's rule, in its words, before any lookup or launch (ADR-0211,
// amended 2026-11-09). The second did not hold, and is pinned here: a value that begins with
// "-" is no URL, and the child's parse refused it before any launch. The stand-in browser
// writes its argv if it is launched at all.
test('the guard child launches the browser only for an http or https URL, and never with a value that begins with "-"', () => {
  const marker = path.join(tempDir('fp-guard-launch-'), 'launched');
  const writer = path.join(tempDir('fp-guard-writer-'), 'browser.mjs');
  fs.writeFileSync(writer, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2))); process.stdout.write('<html><body>rendered</body></html>');`);
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };
  const run = (job) => JSON.parse(childProcess.spawnSync(process.execPath, [path.join(KIT_ROOT, 'lib', 'browser-guard.mjs')],
    { input: JSON.stringify(job), encoding: 'utf8', env, timeout: 20_000, windowsHide: true }).stdout || '{}');
  const launched = () => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '');
  const policy = (allowInternalRedirects) => (allowInternalRedirects === undefined ? {} : { allowInternalRedirects });
  // Under each policy: the default, the operator's opt-out, an explicit refusal.
  for (const [url, allow] of [['file:///etc/passwd', undefined], ['DATA:text/html,<h1>SECRET</h1>', undefined],
    ['chrome://version', true], ['view-source:http://127.0.0.1:9/', true], ['javascript:alert(1)', false]]) {
    const answer = run({ binary: process.execPath, args: [writer, '--dump-dom', url], url, timeout: 20_000, ...policy(allow) });
    assert.equal(launched(), '', `the browser was launched for ${url}`);
    assert.equal(answer.errorCode, 'ESCHEME', `${url}: ${JSON.stringify(answer)}`);
    assert.equal(answer.errorMessage, `a ${new URL(url).protocol} URL is not rendered - the browser transport renders only http and https pages`);
    assert.equal(answer.stdout, undefined, `${url}: a page came back`);
  }
  for (const [value, allow] of [['--remote-debugging-port=9222', undefined], [' --remote-debugging-port=9222', true]]) {
    const answer = run({ binary: process.execPath, args: [writer, '--dump-dom', value], url: value, timeout: 20_000, ...policy(allow) });
    assert.equal(launched(), '', `the browser was launched with ${JSON.stringify(value)} on its command line`);
    assert.ok(answer.errorCode, `${JSON.stringify(value)}: ${JSON.stringify(answer)}`);
  }
  // Through the transport: the refusal, in the child's words, not a browser that could not start.
  const render = (binary, args, opts) => renderGuarded(process.execPath, [writer, ...args], opts);
  const page = browser.scrape('file:///etc/passwd', { render, browserPath: 'chromium', env, timeout: 20_000, uid: 1000 });
  assert.equal(page.ok, false, 'a file: URL became a capture');
  assert.equal(page.error, 'a file: URL is not rendered - the browser transport renders only http and https pages');
  assert.equal(page.markdown, undefined);
  assert.equal(browser.scrape('--remote-debugging-port=9222', { render, browserPath: 'chromium', env, timeout: 20_000, uid: 1000 }).ok, false);
  assert.equal(launched(), '', 'the browser was launched through the transport');
});
