// What the runtime seams promise about a fetched body: it is read in the charset the server
// declared, a byte-order mark outranks that declaration, and a charset the decoder does not
// know is named to the caller - never silently read as UTF-8.
//
// Found 2026-10-03 (output-reliability audit, G7): `boundedText` decoded every body with
// `new TextDecoder()` - UTF-8 - whatever Content-Type said. A `text/plain;
// charset=windows-1252` page holding byte 0x80 came back with U+FFFD where the euro sign
// was, and nothing recorded that the capture was not the page.

import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT } from './harness.mjs';
import { nodeCannotRun } from '../lib/node-floor.mjs';
import { boundedText, boundedBody, charsetOf, decoderFor, nodeLine, nodeDecodesWindows1252 } from '../lib/runtime.mjs';
import * as runtime from '../lib/runtime.mjs';
import * as httpKeyless from '../lib/http-transport.mjs';

describe('runtime');

const served = (bytes, contentType) => new Response(
  Uint8Array.from(bytes),
  { headers: contentType === undefined ? {} : { 'content-type': contentType } },
);
const utf8 = (text) => [...new TextEncoder().encode(text)];

test('G7: charsetOf reads the charset parameter, whatever its case or quoting', () => {
  assert.equal(charsetOf('text/plain; charset=windows-1252'), 'windows-1252');
  assert.equal(charsetOf('text/html;CHARSET="ISO-8859-1"'), 'iso-8859-1');
  assert.equal(charsetOf("text/html; charset='utf-8'"), 'utf-8');
  assert.equal(charsetOf('text/html; boundary=x; charset=UTF-8 ; q=1'), 'utf-8');
  assert.equal(charsetOf('application/json'), '', 'no parameter, no label');
  assert.equal(charsetOf(''), '');
  assert.equal(charsetOf(undefined), '');
});

test('G7: a windows-1252 body is decoded by its declared charset', async () => {
  const { text } = await boundedBody(served([0x50, 0x72, 0x69, 0x63, 0x65, 0x3a, 0x20, 0x80, 0x35], 'text/plain; charset=windows-1252'), 'the page');
  assert.equal(text, 'Price: €5', 'byte 0x80 is the euro sign in windows-1252, not U+FFFD');
});

test('G7: an iso-8859-1 body is decoded by its declared charset', async () => {
  const { text } = await boundedBody(served([0x63, 0x61, 0x66, 0xE9], 'text/plain; charset=ISO-8859-1'), 'the page');
  assert.equal(text, 'café');
});

test('G7: a byte-order mark outranks the declared charset, and is not kept', async () => {
  const utf8Bom = (await boundedBody(served([0xEF, 0xBB, 0xBF, ...utf8('café')], 'text/plain; charset=windows-1252'), 'the page')).text;
  assert.equal(utf8Bom, 'café', 'a UTF-8 BOM means UTF-8, whatever the header says, and the BOM is not part of the text');
  const utf16le = await boundedBody(served([0xFF, 0xFE, 0x41, 0x00, 0xE9, 0x00], 'text/plain; charset=windows-1252'), 'the page');
  assert.equal(utf16le.text, 'Aé');
  assert.equal(utf16le.charset, 'utf-16le');
  assert.equal(utf16le.fallback, '', 'a BOM is a decision, not a fallback');
  const utf16be = await boundedBody(served([0xFE, 0xFF, 0x00, 0x41], 'text/plain'), 'the page');
  assert.equal(utf16be.text, 'A');
  assert.equal(utf16be.charset, 'utf-16be');
});

test('G7: an unknown charset label falls back to UTF-8, and the fallback is named to the caller', async () => {
  // The body holds a byte outside ASCII: only then can a reading differ (review, 2026-10-03).
  const body = await boundedBody(served(utf8('ok €'), 'text/plain; charset=x-nope'), 'the page');
  assert.equal(body.text, 'ok €');
  assert.equal(body.charset, 'utf-8', 'the decoder actually used, not the one declared');
  assert.match(body.fallback, /x-nope/, `the fallback names the label the server declared: ${body.fallback}`);
  assert.match(body.fallback, /UTF-8/, `the fallback says what was used instead: ${body.fallback}`);
  assert.match(body.fallback, /the page/, 'the fallback names the body, as the size refusal does');
  assert.equal(await boundedText(served(utf8('ok €'), 'text/plain; charset=x-nope'), 'the page'), 'ok €',
    'boundedText still returns the text alone');

  const known = decoderFor('text/plain; charset=windows-1252', Uint8Array.of(0x80));
  assert.equal(known.charset, 'windows-1252');
  assert.equal(known.fallback, '');
  const unknown = decoderFor('text/plain; charset=x-nope', Uint8Array.of(0xC3, 0xA9));
  assert.equal(unknown.charset, 'utf-8');
  assert.match(unknown.fallback, /x-nope/);
});

// A legacy label on UTF-8 bytes is the common misconfiguration (Apache's AddDefaultCharset
// on a server that writes UTF-8): read as declared, `café` became `cafÃ©`, which is what the
// previous always-UTF-8 reading got right by accident. Bytes that form a valid multi-byte
// UTF-8 sequence are almost never intended as Latin-1 text, so UTF-8 is preferred for them
// and the declared charset is used only when the bytes are not valid UTF-8 (lead's addition
// to G7, 2026-10-03).
test('G7: a legacy charset declared over bytes that are valid multi-byte UTF-8 is read as UTF-8', async () => {
  const body = await boundedBody(served([0x63, 0x61, 0x66, 0xC3, 0xA9], 'text/html; charset=iso-8859-1'), 'the page');
  assert.equal(body.text, 'café', 'a mislabelled UTF-8 page reads as UTF-8');
  assert.equal(body.charset, 'utf-8');
  assert.equal(body.fallback, '');
  // The same label over bytes that are NOT valid UTF-8 is honoured: 0xE9 alone is Latin-1's é.
  const legacy = await boundedBody(served([0x63, 0x61, 0x66, 0xE9], 'text/html; charset=iso-8859-1'), 'the page');
  assert.equal(legacy.text, 'café');
  assert.equal(legacy.charset, 'windows-1252');
  // ASCII-only bytes decode the same either way, and keep the declared charset's name.
  const ascii = await boundedBody(served([0x63, 0x61, 0x66, 0x65], 'text/html; charset=iso-8859-1'), 'the page');
  assert.equal(ascii.text, 'cafe');
  assert.equal(ascii.charset, 'windows-1252');
});

test('G7: a UTF-8 body, declared or not, decodes exactly as it always did', async () => {
  const json = '{"name":"Zoë","price":"€5","note":"日本語"}';
  const bytes = utf8(json);
  const before = new TextDecoder().decode(Uint8Array.from(bytes));
  for (const type of [undefined, 'application/json', 'application/json; charset=utf-8', 'application/json; charset="UTF-8"', 'text/plain; charset=utf8']) {
    const body = await boundedBody(served(bytes, type), 'the response');
    assert.equal(body.text, before, `${type}: the text changed from what new TextDecoder() gave`);
    assert.equal(body.text, json);
    assert.equal(body.charset, 'utf-8', `${type}: decoded as ${body.charset}`);
    assert.equal(body.fallback, '', `${type}: a UTF-8 body is never a fallback`);
    assert.equal(await boundedText(served(bytes, type), 'the response'), json);
  }
});

// --- through the keyless child, end to end ------------------------------------------
//
// The child half of http-transport.mjs is the one caller whose result becomes a capture.
// A body it read on a fallback is not known to be the page, and the capture's completeness
// grade is where the kit records that, so the gate can see it - the same seam the size
// bound reports through (ADR-0082).

const SERVER = `
import http from 'node:http';
const server = http.createServer((req, res) => {
  if (req.url === '/win1252') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=windows-1252' });
    res.end(Buffer.from([0x50, 0x72, 0x69, 0x63, 0x65, 0x3a, 0x20, 0x80, 0x35]));
    return;
  }
  if (req.url === '/unknown-text') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=x-nope' });
    res.end(Buffer.from('plain words €', 'utf8'));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=x-nope' });
  res.end(Buffer.from('<html><head><title>T</title></head><body><main><p>' + 'word '.repeat(400) + '€</p></main></body></html>', 'utf8'));
});
server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`;

async function withServer(fn) {
  const file = path.join(tempDir('fp-charset-'), 'server.mjs');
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

test('G7: the keyless child decodes a page as declared, and a capture read on a fallback is graded partial by name', async () => {
  await withServer((base) => {
    const declared = httpKeyless.scrape(`${base}/win1252`, { env });
    assert.equal(declared.ok, true, declared.error);
    assert.equal(declared.markdown, 'Price: €5');
    assert.equal(declared.completeness, 'full', `a body read as declared is whole: ${declared.omitted}`);

    const text = httpKeyless.scrape(`${base}/unknown-text`, { env });
    assert.equal(text.ok, true, text.error);
    assert.equal(text.markdown, 'plain words €');
    assert.equal(text.completeness, 'partial', 'a body read on a fallback is not known to be the page');
    assert.match(text.omitted, /x-nope/, `the grade names the charset the server declared: ${text.omitted}`);

    const html = httpKeyless.scrape(`${base}/unknown-html`, { env });
    assert.equal(html.ok, true, html.error);
    assert.equal(html.completeness, 'partial');
    assert.match(html.omitted, /x-nope/, `the HTML grade carries the fallback beside its own reasons: ${html.omitted}`);
  });
});

// Found 2026-10-03 (review of the G7 fix). Four readings the first fix got wrong, and one
// its tests could not tell apart:
//  - a body that is not valid UTF-8 under a UTF-8 declaration, or none - the legacy page
//    that names its charset only in a <meta> tag - still read as U+FFFD silently and the
//    capture was graded full; it is now a named fallback, so the capture is partial;
//  - a UTF-16 label on an 8-bit body (no byte-order mark, no NUL byte, which UTF-16 text of a
//    page cannot avoid) decoded 120 sentences of ASCII to CJK garbage, with no fallback;
//  - an unknown label over a pure-ASCII body was graded partial though the decode was exact;
//  - `charset="utf-8` with its quote unbalanced reached the decoder as the label `"utf-8`;
//  - `boundedText`, which the JSON callers read, had started to honour a declared legacy
//    charset, where RFC 8259 makes JSON UTF-8 and the callers had always read it so.
test('G7 review: bytes that are not valid UTF-8 under a UTF-8 declaration, or none, are a named fallback', async () => {
  const bytes = [...utf8('Price: '), 0x80, ...utf8('5 per month')];
  for (const type of [undefined, 'text/html', 'text/html; charset=utf-8', 'text/html; charset=UTF-8']) {
    const body = await boundedBody(served(bytes, type), 'the page');
    assert.equal(body.text, 'Price: �5 per month', `${type}: read as UTF-8, the only reading its declaration allows`);
    assert.equal(body.charset, 'utf-8');
    assert.match(body.fallback, /not valid UTF-8/, `${type}: the fallback says why the text is not known to be the page: ${JSON.stringify(body.fallback)}`);
    assert.match(body.fallback, /the page/, 'the fallback names the body');
  }
  // Valid UTF-8 under the same declarations stays silent, as does pure ASCII.
  assert.equal((await boundedBody(served(utf8('Price: €5'), 'text/html'), 'the page')).fallback, '');
  assert.equal((await boundedBody(served(utf8('Price: 5'), undefined), 'the page')).fallback, '');
});

test('G7 review: a UTF-16 label on a body with no byte-order mark and no NUL byte is read as UTF-8', async () => {
  const html = '<html><body><main><p>' + 'The free plan allows ten requests per minute. '.repeat(4) + '</p></main></body></html>';
  for (const label of ['utf-16', 'utf-16le', 'UTF-16BE', 'unicode', 'ucs-2']) {
    const body = await boundedBody(served(utf8(html), `text/html; charset=${label}`), 'the page');
    assert.equal(body.text, html, `${label}: an 8-bit page is read as the 8-bit page it is`);
    assert.equal(body.charset, 'utf-8');
    assert.equal(body.fallback, '', `${label}: valid UTF-8 is an exact reading, not a fallback`);
  }
  const accented = await boundedBody(served(utf8('café'), 'text/html; charset=utf-16'), 'the page');
  assert.equal(accented.text, 'café');
  // Bytes that are neither UTF-16 (no NUL) nor valid UTF-8 are read as UTF-8 and named.
  const neither = await boundedBody(served([0x63, 0x61, 0x66, 0xE9], 'text/html; charset=utf-16'), 'the page');
  assert.equal(neither.charset, 'utf-8');
  assert.match(neither.fallback, /utf-16/, `names the declared label: ${neither.fallback}`);
  assert.match(neither.fallback, /NUL/, `says why the label was not believed: ${neither.fallback}`);
  // A real UTF-16LE body without a BOM has its NUL bytes, and is decoded as declared.
  const real = await boundedBody(served([0x41, 0x00, 0xE9, 0x00, 0x20, 0x00, 0x3C, 0x00], 'text/html; charset=utf-16'), 'the page');
  assert.equal(real.text, 'Aé <');
  assert.equal(real.charset, 'utf-16le');
  assert.equal(real.fallback, '');
  // A UTF-8 byte-order mark under a UTF-16 label is still the file saying what it is
  // (mutation audit 2026-10-03: no test reached the UTF-8 BOM rule on its own).
  const bom = decoderFor('text/plain; charset=utf-16', Uint8Array.of(0xEF, 0xBB, 0xBF, 0x41));
  assert.equal(bom.charset, 'utf-8');
  assert.equal(bom.decoder.decode(Uint8Array.of(0xEF, 0xBB, 0xBF, 0x41)), 'A');
});

test('G7 review: an unknown label over pure ASCII is an exact reading, and a stray quote is not part of the label', async () => {
  const ascii = await boundedBody(served(utf8('Price: 5 per month'), 'text/html; charset=none'), 'the page');
  assert.equal(ascii.text, 'Price: 5 per month');
  assert.equal(ascii.charset, 'utf-8');
  assert.equal(ascii.fallback, '', 'no byte outside ASCII, so no reading could differ');
  const high = await boundedBody(served(utf8('Price: €5'), 'text/html; charset=none'), 'the page');
  assert.match(high.fallback, /none/, 'a byte outside ASCII under an unknown label is still named');
  assert.equal(charsetOf('text/html; charset="utf-8'), 'utf-8');
  assert.equal(charsetOf("text/html; charset=utf-8'"), 'utf-8');
  assert.equal(charsetOf('text/html; charset=""'), '');
  const unbalanced = await boundedBody(served(utf8('Price: €5'), 'text/html; charset="utf-8'), 'the page');
  assert.equal(unbalanced.text, 'Price: €5');
  assert.equal(unbalanced.fallback, '');
});

test('G7 review: boundedText reads a JSON answer as UTF-8, as its callers always did', async () => {
  // 0xE9 alone is Latin-1's é and not valid UTF-8: the capture reader honours the label,
  // the JSON reader does not, because JSON is UTF-8 (RFC 8259) and the parse decides.
  const bytes = [0x7B, 0x22, 0x6E, 0x22, 0x3A, 0x22, 0xE9, 0x22, 0x7D];
  assert.equal((await boundedBody(served(bytes, 'application/json; charset=windows-1252'), 'the response')).text, '{"n":"é"}');
  assert.equal(await boundedText(served(bytes, 'application/json; charset=windows-1252'), 'the response'), '{"n":"�"}');
  assert.equal(await boundedText(served(utf8('{"n":"é"}'), 'application/json; charset=windows-1252'), 'the response'), '{"n":"é"}');
});

// --- a fetch child's own budget -------------------------------------------------------
//
// Independent audit 2026-11-04, FP-053 (E-10): the keyless child's budget ran out as "The
// operation was aborted due to timeout", fetch's words, with no budget in them; the SerpAPI,
// SearXNG and Wayback children said the same, found while fixing it. Each says it through
// `fetchFailureWithin` now: "no answer within Ns", its own budget. Each child runs as its own
// program with a module preloaded that leaves every name lookup unanswered - so nothing connects
// anywhere, the Wayback Machine's fixed endpoint included - and that holds the child open until
// it writes its answer, since an `AbortSignal.timeout` timer does not hold a process open. Half
// a second each; no elapsed time is asserted.
test('every fetch child that runs out of its own budget says so, with the budget', () => {
  const hang = path.join(tempDir('fp-unanswered-lookups-'), 'unanswered-lookups.mjs');
  fs.writeFileSync(hang, [
    "import dns from 'node:dns';",
    'const hold = setInterval(() => {}, 1000);',
    'dns.lookup = () => {};',
    'const write = process.stdout.write.bind(process.stdout);',
    'process.stdout.write = (...args) => { clearInterval(hold); return write(...args); };',
    '',
  ].join(String.fromCharCode(10)));
  const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', NODE_OPTIONS: `--import "${pathToFileURL(hang).href}"` };
  const said = 'no answer within 0.5s - the request was abandoned; a retry may succeed';
  const rows = [
    ['http-transport.mjs', { kind: 'fetch', url: 'https://page.invalid/p', allowInternalRedirects: true, timeout: 500 }, said],
    ['serpapi.mjs', { kind: 'serpapi-search', query: 'limits', apiKey: 'offline-sentinel', timeout: 500 }, said],
    ['serpapi.mjs', { kind: 'serpapi-account', apiKey: 'offline-sentinel', timeout: 500 }, said],
    ['searxng.mjs', { kind: 'searxng-search', query: 'limits', instance: 'https://searx.invalid', timeout: 500 }, `could not reach the SearXNG instance: ${said}`],
    ['witness.mjs', { kind: 'wayback-available', url: 'https://page.invalid/p', timestamp: '20261108000000', timeout: 500 }, `could not reach the Wayback Machine: ${said}`],
  ];
  const wrong = [];
  for (const [file, job, expected] of rows) {
    const run = spawnSync(process.execPath, [path.join(KIT_ROOT, 'lib', file)], { input: JSON.stringify(job), encoding: 'utf8', timeout: 20_000, env });
    let answer = null;
    try { answer = JSON.parse(run.stdout); } catch { /* reported below */ }
    if (answer?.ok !== false || answer.error !== expected) wrong.push(`${file} ${job.kind}: ${answer ? answer.error : `no answer (${run.stdout}${run.stderr})`}`);
  }
  assert.deepEqual(wrong, [], `these children did not name their budget:\n  ${wrong.join('\n  ')}`);
});

// --- the Node line doctor reports -------------------------------------------------------
//
// The review of #442, finding 1: `nodeLine` failed a 22 only from 22.13.0 to 22.22.0, the builds
// that lose windows-1252 (ADR-0159), so doctor passed 22.0.0 to 22.12.0, below the "Node 22.22.1+
// or 24+" the READMEs state - 22.0 and 22.1 among them, which lack zlib.crc32. A Node below that
// floor fails now and the finding names it; an odd line keeps ADR-0046's warning, and
// `checkNode`'s major 22 does not move (ADR-0230). The floor on the 24 line is 24.13.1 since the
// phase-2 review of the transports, round 3 (2026-11-15), F2: the test below.
test('nodeLine fails a Node below 22.22.1, naming the floor the READMEs state; 22.22.1 and 24.13.1 pass, 23.0 warns', () => {
  const floor = 'Node 22.22.1+ or 24.13.1+';
  for (const old of ['22.0.0', '22.1.0', '22.12.0']) {
    const line = nodeLine(old);
    assert.equal(line.level, 'fail', `${old} is below the stated floor and was reported as ${line.level}`);
    assert.ok(line.detail.includes(floor), `${old}: the finding does not name the stated floor: ${line.detail}`);
    assert.ok(line.fix.includes('22.22.1 or newer on the 22 line'), `${old}: the fix does not name the first good 22: ${line.fix}`);
  }
  for (const lost of ['22.13.0', '22.22.0']) {
    const line = nodeLine(lost);
    assert.equal(line.level, 'fail');
    assert.ok(line.detail.includes('windows-1252'), `${lost}: the defect it carries is not the reason given: ${line.detail}`);
  }
  const older = nodeLine('20.11.0');
  assert.equal(older.level, 'fail');
  assert.ok(older.detail.includes(floor), `below 22 the finding names a floor doctor itself fails: ${older.detail}`);
  for (const ok of ['22.22.1', '22.23.3', '24.13.1', '26.0.0']) assert.equal(nodeLine(ok).level, 'pass', `${ok} is at or above the stated floor`);
  for (const odd of ['23.0.0', '23.3.0', '25.4.0']) assert.equal(nodeLine(odd).level, 'warn', `${odd} is an odd line, never LTS`);
});

// Fable's review, 2026-12-24, F-105: on Node 18 every command ended in "SyntaxError: Invalid regular expression flags", before
// a line of the kit had run. The first module of each says which Node the kit needs - which it can only while Node reads the
// rest: a regular expression with the `v` flag written out, or a builtin's export imported by a name that Node lacks, ends the
// command first. A name that is new here: see when Node added it, and list it only if Node 18 has it.
test('a Node too old to run the kit is told which one it needs by every command, before the rest of the kit runs', () => {
  for (const old of ['16.20.2', '18.20.4', '20.11.1', '21.6.2']) assert.match(nodeCannotRun(old)?.detail ?? '', /^node \S+; this kit needs 22 or newer$/, old);
  for (const runs of ['20.12.0', '21.7.0', '22.0.0', '24.20.0']) assert.equal(nodeCannotRun(runs), null, runs);
  const sources = (dir) => fs.readdirSync(path.join(KIT_ROOT, dir)).filter((name) => name.endsWith('.mjs'))
    .map((name) => [`${dir}/${name}`, fs.readFileSync(path.join(KIT_ROOT, dir, name), 'utf8')]);
  for (const [name, text] of [...sources('bin'), ...sources('hooks')]) {
    if (name !== 'bin/gate.mjs') assert.equal(text.match(/^import .*$/m)[0], "import '../lib/require-node.mjs';", `the first import of ${name}`);
  }
  const since16 = ['execFileSync', 'fileURLToPath', 'pathToFileURL', 'spawn', 'spawnSync', 'threadId'];
  for (const [name, text] of ['bin', 'hooks', 'lib', 'lib/release'].flatMap(sources)) {
    const byName = [...text.matchAll(/^import .*[{]([^}]*)[}] from 'node:/gm)].flatMap(([, list]) => list.split(',').map((one) => one.trim().split(' ')[0]));
    assert.deepEqual(byName.filter((one) => !since16.includes(one)), [], `${name} imports by name what an older Node may lack`);
    const code = text.split('\n').filter((line) => !/^\s*(\/\/|\*)/.test(line)).join('\n');
    assert.doesNotMatch(code, /\/[dgimsuy]*v[dgimsuy]*(?=[\s.,;)\]])/, `${name} writes out a regular expression with the v flag`);
  }
  const preload = path.join(tempDir('fp-old-node-'), 'old.mjs');
  const run = (version, script, ...args) => {
    fs.writeFileSync(preload, `import crypto from 'node:crypto';\ncrypto.hash = undefined;\nObject.defineProperty(process, 'versions', { value: { ...process.versions, node: '${version}' } });\n`);
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, path.join(KIT_ROOT, script), ...args], { encoding: 'utf8', windowsHide: true, input: '' });
    return [r.status, r.stdout, r.stderr];
  };
  const words = (said) => new RegExp(`^${said} \\S*18\\.20\\.4; this kit needs 22 or newer[^]*install Node 22\\.22\\.1 or newer`);
  for (const [script, code, said] of [['bin/preflight.mjs', 3, 'this host cannot run that command:\\n {2}node: node'], ['bin/doctor.mjs', 3, 'this host cannot run that command:\\n {2}node: node'],
    ['bin/gate.mjs', 2, 'gate: internal error - node']]) {
    const [status, out, err] = run('18.20.4', script);
    assert.deepEqual([status, out], [code, ''], `${script}: ${err}`);
    assert.match(err, words(said), script);
  }
  assert.equal(run('20.12.0', 'bin/preflight.mjs', '--checks')[0], 0, 'a Node that runs the kit is not refused');
});

// The phase-2 review of the transports, round 3 (2026-11-15), F2: `nodeDecodesWindows1252` judged the 22 line alone, from
// one measured 24 build (24.21.0), and doctor passed 24.0.0 to 24.13.0. Node's changelogs: the Latin-1 fast path that reads
// windows-1252 as Latin-1 (nodejs/node#55275) shipped in 23.4.0 and 22.13.0, so every 24 and 25 began with it, and the
// windows-1252 decoder that ended it (nodejs/node#60893) shipped in 25.4.0, 24.13.1 and 22.22.1; lib/internal/encoding.js
// holds the fast path at each tag between (read 2026-11-15). Each such build fails for the defect, and the advice names
// 24.13.1.
test('nodeLine fails 24.0.0 to 24.13.0, 23.4.0 on and 25.0 to 25.3 for the windows-1252 defect; 24.13.1 passes', () => {
  for (const lost of ['22.13.0', '22.22.0', '23.4.0', '23.11.1', '24.0.0', '24.6.0', '24.11.1', '24.13.0', '25.0.0', '25.3.0', '25.3.9']) {
    assert.equal(nodeDecodesWindows1252(lost), false, `${lost} reads windows-1252 as Latin-1`);
    const line = nodeLine(lost);
    assert.equal(line.level, 'fail', `${lost} loses windows-1252 and was reported as ${line.level}`);
    assert.match(line.detail, /windows-1252.*nodejs\/node#60888/, `${lost}: the defect is not the reason given: ${line.detail}`);
    assert.match(line.fix, /Node 24\.13\.1 or newer on the 24 line/, `${lost}: the fix does not name the first good 24: ${line.fix}`);
  }
  for (const right of ['22.12.0', '22.22.1', '23.3.0', '24.13.1', '24.14.0', '24.21.0', '25.4.0', '26.0.0', '27.0.0']) {
    assert.equal(nodeDecodesWindows1252(right), true, `${right} decodes windows-1252`);
  }
  assert.equal(nodeLine('24.13.1').level, 'pass');
  assert.equal(nodeLine('25.4.0').level, 'warn', 'an odd line that decodes keeps its warning');
  assert.match(nodeLine('25.4.0').fix, /^move to Node 24\.13\.1 or newer on the 24 line, or Node 26$/, nodeLine('25.4.0').fix);
});

// The phase-2 review of the transports, round 2 (2026-11-14), F1: what another program says - Node's
// refusal of a proxy value, quoted whole - became a ledger entry's error with the password in it. One
// rule takes the environment's secrets out of such words, wherever they stand: a URL's credential,
// the whole value of a credential-bearing proxy variable as written (Node quotes it so, a `/` or a
// space in the password and all), its decoded password, and the value of a variable whose name says
// it is a secret. The passwords and keys here are fakes, not shaped like any key.
test('withoutSecrets takes a URL credential and every secret value of the environment out of another program\'s words', () => {
  const { withoutSecrets, stderrReason } = runtime;
  const CR = String.fromCharCode(13);
  const LF = String.fromCharCode(10);
  assert.equal(withoutSecrets('Invalid proxy URL: http://fpuser:plain-fake-pass@proxy.corp:3128', {}), 'Invalid proxy URL: http://proxy.corp:3128',
    'a URL keeps its host, never its credential, whatever the environment holds');
  assert.equal(withoutSecrets('to https://a@b:c@d.example/x and back', {}), 'to https://d.example/x and back', 'the credential runs to the last @ before the host');
  const env = {
    HTTP_PROXY: `http://fpuser:fake pass/with@odd@proxy.corp:3128${CR}`,
    HTTPS_PROXY: 'http://fpuser:fake%20encoded@proxy.corp:3128',
    SERPAPI_API_KEY: 'not-a-real-key-value',
    MY_SERVICE_TOKEN: 'fake-token-words',
    SHORT_KEY: 'abc',
    PATH: '/usr/bin',
  };
  for (const [said, secret] of [
    [`Error [ERR_PROXY_INVALID_CONFIG]: Invalid proxy URL: ${env.HTTP_PROXY}`, 'fake pass/with@odd'],
    ['the decoded password: fake encoded, as a reader that decodes it quotes it', 'fake encoded'],
    ['refused for fpuser:fake%20encoded', 'fake%20encoded'],
    ['key=not-a-real-key-value&q=x', 'not-a-real-key-value'],
    ['Authorization: Bearer fake-token-words', 'fake-token-words'],
  ]) {
    const out = withoutSecrets(said, env);
    assert.ok(!out.includes(secret), `${JSON.stringify(said)} kept ${JSON.stringify(secret)}: ${out}`);
  }
  assert.equal(withoutSecrets('abc is three letters on /usr/bin', env), 'abc is three letters on /usr/bin', 'a short value, or one whose name says nothing, is not taken out');
  // One line of a dead Node's stderr: its error line, the credential out, at most 300 characters.
  const stack = ['node:internal/http:206', '    throw new ERR_PROXY_INVALID_CONFIG(...);', '', `Error [ERR_PROXY_INVALID_CONFIG]: Invalid proxy URL: ${env.HTTP_PROXY}`,
    '    at parseProxyUrl (node:internal/http:206:11)', '', 'Node.js v24.20.0', ''].join(LF);
  const line = stderrReason(stack, env);
  assert.ok(line.startsWith('Error [ERR_PROXY_INVALID_CONFIG]: Invalid proxy URL: '), line);
  assert.ok(![CR, LF].some((end) => line.includes(end)) && !line.includes('fake pass'), JSON.stringify(line));
  assert.equal(stderrReason(`${'x'.repeat(400)}${LF}Node.js v24.20.0`, {}).length, 300);
  assert.equal(stderrReason('', {}), '');
});

// The same review, F16: a UTF-8 byte-order mark outranks the label, and the bytes after it that are
// not UTF-8 - a windows-1252 page with a stray mark - read as U+FFFD with no fallback named, so the
// capture was graded full. They are named now, as the UTF-8 branch names such bytes.
test('a byte-order mark before bytes that are not UTF-8 is a named fallback, and the keyless capture is partial', async () => {
  const bom = [0xEF, 0xBB, 0xBF];
  const latin = [...utf8('<html><head><title>Caf'), 0xE9, ...utf8('</title></head><body><p>Caf'), 0xE9, ...utf8(' au lait.</p></body></html>')];
  const mixed = decoderFor('text/html; charset=windows-1252', Uint8Array.from([...bom, ...latin]), 'the page');
  assert.equal(mixed.charset, 'utf-8');
  assert.match(mixed.fallback, /^the page begins with a UTF-8 byte-order mark but holds bytes that are not valid UTF-8 - decoded as UTF-8, so those read as U\+FFFD$/, mixed.fallback);
  const sound = decoderFor('text/html; charset=windows-1252', Uint8Array.from([...bom, ...utf8('<p>Café</p>')]), 'the page');
  assert.equal(sound.fallback, '', 'a mark before valid UTF-8 is an exact reading');
  const page = await boundedBody(served([...bom, ...latin], 'text/html; charset=windows-1252'), 'the page');
  assert.ok(page.fallback, 'boundedBody carries the fallback the keyless grade reads');
});

// The phase-2 review of the transports, round 4 (2026-11-26), F2: on a Node whose TextDecoder reads windows-1252 as
// Latin-1 (nodejs/node#60888: 22.13.0 to 22.22.0, 24.0.0 to 24.13.0, 23.4.0 on, 25.0 to 25.3) doctor fails, and nothing
// else asks: the keyless route kept a windows-1252 page with control characters where its euro signs and dashes stood,
// graded full, under auto-collect too. The decode is a named fallback there, by the rule doctor reads, so the capture is
// graded partial; the bytes are still Node's to decode (ADR-0159, amended). `decoderFor`'s fourth argument is the Node.
test('on a Node that reads windows-1252 as Latin-1, a windows-1252 body holding 0x80 to 0x9F is a named fallback', () => {
  const page = Uint8Array.from([...utf8('<p>Price: '), 0x80, ...utf8('5 '), 0x96, ...utf8(' '), 0x93, ...utf8('quoted'), 0x94, ...utf8('</p>')]);
  for (const lost of ['24.6.0', '24.13.0', '22.21.0']) {
    const read = decoderFor('text/html; charset=windows-1252', page, 'the page', lost);
    assert.equal(read.charset, 'windows-1252');
    assert.equal(read.fallback, `the page declares charset "windows-1252" and node ${lost} decodes windows-1252 as Latin-1 (nodejs/node#60888) - `
      + 'its bytes 0x80 to 0x9F, where the euro sign, the curly quotes and the dashes stand, read as control characters', `${lost}: ${read.fallback}`);
  }
  const latin1 = decoderFor('text/html; charset=ISO-8859-1', page, 'the page', '24.6.0');
  assert.match(latin1.fallback, /^the page declares charset "iso-8859-1", read as windows-1252, and node 24\.6\.0 decodes/, latin1.fallback);
  // A Node that decodes it, a body with no byte in 0x80 to 0x9F, or one read as UTF-8 is read as before.
  for (const right of ['24.13.1', '24.20.0', '22.22.1', '26.0.0']) assert.equal(decoderFor('text/html; charset=windows-1252', page, 'the page', right).fallback, '', right);
  assert.equal(decoderFor('text/html; charset=windows-1252', Uint8Array.from([...utf8('caf'), 0xE9]), 'the page', '24.6.0').fallback, '', 'Latin-1 and windows-1252 agree above 0x9F');
  assert.equal(decoderFor('text/html; charset=windows-1252', Uint8Array.from(utf8('Price: €5')), 'the page', '24.6.0').charset, 'utf-8');
  assert.equal(decoderFor('text/html; charset=windows-1251', page, 'the page', '24.6.0').fallback, '', 'only the windows-1252 decoder took the fast path');
  // The Node running the suite is the default, as in the keyless child.
  assert.equal(decoderFor('text/plain; charset=windows-1252', page).fallback, decoderFor('text/plain; charset=windows-1252', page, 'the body', process.versions.node).fallback);
});

// The phase-2 review of the transports, round 4 (2026-11-26), F10: a proxy that refuses the kit's tunnel - a 407 for a wrong
// password, a 403, a 502 - reached every fetch child as fetch's "Request was cancelled." with undici's words one level
// further down, and `fetchFailure` read one level: "fetch failed (Request was cancelled.)", no proxy and no status named,
// in the ledger, the map and the witness file. The chain is read a few levels deep now, outermost first; Node 24.20.0's
// shape, as the review's verifier read it from the running binary.
test('a failed fetch names every level of its cause, so a proxy\'s refusal of the tunnel is named', () => {
  const { fetchFailure } = runtime;
  const refused = (status) => Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('Request was cancelled.'), {
      cause: Object.assign(new Error(`Proxy response (${status}) !== 200 when HTTP Tunneling`), { name: 'AbortError', code: 'UND_ERR_ABORTED' }),
    }),
  });
  for (const status of [407, 403, 502]) {
    assert.equal(fetchFailure(refused(status)), `fetch failed (Request was cancelled: Proxy response (${status}) !== 200 when HTTP Tunneling)`);
  }
  // A TLS proxy's failure keeps the proxy's own words beside the cause; a deeper level with no words of its own is passed
  // over; one level is read as before; a chain that loops ends.
  const tls = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Secure Proxy Connection failed'),
    { code: 'UND_ERR_PRX_TLS', cause: Object.assign(new Error('self-signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }) }) });
  assert.equal(fetchFailure(tls), 'fetch failed (Secure Proxy Connection failed: self-signed certificate)');
  const quiet = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), { cause: new Error('') }) });
  assert.equal(fetchFailure(quiet), 'fetch failed (connect ECONNREFUSED 127.0.0.1:9)');
  const loop = Object.assign(new TypeError('fetch failed'), { cause: new Error('read ECONNRESET') });
  loop.cause.cause = loop.cause;
  assert.equal(fetchFailure(loop), 'fetch failed (read ECONNRESET)');
  // A URL at any level is cut to its host.
  const keyed = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Request was cancelled.'),
    { cause: new Error('bad answer from https://x.invalid/p?api_key=SECRET') }) });
  assert.equal(fetchFailure(keyed), 'fetch failed (Request was cancelled: bad answer from x.invalid)');
});
