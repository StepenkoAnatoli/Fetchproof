// The dispatch seam, offline.
//
// Every request goes through an injected `fetch`, so this file reaches no network, holds
// no credential, and can assert things a live test never could: what header was actually
// sent, that a token never appears in an error, that a 204 is diagnosed rather than
// swallowed. The live path is verified separately, by running it.

import { getEventListeners } from 'node:events';
import { test, describe, assert, tempDir, cleanup, fs, path, requireSymlink, KIT_ROOT } from './harness.mjs';
import { tempBase } from '../lib/core.mjs';
import {
  dispatchCollection, waitForRun, getRun, listArtifacts, downloadArtifact, unwrapArtifact, queriesInput,
  tokenFromEnv, redact, DispatchError, API_VERSION, TOKEN_VARS, fetchCorpus, usableOutDir, MAX_ARTIFACT_BYTES,
  downloadRemedy, getRunSummary,
} from '../lib/dispatch.mjs';
// The deadlines' defaults, read from the module itself so that a missing one fails its own test.
import * as dispatchModule from '../lib/dispatch.mjs';
const { savedNote, noteLines } = dispatchModule;
import { rawZip } from './artifact-fixtures.mjs';
import { openZip as importedOpenZip } from '../lib/artifact-zip.mjs';

describe('dispatch');

test('relative output folders resolve once and downloads report the actual absolute file', async () => {
  const root = tempDir('fp-relative-out-');
  try {
    const relative = path.relative(process.cwd(), path.join(root, 'nested', 'out'));
    const absolute = path.resolve(relative);
    assert.equal(usableOutDir(relative), absolute);
    const bytes = Buffer.from('not a zip');
    const doFetch = stubFetch([
      jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-job-1', expired: false }] }),
      { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) },
    ]);
    const r = await fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: relative, fetch: doFetch });
    assert.equal(r.file, path.join(absolute, 'fetchproof-corpus-v1-job-1.zip'));
    assert.equal(path.isAbsolute(r.file), true);
    assert.deepEqual(fs.readFileSync(r.file), bytes);
  } finally { cleanup(root); }
});

test('default corpus downloads use different private directories even for the same artifact name', async () => {
  const name = `fetchproof-corpus-v1-private-${process.pid}`;
  const downloads = [];
  const fetch = () => stubFetch([
    jsonResponse(200, { artifacts: [{ id: 7, name, expired: false }] }),
    { ok: true, status: 200, arrayBuffer: async () => Buffer.from('package bytes') },
  ]);
  try {
    for (let runId = 1; runId <= 2; runId++) downloads.push(await fetchCorpus({ repository: REPO, runId, token: TOKEN, fetch: fetch() }));
    const folders = downloads.map((download) => path.dirname(download.file));
    assert.notEqual(folders[0], folders[1]);
    for (const download of downloads) {
      const folder = path.dirname(download.file);
      assert.equal(path.dirname(folder), tempBase());
      assert.match(path.basename(folder), /^fetchproof-corpus-/);
      assert.equal(fs.readFileSync(download.file, 'utf8'), 'package bytes');
      if (process.platform !== 'win32') assert.equal(fs.statSync(folder).mode & 0o077, 0);
    }
  } finally {
    for (const download of downloads) {
      const folder = path.dirname(download.file);
      if (folder === tempBase()) fs.rmSync(download.file, { force: true });
      else cleanup(folder);
    }
  }
});

test('an existing or dangling package symlink is refused without writing its target', async () => {
  const dir = tempDir('fp-download-link-');
  const name = 'fetchproof-corpus-v1-link';
  const target = path.join(dir, 'victim.txt');
  const output = path.join(dir, `${name}.zip`);
  for (const dangling of [false, true]) {
    if (!dangling) fs.writeFileSync(target, 'precious');
    requireSymlink(target, output, 'a package symlink must not redirect a download');
    const fetch = stubFetch([
      jsonResponse(200, { artifacts: [{ id: 7, name, expired: false }] }),
      { ok: true, status: 200, arrayBuffer: async () => Buffer.from('replacement') },
    ]);
    await assert.rejects(() => fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch }),
      (error) => error.code === 'OUT_DIR' && /symbolic link/.test(error.message));
    if (dangling) assert.equal(fs.existsSync(target), false);
    else assert.equal(fs.readFileSync(target, 'utf8'), 'precious');
    fs.unlinkSync(output);
    if (!dangling) fs.unlinkSync(target);
  }
});

const TOKEN = `github_pat_${'A1b2C3d4E5'.repeat(4)}`;
const REPO = 'example-org/example-project';

/** A fetch that records what it was asked and answers from a script. */
function stubFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const doFetch = async (url, init = {}) => {
    calls.push({ url, init });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (typeof next === 'function') return next(url, init);
    return next;
  };
  doFetch.calls = calls;
  return doFetch;
}

function jsonResponse(status, body, extra = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
    ...extra,
  };
}

/** A download's answer, `bytes` as its body. */
function bytesResponse(bytes) {
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
}

// ---------------------------------------------------------------- the token

test('the token comes from the environment, in a declared order', () => {
  assert.deepEqual([...TOKEN_VARS], ['FETCHPROOF_GITHUB_TOKEN', 'GITHUB_TOKEN']);
  assert.equal(tokenFromEnv({ GITHUB_TOKEN: 'b' }).token, 'b');
  assert.equal(tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: 'a', GITHUB_TOKEN: 'b' }).token, 'a',
    'the kit-specific variable must win, so a general GITHUB_TOKEN cannot silently outrank a deliberate one');
  assert.equal(tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: '   ' }).token, null, 'whitespace is not a token');
  assert.equal(tokenFromEnv({}).token, null);
  assert.match(tokenFromEnv({}).detail, /FETCHPROOF_GITHUB_TOKEN/);
});

// The phase-2 review of the docs, round 3, 2026-12-23, finding 15: started where the variable is not set, Claude Code hands the MCP
// server the text of the reference in its config. It was sent to GitHub as the token, ahead of a good GITHUB_TOKEN, and a refused
// dispatch named no way on.
test('a reference nothing filled in is not a token: the next variable is read, and what is said names the one that holds it', async () => {
  const unfilled = '${FETCHPROOF_GITHUB_TOKEN}';
  const next = tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: unfilled, GITHUB_TOKEN: TOKEN });
  assert.deepEqual([next.token, next.from], [TOKEN, 'GITHUB_TOKEN']);
  const none = tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: unfilled, GITHUB_TOKEN: ` ${unfilled} ` });
  assert.deepEqual([none.token, none.from], [null, null]);
  for (const { detail } of [next, none]) assert.ok(detail.includes(`FETCHPROOF_GITHUB_TOKEN holds the text ${unfilled}`), detail);
  assert.equal(tokenFromEnv({ GITHUB_TOKEN: TOKEN }).detail, '', 'nothing was passed over');

  // A token pasted between the braces is passed over too, and no part of it is shown.
  const pasted = tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: `\${${TOKEN}}` });
  assert.equal(pasted.token, null);
  assert.match(pasted.detail, /FETCHPROOF_GITHUB_TOKEN holds/);
  assert.ok(!pasted.detail.includes(TOKEN.slice(0, 16)), 'the token is shown');

  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: stubFetch([jsonResponse(401, { message: 'Bad credentials' })]) }),
    (err) => { assert.match(err.remedy ?? '', /^the token was refused/); return true; });
});

// The review from six points of view, 2026-12-24, F-58: a token pasted in two lines went into the request's header, which Node
// refuses by a TypeError that quotes it, and the error reached the agent as "NETWORK ... fetch failed: ... <the second line>",
// under "check connectivity, then retry": `redact` knows a token by its shape, and the second half has none. No token holds a
// line break, a space or a character past ASCII, so such a value is passed over by name, as an unfilled reference is. On the
// code before, each was taken as the token.
test('a value no token can be - broken over two lines, two words, a letter past ASCII - is passed over by its variable\'s name, and no part of it is shown', () => {
  const [head, tail] = [TOKEN.slice(0, 24), TOKEN.slice(24)];
  for (const [what, value] of [
    ['two lines', `${head}\n${tail}`], ['two lines, CR LF', `${head}\r\n${tail}`], ['two words', `${head} ${tail}`],
    ['a zero-width space', `${head}${String.fromCharCode(0x200b)}${tail}`], ['a letter past ASCII', `${head}${String.fromCharCode(0xe9)}${tail}`],
  ]) {
    const next = tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: value, GITHUB_TOKEN: TOKEN });
    assert.deepEqual([next.token, next.from], [TOKEN, 'GITHUB_TOKEN'], what);
    const none = tokenFromEnv({ FETCHPROOF_GITHUB_TOKEN: value });
    assert.deepEqual([none.token, none.from], [null, null], what);
    for (const { detail } of [next, none]) {
      assert.match(detail, /FETCHPROOF_GITHUB_TOKEN holds a line break, a space or another character no token holds: set it again, the token alone/, what);
      assert.ok(!detail.includes(head) && !detail.includes(tail), `${what}: part of the token is shown`);
    }
  }
  // White space at either end is no part of the value, as before.
  assert.deepEqual(tokenFromEnv({ GITHUB_TOKEN: ` ${TOKEN}\r\n` }), { token: TOKEN, from: 'GITHUB_TOKEN', detail: '' });
});

// The phase-2 review of the docs, round 4, 2026-12-24, finding 6: the artifact's list and its download, answered 401, had no remedy. The download
// is redirected to GitHub's storage, which is not sent the token, so a 401 from there says nothing of it.
test('a 401 for the artifact list or the download is the token refused, but not one that comes after the redirect to the storage', async () => {
  const from = (options) => jsonResponse(401, { message: 'Bad credentials' }, options);
  const remedy = (request) => request.then(() => assert.fail('a 401 was accepted'), (err) => { assert.equal(err.status, 401, err.message); return err.remedy; });
  assert.match(await remedy(listArtifacts({ repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([from()]) })), /^the token was refused/);
  assert.match(await remedy(downloadArtifact({ repository: REPO, artifactId: 3, token: TOKEN, fetch: stubFetch([from()]) })), /^the token was refused/);
  assert.equal(await remedy(downloadArtifact({ repository: REPO, artifactId: 3, token: TOKEN, fetch: stubFetch([from({ redirected: true })]) })), null);
});

test('there is no way to pass a token as an argument', () => {
  // Asserted against the SOURCE, because the property is the absence of a feature and an
  // absence cannot be called.
  const source = dispatchCollection.toString();
  assert.ok(!/--token|flags\.token/.test(source), 'dispatchCollection reads a token flag');
});

test('redaction is pattern-based, so it also catches a credential it was never given', () => {
  const mine = `Bearer ${TOKEN}`;
  assert.ok(!redact(mine).includes(TOKEN));
  // A different credential entirely - from a redirect, a proxy, an echoed header.
  assert.ok(!redact('ghp_' + 'z'.repeat(36)).includes('z'.repeat(36)));
  assert.ok(!redact('fc-' + 'a1b2c3d4'.repeat(3)).includes('a1b2c3d4a1b2c3d4'));
  assert.ok(!redact('authorization: abcdefghijklmnop').includes('abcdefghijklmnop'));
  assert.equal(redact('nothing secret here'), 'nothing secret here');
});

// ---------------------------------------------------------------- dispatching

test('the API version is pinned on the request, not merely documented', async () => {
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 7, run_url: 'u', html_url: 'h' })]);
  await dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch, inputs: { topic: 'x' } });

  const { url, init } = doFetch.calls[0];
  assert.match(url, /\/repos\/example-org\/example-project\/actions\/workflows\/collect\.yml\/dispatches$/);
  assert.equal(init.headers['X-GitHub-Api-Version'], API_VERSION,
    'without the pinned version the endpoint returns 204 and the caller cannot identify its run');
  assert.equal(init.method, 'POST');
});

test('BOTH routes to a run id are requested, not just the pinned version', async () => {
  // The pin makes run details the default; `return_run_details` asks for them outright, and
  // works on 2022-11-28 as well. Measured on 2026-09-21 against this repository: the old
  // version with the parameter returns 200 + workflow_run_id, and the new version accepts
  // the parameter rather than rejecting it as unknown. Sending both means a server that
  // ignores or downgrades the header still answers with a run id.
  //
  // Asserted on the REQUEST BODY because that is the whole change - a stub returning 200
  // would pass whatever we sent, so only the outgoing bytes prove it.
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 7, run_url: 'u', html_url: 'h' })]);
  await dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch, inputs: { topic: 'x' } });

  const sent = JSON.parse(doFetch.calls[0].init.body);
  assert.equal(sent.return_run_details, true);
  assert.equal(doFetch.calls[0].init.headers['X-GitHub-Api-Version'], API_VERSION);
  assert.equal(sent.ref, 'main', 'the belt-and-braces parameter must not disturb the rest of the body');
  assert.deepEqual(sent.inputs, { topic: 'x' });
});

test('a 200 with the run id is the whole point', async () => {
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 35590767944, run_url: 'r', html_url: 'h' })]);
  const out = await dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch });
  assert.deepEqual(out, { workflowRunId: 35590767944, runUrl: 'r', htmlUrl: 'h' });
});

test('a 204 is a NAMED failure explaining the cause, not an empty success', async () => {
  // The failure a caller is least equipped to diagnose: the run started and they have no
  // idea which one. Returning a partial result here would hand them a useless object.
  const doFetch = stubFetch([{ ok: false, status: 204, text: async () => '', json: async () => null }]);
  await assert.rejects(
    () => dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch }),
    (err) => {
      assert.ok(err instanceof DispatchError);
      assert.equal(err.code, 'NO_RUN_ID');
      assert.match(err.message, /cannot be identified/);
      // The remedy named 2022-11-28 while the pinned header was the only route to a run id.
      // There are now two, so a 204 means BOTH were ignored - a narrower and more useful
      // diagnosis, and the assertion follows the explanation rather than the old wording.
      assert.match(err.remedy, /return_run_details/);
      assert.match(err.remedy, /X-GitHub-Api-Version/);
      return true;
    },
  );
});

test('a 200 without a run id is refused too, not returned as undefined', async () => {
  const doFetch = stubFetch([jsonResponse(200, { something_else: true })]);
  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch }),
    (err) => err.code === 'NO_RUN_ID');
});

test('404 and 403 get remedies that name the real cause', async () => {
  const notFound = stubFetch([jsonResponse(404, { message: 'Not Found' })]);
  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: notFound }),
    (err) => {
      assert.equal(err.code, 'NOT_FOUND');
      // 404 means "absent" OR "you may not see it", so the remedy must cover both.
      assert.match(err.remedy, /DEFAULT branch/);
      assert.match(err.remedy, /Actions: read and write/);
      // GitHub keeps a fork's workflows off until they are enabled there, and QUICKSTART left the step out (the phase-2
      // review of the docs, round 2, 2026-12-23, finding 9). What GitHub answers such a dispatch was not seen.
      assert.match(err.remedy, /in a fork.*Actions tab/);
      return true;
    });

  const forbidden = stubFetch([jsonResponse(403, { message: 'Forbidden' })]);
  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: forbidden }),
    (err) => err.code === 'FORBIDDEN' && /Actions/.test(err.remedy));
});

test('rate-limited 403 responses name the wait instead of token permissions', async () => {
  const cases = [
    [{ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000000000' }, 'Forbidden', /2000000000/],
    [{ 'retry-after': '60' }, 'Forbidden', /60 seconds/],
    [{}, 'You have exceeded a secondary rate limit.', /at least (?:one minute|60 seconds)/],
  ];
  for (const [headerValues, message, wait] of cases) {
    for (const call of [
      (fetch) => dispatchCollection({ repository: REPO, token: TOKEN, fetch }),
      (fetch) => getRun({ repository: REPO, runId: 7, token: TOKEN, fetch }),
    ]) {
      const fetch = stubFetch([jsonResponse(403, { message }, { headers: new Headers(headerValues) })]);
      await assert.rejects(() => call(fetch), (error) => {
        assert.equal(error.code, 'RATE_LIMITED');
        assert.equal(error.status, 403);
        assert.match(error.remedy, wait);
        assert.doesNotMatch(error.remedy, /permission|Actions/);
        return true;
      });
    }
  }
});

test('a 403 whose body could not be read names both causes, the wait first, not the permission alone (re-review of #442)', async () => {
  // GitHub names a secondary rate limit only in the body, so a body that was lost says nothing
  // either way. One read and empty is a refusal, and a header still names a limit.
  const lost = (headers = {}) => () => ({ ok: false, status: 403, headers: new Headers(headers), text: async () => { throw new TypeError('terminated'); } });
  for (const [what, call, code, lead, permission] of [
    ['dispatch', (fetch) => dispatchCollection({ repository: REPO, token: TOKEN, fetch }), 'FORBIDDEN', /^dispatch failed: HTTP 403, /, /permission "Actions" set to read and write$/],
    ['getRun', (fetch) => getRun({ repository: REPO, runId: 7, token: TOKEN, fetch }), 'HTTP', /^could not read run 7: HTTP 403, /, /may not read this repository's runs - it needs "Actions" set to read and write$/],
  ]) {
    await assert.rejects(() => call(stubFetch([lost()])), (error) => {
      assert.equal(error.code, code, what);
      assert.equal(error.status, 403, what);
      assert.match(error.message, lead, what);
      assert.match(error.message, /a rate limit or a refusal - its body, which says which, could not be read$/, what);
      assert.match(error.remedy, /^wait at least one minute before retrying; if it is refused again, /, what);
      assert.match(error.remedy, permission, what);
      return true;
    });
    await assert.rejects(() => call(stubFetch([{ ok: false, status: 403, headers: new Headers(), text: async () => '' }])), (error) => {
      assert.equal(error.code, code, `${what}: a body read and empty`);
      assert.match(error.remedy, permission, `${what}: a body read and empty`);
      assert.doesNotMatch(error.remedy, /wait/, `${what}: a body read and empty is a refusal`);
      return true;
    });
    await assert.rejects(() => call(stubFetch([lost({ 'retry-after': '30' })])), (error) => {
      assert.equal(error.code, 'RATE_LIMITED', `${what}: a header names the limit, whatever the body`);
      assert.match(error.remedy, /30 seconds/, what);
      return true;
    });
  }
});

test('no error message ever carries the token, whatever the server said', async () => {
  // The server echoing the credential back is the case a hand-written message forgets.
  const leaky = stubFetch([jsonResponse(500, { message: `bad credentials for ${TOKEN}` })]);
  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: leaky }),
    (err) => {
      assert.ok(!err.message.includes(TOKEN), `the token leaked into an error: ${err.message}`);
      assert.match(err.message, /redacted/);
      return true;
    });
});

test('a network failure is distinguished from a rejection', async () => {
  const doFetch = async () => { throw new Error('getaddrinfo ENOTFOUND'); };
  await assert.rejects(() => dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch }),
    (err) => err.code === 'NETWORK' && /safe to repeat/.test(err.remedy));
});

// Same class as the transports' 2026-09-30 fix (ADR-0047), one seam later: a dispatch that
// never left read "could not reach https://api.github.com: fetch failed" whatever the cause,
// and the caller is an agent whose only next step is to guess. Reproduced 2026-09-30 on a
// host with no egress to api.github.com, where the real cause was a TLS-inspecting proxy.
test('a dispatch that never left names the cause, not the bare "fetch failed"', async () => {
  const doFetch = async () => {
    const err = new TypeError('fetch failed');
    err.cause = { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND api.github.com' };
    throw err;
  };
  for (const call of [
    () => dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch }),
    () => getRun({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch }),
    () => listArtifacts({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch }),
    () => downloadArtifact({ repository: REPO, artifactId: 1, token: TOKEN, fetch: doFetch }),
  ]) {
    await assert.rejects(call, (err) => {
      assert.equal(err.code, 'NETWORK');
      assert.match(err.message, /ENOTFOUND/);
      assert.doesNotMatch(err.message, /: fetch failed$/, 'the cause was dropped');
      assert.ok(err.remedy, 'a NETWORK DispatchError must carry a remedy');
      return true;
    });
  }
});

// Reproduced 2026-09-30 (break-test) with a fetch answering 200 and an HTML body - what a
// GitHub maintenance window, a corporate TLS-inspecting proxy and an edge cache under load
// all return. `dispatchCollection` guarded this from the start; `getRun` and `listArtifacts`
// did not, and both threw a raw SyntaxError that `collect-remote` could only report as
// `UNKNOWN`, with no status and no remedy.
test('a 200 whose body is not JSON is a dispatch error, not a SyntaxError', async () => {
  const html = async () => ({
    ok: true, status: 200,
    json: async () => { throw new SyntaxError('Unexpected token < in JSON at position 0'); },
  });
  for (const [name, call] of [
    ['dispatchCollection', () => dispatchCollection({ repository: REPO, token: TOKEN, fetch: html })],
    ['getRun', () => getRun({ repository: REPO, runId: 1, token: TOKEN, fetch: html })],
    ['listArtifacts', () => listArtifacts({ repository: REPO, runId: 1, token: TOKEN, fetch: html })],
  ]) {
    await assert.rejects(call, (err) => {
      assert.equal(err.code, 'BAD_BODY', `${name} should report a dispatch error by name`);
      assert.equal(err.status, 200);
      assert.match(err.message, /not JSON/);
      assert.ok(err.remedy, `${name} should carry a remedy`);
      return true;
    });
  }
  // And a body that IS json still reads. A run read takes a run, which has a status (the phase-2 review of the
  // remote route, 2026-11-10, F2).
  const good = async () => ({ ok: true, status: 200, json: async () => ({ id: 7, status: 'completed', artifacts: [{ id: 7, name: 'fetchproof-corpus-v1-a' }] }) });
  assert.deepEqual(await listArtifacts({ repository: REPO, runId: 1, token: TOKEN, fetch: good }), [{ id: 7, name: 'fetchproof-corpus-v1-a' }]);
  assert.equal((await getRun({ repository: REPO, runId: 7, token: TOKEN, fetch: good })).id, 7);
});

/**
 * A 200 whose body the connection drops after `prefix`, as undici reports it: a TypeError, "terminated",
 * whose cause is the socket's "other side closed" (seen 2026-11-09 over loopback, Node 24). Read through
 * a real Response, so `json()` is fetch's own.
 */
function cutBody(prefix = '{"workflow_run_id": 4') {
  const dropped = Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) });
  return () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(prefix)); controller.error(dropped); },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

// Found 2026-11-09, while ADR-0232's remedies were written, and named there as not covered: readJsonBody
// called every body that failed mid-way "not JSON" - "could not read run 1: HTTP 200 returned a body that
// is not JSON (terminated)", with the proxy's remedy - though the parser never saw it. A body whose
// connection fails is NETWORK, naming its status and the cause, as a download's is (ADR-0232; ADR-0243).
test('a 200 whose body the connection drops is named as cut, not as a body that is not JSON (found 2026-11-09)', async () => {
  for (const [what, request, said] of [
    ['getRun', (fetch) => getRun({ repository: REPO, runId: 1, token: TOKEN, fetch }), 'could not read run 1'],
    ['getRunSummary', (fetch) => getRunSummary({ repository: REPO, runId: 1, token: TOKEN, fetch }), 'could not read run 1'],
    ['listArtifacts', (fetch) => listArtifacts({ repository: REPO, runId: 1, token: TOKEN, fetch }), 'could not list artifacts for run 1'],
  ]) {
    const error = await request(stubFetch([cutBody('{"status": "in_pro')])).then(() => null, (err) => err);
    assert.ok(error instanceof DispatchError, `${what}: ${error ? `${error.name}: ${error.message}` : 'it returned'}`);
    assert.equal(error.code, 'NETWORK', `${what}: ${error.message}`);
    assert.equal(error.status, 200, what);
    assert.equal(error.message, `${said}: HTTP 200 came, but the connection failed while its body was read (terminated (other side closed))`, what);
    assert.equal(error.remedy, 'check connectivity, then retry', what);
  }
  // The watch retries it, as it retries any failed poll that may pass on its own.
  const run = await waitForRun({
    repository: REPO, runId: 1, token: TOKEN, intervalMs: 1, sleep: async () => {},
    fetch: stubFetch([cutBody('{"status": "in_pro'), jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' })]),
  });
  assert.equal(run.conclusion, 'success');
});

// The phase-2 review of the remote route, 2026-11-10, F2: a 200 whose JSON was not a run - `{}`, a cache's
// `{"message": ...}` - was read as a run whose status is "undefined": the MCP server said to call again shortly,
// for ever, and the watch waited out its deadline on a run "still undefined", which it called still going; a
// `null` was a raw TypeError. GitHub's run always carries its status, so an answer without one is BAD_BODY, as an
// artifact list with no list is (ADR-0232; ADR-0243, amended); the watch retries it as it retries a body that is
// not JSON, and then gives the way back to the run.
test('a 200 run read whose JSON is not a run is BAD_BODY, not a run whose status is undefined (the phase-2 review of the remote route, 2026-11-10, F2)', async () => {
  const remedy = "GitHub answers with the run and its status, so this answer is likely a proxy's or a cache's - retry, then check api.github.com";
  for (const [body, problem] of [
    [{}, 'JSON with no run status'],
    [{ message: 'cached' }, 'JSON with no run status'],
    [{ id: 7, status: null }, 'JSON with no run status'],
    [null, 'JSON that is not an object'],
    [[], 'JSON that is not an object'],
    ['completed', 'JSON that is not an object'],
    [{ id: 7, status: 5 }, 'a run status that is not text'],
  ]) {
    for (const [name, read] of [
      ['getRun', (fetch) => getRun({ repository: REPO, runId: 7, token: TOKEN, fetch })],
      ['getRunSummary', (fetch) => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch })],
    ]) {
      const what = `${name} ${JSON.stringify(body)}`;
      const error = await read(stubFetch([jsonResponse(200, body)])).then((run) => ({ returned: run }), (err) => err);
      assert.ok(error instanceof DispatchError, `${what}: ${'returned' in Object(error) ? `it returned ${JSON.stringify(error.returned)}` : `${error?.name}: ${error?.message}`}`);
      assert.equal(error.code, 'BAD_BODY', `${what}: ${error.message}`);
      assert.equal(error.status, 200, what);
      assert.equal(error.message, `could not read run 7: HTTP 200 returned ${problem}`, what);
      assert.equal(error.remedy, remedy, what);
    }
  }
  // The watch retries it, as it retries any failed poll that may pass on its own, and goes on to the result ...
  const retries = [];
  const run = await waitForRun({
    repository: REPO, runId: 7, token: TOKEN, intervalMs: 1, sleep: async () => {}, onRetry: (err, n) => retries.push(`${err.code} ${n}`),
    fetch: stubFetch([jsonResponse(200, { id: 7, status: 'queued' }), jsonResponse(200, {}), jsonResponse(200, { message: 'cached' }),
      jsonResponse(200, { id: 7, status: 'completed', conclusion: 'success' })]),
  });
  assert.equal(run.conclusion, 'success');
  assert.deepEqual(retries, ['BAD_BODY 1', 'BAD_BODY 2']);
  // ... and when no poll reads a run, it ends in BAD_BODY with the way back to the run, not in TIMEOUT on a run
  // "still undefined" once the deadline has passed.
  let clock = 0;
  const ended = await waitForRun({
    repository: REPO, runId: 7, token: TOKEN, intervalMs: 1_000, timeoutMs: 60_000, sleep: async (ms) => { clock += ms; }, now: () => clock,
    fetch: stubFetch([jsonResponse(200, { id: 7, status: 'queued' }), jsonResponse(200, {})]),
  }).then(() => null, (err) => err);
  assert.equal(ended?.code, 'BAD_BODY', ended ? `${ended.code}: ${ended.message}` : 'the watch returned');
  assert.equal(ended.message, 'could not read run 7: HTTP 200 returned JSON with no run status');
  assert.equal(ended.remedy, `${remedy}; the run may be fine - pick it up again with --run-id 7 rather than dispatching another`);
});

// The phase-2 review of the remote route, round 2, 2026-11-13, R2-F2: a 200 run read whose JSON had a status that is
// text but was not a run - a gateway's `{"status": "error"}`, a health check's `{"status": "ok"}`, JSend's
// `{"status": "fail"}` - was still read as a run: the MCP server answered "The run is error. Nothing to fetch yet -
// call again shortly." at every call, and the watch waited out its deadline on a run "still error", which it called
// still going. GitHub's run carries its own id, the number its address ends with, so an answer whose id is missing
// or is not the number asked is BAD_BODY, with getRun's remedy; the watch retries it, then gives the way back
// (ADR-0243, amended 2026-11-13).
test('a 200 run read whose status is text but whose id is not the run asked is BAD_BODY, not a run still going (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F2)', async () => {
  const remedy = "GitHub answers with the run and its status, so this answer is likely a proxy's or a cache's - retry, then check api.github.com";
  for (const [body, problem] of [
    [{ status: 'error', message: 'upstream timed out' }, 'JSON with no run id'],
    [{ status: 'ok' }, 'JSON with no run id'],
    [{ status: 'fail', data: null }, 'JSON with no run id'],
    [{ status: '' }, 'JSON with no run id'],
    [{ status: 'completed', conclusion: 'success' }, 'JSON with no run id'],
    [{ id: null, status: 'queued' }, 'JSON with no run id'],
    [{ id: '7', status: 'queued' }, 'a run id that is not a number'],
    [{ id: 8, status: 'completed', conclusion: 'success' }, 'run 8, not run 7'],
  ]) {
    for (const [name, read] of [
      ['getRun', (fetch) => getRun({ repository: REPO, runId: 7, token: TOKEN, fetch })],
      ['getRunSummary', (fetch) => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch })],
    ]) {
      const what = `${name} ${JSON.stringify(body)}`;
      const error = await read(stubFetch([jsonResponse(200, body)])).then((run) => ({ returned: run }), (err) => err);
      assert.ok(error instanceof DispatchError, `${what}: ${'returned' in Object(error) ? `it returned ${JSON.stringify(error.returned)}` : `${error?.name}: ${error?.message}`}`);
      assert.equal(error.code, 'BAD_BODY', `${what}: ${error.message}`);
      assert.equal(error.status, 200, what);
      assert.equal(error.message, `could not read run 7: HTTP 200 returned ${problem}`, what);
      assert.equal(error.remedy, remedy, what);
    }
  }
  // The run asked, by its own id, still reads, whatever else it holds.
  const summary = await getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([jsonResponse(200, { id: 7, status: 'queued', extra: true })]) });
  assert.deepEqual(summary, { status: 'queued', conclusion: null, htmlUrl: null, runId: 7 });
  // The watch retries such an answer and ends in BAD_BODY with the way back, not in TIMEOUT on a run "still error".
  let clock = 0;
  const ended = await waitForRun({
    repository: REPO, runId: 7, token: TOKEN, intervalMs: 1_000, timeoutMs: 60_000, sleep: async (ms) => { clock += ms; }, now: () => clock,
    fetch: stubFetch([jsonResponse(200, { id: 7, status: 'queued' }), jsonResponse(200, { status: 'error', message: 'upstream timed out' })]),
  }).then(() => null, (err) => err);
  assert.equal(ended?.code, 'BAD_BODY', ended ? `${ended.code}: ${ended.message}` : 'the watch returned');
  assert.equal(ended.message, 'could not read run 7: HTTP 200 returned JSON with no run id');
  assert.equal(ended.remedy, `${remedy}; the run may be fine - pick it up again with --run-id 7 rather than dispatching another`);
});

test('a malformed repository is refused before any request is made', async () => {
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 1 })]);
  for (const bad of ['no-slash', '/leading', 'trailing/', 'a/b/c', '../x', 'o/..', './r', 'o/.',
    'o/r?x=1', 'o/r#f', 'o/r%2fother', 'o/r\\other', 'o/r name', 'o/r\nname', 'o/r\n', 'o/r\r', 'o/répo']) {
    for (const request of [dispatchCollection, getRun, listArtifacts, downloadArtifact]) {
      await assert.rejects(() => request({ repository: bad, token: TOKEN, runId: 1, artifactId: 1, fetch: doFetch }),
        (err) => err.code === 'REPOSITORY', `${request.name} accepted ${JSON.stringify(bad)}`);
    }
  }
  assert.equal(doFetch.calls.length, 0, 'a bad repository must not produce a request');
});

test('inputs are stringified, and empty ones are dropped rather than sent blank', async () => {
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 1 })]);
  await dispatchCollection({
    repository: REPO, token: TOKEN, fetch: doFetch,
    inputs: { topic: 'x', max_pages: 8, client_ref: '', runner: undefined },
  });
  const body = JSON.parse(doFetch.calls[0].init.body);
  assert.deepEqual(body.inputs, { topic: 'x', max_pages: '8' },
    'workflow inputs are strings on the wire, and an empty client_ref must not be sent as ""');
});

// ---------------------------------------------------------------- waiting

test('waiting reports "waiting" as a status rather than treating it as a stall', async () => {
  const seen = [];
  const doFetch = stubFetch([
    jsonResponse(200, { id: 1, status: 'waiting' }),
    jsonResponse(200, { id: 1, status: 'in_progress' }),
    jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' }),
  ]);
  const run = await waitForRun({
    repository: REPO, runId: 1, token: TOKEN, fetch: doFetch,
    intervalMs: 1, sleep: async () => {}, onStatus: (r) => seen.push(r.status),
  });
  assert.equal(run.conclusion, 'success');
  assert.deepEqual(seen, ['waiting', 'in_progress', 'completed'],
    'a protection rule holding a job is a status, not a failure to give up on');
});

test('a timeout says the run is still going, not that it failed', async () => {
  let clock = 0;
  const doFetch = stubFetch([jsonResponse(200, { id: 1, status: 'in_progress', html_url: 'h' })]);
  await assert.rejects(
    () => waitForRun({
      repository: REPO, runId: 1, token: TOKEN, fetch: doFetch,
      intervalMs: 1, timeoutMs: 10, sleep: async () => { clock += 20; }, now: () => clock,
    }),
    (err) => {
      assert.equal(err.code, 'TIMEOUT');
      assert.match(err.remedy, /still going/);
      return true;
    },
  );
});

// The independent audit 2026-11-04, F06: "no leftover operations". A watch arms one timer and puts a listener on its signal for
// each answer it waits for (ADR-0201); what it left behind would hold the MCP server, which watches again and again.
test('a watch leaves no timer and no abort listener behind, whichever way it ends', async () => {
  const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
  // The runner arms this test's watchdog once the test has started: it is counted from the first look on.
  await new Promise((resolve) => { setImmediate(resolve); });
  const ends = {
    'a completed run': { answer: async () => jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' }) },
    'a refusal': { answer: async () => jsonResponse(404, {}), code: 'HTTP' },
    'the deadline, a poll unanswered': { answer: () => new Promise(() => {}), timeoutMs: 20, code: 'TIMEOUT' },
    'the deadline, a body unread': { answer: async () => ({ ok: true, status: 200, json: () => new Promise(() => {}), text: () => new Promise(() => {}) }), timeoutMs: 20, code: 'TIMEOUT' },
  };
  for (const [how, { answer, timeoutMs = 60_000, code }] of Object.entries(ends)) {
    const signals = new Set();
    let listening = 0;
    const before = timers();
    const watched = waitForRun({
      repository: REPO, runId: 1, token: TOKEN, intervalMs: 1, timeoutMs,
      fetch: (url, init) => { signals.add(init.signal); setImmediate(() => { listening += getEventListeners(init.signal, 'abort').length; }); return answer(); },
    });
    const ended = await watched.then(() => 'completed', (err) => err.code);
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.equal(ended, code ?? 'completed', how);
    assert.equal(signals.size, 1, `${how}: the poll was given the watch's one signal`);
    if (code === 'TIMEOUT') assert.ok(listening > 0, `${how}: nothing listened while it waited, so this asks nothing`);
    for (const signal of signals) assert.equal(getEventListeners(signal, 'abort').length, 0, `${how}: a listener is left on the signal`);
    assert.equal(timers(), before, `${how}: a timer is left`);
  }
});

// Found 2026-10-01 (break-test, PR #182): every failed poll was fatal. A watch can last 30 minutes
// - up to 180 polls - and one dropped connection, one 502 or one HTML maintenance page ended it
// with RUN_FAILED while the run, and the credits it spends, went on unwatched.
const dropped = () => { throw new TypeError('fetch failed'); };
const htmlPage = { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); }, text: async () => '<html>' };

test('a transient failure while polling is retried, and the watch goes on to the result', async () => {
  for (const [what, transient] of [['a dropped connection', dropped], ['502', jsonResponse(502, {})], ['503', jsonResponse(503, {})],
    ['429', jsonResponse(429, {})], ['an HTML body on a 200', htmlPage]]) {
    const retries = [];
    const doFetch = stubFetch([
      jsonResponse(200, { id: 1, status: 'in_progress' }),
      transient,
      transient,
      jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' }),
    ]);
    const run = await waitForRun({
      repository: REPO, runId: 1, token: TOKEN, fetch: doFetch,
      intervalMs: 1, sleep: async () => {}, onRetry: (err, n) => retries.push(n),
    });
    assert.equal(run.conclusion, 'success', `${what} ended the watch`);
    assert.deepEqual(retries, [1, 2], `${what}: each retry is reported, numbered`);
  }
});

test('a poll that keeps failing gives up after five retries in a row, and a success resets the count', async () => {
  const fail = jsonResponse(503, {});
  const ok = jsonResponse(200, { id: 1, status: 'in_progress' });
  // Four failures, a success, four more: never five in a row, so the watch reaches the result.
  const recovering = stubFetch([fail, fail, fail, fail, ok, fail, fail, fail, fail, jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' })]);
  const run = await waitForRun({ repository: REPO, runId: 1, token: TOKEN, fetch: recovering, intervalMs: 1, sleep: async () => {} });
  assert.equal(run.conclusion, 'success', 'the count of failures in a row was not reset by a success');

  const down = stubFetch([fail]);
  await assert.rejects(
    () => waitForRun({ repository: REPO, runId: 1, token: TOKEN, fetch: down, intervalMs: 1, sleep: async () => {} }),
    (err) => { assert.equal(err.status, 503); return true; },
  );
  assert.equal(down.calls.length, 6, 'one poll and five retries, then the error');
});

test('a poll refused for the token or the run is not retried', async () => {
  for (const status of [401, 403, 404]) {
    const doFetch = stubFetch([jsonResponse(status, {})]);
    await assert.rejects(
      () => waitForRun({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch, intervalMs: 1, sleep: async () => {} }),
      (err) => { assert.equal(err.status, status); return true; },
    );
    assert.equal(doFetch.calls.length, 1, `HTTP ${status} was retried: a retry cannot change the answer`);
    await waitForRun({ repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([jsonResponse(status, {})]), intervalMs: 1, sleep: async () => {} })
      .catch((err) => assert.match(err.remedy ?? '', status === 404 ? /no run 7/ : /token/, `HTTP ${status} gave no way out of its own`));
  }
});

test("an error that ends the watch is followed by the way back to the run, unless it names it or the run's number is in doubt (re-review of #442's follow-up)", async () => {
  // The run goes on when the watch ends, and the command that was run dispatches another, so
  // retrying it pays for a second run. A 403 ended the watch with "wait ... before retrying" and no
  // run number; a 401's new token and a proxy's HTML page sent the operator back the same way.
  const queued = jsonResponse(200, { id: 7, status: 'queued' });
  const cases = [
    ['a 403 whose body was lost', { ok: false, status: 403, headers: new Headers(), text: async () => { throw new TypeError('terminated'); } },
      'HTTP', 403, /^wait at least one minute before retrying; if it is refused again, the token may not read/],
    ['a rate-limited 403', jsonResponse(403, { message: 'API rate limit exceeded' }, { headers: new Headers({ 'x-ratelimit-remaining': '0' }) }),
      'RATE_LIMITED', 403, /^wait at least one minute before retrying; back off further/],
    ['a 403 refusal', jsonResponse(403, { message: 'Resource not accessible by integration' }, { headers: new Headers() }),
      'HTTP', 403, /^the token may not read this repository's runs/],
    ['a 401', jsonResponse(401, {}, { headers: new Headers() }), 'HTTP', 401, /^the token was refused - it is expired or mistyped; create a new one/],
    ['an HTML body on every retry', htmlPage, 'BAD_BODY', 200, /^a JSON API answering with HTML is usually a proxy or a maintenance page - retry/],
  ];
  const watch = (responses, options = {}) => waitForRun({
    repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch(responses), intervalMs: 1, sleep: async () => {}, ...options,
  }).then(() => null, (err) => err);
  const wayBack = /; the run may be fine - pick it up again with --run-id 7 rather than dispatching another$/;
  for (const [what, second, code, status, first] of cases) {
    const error = await watch([queued, second]);
    assert.ok(error, `${what}: the watch did not end`);
    assert.equal(error.code, code, `${what}: ${error.message}`);
    assert.equal(error.status, status, what);
    assert.match(error.remedy, first, `${what}: its own remedy is not first - ${error.remedy}`);
    assert.match(error.remedy, wayBack, `${what}: no way back to the run - ${error.remedy}`);
  }
  // A failed poll the deadline overtakes is what the watch reports (ADR-0201), with the way back too.
  let clock = 0;
  const late = await watch([htmlPage], { timeoutMs: 1_000, sleep: async () => { clock += 2_000; }, now: () => clock });
  assert.equal(late?.code, 'BAD_BODY', late?.message);
  assert.match(late.remedy, wayBack, late.remedy);
  // A 404 before any poll read the run leaves its number in doubt. After one, the number is right -
  // the token lost sight of the run, or it was deleted - and the way back is named (second pass).
  const unknown = await watch([jsonResponse(404, {}, { headers: new Headers() })]);
  assert.equal(unknown?.status, 404, unknown?.message);
  assert.match(unknown.remedy, /^no run 7 on example-org\/example-project that the token can see - open the run's page, /, unknown.remedy);
  assert.doesNotMatch(unknown.remedy, /--run-id/, unknown.remedy);
  const gone = await watch([queued, jsonResponse(404, {}, { headers: new Headers() })]);
  assert.equal(gone?.status, 404, gone?.message);
  assert.equal(gone.message, 'could not read run 7: HTTP 404');
  assert.match(gone.remedy, /^run 7 was read at an earlier poll, so its number is right: /, gone.remedy);
  assert.doesNotMatch(gone.remedy, /check the number/, gone.remedy);
  assert.match(gone.remedy, wayBack, gone.remedy);
  // A dropped connection's remedy is getRun's, which names no flag - getRun is the MCP server's read of
  // a run too (a residual of #442) - and the watch adds the way back to it, once.
  const unreachable = await watch([queued, dropped]);
  assert.equal(unreachable?.code, 'NETWORK', unreachable?.message);
  assert.match(unreachable.remedy, /^check connectivity, then retry; the run may be fine/, unreachable.remedy);
  assert.match(unreachable.remedy, wayBack, unreachable.remedy);
  assert.equal(unreachable.remedy.split('--run-id').length - 1, 1, unreachable.remedy);
});

// Named as not covered in ADR-0232 (found 2026-11-09, while its remedies were written): a 404 for a run
// picked up by number said "check the number the dispatch printed" - no next step either way, and a
// dispatch the MCP server's caller never saw print. A 404 is a number with no run behind it or a run the
// token cannot see; the run's page tells which, and each has its way on (ADR-0243). Through getRun, the
// watch over a typed number, and getRunSummary, the MCP server's read: the same words, naming no flag.
test("a 404 for a run picked up by number names the run's page and a way on for either cause (found 2026-11-09)", async () => {
  const notFound = () => stubFetch([jsonResponse(404, { message: 'Not Found' }, { headers: new Headers() })]);
  const expected = 'no run 7 on example-org/example-project that the token can see - open the run\'s page, '
    + 'https://github.com/example-org/example-project/actions/runs/7: if it shows a run, the token cannot see it, and needs "Actions" set to read and write '
    + 'on example-org/example-project; if not, 7 is no run of example-org/example-project: pick up the run meant by the number its own page\'s address ends with';
  for (const [what, read] of [
    ['getRun', (fetch) => getRun({ repository: REPO, runId: 7, token: TOKEN, fetch })],
    ['the watch, over a typed number', (fetch) => waitForRun({ repository: REPO, runId: 7, token: TOKEN, fetch, intervalMs: 1, sleep: async () => {} })],
    ['getRunSummary', (fetch) => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch })],
  ]) {
    const error = await read(notFound()).then(() => null, (err) => err);
    assert.equal(error?.status, 404, `${what}: ${error?.message}`);
    assert.equal(error.remedy, expected, what);
  }
  // An API that is not GitHub's own has no address to give: the page is named by what its address ends with.
  const elsewhere = await getRun({ repository: REPO, runId: 7, token: TOKEN, fetch: notFound(), api: 'https://ghe.example/api/v3' }).then(() => null, (err) => err);
  assert.match(elsewhere?.remedy ?? '', /^no run 7 on example-org\/example-project that the token can see - open the run's page on GitHub, whose address ends \/actions\/runs\/7: /);
  assert.doesNotMatch(elsewhere.remedy, /https:/, elsewhere.remedy);
});

// A residual of #442 (a 404 at a dispatch's first poll, unchecked offline). Its number came from GitHub's
// own dispatch answer, one request earlier, so "check the number the dispatch printed" pointed at nothing
// to check, and no way back was named: the command that was run - the one that dispatches, and pays for,
// another run - was all that was left. GitHub may not show a run yet that it has just started, so the
// watch retries such a 404 as it retries a 5xx, then names the way back (ADR-0232). A number someone
// typed (`--run-id`) may be wrong, and its 404 still ends the watch at once.
test('a 404 at the first poll of a run its caller dispatched is retried, then names the way back; one picked up by number is not retried (a residual of #442)', async () => {
  const missing = jsonResponse(404, { message: 'Not Found' }, { headers: new Headers() });
  const watch = (responses, options = {}) => {
    const fetch = stubFetch(responses);
    const retries = [];
    const ended = waitForRun({
      repository: REPO, runId: 7, token: TOKEN, fetch, intervalMs: 1, sleep: async () => {}, onRetry: (err, n) => retries.push(n), ...options,
    }).then((run) => ({ run }), (error) => ({ error }));
    return ended.then((outcome) => ({ ...outcome, polls: fetch.calls.length, retries }));
  };
  // GitHub shows the run at the third poll: the watch goes on to the result.
  const shown = await watch([missing, missing, jsonResponse(200, { id: 7, status: 'in_progress' }), jsonResponse(200, { id: 7, status: 'completed', conclusion: 'success' })], { dispatched: true });
  assert.equal(shown.error, undefined, shown.error?.message);
  assert.equal(shown.run.conclusion, 'success');
  assert.deepEqual(shown.retries, [1, 2], 'each 404 retried is reported, numbered');
  // It never does: five retries, then the 404 with the way back, and no number to check.
  const never = await watch([missing], { dispatched: true });
  assert.equal(never.error?.status, 404, never.error?.message);
  assert.equal(never.polls, 1 + dispatchModule.MAX_POLL_RETRIES);
  assert.equal(never.error.message, 'could not read run 7: HTTP 404');
  assert.match(never.error.remedy, /^run 7 is the number GitHub's dispatch answered with, not one typed, but no poll could read it: GitHub may not show the run yet, /, never.error.remedy);
  assert.match(never.error.remedy, /; the run may be fine - pick it up again with --run-id 7 rather than dispatching another$/, never.error.remedy);
  assert.doesNotMatch(never.error.remedy, /check the number/, never.error.remedy);
  // The deadline overtakes the retries: the same words.
  let clock = 0;
  const late = await watch([missing], { dispatched: true, timeoutMs: 1_000, sleep: async () => { clock += 2_000; }, now: () => clock });
  assert.equal(late.error?.status, 404, late.error?.message);
  assert.equal(late.polls, 1);
  assert.match(late.error.remedy, /pick it up again with --run-id 7 rather than dispatching another$/, late.error.remedy);
  // A 404 after a poll read the run is about a number that is right, retried or not: it ends the watch.
  const gone = await watch([jsonResponse(200, { id: 7, status: 'queued' }), missing], { dispatched: true });
  assert.equal(gone.polls, 2);
  assert.match(gone.error?.remedy ?? '', /^run 7 was read at an earlier poll/, gone.error?.remedy);
  // A run picked up by a number someone typed: one poll, and the run's page says whether the number or the
  // token is wrong (ADR-0243).
  for (const options of [{}, { dispatched: false }]) {
    const typed = await watch([missing], options);
    assert.equal(typed.polls, 1, JSON.stringify(options));
    assert.deepEqual(typed.retries, []);
    assert.match(typed.error?.remedy ?? '', /^no run 7 on example-org\/example-project that the token can see - open the run's page, /, typed.error?.remedy);
  }
});

test('retrying a failing poll does not outlast the deadline', async () => {
  let clock = 0;
  const doFetch = stubFetch([jsonResponse(502, {})]);
  await assert.rejects(
    () => waitForRun({
      repository: REPO, runId: 1, token: TOKEN, fetch: doFetch,
      intervalMs: 1, timeoutMs: 10, sleep: async () => { clock += 20; }, now: () => clock,
    }),
    (err) => { assert.equal(err.status, 502); return true; },
  );
  // No poll starts after the deadline (ADR-0201): the wait after the failure ends at it, and the
  // failure is what the watch reports.
  assert.equal(doFetch.calls.length, 1, 'a poll started after the deadline had passed');
});

// Found 2026-11-04 (independent audit, F06): the deadline was checked only once a poll had
// answered. A request that never answered held the watch past --timeout for as long as it hung,
// and a completed run it released late was returned as if in time. These run on the real clock:
// what is under test is a timer cutting off an await, which a fake clock cannot show.

/** What `promise` came to within `ms`: `{ value }`, `{ error }`, or 'still pending'. */
async function within(ms, promise) {
  let timer;
  const pending = new Promise((resolve) => { timer = setTimeout(() => resolve('still pending'), ms); });
  try {
    return await Promise.race([promise.then((value) => ({ value }), (error) => ({ error })), pending]);
  } finally {
    clearTimeout(timer);
  }
}

test('a poll still unanswered at the deadline is cut off, and the watch ends in TIMEOUT naming the run (audit F06)', async () => {
  const completed = { id: 7, status: 'completed', conclusion: 'success' };
  const runUrl = 'https://github.com/example-org/example-project/actions/runs/7';
  // Each is held until released, whatever the signal does: a fetch or a body that ignores it is
  // cut off too. A refusal whose status came is an answer, though its body was cut off, and its
  // own remedy comes first (review of #442, 2026-11-06). With no rate-limit header, the body that
  // would name a secondary limit is the one cut off, so that remedy is the wait, then the token's
  // permission - not the permission alone, to a token that read the run the poll before (re-review).
  // A 200 whose JSON is cut off answered too: it was said to have had no answer (re-review of #442, a
  // note of it; ADR-0223).
  const noAnswer = { message: /had no answer/ };
  const refused = (remedy) => ({ message: /answered HTTP 403, but its body was still being read/, remedy });
  const variants = [
    ['no response headers', (released) => released.then(() => jsonResponse(200, completed)), noAnswer],
    ['a body that never finishes', (released) => ({ ok: true, status: 200, json: () => released.then(() => completed) }),
      { message: /answered HTTP 200, but its body was still being read/ }],
    ['the body of a 403 that never finishes', (released) => ({ ok: false, status: 403, headers: new Headers(), text: () => released.then(() => '') }),
      refused(/^wait at least one minute before retrying; if it is refused again, the token may not read this repository's runs - it needs "Actions" set to read and write; the run is still going/)],
    ['the body of a rate-limited 403 that never finishes',
      (released) => ({ ok: false, status: 403, headers: new Headers({ 'x-ratelimit-remaining': '0' }), text: () => released.then(() => '') }),
      refused(/^wait at least one minute before retrying/)],
  ];
  for (const [what, second, expected] of variants) {
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    const doFetch = stubFetch([jsonResponse(200, { id: 7, status: 'queued', html_url: runUrl }), () => second(released)]);
    // 500 ms, so the first poll and a 1 ms wait fit inside the deadline on a loaded machine: at
    // 50 ms, a stall of 60 ms in the first poll ended the watch before the second (review of #442).
    const outcome = await within(5000, waitForRun({ repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, intervalMs: 1, timeoutMs: 500 }));
    release();
    assert.ok(outcome.error, `${what}: the watch was ${outcome === 'still pending' ? 'still pending 5 s after its 500 ms deadline' : 'answered'}`);
    assert.equal(outcome.error.code, 'TIMEOUT', `${what}: ${outcome.error.message}`);
    assert.equal(doFetch.calls.length, 2, `${what}: ${doFetch.calls.length} polls, not one answered and one cut off - ${outcome.error.message}`);
    assert.match(outcome.error.message, /run 7/);
    assert.match(outcome.error.message, expected.message, what);
    assert.match(outcome.error.message, /queued/, `${what}: the last status read is not named`);
    if (expected.remedy) assert.match(outcome.error.remedy, expected.remedy, `${what}: the refusal's own remedy is not first`);
    assert.match(outcome.error.remedy, /--run-id 7/, `${what}: no way back to the run`);
    assert.ok(outcome.error.remedy.includes(runUrl), `${what}: the remedy does not name the run's page`);
    assert.equal(doFetch.calls[1].init.signal?.aborted, true, `${what}: the request's signal was not aborted, so a real fetch would go on`);
  }
});

test('the wait before the next poll ends at the deadline, and no poll starts after it (audit F06)', async () => {
  let clock = 0;
  const slept = [];
  const doFetch = stubFetch([jsonResponse(200, { id: 1, status: 'in_progress' })]);
  await assert.rejects(
    () => waitForRun({
      repository: REPO, runId: 1, token: TOKEN, fetch: doFetch,
      intervalMs: 10_000, timeoutMs: 25_000, sleep: async (ms) => { slept.push(ms); clock += ms; }, now: () => clock,
    }),
    (err) => { assert.equal(err.code, 'TIMEOUT'); assert.match(err.message, /still in_progress/); return true; },
  );
  assert.deepEqual(slept, [10_000, 10_000, 5_000], 'a wait ran past the deadline');
  assert.equal(doFetch.calls.length, 3, 'a poll started after the deadline');
});

test('an answer that comes inside the deadline is taken, however late in it (audit F06)', async () => {
  const doFetch = stubFetch([async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' });
  }]);
  const outcome = await within(2000, waitForRun({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch, intervalMs: 1, timeoutMs: 1000 }));
  assert.equal(outcome.value?.conclusion, 'success', `a poll answered at 150 ms of a 1 s watch was not taken: ${outcome.error?.message ?? outcome}`);
});

test('a watch longer than a timer can hold is not cut off at its start (audit F06)', async () => {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const doFetch = stubFetch([() => released.then(() => jsonResponse(200, { id: 1, status: 'completed', conclusion: 'success' }))]);
  // 2^31 ms is one more than a setTimeout holds; given it, a timer fires after 1 ms.
  const watching = waitForRun({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch, timeoutMs: 2 ** 31 });
  const early = await within(200, watching);
  release();
  assert.equal(early, 'still pending', `the watch ended at once, its deadline past what a timer holds: ${early.error?.message}`);
  assert.equal((await watching).conclusion, 'success');
});

// The tests below time nothing. A deadline is 1 ms and the answer under it never comes, so the
// outcome is the same however loaded the machine is; or a fake clock ends the watch. A request asked
// with no signal is refused by `never` at once, so the code before ADR-0223 fails here, not hangs.
const never = (init) => (init?.signal ? new Promise(() => {}) : Promise.reject(new TypeError('no deadline reached this request')));
const hung = {
  answer: (url, init) => never(init),
  json: (url, init) => ({ ok: true, status: 200, headers: new Headers(), json: () => never(init), text: () => never(init) }),
  whole: (url, init) => ({ ok: true, status: 200, headers: new Headers(), arrayBuffer: () => never(init) }),
  stream: (url, init) => ({ ok: true, status: 200, headers: new Headers(), body: { [Symbol.asyncIterator]: () => ({ next: () => never(init) }) } }),
};

// Re-review of #442, 2026-11-06, a note of it: a 200 whose JSON was cut off at the watch's deadline came
// back from readJsonBody as the bare abort, with no status, and the watch said the poll "had no answer" -
// though its status had come, as a 403's does in the same place (ADR-0223). The frozen clock leaves the
// cut-off to the watch's 1 ms timer.
test("a 200 whose body is cut off at the watch's deadline is named as answered, not as no answer (re-review of #442)", async () => {
  const doFetch = stubFetch([jsonResponse(200, { id: 7, status: 'queued' }), hung.json]);
  const error = await waitForRun({
    repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, intervalMs: 1, sleep: async () => {}, timeoutMs: 1, now: () => 0,
  }).then(() => null, (err) => err);
  assert.equal(error?.code, 'TIMEOUT', error?.message);
  assert.equal(error.message, 'the status poll for run 7 answered HTTP 200, but its body was still being read when the watch ended after 1ms; it was queued at the poll before');
  assert.equal(error.remedy, 'the run is still going; check run 7, or pick it up again with --run-id 7 (and a longer --timeout)');
  assert.equal(doFetch.calls.length, 2, 'one poll answered and one cut off');
});

// Review of #442, finding 5, the part it left: a deadline was named in whole seconds, rounded, so a
// 250 ms watch ended "after 0s" and one of 1500 ms "after 2s" (ADR-0223). A fake clock ends each watch.
test('a deadline under a second is named in milliseconds, and the part of a second is kept (review of #442, finding 5)', async () => {
  for (const [timeoutMs, said] of [[250, '250ms'], [1500, '1.5s'], [1_800_000, '1800s']]) {
    let clock = 0;
    const still = await waitForRun({
      repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([jsonResponse(200, { id: 7, status: 'in_progress' })]),
      intervalMs: 10_000, timeoutMs, sleep: async (ms) => { clock += ms; }, now: () => clock,
    }).then(() => null, (err) => err);
    assert.equal(still?.message, `run 7 was still in_progress after ${said}`);
    // The clock passes the deadline before the first poll can start.
    let readings = 0;
    const unread = await waitForRun({
      repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([jsonResponse(200, { id: 7, status: 'in_progress' })]),
      timeoutMs, now: () => (readings++ === 0 ? 0 : timeoutMs),
    }).then(() => null, (err) => err);
    assert.equal(unread?.message, `run 7 was not read within ${said}`);
  }
});

// The review of #442, its check of F06's edge values: a timeoutMs of 0 or a negative number ended the
// watch before its first poll, and NaN fired its timer after 1 ms with a warning, the watch then saying
// "after NaNs". Only a library caller can pass one - collect-remote parses whole seconds, at least one -
// and the requests outside the watch take one too now (ADR-0223). Every answer is a completed run, so
// the old code returns, or times out, at once.
test('a timeoutMs that is not a positive, finite number of milliseconds is refused before any request (review of #442)', async () => {
  for (const [timeoutMs, got] of [[0, '0'], [-1, '-1'], [NaN, 'NaN'], [Infinity, 'Infinity'], [-Infinity, '-Infinity'],
    [null, 'null'], ['1000', 'a value of type string']]) {
    const doFetch = stubFetch([jsonResponse(200, { status: 'completed', conclusion: 'success', workflow_run_id: 7, artifacts: [] })]);
    for (const [what, request] of [
      ['waitForRun', () => waitForRun({ repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, intervalMs: 1, sleep: async () => {}, timeoutMs })],
      ['dispatchCollection', () => dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch, timeoutMs })],
      ['getRunSummary', () => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, timeoutMs })],
      ['listArtifacts', () => listArtifacts({ repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, timeoutMs })],
      ['downloadArtifact', () => downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch: doFetch, timeoutMs })],
    ]) {
      const error = await request().then(() => null, (err) => err);
      assert.equal(error?.code, 'TIMEOUT_MS', `${what}, timeoutMs ${got}: ${error ? `${error.code} ${error.message}` : 'it returned'}`);
      assert.equal(error.message, `timeoutMs must be a positive, finite number of milliseconds, got ${got}`);
      assert.match(error.remedy, /in milliseconds, more than 0/);
    }
    assert.equal(doFetch.calls.length, 0, `timeoutMs ${got}: a request was made`);
  }
});

// Found 2026-11-09, while the deadlines of ADR-0223 were written: the watch's intervalMs was taken as
// given. NaN, a negative number, 0, null or a string made each wait a 1 ms timer - NaN and a negative
// number with a warning - so the watch polled as fast as GitHub answered and spent the token's rate limit
// on one run. It is refused as timeoutMs is (ADR-0232). And a wait longer than a timer holds fired after
// 1 ms the same way, beside a deadline longer still: no wait asks for more than 2^31-1 ms. Every answer is
// a run in progress, so the old code polls until the 50 ms deadline instead of refusing.
test("a watch's intervalMs that is not a positive, finite number of milliseconds is refused before its first poll (found 2026-11-09)", async () => {
  for (const [intervalMs, got] of [[0, '0'], [-5, '-5'], [NaN, 'NaN'], [Infinity, 'Infinity'], [null, 'null'], ['1000', 'a value of type string']]) {
    const doFetch = stubFetch([jsonResponse(200, { status: 'in_progress' })]);
    const error = await waitForRun({ repository: REPO, runId: 7, token: TOKEN, fetch: doFetch, intervalMs, timeoutMs: 50 })
      .then(() => null, (err) => err);
    assert.equal(error?.code, 'INTERVAL_MS', `intervalMs ${got}: ${error ? `${error.code} ${error.message}` : 'it returned'}`);
    assert.equal(error.message, `intervalMs must be a positive, finite number of milliseconds, got ${got}`);
    assert.match(error.remedy, /^pass the wait between polls in milliseconds, more than 0, or leave it out for the default/);
    assert.equal(doFetch.calls.length, 0, `intervalMs ${got}: a poll was made`);
  }
  // A long one is asked of a timer only as far as one holds: 2^31-1 ms, about 24.8 days.
  let clock = 0;
  const slept = [];
  const day = 24 * 60 * 60_000;
  await waitForRun({
    repository: REPO, runId: 7, token: TOKEN, fetch: stubFetch([jsonResponse(200, { id: 7, status: 'in_progress' })]),
    intervalMs: 30 * day, timeoutMs: 60 * day, sleep: async (ms) => { slept.push(ms); clock += ms; }, now: () => clock,
  }).then(() => null, (err) => err);
  assert.ok(slept.length >= 2 && slept.every((ms) => ms <= 2 ** 31 - 1), JSON.stringify(slept));
});

// Independent audit 2026-11-04, F06, the residual ADR-0201 named (the review of #442, its check of F06):
// the dispatch, the MCP server's read of a run, the artifact list and the download passed no signal, so
// nothing bounded them but undici's own timeouts - 300 s, and between two pieces of a body, so one that
// trickled in held the command for as long as it trickled. Each has a deadline of its own (ADR-0223).
test('each request outside the watch is cut off at its own deadline, in TIMEOUT that says whether its status came (audit F06)', async () => {
  const requests = [
    ['the dispatch', (fetch) => dispatchCollection({ repository: REPO, token: TOKEN, fetch, timeoutMs: 1 }),
      'the dispatch of collect.yml on example-org/example-project@main', [['its JSON', hung.json]]],
    ['the read of a run', (fetch) => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch, timeoutMs: 1 }),
      'the read of run 7', [['its JSON', hung.json]]],
    ['the artifact list', (fetch) => listArtifacts({ repository: REPO, runId: 7, token: TOKEN, fetch, timeoutMs: 1 }),
      'the artifact list of run 7', [['its JSON', hung.json]]],
    ['the download', (fetch) => downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch, timeoutMs: 1 }),
      'the download of artifact 9', [['a body read whole', hung.whole], ['a streamed body', hung.stream]]],
  ];
  for (const [what, request, named, bodies] of requests) {
    for (const [shape, answer, said] of [
      ['no answer', hung.answer, `${named} had no answer when its deadline of 1ms passed`],
      ...bodies.map(([body, answers]) => [`${body} that never finishes`, answers, `${named} answered HTTP 200, but its body was still being read when its deadline of 1ms passed`]),
    ]) {
      const doFetch = stubFetch([answer]);
      const error = await request(doFetch).then(() => null, (err) => err);
      assert.equal(error?.code, 'TIMEOUT', `${what}, ${shape}: ${error ? `${error.code} ${error.message}` : 'it returned'}`);
      assert.equal(error.message, said, `${what}, ${shape}`);
      assert.ok(error.remedy, `${what}, ${shape}: no remedy`);
      assert.equal(doFetch.calls.length, 1, `${what}, ${shape}`);
      assert.equal(doFetch.calls[0].init.signal?.aborted, true, `${what}, ${shape}: the request's signal was not aborted, so a real fetch would go on`);
    }
  }
});

// Independent audit 2026-11-04, F06, the residual ADR-0201 named. ADR-0201 left the dispatch without a
// deadline because one cut off may have been accepted, and a second dispatch is a second paid run; so
// a cut-off dispatch never says to repeat it (ADR-0223).
test('a dispatch cut off at its deadline is never called safe to repeat: its run may have started, and after a 200 it has (audit F06)', async () => {
  const cut = (answer) => dispatchCollection({ repository: REPO, token: TOKEN, fetch: stubFetch([answer]), timeoutMs: 1 }).then(() => null, (err) => err);
  const unanswered = await cut(hung.answer);
  assert.equal(unanswered?.code, 'TIMEOUT', unanswered?.message);
  assert.match(unanswered.remedy, /^the dispatch may have reached GitHub before it was cut off: look for a new run on the workflow's page on GitHub /);
  assert.match(unanswered.remedy, /; dispatch again only if none started, since a second dispatch starts, and pays for, a second run$/);
  const accepted = await cut(hung.json);
  assert.equal(accepted?.code, 'TIMEOUT', accepted?.message);
  assert.match(accepted.remedy, /^GitHub answered HTTP 200: it accepted the dispatch, and the run has started, but the answer naming it was cut off/);
  assert.match(accepted.remedy, /; dispatching again starts, and pays for, a second run$/);
  for (const error of [unanswered, accepted]) assert.doesNotMatch(error.remedy, /safe to repeat|then retry/, error.remedy);
  // A dispatch that never left is still safe to repeat, and says so.
  const unsent = await dispatchCollection({ repository: REPO, token: TOKEN, fetch: dropped }).then(() => null, (err) => err);
  assert.equal(unsent?.code, 'NETWORK', unsent?.message);
  assert.match(unsent.remedy, /safe to repeat/);
});

// Named as not covered in ADR-0232 (found 2026-11-09, while its remedies were written): a dispatch whose 200
// came and whose body the connection then dropped was BAD_BODY, "returned a body that is not JSON
// (terminated)", with "retry, then check api.github.com" - and GitHub's 200 is GitHub accepting the
// dispatch, so the retry started, and paid for, a second run. Its neighbours said the same: a 200 that is
// a proxy's page, "retry", and a 200 with no workflow_run_id, "pin X-GitHub-Api-Version", which this module
// always does. Now the cut answer is NO_RUN_ID, the run named as started; the others say the dispatch may
// have reached GitHub; and every remedy of a dispatch that may have started - a deadline's two included
// (ADR-0223) - names where the run is found and which number picks it up, the one its own page's address
// ends with (ADR-0243). The library never dispatches twice: each is one request.
test('a dispatch whose 200 answer was lost or was not GitHub\'s names the run as started or maybe started, never "retry" (found 2026-11-09)', async () => {
  const page = "the workflow's page on GitHub (https://github.com/example-org/example-project/actions/workflows/collect.yml)"
    + " and pick it up by its number, the one its own page's address ends with";
  const started = `; dispatching again starts, and pays for, a second run`;
  const maybe = `; dispatch again only if none started, since a second dispatch starts, and pays for, a second run`;
  const dispatch = (answer, extra = {}) => {
    const doFetch = stubFetch([answer]);
    return dispatchCollection({ repository: REPO, token: TOKEN, fetch: doFetch, ...extra })
      .then(() => assert.fail('the dispatch returned'), (err) => ({ err, calls: doFetch.calls.length }));
  };
  const cut = await dispatch(cutBody());
  assert.equal(cut.err.code, 'NO_RUN_ID', cut.err.message);
  assert.equal(cut.err.status, 200);
  assert.equal(cut.err.message, 'the dispatch was answered HTTP 200, but the connection failed while the answer naming its run was read '
    + '(terminated (other side closed)), so the run it started cannot be identified');
  assert.equal(cut.err.remedy, 'GitHub answered HTTP 200: it accepted the dispatch, and the run has started, but the answer naming it was lost '
    + `with the connection - find the run on ${page}${started}`);
  const html = await dispatch(htmlPage);
  assert.equal(html.err.code, 'BAD_BODY', html.err.message);
  assert.match(html.err.message, /^dispatch: HTTP 200 returned a body that is not JSON \(/);
  assert.equal(html.err.remedy, 'a JSON API answering with HTML is usually a proxy or a maintenance page, and one may answer in GitHub\'s place '
    + `after the dispatch has reached it: look for a new run on ${page}${maybe}`);
  const noId = await dispatch(jsonResponse(200, { something_else: true }));
  assert.equal(noId.err.code, 'NO_RUN_ID', noId.err.message);
  assert.ok(noId.err.remedy.endsWith(`, and the dispatch may have reached GitHub: look for a new run on ${page}${maybe}`), noId.err.remedy);
  const unanswered = await dispatch(hung.answer, { timeoutMs: 1 });
  assert.equal(unanswered.err.remedy, `the dispatch may have reached GitHub before it was cut off: look for a new run on ${page}${maybe}`);
  const accepted = await dispatch(hung.json, { timeoutMs: 1 });
  assert.equal(accepted.err.remedy, `GitHub answered HTTP 200: it accepted the dispatch, and the run has started, but the answer naming it was cut off - find the run on ${page}${started}`);
  for (const { err, calls } of [cut, html, noId, unanswered, accepted]) {
    assert.equal(calls, 1, `${err.code}: dispatched ${calls} times`);
    assert.doesNotMatch(err.remedy, /retry|safe to repeat|pin X-GitHub/, err.remedy);
  }
  // An API that is not GitHub's own has no page address to give; the number to pick the run up by stays.
  const elsewhere = await dispatch(cutBody(), { api: 'https://ghe.example/api/v3' });
  assert.ok(elsewhere.err.remedy.includes("find the run on the workflow's page on GitHub and pick it up by its number, the one its own page's address ends with;"), elsewhere.err.remedy);
});

// Independent audit 2026-11-04, F06, the residual ADR-0201 named. collect-remote and the MCP server
// name no deadline, so each request's own default is the one they get (ADR-0223).
test('a request outside the watch has a deadline when its caller names none: a minute, and ten for the download (audit F06)', async () => {
  assert.equal(dispatchModule.REQUEST_TIMEOUT_MS, 60_000);
  assert.equal(dispatchModule.DOWNLOAD_TIMEOUT_MS, 10 * 60_000);
  const listed = jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-default', expired: false }] });
  const zip = { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => new TextEncoder().encode('not a zip').buffer };
  const dir = tempDir('fp-deadline-default-');
  try {
    for (const [what, answers, request] of [
      ['dispatchCollection', [jsonResponse(200, { workflow_run_id: 7 })], (fetch) => dispatchCollection({ repository: REPO, token: TOKEN, fetch })],
      ['getRunSummary', [jsonResponse(200, { id: 7, status: 'queued' })], (fetch) => getRunSummary({ repository: REPO, runId: 7, token: TOKEN, fetch })],
      ['listArtifacts', [listed], (fetch) => listArtifacts({ repository: REPO, runId: 7, token: TOKEN, fetch })],
      ['downloadArtifact', [zip], (fetch) => downloadArtifact({ repository: REPO, artifactId: 1, token: TOKEN, fetch })],
      ['fetchCorpus', [listed, zip], (fetch) => fetchCorpus({ repository: REPO, runId: 7, token: TOKEN, fetch, outDir: dir })],
    ]) {
      const doFetch = stubFetch(answers);
      await request(doFetch);
      assert.equal(doFetch.calls.length, answers.length, what);
      for (const { url, init } of doFetch.calls) {
        assert.ok(init.signal instanceof AbortSignal, `${what}: ${url} was asked with no deadline`);
        assert.equal(init.signal.aborted, false, `${what}: ${url}`);
      }
    }
  } finally { cleanup(dir); }
});

// ---------------------------------------------------------------- the artifact

test('an expired artifact is named as expired, with the reason it is gone', async () => {
  const doFetch = stubFetch([{ ok: false, status: 410, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }]);
  await assert.rejects(() => downloadArtifact({ repository: REPO, artifactId: 1, token: TOKEN, fetch: doFetch }),
    (err) => {
      assert.equal(err.code, 'EXPIRED');
      assert.match(err.remedy, /transport|persists|retention/);
      return true;
    });
});

test('listArtifacts returns the array, not the envelope', async () => {
  const doFetch = stubFetch([jsonResponse(200, { total_count: 1, artifacts: [{ id: 5, name: 'fetchproof-corpus-v1-x' }] })]);
  const out = await listArtifacts({ repository: REPO, runId: 1, token: TOKEN, fetch: doFetch });
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 5);
});

// The fresh-eyes review of #441 and #442, C5-F3 (b): a 200 whose JSON held no `artifacts` array was read
// as an empty list, so a run with a package was said to have none - NO_ARTIFACT, "check the upload step,
// or re-collect", and the artifact's own error, so no way back was offered - and a `null` body or a list
// that is not an array threw a raw TypeError, reported as UNKNOWN. GitHub's answer always holds the list,
// so one without it is BAD_BODY, as an answer that is not JSON is, and the way back follows (ADR-0232).
test('a 200 artifact list with no list of artifacts is BAD_BODY with the way back, not a run with no package (the fresh-eyes review of #441 and #442, C5-F3)', async () => {
  const dir = tempDir('fp-no-list-');
  try {
    for (const body of [{}, { total_count: 1 }, null, { artifacts: 'none' }, { artifacts: { id: 1 } }]) {
      const listed = await listArtifacts({ repository: REPO, runId: 3, token: TOKEN, fetch: stubFetch([jsonResponse(200, body)]) }).then(() => null, (err) => err);
      const what = JSON.stringify(body);
      assert.ok(listed instanceof DispatchError, `${what}: ${listed ? `${listed.name}: ${listed.message}` : 'it returned a list'}`);
      assert.equal(listed.code, 'BAD_BODY', `${what}: ${listed.message}`);
      assert.equal(listed.status, 200, what);
      assert.equal(listed.message, 'could not list artifacts for run 3: HTTP 200 returned JSON with no list of artifacts', what);
      assert.match(listed.remedy, /retry, then check api\.github\.com$/, what);
      const fetched = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: stubFetch([jsonResponse(200, body)]) }).then(() => null, (err) => err);
      assert.equal(fetched?.code, 'BAD_BODY', `${what}: ${fetched?.message}`);
      assert.equal(downloadRemedy(fetched, 'pick it up again: --run-id 3'), `${fetched.remedy}; pick it up again: --run-id 3`, what);
    }
  } finally { cleanup(dir); }
});

// Named as not covered in ADR-0232 (found 2026-11-09, while its remedies were written): an entry of the
// list with no string `name` threw a raw TypeError where fetchCorpus matched the name - collect-remote's
// UNKNOWN, with a way back that met the same list, and the MCP server's error with no code or remedy. Every
// entry of GitHub's list is an object with a string name and a whole-number id, so a list holding another
// is BAD_BODY, as a list with no list is (ADR-0232), naming the entry; an id that is not a whole number
// would have gone into the download's address (ADR-0243). Nothing is downloaded, and no folder is left.
test('an artifact list holding an entry that is not an artifact is BAD_BODY naming the entry, not a raw TypeError (found 2026-11-09)', async () => {
  const ours = { id: 1, name: 'fetchproof-corpus-v1-ok', expired: false };
  const dir = tempDir('fp-bad-entry-');
  try {
    for (const [entry, problem] of [
      [{ id: 2, expired: false }, 'has no name'],
      [{ id: 2, name: 42, expired: false }, 'has a name that is not text'],
      [null, 'is not an object'],
      ['fetchproof-corpus-v1-ok', 'is not an object'],
      [[ours], 'is not an object'],
      [{ name: 'fetchproof-corpus-v1-ok', expired: false }, 'has no whole-number id'],
      [{ id: '1/../../../user', name: 'fetchproof-corpus-v1-ok', expired: false }, 'has no whole-number id'],
      [{ id: 0, name: 'fetchproof-corpus-v1-ok', expired: false }, 'has no whole-number id'],
    ]) {
      const what = JSON.stringify(entry);
      const out = path.join(dir, 'out');
      const doFetch = stubFetch([jsonResponse(200, { artifacts: [ours, entry] })]);
      const error = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: out, fetch: doFetch }).then(() => null, (err) => err);
      assert.ok(error instanceof DispatchError, `${what}: ${error ? `${error.name}: ${error.message}` : 'it returned'}`);
      assert.equal(error.code, 'BAD_BODY', `${what}: ${error.message}`);
      assert.equal(error.status, 200, what);
      assert.equal(error.message, `could not list artifacts for run 3: HTTP 200 returned a list of artifacts whose entry 2 ${problem}`, what);
      assert.match(error.remedy, /likely a proxy's or a cache's - retry, then check api\.github\.com$/, what);
      assert.equal(downloadRemedy(error, 'pick it up again: --run-id 3'), `${error.remedy}; pick it up again: --run-id 3`, what);
      assert.equal(doFetch.calls.length, 1, `${what}: a download was asked for`);
      assert.equal(fs.existsSync(out), false, `${what}: a folder was left behind`);
    }
  } finally { cleanup(dir); }
});

test("GitHub's outer ZIP is unwrapped, and a bare package is left alone", () => {
  const inner = rawZip([{ name: 'manifest.json', data: '{}' }]);
  const outer = rawZip([{ name: 'fetchproof-corpus-v1-job-1.zip', data: inner }]);

  const wrapped = unwrapArtifact(outer);
  assert.equal(wrapped.unwrapped, true);
  assert.equal(wrapped.name, 'fetchproof-corpus-v1-job-1.zip');
  assert.deepEqual([...wrapped.bytes], [...inner], 'the inner package must come out byte-identical');

  // A package that is not wrapped must pass through untouched rather than being
  // half-opened: the validator judges one format, not a guess about packaging depth.
  const bare = unwrapArtifact(inner);
  assert.equal(bare.unwrapped, false);
  assert.deepEqual([...bare.bytes], [...inner]);
});

test('unwrapping refuses to guess when there is more than one candidate', () => {
  const outer = rawZip([
    { name: 'a.zip', data: rawZip([{ name: 'x', data: '1' }]) },
    { name: 'b.zip', data: rawZip([{ name: 'y', data: '2' }]) },
  ]);
  assert.equal(unwrapArtifact(outer).unwrapped, false, 'two candidates is not a package to unwrap, it is a package to refuse');
});

test('unwrapping a hostile outer archive does not throw', () => {
  // The outer ZIP comes from a transport, so it gets the same distrust as the inner one:
  // a container with structural problems is passed through for the validator to refuse,
  // never opened here.
  const hostile = rawZip([{ name: '../escape.zip', data: rawZip([{ name: 'x', data: '1' }]) }]);
  const out = unwrapArtifact(hostile);
  assert.equal(out.unwrapped, false);
  assert.equal(unwrapArtifact(Buffer.from('not a zip at all')).unwrapped, false);
});

// ---------------------------------------------------------------- pages fetched by URL

test('queries and URLs travel as one input, one per line, and nothing is sent when both are empty', () => {
  assert.deepEqual(queriesInput({ queries: ['q one', ' q two '], urls: ['https://a.example/x'] }),
    { value: 'q one\nq two\nhttps://a.example/x', error: '' });
  assert.deepEqual(queriesInput({}), { value: undefined, error: '' },
    'a dispatch without either must look exactly like one before these options existed');
});

test('a URL that is not http(s) is refused before dispatch, not searched on the runner', () => {
  for (const bad of ['ftp://a.example/x', 'file:///etc/passwd', 'https://', 'not a url']) {
    const r = queriesInput({ urls: [bad] });
    assert.equal(r.value, undefined, `${bad} was accepted`);
    assert.match(r.error, /http\(s\)/, `${bad}: the refusal should say what is expected`);
  }
});

// #308: a URL with a user name or password would become a workflow input anyone who can read
// the collector repository sees, and a ledger line nobody may edit.
test('a URL carrying credentials is refused before dispatch, naming the host and not the secret', () => {
  for (const bad of ['https://user:hunter2@a.example/x', 'https://hunter2@a.example/x']) {
    const r = queriesInput({ queries: ['q'], urls: [bad] });
    assert.equal(r.value, undefined, `${bad} was accepted`);
    assert.match(r.error, /carries credentials \(…@a\.example\)/, r.error);
    assert.doesNotMatch(r.error, /hunter2/, 'the refusal repeated the credential');
  }
  // Review of the first fix: collect.yml fetches any line that is an http(s) URL, so one sent
  // as a QUERY was dispatched, password and all. A line that only looks like such a URL - its
  // port does not parse, or a backslash stands for the slashes - is refused too.
  for (const bad of ['https://user:hunter2@a.example/x', 'https://user:hunter2@a.example:99999/x', 'https:\\user:hunter2@a.example/x']) {
    for (const input of [{ queries: [bad] }, { urls: [bad] }]) {
      const r = queriesInput(input);
      assert.equal(r.value, undefined, `${JSON.stringify(input)} was accepted`);
      assert.match(r.error, /carries credentials \(…@a\.example(:99999)?\)/, r.error);
      assert.doesNotMatch(r.error, /hunter2/, 'the refusal repeated the credential');
    }
  }
  assert.equal(queriesInput({ queries: ['how @ works', 'https://example.com/@user'] }).error, '', 'an @ in a search or a path is not a credential');
});

// The review from six points of view, 2026-12-24, F-19: each text a dispatch sends stands in a file of the run's project that a
// package fails for a key's shape, an address with a token in it in plan.json, so such a run paid for its pages and then ended
// without a package. It is refused before the dispatch, by its place, and an address by its host and path where those hold none.
test('text of a key\'s shape is refused before a dispatch, by its place and never quoted', () => {
  const { keyShapedInput } = dispatchModule;
  const key = `AKIA${'Q'.repeat(16)}`;
  const token = `?token=${'a1b2c3d4'.repeat(3)}`;
  assert.equal(keyShapedInput([['--topic', 'Access keys, their tokens and their limits'], ['--prior', undefined], ['--url 1', 'https://keys.example/access?page=2&sort=token'],
    ['--url 2', 'https://news.example/sk-hynix-reports-its-results'], ['--client-ref', 'sk-learn-contrib-examples']]), null);
  for (const [text, where, pattern] of [
    [`limits of ${key}`, '', 'aws-access-key-id'],
    [`https://keys.example/access${token}`, ' (keys.example/access)', 'bearer-in-url'],
    [` HTTPS:\\\\keys.example${token}#top`, ' (keys.example)', 'bearer-in-url'],
    [`https://user:hunter2@keys.example/access${token}`, ' (keys.example/access)', 'bearer-in-url'],
    [`https://keys.example/access says so,\nand ${key} is its example`, ' (keys.example/access)', 'aws-access-key-id'],
    [`https://keys.example/${key}/x`, '', 'aws-access-key-id'],
    [`https://${key}.example/x`, '', 'aws-access-key-id'],
    [`https://keys.example/${key}${token}`, '', 'aws-access-key-id, bearer-in-url'],
  ]) {
    const { error, remedy } = keyShapedInput([['--topic', 'Access keys'], ['--url 2', text]]);
    assert.ok(error.startsWith(`--url 2${where} holds text shaped like a key (${pattern}): a run given it would pay for its pages and then end without a package`), error);
    assert.ok(/address without it/.test(remedy) && !/akiaq|a1b2c3d4|hunter2/i.test(error + remedy), `${error} ${remedy}`);
  }
  assert.ok(keyShapedInput([['topic', key], ['prior', 'I expect a limit.'], ['urls[0]', `https://a.example/x${token}`]]).error
    .startsWith('topic holds text shaped like a key (aws-access-key-id); urls[0] (a.example/x) holds text shaped like a key (bearer-in-url): '), 'each is named');
  // A key this machine holds is no text to publish either, and SerpAPI's has no shape to know it by (Fable's review, 2026-12-24, F-62; ADR-0306).
  const held = { name: 'SERPAPI_API_KEY', value: 'a1b2c3d4'.repeat(8) };
  const inputs = [['--topic', 'Access keys'], ['--query 1', `why does ${held.value} fail`]];
  assert.equal(keyShapedInput(inputs), null, 'the premise: it has the shape of no key');
  const { error, remedy } = keyShapedInput(inputs, [held]);
  assert.equal(error, '--query 1 holds the value of SERPAPI_API_KEY, a key this machine holds: whoever can read the collector repository can read what its runs are given');
  assert.equal(remedy, 'leave that text out');
});

test('fetchCorpus refuses an out_dir it cannot write BEFORE it downloads anything', async () => {
  // The download is the slow, rate-limited part; learning afterwards that the folder was
  // unusable wasted it, and the raw ENOTDIR that surfaced carried no code a caller could
  // branch on (the MCP server reported it as UNKNOWN).
  const dir = tempDir();
  try {
    const file = path.join(dir, 'a-file');
    fs.writeFileSync(file, 'x');
    const doFetch = stubFetch([jsonResponse(200, { artifacts: [] })]);
    await assert.rejects(
      () => fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: path.join(file, 'sub'), fetch: doFetch }),
      (err) => {
        assert.ok(err instanceof DispatchError, `a raw ${err.code ?? err.name} escaped`);
        assert.equal(err.code, 'OUT_DIR');
        assert.match(err.message, /a-file/);
        assert.match(err.remedy, /writable folder/);
        return true;
      });
    assert.equal(doFetch.calls.length, 0, 'the run was queried before the folder was checked');
  } finally { cleanup(dir); }
});

// Found 2026-10-18 (review of #295): fetchCorpus created out_dir before it listed the run's
// artifacts, so a run whose artifact had expired left an empty folder behind; and a check that
// only looked at the nearest existing folder passed a name no folder can have.
test('fetchCorpus creates out_dir only when there is a package, and the early check creates nothing', async () => {
  const dir = tempDir();
  try {
    const out = path.join(dir, 'not-yet', 'deeper');
    const doFetch = stubFetch([jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-old', expired: true }] })]);
    await assert.rejects(() => fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: out, fetch: doFetch }),
      (err) => err.code === 'NO_ARTIFACT');
    assert.equal(fs.existsSync(path.join(dir, 'not-yet')), false, 'an expired artifact left the out_dir behind');

    assert.equal(usableOutDir(out, { create: false }), path.resolve(out));
    assert.equal(fs.existsSync(path.join(dir, 'not-yet')), false, 'the early check left the folder it proved');
    assert.throws(() => usableOutDir(path.join(dir, 'x'.repeat(300)), { create: false }), (err) => err.code === 'OUT_DIR');
  } finally { cleanup(dir); }
});

// Found 2026-09-28 (Arena break test 10, its R-2): writeZip and writeArtifact were moved to
// the whole-or-nothing write, but fetchCorpus - which writes the package it DOWNLOADED -
// still called fs.writeFileSync on the target. A failed write (full disk, quota, a killed
// job) emptied a package already sitting at that name before failing.
test('a downloaded package whose write fails leaves the package already there untouched', async () => {
  const dir = tempDir('fp-fetch-atomic-');
  const name = 'fetchproof-corpus-v1-probe';
  const target = path.join(dir, `${name}.zip`);
  const previous = Buffer.from('PREVIOUS PACKAGE\n'.repeat(200));
  fs.writeFileSync(target, previous);
  const doFetch = stubFetch([
    jsonResponse(200, { artifacts: [{ id: 7, name, expired: false }] }),
    { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('NEW BYTES, NOT A ZIP').buffer },
  ]);
  const real = fs.writeFileSync;
  fs.writeFileSync = (file, data, ...rest) => {
    real(file, Buffer.isBuffer(data) ? data.subarray(0, 4) : String(data).slice(0, 4), ...rest);
    const err = new Error('ENOSPC: no space left on device, write'); err.code = 'ENOSPC'; throw err;
  };
  let error = null;
  try {
    await fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: doFetch });
  } catch (err) { error = err; } finally { fs.writeFileSync = real; }
  assert.equal(error?.code, 'ENOSPC', `the failure must still reach the caller: ${error?.message}`);
  assert.deepEqual(fs.readFileSync(target), previous, 'the package already there was damaged');
  assert.ok(!fs.readdirSync(dir).some((f) => f.includes('.tmp-')), `a scratch file was left behind: ${fs.readdirSync(dir)}`);
});

// Found 2026-10-01 (break-test, PR #178): the package was written to path.join(dir, <name the
// API returned>), and a name with separators or `..` - `fetchproof-corpus-v1-/../../../pwned`
// - put it outside the --out directory. A wrapper ZIP's inner entry name became a path the same
// way. Names from the API are data, never paths: an unsafe one is refused, a wrapper entry is
// flattened to its file name.
test('a downloaded package cannot be written outside the directory asked for', async () => {
  const parent = tempDir('fp-escape-');
  const dir = path.join(parent, 'sub', 'out');
  fs.mkdirSync(dir, { recursive: true });
  const download = (name, body) => stubFetch([
    jsonResponse(200, { artifacts: [{ id: 1, name, expired: false }] }),
    { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) },
  ]);
  try {
    for (const name of ['fetchproof-corpus-v1-/../../../pwned', 'fetchproof-corpus-v1-\\..\\..\\pwned', 'fetchproof-corpus-v1-C:pwned', 'fetchproof-corpus-v1-a\u0000b']) {
      await assert.rejects(() => fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: download(name, Buffer.from('not a zip')) }),
        (e) => e instanceof DispatchError && e.code === 'ARTIFACT_NAME', `${JSON.stringify(name)} was not refused`);
    }
    // A nested entry is not GitHub's wrapper (#329: its one zip sits at the root), and an entry
    // naming a parent is refused by openZip already, so either download is kept whole under the
    // artifact's own name - inside --out either way, and the second beside the first, which it is not.
    for (const [entry, expected] of [['nested/package.zip', 'fetchproof-corpus-v1-ok.zip'], ['../../evil.zip', 'fetchproof-corpus-v1-ok-2.zip']]) {
      const r = await fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: download('fetchproof-corpus-v1-ok', rawZip([{ name: entry, data: 'inner' }])) });
      assert.equal(r.file, path.join(dir, expected), `the wrapper entry ${entry} named the file`);
    }
    assert.deepEqual(fs.readdirSync(parent).sort(), ['sub'], 'something was written outside --out');
    assert.deepEqual(fs.readdirSync(path.join(parent, 'sub')), ['out'], 'something was written outside --out');
  } finally { cleanup(parent); }
});

// The review from six points of view, 2026-12-24, F-57: the package was saved under the name of the entry inside GitHub's
// wrapper, over whatever stood there, so an artifact whose entry is `release.zip` replaced the folder's own; an MCP client
// names the folder, and a run's artifacts are its workflow's. The artifact's own name, which is checked, is the only one a
// package is saved under, and nothing there is replaced: the same bytes are the same package, fetched before, and beside any
// other file the package takes the next name. On the code before, `release.zip` was replaced, and so was the first package.
test('a package is saved under the artifact\'s own name and replaces no file: the same package again is found there, another takes the next name', async () => {
  const dir = tempDir('fp-saved-name-');
  const name = 'fetchproof-corpus-v1-job';
  const download = (inner, data) => fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: stubFetch([
    jsonResponse(200, { artifacts: [{ id: 1, name, expired: false }] }), bytesResponse(rawZip([{ name: inner, data }]))]) });
  fs.writeFileSync(path.join(dir, 'release.zip'), 'a release of the operator\'s own');
  const first = await download('release.zip', 'the package');
  assert.deepEqual([path.basename(first.file), first.already, first.left], [`${name}.zip`, false, null]);
  assert.equal(savedNote(first), '');
  const again = await download(`${name}.zip`, 'the package');
  assert.deepEqual([path.basename(again.file), again.already, again.left], [`${name}.zip`, true, null]);
  assert.equal(savedNote(again), 'it was there already, byte for byte');
  for (const [data, saved, already] of [['another one', `${name}-2.zip`, false], ['a third one', `${name}-3.zip`, false], ['another one', `${name}-2.zip`, true]]) {
    const other = await download('x.zip', data);
    assert.deepEqual([path.basename(other.file), other.already, fs.readFileSync(other.file, 'utf8')], [saved, already, data]);
    if (!already) assert.equal(savedNote(other), `${name}.zip is there already and is not this package, so it was left as it is`);
  }
  assert.equal(fs.readFileSync(path.join(dir, 'release.zip'), 'utf8'), 'a release of the operator\'s own', 'the operator\'s file was replaced');
  assert.equal(fs.readFileSync(first.file, 'utf8'), 'the package');
  assert.deepEqual(fs.readdirSync(dir).sort(), [`${name}-2.zip`, `${name}-3.zip`, `${name}.zip`, 'release.zip']);
});

// The same review, F-118: GitHub lists the artifacts of every attempt of a run, so a run started again after it had uploaded
// held two of one name, and fetchCorpus refused them for good as "a shape this format defines" no way of, a run paid for twice
// that nothing brought home. The newest is the last attempt's. Two of different names are still refused.
test('of a run\'s artifacts of one name the newest is fetched, in whatever order GitHub lists them, and two names are still refused', async () => {
  const at = (id, created_at, over = {}) => ({ id, name: 'fetchproof-corpus-v1-job', expired: false, created_at, ...over });
  const fetched = async (artifacts) => {
    const doFetch = stubFetch([jsonResponse(200, { artifacts }), bytesResponse(rawZip([{ name: 'x.zip', data: 'the package' }]))]);
    const dir = tempDir('fp-newest-');
    try { return (await fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: doFetch })).artifact.id; } finally { cleanup(dir); }
  };
  const [older, newer] = [at(11, '2026-12-20T10:00:00Z'), at(12, '2026-12-21T09:00:00Z')];
  assert.equal(await fetched([older, newer]), 12);
  assert.equal(await fetched([newer, older]), 12);
  assert.equal(await fetched([older, { ...newer, expired: true }]), 11, 'one that has expired is not there to fetch');
  assert.equal(await fetched([at(12), at(11)]), 12, 'with no date, the higher number is the newer');
  assert.equal(await fetched([at(15, '2026-12-19T10:00:00Z'), older]), 11, 'the date is asked before the number');
  assert.equal(await fetched([older, at(12, older.created_at)]), 12, 'of two of one second, the higher number');
  await assert.rejects(() => fetched([older, at(13, '2026-12-22T10:00:00Z', { name: 'fetchproof-corpus-v1-other' })]), (err) => err.code === 'NO_ARTIFACT' && /found 2/.test(err.message));
  // What a stopped run kept is no package, whatever it is beside.
  assert.equal(await fetched([older, at(14, '2026-12-23T10:00:00Z', { name: 'fetchproof-partial-job' })]), 11);
  await assert.rejects(() => fetched([at(14, '2026-12-23T10:00:00Z', { name: 'fetchproof-partial-job' })]), (err) => err.code === 'NO_ARTIFACT' && /found 0/.test(err.message));
});

// The same review, F-56: a package made of another repository or of another run validated PASS on this route, and both callers
// wrote the run asked for over the package's own, so the one field to compare always agreed. It fails now, SOURCE-MISMATCH,
// naming both. Two names GitHub holds for one repository are not two: letter case, and a former name, which is asked of
// GitHub only where the names differ; where it cannot be asked the package stands, with a warning that says so.
test('a package naming another run or repository as its source fails, and one naming the same repository by another name does not', async () => {
  const { basePackage, collectedProject, approvedProject, seal, IDENTITY } = await import('./artifact-fixtures.mjs');
  const { payload, manifest } = basePackage(collectedProject());
  const collected = rawZip([{ name: 'x.zip', data: seal(payload, manifest) }]);
  const approved = basePackage(approvedProject());
  const run = IDENTITY.workflowRunId;
  const fetched = async (asked, answers = [], bytes = collected) => {
    const doFetch = stubFetch([jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-job', expired: false }] }), bytesResponse(bytes),
      ...answers, () => assert.fail('GitHub was asked again')]);
    const dir = tempDir('fp-source-');
    try { return { ...(await fetchCorpus({ repository: REPO, runId: run, token: TOKEN, outDir: dir, fetch: doFetch, ...asked })).validation, calls: doFetch.calls.length }; } finally { cleanup(dir); }
  };
  const failed = (result, said) => {
    assert.deepEqual([result.status, result.buildAuthorized, result.errors.map((e) => e.code)], ['FAIL', false, ['SOURCE-MISMATCH']], JSON.stringify(result.errors));
    assert.equal(result.errors[0].message, said);
    assert.match(result.errors[0].remedy, /^do not use it: /);
  };
  const same = await fetched({});
  assert.deepEqual([same.status, same.repository, same.workflowRunId, same.calls], ['PASS', REPO, run, 2]);
  const shouted = await fetched({ repository: REPO.toUpperCase() });
  assert.deepEqual([shouted.status, shouted.calls], ['PASS', 2], 'letter case is no other repository, and nothing to ask GitHub');
  // F-19: a key the caller holds is asked for in the package (`credentialsIn`); this one's value is in its README-FIRST.
  const own = await fetched({ heldKeys: [{ name: 'GITHUB_TOKEN', value: REPO }] });
  assert.deepEqual([own.status, own.errors.every((e) => e.code === 'SECRET-DETECTED' && / holds the value of GITHUB_TOKEN, /.test(e.message))], ['FAIL', true], JSON.stringify(own.errors));

  // Another run, an approved package's too, which must not authorize a build.
  for (const bytes of [collected, rawZip([{ name: 'x.zip', data: seal(approved.payload, approved.manifest) }])]) {
    failed(await fetched({ runId: 5 }, [], bytes), `the package names run ${run} of ${REPO} as its source, and it was fetched from run 5 of ${REPO}`);
  }
  const id = (n) => jsonResponse(200, { id: n });
  const elsewhere = { repository: 'example-org/renamed' };
  const said = `the package names run ${run} of ${REPO} as its source, and it was fetched from run ${run} of example-org/renamed`;
  failed(await fetched(elsewhere, [id(1), id(2)]), said);
  failed(await fetched(elsewhere, [jsonResponse(404, {}), id(2)]), said);
  failed(await fetched(elsewhere, [jsonResponse(404, {}), jsonResponse(404, {})]), said);
  // A former name, which GitHub answers with the repository itself.
  const renamed = await fetched(elsewhere, [id(7), id(7)]);
  assert.deepEqual([renamed.status, renamed.warnings.filter((w) => w.code === 'SOURCE-NOT-COMPARED'), renamed.calls], ['PASS', [], 4]);
  for (const [what, answer, why] of [['a limit reached', jsonResponse(403, {}), /HTTP 403/], ['no connection', dropped, /fetch failed|could not reach/]]) {
    const unasked = await fetched(elsewhere, [answer, answer]);
    assert.equal(unasked.status, 'PASS', what);
    const [warning] = unasked.warnings.filter((w) => w.code === 'SOURCE-NOT-COMPARED');
    assert.ok(warning?.message.startsWith(`the package names ${REPO} as its repository, and GitHub could not be asked whether that is a former name of example-org/renamed (`), what);
    assert.match(warning.message, why, what);
    assert.deepEqual(noteLines([warning]), [`note: ${warning.message}`]);
  }
});

// A residual of #442: an artifact name too long to be a file name was not refused, so its write failed -
// as UNKNOWN on Windows (the rename's ENOENT), as OUT_DIR "could not inspect" on Linux (ENAMETOOLONG) - and
// either way the remedy named the way back to the run, whose next download meets the same name. It is the
// artifact's own ARTIFACT_NAME now, judged in UTF-8 bytes on every host (ADR-0232): a name of 141
// characters and 257 bytes is one NTFS writes and ext4 refuses.
test('an artifact name longer than a file name may be is refused by name before anything is written, with no way back offered (a residual of #442)', async () => {
  const dir = tempDir('fp-long-name-');
  const download = (name, body = Buffer.from('not a zip')) => stubFetch([
    jsonResponse(200, { artifacts: [{ id: 1, name, expired: false }] }),
    { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) },
  ]);
  const prefix = 'fetchproof-corpus-v1-';
  try {
    for (const [what, name, bytes] of [
      ['300 characters', `${prefix}${'x'.repeat(279)}`, 304],
      ['141 characters, 257 bytes', `${prefix}${String.fromCharCode(0xe9).repeat(116)}`, 257],
    ]) {
      const error = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: download(name) }).then(() => null, (err) => err);
      assert.ok(error instanceof DispatchError, `${what}: ${error ? `${error.name} ${error.code} ${error.message}` : 'it was written'}`);
      assert.equal(error.code, 'ARTIFACT_NAME', `${what}: ${error.message}`);
      assert.equal(error.message, `the artifact's name is too long to be a file name: ${bytes} bytes as UTF-8, where a file name holds at most 255; `
        + `it begins ${JSON.stringify([...name].slice(0, 40).join(''))}`);
      assert.match(error.remedy, /^nothing was written\. .* check what uploaded it$/);
      assert.equal(downloadRemedy(error, 'pick it up again: --run-id 3'), error.remedy, `${what}: another download meets the same name`);
      assert.deepEqual(fs.readdirSync(dir), [], `${what}: something was written`);
    }
    // The package's own entry in GitHub's wrapper names no file, however long it is (F-57, above); and a name of 255 bytes is written.
    const inner = `${prefix}${'y'.repeat(300)}.zip`;
    const wrapped = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: download(`${prefix}ok`, rawZip([{ name: inner, data: 'the package' }])) });
    assert.deepEqual([path.basename(wrapped.file), fs.readFileSync(wrapped.file, 'utf8')], [`${prefix}ok.zip`, 'the package']);
    const fits = `${prefix}${'z'.repeat(230)}`;
    const written = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: download(fits) });
    assert.equal(written.file, path.join(dir, `${fits}.zip`));
    assert.equal(Buffer.byteLength(path.basename(written.file)), 255);
    assert.ok(fs.existsSync(written.file), written.file);
  } finally { cleanup(dir); }
});

// Found 2026-10-01 (break-test, PR #178): unwrapArtifact caught a wrapper it could not open,
// but not an inner entry it could not READ - an invalid deflate stream threw ZIP-READ out of
// fetchCorpus, past the validator that exists to judge exactly such bytes.
test('a wrapper whose inner package cannot be decompressed is judged by the validator, not thrown', async () => {
  const { buildZip } = await import('../lib/archive.mjs');
  const bytes = buildZip([{ name: 'package.zip', data: 'hello'.repeat(100) }]);
  bytes.fill(255, 41, 46);                 // inside the deflated payload: an invalid block type
  assert.throws(() => (/** the fixture must really be corrupt */ require_read(bytes)), /could not be decompressed/);
  const r = unwrapArtifact(bytes);
  assert.equal(r.unwrapped, false);
  assert.equal(r.bytes, bytes, 'the bytes are handed on as they came');
  assert.match(r.unreadable?.message ?? '', /could not be decompressed/, 'and with the reason they did not read');

  const dir = tempDir('fp-corrupt-');
  try {
    const result = await fetchCorpus({ repository: REPO, runId: 1, token: TOKEN, outDir: dir, fetch: stubFetch([
      jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-ok', expired: false }] }),
      { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) },
    ]) });
    assert.notEqual(result.validation.status, 'PASS', 'a package that cannot be read must not validate');
    // The reason, not "manifest.json is not in the package" (review of #442, 2026-11-06).
    assert.deepEqual(result.validation.errors.map((e) => e.code), ['ZIP-READ'], JSON.stringify(result.validation.errors));
    assert.match(result.validation.errors[0].message, /^the package inside GitHub's wrapper does not read: entry "package\.zip" could not be decompressed/);
  } finally { cleanup(dir); }
});

// Found 2026-11-06 (review of #442): a wrapper whose one package fails its CRC-32, its two
// headers agreeing so the wrapper opens, was handed on as it came, and the validator could only
// say "manifest.json is not in the package ... regenerate it". The reason is reported now, with
// the download to repeat.
test('a wrapper whose package fails its CRC-32 is reported as that, with a download to repeat, not as a missing manifest', async () => {
  const entry = 'fetchproof-corpus-v1-ok.zip';
  const bytes = rawZip([{ name: entry, data: 'the package, as the runner packed it' }]);
  const eocd = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const wrong = (bytes.readUInt32LE(14) ^ 1) >>> 0;
  bytes.writeUInt32LE(wrong, 14);                                   // the local header's CRC-32,
  bytes.writeUInt32LE(wrong, bytes.readUInt32LE(eocd + 16) + 16);   // and the directory's: they agree
  assert.deepEqual(importedOpenZip(bytes).problems, [], 'the fixture must open: only its body disagrees');
  const r = unwrapArtifact(bytes);
  assert.equal(r.unwrapped, false);
  assert.equal(r.bytes, bytes, 'the bytes are handed on as they came');
  assert.deepEqual({ ...r.unreadable, message: undefined }, { entry, code: 'ZIP-READ', message: undefined });
  assert.match(r.unreadable.message, /does not match its CRC-32/);

  const dir = tempDir('fp-badcrc-');
  try {
    // In collect-remote's words for the way back, which it passes (ADR-0232).
    const result = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, downloadAgain: 'download it again with --run-id 3', fetch: stubFetch([
      jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-ok', expired: false }] }),
      { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) },
    ]) });
    assert.equal(result.validation.status, 'FAIL');
    assert.equal(result.validation.buildAuthorized, false);
    assert.deepEqual(result.validation.errors.map((e) => e.code), ['ZIP-READ'], JSON.stringify(result.validation.errors));
    const [problem] = result.validation.errors;
    assert.match(problem.message, /^the package inside GitHub's wrapper does not read: entry "fetchproof-corpus-v1-ok\.zip" does not match its CRC-32/);
    assert.equal(problem.path, entry);
    assert.match(problem.remedy, /^download it again with --run-id 3; /);
    assert.equal(result.file, path.join(dir, 'fetchproof-corpus-v1-ok.zip'), "the wrapper is kept, under the artifact's name");
    assert.deepEqual(fs.readFileSync(result.file), bytes);
  } finally { cleanup(dir); }
});

// The fresh-eyes review of #441 and #442, C5-F3 (a): a proxy's or a captive portal's 200 HTML page where
// the artifact was due was written and judged as it came, and the validator's ZIP-READ said to download
// the artifact again "or regenerate it from the original corpus" - a paid re-collection, for bytes that
// never were the artifact. GitHub sends an artifact as a ZIP, so a download that does not read as one is
// a download to repeat, in its caller's words (ADR-0232); it is still written and judged.
test("a download that does not read as a ZIP is named as the download, with its caller's way back, not as a package to regenerate (the fresh-eyes review of #441 and #442, C5-F3)", async () => {
  const page = Buffer.from('<!doctype html><html><head><title>Sign in to continue</title></head><body>Proxy</body></html>');
  const r = unwrapArtifact(page);
  assert.equal(r.unwrapped, false);
  assert.equal(r.bytes, page, 'the bytes are handed on as they came');
  assert.equal(r.unreadable?.entry, null, JSON.stringify(r.unreadable));
  assert.equal(r.unreadable.code, 'ZIP-READ');
  assert.match(r.unreadable.message, /end-of-central-directory/);
  const dir = tempDir('fp-not-zip-');
  try {
    const fetch = () => stubFetch([
      jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-ok', expired: false }] }),
      { ok: true, status: 200, arrayBuffer: async () => page.buffer.slice(page.byteOffset, page.byteOffset + page.length) },
    ]);
    for (const [downloadAgain, first] of [[undefined, 'download it again from run 3'], ['call fetch_corpus again with workflow_run_id 3', 'call fetch_corpus again with workflow_run_id 3']]) {
      const result = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: fetch(), downloadAgain });
      assert.equal(result.validation.status, 'FAIL');
      assert.deepEqual(result.validation.errors.map((e) => e.code), ['ZIP-READ'], JSON.stringify(result.validation.errors));
      const [problem] = result.validation.errors;
      assert.match(problem.message, /^the download does not read as a ZIP, and GitHub sends an artifact as one \(no end-of-central-directory/, problem.message);
      assert.equal(problem.path, null);
      assert.ok(problem.remedy.startsWith(`${first}; if it comes back the same, check the connection or the proxy`), problem.remedy);
      assert.doesNotMatch(problem.remedy, /regenerate/, problem.remedy);
      assert.deepEqual(fs.readFileSync(result.file), page, 'the download is kept as it came');
    }
  } finally { cleanup(dir); }
});

test("a download's error names the way back to its run, unless another download would meet it too (re-review of #442, second pass)", async () => {
  // collect-remote printed a download's own remedy alone - "retry" after a proxy's HTML page or a
  // dropped download, a folder to fix - and running it again dispatches and pays for another run.
  const way = 'pick it up again: --run-id 3';
  const listed = jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-ok', expired: false }] });
  const fail = (responses, outDir) => fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir, fetch: stubFetch(responses) })
    .then(() => assert.fail('the download did not fail'), (err) => err);
  const dir = tempDir('fp-way-back-');
  try {
    const blocker = path.join(dir, 'a-file');
    fs.writeFileSync(blocker, '');
    const oversize = jsonResponse(200, {}, { headers: new Headers({ 'content-length': String(MAX_ARTIFACT_BYTES + 1) }) });
    const cases = [
      ['an HTML page for the list', [htmlPage], dir, 'BAD_BODY', true],
      ['a dropped download', [listed, dropped], dir, 'NETWORK', true],
      ['a folder that cannot be made', [listed], path.join(blocker, 'sub'), 'OUT_DIR', true],
      ['no corpus artifact', [jsonResponse(200, { artifacts: [] })], dir, 'NO_ARTIFACT', false],
      ['an expired artifact', [listed, jsonResponse(410, {})], dir, 'EXPIRED', false],
      ['an artifact too large', [listed, oversize], dir, 'TOO_LARGE', false],
    ];
    for (const [what, responses, outDir, code, joined] of cases) {
      const error = await fail(responses, outDir);
      assert.equal(error.code, code, `${what}: ${error.message}`);
      assert.ok(error.remedy, `${what}: no remedy of its own`);
      assert.equal(downloadRemedy(error, way), joined ? `${error.remedy}; ${way}` : error.remedy, what);
    }
    // A list that could not be reached names no flag of its own - listArtifacts is the MCP server's too
    // (a residual of #442) - so the way back follows it, as for a dropped download; an error with none
    // gets the way back alone.
    const unreachable = await fail([dropped], dir);
    assert.equal(unreachable.code, 'NETWORK', unreachable.message);
    assert.doesNotMatch(unreachable.remedy, /--/, unreachable.remedy);
    assert.equal(downloadRemedy(unreachable, way), `${unreachable.remedy}; ${way}`);
    assert.equal(downloadRemedy(new DispatchError('HTTP', 'could not list artifacts for run 3: HTTP 502', { status: 502 }), way), way);
  } finally { cleanup(dir); }
  // collect-remote reaches a download only over the network: what is pinned offline is that its
  // download stage takes its remedy from here.
  const source = fs.readFileSync(path.join(KIT_ROOT, 'bin', 'collect-remote.mjs'), 'utf8');
  assert.match(source, /got = await fetchCorpus\([^]*?remedy: namingToken\(downloadRemedy\(e, pickUpAgain\(\)\), /);
});

// A residual of #442: the `--run-id` wording, a flag of collect-remote's, reached the MCP server's text,
// whose caller has no such flag and calls fetch_corpus with the run's number - getRun's and
// listArtifacts' "check connectivity, then retry with --run-id N", and the remedy fetchCorpus gives a
// package inside the wrapper that does not read. getRun and listArtifacts serve both callers, so their
// remedies name no flag, and fetchCorpus's own problems carry the words its caller gives (ADR-0232).
// The watch is collect-remote's alone, and names `--run-id` as before (above).
test("the remedies collect-remote and the MCP server share name no flag, and fetchCorpus's own problem carries its caller's way back (a residual of #442)", async () => {
  for (const [what, call] of [
    ['getRun', () => getRun({ repository: REPO, runId: 3, token: TOKEN, fetch: dropped })],
    ['getRunSummary', () => getRunSummary({ repository: REPO, runId: 3, token: TOKEN, fetch: dropped })],
    ['listArtifacts', () => listArtifacts({ repository: REPO, runId: 3, token: TOKEN, fetch: dropped })],
  ]) {
    const error = await call().then(() => null, (err) => err);
    assert.equal(error?.code, 'NETWORK', `${what}: ${error?.message}`);
    assert.equal(error.remedy, 'check connectivity, then retry', what);
  }
  const entry = 'fetchproof-corpus-v1-ok.zip';
  const bytes = rawZip([{ name: entry, data: 'the package, as the runner packed it' }]);
  const eocd = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const wrong = (bytes.readUInt32LE(14) ^ 1) >>> 0;
  bytes.writeUInt32LE(wrong, 14);
  bytes.writeUInt32LE(wrong, bytes.readUInt32LE(eocd + 16) + 16);
  const dir = tempDir('fp-own-words-');
  try {
    for (const [downloadAgain, first] of [
      [undefined, 'download it again from run 3'],
      ['call fetch_corpus again with workflow_run_id 3', 'call fetch_corpus again with workflow_run_id 3'],
    ]) {
      const result = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, downloadAgain, fetch: stubFetch([
        jsonResponse(200, { artifacts: [{ id: 1, name: 'fetchproof-corpus-v1-ok', expired: false }] }),
        { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) },
      ]) });
      const [problem] = result.validation.errors;
      assert.match(problem.message, /^the package inside GitHub's wrapper does not read: /, problem.message);
      assert.equal(problem.remedy, `${first}; if it fails the same way, the stored artifact is damaged - re-collect`);
    }
  } finally { cleanup(dir); }
});

function require_read(bytes) {
  // openZip is what unwrapArtifact uses; reading the one entry is where the throw came from.
  return importedOpenZip(bytes).read('package.zip');
}

test('repository names with dots, underscores and hyphens retain their API path', async () => {
  const doFetch = stubFetch([jsonResponse(200, { workflow_run_id: 1 })]);
  await dispatchCollection({ repository: 'Example-org/project.name_v2-1', token: TOKEN, fetch: doFetch });
  assert.match(doFetch.calls[0].url, /\/repos\/Example-org\/project\.name_v2-1\/actions\//);
});

test('each query and URL must be one line before workflow input serialization', () => {
  for (const key of ['queries', 'urls']) {
    for (const value of ['https://a.example/x\ninjected', 'https://a.example/x\rinjected',
      'https://a.example/x\r\ninjected', '\nhttps://a.example/x', 'https://a.example/x\n', '\r\n']) {
      const r = queriesInput({ [key]: [value] });
      assert.equal(r.value, undefined, `${key}: ${JSON.stringify(value)} was serialized`);
      assert.match(r.error, /must be one line/);
    }
  }
});

// #329: downloadArtifact held the whole body (`arrayBuffer`) with no ceiling - 300 MB of zeros
// from a fake API cost 8 s and 1.3 GB RSS before the validator refused it - on the one read
// that takes bytes from a repository the operator may not control. It reads through a bound now.
function streamedResponse({ contentLength = null, chunk = Buffer.alloc(1024 * 1024), chunks = 1 } = {}) {
  const read = { chunks: 0, arrayBuffer: false, cancelled: false };
  let left = chunks;
  const body = new ReadableStream({
    pull(controller) {
      if (left-- <= 0) return controller.close();
      read.chunks += 1;
      controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.length));
    },
    cancel() { read.cancelled = true; },
  }, { highWaterMark: 0 });   // pulled only when read, so `read.chunks` counts what the reader took
  return {
    read,
    response: {
      ok: true, status: 200, body,
      headers: { get: (name) => (name.toLowerCase() === 'content-length' && contentLength !== null ? String(contentLength) : null) },
      arrayBuffer: async () => { read.arrayBuffer = true; throw new Error('the whole body must not be held'); },
    },
  };
}

test('#329 a download declaring more than the package ceiling is refused before its body is read', async () => {
  const { read, response } = streamedResponse({ contentLength: MAX_ARTIFACT_BYTES + 1, chunks: 1000 });
  await assert.rejects(() => downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch: stubFetch([response]) }),
    (err) => {
      assert.ok(err instanceof DispatchError);
      assert.equal(err.code, 'TOO_LARGE');
      assert.match(err.message, new RegExp(`${MAX_ARTIFACT_BYTES + 1}`));
      assert.match(err.remedy, /fewer pages/);
      return true;
    });
  assert.equal(read.chunks, 0, 'the body was read although its declared length was over the limit');
  assert.equal(read.arrayBuffer, false);
});

test('#329 a chunked download that grows past the ceiling is cut mid-stream and refused', async () => {
  const chunks = Math.ceil(MAX_ARTIFACT_BYTES / (1024 * 1024)) + 50;
  const { read, response } = streamedResponse({ chunks });
  await assert.rejects(() => downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch: stubFetch([response]) }),
    (err) => err instanceof DispatchError && err.code === 'TOO_LARGE');
  assert.ok(read.chunks < chunks, `all ${chunks} chunks were read`);
  assert.ok(read.cancelled, 'the stream was not cancelled');

  // Under the ceiling, the streamed body is returned whole.
  const small = streamedResponse({ chunk: Buffer.from('package bytes'), chunks: 3 });
  const bytes = await downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch: stubFetch([small.response]) });
  assert.equal(bytes.toString(), 'package bytes'.repeat(3));
});

// Found 2026-11-09, while the deadlines of ADR-0223 were written: a download whose connection failed
// before its body ended came out as fetch's raw TypeError ("terminated"), which collect-remote reported as
// UNKNOWN and the MCP server as an error with no code or remedy. It is NETWORK, naming its status and the
// cause, with nothing written, and the way back follows it (ADR-0232). Undici writes the cause as a
// SocketError under `cause`, as here.
test('a download whose connection fails while its body is read is NETWORK naming the cause, with the way back, not UNKNOWN (found 2026-11-09)', async () => {
  const cutMidway = () => {
    let sent = false;
    const body = new ReadableStream({
      pull(controller) {
        if (!sent) { sent = true; controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04])); return; }
        controller.error(Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) }));
      },
    });
    return { ok: true, status: 200, headers: new Headers({ 'content-length': '4096' }), body };
  };
  const failed = await downloadArtifact({ repository: REPO, artifactId: 9, token: TOKEN, fetch: stubFetch([cutMidway()]) }).then(() => null, (err) => err);
  assert.ok(failed instanceof DispatchError, failed ? `${failed.name}: ${failed.message}` : 'it returned');
  assert.equal(failed.code, 'NETWORK');
  assert.equal(failed.status, 200);
  assert.equal(failed.message, 'could not download artifact 9: HTTP 200 came, but the connection failed while its body was read (terminated (other side closed))');
  assert.equal(failed.remedy, 'nothing was written, and the artifact is not affected: check the connection or the proxy, then download it again');
  const dir = tempDir('fp-cut-download-');
  try {
    const listed = jsonResponse(200, { artifacts: [{ id: 9, name: 'fetchproof-corpus-v1-ok', expired: false }] });
    const error = await fetchCorpus({ repository: REPO, runId: 3, token: TOKEN, outDir: dir, fetch: stubFetch([listed, cutMidway()]) }).then(() => null, (err) => err);
    assert.equal(error?.code, 'NETWORK', error?.message);
    assert.equal(downloadRemedy(error, 'pick it up again: --run-id 3'), `${error.remedy}; pick it up again: --run-id 3`);
    assert.deepEqual(fs.readdirSync(dir), [], 'something was written');
  } finally { cleanup(dir); }
});

// #329: unwrapArtifact took any download holding exactly one `.zip` anywhere for GitHub's
// wrapper. A package that carries an audit bundle (`audit --zip`) holds one, three folders
// down beside manifest.json - and the bundle was written and validated as the corpus.
test('#329 a package holding an audit bundle is not mistaken for the wrapper; a root-level zip still is', () => {
  const bundle = rawZip([{ name: 'paths-with-spaces-v0.1-2026-10-11.md', data: '# audit' }]);
  const pkg = rawZip([
    { name: 'manifest.json', data: '{}' },
    { name: 'project/research/audits/paths-with-spaces-v0.1-2026-10-11.zip', data: bundle },
  ]);
  const bare = unwrapArtifact(pkg);
  assert.equal(bare.unwrapped, false, 'the audit bundle was pulled out of the package');
  assert.equal(bare.bytes, pkg);

  // Without manifest.json, a nested zip is still not the wrapper's: GitHub's sits at the root.
  const nested = rawZip([{ name: 'project/research/audits/a.zip', data: bundle }]);
  assert.equal(unwrapArtifact(nested).unwrapped, false);

  const outer = rawZip([{ name: 'fetchproof-corpus-v1-job-1.zip', data: pkg }]);
  const wrapped = unwrapArtifact(outer);
  assert.equal(wrapped.unwrapped, true);
  assert.deepEqual([...wrapped.bytes], [...pkg]);
});
