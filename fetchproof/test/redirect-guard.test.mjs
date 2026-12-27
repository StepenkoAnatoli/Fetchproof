// A page on the web cannot redirect the collector into this machine's own network (ADR-0110).
//
// Found 2026-09-30 (break-test, PR #176): the keyless fetch followed every redirect, so a public
// page answering `302 -> http://127.0.0.1:<port>/...` was captured - an internal admin page, or a
// cloud metadata endpoint at 169.254.169.254, became an evidence row with its tokens in it, and
// `research --url` and collect.yml take arbitrary URLs. A redirect hop into an internal address
// is refused now, unless the URL the operator asked for was itself internal.

import dns from 'node:dns';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT } from './harness.mjs';
import { judge } from '../lib/browser-guard.mjs';
import * as httpKeyless from '../lib/http-transport.mjs';
import { internalRedirectsSetting } from '../lib/runtime.mjs';

describe('redirect-guard');

// The server runs in its own process: the transport blocks this one in spawnSync.
const SERVER = `
import http from 'node:http';
const server = http.createServer((req, res) => {
  if (req.url === '/hop') { res.writeHead(302, { location: '/secret' }); res.end(); return; }
  if (req.url === '/hop-absolute') { res.writeHead(301, { location: 'http://127.0.0.1:' + server.address().port + '/secret' }); res.end(); return; }
  const body = '<html><head><title>Internal</title></head><body><main><p>' + 'SECRET-TOKEN-4b1d '.repeat(40) + '</p></main></body></html>';
  res.writeHead(200, { 'content-type': 'text/html', 'content-length': Buffer.byteLength(body) });
  res.end(body);
});
server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`;

async function withServer(fn) {
  const file = path.join(tempDir('fp-redirect-'), 'server.mjs');
  fs.writeFileSync(file, SERVER);
  const proc = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((resolve, reject) => {
      let out = '';
      proc.stdout.on('data', (d) => { out += d; const m = out.match(/PORT (\d+)/); if (m) resolve(Number(m[1])); });
      proc.on('exit', (code) => reject(new Error(`the page server exited ${code}`)));
    });
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    proc.kill();
  }
}

// Nothing inherited from the machine running the suite: a proxy would not reach loopback.
const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };

test('a redirect into an internal address is refused, and nothing behind it is captured', async () => {
  await withServer((base) => {
    // `allowInternalRedirects: false` plays the part of a PUBLIC page: the policy a public URL
    // gets, applied to a server this test can run offline.
    for (const route of ['/hop', '/hop-absolute']) {
      const r = httpKeyless.scrape(`${base}${route}`, { env, allowInternalRedirects: false });
      assert.equal(r.ok, false, `${route}: a redirect into 127.0.0.1 was followed and captured`);
      assert.match(r.error, /refused to follow a redirect .*127\.0\.0\.1/, r.error);
      assert.doesNotMatch(JSON.stringify(r), /SECRET-TOKEN/, `${route}: the internal page reached the result`);
      assert.equal(r.url, `${base}${route}`, 'the refusal is recorded against the URL that was asked for');
    }
  });
});

test('under an explicit refusal a NAME asked for is judged before any fetch; a literal address asked for is the caller\'s', async () => {
  await withServer((base) => {
    // ADR-0155: `false` judges the first URL by what its name resolves to, before fetching.
    const port = new URL(base).port;
    const byName = httpKeyless.scrape(`http://localhost:${port}/secret`, { env, allowInternalRedirects: false });
    assert.equal(byName.ok, false, 'localhost was fetched under an explicit refusal');
    assert.match(byName.error, /^refused to fetch localhost:\d+ - localhost is this machine/, byName.error);
    assert.match(byName.error, /FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1/);
    assert.doesNotMatch(JSON.stringify(byName), /SECRET-TOKEN/, 'the internal page reached the result');
    assert.equal(byName.url, `http://localhost:${port}/secret`, 'the refusal is recorded against the URL asked for');
    // The variable set to 0 is the same refusal.
    const variable = httpKeyless.scrape(`http://localhost:${port}/secret`, { env: { ...env, FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: '0' } });
    assert.equal(variable.ok, false);
    assert.match(variable.error, /^refused to fetch localhost/);
    // A literal address the caller spelled out cannot be rebound and stays the caller's: the
    // page it names is fetched, and the policy a public page gets still governs where it may
    // lead (the redirect tests above). This is the decision, not an omission.
    const literal = httpKeyless.scrape(`${base}/secret`, { env, allowInternalRedirects: false });
    assert.equal(literal.ok, true, literal.error);
    assert.match(literal.markdown, /SECRET-TOKEN/);
  });
});

test('under an explicit refusal the fetch child skips the early judgment only for a literal address, in every internal range', async () => {
  // ADR-0155: the literal-address rule is not loopback-specific. The classification is judged
  // in process for every range, and the child's skip is pinned at its source, so the suite
  // sends nothing into a private range, the metadata endpoint or a ULA network.
  // The first and the last of the site-local range, and the addresses beside it (the phase-2 review of the collection, 2026-12-26, F8).
  const siteLocal = ['[fec0::2]', '[feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff]'];
  for (const host of ['10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '[fd00::1]', '[fe80::1]', ...siteLocal]) {
    assert.match(await httpKeyless.internalTarget(host) ?? '', /is an internal address$/, `${host} was not classified as a literal internal address`);
  }
  assert.equal(await httpKeyless.internalTarget('[2606:4700::1111]'), null);
  for (const host of ['localhost', 'app.localhost']) {
    assert.match(await httpKeyless.internalTarget(host) ?? '', /is this machine$/, `${host} was not classified as this machine`);
  }
  const child = fs.readFileSync(path.join(KIT_ROOT, 'lib', 'http-transport.mjs'), 'utf8');
  assert.match(child, /if \(job\.allowInternalRedirects === false\) \{[\s\S]{0,400}net\.isIP\(.*?\) \? null : await internalTarget\(asked\.hostname, \{ allowMadeUpAddresses \}\)/,
    'the child must judge a name before fetching under an explicit refusal, and leave a literal address to the caller');
  assert.match(child, /dns\.lookup = guardedLookup\(/, 'the connection-time judgment must remain beside the early one');
});

test('an internal address the operator asked for is still fetched, redirects within it too', async () => {
  await withServer((base) => {
    const r = httpKeyless.scrape(`${base}/hop`, { env });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.url, `${base}/secret`, 'the final URL is the one recorded');
    assert.match(r.markdown, /SECRET-TOKEN/);
  });
});

test('FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1 lifts the check, and only that value does', () => {
  const jobs = [];
  const record = (_, __, opts) => { jobs.push(JSON.parse(opts.input)); return { status: 0, stdout: '{"ok":false,"error":"stub"}', stderr: '' }; };
  httpKeyless.scrape('https://example.invalid/p', { spawn: record, env: { FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: '1' } });
  httpKeyless.scrape('https://example.invalid/p', { spawn: record, env: { FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: 'yes' } });
  httpKeyless.scrape('https://example.invalid/p', { spawn: record, env: {} });
  // 'yes' does not lift it - and since #290 it is not the default either, but a refusal.
  assert.deepEqual(jobs.map((j) => j.allowInternalRedirects), [true, false, undefined]);
});

// Found 2026-10-11 (#290): every value but exactly 1 or 0 read as unset, so `=false`, `=no`,
// `=off` and `= 0` - each an operator's way to close the network - left it at the default,
// which fetches an internal URL the plan names. An unreadable value is a refusal, named.
test('FETCHPROOF_ALLOW_INTERNAL_REDIRECTS with any value but 1 or 0 refuses, and the problem names the value', () => {
  const jobs = [];
  const record = (_, __, opts) => { jobs.push(JSON.parse(opts.input)); return { status: 0, stdout: '{"ok":false,"error":"stub"}', stderr: '' }; };
  for (const value of ['yes', 'false', ' 0', 'TRUE', 'off', '']) {
    httpKeyless.scrape('https://example.invalid/p', { spawn: record, env: { FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: value } });
    assert.equal(jobs.at(-1).allowInternalRedirects, false, `${JSON.stringify(value)} did not resolve to a refusal`);
    const setting = internalRedirectsSetting({ FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: value });
    assert.equal(setting.value, false);
    assert.ok(setting.problem.includes(JSON.stringify(value)), `the problem does not name ${JSON.stringify(value)}: ${setting.problem}`);
    assert.match(setting.problem, /resolved to 0 \(refuse\)/);
  }
  for (const [value, expected] of [['1', true], ['0', false], [undefined, undefined]]) {
    const setting = internalRedirectsSetting(value === undefined ? {} : { FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: value });
    assert.equal(setting.value, expected);
    assert.equal(setting.problem, null, `${value} is a value the kit reads`);
  }
});

test('what counts as internal: loopback, private, link-local, metadata, localhost names - not the public web', async () => {
  const internal = ['127.0.0.1', '127.8.9.10', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '[::1]', '[::]', '[fd00::1]', '[fe80::1]', '[::ffff:7f00:1]', 'localhost', 'LOCALHOST', 'app.localhost', 'localhost.'];
  const external = ['8.8.8.8', '93.184.216.34', '172.32.0.1', '192.169.0.1', '[2606:4700:4700::1111]'];
  for (const host of internal) assert.ok(await httpKeyless.internalTarget(host), `${host} was not recognised as internal`);
  for (const host of external) assert.equal(await httpKeyless.internalTarget(host), null, `${host} was taken for internal`);
});

// ADR-0110 left DNS rebinding open: a name was resolved to judge it, then resolved again by
// fetch, and a hostile name server can answer "public" the first time and "internal" the
// second. The fetch child now judges the addresses fetch itself connects to: dns.lookup, which
// Node's fetch calls at connect time, is wrapped there (ADR-0114).
const fakeLookup = (answers) => (host, opts, cb) => {
  const address = answers[host] ?? '93.184.216.34';
  if (opts.all) cb(null, [{ address, family: address.includes(':') ? 6 : 4 }]);
  else cb(null, address, address.includes(':') ? 6 : 4);
};
const ask = (lookup, host, opts = { all: true }) => new Promise((resolve) => lookup(host, opts, (err, result) => resolve({ err, result })));

test('the guarded lookup refuses an internal answer, unless internal was asked for or it is the proxy', async () => {
  const { guardedLookup } = httpKeyless;
  const answers = { 'rebind.example': '127.0.0.1', 'meta.example': '169.254.169.254', 'proxy.corp': '10.0.0.8', 'public.example': '93.184.216.34' };
  const guard = guardedLookup(fakeLookup(answers), { allowInternal: () => false, exempt: ['proxy.corp'] });
  for (const opts of [{ all: true }, {}]) {
    for (const host of ['rebind.example', 'meta.example']) {
      const { err } = await ask(guard, host, opts);
      assert.equal(err?.code, 'EINTERNAL', `${host} (${JSON.stringify(opts)}) resolved inward and was connected to`);
      assert.match(err.message, new RegExp(`${host}.*${answers[host].replace(/\./g, '\\.')}`));
    }
    assert.equal((await ask(guard, 'public.example', opts)).err, null);
    assert.equal((await ask(guard, 'proxy.corp', opts)).err, null, 'the proxy itself was refused');
  }
  const asked = guardedLookup(fakeLookup(answers), { allowInternal: () => true, exempt: [] });
  assert.equal((await ask(asked, 'rebind.example')).err, null, 'an internal URL the operator asked for was refused');
});

// Fable's review, 2026-12-24, F-2 (ADR-0299): a page a search found is held to a public page's rule, and a proxy tool that keeps
// name resolution to itself answers every public name with an address it made up, 198.18.0.0/15 or fc00::/18, which that rule refuses.
test('for a page a search found a NAME may resolve to an address a proxy tool makes up, by each judgment alike, and to nothing else inside', async () => {
  const { internalTarget, guardedLookup } = httpKeyless;
  const real = dns.promises.lookup;
  /** Whether the early judgment, the fetch child's as it connects, and the browser's guard each let a name with `answers` through. */
  const verdicts = async (answers, allowMadeUpAddresses) => {
    const found = answers.map((address) => ({ address, family: net.isIP(address) }));
    const lookup = (host, opts, cb) => cb(null, found);
    dns.promises.lookup = async () => found;
    try {
      return [
        await internalTarget('docs.example.com', { allowMadeUpAddresses }) === null,
        (await ask(guardedLookup(lookup, { allowMadeUpAddresses }), 'docs.example.com')).err === null,
        !(await judge('docs.example.com', 443, { lookup, allowMadeUpAddresses })).refused,
      ];
    } finally { dns.promises.lookup = real; }
  };
  const [yes, no] = [[true, true, true], [false, false, false]];
  const madeUp = ['198.18.0.0', '198.18.0.7', '198.19.255.255', 'fc00::', 'fc00::7', 'fc00:3fff:ffff:ffff:ffff:ffff:ffff:ffff'];
  // The first address past each range, the rest of fc00::/7, Proxifier's 127.8.*.*, and this network's own.
  const inside = ['fc00:4000::', 'fdfe:dcba:9876::7', 'fd00::1', '127.8.0.5', '127.0.0.1', '10.0.0.5', '100.64.0.1', '169.254.169.254', '::1', 'fe80::1'];
  const outside = ['93.184.216.34', '198.17.255.255', '198.20.0.0', '2001:2::7'];
  for (const address of madeUp) {
    assert.deepEqual(await verdicts([address], true), yes, address);
    assert.deepEqual(await verdicts([address], false), no, `${address} went through where nothing allows it`);
    assert.match(await internalTarget(net.isIPv6(address) ? `[${address}]` : address, { allowMadeUpAddresses: true }) ?? '', /is an internal address$/, `${address} written out went through`);
    assert.ok((await judge(address, 443, { allowMadeUpAddresses: true })).refused, `${address} written out went through the guard`);
  }
  for (const address of inside) assert.deepEqual(await verdicts([address], true), no, address);
  for (const address of outside) assert.deepEqual([await verdicts([address], true), await verdicts([address], false)], [yes, yes], address);
  // A name with several addresses goes through only where each of them does.
  assert.deepEqual(await verdicts(['93.184.216.34', '198.18.0.7', 'fc00::7'], true), yes);
  for (const one of inside) assert.deepEqual(await verdicts(['198.18.0.7', '93.184.216.34', one], true), no, `beside ${one}`);
});

test('Node\'s fetch connects through the guarded lookup, so the address judged is the address used', async () => {
  const { guardedLookup } = httpKeyless;
  const dns = (await import('node:dns')).default;
  const http = (await import('node:http')).default;
  const server = http.createServer((req, res) => res.end('INTERNAL-PAGE')).listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  const original = dns.lookup;
  try {
    const url = `http://rebind.example:${server.address().port}/`;
    dns.lookup = guardedLookup(fakeLookup({ 'rebind.example': '127.0.0.1' }), { allowInternal: () => false, exempt: [] });
    const refused = await fetch(url).then((r) => r.text(), (err) => err);
    assert.ok(refused instanceof Error, `fetch connected to an internal answer: ${refused}`);
    assert.equal(refused.cause?.code, 'EINTERNAL', `fetch failed some other way: ${refused.cause?.message ?? refused.message}`);
    // The control: the same lookup, allowed, reaches the page - so the refusal above was the guard's.
    dns.lookup = guardedLookup(fakeLookup({ 'rebind.example': '127.0.0.1' }), { allowInternal: () => true, exempt: [] });
    assert.equal(await fetch(url).then((r) => r.text()), 'INTERNAL-PAGE');
  } finally {
    dns.lookup = original;
    server.close();
  }
});

test('the fetch child guards its lookups, and names the refusal', () => {
  const src = fs.readFileSync(path.join(KIT_ROOT, 'lib', 'http-transport.mjs'), 'utf8');
  const child = src.slice(src.indexOf('async function child()'));
  assert.match(child, /dns\.lookup = guardedLookup\(dns\.lookup, \{[^}]* allowMadeUpAddresses \}\)/, 'the child does not guard the lookups its fetch makes, by the rule the first judgment had (ADR-0299)');
});

// Independent audit 2026-11-04, FP-070 (D-6): `isInternal` decoded IPv4 written as IPv6 only in
// its mapped form, `::ffff:`, so an internal IPv4 address in another form that carries one - the
// NAT64 prefixes 64:ff9b::/96 and 64:ff9b:1::/48, 6to4's 2002::/16, IPv4-compatible ::/96 - was
// the public web, and a redirect to [64:ff9b::7f00:1] was attempted. Each form is judged as the
// IPv4 it carries, however it is spelled (ADR-0211), so a public address inside one stays public:
// on an IPv6-only network DNS64 answers every IPv4-only site with 64:ff9b::<its IPv4>.
test('IPv4 inside a NAT64, 6to4 or IPv4-compatible address is judged as that IPv4, however it is spelled', async () => {
  const { isInternal, internalTarget, guardedLookup } = httpKeyless;
  const internal = [
    '64:ff9b::7f00:1', '64:ff9b::127.0.0.1', '64:ff9b::a9fe:a9fe', '64:FF9B::A00:1', '0064:ff9b:0000:0000:0000:0000:7f00:0001',
    '64:ff9b:1::a00:1', '64:ff9b:1:fffe::c0a8:101',
    '2002:7f00:1::1', '2002:a9fe:a9fe::1', '2002:c0a8:101:1::1', '2002:a00:1:0:0:0:0:1',
    '::7f00:1', '::127.0.0.1', '::a00:5', '0:0:0:0:0:0:a9fe:a9fe', '64:ff9b::7f00:1%eth0',
    // Unchanged: the mapped form, and the unspecified and loopback addresses ::/127 holds.
    '::ffff:7f00:1', '::ffff:127.0.0.1', '::1', '::',
  ];
  const external = ['64:ff9b::808:808', '64:ff9b::93.184.216.34', '64:ff9b:1::808:808', '2002:808:808::1', '::808:808', '::ffff:808:808',
    // The low 32 bits of any other prefix are not an IPv4 address.
    '2606:4700::7f00:1', '2001:db8::a00:1', '64:ff9b:2::7f00:1'];
  for (const address of internal) assert.equal(isInternal(address), true, `${address} was taken for the public web`);
  for (const address of external) assert.equal(isInternal(address), false, `${address} was taken for internal`);
  // As a redirect names it: the URL parser writes the IPv4 in hex.
  for (const literal of ['[64:ff9b::127.0.0.1]', '[2002:7f00:1::1]', '[::127.0.0.1]']) {
    const host = new URL(`http://${literal}/`).hostname;
    assert.match(await internalTarget(host) ?? '', /is an internal address$/, `${host} was followed as the public web`);
  }
  assert.equal(await internalTarget(new URL('http://[64:ff9b::8.8.8.8]/').hostname), null);
  // At connection time, a name's answer is judged the same way (ADR-0114).
  const answers = { 'nat64.example': '64:ff9b::a9fe:a9fe', 'sixtofour.example': '2002:7f00:1::1', 'dns64.example': '64:ff9b::5db8:d822' };
  const guard = guardedLookup(fakeLookup(answers), { allowInternal: () => false, exempt: [] });
  for (const host of ['nat64.example', 'sixtofour.example']) {
    assert.equal((await ask(guard, host)).err?.code, 'EINTERNAL', `${host} (${answers[host]}) was connected to`);
  }
  assert.equal((await ask(guard, 'dns64.example')).err, null, 'a DNS64 answer for a public address was refused');
});
