// A collection killed at each of its writes, and run again.
//
// The writes of one page are one step for another collector, by the lock (ADR-0025). They are not one step for a process that dies
// between two of them, and nothing promised it: ADR-0240 says what a later run does with what was left. The independent audit
// (2026-11-04, E3) asked for it to be seen: a killed run leaves a ledger that verifies, or one whose damage is named with its repair; the
// next run ends with one row and one entry for each page; and no page is paid for twice whose entry was written.
//
// The kill is real: a child process collects two pages and ends itself, by SIGKILL, at the write asked for. No `finally` runs.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, fs, path, tempDir, KIT_ROOT } from './harness.mjs';
import { PATHS, resolve, readText } from '../lib/core.mjs';
import { scaffoldProject } from '../lib/scaffold.mjs';
import { runResearch } from '../lib/research-run.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { verifyLedger, repairLedgerTail } from '../lib/provenance.mjs';
import { runPreflight } from '../lib/preflight.mjs';

describe('crash-recovery');

const [FIRST, SECOND] = ['https://example.invalid/first', 'https://example.invalid/second'];
const PLAN = { topic: 'Fixture', queries: [], urls: [FIRST, SECOND].map((url) => ({ url, type: 'P', why: 'U-01' })) };
const DATE = '2026-12-28';
/** The run's own time as well as the captures' day: a run judged by the real clock would find these pages stale 30 days on, and pay again. */
const NOW = `${DATE}T12:00:00Z`;

/** What a fetch answers, in the child and here: a page of its own for each address, with its source beside it. */
const answer = (url) => ({
  ok: true, url, title: `The ${url.split('/').at(-1)} page`, markdown: `# Page\n\n${`What ${url} says. `.repeat(30)}`, source: `<p>What ${url} says.</p>`,
  statusCode: 200, transport: 'stub', completeness: 'full', cmd: `stub scrape ${url}`,
});

// The child counts the writes that change the project, and ends itself at the one asked for: before it, or, `torn`, with half of its
// text written. appendFileSync writes through writeFileSync, so a write inside a write is not counted again.
const CHILD = `
import fs from 'node:fs';
import path from 'node:path';
const [kit, project, at, torn, plan, date, now] = process.argv.slice(1);
const { runResearch } = await import(new URL('lib/research-run.mjs', kit));
const answer = ${answer};
let seen = 0;
let inside = false;
for (const name of ['openSync', 'writeFileSync', 'appendFileSync', 'renameSync', 'chmodSync', 'unlinkSync', 'rmSync', 'rmdirSync']) {
  const real = fs[name];
  fs[name] = (...args) => {
    const target = String(name === 'renameSync' ? args[1] : args[0]);
    if (inside || !path.resolve(target).startsWith(project + path.sep) || (name === 'openSync' && !/[wax+]/.test(String(args[1] ?? 'r')))) return real(...args);
    seen += 1;
    const what = name + ' ' + path.basename(target).replace(/^\\.(.+)\\.tmp-.*$/, 'scratch of $1');
    fs.writeSync(1, what + '\\n');
    inside = true;
    try {
      if (seen === Number(at)) {
        if (torn === 'torn') real(target, args[1].slice(0, args[1].length / 2));
        process.kill(process.pid, 'SIGKILL');
      }
      return real(...args);
    } finally { inside = false; }
  };
}
runResearch(project, { plan: JSON.parse(plan), date, now: new Date(now), adapter: { name: 'stub', runScrape: answer, search: () => ({ ok: true, results: [] }) }, sleep: () => {} });
fs.writeSync(1, 'the run ended\\n');
`;

/** A new project, collected in a child that dies at write number `at`: the project, and the writes the child came to, the last one its end. */
function killedAt(at, torn = '') {
  const dir = fs.realpathSync(tempDir('fp-crash-'));
  scaffoldProject(dir, { topic: 'Fixture' });
  const kit = new URL('../', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD, kit, dir, String(at), torn, JSON.stringify(PLAN), DATE, NOW], { encoding: 'utf8', windowsHide: true });
  const writes = run.stdout.trim().split('\n');
  if (at) assert.ok(run.status !== 0 && writes.length === at, `the child was to die at write ${at}: ${run.stdout}${run.stderr}`);
  return { dir, writes, stderr: run.stderr };
}

/** The run after: which pages it fetched. */
function runAgain(dir) {
  const fetched = [];
  runResearch(dir, { plan: PLAN, date: DATE, now: new Date(NOW), adapter: { name: 'stub', runScrape: (url) => { fetched.push(url); return answer(url); }, search: () => ({ ok: true, results: [] }) }, sleep: () => {} });
  return fetched;
}

const entries = (corpus) => corpus.ledger.entries.map((entry) => entry.url);
/** The checks a collection alone must satisfy: nothing here answers for the contract, which nobody wrote. */
const failures = (dir) => runPreflight(dir).failures.filter((f) => f.check !== 'discovery-contract').map((f) => `${f.check}/${f.rule}`);

test('a collection killed at any of its writes leaves a ledger that verifies, and the next run ends whole and pays only for a page with no entry', () => {
  const whole = killedAt(0);
  assert.equal(whole.writes.pop(), 'the run ended', whole.stderr);
  const append = 'appendFileSync .fetches.jsonl';
  const [firstAppend, secondAppend] = whole.writes.flatMap((what, i) => (what === append ? [i + 1] : []));
  const pageTwo = whole.writes.findIndex((what, i) => i >= firstAppend && what.startsWith('openSync')) + 1;
  assert.ok(firstAppend > 1 && pageTwo > firstAppend && secondAppend > pageTwo && whole.writes.length - pageTwo >= 10,
    `the writes are not two pages, each with its entry: ${whole.writes.join(', ')}`);

  // Every write of the second page, over a corpus that holds the first; and of the first, the one that starts the ledger and the next.
  const points = [firstAppend, firstAppend + 1, ...whole.writes.keys().filter((i) => i + 1 >= pageTwo).map((i) => i + 1)];
  for (const at of points) {
    const { dir, writes } = killedAt(at);
    const where = `killed before write ${at}, ${writes.at(-1)}`;
    const left = readCorpus(dir);
    const recorded = entries(left);
    assert.deepEqual(recorded, [FIRST, SECOND].slice(0, (at > firstAppend) + (at > secondAppend)), `${where}: the entries`);
    if (recorded.length) assert.deepEqual(verifyLedger(dir).problems, [], `${where}: the ledger does not verify`);
    if (at >= pageTwo) assert.equal(left.evidence[0]?.url, FIRST, `${where}: the first page's row is lost`);

    assert.deepEqual(runAgain(dir), [FIRST, SECOND].filter((url) => !recorded.includes(url)), `${where}: the pages the next run paid for`);
    const after = readCorpus(dir);
    assert.deepEqual(entries(after), [FIRST, SECOND], `${where}: the entries after the next run`);
    assert.deepEqual(after.evidence.map((row) => [row.id, row.url]), [['E-01', FIRST], ['E-02', SECOND]], `${where}: the rows`);
    assert.deepEqual(after.sources.map((row) => row.url), [FIRST, SECOND], `${where}: the sources`);
    assert.deepEqual(failures(dir), [], `${where}: what preflight fails`);
    assert.deepEqual(runAgain(dir), [], `${where}: a third run paid again`);
  }
}, { periods: 5 });

test('a collection killed half-way through a write: a file is whole or as it was, and a torn ledger line is refused by name until it is repaired', () => {
  const whole = killedAt(0).writes;
  const firstAppend = whole.indexOf('appendFileSync .fetches.jsonl');
  const second = whole.keys().filter((i) => i > firstAppend && /^(?:write|append)FileSync /.test(whole[i])).map((i) => i + 1).toArray().filter((at) => whole.slice(0, at).filter((what) => what.startsWith('openSync')).length === 2);
  assert.equal(second.length, 6, `the texts are the second page's capture, source, entry and two rows, and the run's line in the usage log: ${second.map((at) => whole[at - 1]).join(', ')}`);
  for (const at of second) {
    const { dir, writes } = killedAt(at, 'torn');
    const where = `killed half-way through ${writes.at(-1)}`;
    if (writes.at(-1) === 'appendFileSync .fetches.jsonl') {
      const [kept, half] = readText(resolve(dir, PATHS.ledger)).split('\n');
      assert.ok(half.length > 10, `${where}: half a line was to be there`);
      assert.deepEqual(failures(dir), ['provenance/ledger-unparsed'], `${where}: preflight names the damage`);
      assert.throws(() => runAgain(dir), (err) => err.code === 'LEDGER_DAMAGED' && /Repair it first/.test(err.message), `${where}: the next run must not write onto it`);
      assert.equal(repairLedgerTail(dir).reason, 'tail-dropped');
      assert.equal(readText(resolve(dir, PATHS.ledger)), `${kept}\n`, `${where}: the repair touched more than the torn line`);
    }
    const recorded = entries(readCorpus(dir));
    assert.deepEqual(verifyLedger(dir).problems, [], `${where}: the ledger does not verify`);
    assert.deepEqual(runAgain(dir), [FIRST, SECOND].filter((url) => !recorded.includes(url)), `${where}: the pages the next run paid for`);
    const after = readCorpus(dir);
    assert.deepEqual([entries(after), after.evidence.map((row) => row.id), after.sources.length], [[FIRST, SECOND], ['E-01', 'E-02'], 2], where);
    assert.deepEqual(failures(dir), [], `${where}: what preflight fails`);
  }
}, { periods: 3 });
