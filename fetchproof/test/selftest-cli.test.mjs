// The suite must run every requested group, or refuse before any tests start.
import { spawnSync } from 'node:child_process';
import { test, describe, assert, tempDir, path, KIT_ROOT, fs, TEST_TIMEOUT } from './harness.mjs';

describe('selftest-cli');

// The child runs two small groups that read only the kit (a few seconds) and gets the suite's
// own per-test time: a fixed 60 s around warc and similarity (31-34 s idle) ran out under the
// gate's load (2026-10-21).
const GROUPS = ['ordering', 'witness'];

function runGroups(groups, env = process.env) {
  const childEnv = { ...env };
  delete childEnv.FETCHPROOF_RESULT_FILE;
  return spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'selftest.mjs'), ...groups], {
    cwd: tempDir('fp-selftest-groups-'), env: childEnv, encoding: 'utf8', windowsHide: true, timeout: TEST_TIMEOUT,
  });
}

function output(result) {
  const error = result.error ? `${result.error.code ?? result.error.message}\n` : '';
  return `${error}${result.stdout}\n${result.stderr}`;
}

test('unknown groups are named and refused, alone or mixed with valid groups', () => {
  for (const groups of [['no-such-group'], ['warc', 'no-such-group'], ['no-such-group', 'warc']]) {
    const result = runGroups(groups);
    assert.equal(result.status, 2, output(result));
    assert.match(result.stderr, /no-such-group/);
    assert.match(result.stderr, /matches no test file/);
    assert.doesNotMatch(result.stdout, /^ok\s|all tests passed|passed, \d+ failed/m);
  }
});

test('multiple valid groups still run every matching test file', () => {
  const result = runGroups(GROUPS);
  assert.equal(result.status, 0, output(result));
  assert.match(result.stdout, /^ok\s+ordering >/m);
  assert.match(result.stdout, /^ok\s+witness >/m);
  assert.match(result.stdout, /all tests passed/);
});

test('regression subprocesses cannot overwrite the parent suite report', () => {
  const file = path.join(tempDir('fp-parent-report-'), 'parent-report.json');
  fs.writeFileSync(file, 'PARENT REPORT\n');
  const result = runGroups(GROUPS, { ...process.env, FETCHPROOF_RESULT_FILE: file });
  assert.equal(result.status, 0, output(result));
  assert.equal(fs.readFileSync(file, 'utf8'), 'PARENT REPORT\n');
});

// Independent audit 2026-11-04, section 14, item 30: which code path enforces the Node floor the
// README states? The comment above selftest's own refusal said the kit's commands refuse below it
// by name, and four of the 28 other entrypoints do, through `requireRuntime`; doctor reports the
// floor and the rest do not check. The comment names them now (ADR-0230), and this keeps its list
// and the entrypoints that call `requireRuntime` in step, in both directions.
test('the commands the selftest comment says refuse an old Node are the entrypoints that call requireRuntime', () => {
  const bin = path.join(KIT_ROOT, 'bin');
  const comment = fs.readFileSync(path.join(bin, 'selftest.mjs'), 'utf8').split(String.fromCharCode(10))
    .map((line) => line.trim()).filter((line) => line.startsWith('//')).map((line) => line.slice(2).trim()).join(' ');
  const claim = comment.match(/refuse by name[^:]*: ([a-z-]+(?:, [a-z-]+)* and [a-z-]+)/);
  assert.ok(claim, 'the selftest comment does not name the commands that refuse below the Node floor');
  const named = claim[1].split(/, | and /).sort();
  const refusing = fs.readdirSync(bin).filter((name) => name.endsWith('.mjs') && name !== 'selftest.mjs')
    .filter((name) => [...fs.readFileSync(path.join(bin, name), 'utf8').matchAll(/requireRuntime[(]([^)]*)[)]/g)]
      .some(([, args]) => !/node:[ ]*false/.test(args)))
    .map((name) => name.slice(0, -'.mjs'.length)).sort();
  assert.ok(refusing.length, 'no entrypoint calls requireRuntime: this reader no longer finds the calls');
  assert.deepEqual(named, refusing, 'the selftest comment and the entrypoints that refuse an old Node disagree');
});

// The fresh-eyes review of the test-runner fixes (2026-11-09), finding 6: live-collect.test.mjs said
// `FETCHPROOF_LIVE=1 SERPAPI_API_KEY=... node fetchproof/bin/selftest.mjs` runs the live collect, and
// the runner keeps the opt-in and removes the key (ADR-0123), so the file's OFF test passed and the run
// ended "all tests passed", exit 0, having run nothing live. Asked for, it is UNSUP now, by name
// (ADR-0247). The child is given the opt-in and what the runner leaves the file - no key, and a home
// of its own - so nothing here can reach a vendor whatever the runner does.
test('a live collect asked for under the runner is reported as not run, never as a pass', () => {
  const home = tempDir('fp-live-asked-home-');
  const env = { ...process.env, FETCHPROOF_LIVE: '1', HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home };
  for (const name of ['SERPAPI_API_KEY', 'FIRECRAWL_API_KEY', 'TAVILY_API_KEY', 'FETCHPROOF_ALLOW_UNSUP', 'FETCHPROOF_CONFIG', 'FETCHPROOF_HOME']) delete env[name];
  const result = runGroups(['live-collect'], env);
  assert.equal(result.status, 1, output(result));
  assert.match(result.stdout, /^UNSUP live-collect > LIVE COLLECT was asked for, and cannot run without a SerpAPI key$/m, output(result));
  assert.match(result.stdout, /NO-LIVE-KEY/);
  assert.match(result.stdout, /removes SERPAPI_API_KEY and FIRECRAWL_API_KEY and gives the run a scratch home/);
  assert.match(result.stdout, /0 passed, 0 failed, 1 unsupported/);
  assert.doesNotMatch(result.stdout, /all tests passed|NOT a full pass/);
});
