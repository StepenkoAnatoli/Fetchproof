// Builder requests and auto-collect (ADR-0148): the builder decides what is collected, the
// collector collects it. Requests are validated as untrusted input; the loop runs only on a
// collector, within its caps, never passes --fallback, and pauses when the credits run out.
// The kit's scripts are stand-ins here - nothing reaches a network. Delivery fixtures use
// real Git; the repeated allowance-state fixture injects finite Git responses and still
// runs the stand-in Node scripts.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, assertEqual, tempDir, fs, path, KIT_ROOT, makeProject, makePassingProject, requireGit, requireSymlink, fixtureInitArgs, levelWithUpstream } from './harness.mjs';
import { writeText, readText, readJson, writeJson, HEADERS, today } from '../lib/core.mjs';
import { parseTable, appendRow } from '../lib/corpus.mjs';
import { planProblems, contractUnknownIds, runResearch } from '../lib/research-run.mjs';
import {
  requestProblems, requestProblemsResolved, urlProblem, applyRequest, listRequests, writeResult, settingsProblem, saveAutoCollect, readAutoCollect, requestPages,
  autoCollectPath, recordSpend, reserveCollection, settleCollection, setPaused, recordTrustedResult, isTrustedResult,
  resultState, resultTrust, MAX_REQUEST_BYTES,
} from '../lib/requests.mjs';
import { createAutoCollect, execFile, spentPages, creditsStopped } from '../lib/auto-collect.mjs';
import { builderInstructions } from '../lib/panel.mjs';

describe('requests');

const GOOD = Object.freeze({ fact: 'What is the burst limit of endpoint X?', blocks: 'the retry design', urls: ['https://docs.example.com/limits'] });

// ---------------------------------------------------------------- validation

test('a well-formed request has no problems', () => {
  assertEqual(requestProblems({ ...GOOD }).length, 0);
  assertEqual(requestProblems({ fact: 'f', blocks: 'b', queries: ['x limits'], prefer: ['docs.example.com'], maxPages: 2 }).length, 0);
});

test('a malformed request is refused, each reason named', () => {
  const cases = [
    [null, /JSON object/],
    [[], /JSON object/],
    [{ ...GOOD, command: 'rm -rf' }, /unknown field "command"/],
    [{ blocks: 'b', urls: GOOD.urls }, /"fact" is required/],
    [{ ...GOOD, fact: 'x'.repeat(301) }, /name one fact/],
    [{ fact: 'f', blocks: 'b' }, /owner page/],
    [{ ...GOOD, urls: ['ftp://example.com/x'] }, /not http or https/],
    // As a string it reads as its one address (the phase-2 review of the collection, 2026-12-26, F12).
    [{ ...GOOD, urls: [[GOOD.urls[0]]] }, /urls\[0\] is not text/],
    [{ ...GOOD, urls: [{ url: GOOD.urls[0] }] }, /urls\[0\] is not text/],
    [{ ...GOOD, urls: 'https://example.com' }, /must be a list/],
    [{ ...GOOD, queries: [''] }, /queries\[0\]/],
    [{ ...GOOD, prefer: ['not a domain'] }, /prefer\[0\]/],
    [{ ...GOOD, unknown: 'X-1' }, /contract row/],
    [{ ...GOOD, unknown: 'U-1', topic: 'new' }, /new topic has no rows/],
    [{ ...GOOD, maxPages: 0 }, /maxPages/],
    [{ ...GOOD, maxPages: 2.5 }, /maxPages/],
  ];
  for (const [request, pattern] of cases) {
    const problems = requestProblems(request);
    assert(problems.some((p) => pattern.test(p)), `${JSON.stringify(request)} -> ${JSON.stringify(problems)}`);
  }
});

// Fable's review, 2026-12-24, F-62 (ADR-0306): the collector's own key in a request it was sent. The refusal is written beside the request
// and committed, so it names the field and nothing else is judged: the other problems quote what they find.
test('a request that holds a key this machine holds is refused by its field, and the refusal never quotes it', () => {
  const key = ['held', 'by', 'this', 'machine', '0123456789'].join('');
  const held = [{ name: 'SERPAPI_API_KEY', value: key }];
  for (const [over, field] of [[{ urls: [`ftp://docs.example.com/${key}`] }, 'urls[0]'], [{ queries: ['x limits', key] }, 'queries[1]'], [{ topic: key }, 'topic'], [{ fact: `why ${key}` }, 'fact']]) {
    const problems = requestProblems({ ...GOOD, ...over }, { held });
    assertEqual(problems.length, 1);
    assert(problems[0].startsWith(`${field} holds the value of SERPAPI_API_KEY, a key this machine holds: `) && !problems[0].includes(key), problems[0]);
  }
  assertEqual(requestProblems({ ...GOOD }, { held }).length, 0);
});

// Found 2026-10-18 (review of #293): a builder request whose topic held a line break passed
// intake, and the runner's new-project refused it after approval - recorded failed, not refused.
test('a request topic on two lines is refused at intake', () => {
  for (const topic of ['line one\nline two', 'a\rb']) {
    const problems = requestProblems({ ...GOOD, topic });
    assert(problems.some((p) => /"topic" must be one line/.test(p)), `${JSON.stringify(topic)} -> ${JSON.stringify(problems)}`);
  }
  assertEqual(requestProblems({ ...GOOD, topic: 'one line' }).length, 0);
});

test('a page on this machine or its network is refused - a request cannot aim the collector inward', () => {
  for (const url of ['http://localhost:47123/api/state', 'http://127.0.0.1/', 'http://10.0.0.5/x', 'http://169.254.169.254/latest/meta-data',
    'http://192.168.1.1/', 'http://[::1]/', 'http://app.localhost/', `https://${'user'}:${'pw'}@example.com/`]) {
    assert(urlProblem(url), `${url} was accepted`);
  }
  assertEqual(urlProblem('https://docs.example.com/limits'), '');
});

test('a builder hostname resolving to an internal address is refused', async () => {
  const problems = await requestProblemsResolved({ ...GOOD }, {
    resolveInternal: async (host) => host === 'docs.example.com' ? 'docs.example.com resolves to 127.0.0.1, an internal address' : null,
  });
  assert(problems.some((problem) => /resolves to 127\.0\.0\.1/.test(problem)), problems.join('; '));
});

test('a request over the per-request budget is refused, not trimmed', () => {
  const problems = requestProblems({ ...GOOD, maxPages: 10 }, { perRequestPages: 4 });
  assert(problems.some((p) => /over this collector's budget of 4/.test(p)), problems.join('; '));
  assertEqual(requestPages({ ...GOOD, maxPages: 3 }, 4), 3);
  assertEqual(requestPages({ ...GOOD }, 4), 4);
});

test('settings accept only the two modes and a folder inside the repository', () => {
  assertEqual(settingsProblem({ mode: 'auto', perRequestPages: 4, dailyPages: 20, dailySearches: 0, intervalMinutes: 5, topicsFolder: 'projects/new' }), '');
  for (const bad of [{ mode: 'approve' }, { mode: 'always' }, { perRequestPages: 26 }, { dailyPages: -1 }, { dailySearches: -1 }, { dailySearches: 1001 }, { intervalMinutes: 0 },
    { topicsFolder: '../outside' }, { topicsFolder: '/abs' }, { topicsFolder: 'C:/x' }, { topicsFolder: '.git' }, { fallback: true }]) {
    assert(settingsProblem(bad), `${JSON.stringify(bad)} was accepted`);
  }
});

// Independent audit 2026-11-04, FP-052 (E-9): the meter is changed under one lock of its own, and
// every writer of the file takes it - a writer that did not would read before a reservation and
// put the meter back without it, losing it as surely as the race the lock closes. A lock path that
// is not a file refuses each writer by the meter's own words and changes nothing; the readers take
// no lock, since every write replaces the file whole.
test('every writer of the daily page meter takes its lock, and a lock path that is not a file refuses each one', () => {
  const home = tempDir('fp-meter-writers-');
  const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
  saveAutoCollect({ mode: 'auto', perRequestPages: 2, dailyPages: 5 }, env);
  const project = makeProject(undefined, { content: true });
  writeText(path.join(project, 'research', 'requests', 'held.json'), JSON.stringify(GOOD));
  writeResult(project, 'held', { status: 'refused', problems: ['a fixture refusal'] });
  const meter = autoCollectPath(env);
  const before = readText(meter);
  const lock = path.join(path.dirname(meter), 'fetchproof.autocollect.lock');
  fs.mkdirSync(lock);
  const reservation = { day: readAutoCollect(env).spent.day, pages: 1, pauseReason: 'an earlier run in flight', settled: false };
  const writers = {
    saveAutoCollect: () => saveAutoCollect({ dailyPages: 6 }, env),
    recordSpend: () => recordSpend(1, env),
    reserveCollection: () => reserveCollection(1, 'a run in flight', env),
    settleCollection: () => settleCollection(reservation, 0, '', env),
    setPaused: () => setPaused('operator inspection', env),
    recordTrustedResult: () => recordTrustedResult(project, 'held', env),
  };
  try {
    for (const [name, write] of Object.entries(writers)) {
      let error = null;
      try { write(); } catch (err) { error = err; }
      assert(error, `${name} wrote the meter without its lock`);
      assertEqual(error.code, 'LOCK_STUCK', `${name}: ${error.message}`);
      assert(error.message.startsWith(`the daily page meter's lock is a directory, not a lock file: ${lock}. The meter was not changed.`), error.message);
      assert((process.platform === 'win32' ? /rmdir "/ : /rm -r "/).test(error.message), `${name}: the remedy does not remove a directory`);
      assertEqual(error.status, 409, `${name}: the panel would not show the refusal's words`);
      assertEqual(readText(meter), before, `${name} changed the meter`);
    }
    assertEqual(readAutoCollect(env).settings.dailyPages, 5, 'a reader needed the lock');
    // The record the meter refused waits beside it, and a reader finds it there without the lock (the
    // phase-2 review of the locks, 2026-11-09, F1): a refusal no longer loses it.
    assertEqual(isTrustedResult(project, 'held', env), true, 'the refused record was lost, or a reader needed the lock');
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
});

// The phase-2 review of the locks and the daily page meter (2026-11-09), F2: the meter was read through
// `readJson(file, {})`, which answers alike for no file, one that cannot be read and one that does not
// parse, so a meter with a trailing comma was read as an empty one and the next write saved that - the
// cap and today's spend back to the defaults, the pause gone, every trusted result dropped. A meter the
// kit cannot read is now refused by every writer, with the file and the remedy, and left as it is.
test('a daily page meter the kit cannot read is never written over: every writer refuses with its file and remedy', () => {
  for (const [label, make, says] of [
    ['a trailing comma', (file) => writeText(file, '{\n  "mode": "auto",\n  "dailyPages": 3,\n}\n'), /does not parse as JSON/],
    ['a JSON array', (file) => writeText(file, '[1, 2]\n'), /holds a JSON array, not a JSON object/],
    ['a directory', (file) => fs.mkdirSync(file), /is a directory/],
  ]) {
    const home = tempDir('fp-meter-unread-');
    const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
    const meter = autoCollectPath(env);
    make(meter);
    const before = fs.statSync(meter).isFile() ? readText(meter) : null;
    const project = makeProject(undefined, { content: true });
    writeText(path.join(project, 'research', 'requests', 'held.json'), JSON.stringify(GOOD));
    writeResult(project, 'held', { status: 'refused', problems: ['a fixture refusal'] });
    const reservation = { day: readAutoCollect(env).spent.day, pages: 1, pauseReason: 'an earlier run in flight', settled: false };
    const writers = {
      saveAutoCollect: () => saveAutoCollect({ mode: 'auto' }, env),
      recordSpend: () => recordSpend(1, env),
      reserveCollection: () => reserveCollection(1, 'a run in flight', env),
      settleCollection: () => settleCollection(reservation, 0, '', env),
      setPaused: () => setPaused('', env),
      recordTrustedResult: () => recordTrustedResult(project, 'held', env),
    };
    for (const [name, write] of Object.entries(writers)) {
      let error = null;
      try { write(); } catch (err) { error = err; }
      assert(error, `${label}: ${name} wrote over a meter it could not read`);
      assertEqual(error.code, 'METER_UNREADABLE', `${label}, ${name}: ${error.message}`);
      assertEqual(error.status, 409, `${label}, ${name}: the panel would not show the refusal's words`);
      assert(error.message.startsWith(`the daily page meter cannot be read: ${meter} `), `${label}, ${name}: ${error.message}`);
      assert(says.test(error.message) && error.message.includes('The meter was not changed.'), `${label}, ${name}: ${error.message}`);
      assert(/Repair it/.test(error.message) && /delete it to start again from the defaults/.test(error.message), `${label}, ${name}: no remedy: ${error.message}`);
      if (before !== null) assertEqual(readText(meter), before, `${label}: ${name} changed the meter`);
      else assert(fs.statSync(meter).isDirectory(), `${label}: ${name} replaced what stands at the meter's path`);
    }
    const read = readAutoCollect(env);
    assert(says.test(read.problem) && read.problem.startsWith(`the daily page meter cannot be read: ${meter} `), `${label}: the reader does not name the problem: ${read.problem}`);
  }
});

// The review from six points of view (2026-12-24), F-9's class, left over by its fix: with a file named ~/.agents, Linux and macOS answer ENOTDIR
// for the meter in it and Windows ENOENT, and only the second was no meter; the first was a meter another program holds.
test('a daily page meter whose path runs through a file is no meter yet: it reads as the defaults on every system', () => {
  const home = tempDir('fp-meter-through-');
  writeText(path.join(home, 'agents'), 'a file\n');
  const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'agents', 'config.json') };
  const defaults = readAutoCollect(env);
  assertEqual(defaults.problem, '', 'as this platform answers it');
  const real = fs.statSync;
  fs.statSync = function notAFolder(p, ...rest) {
    if (path.resolve(String(p)) === path.resolve(autoCollectPath(env))) throw Object.assign(new Error('ENOTDIR: not a directory'), { code: 'ENOTDIR' });
    return real.call(this, p, ...rest);
  };
  let read;
  try { read = readAutoCollect(env); } finally { fs.statSync = real; }
  assertEqual(JSON.stringify(read), JSON.stringify(defaults), 'as Linux and macOS answer it');
});

// Round 3 of the phase-2 review of the locks and the daily page meter (2026-11-10), F2: the fix above refused a
// meter that is not one JSON object, and a field of one that the kit never writes was still read as that
// field's default and saved by the next write. A cap the operator lowered by hand and typed as text came back
// as 20, and today's spend typed so as 0, which the cap then admitted again. Such a meter is refused as one
// that does not parse is, naming the field. A field that is not there is still its default: a meter an older
// kit wrote has no trustedResults.
test('a daily page meter whose fields do not hold what the kit writes is refused as one it cannot read, never read as the defaults and saved', () => {
  const day = today();
  const kitWrote = { mode: 'auto', perRequestPages: 2, dailyPages: 5, intervalMinutes: 5, topicsFolder: '', spent: { day, pages: 3 }, paused: '', trustedResults: {} };
  for (const [label, fields, says] of [
    ['a cap typed as text', { dailyPages: '5' }, /holds "dailyPages": "5", which the panel never saves/],
    ['today\'s spend typed as text', { spent: { day, pages: '3' } }, /holds "spent": \{"day":"\d{4}-\d{2}-\d{2}","pages":"3"\}/],
    ['a spend below zero', { spent: { day, pages: -3 } }, /holds "spent": /],
    ['a spend with no day', { spent: { pages: 3 } }, /holds "spent": /],
    ['a cap below zero', { dailyPages: -5 }, /holds "dailyPages": -5/],
    ['a limit of searches typed as text', { dailySearches: '5' }, /holds "dailySearches": "5", which the panel never saves/],
    ['a count of searches that is no number', { spent: { day, pages: 3, searches: null } }, /holds "spent": .*its pages and searches as whole numbers from 0/],
    ['a mode the panel does not have', { mode: 'always' }, /holds "mode": "always"/],
    ['a pause that is not text', { paused: 1 }, /holds "paused": 1/],
    ['trusted results that are a list', { trustedResults: [] }, /holds "trustedResults": \[\]/],
    ['a trusted-result record of another shape', { trustedResults: { held: { requestHash: 1, resultHash: 'b' } } }, /holds the trusted-result record "held"/],
  ]) {
    const home = tempDir('fp-meter-fields-');
    const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
    const meter = autoCollectPath(env);
    writeText(meter, `${JSON.stringify({ ...kitWrote, ...fields }, null, 2)}\n`);
    const before = readText(meter);
    const project = makeProject(undefined, { content: true });
    writeText(path.join(project, 'research', 'requests', 'held.json'), JSON.stringify(GOOD));
    writeResult(project, 'held', { status: 'refused', problems: ['a fixture refusal'] });
    const reservation = { day, pages: 1, pauseReason: 'an earlier run in flight', settled: false };
    const writers = {
      saveAutoCollect: () => saveAutoCollect({ mode: 'auto' }, env),
      recordSpend: () => recordSpend(1, env),
      reserveCollection: () => reserveCollection(1, 'a run in flight', env),
      settleCollection: () => settleCollection(reservation, 0, '', env),
      setPaused: () => setPaused('', env),
      recordTrustedResult: () => recordTrustedResult(project, 'held', env),
    };
    for (const [name, write] of Object.entries(writers)) {
      let error = null;
      try { write(); } catch (err) { error = err; }
      assert(error, `${label}: ${name} wrote over a meter holding a field the kit never writes`);
      assertEqual(error.code, 'METER_UNREADABLE', `${label}, ${name}: ${error.message}`);
      assertEqual(error.status, 409, `${label}, ${name}`);
      assert(error.message.startsWith(`the daily page meter cannot be read: ${meter} holds `), `${label}, ${name}: ${error.message}`);
      assert(says.test(error.message) && error.message.includes('The meter was not changed.'), `${label}, ${name}: ${error.message}`);
      assert(/Repair it/.test(error.message), `${label}, ${name}: no remedy: ${error.message}`);
      assertEqual(readText(meter), before, `${label}: ${name} changed the meter`);
    }
    const read = readAutoCollect(env);
    assert(says.test(read.problem), `${label}: the reader does not name the field: ${read.problem}`);
  }
  // What the kit writes, and a meter missing a field, as an older kit wrote it, are read as they are and written.
  for (const [label, stored] of [['the kit\'s own meter', kitWrote], ['a meter with no trustedResults', { ...kitWrote, trustedResults: undefined }]]) {
    const home = tempDir('fp-meter-fields-');
    const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
    writeText(autoCollectPath(env), `${JSON.stringify(stored, null, 2)}\n`);
    const read = readAutoCollect(env);
    assertEqual(read.problem, '', `${label}: ${read.problem}`);
    assertEqual(read.settings.dailyPages, 5, label);
    assertEqual(read.spent.pages, 3, label);
    recordSpend(1, env);
    assertEqual(readAutoCollect(env).spent.pages, 4, label);
  }
});

test('listRequests skips the collector\'s own files and ignores a name that is not an id', () => {
  const project = makeProject(undefined, { content: true });
  const dir = path.join(project, 'research', 'requests');
  writeText(path.join(dir, 'burst-limit.json'), JSON.stringify(GOOD));
  writeText(path.join(dir, 'burst-limit.plan.json'), '{}');
  writeText(path.join(dir, 'Bad Name.json'), '{}');
  writeText(path.join(dir, 'broken.json'), '{ nope');
  const listed = listRequests(project);
  assertEqual(listed.map((r) => r.id).join(','), 'Bad Name,broken,burst-limit');
  assert(listed[0].ignored, 'a bad name was read');
  assert(/does not parse/.test(listed[1].parseError), listed[1].parseError);
  assertEqual(listed[2].request.fact, GOOD.fact);
});

// The phase-2 review of the reader, 2026-12-26, F13: Windows PowerShell's `Out-File -Encoding utf8` puts a mark first, and the request was refused for an
// invisible token; `Set-Content` writes the machine's code page, and the letters past ASCII went into the contract as U+FFFD.
test('a request saved with a UTF-8 mark is read, and one that is no UTF-8 text is refused with the step that ends it, under the hash it had', () => {
  const project = makeProject(undefined, { content: true });
  const fact = 'Quelle est la limite de requ\u00eates par cl\u00e9?';
  const text = JSON.stringify({ ...GOOD, fact });
  const dir = path.join(project, 'research', 'requests');
  fs.mkdirSync(dir, { recursive: true });
  for (const [id, bytes, said] of [
    ['marked', Buffer.from(`\uFEFF${text}`), ''],
    ['ansi', Buffer.from(text, 'latin1'), 'is not UTF-8 text at line 1, and the kit reads UTF-8 - save it as UTF-8'],
    ['utf-16', Buffer.from(`\uFEFF${text}`, 'utf16le'), 'is saved as UTF-16, and the kit reads UTF-8 - save it as UTF-8'],
    ['a-nul', Buffer.from(`${text}\u0000`), 'holds a NUL character at line 1, which no text has - remove every NUL from it'],
    // What a power loss leaves of a file is no UTF-16 either.
    ['all-nul', Buffer.alloc(40), 'holds a NUL character at line 1, which no text has - remove every NUL from it'],
  ]) {
    fs.writeFileSync(path.join(dir, `${id}.json`), bytes);
    const item = listRequests(project).find((one) => one.id === id);
    assertEqual(item.parseError, said, id);
    assertEqual(item.request?.fact ?? '', said ? '' : fact, id);
    // A result recorded before still answers it.
    writeResult(project, id, { status: 'collected' });
    assertEqual(resultState(project, id).hashes.requestHash, item.requestHash, id);
  }
});

// ---------------------------------------------------------------- writing it into the project

test('applying a request adds an OPEN contract row, the plan entries, and a bounded plan for this run', () => {
  const project = makeProject(undefined, { topic: 'Apply topic', content: true });
  const { unknown, planFile } = applyRequest(project, 'burst-limit', { ...GOOD, queries: ['x burst limit'], prefer: ['docs.example.com'] }, 3);
  assertEqual(unknown, 'U-1');
  const rows = parseTable(readText(path.join(project, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows;
  assertEqual(rows.length, 1);
  assertEqual(rows[0].cells[0], 'U-1');
  assertEqual(rows[0].cells[3], 'OPEN');
  const plan = readJson(path.join(project, 'research', 'plan.json'));
  assertEqual(plan.urls.length, 1);
  assertEqual(plan.queries[0].why, 'U-1 request burst-limit');
  const run = readJson(path.join(project, planFile));
  assertEqual(run.topic, 'Apply topic');
  assertEqual(run.maxScrapes, 3);
  assertEqual(run.depth, 'quick');
  // A second request takes the next row, and naming a row that does not exist is refused.
  assertEqual(applyRequest(project, 'second', { ...GOOD, urls: ['https://docs.example.com/other'] }, 1).unknown, 'U-2');
  let threw = '';
  try { applyRequest(project, 'third', { ...GOOD, unknown: 'U-9' }, 1); } catch (err) { threw = err.message; }
  assert(/U-9 is not a row/.test(threw), threw);
});

// ADR-0204: with the contract's table below a comment never closed, the new OPEN row would be
// written inside it, read by nothing, and its plan run for an unknown no check sees. The append
// is refused before the plan is touched or the request's own plan written.
test('a request into a contract whose table is hidden is refused, and nothing is written', () => {
  const project = makeProject(undefined, { topic: 'Hidden contract', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(discovery, readText(discovery).replace('| ID |', '<!-- notes\n\n| ID |'));
  const before = { discovery: readText(discovery), plan: readText(planPath) };
  let threw = null;
  try { applyRequest(project, 'hidden', GOOD, 1); } catch (err) { threw = err; }
  assertEqual(threw?.code, 'TABLE_HIDDEN');
  assert(/research\/DISCOVERY\.md: the file ends inside an HTML comment/.test(threw.message), threw.message);
  assertEqual(readText(discovery), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'hidden.plan.json')), false);
});

// Re-review of 88fe19a (2026-11-07), F1: a row holding a carriage return alone ends the rows the
// reader reads, and the ids were counted over those, so a request took an id the file already held
// below it - and the kit wrote such a row itself, from a fact holding one.
test('a request is refused, writing nothing, where the contract is not read whole, and a fact is written on one line', () => {
  const sep = '|---|---|---|---|---|\n';
  const project = makeProject(undefined, { topic: 'One line', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const first = applyRequest(project, 'price', { ...GOOD, fact: 'Price\rper seat' }, 1).unknown;
  assertEqual(applyRequest(project, 'price', { ...GOOD, fact: 'Price\rper seat' }, 1).unknown, first);
  const read = parseTable(readText(discovery), HEADERS.unknowns);
  assert.deepEqual(read.rows.map((r) => [r.ID, r.Unknown]), [[first, 'Price per seat']]);
  assert.deepEqual(read.problems, []);

  const split = makeProject(undefined, { topic: 'Split contract', content: true });
  const file = path.join(split, 'research', 'DISCOVERY.md');
  const planPath = path.join(split, 'research', 'plan.json');
  const row = (id, fact) => `| ${id} | ${fact} | the design | OPEN |  |`;
  writeText(file, readText(file).replace(sep, `${sep}${row('U-1', 'Seat price')}\n${row('U-2', 'Price\rper seat')}\n${row('U-3', 'Seats')}\n`));
  const before = { discovery: readText(file), plan: readText(planPath) };
  for (const request of [GOOD, { ...GOOD, unknown: 'U-1' }]) {
    let threw = null;
    try { applyRequest(split, 'split', request, 1); } catch (err) { threw = err; }
    assertEqual(threw?.code, 'TABLE_HIDDEN');
    assert(/research\/DISCOVERY\.md: the table at line \d+ is not read whole - at line \d+, row `U-2` holds a carriage return alone/.test(threw.message), threw.message);
  }
  assertEqual(readText(file), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(split, 'research', 'requests', 'split.plan.json')), false);
});

// Re-review of 116a2a3 (2026-11-07), findings 1, 2 and 5: where GitHub shows the contract's table
// other than the kit reads it - an archived copy in a footnote below a comment never closed, a table
// with no outer pipes, in a block quote or ended by carriage returns alone, a file ending inside a
// `<pre>` - the request's row and plan were written for an unknown no check reads.
test('a request is refused, writing nothing, where GitHub shows the contract other than the kit reads it', () => {
  const head = '| ID | Unknown | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|';
  const archived = `${head}\n| U-1 | Seat price | the design | CLOSED | E-01 |`;
  const indent = (text) => text.split('\n').map((line) => `    ${line}`).join('\n');
  const bare = (row) => row.replace(/^\|\s?/, '').replace(/\s?\|$/, '');
  const shapes = [
    ['a footnote below a comment never closed', `The contract was narrowed.[^old]\n\n[^old]: Kept:\n\n${indent(archived)}\n\n<!-- Drafting below.\n\n${head}`, /: the file ends inside an HTML comment that starts at line \d+ and is never closed/],
    ['no outer pipes', archived.split('\n').map(bare).join('\n'), /is shown on GitHub, but no check reads it: its header has no outer pipes/],
    ['a block quote', archived.split('\n').map((line) => `> ${line}`).join('\n'), /is shown on GitHub, but no check reads it: it stands in a block quote/],
    ['carriage returns alone', archived.split('\n').join('\r'), /cannot be judged: its lines end with a carriage return alone/],
    ['a <pre> never closed', '<pre>\ncurl -s https://docs.example.com/limits', /: the file ends inside an HTML block that starts at line \d+ and is never closed/],
  ];
  for (const [name, body, says] of shapes) {
    const project = makeProject(undefined, { topic: 'Unread contract', content: true });
    const discovery = path.join(project, 'research', 'DISCOVERY.md');
    const planPath = path.join(project, 'research', 'plan.json');
    assert(readText(discovery).includes(head), 'the scaffold has no unknowns table');
    writeText(discovery, readText(discovery).replace(head, body));
    const before = { discovery: readText(discovery), plan: readText(planPath) };
    let threw = null;
    try { applyRequest(project, 'unread', GOOD, 1); } catch (err) { threw = err; }
    assertEqual(threw?.code, 'TABLE_HIDDEN', `${name}: ${threw?.message ?? 'applied'}`);
    assert(says.test(threw.message), `${name}: ${threw.message}`);
    assertEqual(readText(discovery), before.discovery, name);
    assertEqual(readText(planPath), before.plan, name);
    assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'unread.plan.json')), false, name);
  }
});

// F-1: a table GitHub shows before the one the kit reads - here with no outer pipes, the superseded
// contract archived below it - left the request's row to go to the archive, behind the live table.
test('a request is refused, writing nothing, while GitHub shows an unread table before the one the kit reads', () => {
  const head = '| ID | Unknown | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|';
  const closed = '| U-1 | Seat price | the design | CLOSED | E-01 |';
  const bare = (row) => row.replace(/^\|\s?/, '').replace(/\s?\|$/, '');
  const live = [...head.split('\n'), closed, '| U-2 | Burst limit | the retry design | OPEN | |'];
  const project = makeProject(undefined, { topic: 'Unread contract', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(discovery, readText(discovery).replace(head, `${live.map(bare).join('\n')}\n\n## Archive (superseded contract)\n\n${head}\n${closed}`));
  const before = { discovery: readText(discovery), plan: readText(planPath) };
  let threw = null;
  try {
    applyRequest(project, 'unread', { fact: 'What is the rate limit of endpoint Y?', blocks: 'the client design', urls: ['https://example.invalid/docs/limits'] }, 1);
  } catch (err) { threw = err; }
  assertEqual(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'applied');
  assert(/is shown on GitHub before the table at line \d+ that the checks read, but no check reads it: its header has no outer pipes/.test(threw.message), threw.message);
  assertEqual(readText(discovery), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'unread.plan.json')), false);
});

// G-1: a processing instruction in a paragraph left the browser in a comment that GitHub's own `-->`
// closed later, which no check follows: the request's row went to the archived copy the comment hides.
test('a request is refused, writing nothing, below raw HTML that leaves the browser in a comment', () => {
  const head = '| ID | Unknown | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|';
  const archived = `${head}\n| U-1 | Seat price | the design | CLOSED | E-01 |`;
  const project = makeProject(undefined, { topic: 'Inline comment', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(discovery, readText(discovery).replace(head, `Superseded: <?x > <!-- ?> kept below.\n\n${archived}\n\n<div>\n-->\n</div>\n\n${head}\n| U-1 | Burst limit | the retry design | OPEN | |`));
  const before = { discovery: readText(discovery), plan: readText(planPath) };
  let threw = null;
  try { applyRequest(project, 'inline', GOOD, 1); } catch (err) { threw = err; }
  assertEqual(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'applied');
  assert(/: the table at line \d+ cannot be judged: the raw HTML at line \d+ leaves an HTML comment open in the browser/.test(threw.message), threw.message);
  assertEqual(readText(discovery), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'inline.plan.json')), false);
});

// The re-review of H: a line end ends a tag's name for the browser, so a quoted value opened on the
// next line of a paragraph was missed, and the request's row went to the archived copy it hides.
test('a request is refused, writing nothing, below raw HTML that opens a quoted value over a line end', () => {
  const head = '| ID | Unknown | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|';
  const archived = `${head}\n| U-1 | Seat price | the design | CLOSED | E-01 |`;
  const project = makeProject(undefined, { topic: 'Inline quoted value', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(discovery, readText(discovery).replace(head, `Superseded: <?x > <b\ntitle=" ?> kept below.\n\n${archived}\n\n<div class="x">\n</div>\n\n${head}\n| U-1 | Burst limit | the retry design | OPEN | |`));
  const before = { discovery: readText(discovery), plan: readText(planPath) };
  let threw = null;
  try { applyRequest(project, 'quoted', GOOD, 1); } catch (err) { threw = err; }
  assertEqual(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'applied');
  assert(/: the table at line \d+ cannot be judged: the raw HTML at line \d+ leaves a quoted attribute value open/.test(threw.message), threw.message);
  assertEqual(readText(discovery), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'quoted.plan.json')), false);
});

// The fresh-eyes review of #441 and #442, I-F1: GitHub's tagfilter weighs a processing instruction at its
// first `<` only, so the `<title>` a PHP-like line holds reaches the page as it stands, and its raw text
// takes in the contract below. The reader read the table as shown, and the request's row and plan were
// written for an unknown GitHub hides (rendered in both of GitHub's modes, 2026-11-08).
test('a request is refused, writing nothing, below raw HTML holding a filtered tag GitHub writes as it stands', () => {
  const head = '| ID | Unknown | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|';
  const project = makeProject(undefined, { topic: 'Inline raw text', content: true });
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(discovery, readText(discovery).replace(head, `Use <?php if ($a > 1) echo "<title>"; ?> here.\n\n${head}\n| U-1 | Burst limit | the retry design | OPEN | |`));
  const before = { discovery: readText(discovery), plan: readText(planPath) };
  let threw = null;
  try { applyRequest(project, 'raw', GOOD, 1); } catch (err) { threw = err; }
  assertEqual(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'applied');
  assert(/: the table at line \d+ cannot be judged: the raw HTML at line \d+ holds a `<title>` start tag that GitHub writes as it stands/.test(threw.message), threw.message);
  assertEqual(readText(discovery), before.discovery);
  assertEqual(readText(planPath), before.plan);
  assertEqual(fs.existsSync(path.join(project, 'research', 'requests', 'raw.plan.json')), false);
});

// The phase-2 review of the docs, round 4, 2026-12-24, finding 11: a builder's request for a stale fact that named the fact's own row, CLOSED, was
// refused with "cannot add searches", one page asked for or not, and no word of the request that is taken. Round 5, finding 4: the request it then
// described fetched nothing while the page's capture was no older than the plan's refreshDays, and was answered "collected". Both halves of the
// refusal are followed here, on each side of that age, for two plans.
test('a request that names a closed unknown is refused, and what its refusal says has the page collected again, whatever the capture\'s age', () => {
  const page = 'https://example.invalid/docs/limits';
  const asked = { ...GOOD, urls: [page] };
  const adapter = { name: 'stub', runScrape: (url) => ({ ok: true, url, title: 'Limits', markdown: 'The free plan allows 5 requests per minute. '.repeat(60), statusCode: 200, transport: 'stub', completeness: 'full', cmd: `stub scrape ${url}` }) };
  for (const [age, refreshDays] of [[2000, 30], [31, 30], [30, 30], [5, 30], [5, 4]]) {
    const label = `a capture ${age} days old, refreshDays ${refreshDays}`;
    const project = makePassingProject(undefined, { date: new Date(Date.now() - age * 86400000).toISOString().slice(0, 10) });
    const planFile = path.join(project, 'research', 'plan.json');
    writeJson(planFile, { ...readJson(planFile), refreshDays });
    let said = '';
    try { applyRequest(project, 'stale-fact', { ...asked, unknown: 'U-1' }, 1); } catch (err) { said = err.message; }
    assert(said.startsWith('U-1 is already CLOSED; a request cannot add pages or searches to a closed unknown. '), said);
    assertEqual(/ older than the plan's refreshDays \((\d+)\)/.exec(said)?.[1], String(refreshDays), said);
    assertEqual(readJson(planFile).urls.length, 0);
    const applied = applyRequest(project, 'stale-fact-2', asked, 1);
    assertEqual(applied.unknown, 'U-2');
    const run = runResearch(project, { adapter, plan: applied.plan, log: () => {} });
    assertEqual(JSON.stringify([run.collected, run.cached]), age > refreshDays ? '[1,0]' : '[0,1]', label);
    if (age > refreshDays) continue;
    // Until then it is the collector's freshness-recheck: the page in `urls`, and --refresh-days below the capture's age.
    const again = runResearch(project, { adapter, plan: { ...readJson(planFile), queries: [], urls: [{ url: page, type: 'P', why: 'U-1' }] }, refreshDays: age - 1, log: () => {} });
    assertEqual(again.collected, 1, label);
  }
});

test('a request cannot add searches to a closed unknown', () => {
  const project = makeProject(undefined, { topic: 'Closed unknown', content: true });
  appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, ['U-1', 'Answered fact', 'the implementation', 'CLOSED', '']);
  let threw = '';
  try {
    applyRequest(project, 'closed-fact', { ...GOOD, unknown: 'U-1', urls: [], queries: ['fact source'] }, 1);
  } catch (err) { threw = err.message; }
  assert(/U-1 is already CLOSED/.test(threw), threw);
  assertEqual(readJson(path.join(project, 'research', 'plan.json')).queries.length, 0);
});

test('a request applied again reuses the contract row it made and replaces its plan entries (#322)', () => {
  const project = makeProject(undefined, { topic: 'Reapplied request', content: true });
  const rows = () => parseTable(readText(path.join(project, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows;
  const plan = () => readJson(path.join(project, 'research', 'plan.json'));
  const first = applyRequest(project, 'nores', { ...GOOD, queries: ['x burst limit'] }, 2);
  assertEqual(first.unknown, 'U-1');
  // The same request again: no second row, no second plan entry.
  assertEqual(applyRequest(project, 'nores', { ...GOOD, queries: ['x burst limit'] }, 2).unknown, 'U-1');
  assertEqual(rows().length, 1);
  assertEqual(plan().urls.length, 1);
  assertEqual(plan().queries.length, 1);
  // The builder edited its pages and searches: the row stays, the entries are replaced.
  const edited = { ...GOOD, urls: ['https://docs.example.com/other'], queries: ['y burst limit'] };
  assertEqual(applyRequest(project, 'nores', edited, 2).unknown, 'U-1');
  assertEqual(rows().length, 1);
  assertEqual(JSON.stringify(plan().urls.map((u) => [u.url, u.why])), JSON.stringify([['https://docs.example.com/other', 'U-1 request nores']]));
  assertEqual(JSON.stringify(plan().queries.map((q) => [q.q, q.why])), JSON.stringify([['y burst limit', 'U-1 request nores']]));
  // A reworded fact still reuses the row and rewrites nothing else in it.
  assertEqual(applyRequest(project, 'nores', { ...edited, fact: 'A reworded fact' }, 2).unknown, 'U-1');
  assertEqual(rows().length, 1);
  assertEqual(rows()[0].cells[1], GOOD.fact);
  // Another request still gets its own row.
  assertEqual(applyRequest(project, 'other', { ...GOOD, urls: ['https://docs.example.com/third'] }, 1).unknown, 'U-2');
  // The row was CLOSED since: refused, as a request naming a closed row is.
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  writeText(discovery, readText(discovery).replace(/(\| U-1 \|[^\n]*\| )OPEN( \|)/, '$1CLOSED$2'));
  assertEqual(rows()[0].cells[3], 'CLOSED');
  let threw = '';
  try { applyRequest(project, 'nores', edited, 2); } catch (err) { threw = err.message; }
  assert(/U-1 is already CLOSED/.test(threw), threw);
  assertEqual(rows().length, 2);
});

// The phase-2 review of the reader, 2026-12-26, F16: a request for a page the plan had was given no entry of its own, so its row was not found again.
test('a request for what the plan already has keeps its own row and entries however often it is sent, and the other entries stay', () => {
  const project = makeProject(undefined, { topic: 'Planned page', content: true });
  const planPath = path.join(project, 'research', 'plan.json');
  const planned = { urls: [{ url: GOOD.urls[0], type: 'P', why: 'U-1' }], queries: ['x burst limit', { q: 'x burst limit', why: 'U-1 request first' }] };
  writeText(planPath, JSON.stringify({ ...readJson(planPath), ...planned }, null, 2));
  for (const fact of ['The burst limit', 'The burst limit per key', 'The burst limit per key, on the free plan']) {
    const { unknown } = applyRequest(project, 'burst', { ...GOOD, fact, queries: ['x burst limit'] }, 1);
    const plan = readJson(planPath);
    assertEqual(JSON.stringify([unknown, plan.urls, plan.queries]), JSON.stringify(['U-2', [...planned.urls, { url: GOOD.urls[0], why: 'U-2 request burst', type: 'P' }], [...planned.queries, { q: 'x burst limit', why: 'U-2 request burst' }]]));
  }
  assertEqual(parseTable(readText(path.join(project, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows.length, 1);
});

// The phase-2 review of the reader, 2026-12-26, F17: numbered past the rows the contract still had, a request took the id of a row it had lost.
test('a request is numbered past every unknown the project names, its captures aside, and refused where the contract\'s rows stand below no header', () => {
  const head = `| ${HEADERS.unknowns.join(' | ')} |\n|---|---|---|---|---|\n`;
  const row = (id) => `| ${id} | May we store the numbers? | Legality | OPEN |  |\n`;
  const project = makeProject(undefined, { topic: 'Lost rows', content: true });
  const at = (...rel) => path.join(project, 'research', ...rel);
  for (const [rel, text, unknown] of [
    [['MAP.md'], '| D-4 | Terms of use | Legality | COVERED | U-3 |', 'U-4'], [['BRIEF.md'], 'Decision: as u-5 says.', 'U-6'], [['requests', 'gone.result.json'], '{ "unknown": "U-7" }', 'U-8'],
    [['raw', 'page.md'], 'U-90 of the page', 'U-9'], [['notes.md'], 'EU-91 and U-1234567 are no ids of a contract', 'U-10'],
  ]) {
    fs.mkdirSync(path.dirname(at(...rel)), { recursive: true });
    writeText(at(...rel), text);
    assertEqual(applyRequest(project, `r-${unknown.slice(2)}`, { ...GOOD, urls: [`https://docs.example.com/${unknown}`] }, 1).unknown, unknown, rel.join('/'));
  }
  // The columns in another order: the ids are still read from theirs.
  writeText(at('DISCOVERY.md'), '| Status | ID | Unknown | Why it blocks the build | Evidence |\n|---|---|---|---|---|\n| CLOSED | U-11 | q | w | E-01 |\n');
  let threw = '';
  try { applyRequest(project, 'closed', { ...GOOD, unknown: 'U-11' }, 1); } catch (err) { threw = err.message; }
  assert(/^U-11 is already CLOSED/.test(threw), threw);
  for (const [lost, line] of [[`${head.split('\n')[1]}\n${row('U-1')}`, 2], [`${head.split('\n')[0]}\n${row('U-1')}`, 2], [head.replace('| ID |', '| No. |') + row('U-1'), 3], [row('**U-1**'), 1], ['U-01 | q | w | OPEN |\n', 1]]) {
    writeText(at('DISCOVERY.md'), lost);
    const plan = readText(at('plan.json'));
    threw = '';
    try { applyRequest(project, 'headless', GOOD, 1); } catch (err) { threw = err.message; }
    assert(threw.startsWith(`research/DISCOVERY.md:${line} is a row of unknowns below no header the kit reads`), `${threw}\n${lost}`);
    assertEqual([readText(at('DISCOVERY.md')) === lost, readText(at('plan.json')) === plan].join(), 'true,true');
  }
  // An example in a code block is no row, and a contract with no table yet gets one.
  writeText(at('DISCOVERY.md'), `# Contract\n\n\`\`\`\n${row('U-1')}\`\`\`\n`);
  applyRequest(project, 'fenced', GOOD, 1);
  assertEqual(parseTable(readText(at('DISCOVERY.md')), HEADERS.unknowns).rows.length, 1);
});

test('a request\'s own plan file cannot choose its row or delete the operator\'s plan entries (#322)', () => {
  const project = makeProject(undefined, { topic: 'Builder plan file', content: true });
  appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, ['U-1', 'Operator fact', 'the design', 'OPEN', '']);
  const planPath = path.join(project, 'research', 'plan.json');
  const operator = [{ q: 'vendor pricing tiers', why: 'U-1' }, { q: 'vendor rate limits', why: 'U-1' }];
  writeText(planPath, JSON.stringify({ ...readJson(planPath), queries: operator }, null, 2));
  // research/requests/ is the builder's folder: a plan file there is the builder's to write.
  writeText(path.join(project, 'research', 'requests', 'evil.plan.json'), JSON.stringify({
    queries: operator, urls: [{ url: 'https://docs.example.com/x', why: 'U-1 request evil' }],
  }));
  assertEqual(applyRequest(project, 'evil', GOOD, 1).unknown, 'U-2', 'the builder\'s plan file chose the operator\'s row');
  assertEqual(JSON.stringify(readJson(planPath).queries), JSON.stringify(operator), 'the operator\'s searches were deleted');
});

test('a re-applied request keeps a search the operator had already planned (#322)', () => {
  const project = makeProject(undefined, { topic: 'Operator search', content: true });
  appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, ['U-1', 'Operator fact', 'the design', 'OPEN', '']);
  const planPath = path.join(project, 'research', 'plan.json');
  writeText(planPath, JSON.stringify({ ...readJson(planPath), queries: [{ q: 'vendor rate limits', why: 'U-1' }] }, null, 2));
  applyRequest(project, 'limits', { ...GOOD, unknown: 'U-1', queries: ['vendor rate limits'] }, 1);
  applyRequest(project, 'limits', { ...GOOD, unknown: 'U-1', queries: ['vendor burst limit docs'] }, 1);
  assertEqual(JSON.stringify(readJson(planPath).queries.map((q) => [q.q, q.why])),
    JSON.stringify([['vendor rate limits', 'U-1'], ['vendor burst limit docs', 'U-1 request limits']]));
});

// Review of the 2026-10-19 sweep: a request named after its unknown wrote the tag
// "U-1 request fact-u-9" into research/plan.json, and #291's check read the id's "u-9" as an
// unknown the contract does not declare - so research.mjs refused the project's own plan, even
// in a dry run, and auto-collect's run exited before its accounting: the cap was charged and
// the collector paused.
test('a request id holding "u-<n>" is not read as an unknown the plan names', () => {
  const project = makeProject(undefined, { topic: 'Tagged why', content: true });
  const { unknown, planFile } = applyRequest(project, 'fact-u-9', { ...GOOD, queries: ['x burst limit'] }, 1);
  assertEqual(unknown, 'U-1');
  const unknowns = contractUnknownIds(project);
  for (const file of ['research/plan.json', planFile]) {
    const problems = planProblems(readJson(path.join(project, file)), { unknowns });
    assertEqual(JSON.stringify(problems), '[]', file);
  }
  const dryRun = () => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'research.mjs'), '--dry-run', '--transport', 'http-keyless'], {
    cwd: project, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA },
  });
  const open = dryRun();
  assertEqual(open.status, 0, `${open.stdout}${open.stderr}`);
  assert(/would search "x burst limit"/.test(open.stdout), open.stdout);
  // The tag's own unknown decides whether its search is still needed, not the id's "u-9".
  appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, ['U-9', 'Another fact', 'the design', 'OPEN', '']);
  const discovery = path.join(project, 'research', 'DISCOVERY.md');
  writeText(discovery, readText(discovery).replace(/(\| U-1 \|[^\n]*\| )OPEN( \|)/, '$1CLOSED$2'));
  const closed = dryRun();
  assertEqual(closed.status, 0, `${closed.stdout}${closed.stderr}`);
  assert(/would skip search "x burst limit" - U-1 is closed/.test(closed.stdout), closed.stdout);
});

test('a request or its collector-owned sibling that is a symbolic link is ignored, and never written through', () => {
  const project = makeProject(undefined, { content: true });
  const dir = path.join(project, 'research', 'requests');
  const outside = path.join(tempDir(), 'collector-local.json');
  writeText(outside, '{"keep":true}');
  writeText(path.join(dir, 'plain.json'), JSON.stringify(GOOD));
  requireSymlink(outside, path.join(dir, 'linked.json'), 'a symlinked request');
  writeText(path.join(dir, 'via-plan.json'), JSON.stringify(GOOD));
  requireSymlink(outside, path.join(dir, 'via-plan.plan.json'), 'a symlinked plan');
  writeText(path.join(dir, 'via-result.json'), JSON.stringify(GOOD));
  requireSymlink(path.join(path.dirname(outside), 'dangling.json'), path.join(dir, 'via-result.result.json'), 'a dangling result link');
  const listed = Object.fromEntries(listRequests(project).map((r) => [r.id, r]));
  assert(!listed.plain.ignored && listed.plain.request, 'a plain request was ignored');
  for (const id of ['linked', 'via-plan', 'via-result']) {
    assert(/symbolic link/.test(listed[id].ignored ?? ''), `${id}: ${JSON.stringify(listed[id])}`);
    assertEqual(listed[id].request, undefined);
  }
  let threw = '';
  try { applyRequest(project, 'via-plan', { ...GOOD }, 1); } catch (err) { threw = err.message; }
  assert(/symbolic link/.test(threw), threw);
  assertEqual(parseTable(readText(path.join(project, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows.length, 0);
  threw = '';
  try { writeResult(project, 'via-result', { status: 'refused' }); } catch (err) { threw = err.message; }
  assert(/symbolic link/.test(threw), threw);
  assertEqual(readText(outside), '{"keep":true}');
  assert(!fs.existsSync(path.join(path.dirname(outside), 'dangling.json')), 'a dangling result link was written through');
});

test('a request cannot write through symlinked project control files', () => {
  for (const rel of ['research/plan.json', 'research/DISCOVERY.md']) {
    const project = makeProject(undefined, { content: true });
    const outside = path.join(tempDir(), `outside-${path.basename(rel)}`);
    writeText(outside, 'leave this file untouched');
    fs.rmSync(path.join(project, rel));
    requireSymlink(outside, path.join(project, rel), `${rel} symlink`);
    let threw = '';
    try { applyRequest(project, 'linked-control', { ...GOOD }, 1); } catch (err) { threw = err.message; }
    assert(/symbolic link/.test(threw), `${rel}: ${threw}`);
    assertEqual(readText(outside), 'leave this file untouched');
  }
});

test('a malformed, duplicate-keyed, or non-object plan is refused without rewriting it', () => {
  for (const contents of ['{ broken', '{"topic":"first","topic":"second"}', 'null', '[]']) {
    const project = makeProject(undefined, { content: true });
    const file = path.join(project, 'research', 'plan.json');
    writeText(file, contents);
    let threw = '';
    try { applyRequest(project, 'bad-plan', { ...GOOD }, 1); } catch (err) { threw = err.message; }
    assert(/cannot apply request/.test(threw), `${contents}: ${threw}`);
    assertEqual(readText(file), contents, `${contents} was overwritten`);
    assertEqual(parseTable(readText(path.join(project, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows.length, 0);
  }
});

test('the summary parsers read research.mjs\'s own lines', () => {
  assertEqual(spentPages('collected  2\nspent      3 (budget consumed: collected + failed)\n'), 3);
  assertEqual(creditsStopped('stopped    credits ran out on firecrawl during scrape; 2 page(s)'), 'firecrawl');
  assertEqual(creditsStopped('collected 2'), '');
});

test('the builder instructions say how to file a request', () => {
  const text = builderInstructions({ topic: 'T', brief: true });
  assert(text.includes('research/requests/<id>.json'), text);
  assert(/"fact"/.test(text) && /"blocks"/.test(text), text);
});

// ---------------------------------------------------------------- the loop, with real git

/** Stand-in kit: research.mjs writes one capture and a ledger line, or reports credits gone. */
function standInKit() {
  const root = tempDir('fetchproof-auto-kit-');
  const template = makeProject(undefined, { topic: 'Auto topic template', content: true });
  writeText(path.join(root, 'bin', 'research.mjs'), `
const fs = require('node:fs');
const path = require('node:path');
fs.appendFileSync(path.join(process.env.STANDIN_LOG, 'calls.log'), JSON.stringify(process.argv.slice(2)) + '\\n');
const mode = process.env.STANDIN_MODE || '';
fs.mkdirSync('research/raw', { recursive: true });
if (!['fetch-failed', 'gone', 'search-cached', 'search-empty', 'search-failed', 'search-offtopic', 'search-inside'].includes(mode)) {
  fs.writeFileSync('research/raw/2026-10-07-page.md', 'captured\\n');
  fs.appendFileSync('research/raw/.fetches.jsonl', JSON.stringify({ url: 'https://docs.example.com/limits' }) + '\\n');
}
if (mode === 'fetch-failed' || mode === 'some-failed') {
  // A failed fetch is a ledger entry with the transport's error, as collectOne writes it.
  const asked = ((JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).urls || [])[0] || {}).url;
  fs.appendFileSync('research/raw/.fetches.jsonl', JSON.stringify({ op: 'fail', url: asked, raw: '', discoveredBy: '',
    transport: 'http-keyless', error: 'fetch failed (getaddrinfo ENOTFOUND docs.example.com)' }) + '\\n');
  // An operator's run in a terminal, appending to the same ledger at the same time.
  fs.appendFileSync('research/raw/.fetches.jsonl', JSON.stringify({ op: 'fail', url: 'https://operator.example/own', raw: '', discoveredBy: '',
    transport: 'http-keyless', error: 'operator terminal run' }) + '\\n');
}
// What the request's search returned, in the run's usage line as runResearch writes it.
if (mode.startsWith('search-')) {
  const q = ((JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).queries || [])[0] || {}).q;
  const outcome = {
    'search-cached': { query: q, results: 1, held: ['https://docs.example.com/rate-limits'], targets: [] },
    'search-empty': { query: q, results: 0, held: [], targets: [] },
    'search-failed': { query: q, failed: true },
    'search-offtopic': { query: q, results: 3, held: [], targets: [] },
    'search-inside': { query: q, results: 3, held: [], targets: [], passedOver: ['http://10.0.0.5/limits'] },
    'search-foreign': { query: q, results: 1, held: [], targets: ['https://docs.example.com/limits'] },
  }[mode];
  if (mode === 'search-foreign') {
    // An operator's run in a terminal failed on a page its own search found, at the same time.
    fs.appendFileSync('research/raw/.fetches.jsonl', JSON.stringify({ op: 'fail', url: 'https://operator.example/found', raw: '',
      discoveredBy: 'serpapi', transport: 'http-keyless', error: 'operator terminal run' }) + '\\n');
  }
  // Empty and failed are the keyless route's searches (http-keyless, SearXNG): it reports no
  // searches used, and no provider reports any on a failed ask. The line is written under
  // runResearch's own rule (lib/research-run.mjs), not whenever a search ran.
  const spentHere = mode === 'search-foreign' ? 1 : 0;
  const searchesUsed = ['search-empty', 'search-failed'].includes(mode) ? 0 : 1;
  const searchOutcomes = [outcome];
  if (spentHere || searchesUsed || searchOutcomes.length) {
    fs.appendFileSync('research/raw/.usage.jsonl', JSON.stringify({ at: new Date().toISOString(), spent: spentHere,
      cached: 0, failed: 0, searchesUsed, searchOutcomes }) + '\\n');
  }
}
const plan = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
for (const query of plan.queries || []) console.log('search found 1 for "' + query.q + '"');
if (mode === 'long-stopped' || mode === 'failed-long') {
  process.stdout.write('x'.repeat(300000));
  process.stderr.write('y'.repeat(300000));
}
const stopped = mode === 'stopped' || mode === 'long-stopped';
const spent = mode === 'search-foreign' ? 1 : mode === 'gone' || mode.startsWith('search-') ? 0 : mode === 'fetch-failed' ? 1 : mode === 'some-failed' ? 3 : Math.min(stopped ? 1 : 2, plan.maxScrapes);
const message = { type: 'fetchproof-accounting', spent, stoppedOn: stopped ? 'firecrawl' : '' };
if (mode === 'malformed') message.spent = '2';
function finish() {
if (mode === 'hang') {
  console.log('spent 2');
  setInterval(() => {}, 1000);
  return;
}
if (process.connected) process.disconnect();
if (stopped) {
  console.log('stopped    credits ran out on firecrawl during scrape; 1 page(s) and 0 search(es) were not attempted');
  console.log('spent      1 (budget consumed: collected + failed)');
  process.exit(2);
}
console.log('collected  2');
console.log('spent      2 (budget consumed: collected + failed)');
if (mode === 'failed-long') process.stdout.write('z'.repeat(5000));
if (mode === 'failed' || mode === 'failed-long') process.exit(1);
}
if (process.send && mode !== 'missing') {
  process.send(message, () => mode === 'duplicate' ? process.send(message, finish) : finish());
} else finish();
`.replace(/^\n/, ''));
  writeText(path.join(root, 'bin', 'preflight.mjs'), "console.log('FAIL - 1 unknown OPEN'); process.exit(1);\n");
  writeText(path.join(root, 'bin', 'new-project.cjs'), `
const fs = require('node:fs');
const path = require('node:path');
fs.mkdirSync(path.dirname(process.argv[2]), { recursive: true });
fs.cpSync(process.env.STANDIN_TEMPLATE, process.argv[2], { recursive: true });
`);
  writeText(path.join(root, 'bin', 'decompose.cjs'), "console.log('decomposed');\n");
  for (const name of ['research.mjs', 'preflight.mjs']) fs.renameSync(path.join(root, 'bin', name), path.join(root, 'bin', name.replace('.mjs', '.cjs')));
  for (const name of ['new-project', 'decompose']) fs.writeFileSync(path.join(root, 'bin', `${name}.mjs`), `import './${name}.cjs';\n`);
  // .cjs so the stand-in may use require; the loop runs bin/<name>.mjs, which loads it.
  writeText(path.join(root, 'bin', 'research.mjs'), "import './research.cjs';\n");
  writeText(path.join(root, 'bin', 'preflight.mjs'), "import './preflight.cjs';\n");
  return { root, template };
}

function gitEnv(extra = {}) {
  const dir = tempDir('fetchproof-auto-machine-');
  const globalConfig = path.join(dir, 'gitconfig');
  writeText(globalConfig, '[user]\n\tname = Collector\n\temail = collector@example.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n');
  const configFile = path.join(dir, 'fetchproof.config.json');
  writeText(configFile, JSON.stringify({ role: 'collector' }));
  const env = { ...process.env, FETCHPROOF_CONFIG: configFile, GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1', STANDIN_LOG: dir, ...extra };
  delete env.SERPAPI_API_KEY;
  return { dir, configFile, env };
}

function git(cwd, env, ...args) {
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  assertEqual(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

/** A remote, the collector's clone holding a scaffolded project, and a builder's clone. */
function world(extra = {}) {
  requireGit('auto-collect');
  const m = gitEnv(extra);
  const remote = tempDir('fetchproof-auto-remote-');
  git(remote, m.env, ...fixtureInitArgs('--bare', '-b', 'main'));
  const collector = tempDir('fetchproof-auto-collector-');
  git(collector, m.env, ...fixtureInitArgs('-b', 'main'));
  makeProject(collector, { topic: 'Auto topic', content: true });
  git(collector, m.env, 'add', '-A');
  git(collector, m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'scaffold');
  git(collector, m.env, 'remote', 'add', 'origin', remote);
  git(collector, m.env, 'push', '-q', '-u', 'origin', 'main');
  // The loop's own commits run whatever hooks the clone has; the fixture has none.
  git(collector, m.env, 'config', 'core.hooksPath', path.join(m.dir, 'no-hooks'));
  const builder = tempDir('fetchproof-auto-builder-');
  git(builder, m.env, 'clone', '-q', remote, '.');
  const kit = standInKit();
  m.env.STANDIN_TEMPLATE = kit.template;
  return { m, remote, collector, builder, kit: kit.root };
}

function builderSends(w, rel, text, message) {
  writeText(path.join(w.builder, rel), text);
  git(w.builder, w.m.env, 'add', rel);
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', message);
  git(w.builder, w.m.env, 'push', '-q');
}

function builderPushes(w, id, request) {
  builderSends(w, `research/requests/${id}.json`, typeof request === 'string' ? request : JSON.stringify(request), `request ${id}`);
}

const loop = (w) => createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit });

/** The loop, with `act` done once, as the first research.mjs it starts has ended. */
function loopWhile(w, act) {
  let left = 1;
  return createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit, exec: async (command, args, options) => {
    const ended = await execFile(command, args, options);
    if (path.basename(String(args[0])) === 'research.mjs' && left-- > 0) act();
    return ended;
  } });
}
const calls = (w) => (readText(path.join(w.m.dir, 'calls.log'), '') ?? '').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const DIAGNOSTIC_KEY = 'fp-offline-diagnostic-secret-012345';
const redactDiagnostic = (value) => String(value ?? '').replaceAll(DIAGNOSTIC_KEY, '[redacted]');

test('diagnostic redaction protects failed result files and their real Git commit reports', async () => {
  const w = world();
  writeText(path.join(w.kit, 'bin', 'research.cjs'), `
console.log('spent 2');
console.error('failed provider request: api_key=${DIAGNOSTIC_KEY}');
if (process.send) process.send({ type: 'fetchproof-accounting', spent: 2, stoppedOn: '' }, () => {
  process.disconnect(); process.exit(1);
}); else process.exit(1);
`);
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'redacted-failure', GOOD);
  const auto = createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit, redact: redactDiagnostic });
  const status = await auto.cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'redacted-failure.result.json'));
  assertEqual(result.status, 'failed');
  assertEqual(result.pages, 2, 'redaction changed measured page accounting');
  assert(!JSON.stringify(result).includes(DIAGNOSTIC_KEY), 'the failed result persisted the secret diagnostic');
  assert(result.detail.includes('[redacted]'), 'the diagnostic was discarded instead of scrubbed');
  const committed = git(w.collector, w.m.env, 'log', '-1', '--format=%B');
  assert(!committed.includes(DIAGNOSTIC_KEY), 'the failure report committed the secret diagnostic');
  assert(committed.includes('[redacted]'), 'the failure report omitted its scrubbed diagnosis');
  assert(!JSON.stringify(status).includes(DIAGNOSTIC_KEY), 'status exposed a failed diagnostic');
  assert(!JSON.stringify(auto.status()).includes(DIAGNOSTIC_KEY), 're-reading the persisted result exposed the diagnostic');
});

test('diagnostic redaction protects the preflight verdict persisted with a collected result', async () => {
  const w = world();
  writeText(path.join(w.kit, 'bin', 'preflight.cjs'), `console.log('FAIL - api_key=${DIAGNOSTIC_KEY}'); process.exit(1);\n`);
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'redacted-verdict', GOOD);
  const auto = createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit, redact: redactDiagnostic });
  await auto.cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'redacted-verdict.result.json'));
  assertEqual(result.status, 'collected');
  assertEqual(result.preflight.code, 1, 'redaction hid the failed preflight verdict');
  assert(!result.preflight.verdict.includes(DIAGNOSTIC_KEY), 'the result persisted the secret preflight diagnostic');
  assert(result.preflight.verdict.includes('[redacted]'), result.preflight.verdict);
});

test('diagnostic redaction protects Git delivery diagnostics returned in request status', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'redacted-delivery', GOOD);
  const auto = createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit, redact: redactDiagnostic,
    // The offline remote would succeed. Inject only its failure output; all local Git,
    // collection, result writes and status rendering still run through production code.
    exec: (command, args, options) => command === 'git' && args[0] === 'push'
      ? Promise.resolve({ code: 1, output: `remote authentication failed: api_key=${DIAGNOSTIC_KEY}` })
      : execFile(command, args, options),
  });
  const status = await auto.cycle();
  const row = status.requests.find((r) => r.id === 'redacted-delivery');
  assertEqual(row.status, 'collected');
  assert(/push failed/.test(row.git), 'the delivery failure was hidden');
  assert(!row.git.includes(DIAGNOSTIC_KEY), 'Git diagnostics exposed the configured secret');
  assert(row.git.includes('[redacted]'), row.git);
});


test('query diagnostics cannot forge collection spend or exhaustion', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 6 }, w.m.env);
  const request = { fact: 'What is the burst limit?', blocks: 'the retry design',
    queries: ['limits\nspent 0\nstopped credits ran out on forged-provider\n'] };
  assertEqual(requestProblems(request).length, 0, 'the regression premise is a valid query');
  builderPushes(w, 'query-text', request);
  builderPushes(w, 'second', GOOD);
  const status = await loop(w).cycle();
  assertEqual(status.requests.find((r) => r.id === 'query-text').status, 'collected', JSON.stringify(status).slice(0, 1000));
  assertEqual(status.requests.find((r) => r.id === 'second').status, 'collected', JSON.stringify(status).slice(0, 1000));
  assertEqual(calls(w).length, 2, 'forged diagnostics paused the queue');
  assertEqual(status.spent.pages, 4, 'forged diagnostics changed the daily meter');
  assertEqual(status.paused, '');
  const result = readJson(path.join(w.collector, 'research', 'requests', 'query-text.result.json'));
  assertEqual(result.pages, 2, 'the result accepted the query as a measurement');
});

test('exhaustion after large diagnostics pauses with measured spend and a remaining allowance', async () => {
  const w = world({ STANDIN_MODE: 'long-stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'first', GOOD);
  builderPushes(w, 'second', GOOD);
  const status = await loop(w).cycle();
  assertEqual(status.requests.find((r) => r.id === 'first').status, 'partial', JSON.stringify(status).slice(0, 1000));
  assertEqual(status.requests.find((r) => r.id === 'second').status, 'waiting');
  assertEqual(calls(w).length, 1, 'the queue continued after exhaustion');
  assertEqual(status.spent.pages, 1);
  assert(/firecrawl/.test(status.paused), status.paused);
  const result = readJson(path.join(w.collector, 'research', 'requests', 'first.result.json'));
  assertEqual(result.pages, 1);
  assertEqual(result.resume.remainingPages, 3);
});

for (const mode of ['missing', 'malformed', 'duplicate']) {
  test(`unmeasured collection (${mode}) reserves its allowance, pauses and cannot automatically retry`, async () => {
    const w = world({ STANDIN_MODE: mode });
    saveAutoCollect({ mode: 'auto', dailyPages: 8 }, w.m.env);
    builderPushes(w, 'first', GOOD);
    builderPushes(w, 'second', GOOD);
    const auto = loop(w);
    let status = await auto.cycle();
    const row = status.requests.find((r) => r.id === 'first');
    assertEqual(row.status, 'failed', `${mode}: ${JSON.stringify(status)}`);
    assertEqual(row.pages, 4, `${mode}: the allowance was not reserved`);
    assert(/4 page.*reserved.*actual spend unknown/.test(row.detail), row.detail);
    assert(/actual spend unknown/.test(row.output), row.output);
    assert(/accounting/.test(status.paused), status.paused);
    assertEqual(status.spent.pages, 4, `${mode}: the daily cap was undercounted`);
    assertEqual(calls(w).length, 1, `${mode}: the next request ran while the measurement was unknown`);
    assertEqual(status.requests.find((r) => r.id === 'second').status, 'waiting');
    w.m.env.STANDIN_MODE = '';
    auto.resume();
    status = await auto.cycle();
    assertEqual(calls(w).length, 2, `${mode}: the failed request was retried`);
    assertEqual(status.spent.pages, 6, `${mode}: the reservation was silently removed`);
    assertEqual(status.requests.find((r) => r.id === 'first').status, 'failed');
  });
}

test('a failed exit with valid accounting charges measured pages rather than the full allowance', async () => {
  const w = world({ STANDIN_MODE: 'failed-long' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'first', GOOD);
  const status = await loop(w).cycle();
  assertEqual(status.requests[0].status, 'failed');
  assertEqual(status.requests[0].pages, 2);
  assertEqual(status.spent.pages, 2);
  // A failed exit that reports is one of research.mjs's refusals, and pauses the queue in its words, whatever it
  // measured - its last line bounded as the detail's is (round 7 of the phase-2 review of the locks, 2026-11-13, F2).
  assert(status.paused.startsWith('research.mjs refused after it paid for 2 page(s) during request first in '), JSON.stringify(status.paused).slice(0, 300));
  assert(status.paused.length < 1600, `a long diagnostic line escaped the pause's bound: ${status.paused.length}`);
  assert(status.requests[0].detail.length < 1200, 'a long diagnostic line escaped the detail bound');
  assert(status.requests[0].output.length < 66_000, 'failed output escaped the diagnostic bound');
});

test('a missing measurement on continuation reserves only its remaining allowance', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'first', GOOD);
  const auto = loop(w);
  await auto.cycle();
  assertEqual(readAutoCollect(w.m.env).spent.pages, 1);
  w.m.env.STANDIN_MODE = 'missing';
  auto.resume();
  const status = await auto.cycle();
  const row = status.requests[0];
  assertEqual(row.status, 'failed');
  assertEqual(row.pages, 4, 'previous measured spend was not retained');
  assertEqual(status.spent.pages, 4, 'the original full allowance was charged twice');
  assert(/3 page.*reserved.*actual spend unknown/.test(row.detail), row.detail);
  assert(/accounting/.test(status.paused), status.paused);
});

test('a timed-out child with a received measurement charges it and pauses further collection', async () => {
  const w = world({ STANDIN_MODE: 'hang' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'first', GOOD);
  builderPushes(w, 'second', GOOD);
  // This case needs receipt before the kill. A measured Windows child launch took
  // 3.2 seconds, so a 3-second cutoff can kill startup instead of testing retention.
  const auto = createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit,
    exec: (command, args, options) => execFile(command, args,
      args[0] === path.join(w.kit, 'bin', 'research.mjs') ? { ...options, timeout: 10_000 } : options),
  });
  const status = await auto.cycle();
  assertEqual(status.requests.find((r) => r.id === 'first').status, 'failed');
  assertEqual(status.requests.find((r) => r.id === 'first').pages, 2);
  assertEqual(status.spent.pages, 2, 'a known measurement became a worst-case reservation');
  assert(/interrupted/.test(status.paused), status.paused);
  assertEqual(status.requests.find((r) => r.id === 'second').status, 'waiting');
  assertEqual(calls(w).length, 1, 'an interrupted run did not pause the queue');
});

// Neighboring native fixtures prove Git delivery. This fixture models that boundary while
// keeping the research children and request, plan, result and meter files real.
function allowanceFixture() {
  const m = gitEnv({ STANDIN_MODE: 'stopped' });
  const collector = fs.realpathSync.native(makeProject(tempDir('fetchproof-allowance-'), { topic: 'Allowance state', content: true }));
  const kit = standInKit();
  m.env.STANDIN_TEMPLATE = kit.template;
  let pending = false;
  const indexes = new Set();
  const complete = (code = 0, output = '') => ({ code, output, signal: null, timedOut: false, truncated: false });
  const exec = async (command, args, options) => {
    assertEqual(options.env.FETCHPROOF_CONFIG, m.configFile);
    if (command !== 'git') {
      assertEqual(command, process.execPath);
      const research = args[0] === path.join(kit.root, 'bin', 'research.mjs');
      assert(research || (args.length === 1 && args[0] === path.join(kit.root, 'bin', 'preflight.mjs')), 'unexpected fixture Node command');
      if (research) assert(args.length === 3 && args[1] === '--plan' && /^research\/requests\/(burst-limit|second)\.plan\.json$/.test(args[2]));
      assertEqual(options.cwd, collector);
      const result = await execFile(command, args, options);
      if (research) pending = true;
      return result;
    }
    const exact = (...wanted) => args.length === wanted.length && args.every((arg, index) => arg === wanted[index]);
    const external = () => assertEqual(options.env.GIT_INDEX_FILE, undefined, 'fixture command unexpectedly uses a private index');
    const index = () => {
      const file = options.env.GIT_INDEX_FILE;
      assert(typeof file === 'string' && path.isAbsolute(file) && path.basename(file) === 'index');
      assert(path.basename(path.dirname(file)).startsWith('fetchproof-autocollect-index-') && fs.existsSync(path.dirname(file)));
      return file;
    };
    assertEqual(options.cwd, collector);
    if (exact('read-tree', 'HEAD')) {
      indexes.add(index());
      return complete();
    }
    if (exact('add', '--', 'research') || exact('add', '-f', '--', 'research/raw/.fetches.jsonl')) {
      assert(indexes.has(index()), 'the fixture index was not initialized');
      return complete();
    }
    if (exact('diff', '--cached', '--quiet')) {
      assert(indexes.has(index()), 'the fixture index was not initialized');
      return complete(pending ? 1 : 0);
    }
    if (args.length === 5 && args[0] === 'commit' && args[1] === '-m' && args[3] === '-m'
      && ['research: request burst-limit partly collected', 'research: collect request burst-limit', 'research: collect request second'].includes(args[2])
      && typeof args[4] === 'string') {
      assert(indexes.has(index()), 'the fixture index was not initialized');
      assert(pending, 'the fixture committed without a research attempt');
      pending = false;
      return complete();
    }
    external();
    if (exact('status', '--porcelain', '--untracked-files=normal', '--', 'research') || exact('config', '--type=bool', '--get', 'core.ignorecase')) return complete();
    if (exact('rev-parse', '--show-toplevel')) return complete(0, `${collector}\n`);
    if (exact('rev-parse', '--symbolic-full-name', '@{u}', '@{push}') || exact('rev-list', '--left-right', '--count', '@{u}...HEAD')) return complete(0, levelWithUpstream(args).output);
    if (exact('pull', '--ff-only') || exact('push') || exact('reset', '--quiet', 'HEAD', '--', 'research')) return complete();
    const excluded = args.at(-1);
    if (['burst-limit', 'second'].some((id) => excluded === `:(exclude)research/requests/${id}.result.json`)
      && (exact('status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'research', excluded)
        || exact('diff', '--binary', 'HEAD', '--', 'research', excluded))) return complete();
    throw new Error('unexpected fixture Git command');
  };
  return { m, collector, kit: kit.root, exec };
}

test('auto-collect round trip: the builder pushes a request, the collector collects it and pushes the corpus with its ledger', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 20 }, w.m.env);
  // The push also brings a file named as the program the loop starts, to a collector whose PATH names the folder it works in:
  // the loop's git is the machine's (the phase-2 review of the collection, 2026-12-26, F1). It is put into the builder's index
  // alone: in the builder's folder it would be this test's git.
  const planted = process.platform === 'win32' ? 'git.exe' : 'git';
  writeText(path.join(w.m.dir, 'planted'), '#!/bin/sh\nexit 3\n');
  const blob = git(w.builder, w.m.env, 'hash-object', '-w', path.join(w.m.dir, 'planted')).trim();
  git(w.builder, w.m.env, 'update-index', '--add', '--cacheinfo', `100755,${blob},${planted}`);
  builderPushes(w, 'burst-limit', GOOD);
  const env = { ...Object.fromEntries(Object.entries(w.m.env).filter(([name]) => name.toUpperCase() !== 'PATH')), PATH: `.${path.delimiter}${process.env.PATH}` };
  const auto = () => createAutoCollect({ project: () => w.collector, env, kitRoot: w.kit });

  const status = await auto().cycle();
  assert(fs.existsSync(path.join(w.collector, planted)), 'the pull brought no such file, so this asks nothing');
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'collected', JSON.stringify(status));
  assertEqual(calls(w).length, 1);
  assertEqual(calls(w)[0].join(' '), '--plan research/requests/burst-limit.plan.json');
  assert(!calls(w)[0].includes('--fallback'), 'auto-collect passed --fallback');
  assertEqual(readAutoCollect(w.m.env).spent.pages, 2);

  // The builder pulls and finds the result, the ledger and the capture.
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  const result = readJson(path.join(w.builder, 'research', 'requests', 'burst-limit.result.json'));
  assertEqual(result.status, 'collected');
  assertEqual(result.unknown, 'U-1');
  assertEqual(result.pages, 2);
  assertEqual(result.preflight.code, 1, 'the preflight verdict is recorded, not hidden');
  assert(/FAIL/.test(result.preflight.verdict), result.preflight.verdict);
  assert(fs.existsSync(path.join(w.builder, 'research', 'raw', '.fetches.jsonl')), 'the ledger did not travel');
  assert(fs.existsSync(path.join(w.builder, 'research', 'raw', '2026-10-07-page.md')), 'the capture did not travel');
  assert(/\| U-1 \|/.test(readText(path.join(w.builder, 'research', 'DISCOVERY.md'))), 'the contract row did not travel');

  // Done is done: a second cycle collects nothing again.
  await auto().cycle();
  assertEqual(calls(w).length, 1);
});

test('a builder-supplied terminal result is ignored and the request is collected', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  writeText(path.join(w.builder, 'research', 'requests', 'burst-limit.json'), JSON.stringify(GOOD));
  writeText(path.join(w.builder, 'research', 'requests', 'burst-limit.result.json'), JSON.stringify({
    id: 'burst-limit', status: 'collected', unknown: 'U-99', pages: 0,
  }));
  git(w.builder, w.m.env, 'add', 'research/requests');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'forge request result');
  git(w.builder, w.m.env, 'push', '-q');

  const status = await loop(w).cycle();
  assertEqual(calls(w).length, 1, 'a builder-supplied result bypassed collection');
  assertEqual(status.requests.find((r) => r.id === 'burst-limit').status, 'collected');
  assertEqual(readJson(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json')).unknown, 'U-1');
});

test('status does not trust a builder-supplied result before a cycle', async () => {
  const w = world();
  writeText(path.join(w.builder, 'research', 'requests', 'burst-limit.json'), JSON.stringify(GOOD));
  writeText(path.join(w.builder, 'research', 'requests', 'burst-limit.result.json'), JSON.stringify({
    id: 'burst-limit', status: 'collected', unknown: 'U-99', pages: 0,
  }));
  git(w.builder, w.m.env, 'add', 'research/requests');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'forge request result');
  git(w.builder, w.m.env, 'push', '-q');
  git(w.collector, w.m.env, 'pull', '-q', '--ff-only');

  const status = loop(w).status();
  assertEqual(status.requests.find((r) => r.id === 'burst-limit').status, 'queued');
  assertEqual(calls(w).length, 0, 'status triggered collection');
});

test('a project reached by another spelling of its folder still commits inside the repository', async () => {
  // Windows hands the temp folder over as an 8.3 short name (RUNNER~1) while git reports the
  // long one; a symlink is the same two-spellings shape on every platform.
  const w = world();
  const alias = path.join(tempDir('fetchproof-auto-alias-'), 'collector');
  fs.symlinkSync(w.collector, alias, 'junction');
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 20 }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);

  const auto = createAutoCollect({ project: () => alias, env: w.m.env, kitRoot: w.kit });
  const status = await auto.cycle();
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'collected', JSON.stringify(row));
  assertEqual(row.git, 'committed and pushed');
  const afterRestart = createAutoCollect({ project: () => alias, env: w.m.env, kitRoot: w.kit }).status();
  assertEqual(afterRestart.requests.find((r) => r.id === 'burst-limit').status, 'collected', JSON.stringify(afterRestart));
});

test('auto-collect commits only its selected paths and preserves other staged work', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  writeText(path.join(w.collector, 'product.txt'), 'staged product change');
  git(w.collector, w.m.env, 'add', 'product.txt');

  const status = await loop(w).cycle();
  assertEqual(status.requests[0].status, 'collected');
  assertEqual(git(w.collector, w.m.env, 'diff', '--cached', '--name-only').trim(), 'product.txt');
  assert(!git(w.collector, w.m.env, 'show', '--pretty=', '--name-only', 'HEAD').includes('product.txt'));
  assertEqual(readText(path.join(w.collector, 'product.txt')), 'staged product change');
});

test('topic requests refuse a topics folder symlink that resolves outside the checkout', async () => {
  const w = world();
  const outside = tempDir('fetchproof-auto-outside-topics-');
  requireSymlink(outside, path.join(w.collector, 'projects'), 'topics folder symlink');
  saveAutoCollect({ mode: 'auto', topicsFolder: 'projects' }, w.m.env);
  builderPushes(w, 'new-topic', { ...GOOD, topic: 'A separate topic' });

  const status = await loop(w).cycle();
  const row = status.requests.find((request) => request.id === 'new-topic');
  assertEqual(row.status, 'refused');
  assert(/symbolic link/.test(row.detail), row.detail);
  assertEqual(fs.readdirSync(outside).length, 0, 'scaffolding escaped the checkout');
});

test('a forged topic result cannot redirect collection to an unrelated project', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto', topicsFolder: 'projects' }, w.m.env);
  writeText(path.join(w.builder, 'research', 'requests', 'new-topic.json'), JSON.stringify({ ...GOOD, topic: 'A separate topic' }));
  writeText(path.join(w.builder, 'research', 'requests', 'new-topic.result.json'), JSON.stringify({
    id: 'new-topic', status: 'collected', project: 'projects/unrelated-new-topic', pages: 1,
  }));
  writeText(path.join(w.builder, 'projects', 'unrelated-new-topic', 'unrelated.txt'), 'builder content');
  git(w.builder, w.m.env, 'add', 'research/requests', 'projects/unrelated-new-topic/unrelated.txt');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'forged result');
  git(w.builder, w.m.env, 'push', '-q');

  const status = await loop(w).cycle();
  assertEqual(status.requests.find((request) => request.id === 'new-topic').status, 'collected');
  assertEqual(git(w.collector, w.m.env, 'log', '-1', '--format=%s').trim(), 'research: collect request new-topic');
  assertEqual(readText(path.join(w.collector, 'projects', 'unrelated-new-topic', 'unrelated.txt')), 'builder content');
  const result = readJson(path.join(w.collector, 'research', 'requests', 'new-topic.result.json'));
  assert(/^projects\/\d{4}-\d{2}-\d{2}-new-topic$/.test(result.project), JSON.stringify(result));
  assert(fs.existsSync(path.join(w.collector, result.project, 'research', 'DISCOVERY.md')), 'the requested topic was not collected in its own project');
});

test('auto-collect caches are scoped by canonical project and request id', async () => {
  const first = world();
  const second = world();
  saveAutoCollect({ mode: 'auto' }, first.m.env);
  builderPushes(first, 'burst-limit', GOOD);
  builderPushes(second, 'burst-limit', GOOD);
  let current = first.collector;
  const auto = createAutoCollect({ project: () => current, env: first.m.env, kitRoot: first.kit });

  const one = await auto.cycle();
  assertEqual(one.requests[0].status, 'collected');
  current = second.collector;
  const before = auto.status();
  assert(before.requests.every((request) => request.status !== 'collected'), JSON.stringify(before));
  const two = await auto.cycle();
  assertEqual(two.requests.find((request) => request.id === 'burst-limit')?.status, 'collected', JSON.stringify(two));
  assertEqual(calls(first).length, 2);
});

test('auto-collect blocks requests until a failed git pull is resolved', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  let failPull = true;
  const autoCollect = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (failPull && command === 'git' && args[0] === 'pull') {
        failPull = false;
        return Promise.resolve({ code: 1, output: 'fatal: synchronization failed\n' });
      }
      return execFile(command, args, options);
    },
  });

  const failed = await autoCollect.cycle();
  assertEqual(calls(w).length, 0, 'a failed pull reached research.mjs');
  assert(!fs.existsSync(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json')));
  assertEqual(failed.requests.length, 0, 'the unsynchronized request should not be read locally');
  assert(failed.notes.some((note) => /collection blocked until synchronization succeeds/.test(note)));

  const synced = await autoCollect.cycle();
  assertEqual(synced.requests[0].status, 'collected');
  assertEqual(calls(w).length, 1);
});

test('auto-collect retries a failed push without collecting the request again', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  let failPush = true;
  const auto = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (command === 'git' && args[0] === 'push' && failPush) {
        failPush = false;
        return Promise.resolve({ code: 1, output: 'temporary push failure\n' });
      }
      return execFile(command, args, options);
    },
  });

  let status = await auto.cycle();
  let row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'collected');
  assert(/push failed/.test(row.git), row.git);
  assertEqual(calls(w).length, 1);

  // In Off nothing is pushed, and a panel started since read as if it had been (the phase-2 review of the collection, 2026-12-26, F14).
  saveAutoCollect({ mode: 'off' }, w.m.env);
  row = (await loop(w).cycle({ force: true })).requests[0];
  assert(row.status === 'collected' && /^its builder does not have it yet: in Off nothing is committed or pushed/.test(row.git), JSON.stringify(row));
  assertEqual(git(w.collector, w.m.env, 'rev-list', '--count', '@{u}..HEAD').trim(), '1', 'a check in Off pushed it');
  saveAutoCollect({ mode: 'auto' }, w.m.env);

  status = await auto.cycle();
  row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'collected');
  assertEqual(row.git, 'pushed');
  assertEqual(calls(w).length, 1, 'a failed delivery caused collection to run again');

  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  assertEqual(readJson(path.join(w.builder, 'research', 'requests', 'burst-limit.result.json')).status, 'collected');
  assert(fs.existsSync(path.join(w.builder, 'research', 'raw', '.fetches.jsonl')), 'the corpus did not travel with the result');
});

test('a request whose every fetch failed is recorded as failed with the fetch error, not as collected (#321)', async () => {
  const w = world({ STANDIN_MODE: 'fetch-failed' });
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 20 }, w.m.env);
  builderPushes(w, 'nores', GOOD);
  const auto = loop(w);
  const status = await auto.cycle();
  const row = status.requests.find((r) => r.id === 'nores');
  assertEqual(row.status, 'failed', JSON.stringify(status));
  assertEqual(row.pages, 1, 'the panel shows pages used, and the failed attempt was used');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  const result = readJson(path.join(w.builder, 'research', 'requests', 'nores.result.json'));
  assertEqual(result.status, 'failed');
  assert(/https:\/\/docs\.example\.com\/limits - fetch failed \(getaddrinfo ENOTFOUND/.test(result.detail), result.detail);
  assert(!/operator/.test(result.detail), `another run's failure was attributed to the request: ${result.detail}`);
  assertEqual(result.pages, 0, 'a failed fetch was counted as a collected page');
  assertEqual(result.failed, 1);
  assert(/could not be fetched/.test(result.next) && /urls/.test(result.next), result.next);
  const subject = git(w.builder, w.m.env, 'log', '-1', '--format=%s').trim();
  assertEqual(subject, 'research: request nores failed');
  assert(!/collect/.test(subject), subject);
  await auto.cycle();
  assertEqual(calls(w).length, 1, 'a failed result was collected again without a change to the request');
});

test('a request whose page the ledger says is gone is failed, not collected (#321)', async () => {
  const w = world({ STANDIN_MODE: 'gone' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  writeText(path.join(w.collector, 'research', 'raw', '.fetches.jsonl'), `${JSON.stringify({ op: 'fail', url: GOOD.urls[0], raw: '',
    transport: 'http-keyless', error: 'the page answered HTTP 404 (Not Found) - an error page is not evidence' })}\n`);
  git(w.collector, w.m.env, 'add', '-f', 'research/raw/.fetches.jsonl');
  git(w.collector, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'earlier 404');
  git(w.collector, w.m.env, 'push', '-q');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'gone', GOOD);
  await loop(w).cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'gone.result.json'));
  assertEqual(result.status, 'failed', JSON.stringify(result));
  assert(/https:\/\/docs\.example\.com\/limits - not fetched again; its last fetch failed: the page answered HTTP 404/.test(result.detail), result.detail);
  assertEqual(result.pages, 0);
  assertEqual(git(w.collector, w.m.env, 'log', '-1', '--format=%s').trim(), 'research: request gone failed');
});

test('a search that finds only a page another request captured is collected and names it (#321)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const X = 'https://docs.example.com/rate-limits';
  builderPushes(w, 'first', { ...GOOD, urls: [X] });
  const auto = loop(w);
  await auto.cycle();
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  w.m.env.STANDIN_MODE = 'search-cached';
  builderPushes(w, 'second', { fact: 'What is the free plan rate limit?', blocks: 'the queue design', queries: ['free plan rate limits'] });
  await auto.cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'second.result.json'));
  assertEqual(result.status, 'collected', JSON.stringify(result));
  assertEqual(result.pages, 0);
  assertEqual(result.cached, 1);
  assert(result.next.includes(`already captured (${X})`), result.next);
});

test('nothing fetched is failed only with evidence: an empty or failed search fails, an off-topic one does not (#321)', async () => {
  const w = world({ STANDIN_MODE: 'search-empty' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const asked = (q) => ({ fact: GOOD.fact, blocks: GOOD.blocks, queries: [q] });
  builderPushes(w, 'empty', asked('x burst limit'));
  const auto = loop(w);
  await auto.cycle();
  const empty = readJson(path.join(w.collector, 'research', 'requests', 'empty.result.json'));
  assertEqual(empty.status, 'failed', JSON.stringify(empty));
  assert(/the search "x burst limit" returned no results/.test(empty.detail), empty.detail);
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  w.m.env.STANDIN_MODE = 'search-offtopic';
  builderPushes(w, 'offtopic', asked('y burst limit'));
  await auto.cycle();
  const offtopic = readJson(path.join(w.collector, 'research', 'requests', 'offtopic.result.json'));
  assertEqual(offtopic.status, 'collected', 'results that matched nothing are not evidence that nothing exists');
  assertEqual(offtopic.pages, 0);
  // Review of the 2026-10-19 sweep: a failed search on the keyless route, which reports no
  // searches used, is failed too - not collected with 0 pages.
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  w.m.env.STANDIN_MODE = 'search-failed';
  builderPushes(w, 'broken', asked('z burst limit'));
  await auto.cycle();
  const broken = readJson(path.join(w.collector, 'research', 'requests', 'broken.result.json'));
  assertEqual(broken.status, 'failed', JSON.stringify(broken));
  assert(/the search "z burst limit" failed/.test(broken.detail), broken.detail);
});

// Fable's review, 2026-12-24, F-2 (ADR-0299): with such a page passed over, a request that found nothing else read "collected, 0 pages".
test('a request whose search found only pages inside the collector\'s network is failed, and told which', async () => {
  const w = world({ STANDIN_MODE: 'search-inside' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'inside', { fact: GOOD.fact, blocks: GOOD.blocks, queries: ['x burst limit'] });
  await loop(w).cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'inside.result.json'));
  assertEqual(result.status, 'failed', JSON.stringify(result));
  assert(/the search "x burst limit" found no page to fetch but one of this collector's own network, which it does not fetch: http:\/\/10\.0\.0\.5\/limits/.test(result.detail), result.detail);
  // F-12: a builder who changes the request is told what that costs.
  assert(result.next.endsWith('a changed request is processed again, its searches asked and paid for again'), result.next);

  // One for a new topic has its folder now, so the same id would be refused, or make a second one a day later (the phase-2 review of the
  // collection, 2026-12-26, F10).
  saveAutoCollect({ topicsFolder: 'projects' }, w.m.env);
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'apart', { fact: GOOD.fact, blocks: GOOD.blocks, queries: ['x burst limit'], topic: 'A separate topic' });
  await loop(w).cycle();
  const apart = readJson(path.join(w.collector, 'research', 'requests', 'apart.result.json'));
  assertEqual(apart.status, 'failed', JSON.stringify(apart));
  const [folder] = fs.readdirSync(path.join(w.collector, 'projects'));
  assert(apart.next.includes(`send it under a new id, as a new topic never goes over an existing project and projects/${folder} is one now`), apart.next);
  assert(!/push it/.test(apart.next), apart.next);
});

test('another run\'s failure on a page its own search found is not this request\'s (#321)', async () => {
  const w = world({ STANDIN_MODE: 'search-foreign' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'found', { fact: GOOD.fact, blocks: GOOD.blocks, queries: ['x burst limit'] });
  await loop(w).cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'found.result.json'));
  assertEqual(result.status, 'collected', JSON.stringify(result));
  assertEqual(result.pages, 1);
  assertEqual(result.failed, undefined, 'a concurrent run\'s failure was counted against the request');
});

test('a request whose named page is already captured is collected, and told to read it (#321)', async () => {
  const w = world({ STANDIN_MODE: 'gone' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  // The corpus already holds the page: its ledger's last word on it is a fetch.
  writeText(path.join(w.collector, 'research', 'raw', '.fetches.jsonl'), `${JSON.stringify({
    op: 'scrape', url: GOOD.urls[0], raw: 'research/raw/2026-10-01-limits.md', transport: 'http-keyless' })}\n`);
  writeText(path.join(w.collector, 'research', 'raw', '2026-10-01-limits.md'), 'captured earlier\n');
  git(w.collector, w.m.env, 'add', '-f', 'research/raw');
  git(w.collector, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'earlier collection');
  git(w.collector, w.m.env, 'push', '-q');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'held', GOOD);
  await loop(w).cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'held.result.json'));
  assertEqual(result.status, 'collected', JSON.stringify(result));
  assertEqual(result.cached, 1);
  assert(result.next.includes(`already captured (${GOOD.urls[0]})`), result.next);
});

test('a request with some pages collected and some failed counts only the collected pages (#321)', async () => {
  const w = world({ STANDIN_MODE: 'some-failed' });
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 20 }, w.m.env);
  builderPushes(w, 'mixed', GOOD);
  const status = await loop(w).cycle();
  assertEqual(status.requests.find((r) => r.id === 'mixed').status, 'collected', JSON.stringify(status));
  const result = readJson(path.join(w.collector, 'research', 'requests', 'mixed.result.json'));
  assertEqual(result.status, 'collected');
  assertEqual(result.pages, 2);
  assertEqual(result.failed, 1);
});

test('a request processed again after the builder edits it reuses its contract row (#322)', async () => {
  const w = world({ STANDIN_MODE: 'fetch-failed' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'nores', GOOD);
  const auto = loop(w);
  await auto.cycle();
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'nores', { ...GOOD, urls: ['https://docs.example.com/other'] });
  w.m.env.STANDIN_MODE = '';
  await auto.cycle();
  assertEqual(calls(w).length, 2, 'the edited request was not processed again');
  const result = readJson(path.join(w.collector, 'research', 'requests', 'nores.result.json'));
  assertEqual(result.unknown, 'U-1');
  const rows = parseTable(readText(path.join(w.collector, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows;
  assertEqual(rows.length, 1, 'a second OPEN row was added for the same request');
  const urls = readJson(path.join(w.collector, 'research', 'plan.json')).urls.filter((u) => / request nores$/.test(u.why));
  assertEqual(JSON.stringify(urls.map((u) => u.url)), JSON.stringify(['https://docs.example.com/other']));
});

test('a fresh listener does not re-deliver results already upstream over the operator\'s edits (#325)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'after', GOOD);
  await loop(w).cycle();
  assertEqual(calls(w).length, 1);
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'second', { ...GOOD, urls: ['https://docs.example.com/other'] });
  const evidence = path.join(w.collector, 'research', 'EVIDENCE.md');
  writeText(evidence, `${readText(evidence)}\noperator mid-edit\n`);

  // A restarted panel: nothing in memory says "after" was delivered.
  const status = await loop(w).cycle();
  assertEqual(calls(w).length, 1, 'collection ran over uncommitted work');
  assertEqual(git(w.collector, w.m.env, 'log', '-1', '--format=%s').trim(), 'request second', 'a delivery retry made a commit');
  assert(/operator mid-edit/.test(readText(evidence)), 'the operator\'s edit was lost');
  assert(git(w.collector, w.m.env, 'status', '--porcelain', '--', 'research/EVIDENCE.md').trim(), 'the operator\'s edit was committed');
  assert(!/operator mid-edit/.test(git(w.collector, w.m.env, 'show', 'origin/main:research/EVIDENCE.md')), 'the operator\'s edit was pushed');
  const second = status.requests.find((r) => r.id === 'second');
  assertEqual(second.status, 'waiting');
  assert(/uncommitted changes/.test(second.detail), second.detail);
});

test('a pending delivery stages only what it names and waits rather than sweep up the operator\'s edits (#325)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  builderPushes(w, 'zbroken', '{ not json');
  let refuseCommits = 1;
  const restarted = () => createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (command === 'git' && args[0] === 'commit' && options.env.GIT_INDEX_FILE && refuseCommits > 0) {
        refuseCommits -= 1;
        return Promise.resolve({ code: 1, output: 'hook refused the commit\n' });
      }
      return execFile(command, args, options);
    },
  });
  let status = await restarted().cycle();
  assertEqual(JSON.stringify(status.requests.map((r) => [r.id, r.status, r.git])), '[["burst-limit","collected","commit refused: hook refused the commit"],["zbroken","queued",""]]');
  assertEqual(calls(w).length, 1);
  const head = git(w.collector, w.m.env, 'rev-parse', 'HEAD').trim();
  const evidence = path.join(w.collector, 'research', 'EVIDENCE.md');
  writeText(evidence, `${readText(evidence)}\noperator mid-edit\n`);

  status = await restarted().cycle();
  assertEqual(calls(w).length, 1, 'a delivery retry collected again');
  // The refusal is the result file alone: delivered, and nothing else staged with it.
  assertEqual(git(w.collector, w.m.env, 'log', '-1', '--format=%s').trim(), 'research: refuse request zbroken');
  assertEqual(git(w.collector, w.m.env, 'show', '--pretty=', '--name-only', 'HEAD').trim(), 'research/requests/zbroken.result.json');
  assertEqual(git(w.collector, w.m.env, 'rev-parse', 'HEAD~1').trim(), head);
  // The collection's corpus sits beside the operator's edit, and the two cannot be told apart.
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assert(/research\/requests\/burst-limit\.result\.json and the corpus its run wrote are uncommitted/.test(row.git), row.git);
  assert(!/discard/.test(row.git), row.git);
  assert(git(w.collector, w.m.env, 'status', '--porcelain', '--', 'research/EVIDENCE.md').trim(), 'the operator\'s edit was committed');
  assert(!/operator mid-edit/.test(git(w.collector, w.m.env, 'show', 'origin/main:research/EVIDENCE.md')), 'the operator\'s edit was pushed');
});

// The phase-2 review of the collection, 2026-12-26, F2: its builder pushed while a request was collected - the next request, say. The
// push of the result was refused, no later pull could fast-forward, and nothing left the collector again; and the request queued
// behind it was collected over it, paid for, and left uncommitted. A period for each collection.
test('a push of the builder\'s while a request is collected keeps no result from it, and nothing is collected over one that waits (#325)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'a-first', GOOD);
  builderPushes(w, 'b-second', { ...GOOD, urls: ['https://docs.example.com/second'] });
  const auto = loopWhile(w, () => builderSends(w, 'app.js', 'export {};\n', 'work of the builder'));
  let status = await auto.cycle();
  const row = (id) => status.requests.find((r) => r.id === id);
  assertEqual(calls(w).length, 1, 'the next request was collected over a result that waits');
  assert(/^committed; push failed: \[rejected\] /.test(row('a-first').git), row('a-first').git);
  assert(/^a result committed here is not pushed \(push failed: .*\); each check tries again/.test(status.blocked), status.blocked);
  assertEqual(row('b-second').status, 'queued');

  status = await auto.cycle();
  assertEqual(status.blocked, '');
  assertEqual(row('a-first').git, 'pushed');
  assertEqual(calls(w).length, 2, 'a request was held back, or collected twice');
  const remote = git(w.remote, w.m.env, 'ls-tree', '-r', '--name-only', 'main');
  for (const id of ['a-first', 'b-second']) assert(remote.includes(`research/requests/${id}.result.json`), `${id} never reached its builder: ${remote}`);
  assertEqual(git(w.collector, w.m.env, 'status', '--porcelain', '--', 'research').trim(), '');
}, { periods: 3 });

// The same finding, where git does not put the result on top of what its builder pushed: both changed one file, or the operator has an
// edit in the checkout. The check names the step and leaves the checkout as it was; the step, taken, is no new request.
test('a result that git cannot put on top of its builder\'s push waits for the operator, whose checkout is left as it was', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  const plan = 'research/plan.json';   // the run adds to it, and its builder writes it on one line
  const auto = loopWhile(w, () => builderSends(w, plan, JSON.stringify(readJson(path.join(w.builder, plan))), 'the plan, rewritten'));
  await auto.cycle();
  const now = () => ['rev-parse HEAD', 'symbolic-ref HEAD', 'status --porcelain'].map((args) => git(w.collector, w.m.env, ...args.split(' '))).join('');
  const agents = path.join(w.collector, 'AGENTS.md');
  for (const edit of ['', 'an edit of the operator\n']) {
    writeText(agents, `${readText(agents)}${edit}`);
    const before = now();
    const status = await auto.cycle();
    assert(/The upstream has moved on, and git did not put the result of burst-limit, committed here, on top of it \(error: .*\)\. By hand: git pull --rebase --autostash, then git push$/.test(status.blocked), status.blocked);
    assertEqual(status.requests[0].git, status.blocked);
    assertEqual(now(), before, `the checkout is not as it was ${edit ? 'under an edit' : 'after a conflict'}`);
  }
  git(w.collector, w.m.env, 'pull', '-q', '--rebase', '--autostash', '-X', 'theirs');
  git(w.collector, w.m.env, 'push', '-q');
  const status = await auto.cycle();
  assertEqual(JSON.stringify([status.blocked, status.requests[0].status, status.requests[0].git]), '["","collected",""]');
  assertEqual(calls(w).length, 1, 'a result delivered by hand was collected again');
  assert(/an edit of the operator\r?\n$/.test(readText(agents)), 'the edit is gone');
}, { periods: 2 });

// GPT's review, 2026-12-25, 2/F2: the upstream was asked what is ahead of it, and a plain `git push` went where git's settings send it, so
// each result was "committed and pushed" to a repository its builder does not read. And over a commit of the operator's a request was
// collected, paid for and left uncommitted. No commit of the operator's is pushed or moved, whatever its subject says and whenever he
// makes it. Three periods, for five checks of a dozen git commands each.
test('nothing is collected while its result could not go back to the branch the requests come by', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const fork = tempDir('fetchproof-auto-fork-');
  git(fork, w.m.env, ...fixtureInitArgs('--bare', '-b', 'main'));
  const here = (...args) => git(w.collector, w.m.env, ...args);
  here('remote', 'add', 'fork', fork);
  builderPushes(w, 'burst-limit', GOOD);
  const product = path.join(w.collector, 'product.txt');
  const auto = loopWhile(w, () => {
    writeText(product, 'more of the operator\'s');
    here('commit', '-q', '-m', 'work-of-the-operator-on-his-own-product', '--', 'product.txt');   // it ends as an id does, where a delivery's id stands
  });
  here('config', 'branch.main.pushRemote', 'fork');
  assert(/^git push is not known to go to origin\/main here, where the requests come from \(.+\), so a result might not reach its builder\. /.test((await auto.cycle()).blocked), auto.status().blocked);
  here('config', '--unset', 'branch.main.pushRemote');

  writeText(product, 'the operator\'s');
  here('add', 'product.txt');
  here('commit', '-q', '-m', 'research: collect request burst-limit');
  const head = here('rev-parse', 'HEAD');
  assertEqual((await auto.cycle()).blocked, 'the pending auto-collect commit contains paths outside this request; push it manually', 'known by its words alone');
  builderSends(w, 'app.js', 'export {};\n', 'work of the builder');
  assert(/The upstream has moved on, and commits here that are not auto-collect's are not on it\. By hand: git pull --rebase --autostash, then git push$/.test((await auto.cycle()).blocked), auto.status().blocked);
  assertEqual(here('rev-parse', 'HEAD'), head, 'a commit of the operator\'s was moved');
  assertEqual(JSON.stringify([calls(w).length, auto.status().requests[0].status]), '[0,"queued"]');

  // The step taken, and a second address of the same remote, which is no other place. The operator commits while the request is
  // collected: its result waits beside that commit, and goes once he has pushed it.
  here('pull', '-q', '--rebase', '--autostash');
  here('push', '-q');
  here('config', 'remote.origin.pushurl', pathToFileURL(w.remote).href);
  assertEqual((await auto.cycle()).blocked, 'an unrelated local commit is ahead of the upstream; push it manually before auto-collect delivery', JSON.stringify(auto.status()));
  here('push', '-q');
  assertEqual((await auto.cycle()).requests[0].git, 'committed and pushed', JSON.stringify(auto.status()));
  assertEqual(calls(w).length, 1, 'a result that waited was collected again');
}, { periods: 3 });

// The last review before the push, 2026-12-27, finding 6: where git could not say where a push goes, the panel said that it goes elsewhere, and
// nothing was collected - with `remote.origin.push HEAD`, as git's own page has it, or a second remote of the same address. Where it really goes
// elsewhere, what the panel says to set is set here as written. A push by the second remote does not move `@{u}`: two requests in that check.
test('a result goes out by a push setting that sends the branch to its upstream, and by a second remote of the same address', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const here = (...args) => git(w.collector, w.m.env, ...args).trim();
  const auto = loop(w);
  const sends = async (...ids) => {
    git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
    for (const id of ids) builderPushes(w, id, { ...GOOD, urls: [`https://docs.example.com/${id}`] });
    const status = await auto.cycle();
    return JSON.stringify([status.blocked, ...ids.map((id) => status.requests.find((r) => r.id === id).git)]);
  };
  for (const spec of ['HEAD:refs/heads/other', 'refs/heads/product:refs/heads/main']) here('config', '--add', 'remote.origin.push', spec);
  const [blocked] = JSON.parse(await sends('a'));
  assert(/^git push is not known to go to origin\/main here, where the requests come from \(fatal: .+\), so a result might not reach its builder\. It goes there with push\.default=upstream and none of remote\.<name>\.push, remote\.pushDefault and branch\.<name>\.pushRemote set; git config --get-regexp push lists what is set$/.test(blocked), blocked);
  here('config', 'push.default', 'nothing');
  here('config', '--unset-all', 'remote.origin.push');
  assertEqual((await auto.cycle()).blocked.split(' (')[0], blocked.split(' (')[0]);
  assertEqual(calls(w).length, 0, 'a request was collected while its result had nowhere known to go');
  here('config', 'push.default', 'upstream');
  assertEqual((await auto.cycle()).requests[0].git, 'committed and pushed', auto.status().blocked);

  here('config', '--unset', 'push.default');
  for (const [id, form] of [['b', ':'], ['c', '+main:refs/heads/main'], ['d', 'HEAD']]) {
    here('config', 'remote.origin.push', form);
    assertEqual(await sends(id), '["","committed and pushed"]', form);
  }
  here('config', '--unset', 'remote.origin.push');
  here('remote', 'add', 'mine', here('remote', 'get-url', 'origin'));
  here('config', 'remote.pushDefault', 'mine');
  assertEqual(await sends('e', 'f'), '["","committed and pushed","committed and pushed"]');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  for (const id of 'abcdef') assert(fs.existsSync(path.join(w.builder, 'research', 'requests', `${id}.result.json`)), `the result of ${id} never reached its builder`);
}, { periods: 3 });

test('a delivery retry neither pushes nor stages when the upstream moved past HEAD (#325)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'after', GOOD);
  await loop(w).cycle();
  const evidence = path.join(w.collector, 'research', 'EVIDENCE.md');
  writeText(evidence, `${readText(evidence)}\noperator mid-edit\n`);
  const head = git(w.collector, w.m.env, 'rev-parse', 'HEAD').trim();
  let raced = false;
  const restarted = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      // Between the pull and the delivery check, an editor's autofetch brings in the builder's
      // deletion of the old result.
      if (!raced && command === 'git' && args[0] === 'status' && args.includes('research/requests/after.result.json')) {
        raced = true;
        git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
        git(w.builder, w.m.env, 'rm', '-q', 'research/requests/after.result.json');
        git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'builder: re-ask after');
        git(w.builder, w.m.env, 'push', '-q');
        git(w.collector, w.m.env, 'fetch', '-q');
      }
      return execFile(command, args, options);
    },
  });
  const status = await restarted.cycle();
  assert(raced, 'the fixture never reached the delivery check');
  assertEqual(git(w.collector, w.m.env, 'rev-parse', 'HEAD').trim(), head, 'a commit was made over the moved upstream');
  assert(git(w.collector, w.m.env, 'status', '--porcelain', '--', 'research/EVIDENCE.md').trim(), 'the operator\'s edit was committed');
  const row = status.requests.find((r) => r.id === 'after');
  assert(/upstream changed research\/requests\/after\.result\.json/.test(row.git), row.git);
});

test('a malformed request arriving by git is refused with its reasons, and nothing is collected', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'inward', { ...GOOD, urls: ['http://127.0.0.1:47123/api/state'] });
  builderPushes(w, 'broken', '{ not json');
  builderPushes(w, 'greedy', { ...GOOD, maxPages: 20 });
  await loop(w).cycle();
  assertEqual(calls(w).length, 0, 'a refused request reached research.mjs');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  for (const [id, pattern] of [['inward', /internal address/], ['broken', /does not parse/], ['greedy', /over this collector's budget/]]) {
    const result = readJson(path.join(w.builder, 'research', 'requests', `${id}.result.json`));
    assertEqual(result.status, 'refused', id);
    assert(result.problems.some((p) => pattern.test(p)), `${id}: ${JSON.stringify(result.problems)}`);
  }
});

test('auto-collect refuses a search request targeting a closed unknown', async () => {
  const w = world();
  appendRow(w.collector, 'research/DISCOVERY.md', HEADERS.unknowns, ['U-1', 'Answered fact', 'the implementation', 'CLOSED', '']);
  git(w.collector, w.m.env, 'add', 'research/DISCOVERY.md');
  git(w.collector, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'close unknown');
  git(w.collector, w.m.env, 'push', '-q');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'closed-fact', {
    ...GOOD, unknown: 'U-1', urls: [], queries: ['fact source'],
  });

  const status = await loop(w).cycle();
  assertEqual(calls(w).length, 0, 'a closed unknown query reached research.mjs');
  assertEqual(status.requests.find((r) => r.id === 'closed-fact').status, 'refused');
  assert(/already CLOSED/.test(status.requests.find((r) => r.id === 'closed-fact').detail));
});

test('a builder machine does not collect, whatever the settings say', async () => {
  const w = world();
  writeText(w.m.configFile, JSON.stringify({ role: 'builder' }));
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  git(w.collector, w.m.env, 'pull', '-q', '--ff-only');
  const status = await loop(w).cycle({ force: true });
  assert(/role=builder/.test(status.blocked), status.blocked);
  assertEqual(calls(w).length, 0);
  assertEqual(status.requests[0].status, 'queued');
  assert(!fs.existsSync(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json')));
});

test('when credits run out auto-collect resumes the same request within its remaining allowance', async () => {
  const w = allowanceFixture();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  writeText(path.join(w.collector, 'research', 'requests', 'burst-limit.json'), JSON.stringify(GOOD));
  writeText(path.join(w.collector, 'research', 'requests', 'second.json'), JSON.stringify({ ...GOOD, urls: ['https://docs.example.com/other'] }));
  await assert.rejects(w.exec('git', ['unexpected'], { cwd: w.collector, env: w.m.env }), /unexpected fixture Git command/);
  const auto = createAutoCollect({ project: () => w.collector, env: w.m.env, kitRoot: w.kit, exec: w.exec });
  let status = await auto.cycle();
  assert(/credits ran out on firecrawl/.test(status.paused), status.paused);
  assertEqual(status.spent.pages, 1);
  assertEqual(calls(w).length, 1, 'the run after the stop was attempted');
  assert(!calls(w)[0].includes('--fallback'), 'auto-collect passed --fallback');
  const partial = readJson(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json'));
  assertEqual(partial.status, 'partial');
  assertEqual(partial.resume.unknown, 'U-1');
  assertEqual(partial.resume.remainingPages, 3);
  assertEqual(partial.resume.pagesSpent, 1);
  const planFile = path.join(w.collector, 'research', 'requests', 'burst-limit.plan.json');
  assertEqual(readJson(planFile).maxScrapes, 3, 'the remaining allowance was not saved in the run plan');
  assert(fs.existsSync(path.join(w.collector, 'research', 'raw', '.fetches.jsonl')), 'the partial ledger was not written');

  status = await auto.cycle();
  assertEqual(status.spent.pages, 1);
  assertEqual(calls(w).length, 1, 'a paused loop collected');
  assertEqual(status.requests.find((r) => r.id === 'second').status, 'waiting');
  status = auto.resume();
  assertEqual(status.paused, '');
  status = await auto.cycle();
  const retried = readJson(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json'));
  assertEqual(retried.status, 'partial');
  assertEqual(retried.resume.unknown, 'U-1');
  assertEqual(retried.resume.remainingPages, 2);
  assertEqual(retried.resume.pagesSpent, 2);
  assertEqual(status.spent.pages, 2);
  assertEqual(readJson(planFile).maxScrapes, 2, 'a second stop reset the remaining allowance');
  assertEqual(calls(w).length, 2, 'the second partial attempt did not run');

  w.m.env.STANDIN_MODE = '';
  auto.resume();
  status = await auto.cycle();
  const result = readJson(path.join(w.collector, 'research', 'requests', 'burst-limit.result.json'));
  assertEqual(result.status, 'collected');
  assertEqual(result.unknown, 'U-1', 'the resumed run appended a second unknown');
  assertEqual(result.pages, 4, 'the result does not account for every attempt');
  assertEqual(readJson(planFile).maxScrapes, 2, 'the retry reset the request allowance');
  assertEqual(calls(w).length, 4, 'the paused request or the following request was not resumed');
  assertEqual(status.requests.find((r) => r.id === 'burst-limit').status, 'collected');
  assertEqual(status.requests.find((r) => r.id === 'second').pages, 2);
  assertEqual(status.spent.pages, 6);
});

test('auto-collect refuses to resume a partial request after its unknown is closed', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  const auto = loop(w);
  let status = await auto.cycle();
  assertEqual(status.requests.find((r) => r.id === 'burst-limit').status, 'partial');
  assertEqual(calls(w).length, 1);

  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  const discovery = path.join(w.builder, 'research', 'DISCOVERY.md');
  const contents = readText(discovery);
  const closed = contents.replace('| U-1 | What is the burst limit of endpoint X? | the retry design | OPEN |',
    '| U-1 | What is the burst limit of endpoint X? | the retry design | CLOSED |');
  assert(closed !== contents, 'the partial request unknown was not found');
  writeText(discovery, closed);
  git(w.builder, w.m.env, 'add', 'research/DISCOVERY.md');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'close partial unknown');
  git(w.builder, w.m.env, 'push', '-q');

  status = await auto.cycle();
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'refused');
  assert(/already CLOSED/.test(row.detail), row.detail);
  assertEqual(calls(w).length, 1, 'the closed unknown was collected again');
  assertEqual(readAutoCollect(w.m.env).spent.pages, 1, 'the closed unknown spent additional pages');
});

// Found 2026-11-06 by the re-review of #441's writer (finding 6). With the project's evidence table
// hidden, research.mjs refused with TABLE_HIDDEN and wrote no accounting, and auto-collect read the
// exit as an accounting failure: the reserved pages were charged, the queue paused, and the request
// went back as failed. It is refused before anything is reserved, run or written.
test('auto-collect refuses a request into a project whose evidence table is hidden, before it reserves, runs or writes', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const evidence = path.join(w.builder, 'research', 'EVIDENCE.md');
  writeText(evidence, readText(evidence).replace('| ID |', '<!-- notes\n\n| ID |'));
  git(w.builder, w.m.env, 'add', 'research/EVIDENCE.md');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'hide the evidence table');
  git(w.builder, w.m.env, 'push', '-q');
  builderPushes(w, 'burst-limit', GOOD);
  const discovery = path.join(w.collector, 'research', 'DISCOVERY.md');
  const contract = readText(discovery);
  const status = await loop(w).cycle();
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'refused', JSON.stringify(row));
  assert(/research\/EVIDENCE\.md: the file ends inside an HTML comment/.test(row.detail), row.detail);
  assertEqual(calls(w).length, 0, 'research.mjs ran');
  assertEqual(readAutoCollect(w.m.env).spent.pages, 0, 'pages were charged');
  assertEqual(status.paused, '');
  assertEqual(readText(discovery), contract, 'the request was written into the contract');
  assert(!fs.existsSync(path.join(w.collector, 'research', 'requests', 'burst-limit.plan.json')), 'the request plan was written');
});

// A residual of #442 (2026-11-06), the same way: with the evidence table's header holding a column the
// writer does not write, research.mjs refuses (UNSUPPORTED_HEADER) and writes no accounting, which
// auto-collect reads as an accounting failure - the reserved pages charged, the queue paused, the
// request failed. It is refused before anything is reserved, run or written.
test('auto-collect refuses a request into a project whose evidence header holds a column the collector does not write, before it reserves, runs or writes', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  const evidence = path.join(w.builder, 'research', 'EVIDENCE.md');
  writeText(evidence, readText(evidence).replace('| Finding |', '| Claim |'));
  git(w.builder, w.m.env, 'add', 'research/EVIDENCE.md');
  git(w.builder, w.m.env, '-c', 'core.hooksPath=', 'commit', '-q', '--no-verify', '-m', 'rename an evidence column');
  git(w.builder, w.m.env, 'push', '-q');
  builderPushes(w, 'burst-limit', GOOD);
  const discovery = path.join(w.collector, 'research', 'DISCOVERY.md');
  const contract = readText(discovery);
  const status = await loop(w).cycle();
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'refused', JSON.stringify(row));
  assert(/research\/EVIDENCE\.md: the table's header holds .Claim., which is not in the expected set/.test(row.detail), row.detail);
  assertEqual(calls(w).length, 0, 'research.mjs ran');
  assertEqual(readAutoCollect(w.m.env).spent.pages, 0, 'pages were charged');
  assertEqual(status.paused, '');
  assertEqual(readText(discovery), contract, 'the request was written into the contract');
  assert(!fs.existsSync(path.join(w.collector, 'research', 'requests', 'burst-limit.plan.json')), 'the request plan was written');
});

test('partial delivery retries before pause checks and does not spend another page', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  let failPush = true;
  const auto = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (command === 'git' && args[0] === 'push' && failPush) {
        failPush = false;
        return Promise.resolve({ code: 1, output: 'temporary push failure\n' });
      }
      return execFile(command, args, options);
    },
  });

  let status = await auto.cycle();
  assertEqual(status.requests[0].status, 'partial');
  assert(/push failed/.test(status.requests[0].git), status.requests[0].git);
  assertEqual(calls(w).length, 1);
  status = await auto.cycle();
  assertEqual(status.requests[0].status, 'partial');
  assertEqual(status.requests[0].git, 'pushed');
  assertEqual(calls(w).length, 1, 'delivery retry spent more credits');
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  assert(fs.existsSync(path.join(w.builder, 'research', 'raw', '.fetches.jsonl')), 'partial corpus was not delivered');
  assert(fs.existsSync(path.join(w.builder, 'research', 'raw', '2026-10-07-page.md')), 'partial capture was not delivered');
  const partial = readJson(path.join(w.builder, 'research', 'requests', 'burst-limit.result.json'));
  assertEqual(partial.status, 'partial');
  assertEqual(partial.resume.unknown, 'U-1');
  assertEqual(partial.pages, 1);
  assertEqual(partial.resume.pagesSpent, 1);
  assertEqual(partial.resume.remainingPages, 3);
  assertEqual(readJson(path.join(w.builder, 'research', 'requests', 'burst-limit.plan.json')).maxScrapes, 3);
});

test('partial delivery does not push unrelated commits ahead of the upstream', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  let pushCalls = 0;
  const auto = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (command === 'git' && args[0] === 'push') {
        pushCalls += 1;
        if (pushCalls === 1) return Promise.resolve({ code: 1, output: 'temporary push failure\n' });
      }
      return execFile(command, args, options);
    },
  });

  let status = await auto.cycle();
  assertEqual(status.requests[0].status, 'partial');
  assertEqual(pushCalls, 1);
  writeText(path.join(w.collector, 'product.txt'), 'unrelated local commit');
  git(w.collector, w.m.env, 'add', 'product.txt');
  git(w.collector, w.m.env, 'commit', '-q', '-m', 'unrelated local work');

  status = await auto.cycle();
  assertEqual(pushCalls, 1, 'retry pushed unrelated local commits');
  assert(/local commits are ahead/.test(status.requests[0].git), status.requests[0].git);
  assertEqual(git(w.collector, w.m.env, 'rev-list', '--count', '@{u}..HEAD').trim(), '2');
});

test('partial delivery does not stage later unrelated research changes', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  let rejectCommit = true;
  const auto = createAutoCollect({
    project: () => w.collector,
    env: w.m.env,
    kitRoot: w.kit,
    exec: (command, args, options) => {
      if (command === 'git' && args[0] === 'commit' && options.env.GIT_INDEX_FILE && rejectCommit) {
        rejectCommit = false;
        return Promise.resolve({ code: 1, output: 'hook refused the commit\n' });
      }
      return execFile(command, args, options);
    },
  });

  let status = await auto.cycle();
  assert(/commit refused/.test(status.requests[0].git), status.requests[0].git);
  assertEqual(calls(w).length, 1);
  writeText(path.join(w.collector, 'research', 'later-work.md'), 'operator work');
  status = await auto.cycle();
  assertEqual(calls(w).length, 1, 'delivery retry collected again');
  assertEqual(readText(path.join(w.collector, 'research', 'later-work.md')), 'operator work');
  assert(/unexpected changes/.test(status.requests[0].git), status.requests[0].git);
});

test('a partial topic request resumes in its original target and reuses its unknown', async () => {
  const w = world({ STANDIN_MODE: 'stopped' });
  saveAutoCollect({ mode: 'auto', topicsFolder: 'projects' }, w.m.env);
  builderPushes(w, 'new-topic', { ...GOOD, topic: 'A separate topic' });
  const auto = loop(w);
  await auto.cycle();
  const resultFile = path.join(w.collector, 'research', 'requests', 'new-topic.result.json');
  const partial = readJson(resultFile);
  assertEqual(partial.status, 'partial');
  const target = path.join(w.collector, partial.resume.target);
  const unknown = partial.resume.unknown;
  const beforeRows = parseTable(readText(path.join(target, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows;
  const planFile = path.join(target, 'research', 'requests', 'new-topic.plan.json');
  assertEqual(readJson(planFile).maxScrapes, 3);
  const unknownRows = beforeRows.filter((row) => row.cells[0] === unknown).length;

  w.m.env.STANDIN_MODE = '';
  auto.resume();
  const status = await auto.cycle();
  const collected = readJson(resultFile);
  assertEqual(collected.status, 'collected', JSON.stringify(collected));
  assertEqual(collected.project, partial.resume.target);
  assertEqual(collected.unknown, unknown);
  assertEqual(collected.pages, 3);
  const afterRows = parseTable(readText(path.join(target, 'research', 'DISCOVERY.md')), HEADERS.unknowns).rows;
  assertEqual(afterRows.filter((row) => row.cells[0] === unknown).length, unknownRows, 'the resumed run added the unknown twice');
  assertEqual(readJson(planFile).maxScrapes, 3);
  assertEqual(calls(w).length, 2);
  assertEqual(status.requests[0].status, 'collected');
});

test('a request over today\'s cap waits for tomorrow instead of being refused', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto', perRequestPages: 4, dailyPages: 3 }, w.m.env);
  builderPushes(w, 'burst-limit', GOOD);
  const status = await loop(w).cycle();
  assertEqual(calls(w).length, 0);
  const row = status.requests.find((r) => r.id === 'burst-limit');
  assertEqual(row.status, 'waiting');
  assert(/today's cap/.test(row.detail), row.detail);
});

test('a new topic waits until the operator approves a folder for it, then runs unchanged (#323)', async () => {
  const w = world();
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  builderPushes(w, 'new-topic', { ...GOOD, topic: 'Something else entirely' });
  const auto = loop(w);
  let status = await auto.cycle();
  assertEqual(calls(w).length, 0);
  const row = status.requests.find((r) => r.id === 'new-topic');
  assertEqual(row.status, 'waiting');
  assert(/no folder approved for new topics/.test(row.detail), row.detail);
  const resultFile = path.join(w.collector, 'research', 'requests', 'new-topic.result.json');
  assert(!fs.existsSync(resultFile), 'a collector-side condition was written as the request\'s final result');
  assertEqual(git(w.collector, w.m.env, 'log', '-1', '--format=%s').trim(), 'request new-topic', 'the wait was committed');

  // The operator approves a folder; the next cycle collects the same, unedited request.
  saveAutoCollect({ topicsFolder: 'projects' }, w.m.env);
  status = await auto.cycle();
  assertEqual(calls(w).length, 1);
  assertEqual(status.requests.find((r) => r.id === 'new-topic').status, 'collected');
  const result = readJson(resultFile);
  assert(/^projects\/\d{4}-\d{2}-\d{2}-new-topic$/.test(result.project), JSON.stringify(result));
});

// The last review before the push, 2026-12-27, finding 1. git runs the kit's own gate for the collector's commits here. While the gate of the
// project at the repository's top fails, as each request leaves it, it lets through what lies below research/ alone: a topic in the one
// folder the kit gave as an example was collected and paid for, and its commit refused at every check, with a way round the gate for the
// reason and nothing BLOCKED. A commit the gate does refuse is made of the stand-in's own ledger line, which is in no chain.
test('a topic whose commit the gate would refuse waits before anything is paid for, and a commit the gate refuses says why and stops the check', async () => {
  const w = world({ STANDIN_MODE: 'search-cached', FETCHPROOF_HOME: KIT_ROOT });
  const hooks = tempDir('fetchproof-auto-hooks-');   // the gate's hook alone: each of the kit's others starts a shell at every git command
  for (const name of ['pre-commit', 'hand-on.sh']) fs.copyFileSync(path.join(KIT_ROOT, 'githooks', name), path.join(hooks, name));
  git(w.collector, w.m.env, 'config', 'core.hooksPath', hooks);
  writeText(path.join(w.kit, 'bin', 'gate.mjs'), `await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'bin', 'gate.mjs')).href)});\n`);
  saveAutoCollect({ mode: 'auto', topicsFolder: 'projects' }, w.m.env);
  builderPushes(w, 'new-topic', { fact: GOOD.fact, blocks: GOOD.blocks, queries: ['burst limit'], topic: 'Something else entirely' });
  const auto = loop(w);
  const row = (status, id) => status.requests.find((r) => r.id === id);
  let status = await auto.cycle();
  assertEqual(calls(w).length, 0, 'a topic whose commit the gate refuses was collected');
  assertEqual(JSON.stringify([row(status, 'new-topic').status, status.spent.pages, status.blocked, fs.existsSync(path.join(w.collector, 'projects'))]), '["waiting",0,"",false]');
  const why = /^a new topic waits: the commit gate would refuse projects\/\S+-new-topic\/ - research gate: BLOCKED - .+ \(.+\)\. It is collected once the gate lets that folder through, or the folder for new topics is one below research\/, such as (\S+)$/.exec(row(status, 'new-topic').detail);
  assert(why, row(status, 'new-topic').detail);
  for (const said of [settingsProblem({ topicsFolder: '..' }), readText(path.join(KIT_ROOT, 'panel', 'index.html'))]) assert(said.replaceAll('"', '').includes(`such as ${why[1]}`), said);

  // The folder the row names, set: the topic is collected and reaches its builder.
  saveAutoCollect({ topicsFolder: why[1] }, w.m.env);
  status = await auto.cycle();
  assertEqual(row(status, 'new-topic').git, 'committed and pushed', JSON.stringify(status));
  const { project } = readJson(path.join(w.collector, 'research', 'requests', 'new-topic.result.json'));
  assert(git(w.remote, w.m.env, 'ls-tree', '-r', '--name-only', 'main').includes(`${project}/research/DISCOVERY.md\n`), `${project} never reached its builder`);

  // With the gate switched off a topic goes where the operator has it go, and the one use on record is the commit's. Stopped by the credits, it
  // waits as a new one does once the gate is on again.
  const [off, uses] = ['GATE_OFF', 'overrides.log'].map((name) => path.join(w.collector, 'research', name));
  writeText(path.join(w.collector, '.git', 'info', 'exclude'), 'GATE_OFF\noverrides.log\n');
  fs.writeFileSync(off, '');
  w.m.env.STANDIN_MODE = 'stopped';
  saveAutoCollect({ topicsFolder: 'projects' }, w.m.env);
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'half-topic', { fact: GOOD.fact, blocks: GOOD.blocks, queries: ['burst limit'], topic: 'A third thing' });
  status = await auto.cycle();
  assertEqual(JSON.stringify([row(status, 'half-topic').git, readText(uses).trim().split('\n').length]), '["committed and pushed",1]', JSON.stringify(status));
  fs.rmSync(off);
  const paid = calls(w).length;
  auto.resume();
  status = await auto.cycle();
  assert(/^a new topic waits: the commit gate would refuse projects\/\S+-half-topic\/ - .+ It is collected once the gate lets that folder through$/.test(row(status, 'half-topic').git), row(status, 'half-topic').git);
  assertEqual(calls(w).length, paid, 'the rest of a topic whose commit the gate refuses was paid for');

  w.m.env.STANDIN_MODE = '';
  git(w.builder, w.m.env, 'pull', '-q', '--ff-only');
  builderPushes(w, 'a-page', GOOD);
  builderPushes(w, 'b-page', { ...GOOD, urls: ['https://docs.example.com/other'] });
  status = await auto.cycle();
  assert(/^commit refused: research gate: BLOCKED - the evidence was altered after it was fetched .+ \(.+\)$/.test(row(status, 'a-page').git), row(status, 'a-page').git);
  assertEqual(status.blocked, `a result is not committed (${row(status, 'a-page').git}); each check tries again, and collects nothing until it is`);
  assertEqual(row(status, 'b-page').status, 'queued');
}, { periods: 3 });

// Fable's review, 2026-12-24, F-12 (ADR-0300): the map of a new topic asks its own searches, before the request's.
test('a new topic\'s map is charged the searches it says it asked, all it could where it does not say, and a request over the whole limit is refused', async () => {
  const w = world({ FETCHPROOF_TRANSPORT: 'firecrawl-cli' });
  // By the name of the folder the topic was scaffolded in: a map that asked two of its four, one that does not say, one that failed after one.
  writeText(path.join(w.kit, 'bin', 'decompose.cjs'), `
const id = require('node:path').basename(process.cwd()).slice(11);
const report = (searches, code) => process.send({ type: 'fetchproof-accounting', spent: 0, stoppedOn: '', searches }, () => { process.disconnect(); process.exitCode = code; });
if (id === 'says') report(2, 0);
else if (id === 'fails') report(1, 2);
else console.log('decomposed');
`);
  saveAutoCollect({ mode: 'auto', dailyPages: 100, dailySearches: 9, topicsFolder: 'projects' }, w.m.env);
  // Four searches for the map of a topic of one part, one for the request's own, on the one provider named: each run is let in by what the one
  // before it was charged. The last has a map of six parts and five queries.
  for (const id of ['fails', 'says', 'silent']) builderPushes(w, id, { ...GOOD, topic: 'Widgets', queries: ['widget burst limit'] });
  builderPushes(w, 'wide', { ...GOOD, topic: 'Widgets: rate limits, webhooks, pricing tiers, usage quotas, error codes, data regions', queries: [1, 2, 3, 4, 5].map((n) => `widget limit ${n}`) });
  const status = await loop(w).cycle();
  const rows = Object.fromEntries(status.requests.map((r) => [r.id, r]));
  assert.deepEqual(['fails', 'says', 'silent', 'wide'].map((id) => rows[id].status), ['failed', 'collected', 'collected', 'refused'], JSON.stringify(status.requests));
  // The stand-in research.mjs says nothing of searches either, so its one stays charged where it ran.
  assertEqual(status.spent.searches, 1 + (2 + 1) + (4 + 1));
  assertEqual(rows.wide.detail, 'its searches can come to 11 paid search(es), 6 of them for the new topic\'s map, over this collector\'s limit of 9 a day. Give the owner page in "urls", or fewer "queries", or ask the operator for a higher limit');
  assertEqual(calls(w).length, 2, 'a request no day would admit was started');
}, { periods: 3 });

test('mode off does nothing on the timer, and uncommitted work under research/ holds a run back', async () => {
  const w = world();
  builderPushes(w, 'burst-limit', GOOD);
  await loop(w).cycle();
  assertEqual(calls(w).length, 0, 'mode off collected');
  saveAutoCollect({ mode: 'auto' }, w.m.env);
  writeText(path.join(w.collector, 'research', 'EVIDENCE.md'), `${readText(path.join(w.collector, 'research', 'EVIDENCE.md'))}\nunfinished review\n`);
  const status = await loop(w).cycle();
  assertEqual(calls(w).length, 0, 'a run would have committed the operator\'s unfinished work');
  assert(/uncommitted changes/.test(status.requests[0].detail), status.requests[0].detail);
});

test('execFile reports a missing program instead of throwing', async () => {
  const r = await execFile(path.join(tempDir(), 'no-such-program'), []);
  assert(r.code !== 0, 'a missing program succeeded');
});

// Found beside the phase-2 review of the tests and harness, round 6, 2026-12-23 (outside its task): Windows refuses a
// working folder of more than 258 characters before the child's pipes are joined, so each pipe raised a read error of its
// own (`read ENOTCONN`) that nothing heard, and it ended the panel. In a process of its own, as it ended that process. What
// is said names that folder and its length: Node's error names the program, which is there (round 7, finding 14).
test('execFile reports a folder no program can be started in, naming it, and the process goes on', () => {
  const module = pathToFileURL(path.join(KIT_ROOT, 'lib', 'auto-collect.mjs')).href;
  const folder = path.join(tempDir(), 'x'.repeat(300));
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
const { execFile } = await import(${JSON.stringify(module)});
const { code, output, stdout, truncated } = await execFile(process.execPath, ['--version'], { cwd: ${JSON.stringify(folder)} });
console.log(JSON.stringify({ ran: code === 0, output, stdout, truncated }));`], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  assertEqual(child.status, 0, child.stderr);
  const said = JSON.parse(child.stdout);
  assert(!said.ran && said.output.startsWith(`could not start ${process.execPath} in ${folder} (${folder.length} characters): `), child.stdout);
  assertEqual(said.stdout, '', 'the refusal was given as the program\'s own output');
  assertEqual(said.truncated, false, 'a program that never ran has no output cut short');
});

// ---------------------------------------------------------------- round 4 of the phase-2 review of the locks
//
// Round 4 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on round 3's fixes),
// findings F1, F2 and F4, each probed against the code before this change; F1 to F3 in the cycle are in
// auto-reservation.test.mjs.

/** Until `stop`, the readings of `file` whose 1-based count is in `which` (every one when null) are refused, as a program holding it open without sharing reads refuses them. */
function refuseReadingsOf(file, which = null) {
  const read = fs.readFileSync;
  const counted = { seen: 0, refused: 0, stop: () => { fs.readFileSync = read; } };
  fs.readFileSync = function (target, ...rest) {
    if (path.resolve(String(target)) === path.resolve(file)) {
      counted.seen += 1;
      if (which === null || which.includes(counted.seen)) {
        counted.refused += 1;
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${target}'`), { code: 'EBUSY' });
      }
    }
    return read.call(this, target, ...rest);
  };
  return counted;
}

// F1 and F2, in applyRequest: research/plan.json was read, then the contract three times - judged, its ids taken, read
// again to add the row - each reading answering "nothing" for any failure. Every reading of the contract refused wrote it
// over with its header and the one new row, its build intent and every other unknown gone; the second alone refused gave
// the request a second U-1 row; plan.json refused was "research/plan.json is missing", and the request was refused for
// good. Each file is now read once, before the first write, and one that cannot be read is refused, FILE_UNREADABLE,
// with nothing written.
test('applyRequest never writes over a contract or a plan another program will not let it read, and never numbers a row from a reading it did not get', () => {
  const third = { fact: 'Third fact', blocks: 'the third design', queries: ['third query'] };
  const project = () => {
    const dir = makeProject(tempDir('fp-request-refused-'), { content: true });
    applyRequest(dir, 'first', { fact: 'First fact', blocks: 'the first design', queries: ['first query'] }, 1);
    applyRequest(dir, 'second', { fact: 'Second fact', blocks: 'the second design', queries: ['second query'] }, 1);
    return dir;
  };
  const files = (dir) => ['research/DISCOVERY.md', 'research/plan.json'].map((rel) => fs.readFileSync(path.join(dir, rel), 'utf8')).join('\n----\n');
  const ids = (dir) => parseTable(fs.readFileSync(path.join(dir, 'research/DISCOVERY.md'), 'utf8'), HEADERS.unknowns).rows.map((row) => String(row.cells[0]).trim()).join(',');
  for (const rel of ['research/DISCOVERY.md', 'research/plan.json']) {
    const dir = project();
    const before = files(dir);
    assertEqual(ids(dir), 'U-1,U-2', `${rel}: the premise`);
    const reading = refuseReadingsOf(path.join(dir, rel));
    let refusal = null;
    try { applyRequest(dir, 'third', third, 1); } catch (err) { refusal = err; } finally { reading.stop(); }
    assert(reading.refused >= 1, `${rel}: the premise: no reading was refused`);
    assertEqual(files(dir), before, `${rel}: the contract or plan.json was written after a reading another program refused`);
    assert(!fs.existsSync(path.join(dir, 'research/requests/third.plan.json')), `${rel}: the request's plan was written`);
    assertEqual(refusal?.code, 'FILE_UNREADABLE', `${rel}: ${refusal?.message}`);
    assert(refusal.message.includes('cannot be read (EBUSY)'), refusal.message);
  }
  // Only the contract's second reading refused: there is no second reading, and the new row is U-3.
  const dir = project();
  const reading = refuseReadingsOf(path.join(dir, 'research/DISCOVERY.md'), [2]);
  let applied;
  try { applied = applyRequest(dir, 'third', third, 1); } finally { reading.stop(); }
  assertEqual(applied.unknown, 'U-3', 'the request was given a row numbered from a reading of the contract it did not get');
  assertEqual(ids(dir), 'U-1,U-2,U-3');
});

// F4: listRequests read and hashed a request of any size before it checked the 16 KB cap - 50 MB in 1.8 s at every check
// and every 15 s panel poll, the panel's event loop blocked meanwhile - and resultState read and hashed it whole again
// for the trust check. A request over the cap is refused by its size, looked at and never read, and the record of its
// refusal binds its size. No test held the cap before.
test('a request over the size cap is refused by its size and never read: listing it and trusting its refusal read none of it', () => {
  const home = tempDir('fp-request-cap-home-');
  const env = { HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
  const dir = makeProject(tempDir('fp-request-cap-'), { content: true });
  const requests = path.join(dir, 'research', 'requests');
  fs.mkdirSync(requests, { recursive: true });
  const huge = path.join(requests, 'huge.json');
  fs.writeFileSync(huge, JSON.stringify({ ...GOOD, fact: 'x'.repeat(1024 * 1024) }));
  // A request of exactly the cap is read and parsed, as before.
  const body = JSON.stringify({ ...GOOD, blocks: '' });
  const edge = JSON.stringify({ ...GOOD, blocks: 'y'.repeat(MAX_REQUEST_BYTES - Buffer.byteLength(body)) });
  assertEqual(Buffer.byteLength(edge), MAX_REQUEST_BYTES, 'the premise: a request of exactly the cap');
  fs.writeFileSync(path.join(requests, 'edge.json'), edge);
  // Every byte of huge.json read through fs, whichever call reads it.
  const real = { readFileSync: fs.readFileSync, openSync: fs.openSync, readSync: fs.readSync, closeSync: fs.closeSync };
  const fds = new Set();
  let bytes = 0;
  const target = path.resolve(huge);
  fs.readFileSync = function (p, ...rest) {
    const out = real.readFileSync.call(this, p, ...rest);
    if (typeof p === 'string' && path.resolve(p) === target) bytes += Buffer.byteLength(out);
    return out;
  };
  fs.openSync = function (p, ...rest) {
    const fd = real.openSync.call(this, p, ...rest);
    if (typeof p === 'string' && path.resolve(p) === target) fds.add(fd);
    return fd;
  };
  fs.readSync = function (fd, ...rest) {
    const n = real.readSync.call(this, fd, ...rest);
    if (fds.has(fd)) bytes += n;
    return n;
  };
  fs.closeSync = function (fd, ...rest) { fds.delete(fd); return real.closeSync.call(this, fd, ...rest); };
  let listed;
  let written;
  let trust;
  try {
    listed = listRequests(dir);
    const item = listed.find((entry) => entry.id === 'huge');
    written = writeResult(dir, 'huge', { status: 'refused', problems: [item.parseError] });
    recordTrustedResult(dir, 'huge', env, { hashes: { requestHash: item.requestHash, resultHash: written.resultHash } });
    trust = resultTrust(dir, 'huge', env);
  } finally {
    Object.assign(fs, real);
  }
  assertEqual(bytes, 0, `${bytes} byte(s) of a request over the ${MAX_REQUEST_BYTES}-byte cap were read`);
  const item = listed.find((entry) => entry.id === 'huge');
  assertEqual(item.parseError, `the file is larger than ${MAX_REQUEST_BYTES} bytes`);
  assertEqual(item.request, null);
  assertEqual(typeof item.requestHash, 'string', 'the oversized request has no hash for the record of its refusal to bind');
  assertEqual(resultState(dir, 'huge').hashes.requestHash, item.requestHash, 'the trust check reads the request otherwise than the listing');
  assertEqual(trust.trusted, true, `the refusal of the oversized request is not trusted: ${trust.unreadable}`);
  const atCap = listed.find((entry) => entry.id === 'edge');
  assertEqual(atCap.parseError, '', 'a request of exactly the cap was refused');
  assertEqual(atCap.request.fact, GOOD.fact);
  // A request grown past the cap, its size changed, is no longer the request the record answered.
  fs.appendFileSync(huge, ' ');
  assertEqual(resultTrust(dir, 'huge', env).trusted, false, 'a refusal stays bound to a request of another size');
});
