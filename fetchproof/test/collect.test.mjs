// One URL's journey, and many URLs in one run. Offline: the adapter is a stub behind
// the runScrape seam, so no key, no credits, no network.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, makeProject, makePassingProject, fs, path, KIT_ROOT, tempDir, requireSymlink, requireCapability } from './harness.mjs';
import { PATHS, resolve, readText, writeText, writeJson, today, writeFailure } from '../lib/core.mjs';
import { readCorpus, parseTable, cacheDecision, CAPTURE_MAX_BYTES } from '../lib/corpus.mjs';
import { HEADERS } from '../lib/core.mjs';
import { collectOne, writeRaw, writeSource, captureName, bodyHashOf, sourcePathFor } from '../lib/collect.mjs';
import { rateLimitWaitMs } from '../lib/firecrawl.mjs';
import { topicMatch } from '../lib/research-run.mjs';
import { verifyLedger, entryHash, LOCK_WAIT_MS } from '../lib/provenance.mjs';
import { deriveState, findingsReviewState } from '../lib/artifact-state.mjs';
import { briefInputsHash, renderBrief } from '../lib/brief.mjs';
import { approvedProject } from './artifact-fixtures.mjs';
import * as checksModule from '../lib/checks.mjs';
import { supersededRows } from '../lib/checks.mjs';
import { runResearch, readPlan, rankCandidate, selectCandidates, parsePreference, urlKey, DEPTH_SCRAPES, usageSummary, planProblems, planWarnings, contractUnknownIds, isWebUrl } from '../lib/research-run.mjs';
import { decompose } from '../lib/decompose.mjs';

describe('collect');

const PAGE = `# Rate limits\n\n${'The free plan allows 10 scrape requests per minute and includes 1,000 credits. '.repeat(25)}`;

function stubAdapter({ fail = false, results = [] } = {}) {
  return {
    name: 'stub-transport',
    runScrape: (url) => (fail
      ? { ok: false, url, error: 'HTTP 429', transport: 'stub-transport', cmd: `stub scrape ${url}` }
      : {
        ok: true, url, title: 'Rate limits', markdown: PAGE, statusCode: 200,
        transport: 'stub-transport', completeness: 'full', omitted: '',
        cmd: `stub scrape ${url}`,
      }),
    search: (query) => ({ ok: true, query, cmd: `stub search ${query}`, results }),
  };
}

test('captureName is dated, slugged, and keyed by a digest of the URL', () => {
  const name = captureName('https://docs.example.com/rate-limits', { date: '2026-09-13', title: 'Rate limits' });
  assert.match(name, /^2026-09-13-rate-limits-example-[0-9a-f]{8}\.md$/);
  assert.equal(
    captureName('https://a.invalid/x', { date: '2026-01-01' }) === captureName('https://b.invalid/x', { date: '2026-01-01' }),
    false,
    'two URLs never collide on one filename',
  );
});

test('writeRaw hands back the corpus\'s own index entry', () => {
  const dir = makeProject();
  const entry = writeRaw(dir, {
    url: 'https://x.invalid/p', title: 'P', markdown: PAGE, cmd: 'stub scrape', statusCode: 200,
    transport: 'stub-transport', completeness: 'partial', omitted: 'chunk 0 of 3',
  });
  const text = readText(resolve(dir, entry.file));
  assert.match(text, /^---\nurl: https:\/\/x\.invalid\/p/);
  assert.match(text, /completeness: partial/);
  assert.match(text, /omitted: chunk 0 of 3/);
  assert.equal(entry.bytes, Buffer.byteLength(PAGE, 'utf8'));
  assert.equal(readCorpus(dir).captures.byUrl.get('https://x.invalid/p').file, entry.file);
});

test('collectOne writes the capture, the ledger entry, the evidence row and the source row', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const outcome = collectOne(dir, 'https://x.invalid/limits', {
    runScrape: stubAdapter().runScrape, corpus, usedFor: 'U-1', transportName: 'stub-transport',
  });

  assert.equal(outcome.status, 'collected');
  assert.equal(outcome.spent, 1);

  const after = readCorpus(dir);
  assert.equal(after.captures.entries.length, 1);
  assert.equal(after.evidence.length, 1);
  assert.equal(after.evidence[0].id, 'E-01');
  assert.match(after.evidence[0].finding, /10 scrape requests per minute/, 'the Finding cell arrives auto-extracted');
  assert.equal(after.ledger.entries.length, 1);
  assert.equal(after.ledger.entries[0].transport, 'stub-transport');
  assert.equal(verifyLedger(dir).ok, true);

  const sources = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows;
  assert.equal(sources[0]['Used for'], 'U-1');
});

test('the collector stamps what the ADAPTER declared and invents neither field', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/partial', {
    corpus,
    runScrape: () => ({ ok: true, url: 'https://x.invalid/partial', markdown: PAGE, transport: 'http-keyless', completeness: 'partial', omitted: 'below the bar', cmd: 'x' }),
  });
  const capture = readCorpus(dir).captures.entries[0];
  assert.equal(capture.transport, 'http-keyless');
  assert.equal(capture.completeness, 'partial');
  assert.equal(capture.omitted, 'below the bar');
});

test('a failure is recorded as a fail entry and writes no capture or row', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const outcome = collectOne(dir, 'https://x.invalid/nope', { runScrape: stubAdapter({ fail: true }).runScrape, corpus });

  assert.equal(outcome.status, 'failed');
  const after = readCorpus(dir);
  assert.equal(after.captures.entries.length, 0);
  assert.equal(after.evidence.length, 0);
  assert.equal(after.ledger.entries[0].op, 'fail');
  assert.equal(after.ledger.entries[0].error, 'HTTP 429');
});

test('an adapter that THROWS becomes a fail entry, not a crashed run', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const outcome = collectOne(dir, 'https://x.invalid/boom', {
    corpus,
    runScrape: () => { throw new Error('socket hang up'); },
  });
  assert.equal(outcome.status, 'failed');
  assert.match(readCorpus(dir).ledger.entries[0].error, /socket hang up/);
});

test('a cache hit spends nothing and never touches the adapter', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus });

  let called = 0;
  const outcome = collectOne(dir, 'https://x.invalid/limits', {
    corpus,
    runScrape: (url) => { called += 1; return stubAdapter().runScrape(url); },
  });
  assert.equal(outcome.status, 'cached');
  assert.equal(outcome.spent, 0);
  assert.equal(called, 0);
});

// Fable's review, 2026-12-24, F-68 (ADR-0240, amended): a collector stopped between a page's ledger entry and its rows left the page paid for with
// no row, and every run for `refreshDays` said "cached" of it and wrote none.
test('a fresh capture on record that no row cites gets its rows from the capture, once, and nothing is fetched', () => {
  const dir = makeProject();
  const [named, found] = ['https://x.invalid/limits', 'https://y.invalid/limits'];
  const adapter = stubAdapter({ results: [{ url: found, title: 'Rate limits' }] });
  const plan = { topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [{ q: 'rate limits', why: 'U-2' }], urls: [{ url: named, type: 'P', why: 'U-1' }] };
  const files = [PATHS.evidence, PATHS.sources].map((rel) => resolve(dir, rel));
  const before = files.map((file) => readText(file));
  const kept = () => files.map((file) => readText(file));
  assert.equal(runResearch(dir, { adapter, plan }).collected, 2);
  const rows = kept();

  // Stopped before the rows of either page.
  files.forEach((file, i) => writeText(file, before[i]));
  let fetched = 0;
  const counting = { ...adapter, runScrape: (url) => { fetched += 1; return adapter.runScrape(url); } };
  const lines = [];
  runResearch(dir, { adapter: counting, plan, dryRun: true, log: (line) => lines.push(line) });
  assert.match(lines.find((line) => line.includes(named)), /cached .*no evidence row cites it, so a run writes one from it$/);
  assert.deepEqual(kept(), before, 'a dry run wrote a row');
  const again = runResearch(dir, { adapter: counting, plan, log: (line) => lines.push(line) });
  assert.deepEqual([again.cached, again.restored, again.spent, fetched], [2, 2, 0, 0]);
  assert.deepEqual(kept(), rows, 'the rows are not the ones the collection was to write');
  assert.ok(lines.some((line) => line.endsWith('no evidence row cited it, so E-01 was written from it - to leave the page out, delete the row and name the capture below the table')), lines.join('\n'));
  assert.equal(runResearch(dir, { adapter: counting, plan }).restored, 0);
  assert.deepEqual([kept(), fetched], [rows, 0], 'a second row was written');

  // Cited in any way a reader takes, it gets none: by its URL alone, or by the capture's name in another spelling.
  const cell = readCorpus(dir).evidence[0].raw;
  for (const spelled of ['', cell.toUpperCase(), cell.replaceAll('/', String.fromCharCode(92))]) {
    writeText(files[0], rows[0].replace(cell, spelled));
    assert.equal(runResearch(dir, { adapter: counting, plan }).restored, 0, spelled);
  }
  // Nor where another collector wrote the row since this run read the table.
  writeText(files[0], before[0]);
  const stale = readCorpus(dir);
  writeText(files[0], rows[0]);
  assert.equal(collectOne(dir, named, { runScrape: counting.runScrape, corpus: stale }).restored, undefined);
  assert.deepEqual([kept(), fetched], [rows, 0]);

  // Rows lost while the contract cites one, and written again in another order: the ID it cites goes to no other page.
  writeText(resolve(dir, PATHS.discovery), ['## Unknowns', '', `| ${HEADERS.unknowns.join(' | ')} |`, `|${HEADERS.unknowns.map(() => '---').join('|')}|`, '| U-1 | limits? | why | CLOSED | E-01: 10 a minute |', ''].join('\n'));
  writeText(files[0], before[0]);
  assert.equal(runResearch(dir, { adapter: counting, plan: { ...plan, queries: [], urls: [found, named] } }).restored, 2);
  assert.deepEqual(readCorpus(dir).evidence.map((row) => [row.id, row.url]), [['E-02', found], ['E-03', named]]);
});

// The phase-2 review of the reader, 2026-12-26, F3: a run that fetched nothing wrote a row for every capture on record that it read no row of. So it
// brought back a page the reviewer had left out, which took the approval away, and under a header it could not read it wrote every row again.
test('a run that fetches nothing brings back no page left out by name, or that the brief was answered without, and writes no row twice', () => {
  const dir = approvedProject();
  const table = resolve(dir, PATHS.evidence);
  const urls = [readCorpus(dir).evidence[0].url, 'https://example.invalid/blog'];
  collectOne(dir, urls[1], { corpus: readCorpus(dir), runScrape: (url) => ({ ...stubAdapter().runScrape(url), markdown: `# Blog\n\n${'Our company met in Lisbon this year. '.repeat(30)}` }) });
  const [, { raw, finding }] = readCorpus(dir).evidence;
  const whole = readText(table).replace(finding, 'The company met in Lisbon; the page states no limit.');
  const without = whole.split('\n').filter((line) => !line.includes(raw)).join('\n');
  const adapter = { name: 'stub-transport', runScrape: () => { throw new Error('a page was fetched'); }, search: (query) => ({ ok: true, query, cmd: 'stub search', results: [{ url: urls[1], title: 'Blog' }] }) };
  const plan = { topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [], urls };
  const approve = () => { writeText(resolve(dir, PATHS.brief), readText(resolve(dir, PATHS.brief)).replace(/inputs=[0-9a-f]+/, `inputs=${briefInputsHash(readCorpus(dir))}`)); };
  const run = (asked, dryRun = false) => {
    const lines = [];
    runResearch(dir, { adapter, plan: asked, dryRun, log: (line) => lines.push(line) });
    return lines.find((line) => line.includes(urls[1]))?.replace(/^.*; /, '');
  };
  const wrote = (text, asked = plan) => { writeText(table, text); run(asked); return readText(table) !== text; };
  // The table as given, a dry run and a run over it: whether the run wrote a row, and what each said of the blog.
  const ran = (text, { approved = false } = {}) => {
    writeText(table, text);
    if (approved) {
      approve();
      assert.equal(deriveState(dir).state, 'APPROVED_BRIEF', 'the premise');
    }
    const [dry, said] = [run(plan, true), run(plan)];
    return { wrote: readText(table) !== text, dry, said };
  };
  const none = (why, step = '') => ({ wrote: false, dry: `no evidence row cites it, and ${why}, so none is written${step}`, said: `no evidence row cites it, and ${why}, so none is written${step}` });
  assert.deepEqual(ran(without), { wrote: true, dry: 'no evidence row cites it, so a run writes one from it',
    said: 'no evidence row cited it, so E-02 was written from it - to leave the page out, delete the row and name the capture below the table' });
  assert.equal(wrote(`${without}\nLeft out: ${raw}, a company outing.\n`, { ...plan, queries: [{ q: 'blog', why: 'U-1' }], urls: [] }), false, 'a page left out by name, found by a search');
  assert.deepEqual(ran(`${without}\n## Rejected pages\n\n| Page | Capture |\n|---|---|\n| the blog | ${raw} |\n`, { approved: true }), none('research/EVIDENCE.md names it'));
  assert.deepEqual(ran(without, { approved: true }), none('research/BRIEF.md was answered without it', ' - to take the page in, draft the brief again with --force, then run this again'));
  assert.equal(deriveState(dir).state, 'APPROVED_BRIEF', 'a run that fetched nothing took the approval away');
  // As it says: the page is taken in by a run over a new draft.
  const answered = readText(resolve(dir, PATHS.brief));
  renderBrief(dir, { force: true, corpus: readCorpus(dir) });
  assert.equal(wrote(without), true, 'the page was not taken in');
  writeText(resolve(dir, PATHS.brief), answered);

  const head = `| ${HEADERS.evidence.join(' | ')} |`;
  assert.ok(whole.includes(head), 'the premise: the header as the kit writes it');
  assert.equal(ran(whole.replace(head, head.toLowerCase()), { approved: true }).wrote, false, 'a header in small letters is read');
  assert.equal(wrote(whole.replace(head, head.replace('ID', 'No.'))), false, 'rows below a header no check reads');
});

// A fixed day, and a moment within the refresh window of it, so a capture planted here and the
// one the collector writes land on one name whatever the clock says.
const STRAY_DAY = '2026-10-01';
const STRAY_NOW = new Date('2026-10-02T12:00:00Z');

// Independent audit 2026-11-04, FP-019 (E-5): collectOne writes the capture, then appends its
// ledger entry, and the cache is built from the files on disk - so a collector stopped between
// the two (killed, out of disk, or refused by a damaged ledger) left a capture no entry records,
// which every later run took for a cache hit for `refreshDays`: the page was never fetched again
// and could never be cited. writeRaw alone leaves exactly that file. Such a stray is no hit now:
// the page is fetched again, and the same bytes on the same day land on the stray's own name,
// which the new entry records (ADR-0240).
test('a capture no ledger entry records and no row cites is fetched again, and the same page is recorded under its name', () => {
  const dir = makeProject();
  collectOne(dir, 'https://x.invalid/a', { corpus: readCorpus(dir), runScrape: stubAdapter().runScrape, date: STRAY_DAY, now: STRAY_NOW });
  const url = 'https://x.invalid/b';
  const stray = writeRaw(dir, stubAdapter().runScrape(url), { date: STRAY_DAY });
  const corpus = readCorpus(dir);
  const preview = collectOne(dir, url, { corpus, dryRun: true, now: STRAY_NOW });
  assert.equal(preview.reason, `would collect (refreshed: no ledger entry records the last capture, ${stray.file})`,
    `the dry run took the stray for the page: ${preview.status}`);

  let called = 0;
  const outcome = collectOne(dir, url, {
    corpus, date: STRAY_DAY, now: STRAY_NOW, runScrape: (u) => { called += 1; return stubAdapter().runScrape(u); },
  });
  assert.equal(called, 1, `the stray was taken for the page: ${outcome.status} (${outcome.reason})`);
  assert.equal(outcome.status, 'collected');
  assert.equal(outcome.entry.file, stray.file, 'the same bytes on the same day are the stray\'s own name');
  const after = readCorpus(dir);
  const last = after.ledger.entries[after.ledger.entries.length - 1];
  assert.deepEqual([last.op, last.url, last.raw], ['scrape', url, stray.file], 'the new entry records the capture that was on disk');
  assert.equal(verifyLedger(dir).ok, true);
  assert.equal(after.evidence[1]?.raw, stray.file, 'and a row cites it');
  assert.deepEqual(checksModule.runCheck('hygiene', after).filter((f) => f.rule === 'uncited-capture'), [], 'no stray is left');
  const again = collectOne(dir, url, { corpus: after, now: STRAY_NOW, runScrape: () => ({ ok: false, error: 'fetched a recorded page again' }) });
  assert.equal(again.status, 'cached', again.reason);
});

// The same finding: a stray whose page has changed since is not overwritten - no capture is - so
// the new capture is written beside it, recorded and current, and the stray stays for hygiene to
// name as a file no fetch recorded.
test('a stray whose page changed since is left beside the new capture, which is recorded and current', () => {
  const dir = makeProject();
  collectOne(dir, 'https://x.invalid/a', { corpus: readCorpus(dir), runScrape: stubAdapter().runScrape, date: STRAY_DAY, now: STRAY_NOW });
  const url = 'https://x.invalid/b';
  const stray = writeRaw(dir, stubAdapter().runScrape(url), { date: STRAY_DAY });
  const changed = (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\nUpdated: the free plan now allows 20.` });
  const outcome = collectOne(dir, url, { corpus: readCorpus(dir), runScrape: changed, date: STRAY_DAY, now: STRAY_NOW });
  assert.equal(outcome.status, 'collected', `the stray was taken for the page: ${outcome.reason}`);
  assert.equal(outcome.entry.file, stray.file.replace(/\.md$/, '.r2.md'), 'a capture is never overwritten');
  const after = readCorpus(dir);
  assert.equal(after.captures.byUrl.get(url).file, outcome.entry.file, 'the recorded capture is current on reopen');
  assert.deepEqual(checksModule.runCheck('hygiene', after).filter((f) => f.rule === 'uncited-capture').map((f) => f.file), [stray.file]);
  const again = collectOne(dir, url, { corpus: after, now: STRAY_NOW, runScrape: () => ({ ok: false, error: 'fetched a recorded page again' }) });
  assert.equal(again.status, 'cached', again.reason);
});

// ADR-0240's Consequences, found writing it: a stray dated in the future - a hand, or a clock that was
// ahead - outranked by its date the capture that fetching its page again wrote and recorded, so on
// every reopen the stray was the page's current capture again and the page was fetched once more,
// run after run. A capture no fetch recorded that is dated after today ranks as undated (ADR-0240,
// amended 2026-11-10). Both on the day of that fetch and on a later one - a capture recorded the day
// before, as a run the next day finds it: ranked as today, the stray outranked that one. Today's
// real date: the rule reads this machine's clock.
test('a stray dated in the future is not the current capture once its page is recorded, that day or later, so it is fetched once', () => {
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  for (const date of [undefined, yesterday]) {
    const dir = makeProject();
    const url = 'https://x.invalid/b';
    const stray = writeRaw(dir, stubAdapter().runScrape(url), { date: '2099-01-01' });
    let called = 0;
    const run = (options) => collectOne(dir, url, { corpus: readCorpus(dir), runScrape: (u) => { called += 1; return stubAdapter().runScrape(u); }, ...options });
    const first = run({ date });
    assert.equal(first.status, 'collected', first.reason);
    assert.notEqual(first.entry.file, stray.file);
    assert.equal(readCorpus(dir).captures.byUrl.get(url).file, first.entry.file, `the recorded capture is current on reopen (recorded ${date ?? 'today'})`);
    const second = run({});
    assert.equal(second.status, 'cached', `fetched again (recorded ${date ?? 'today'}): ${second.reason}`);
    assert.equal(called, 1);
  }
});

test('a page whose fetch redirected is a cache hit under the URL the plan asked for', () => {
  // The capture records where the bytes came from (the landed URL); the plan keeps naming
  // the URL it asked for. Without the alias the next run missed the cache and paid for the
  // page again as a "first capture" - twice in the ledger and twice in the table (found
  // 2026-10-02, running the kit on MoonAliza: two docs.github.com pages, every run).
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const asked = 'https://x.invalid/old-path';
  const landed = 'https://x.invalid/new-path';
  const redirecting = (url) => ({ ...stubAdapter().runScrape(url), url: landed, cmd: `stub scrape ${url}` });
  const first = collectOne(dir, asked, { runScrape: redirecting, corpus, usedFor: 'U-1' });
  assert.equal(first.status, 'collected');
  assert.equal(first.entry.url, landed, 'the capture records where the bytes came from');

  let called = 0;
  const again = collectOne(dir, asked, { corpus, runScrape: (url) => { called += 1; return redirecting(url); } });
  assert.equal(again.status, 'cached', `the asked-for URL finds the capture its fetch landed on (got ${again.status}: ${again.reason})`);
  assert.equal(called, 0);
  assert.equal(again.spent, 0);
  assert.equal(collectOne(dir, asked, { corpus, dryRun: true }).status, 'cached', 'the dry run agrees, from the in-memory index');

  const fresh = readCorpus(dir);
  assert.equal(fresh.captures.byUrl.get(asked)?.file, first.entry.file, 'the index read from disk carries the alias');
  assert.equal(fresh.captures.byUrl.get(landed)?.file, first.entry.file);
  assert.equal(fresh.ledger.entries.filter((e) => e.op === 'scrape').length, 1, 'one fetch, one ledger entry');
  assert.equal(fresh.evidence.length, 1, 'one fetch, one row');
});

test('a page is a cache hit under any spelling of its URL, from the in-memory index and from disk', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const first = collectOne(dir, 'https://x.invalid/a', { runScrape: stubAdapter().runScrape, corpus });
  assert.equal(first.status, 'collected');
  let called = 0;
  for (const spelling of ['https://x.invalid/a/', 'https://WWW.x.invalid/a', 'http://x.invalid/a#frag']) {
    const again = collectOne(dir, spelling, { corpus, runScrape: (url) => { called += 1; return stubAdapter().runScrape(url); } });
    assert.equal(again.status, 'cached', `${spelling}: ${again.status} (${again.reason})`);
    assert.equal(again.entry?.file, first.entry.file);
  }
  assert.equal(called, 0);
  const fresh = readCorpus(dir);
  assert.equal(cacheDecision(fresh.captures, 'https://x.invalid/a/').hit, true, 'the index read from disk answers by key too');
  assert.equal(cacheDecision(fresh.captures, 'https://x.invalid/b').hit, false, 'another page is still another page');
  assert.equal(cacheDecision(fresh.captures, 'https://x.invalid/a?page=2').hit, false, 'a query string can be a different page');
});

// Found 2026-10-02 (break-test pass 3): a 40 MB answer from the fetch adapter was written as a
// capture, a ledger entry and an evidence row - and the corpus reader then refused the file as
// `capture-too-large` (CAPTURE_MAX_BYTES, 10 MB), blocking the gate on a page the collector
// itself had accepted. A page the reader will never read is not a capture.
test('a page over the capture size limit is a failed fetch, never a capture the reader refuses', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const huge = 'w'.repeat(CAPTURE_MAX_BYTES + 1);
  const outcome = collectOne(dir, 'https://x.invalid/huge', {
    corpus, usedFor: 'U-1',
    runScrape: (url) => ({ ...stubAdapter().runScrape(url), markdown: huge }),
  });
  assert.equal(outcome.status, 'failed', outcome.reason);
  assert.match(outcome.reason, /10 MB/);
  assert.match(outcome.reason, /over the/);
  assert.equal(fs.readdirSync(path.join(dir, PATHS.raw)).filter((f) => f.endsWith('.md')).length, 0, 'no capture written');
  const fresh = readCorpus(dir);
  assert.equal(fresh.ledger.entries.length, 1);
  assert.equal(fresh.ledger.entries[0].op, 'fail');
  assert.equal(fresh.evidence.length, 0, 'no row');
});

// Found 2026-10-02 (break-test pass 3, F6, then profiled): each collectOne re-read EVERY
// capture on disk inside the lock - parsed and MinHash-sketched it - and pushed every entry
// into the in-memory index again. 2000 pages took 585 s, 41% of it sketching pages the run
// had already indexed; the entries array held n(n+1)/2 copies. A refresh reads only what
// the snapshot does not hold, and a capture it holds is remembered once.
test('collecting many pages through one snapshot keeps one index entry per capture, and the refresh reads only new files', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const n = 30;
  for (let i = 0; i < n; i += 1) {
    collectOne(dir, `https://x.invalid/p${i}`, { corpus, runScrape: stubAdapter().runScrape });
  }
  assert.equal(corpus.captures.entries.length, n, 'one entry per capture, however many refreshes ran');
  assert.equal(new Set(corpus.captures.entries.map((e) => e.file)).size, n);
  assert.equal(readCorpus(dir).captures.entries.length, n, 'the disk agrees');
});

test('--force collects again; the cache is a decision, not a law', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus });
  const forced = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus, force: true, date: '2026-12-01' });
  assert.equal(forced.status, 'collected');
});

// Found 2026-10-02 (break-test pass 3, F4): `--force` the same day on a page that came back
// byte-identical reused the capture file (writeRaw never overwrites) and still appended a
// second row citing it - rows=2, ledger=2, captures=1. The second row superseded the first,
// so every unknown citing E-01 then failed evidence-supersession over content that had not
// changed. The fetch is evidence (ledger); a row is a reading, and the reading stands.
test('--force on an unchanged page records the fetch and lets its row stand; a changed page gets a new row', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const first = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus });
  assert.equal(first.row.id, 'E-01');

  const again = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus, force: true });
  assert.equal(again.status, 'collected');
  assert.equal(again.spent, 1, 'the fetch was paid for and is counted');
  assert.equal(again.row.id, 'E-01', 'the standing row is the one reported');
  assert.match(again.reason, /unchanged.*E-01 stands/);
  let fresh = readCorpus(dir);
  assert.equal(fresh.evidence.length, 1, 'one row: the content did not change');
  assert.equal(fresh.ledger.entries.filter((e) => e.op === 'scrape').length, 2, 'two fetches on record');
  assert.equal(fresh.captures.entries.length, 1, 'one capture');
  assert.equal(corpus.evidence.length, 1, 'the in-memory table agrees with the disk');
  // Its Raw cell in any form a reader takes (the phase-2 review of the reader, 2026-12-26, F3).
  const table = resolve(dir, PATHS.evidence);
  const written = readText(table);
  const { raw } = fresh.evidence[0];
  for (const form of [`[capture](${raw})`, `\`${raw}\``, raw.replaceAll('/', String.fromCharCode(92)), '']) {
    writeText(table, written.replace(raw, form));
    const { row } = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus: readCorpus(dir), force: true });
    assert.deepEqual([row.id, readCorpus(dir).evidence.length], ['E-01', 1], form);
  }
  writeText(table, written);

  // The page changed: a new capture beside the first, a new row, and the first is superseded.
  const changed = collectOne(dir, 'https://x.invalid/limits', {
    corpus, force: true,
    runScrape: (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\nUpdated today: the free plan now allows 20.` }),
  });
  assert.equal(changed.status, 'collected');
  assert.equal(changed.row.id, 'E-02');
  assert.match(changed.entry.file, /\.r2\.md$/, 'a changed page is a second capture, never an overwrite');
  fresh = readCorpus(dir);
  assert.equal(fresh.evidence.length, 2);
  assert.equal(fresh.captures.entries.length, 2);
  assert.equal(supersededRows(fresh).get('E-01')?.id, 'E-02', 'the earlier reading is superseded by the later one');
  // A row that names no capture stands for the same page alone.
  writeText(table, written.replace(raw, ''));
  const third = collectOne(dir, 'https://x.invalid/limits', { corpus: readCorpus(dir), force: true, runScrape: (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\nNow 30.` }) });
  assert.equal(third.row.id, 'E-02');
});

// The phase-2 review of the reader, 2026-12-26, F14: any refresh wrote the plan's Type and reason over what somebody had put there.
test('a refresh keeps what somebody wrote in the page\'s row of SOURCES.md, and brings the plan\'s own values up to date', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/limits';
  const cells = () => { const [row] = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows; return [row.Type, row.Title, row.Retrieved, row['Used for']]; };
  const fetchAs = (title, date, type, usedFor) => {
    collectOne(dir, url, { corpus: readCorpus(dir), force: true, date, type, usedFor, runScrape: (u) => ({ ...stubAdapter().runScrape(u), title }) });
    return cells();
  };
  const write = (from, to) => { const text = readText(resolve(dir, PATHS.sources)); assert.ok(text.includes(from), text); writeText(resolve(dir, PATHS.sources), text.replace(from, to)); };
  assert.deepEqual(fetchAs('Limits', '2026-10-01', 'S', 'U-1'), ['S', 'Limits', '2026-10-01', 'U-1']);
  const first = readText(resolve(dir, PATHS.sources));
  assert.deepEqual(fetchAs('Limits 2', '2026-10-02', 'P', 'U-2'), ['P', 'Limits 2', '2026-10-02', 'U-2'], 'the plan changed, and nobody wrote in the row');
  const own = 'U-2: the free tier alone; Anna: a \\| b, the <b>paid</b> figures are old';
  write('| U-2 |', `| ${own} |`);
  write('| P |', '| L |');
  const read = cells().at(-1);
  for (const [date, type, why] of [['2026-10-03', 'P', 'U-2'], ['2026-10-04', 'S', 'U-3'], ['2026-10-05', 'S', '']]) {
    assert.deepEqual(fetchAs('Limits 3', date, type, why), ['L', 'Limits 3', date, read.replace('<b>', '\\<b>').replace('</b>', '\\</b>')], why);
  }
  // Each value the kit writes itself, and an id somebody added to one.
  for (const [was, why, now] of [['U-1, U-4', 'U-5', 'U-5'], ['U-1, U-4', 'U-1', 'U-1, U-4'], ['U-1 request a-1', 'U-1 request b-2', 'U-1 request b-2'], ['phase 0: rate limits', 'U-1', 'U-1'], ['', 'U-1', 'U-1'], ['quota per key', 'U-1', 'U-1']]) {
    writeText(resolve(dir, PATHS.sources), first.replace('| U-1 |', `| ${was} |`));
    writeJson(resolve(dir, PATHS.plan), { topic: 'x', queries: [{ q: 'quota per key' }], urls: [] });
    assert.equal(fetchAs('Limits 4', '2026-10-06', 'S', why).at(-1), now, was);
  }
});

// Found 2026-10-03 (outside audit): the index picked the newest capture of a URL by retrieval
// DATE, and on the same date by the order `listFiles().sort()` happened to give - so twelve
// same-day revisions reopened with `.r9.md` as current (lexically after `.r12.md`), and a page
// re-titled "API v10" reopened under its "API v9" capture (`api-v10` sorts before `api-v9`).
// The collector's own run was right (`rememberCapture` makes the new capture current); the
// disk disagreed with it the moment the corpus was reopened. Same date: the ledger's order
// decides when the reader knows it, then a higher revision of the same name.
test('reopening a corpus keeps the LAST same-day capture current: by revision, and by ledger order', () => {
  const url = 'https://x.invalid/revisions';
  const dir = makeProject();
  for (let n = 1; n <= 12; n += 1) writeRaw(dir, { url, title: 'Limits', markdown: `${PAGE}\n\nrevision ${n}`, statusCode: 200 });
  const reopened = readCorpus(dir);
  assert.equal(reopened.captures.entries.length, 12);
  assert.match(reopened.captures.byUrl.get(url).file, /\.r12\.md$/, `reopened under ${reopened.captures.byUrl.get(url).file}`);
  assert.match(cacheDecision(reopened.captures, url).entry.file, /\.r12\.md$/);

  const other = makeProject();
  const corpus = readCorpus(other);
  const page = 'https://x.invalid/api';
  const titled = (title, body) => (u) => ({ ...stubAdapter().runScrape(u), title, markdown: body });
  const v9 = collectOne(other, page, { runScrape: titled('API v9', PAGE), corpus });
  const v10 = collectOne(other, page, { runScrape: titled('API v10', `${PAGE}\n\nv10`), corpus, force: true });
  assert.notEqual(v9.entry.file, v10.entry.file);
  assert.equal(corpus.captures.byUrl.get(page).file, v10.entry.file, 'the run itself must hold the new capture current');
  const again = readCorpus(other);
  assert.equal(again.captures.byUrl.get(page).file, v10.entry.file, 'reopened, the older title came back as current');
  assert.equal(cacheDecision(again.captures, page).entry.file, v10.entry.file);
});

// Found 2026-10-03 (outside audit, second round): the reopen was fixed and the RUN was not. A
// collector refreshes its snapshot under the lock before each fetch (`refreshCaptures`), and
// that path read the new captures without the ledger's order and remembered each one as
// current in filename order - so a collector whose snapshot predated another writer's twelve
// same-day revisions reported `.r9.md` as its cache hit, and "API v9" over "API v10". One
// ordering rule now, `newer`, with the ledger's rank on both paths.
test('a collector with a stale snapshot sees the LAST capture another writer saved, by revision and by ledger order', () => {
  const url = 'https://x.invalid/stale';
  const dir = makeProject();
  const stale = readCorpus(dir);                       // this collector's snapshot, taken first
  const other = readCorpus(dir);                       // another collector on the same corpus
  for (let n = 1; n <= 12; n += 1) {
    collectOne(dir, url, { corpus: other, force: true, runScrape: (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\nrevision ${n}` }) });
  }
  const seen = collectOne(dir, url, { corpus: stale, runScrape: stubAdapter().runScrape });
  assert.equal(seen.status, 'cached');
  assert.match(seen.entry.file, /\.r12\.md$/, `the stale collector took ${seen.entry.file} as current`);

  const page = 'https://x.invalid/stale-title';
  const dir2 = makeProject();
  const stale2 = readCorpus(dir2);
  const other2 = readCorpus(dir2);
  const titled = (title, body) => (u) => ({ ...stubAdapter().runScrape(u), title, markdown: body });
  collectOne(dir2, page, { corpus: other2, runScrape: titled('API v9', PAGE) });
  const v10 = collectOne(dir2, page, { corpus: other2, force: true, runScrape: titled('API v10', `${PAGE}\n\nv10`) });
  const seen2 = collectOne(dir2, page, { corpus: stale2, runScrape: stubAdapter().runScrape });
  assert.equal(seen2.status, 'cached');
  assert.equal(seen2.entry.file, v10.entry.file, `the stale collector took ${seen2.entry.file} as current`);
});

// Found 2026-10-03 (outside audit, fourth round): two cases where the run and the reopen still
// disagreed. (1) A -> B -> A: the third fetch REUSES the first capture's file (identical bytes
// are never written twice) and records it last in the ledger, so the reopen said A while the
// run - `rememberCapture` returning early for a known file, the refresh skipping known files -
// kept B. (2) A direct capture arriving through the refresh after a redirect alias of the same
// URL was compared by ledger rank and lost; the reopen keeps a direct capture over any alias.
// One rule now, on every path: direct over alias, the fetch that just happened, then rank.
test('refetching earlier content makes its reused capture current again, in the run and for a stale snapshot', () => {
  const url = 'https://x.invalid/aba';
  const dir = makeProject();
  const writer = readCorpus(dir);
  const stale = readCorpus(dir);
  const body = (text) => (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\n${text}` });
  const a1 = collectOne(dir, url, { corpus: writer, runScrape: body('A') });
  const b = collectOne(dir, url, { corpus: writer, force: true, runScrape: body('B') });
  const a2 = collectOne(dir, url, { corpus: writer, force: true, runScrape: body('A') });
  assert.equal(a2.entry.file, a1.entry.file, 'identical bytes reuse the first capture');
  assert.notEqual(b.entry.file, a1.entry.file);
  assert.equal(cacheDecision(writer.captures, url).entry.file, a1.entry.file, `the writing run holds ${cacheDecision(writer.captures, url).entry.file} current`);
  const seen = collectOne(dir, url, { corpus: stale, runScrape: stubAdapter().runScrape });
  assert.equal(seen.status, 'cached');
  assert.equal(seen.entry.file, a1.entry.file, `a stale snapshot refreshed to ${seen.entry.file}`);
  assert.equal(readCorpus(dir).captures.byUrl.get(url).file, a1.entry.file);
});

test('a direct capture stays current over a redirect alias of the same URL, through the refresh as on reopen', () => {
  const asked = 'https://x.invalid/asked';
  const landing = 'https://x.invalid/landing';
  const dir = makeProject();
  const writer = readCorpus(dir);
  const stale = readCorpus(dir);
  // A direct capture of the asked URL, titled to sort LAST; then a fetch of the same URL that
  // redirected, its capture titled to sort FIRST, so the refresh meets the alias before the direct.
  const direct = collectOne(dir, asked, { corpus: writer, runScrape: (u) => ({ ...stubAdapter().runScrape(u), title: 'Z original direct page' }) });
  collectOne(dir, asked, { corpus: writer, force: true, runScrape: (u) => ({ ...stubAdapter().runScrape(u), url: landing, title: 'A redirect landing', markdown: `${PAGE}\n\nlanded`, cmd: `stub scrape ${u}` }) });
  const reopened = readCorpus(dir);
  assert.equal(reopened.captures.byUrl.get(asked).file, direct.entry.file, 'the reopen must keep the direct capture');
  const seen = collectOne(dir, asked, { corpus: stale, runScrape: stubAdapter().runScrape });
  assert.equal(seen.status, 'cached');
  assert.equal(seen.entry.file, direct.entry.file, `the refresh let the alias displace the direct capture: ${seen.entry.file}`);
});

test('a collected page says WHY it was fetched, in words, not as a cache code', () => {
  // Found 2026-09-26 in a live-collection log: "collected https://docs.firecrawl.dev/... -
  // not-collected". The reason was cacheDecision's internal code for "no capture yet",
  // printed verbatim beside the word "collected" - a line that reads as its own contradiction.
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const first = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus });
  assert.equal(first.reason, 'first capture');
  const forced = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus, force: true });
  // The stub page is byte-identical, so the forced fetch is on record and the row stands (2026-10-02).
  assert.equal(forced.reason, 'refreshed: --force; the page is unchanged, so E-01 stands');
  // A stale refresh happens on a later day, so the capture is a new file and the row is new.
  const later = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const stale = collectOne(dir, 'https://x.invalid/limits', {
    runScrape: stubAdapter().runScrape, corpus, refreshDays: 1, date: later, now: new Date(later),
  });
  assert.match(stale.reason, /^refreshed: the last capture was \d+ days old; the page reads as it did in E-01, and E-02 holds it now$/);
  const preview = collectOne(dir, 'https://x.invalid/other', { runScrape: stubAdapter().runScrape, corpus, dryRun: true });
  assert.equal(preview.reason, 'would collect (first capture)');
});

// The benchmark's second pilot (2026-12-29): a session that took up another's work never looked at the pages again, and the run that looks
// said "refreshed: --force" of a changed page as of one whose capture alone was new. Which rows to read again is what the run is made for.
test('a refresh says whether the page changed, since which row, and that a kept capture was not fetched', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const url = 'https://x.invalid/limits';
  const page = (more) => (u) => ({ ...stubAdapter().runScrape(u), markdown: `${PAGE}\n\n${more}` });
  collectOne(dir, url, { runScrape: page('A batch holds 300 events.'), corpus, date: '2026-12-29' });
  const kept = collectOne(dir, url, { runScrape: page('A batch holds 400 events.'), corpus, now: new Date('2026-12-29T12:00:00Z') });
  assert.equal(kept.status, 'cached');
  assert.equal(kept.reason, 'not fetched: the capture of 2026-12-29 is used');
  assert.equal(collectOne(dir, url, { runScrape: page(''), corpus, dryRun: true, now: new Date('2026-12-29T12:00:00Z') }).reason, kept.reason);
  const look = (text, date = '2026-12-29') => collectOne(dir, url, { runScrape: page(text), corpus, force: true, date }).reason;
  assert.equal(look('A batch holds 400 events.'), 'refreshed: --force; the page has changed since E-01: read E-02, and move what cites E-01');
  assert.equal(look('A batch holds 400 events.'), 'refreshed: --force; the page is unchanged, so E-02 stands');
  assert.equal(look('A batch holds 300 events.'), 'refreshed: --force; the page has changed since E-02 and reads as it did in E-01, which stands');
  assert.equal(look('A batch holds 300 events.', '2026-12-31'), 'refreshed: --force; the page reads as it did in E-01, and E-03 holds it now');
  // A capture somebody deleted, and a row, leave nothing to compare with.
  fs.rmSync(resolve(dir, readCorpus(dir).evidence.at(-1).raw));
  assert.equal(look('A batch holds 500 events.', '2027-01-02'), 'refreshed: --force');
  const other = makeProject();
  const bare = readCorpus(other);
  collectOne(other, url, { runScrape: page('one'), corpus: bare, date: '2026-12-29' });
  fs.writeFileSync(resolve(other, PATHS.evidence), readText(resolve(other, PATHS.evidence)).split('\n').filter((line) => !line.startsWith('| E-01')).join('\n'));
  assert.equal(collectOne(other, url, { runScrape: page('two'), corpus: bare, force: true, date: '2026-12-29' }).reason, 'refreshed: --force');
});

test('dry-run says what would happen and writes nothing at all', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  const outcome = collectOne(dir, 'https://x.invalid/limits', { runScrape: stubAdapter().runScrape, corpus, dryRun: true });
  assert.equal(outcome.status, 'skipped');
  assert.equal(readCorpus(dir).captures.entries.length, 0);
  assert.equal(fs.existsSync(resolve(dir, PATHS.ledger)), false);
});

test('bodyHashOf is taken over the exact bytes on disk', () => {
  const dir = makeProject();
  const entry = writeRaw(dir, { url: 'https://x.invalid/p', markdown: PAGE, cmd: '', statusCode: 200 });
  const hash = bodyHashOf(dir, entry.file);
  assert.match(hash, /^[0-9a-f]{64}$/);
  fs.appendFileSync(resolve(dir, entry.file), 'x');
  assert.notEqual(bodyHashOf(dir, entry.file), hash);
});

// --- the run coordinator -----------------------------------------------------------

test('the budget tiers are named and bounded', () => {
  assert.deepEqual(Object.keys(DEPTH_SCRAPES), ['probe', 'quick', 'normal', 'deep']);
  assert.ok(DEPTH_SCRAPES.probe < DEPTH_SCRAPES.quick);
  assert.ok(DEPTH_SCRAPES.normal < DEPTH_SCRAPES.deep);
});

test('readPlan fills every default rather than handing back undefined', () => {
  const dir = makeProject();
  const plan = readPlan(dir);
  assert.equal(plan.depth, 'quick');
  assert.deepEqual(plan.queries, []);
  assert.equal(plan.refreshDays, 30);
});

test('rankCandidate prefers the page that OWNS the fact', () => {
  const prefer = ['docs.example.com'];
  assert.ok(rankCandidate('https://docs.example.com/rate-limits', { prefer }) > rankCandidate('https://blog.other.com/how-to', { prefer }));
  assert.ok(rankCandidate('https://example.com/pricing', { prefer: [] }) > rankCandidate('https://example.com/blog/post', { prefer: [] }));
  assert.ok(rankCandidate('https://example.com/login', { prefer: [] }) < 0);
});

// Found 2026-09-30 (break-test). `why` was spliced into `new RegExp(why.split(/\s+/)
// .slice(0, 2).join('|'), 'i')`, so a reason holding an unbalanced metacharacter threw a raw
// SyntaxError out of an exported ranking function, and a reason of only whitespace built the
// pattern `|` - an empty alternative, which matches every URL - so every candidate silently
// earned the bonus and the ranking became noise. Neither is reachable from the collector
// today (no caller passes `why`), which is exactly why it was still there.
const whyBonus = (url, why) => rankCandidate(url, { why }) - rankCandidate(url);

test('a reason is matched as words, never compiled as a pattern', () => {
  for (const why of ['rate limits (api)', 'a(b', '[x', '*', '\\', '(?:', 'a{2,1}', '(?<n>', '{{', '\\d+']) {
    assert.equal(whyBonus('https://example.com/zebra', why), 0, `${JSON.stringify(why)} must not decide the ranking`);
  }
  assert.equal(whyBonus('https://example.com/pricing', 'pricing tier'), 1, 'a word the URL names still scores');
  assert.equal(whyBonus('https://example.com/tier', 'pricing tier'), 1, 'either of the first two words scores');
});

test('a blank reason scores nothing, rather than scoring everything', () => {
  for (const why of ['', ' ', '   ', '\t\n']) {
    assert.equal(whyBonus('https://example.com/zebra', why), 0, JSON.stringify(why));
  }
});

// ---------------------------------------------------------------- prefer: a path on a shared host
//
// Found 2026-09-26, collect run 36279879229: dispatched with `prefer: github.com` to collect
// actions/upload-artifact's release notes, it captured an unrelated repository's Actions run
// page. On a host that serves everyone, the host is not the owner - every page on GitHub got
// the owner's bonus. The kit's topic signal caught it; the ranking should not have needed to.

const bonus = (url, prefer) => rankCandidate(url, { prefer }) - rankCandidate(url, { prefer: [] });

test('a preference with a path ranks that repository, not the whole shared host', () => {
  const prefer = ['github.com/actions/upload-artifact'];
  assert.equal(bonus('https://github.com/actions/upload-artifact/releases', prefer), 10);
  assert.equal(bonus('https://github.com/actions/upload-artifact', prefer), 10, 'the repository root is the repository');
  assert.equal(bonus('https://github.com/bitnami/support/actions/runs/24548123711', prefer), 0,
    'another repository on the same host was ranked as the owner');
  assert.equal(bonus('https://github.com/actions/upload-artifact-v2/readme', prefer), 0,
    'a path matches at a segment boundary, not as a string prefix');
  assert.equal(bonus('https://gist.github.com/actions/upload-artifact', prefer), 0,
    'a path belongs to one host; it does not extend to subdomains');
});

test('the incident, replayed: the owner is selected over a stranger on the same host', () => {
  const results = [
    { url: 'https://github.com/bitnami/support/actions/runs/24548123711' },
    { url: 'https://github.com/actions/upload-artifact/releases' },
  ];
  const [picked] = selectCandidates(results, { prefer: ['github.com/actions/upload-artifact'], perQuery: 1, seen: new Set() });
  assert.equal(picked.url, 'https://github.com/actions/upload-artifact/releases');
});

test('a preference is read the way people write it: scheme, www, case and a trailing slash are ignored', () => {
  for (const entry of ['https://github.com/actions/upload-artifact/', 'www.github.com/Actions/Upload-Artifact', 'github.com/actions/upload-artifact#readme']) {
    assert.deepEqual(parsePreference(entry), { host: 'github.com', path: '/actions/upload-artifact' }, entry);
  }
  assert.equal(bonus('https://github.com/Actions/Upload-Artifact/releases', ['github.com/actions/upload-artifact']), 10);
  assert.equal(parsePreference('  '), null, 'an empty entry is no preference, not a match-everything');
  assert.equal(parsePreference('/actions/upload-artifact'), null, 'a path with no host is no preference');
});

test('a bare domain still covers the host and its subdomains, exactly as before', () => {
  assert.deepEqual(parsePreference('tavily.com'), { host: 'tavily.com', path: '' });
  assert.equal(bonus('https://docs.tavily.com/api', ['tavily.com']), 10);
  assert.equal(bonus('https://tavily.com/pricing', ['tavily.com']), 10);
  assert.equal(bonus('https://nottavily.com/pricing', ['tavily.com']), 0, 'a suffix is not a subdomain');
});

test('every place that explains `prefer` offers the path form', () => {
  // The fix is invisible unless the person typing the preference knows a path is allowed:
  // each of these told them "domains" and nothing else, which is how github.com got typed.
  const repo = path.resolve(KIT_ROOT, '..');
  const places = {
    'collect.yml prefer input': fs.readFileSync(path.join(repo, '.github', 'workflows', 'collect.yml'), 'utf8')
      .split('\n').find((line) => /^\s+description: .*OWN the fact/.test(line)) ?? '',
    'collect-remote --help': fs.readFileSync(path.join(KIT_ROOT, 'bin', 'collect-remote.mjs'), 'utf8')
      .split('--prefer <')[1]?.split('--query')[0] ?? '',
    'MCP tool schema': fs.readFileSync(path.join(KIT_ROOT, 'lib', 'mcp.mjs'), 'utf8')
      .split('\n').find((line) => /prefer: \{ type: 'string'/.test(line)) ?? '',
  };
  for (const [where, text] of Object.entries(places)) {
    assert.ok(text, `could not find the prefer description in ${where} - this test is vacuous`);
    assert.match(text, /github\.com\/[a-z-]+\/[a-z-]+/, `${where} does not show a path on a shared host`);
  }
});

// ---------------------------------------------------------------- one page, one fetch
//
// Found 2026-09-27, collect run 36283114657: the dispatched URL .../ui-and-api was fetched,
// and then the search returned .../ui-and-api/ and it was fetched again - two credits, one
// page. Plan URLs never entered the "seen" set before searching, and the set compared
// exact strings.

test('urlKey names one page one way', () => {
  assert.equal(urlKey('HTTPS://WWW.Example.com/Path/?q=1#frag'), urlKey('https://example.com/Path?q=1'));
  assert.equal(urlKey('http://example.com/a/'), urlKey('https://example.com/a'), 'http and https serve one page');
  assert.notEqual(urlKey('https://example.com/a?page=2'), urlKey('https://example.com/a'), 'a query string can be a different page');
  assert.notEqual(urlKey('https://example.com/A'), urlKey('https://example.com/a'), 'paths are case-sensitive');
  assert.equal(urlKey('https://example.com/'), urlKey('https://example.com'), 'the root is one page');
});

test('a page given by URL is not fetched again when a search returns its other spelling', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10,
    prefer: ['x.example'],
    urls: [{ url: 'https://x.example/page', why: 'U-1', type: 'S' }],
    queries: [{ q: 'the page', why: 'U-1' }],
  });
  // The variant outranks the other result on its own (the prefer bonus), so only the
  // dedupe can stop it being chosen.
  const adapter = stubAdapter({ results: [{ url: 'https://x.example/page/' }, { url: 'https://y.example/other' }] });
  const run = runResearch(dir, { adapter });
  const urls = readCorpus(dir).evidence.map((row) => row.url);
  assert.deepEqual(urls.sort(), ['https://x.example/page', 'https://y.example/other']);
  assert.equal(run.spent, 2, 'one page was paid for twice');
});

// Found 2026-10-02 (break-test pass 3): a plan naming one page in four spellings - with and
// without `www.`, a trailing slash, a fragment - fetched it four times, four ledger entries
// and four rows. The same-page rule already stopped a SEARCH result from re-fetching a plan
// URL; it never compared the plan's own URLs with each other, and the cache looked a URL up
// by its exact spelling.
test('a plan naming one page in several spellings fetches it once, and the other spellings say so', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.example/page', 'https://www.x.example/page/', { url: 'https://x.example/page#top', why: 'U-2' }, 'https://x.example/other'],
  });
  const run = runResearch(dir, { adapter: stubAdapter() });
  assert.equal(run.spent, 2, `one page was paid for ${run.spent - 1} times (results: ${run.results.map((r) => `${r.url}=${r.status}`).join(', ')})`);
  assert.deepEqual(readCorpus(dir).evidence.map((row) => row.url).sort(), ['https://x.example/other', 'https://x.example/page']);
  const same = run.results.filter((r) => r.status === 'skipped' && /same page/.test(r.reason));
  assert.deepEqual(same.map((r) => r.url), ['https://www.x.example/page/', 'https://x.example/page#top'], 'each other spelling is named, not dropped');
  assert.match(same[0].reason, /https:\/\/x\.example\/page/, 'the reason names the spelling that was fetched');

  // The next run names the page in a new spelling: a cache hit, nothing spent.
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [],
    urls: ['http://www.x.example/page/'],
  });
  const again = runResearch(dir, { adapter: stubAdapter() });
  assert.equal(again.spent, 0, 'a page in the corpus under another spelling is a cache hit');
  assert.equal(again.results[0].status, 'cached');
});

// Independent audit 2026-11-04, FP-019 (E-5), through the run coordinator: its budget and a
// search's choice ask the same cache, so a capture no ledger entry recorded cost no budget slot
// and was never fetched, and a search holding it as captured never picked it. The coordinator
// asks with the record the run read (ADR-0240).
test('a run takes a stray\'s page for the fetch it is: a plan URL takes a budget slot, and a search picks it', () => {
  const dir = makeProject();
  collectOne(dir, 'https://x.example/a', { corpus: readCorpus(dir), runScrape: stubAdapter().runScrape, date: STRAY_DAY, now: STRAY_NOW });
  const stray = writeRaw(dir, stubAdapter().runScrape('https://x.example/stray'), { date: STRAY_DAY });
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 1, prefer: [], queries: [],
    urls: ['https://x.example/stray', 'https://x.example/new'],
  });
  const preview = runResearch(dir, { adapter: stubAdapter(), dryRun: true, date: STRAY_DAY, now: STRAY_NOW });
  assert.deepEqual(preview.results.map((r) => [r.url, r.status]), [['https://x.example/stray', 'skipped'], ['https://x.example/new', 'skipped']]);
  assert.equal(preview.results[0].reason, `would collect (refreshed: no ledger entry records the last capture, ${stray.file})`);
  assert.match(preview.results[1].reason, /budget exhausted/, 'the stray took no budget slot');
  const run = runResearch(dir, { adapter: stubAdapter(), date: STRAY_DAY, now: STRAY_NOW });
  assert.deepEqual(run.results.map((r) => [r.url, r.status]), [['https://x.example/stray', 'collected'], ['https://x.example/new', 'skipped']]);
  assert.equal(readCorpus(dir).ledger.entries.at(-1).raw, stray.file, 'the page is recorded under the stray\'s own name');

  const searched = makeProject();
  collectOne(searched, 'https://x.example/a', { corpus: readCorpus(searched), runScrape: stubAdapter().runScrape, date: STRAY_DAY, now: STRAY_NOW });
  const found = 'https://docs.example.com/free-plan-limits';
  const held = writeRaw(searched, stubAdapter().runScrape(found), { date: STRAY_DAY });
  writeJson(resolve(searched, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], urls: [],
    queries: [{ q: 'free plan limits', why: 'context' }],
  });
  const search = runResearch(searched, { adapter: stubAdapter({ results: [{ url: found, title: 'Free plan limits' }] }), date: STRAY_DAY, now: STRAY_NOW });
  assert.deepEqual(search.results.map((r) => [r.url, r.status]), [[found, 'collected']], 'the search held a stray as captured');
  assert.equal(readCorpus(searched).ledger.entries.at(-1).raw, held.file);
});

// Independent audit 2026-11-04, FP-019 (E-5), the side effect it named for its own remedy: a corpus
// whose ledger was lost must not be fetched again page by page. A guard (ADR-0240): a row citing a
// capture puts it on record though the ledger lost its entry - which handoff names, with its remedy
// (restore the ledger, or re-collect with --force) - so the cache keeps it. A rule asking the
// ledger alone, once it is present and not empty, fetched every such page again as soon as one new
// fetch had started a ledger.
test('a corpus whose ledger was lost does not fetch its cited pages again once a new fetch starts a ledger', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  for (const page of ['a', 'b']) collectOne(dir, `https://x.example/${page}`, { corpus, runScrape: stubAdapter().runScrape, date: STRAY_DAY, now: STRAY_NOW });
  fs.rmSync(resolve(dir, PATHS.ledger));
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.example/new', 'https://x.example/a', 'https://x.example/b'],
  });
  const run = runResearch(dir, { adapter: stubAdapter(), date: STRAY_DAY, now: STRAY_NOW });
  assert.deepEqual(run.results.map((r) => [r.url, r.status]),
    [['https://x.example/new', 'collected'], ['https://x.example/a', 'cached'], ['https://x.example/b', 'cached']]);
  assert.equal(runResearch(dir, { adapter: stubAdapter(), date: STRAY_DAY, now: STRAY_NOW }).spent, 0, 'the next run fetched a lost ledger\'s pages again');
});

// Found 2026-10-02 running the kit five times over MoonAliza's seven finished projects: one
// plan carries a query whose `why` names U-01 and U-04, both CLOSED, and every real run would
// pay that search again (about 2 credits) and fetch up to perQuery pages nobody asked for.
// Credits already spent are not spent again (the resume rule); a search for an answered
// question is spent again on every run. `--force` means "spend again", for searches too.
function contractWith(dir, status) {
  writeText(resolve(dir, PATHS.discovery), [
    '# Discovery Contract - Fixture topic', '', '## Build intent', '', 'A fixture.', '', '## Unknowns', '',
    `| ${HEADERS.unknowns.join(' | ')} |`, `|${HEADERS.unknowns.map(() => '---').join('|')}|`,
    `| U-1 | What does the free tier allow? | Sets the budget | ${status} | ${status === 'CLOSED' ? 'E-01' : 'day one: ask'} |`,
    `| U-2 | What is the rate limit? | Sets the cadence | OPEN | |`, '',
  ].join('\n'));
}

test('a search whose unknowns are all CLOSED is not run again; --force runs it; an open unknown still searches', () => {
  const plan = (why) => ({
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, urls: [],
    queries: [{ q: 'free tier', why }],
  });
  const searching = () => {
    let searches = 0;
    const adapter = stubAdapter({ results: [{ url: 'https://docs.example.com/free-tier' }] });
    const counted = { ...adapter, search: (q) => { searches += 1; return adapter.search(q); } };
    return { counted, count: () => searches };
  };

  const dir = makeProject();
  contractWith(dir, 'CLOSED');
  writeJson(resolve(dir, PATHS.plan), plan('U-1: the tier page'));
  const { counted, count } = searching();
  const run = runResearch(dir, { adapter: counted });
  assert.equal(count(), 0, 'a search for a closed unknown was paid for again');
  assert.equal(run.spent, 0);
  assert.equal(readCorpus(dir).evidence.length, 0, 'no page was fetched for it either');
  const note = run.discovered.find((d) => d.query === 'free tier');
  assert.match(String(note?.note), /U-1 is closed/i, 'the skipped search is named in the results');
  assert.match(String(note?.note), /--force/, 'and the way to run it anyway');

  const preview = runResearch(dir, { adapter: counted, dryRun: true });
  assert.equal(preview.wouldSearch, 0, 'the dry run previews the same skip');
  assert.match(String(preview.discovered.find((d) => d.query === 'free tier')?.note), /U-1 is closed/i);

  const forced = runResearch(dir, { adapter: counted, force: true });
  assert.equal(count(), 1, '--force spends again, for a search as for a page');
  assert.equal(forced.spent, 1);

  const open = makeProject();
  contractWith(open, 'CLOSED');
  writeJson(resolve(open, PATHS.plan), plan('U-1, U-2: both'));
  const second = searching();
  runResearch(open, { adapter: second.counted });
  assert.equal(second.count(), 1, 'one cited unknown still open: the search runs');

  const untagged = makeProject();
  contractWith(untagged, 'CLOSED');
  writeJson(resolve(untagged, PATHS.plan), plan('context, no unknown named'));
  const third = searching();
  runResearch(untagged, { adapter: third.counted });
  assert.equal(third.count(), 1, 'a query that names no unknown runs as before');
});

// #300: URLs were queued once per page; a query written twice was searched once per copy, and
// on a metered provider each copy is a paid call that buys results the first already returned.
test('the same query written twice, in any case, is searched once and the copy says so', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], urls: [],
    queries: ['same question', 'same question', { q: ' Same Question ' }],
  });
  let searches = 0;
  const base = stubAdapter({ results: [{ url: 'https://docs.example.com/same-question' }] });
  const adapter = { ...base, search: (q) => { searches += 1; return base.search(q); } };
  const lines = [];
  const preview = runResearch(dir, { adapter, dryRun: true, log: (line) => lines.push(line) });
  assert.equal(preview.wouldSearch, 1, lines.join('\n'));
  assert.ok(lines.includes('  skipped   search "same question" - same query as "same question", searched once'), lines.join('\n'));
  assert.ok(lines.includes('  skipped   search " Same Question " - same query as "same question", searched once'), lines.join('\n'));
  assert.match(String(preview.discovered[2]?.note), /^not run - same query as "same question", searched once$/);

  runResearch(dir, { adapter });
  assert.equal(searches, 1, 'a copy of the query was paid for again');
});

// Review of the first #300 fix: merging the copies into ONE selection of perQuery pages lost
// what searching each copy had given - a page of its own, ranked by its own prefer, used for
// its own unknown. The one answer is now ranked once per copy.
test('two entries sharing a query search once, and each still takes its own page for its own unknown', () => {
  const results = ['https://docs.alpha.com/free-tier-limits', 'https://blog.other.com/free-tier-limits',
    'https://github.com/beta/free-tier-limits', 'https://news.x.com/free-tier-limits'].map((url) => ({ url, title: 'free tier limits' }));
  const collect = (perQuery, queries) => {
    const dir = makeProject();
    writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery, maxScrapes: 10, prefer: [], urls: [], queries });
    let searches = 0;
    const base = stubAdapter({ results });
    const run = runResearch(dir, { adapter: { ...base, search: (q) => { searches += 1; return base.search(q); } } });
    return { searches, collected: run.results.filter((r) => r.status === 'collected') };
  };
  const preferred = collect(1, [
    { q: 'free tier limits', why: 'U-1', prefer: ['docs.alpha.com'] },
    { q: 'Free tier limits', why: 'U-2', prefer: ['github.com/beta'] },
  ]);
  assert.equal(preferred.searches, 1, 'the copy was searched again');
  assert.deepEqual(preferred.collected.map((r) => [r.url, r.usedFor]), [
    ['https://docs.alpha.com/free-tier-limits', 'U-1'],
    ['https://github.com/beta/free-tier-limits', 'U-2'],
  ]);
  const plain = collect(2, [{ q: 'free tier limits', why: 'U-1' }, { q: 'free tier limits', why: 'U-2' }]);
  assert.equal(plain.searches, 1);
  assert.equal(plain.collected.length, 4, 'each copy keeps its own perQuery pages');
});

// Review of the first #300 fix: the query was marked searched before the closed-unknown skip,
// so a copy naming no unknown never ran when the first copy's unknown was closed.
test('a copy whose unknown is closed does not stand in for a copy that still needs the search', () => {
  const dir = makeProject();
  contractWith(dir, 'CLOSED');
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, urls: [],
    queries: [{ q: 'free tier limits', why: 'U-1' }, 'Free tier limits'],
  });
  let searches = 0;
  const base = stubAdapter({ results: [] });
  const lines = [];
  runResearch(dir, { adapter: { ...base, search: (q) => { searches += 1; return base.search(q); } }, log: (line) => lines.push(line) });
  assert.equal(searches, 1, lines.join('\n'));
  assert.ok(!lines.some((line) => /searched once/.test(line)), lines.join('\n'));
});

// #291 and #308: what planProblems refuses before anything is spent, and what it only says.
test('a plan url typed outside P, S and L, or for an undeclared unknown, is a problem before the run', () => {
  const unknowns = ['U-1', 'U-2', 'U-3'];
  const plan = (url, query = { q: 'ok', why: 'U-1' }) => ({ topic: 'probe', queries: [query], urls: [url] });
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'U-2', type: 'P' }), { unknowns }), []);
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'U-2: the pricing page', type: 'S' }), { unknowns }), []);
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', type: 'Z' }), { unknowns }),
    ['urls[0] has source type "Z" - expected P, S, or L']);
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'U-99', type: 'P' }), { unknowns }),
    ['urls[0] is for "U-99", which research/DISCOVERY.md does not declare']);
  assert.deepEqual(planProblems(plan('https://x.invalid/a', { q: 'ok', why: 'U-1, U-7' }), { unknowns }),
    ['queries[0] is for "U-7", which research/DISCOVERY.md does not declare']);
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'u-2' }), { unknowns }), [], 'an id is read in any case, as the gate reads it');
  // A type is read as the gate reads a row's - trimmed, any case - and a blank one is absent.
  for (const type of ['p', ' S ', 'l', '', null]) {
    assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'U-1', type }), { unknowns }), [], `type ${JSON.stringify(type)}`);
  }
  assert.deepEqual(planProblems(plan({ url: 'https://x.invalid/a', why: 'U-99' })), [], 'no contract to judge against: why is not judged');

  // A missing why, or one naming no unknown, is said - never refused.
  const unnamed = { topic: 'probe', queries: ['bare', { q: 'context only', why: 'background reading' }], urls: [{ url: 'https://x.invalid/a' }] };
  assert.deepEqual(planProblems(unnamed, { unknowns }), []);
  assert.deepEqual(planWarnings(unnamed), [
    'queries[0] names no unknown - the row will not support any closure',
    'queries[1] names no unknown - the row will not support any closure',
    'urls[0] names no unknown - the row will not support any closure',
  ]);
  assert.deepEqual(planWarnings(plan({ url: 'https://x.invalid/a', why: 'U-2' })), []);
});

test('a plan url carrying a user name or password is refused, and the problem never repeats the secret', () => {
  for (const url of ['https://user:hunter2@x.invalid/secret', 'https://hunter2@x.invalid/secret', 'https://:hunter2@x.invalid/secret']) {
    const problems = planProblems({ topic: 'probe', urls: [{ url, why: 'U-1' }] });
    assert.equal(problems.length, 1, `${url}: ${problems.join('; ')}`);
    assert.match(problems[0], /^urls\[0\] carries credentials \(…@x\.invalid\) - the ledger records every URL and command verbatim/);
    assert.doesNotMatch(problems[0], /hunter2/, 'the refusal printed the credential');
  }
  // A URL that does not parse is repeated in its problem - with what precedes its `@` masked.
  const unparsed = planProblems({ topic: 'probe', urls: ['https://user:hunter2@a.example:99999/x'] });
  assert.deepEqual(unparsed, ['urls[0] is not an http(s) URL: https://…@a.example:99999/x']);
  assert.ok(!isWebUrl('https://user:pass@docs.example.com/a'), 'a search result with userinfo is not a page to fetch');
  assert.deepEqual(selectCandidates([{ url: 'https://user:pass@docs.example.com/a' }, { url: 'https://docs.example.com/b' }], { perQuery: 3 })
    .map((c) => c.url), ['https://docs.example.com/b']);
});

// Fable's review, 2026-12-24, F-62 (ADR-0306): a query went to a provider with the key in it, an address to the fetch route and into the
// ledger, which is never edited, and a `why` into SOURCES.md. The plan is refused as a whole, and its other problems, which quote it, wait.
test('a plan that holds a key this machine holds is refused by each place, before any other problem, and never quoted', () => {
  const key = ['held', 'by', 'this', 'machine', '0123456789'].join('');
  const held = [{ name: 'FIRECRAWL_API_KEY', value: key }];
  const problems = planProblems({ topic: `limits of ${key}`, depth: key, queries: ['ok', { q: `why does ${key} fail` }, { query: key }],
    urls: [`https://x.invalid/?k=${key}`, { url: 'https://x.invalid/a', why: `U-1 ${key}` }, { url: 'ftp://x.invalid/b' }], [key]: 1 }, { held });
  assert.deepEqual(problems.map((problem) => problem.split(' holds the value of FIRECRAWL_API_KEY, a key this machine holds: nothing is sent.')[0]),
    ['topic', 'depth', 'queries[1]', 'queries[2]', 'urls[0]', 'urls[1]', '[FIRECRAWL_API_KEY withheld]']);
  assert.ok(!problems.join().includes(key), 'a problem quoted the key');
  assert.deepEqual(planProblems({ topic: 'limits', queries: ['held by this machine'], urls: ['https://x.invalid/a'] }, { held }), []);

  // A run whose plan nobody judged is held by the session: nothing is sent, and what the run says, returns and writes has no key.
  const dir = makeProject();
  const lines = [];
  const was = process.env.SERPAPI_API_KEY;
  process.env.SERPAPI_API_KEY = key;
  try {
    const adapter = { ...stubAdapter(), search: () => assert.fail('the text was sent') };
    const run = runResearch(dir, { adapter, plan: { topic: 'Fixture', depth: 'probe', refreshDays: 30, limit: 4, perQuery: 1, maxScrapes: 2, prefer: [], urls: [], queries: [`why does ${key} fail`] }, log: (line) => lines.push(line) });
    const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));
    assert.ok(!JSON.stringify([run, lines, files]).includes(key), 'the run kept the key');
    assert.ok(lines.some((line) => line.startsWith('  search refused: why does [SERPAPI_API_KEY withheld] fail - ')), lines.join('\n'));
  } finally { if (was === undefined) delete process.env.SERPAPI_API_KEY; else process.env.SERPAPI_API_KEY = was; }
});

test('the contract\'s unknown ids are read from DISCOVERY.md alone, and none declared is nothing to judge', () => {
  const dir = makeProject();
  assert.equal(contractUnknownIds(dir), null, 'no contract');
  contractWith(dir, 'OPEN');
  assert.deepEqual(contractUnknownIds(dir), ['U-1', 'U-2']);
});

// Review of #291: the browser-transport project's plan named U-04, which its contract never
// declared, and `research --dry-run` there began to refuse. Every plan in this repository is
// held to the rule it now enforces, against its own contract.
test('every plan in this repository passes planProblems against its own contract', () => {
  const repo = path.resolve(KIT_ROOT, '..');
  const decisions = path.join(repo, 'docs', 'decisions');
  const projects = [repo, ...(fs.existsSync(decisions) ? fs.readdirSync(decisions).map((d) => path.join(decisions, d)) : [])]
    .filter((d) => fs.existsSync(path.join(d, PATHS.plan)));
  const problems = projects.flatMap((d) => planProblems(JSON.parse(fs.readFileSync(path.join(d, PATHS.plan), 'utf8')), { unknowns: contractUnknownIds(d) })
    .map((p) => `${path.relative(repo, d) || '.'}: ${p}`));
  assert.deepEqual(problems, []);
});

test('two queries that find the same page each still contribute a page of their own', () => {
  // The single-provider path queued its picks without recording them, so the second query
  // took the same top result again - collected once, "cached" once - and its own next-best
  // page was never fetched.
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, urls: [],
    queries: [{ q: 'first', why: 'U-1' }, { q: 'second', why: 'U-2' }],
  });
  const adapter = stubAdapter({ results: [{ url: 'https://docs.example.com/shared' }, { url: 'https://docs.example.com/other' }] });
  runResearch(dir, { adapter });
  assert.deepEqual(readCorpus(dir).evidence.map((row) => row.url).sort(),
    ['https://docs.example.com/other', 'https://docs.example.com/shared']);
});

test('a page already in the corpus is not re-offered in another spelling, nor twice in one list', () => {
  const seen = new Set([urlKey('https://x.example/page')]);
  const picked = selectCandidates([
    { url: 'https://www.x.example/page/#top' },
    { url: 'https://z.example/p' },
    { url: 'https://z.example/p/' },
  ], { perQuery: 3, seen });
  assert.deepEqual(picked.map((c) => c.url), ['https://z.example/p']);
});

test('selectCandidates keeps the best per query and never re-offers what is collected', () => {
  const seen = new Set(['https://docs.example.com/a']);
  const picked = selectCandidates([
    { url: 'https://docs.example.com/a' },
    { url: 'https://docs.example.com/pricing' },
    { url: 'https://blog.other.com/x' },
  ], { prefer: ['docs.example.com'], perQuery: 1, seen });
  assert.deepEqual(picked.map((r) => r.url), ['https://docs.example.com/pricing']);
});

test('a run collects the plan\'s urls and stops at the budget', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'probe', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [],
    queries: [],
    urls: ['https://x.invalid/a', 'https://x.invalid/b', 'https://x.invalid/c'],
  });

  const run = runResearch(dir, { adapter: stubAdapter() });
  assert.equal(run.budget, DEPTH_SCRAPES.probe);
  assert.equal(run.spent, DEPTH_SCRAPES.probe);
  assert.ok(run.results.some((r) => r.status === 'skipped' && /budget exhausted/.test(r.reason)),
    'the third URL is named, not silently dropped');
});

// Fable's review, 2026-12-24, F-37 (ADR-0304): depth and maxScrapes bound the pages alone, and every query of a plan was searched - 100 at depth probe,
// each asking for as many results as the plan said - with nothing said before the first.
test('a run asks no more searches than maxSearches allows, says how many before the first, and names the rest', () => {
  const queries = Array.from({ length: 100 }, (_, i) => `question ${i}`);
  const go = (plan, options = {}) => {
    const dir = makeProject();
    const lines = [];
    const asked = [];
    let saidFirst = '';
    const adapter = { ...stubAdapter(), name: 'firecrawl-cli', search: (query) => { saidFirst ||= lines.at(-1); asked.push(query); return { ok: true, query, results: [] }; } };
    const run = runResearch(dir, { adapter, plan: { topic: 'Fixture', depth: 'probe', refreshDays: 30, limit: 24, perQuery: 1, maxScrapes: 10, prefer: [], urls: [], ...plan }, log: (line) => lines.push(line), ...options });
    return { run, asked, saidFirst };
  };
  const plain = go({ queries });
  assert.deepEqual(plain.asked, queries.slice(0, 20));
  assert.equal(plain.saidFirst, '  searches   up to 20 on firecrawl-cli, at up to 6 Firecrawl credits each');
  assert.deepEqual([plain.run.overSearches, plain.run.rest.searches, plain.run.rest.queries], [80, 80, queries.slice(20)]);
  assert.match(plain.run.discovered[20].note, /^not run - search cap reached \(maxSearches 20\)$/);

  // A question written twice is asked once, and takes one place; a dry run is bound by the cap and prices nothing it does not ask.
  const twice = ['a', 'A', 'b', 'c', 'd'];
  assert.deepEqual(go({ queries: twice, maxSearches: 3 }).asked, ['a', 'b', 'c']);
  const dry = go({ queries: twice, maxSearches: 3 }, { dryRun: true });
  assert.deepEqual([dry.asked, dry.run.wouldSearch, dry.run.overSearches], [[], 3, 1]);

  assert.deepEqual(planProblems({ queries, limit: 100, maxSearches: 50 }), []);
  assert.deepEqual(planProblems({ queries, limit: 101, maxSearches: 51 }), ['limit must be a whole number from 1 to 100, not 101', 'maxSearches must be a whole number from 1 to 50, not 51']);
});

// Found 2026-09-27 reading the merge in runResearch: a per-query `prefer` written as a
// string was spread into single characters ("d", "o", "c", ...) and matched nothing, and a
// top-level `prefer` written as a string was dropped by readPlan. Both silently: the run
// looked like it had a preference and ranked as if it had none.

const preferRun = (plan) => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, urls: [], ...plan,
  });
  // The competitor outranks the owner on its own (+8 for a docs/pricing path); only a
  // preference that actually works (+10) puts the owner first. The first version used a
  // blog as the competitor, which lost on its own penalty - and the test passed on the
  // broken code.
  const adapter = stubAdapter({
    results: [
      { url: 'https://other.com/docs/pricing', title: 'Other' },
      { url: 'https://owner.example.com/facts', title: 'Facts' },
    ],
  });
  runResearch(dir, { adapter });
  return readCorpus(dir).evidence.map((row) => row.url);
};

test('the prefer fixture is not vacuous: with no preference, the competitor wins', () => {
  assert.deepEqual(preferRun({ queries: [{ q: 'facts', why: 'U-1' }] }), ['https://other.com/docs/pricing']);
});

test('a per-query prefer written as a string is a preference, not a list of letters', () => {
  assert.deepEqual(preferRun({ queries: [{ q: 'facts', why: 'U-1', prefer: 'owner.example.com' }] }),
    ['https://owner.example.com/facts']);
});

test('a top-level prefer written as a string is kept, split the way the workflow input is', () => {
  assert.deepEqual(preferRun({ prefer: 'owner.example.com', queries: [{ q: 'facts', why: 'U-1' }] }),
    ['https://owner.example.com/facts']);
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), { prefer: 'docs.x.com, github.com/actions/upload-artifact  other.org' });
  assert.deepEqual(readPlan(dir).prefer, ['docs.x.com', 'github.com/actions/upload-artifact', 'other.org']);
});

test('a run fans a query out through the adapter and collects what it selects', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 2, maxScrapes: 10,
    prefer: ['docs.example.com'],
    queries: [{ q: 'example rate limits', why: 'U-1' }],
    urls: [],
  });
  const adapter = stubAdapter({
    results: [
      { url: 'https://docs.example.com/rate-limits', title: 'Limits' },
      { url: 'https://blog.other.com/opinion', title: 'Opinion' },
      { url: 'https://docs.example.com/pricing', title: 'Pricing' },
    ],
  });

  const run = runResearch(dir, { adapter });
  assert.equal(run.spent, 2, 'perQuery caps what one query may cost');
  const urls = readCorpus(dir).evidence.map((row) => row.url).sort();
  assert.deepEqual(urls, ['https://docs.example.com/pricing', 'https://docs.example.com/rate-limits']);
});

test('a dry run spends nothing and does not even search', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 2, maxScrapes: 10, prefer: [],
    queries: ['anything'], urls: ['https://x.invalid/a'],
  });
  let searched = 0;
  const adapter = { ...stubAdapter(), search: (q) => { searched += 1; return { ok: true, query: q, results: [] }; } };

  const run = runResearch(dir, { adapter, dryRun: true });
  assert.equal(run.spent, 0);
  assert.equal(searched, 0, 'a search costs credits too');
  assert.equal(readCorpus(dir).captures.entries.length, 0);
});

test('a failed search is logged to the failures file and does not stop the run', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 2, maxScrapes: 10, prefer: [],
    queries: ['anything'], urls: ['https://x.invalid/a'],
  });
  const adapter = { ...stubAdapter(), search: () => ({ ok: false, error: 'HTTP 402', results: [] }) };

  const run = runResearch(dir, { adapter });
  assert.equal(run.spent, 1, 'the plan URL is still collected');
  assert.match(readText(resolve(dir, PATHS.failures)), /HTTP 402/);
});

test('usage is written after a run that spent, and read back as a summary', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), { topic: 'x', depth: 'quick', urls: ['https://x.invalid/a'], queries: [] });
  runResearch(dir, { adapter: stubAdapter() });
  assert.match(readText(resolve(dir, PATHS.usage)), /"spent":1/);

  const usage = usageSummary(dir);
  assert.equal(usage.captures, 1);
  assert.equal(usage.scrapes, 1);
  assert.equal(usage.evidence, 1);
});

// ---------------------------------------------------------------- rate limits

test('rateLimitWaitMs reads the vendor number, and refuses to invent one', () => {
  // The real error text, verbatim from run 35715485734.
  const real = 'Rate limit exceeded. Consumed (req/min): 11, Remaining (req/min): 0. '
    + 'Upgrade your plan at https://firecrawl.dev/pricing for increased rate limits or '
    + 'please retry after 13s, resets at Tue Sep 22 2026 10:21:38 GMT+0000';
  assert.equal(rateLimitWaitMs(real), 14_000, 'the stated 13s plus a second of margin');

  // A rate limit with no stated delay still waits; one minute clears a per-minute window.
  assert.equal(rateLimitWaitMs('Rate limit exceeded'), 60_000);

  // Everything that is NOT a rate limit must return null, so ordinary failures are not
  // retried. A 404 does not become a 404 if you wait.
  assert.equal(rateLimitWaitMs('404 not found'), null);
  assert.equal(rateLimitWaitMs(''), null);
  assert.equal(rateLimitWaitMs(undefined), null);
});

test('collectOne retries a rate limit and keeps the page it eventually gets', () => {
  // Six of eight fetches were lost this way on 2026-09-22, reported as plain failures.
  const dir = makeProject();
  let calls = 0;
  const outcome = collectOne(dir, 'https://example.invalid/limited', {
    corpus: readCorpus(dir),
    runScrape: () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, url: 'https://example.invalid/limited', error: 'Rate limit exceeded. please retry after 0s, resets at now' };
      }
      return { ok: true, url: 'https://example.invalid/limited', title: 'Limited', markdown: `# Limited\n\n${'body text here. '.repeat(40)}`, statusCode: 200, transport: 'stub', completeness: 'full' };
    },
  });

  assert.equal(calls, 2, 'the rate limit must be retried, not reported');
  assert.equal(outcome.status, 'collected');
  assert.equal(outcome.waits, 1, 'the wait is counted so a slow run explains itself');
});

test('collectOne does NOT retry an ordinary failure', () => {
  // The other half. Retrying a 404 spends budget to be told the same thing again.
  const dir = makeProject();
  let calls = 0;
  const outcome = collectOne(dir, 'https://example.invalid/gone', {
    corpus: readCorpus(dir),
    runScrape: () => { calls += 1; return { ok: false, url: 'https://example.invalid/gone', error: '404 not found' }; },
  });

  assert.equal(calls, 1, 'a non-rate-limit failure must be reported immediately');
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.waits, 0);
});

test('collectOne gives up after a bounded number of rate-limit retries', () => {
  // A vendor that keeps refusing is a different problem from a busy minute, and the
  // retry runs inside the collector lock - forever here would be forever for everyone.
  const dir = makeProject();
  let calls = 0;
  const outcome = collectOne(dir, 'https://example.invalid/always', {
    corpus: readCorpus(dir),
    maxRateLimitRetries: 2,
    runScrape: () => { calls += 1; return { ok: false, url: 'https://example.invalid/always', error: 'Rate limit exceeded. please retry after 0s' }; },
  });

  assert.equal(calls, 3, 'the first attempt plus two retries');
  assert.equal(outcome.status, 'failed');
  assert.match(outcome.reason, /Rate limit exceeded/);
});

// #313 (2026-10-11): on the keyless route a 429 was a plain failure - the wait loop read only
// Firecrawl's error text, and the server's Retry-After was read nowhere - so a one-second
// window lost the page, a ledger entry and a --force. The transport hands the server's number
// over as `retryAfterMs`, and the loop asks for it first.
test('collectOne waits the retryAfterMs a transport read from the server, and keeps the page', () => {
  const dir = makeProject();
  let calls = 0;
  const slept = [];
  const url = 'https://example.invalid/429once';
  const outcome = collectOne(dir, url, {
    corpus: readCorpus(dir),
    sleep: (ms) => slept.push(ms),
    runScrape: () => {
      calls += 1;
      if (calls === 1) return { ok: false, url, statusCode: 429, retryAfterMs: 1000, error: 'HTTP 429 - rate limited, the server asks for a retry after 1s', transport: 'http-keyless' };
      return { ok: true, url, title: 'Once', markdown: `# Once\n\n${'body text here. '.repeat(40)}`, statusCode: 200, transport: 'http-keyless', completeness: 'full' };
    },
  });
  assert.equal(calls, 2, 'the 429 must be retried, not recorded');
  assert.equal(outcome.status, 'collected', JSON.stringify(outcome));
  assert.deepEqual(slept, [1000], 'the server\'s own number, through the sleep seam');
  assert.deepEqual(readCorpus(dir).ledger.entries.map((e) => e.op), ['scrape'], 'no fail entry for a wait');

  // A server that asked for longer than the cap is waited for once, at the cap, then recorded.
  const capped = makeProject();
  let tries = 0;
  const waited = [];
  const refused = collectOne(capped, 'https://example.invalid/503retry', {
    corpus: readCorpus(capped),
    sleep: (ms) => waited.push(ms),
    runScrape: (u) => { tries += 1; return { ok: false, url: u, statusCode: 503, retryAfterMs: 60_000, retryAfterCapped: true, error: 'HTTP 503 - the server asks for a retry after 3600s' }; },
  });
  assert.equal(refused.status, 'failed');
  assert.equal(tries, 2, 'one wait at the cap, one more try, and no second wait');
  assert.deepEqual(waited, [60_000]);
});

// ---------------------------------------------------------------- topic match

test('topicMatch separates the off-topic collection from the on-topic one', () => {
  // The real pair, from the same query on 2026-09-22: SerpApi returned eight pages about US
  // financial regulation, Firecrawl returned eight about the EU Deforestation Regulation.
  // The off-topic corpus passed every structural check in this kit.
  const topic = 'EU Deforestation Regulation 2023/1115 application date large operators SMEs current after delay';

  const offTopic = [
    'Regulation D exempt offerings for small businesses. The application date for filing...',
    'Regulation Z truth in lending. Large creditors must apply...',
    'California water efficiency legislation and conservation regulation...',
  ];
  const onTopic = [
    'The EUDR, Regulation (EU) 2023/1115 on deforestation-free products. Application for large operators and SMEs...',
    'EU Deforestation Regulation 2023/1115: application postponed. Large operators and SMEs face a delay...',
  ];

  const off = topicMatch(topic, offTopic);
  const on = topicMatch(topic, onTopic);
  assert.equal(off.strong, 0, 'nothing in the off-topic set should match strongly');
  assert.ok(on.strong > 0, 'the on-topic set must match');
  assert.ok(on.best > off.best, `on-topic must outscore off-topic: ${on.best} vs ${off.best}`);
});

test('topicMatch declines to judge a topic with too few distinctive terms', () => {
  // Refusing is not scoring zero. A two-word topic makes the share 0, 0.5 or 1 and the
  // number means nothing - reporting it would invite a reader to act on noise.
  assert.equal(topicMatch('the EU', ['anything at all']), null);
  assert.equal(topicMatch('', ['x']), null);
  assert.equal(topicMatch('EU Deforestation Regulation dates', []), null, 'no captures, nothing to measure');
});

test('topicMatch REPORTS and never decides - the thresholds that were rejected', () => {
  // Pinned so nobody promotes this into a gate later. Measured 2026-09-22 across every
  // corpus in this repository:
  //
  //   per-capture >= 0.5 flags RFC 9728 in the agent-interface corpus, which never says
  //   "MCP" - and not saying it is what makes it an independent witness.
  //
  //   per-corpus "at least one strong capture" flags delivery-architecture, whose topic is
  //   "How Fetchproof should be delivered to a non-technical user" and whose evidence is
  //   GitHub Actions docs. It scores max 0.25 with zero strong captures - IDENTICAL to the
  //   genuine failure. No threshold separates them.
  //
  // So the shape of the return value is the contract: numbers, no verdict.
  const m = topicMatch('EU Deforestation Regulation 2023/1115 operators', ['deforestation regulation for operators']);
  assert.deepEqual(Object.keys(m).sort(), ['best', 'strong', 'terms']);
  assert.equal(typeof m.best, 'number');
  assert.equal(m.pass, undefined, 'a pass/fail field would make this a gate');
  assert.equal(m.severity, undefined);
});

test('topicMatch scores high on a generic topic even when the corpus is off-topic', () => {
  // The limitation, pinned so the number is never read as a quality score. The first real
  // use after shipping reported 0.92 with eight of eight above threshold, on a corpus where
  // seven of eight captures were generic "zero data retention" marketing from unrelated
  // vendors and only one was the document being researched.
  //
  // The arithmetic was right. Every one of those pages genuinely contains "data",
  // "retention", "training" and "zero" - so a topic built from common words matches
  // anything, and this function cannot tell a distinctive term from a common one.
  const genericTopic = 'terms of service data retention training on inputs outputs zero retention enterprise';
  const unrelated = [
    'Zero data retention explained: how enterprise AI vendors handle training data and service inputs and outputs.',
    'What is zero data retention? A glossary entry about training, retention and enterprise service terms.',
  ];
  const m = topicMatch(genericTopic, unrelated);
  assert.ok(m.best >= 0.5, `a generic topic matches unrelated pages: got ${m.best}`);
  assert.ok(m.strong > 0, 'and they clear the threshold, which is exactly the problem');

  // The contrast: distinctive terms behave the way the signal is useful for.
  const distinctive = 'EU Deforestation Regulation 2023/1115 operators SMEs';
  assert.equal(topicMatch(distinctive, unrelated).strong, 0,
    'a distinctive topic does NOT match unrelated pages');
});

// Found 2026-09-27: a forced re-collection on the same day wrote to the same file name,
// because the name is date + title + URL digest. A page that had changed in between
// replaced the earlier reading, and its ledger entry no longer verified - an honest
// refresh read as a capture edited after the fact.
test('a same-day re-collection of a changed page keeps the earlier capture and both verify', () => {
  const dir = makeProject();
  const page = (markdown) => ({ runScrape: (url) => ({
    ok: true, url, title: 'Rate limits', markdown, statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}`,
  }) });
  const url = 'https://x.invalid/limits';
  const first = collectOne(dir, url, { ...page(PAGE), corpus: readCorpus(dir), transportName: 'stub-transport' });
  const firstText = readText(resolve(dir, first.entry.file));
  const second = collectOne(dir, url, { ...page(`${PAGE}\n\nUpdated: the limit is now 20.`), corpus: readCorpus(dir), force: true, transportName: 'stub-transport' });
  assert.equal(second.status, 'collected', second.reason);
  assert.notEqual(second.entry.file, first.entry.file, 'the refresh wrote over the earlier capture');
  assert.equal(readText(resolve(dir, first.entry.file)), firstText, 'the earlier reading changed');
  assert.equal(verifyLedger(dir).ok, true, JSON.stringify(verifyLedger(dir).problems));
  assert.equal(readCorpus(dir).captures.byUrl.get(url).file, second.entry.file, 'the fresher capture is not the one the corpus holds for the URL');
});

test('a same-day re-collection of an unchanged page reuses its capture', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/limits';
  const first = collectOne(dir, url, { runScrape: stubAdapter().runScrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  const second = collectOne(dir, url, { runScrape: stubAdapter().runScrape, corpus: readCorpus(dir), force: true, transportName: 'stub-transport' });
  assert.equal(second.entry.file, first.entry.file);
  assert.equal(verifyLedger(dir).ok, true);
});

// ADR-0086. Firecrawl answers exhausted credits with 402 and the text below, and the CLI
// passes on only the text (docs/decisions/2026-09-28-fetch-fallback, E-10, E-11). Until
// 2026-09-28 every page after that point was recorded as failed.
const EXHAUSTED = 'Error: Insufficient credits to perform this request. For more credits, you can upgrade your plan at https://firecrawl.dev/pricing or try changing the request limit to a lower value.';

function exhaustingAdapter({ afterScrapes = 1, searchExhausted = false } = {}) {
  let scrapes = 0;
  const ok = stubAdapter();
  return {
    name: 'firecrawl-cli',
    creditsExhausted: (text) => /insufficient credits/i.test(String(text ?? '')),
    runScrape: (url) => {
      scrapes += 1;
      if (scrapes > afterScrapes) return { ok: false, url, error: EXHAUSTED, transport: 'firecrawl-cli', cmd: `firecrawl scrape ${url}` };
      return { ...ok.runScrape(url), transport: 'firecrawl-cli' };
    },
    search: (query) => (searchExhausted
      ? { ok: false, query, error: EXHAUSTED, results: [] }
      : { ok: true, query, results: [] }),
  };
}

function keylessStub(results = []) {
  const ok = stubAdapter({ results });
  return { ...ok, name: 'http-keyless', runScrape: (url) => ({ ...ok.runScrape(url), transport: 'http-keyless' }) };
}

test('when Firecrawl runs out of credits, the rest of the run fetches through the fallback, and says so', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.invalid/a', 'https://x.invalid/b', 'https://x.invalid/c'],
  });
  const lines = [];
  const run = runResearch(dir, { adapter: exhaustingAdapter({ afterScrapes: 1 }), fallbackAdapter: keylessStub(), log: (l) => lines.push(l) });

  assert.deepEqual(run.results.map((r) => r.status), ['collected', 'collected', 'collected'], JSON.stringify(run.results, null, 1));
  assert.equal(run.failed, 0, 'the refused request cost nothing and is not a failed page');
  assert.deepEqual(run.fellBack, { from: 'firecrawl-cli', to: 'http-keyless', reason: 'credits exhausted' });
  assert.equal(lines.filter((l) => /credits ran out on firecrawl-cli.*http-keyless/.test(l)).length, 1, lines.join('\n'));

  // The ledger records which transport fetched each page, and keeps the refused request.
  const entries = readCorpus(dir).ledger.entries;
  assert.deepEqual(entries.filter((e) => e.op === 'scrape').map((e) => e.transport), ['firecrawl-cli', 'http-keyless', 'http-keyless']);
  assert.deepEqual(entries.filter((e) => e.op === 'fail').map((e) => e.transport), ['firecrawl-cli']);
  assert.ok(readText(resolve(dir, PATHS.failures)).includes('"op":"credits-exhausted"'));
});

test('an exhausted search falls back too, and no fallback is taken on any other failure or when none is given', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], urls: [],
    queries: [{ q: 'rate limits plan' }],
  });
  const found = [{ url: 'https://docs.example.com/rate-limits-plan', title: 'Rate limits plan', description: 'rate limits for each plan' }];
  const run = runResearch(dir, { adapter: exhaustingAdapter({ searchExhausted: true }), fallbackAdapter: keylessStub(found) });
  assert.equal(run.fellBack?.to, 'http-keyless');
  assert.deepEqual(run.results.map((r) => [r.status, r.url]), [['collected', found[0].url]]);

  // A page that fails for another reason is a failed page, not a reason to switch.
  const other = makeProject();
  writeJson(resolve(other, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.invalid/a'],
  });
  const flaky = { ...exhaustingAdapter({ afterScrapes: 0 }), runScrape: (url) => ({ ok: false, url, error: 'HTTP 500', cmd: 'x' }) };
  const r2 = runResearch(other, { adapter: flaky, fallbackAdapter: keylessStub() });
  assert.equal(r2.fellBack, null);
  assert.equal(r2.failed, 1);

  // No fallback given (the default since ADR-0129): the run stops, and the refused page is
  // neither failed nor spent - a 402 is not charged.
  const none = makeProject();
  writeJson(resolve(none, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.invalid/a'],
  });
  const r3 = runResearch(none, { adapter: exhaustingAdapter({ afterScrapes: 0 }) });
  assert.equal(r3.fellBack, null);
  assert.equal(r3.failed, 0);
  assert.equal(r3.stopped?.reason, 'credits exhausted');
});

// #350 (2026-10-11): a page that answered 402 with "Insufficient credits" in its title was
// read as Firecrawl's own exhaustion - the collector's error-page sentence quotes the title, and
// the exhaustion matcher, written for the CLI's stderr, was run over it. The run stopped and
// asked for a top-up on an account that had credits. Only the transport's own failure is read.
test('a target page answering 402 "Insufficient credits" is a failed page, not exhausted credits', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.invalid/ok1', 'https://x.invalid/paywall', 'https://x.invalid/ok2'],
  });
  const adapter = exhaustingAdapter({ afterScrapes: 10 });
  const asked = [];
  const paywalled = { ...adapter, runScrape: (url) => {
    asked.push(url);
    if (url.endsWith('/paywall')) return { ok: true, url, title: 'Insufficient credits - top up to read this report', markdown: PAGE, statusCode: 402, transport: 'firecrawl-cli', completeness: 'full', cmd: 'stub' };
    return adapter.runScrape(url);
  } };
  const run = runResearch(dir, { adapter: paywalled });
  assert.deepEqual(run.results.map((r) => r.status), ['collected', 'failed', 'collected'], JSON.stringify(run.results, null, 1));
  assert.equal(run.failed, 1);
  assert.equal(run.stopped, null, 'the account has credits; the page does not');
  assert.equal(asked.length, 3, 'the page after the paywall is still fetched');
  assert.match(run.results[1].reason, /the page answered HTTP 402 \(Insufficient credits/);
  assert.ok(!readText(resolve(dir, PATHS.failures), '').includes('credits-exhausted'), 'no credits-exhausted row');
});

// ADR-0129 (2026-10-02). The operator's rule: when the account runs out, the person decides
// between topping up and the free transports. Until then the kit decided for them - the
// switch of ADR-0086 was the default, announced in one log line of a run nobody may have
// been watching. Without `--fallback` the run now STOPS: nothing after the refusal is
// attempted, nothing is counted as failed, and the result says what is left.
test('without a fallback, exhausted credits stop the run: the rest is uncollected, not failed, not attempted', () => {
  const dir = makeProject();
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://x.invalid/a', 'https://x.invalid/b', 'https://x.invalid/c'],
  });
  const lines = [];
  let scrapesAsked = 0;
  const adapter = exhaustingAdapter({ afterScrapes: 1 });
  const counting = { ...adapter, runScrape: (url) => { scrapesAsked += 1; return adapter.runScrape(url); } };
  const run = runResearch(dir, { adapter: counting, log: (l) => lines.push(l) });

  assert.deepEqual(run.results.map((r) => r.status), ['collected', 'uncollected', 'uncollected'], JSON.stringify(run.results, null, 1));
  assert.equal(scrapesAsked, 2, 'one page collected, one refused, and the third never asked for');
  assert.equal(run.failed, 0, 'a refusal is not charged and is not a failed page');
  assert.equal(run.spent, 1);
  assert.equal(run.collected, 1);
  assert.equal(run.fellBack, null);
  assert.deepEqual(run.stopped, { reason: 'credits exhausted', provider: 'firecrawl-cli', during: 'fetch https://x.invalid/b', uncollected: 2, skippedSearches: 0 });
  assert.equal(lines.filter((l) => /credits ran out on firecrawl-cli.*stopped/.test(l)).length, 1, lines.join('\n'));
  assert.ok(run.results[2].reason.includes('not attempted'), run.results[2].reason);
  // The one refusal is kept in the ledger; nothing after it is.
  const entries = readCorpus(dir).ledger.entries;
  assert.deepEqual(entries.filter((e) => e.op === 'scrape').map((e) => e.transport), ['firecrawl-cli']);
  assert.equal(entries.filter((e) => e.op === 'fail').length, 1);
  const stops = readText(resolve(dir, PATHS.failures)).trim().split('\n').map((l) => JSON.parse(l)).filter((f) => f.op === 'credits-exhausted');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].action, 'stopped');

  // Exhaustion during a SEARCH stops the searches that follow and every fetch.
  const searched = makeProject();
  writeJson(resolve(searched, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, prefer: [],
    queries: [{ q: 'rate limits plan' }, { q: 'quota per minute' }],
    urls: ['https://x.invalid/a'],
  });
  const r2 = runResearch(searched, { adapter: exhaustingAdapter({ searchExhausted: true }) });
  assert.equal(r2.stopped?.during, 'search "rate limits plan"');
  assert.equal(r2.stopped.skippedSearches, 1);
  assert.equal(r2.stopped.uncollected, 1);
  assert.deepEqual(r2.results.map((r) => r.status), ['uncollected']);
  assert.ok(r2.discovered.some((d) => d.query === 'quota per minute' && /not run/.test(d.note ?? '')), JSON.stringify(r2.discovered));

  // The empty account can be the search provider's, with the pages on another: it stopped nothing, and each search was asked of it and
  // failed (the phase-2 review of the collection, 2026-12-26, F3). A run told to go on, or one with another provider that answers, does.
  const empty = { name: 'serpapi', creditsExhausted: exhaustingAdapter().creditsExhausted, asked: 0, search(query) { this.asked += 1; return { ok: false, query, error: EXHAUSTED, results: [] }; } };
  const apart = (options) => {
    const dir = makeProject();
    writeJson(resolve(dir, PATHS.plan), readPlan(searched));
    empty.asked = 0;
    const run = runResearch(dir, { adapter: keylessStub(), searchAdapter: empty, searchExplicit: true, ...options });
    return [run.stopped?.provider ?? null, run.stopped?.skippedSearches ?? 0, run.results.map((r) => r.status).join(), empty.asked];
  };
  assert.deepEqual(apart({}), ['serpapi', 1, 'uncollected', 1]);
  assert.deepEqual(apart({ goOn: true }), [null, 0, 'collected', 1], 'under --fallback');
  assert.deepEqual(apart({ searchAdapters: [empty, keylessStub()], searchExplicit: false }), [null, 0, 'collected', 1], 'beside a provider that answers');
});

// Found 2026-09-28 collecting the browser-transport research: Firecrawl returned Google's
// "Error 503 (Service Unavailable)" page for a Chromium doc, with statusCode 503 in its
// metadata, and the kit counted it "collected" and wrote an EVIDENCE row for it. The status
// was recorded and never read. An error page is a failed fetch, not a capture.
test('a page that answers an HTTP error status is a failed fetch, not evidence', () => {
  const dir = makeProject();
  const errorPage = {
    name: 'stub-transport',
    runScrape: (url) => ({ ok: true, url, title: 'Error 503 (Service Unavailable)!!1', markdown: '**503.** That’s an error.',
      statusCode: 503, transport: 'stub-transport', completeness: 'partial', omitted: 'thin', cmd: `stub scrape ${url}` }),
  };
  const outcome = collectOne(dir, 'https://x.invalid/doc', { runScrape: errorPage.runScrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(outcome.status, 'failed', JSON.stringify(outcome));
  assert.match(outcome.reason, /HTTP 503/);
  const corpus = readCorpus(dir);
  assert.equal(corpus.evidence.length, 0, 'no evidence row for an error page');
  assert.equal(corpus.captures.entries.length, 0, 'no capture written');
  assert.deepEqual(corpus.ledger.entries.map((e) => e.op), ['fail'], 'the attempt is still on record');
});

// Found 2026-09-29 on MoonAliza's secret-masking corpus: a plan URL that answered 404 was
// fetched again ten minutes later, and paid for again. A page that is gone stays gone within
// the refresh window; a transient failure is still retried, and --force retries anything.
test('a page that answered 404 is not fetched again within the refresh window', () => {
  const dir = makeProject();
  let calls = 0;
  const answer = (statusCode) => (url) => { calls += 1; return { ok: true, url, title: 'x', markdown: 'gone', statusCode, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }; };
  const url = 'https://x.invalid/moved.go';
  assert.equal(collectOne(dir, url, { runScrape: answer(404), corpus: readCorpus(dir), transportName: 'stub-transport' }).status, 'failed');
  const again = collectOne(dir, url, { runScrape: answer(404), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(again.status, 'gone', JSON.stringify(again));
  assert.equal(again.spent, 0);
  assert.match(again.reason, /HTTP 404 on \d{4}-\d{2}-\d{2}.*--force/);
  assert.equal(calls, 1, 'the second attempt fetched nothing');
  assert.equal(collectOne(dir, url, { runScrape: answer(404), corpus: readCorpus(dir), transportName: 'stub-transport', force: true }).status, 'failed');
  assert.equal(calls, 2, '--force retries');
  const flaky = 'https://x.invalid/busy';
  collectOne(dir, flaky, { runScrape: answer(503), corpus: readCorpus(dir), transportName: 'stub-transport' });
  collectOne(dir, flaky, { runScrape: answer(503), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(calls, 4, 'a 503 is transient and is retried');
});

test('a remembered 404 takes no slot of the scrape budget', () => {
  const dir = makeProject();
  const gone = 'https://x.example/moved';
  collectOne(dir, gone, { runScrape: (url) => ({ ok: true, url, title: 'x', markdown: 'x', statusCode: 404, transport: 'stub-transport', completeness: 'full', cmd: 'stub' }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 1,
    urls: [{ url: gone, why: 'U-1', type: 'P' }, { url: 'https://x.example/page', why: 'U-1', type: 'P' }], queries: [],
  });
  const run = runResearch(dir, { adapter: stubAdapter() });
  assert.deepEqual(run.results.map((r) => r.status), ['gone', 'collected'], JSON.stringify(run.results.map((r) => [r.url, r.status, r.reason])));
  assert.equal(run.spent, 1);
});

// #316, ADR-0174 (2026-10-11): a page the kit refused for what it IS - over the size a capture
// may hold, a binary body, a standing 4xx such as a 403 - was fetched and paid for again on every
// run of a plan that still named it; only 404/410 were remembered. Those refusals are
// remembered within the window too, with the reason and the date. What is about this moment -
// a 5xx, a 408, a 429, a transport error - is still asked again.
test('a page the kit refused for what it is, is not fetched again within the refresh window', () => {
  const dir = makeProject();
  let calls = 0;
  const answers = {
    'https://x.invalid/huge': (url) => ({ ok: true, url, title: 'Huge', markdown: 'x'.repeat(CAPTURE_MAX_BYTES + 1), statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: 'stub' }),
    'https://x.invalid/status403': (url) => ({ ok: true, url, title: 'Access denied', markdown: 'denied', statusCode: 403, transport: 'stub-transport', completeness: 'full', cmd: 'stub' }),
    'https://x.invalid/keyless403': (url) => ({ ok: false, url, error: 'HTTP 403 - the server said: "Access denied"', transport: 'http-keyless', cmd: 'stub' }),
    'https://x.invalid/report.pdf': (url) => ({ ok: false, url, transport: 'http-keyless', cmd: 'stub',
      error: 'the response is application/pdf, which is not text - the keyless transport cannot keep a faithful copy of it. Fetch it with --transport firecrawl-cli, which converts documents such as PDFs to text, or cite an HTML page that carries the same text.' }),
    'https://x.invalid/keyless404': (url) => ({ ok: false, url, error: 'HTTP 404 - the server said: "no such page"', transport: 'http-keyless', cmd: 'stub' }),
  };
  // A 500 is the server's fault, not a standing answer about the page (found 2026-10-26, Phase 4b
  // mutation F9: with the standing range read as 400-500, a 500 was remembered as a refusal).
  const transient = {
    'https://x.invalid/broken': (url) => ({ ok: true, url, title: 'x', markdown: 'x', statusCode: 500, transport: 'stub-transport', completeness: 'full', cmd: 'stub' }),
    'https://x.invalid/busy': (url) => ({ ok: true, url, title: 'x', markdown: 'x', statusCode: 503, transport: 'stub-transport', completeness: 'full', cmd: 'stub' }),
    'https://x.invalid/slow': (url) => ({ ok: false, url, error: 'HTTP 408 - the server said: "Request Timeout"', cmd: 'stub' }),
    'https://x.invalid/limited': (url) => ({ ok: false, url, error: 'HTTP 429 - rate limited, the server asks for a retry after 1s', retryAfterMs: 0, cmd: 'stub' }),
    'https://x.invalid/cut': (url) => ({ ok: false, url, error: 'terminated (other side closed)', cmd: 'stub' }),
  };
  const all = { ...answers, ...transient };
  const runScrape = (url) => { calls += 1; return all[url](url); };
  for (const url of Object.keys(all)) collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub-transport', sleep: () => {} });
  const first = calls;
  // A standing 4xx is remembered for the route that got it: the keyless 403 is asked as keyless.
  const route = { 'https://x.invalid/keyless403': 'http-keyless' };
  for (const url of Object.keys(answers)) {
    const again = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: route[url] ?? 'stub-transport' });
    assert.equal(again.spent, 0, `${url}: ${JSON.stringify(again)}`);
    assert.ok(['refused', 'gone'].includes(again.status), `${url}: ${JSON.stringify(again)}`);
    assert.match(again.reason, /\d{4}-\d{2}-\d{2}.*not fetched again for 30 days; --force retries it/, again.reason);
  }
  assert.equal(calls, first, 'a remembered refusal fetched nothing');
  const huge = collectOne(dir, 'https://x.invalid/huge', { runScrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.match(huge.reason, /^refused on \d{4}-\d{2}-\d{2}: over the size a capture may hold - /, huge.reason);
  assert.match(collectOne(dir, 'https://x.invalid/report.pdf', { runScrape, corpus: readCorpus(dir) }).reason, /refused on .*: the response is not text/);
  assert.match(collectOne(dir, 'https://x.invalid/keyless403', { runScrape, corpus: readCorpus(dir), transportName: 'http-keyless' }).reason, /refused on .*: the page answered HTTP 403/);
  assert.equal(collectOne(dir, 'https://x.invalid/keyless404', { runScrape, corpus: readCorpus(dir) }).status, 'gone', 'a keyless 404 is gone, as the collector\'s own wording of one is');
  for (const url of Object.keys(transient)) collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub-transport', sleep: () => {}, maxRateLimitRetries: 0 });
  assert.equal(calls, first + Object.keys(transient).length, 'a 500, a 503, a 408, a 429 and a cut connection are asked again');
  assert.equal(collectOne(dir, 'https://x.invalid/status403', { runScrape, corpus: readCorpus(dir), force: true }).status, 'failed', '--force retries');
  // Another route is not told what one route was answered: the page that refused the keyless
  // client is what the browser transport is for (ADR-0088). A size or binary refusal is the page's.
  const before = calls;
  assert.equal(collectOne(dir, 'https://x.invalid/keyless403', { runScrape, corpus: readCorpus(dir), transportName: 'browser' }).status, 'failed');
  assert.equal(calls, before + 1, 'the browser route asked for the page the keyless route was refused');
  assert.equal(collectOne(dir, 'https://x.invalid/report.pdf', { runScrape, corpus: readCorpus(dir), transportName: 'browser' }).status, 'refused');

  // The research loop sets a remembered refusal aside before the budget, and logs it as one.
  writeJson(resolve(dir, PATHS.plan), {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 1,
    urls: [{ url: 'https://x.invalid/report.pdf', why: 'U-1', type: 'P' }, { url: 'https://x.example/page', why: 'U-1', type: 'P' }], queries: [],
  });
  const lines = [];
  const run = runResearch(dir, { adapter: stubAdapter(), log: (l) => lines.push(l) });
  assert.deepEqual(run.results.map((r) => r.status), ['refused', 'collected'], JSON.stringify(run.results.map((r) => [r.url, r.status, r.reason])));
  assert.ok(lines.some((l) => /^ {2}refused {3}https:\/\/x\.invalid\/report\.pdf - refused on /.test(l)), lines.join('\n'));
});

// The phase-2 review of the transports, round 3 (2026-11-15), F5: a body refused as not text sends the operator to the
// Firecrawl route ("Fetch it with --transport firecrawl-cli, which converts documents such as PDFs to text"), and the
// collector then turned that route away from the page for 30 days: only --force got it, which asks again for every
// page of a plan. The refusal stands for the routes that keep a body as text, and is not told to a Firecrawl route.
test('a body refused as not text is not remembered for the Firecrawl routes its refusal sends the operator to', async () => {
  const { recentlyGone } = await import('../lib/collect.mjs');
  const { standingFailure } = await import('../lib/fetch-failure.mjs');
  const dir = makeProject();
  const tail = 'Fetch it with --transport firecrawl-cli, which converts documents such as PDFs to text, or cite an HTML page that carries the same text.';
  const refusals = {
    'https://x.invalid/report.pdf': ['http-keyless', `the response is application/pdf, which is not text - the keyless transport cannot keep a faithful copy of it. ${tail}`],
    'https://x.invalid/blob': ['http-keyless', `the response is labelled text/plain and holds NUL bytes, which is not text - the keyless transport cannot keep a faithful copy of it. ${tail}`],
    'https://x.invalid/viewer': ['browser', `the response is application/pdf, which is not text - the browser transport cannot keep a faithful copy of it. ${tail}`],
  };
  for (const [url, [route, error]] of Object.entries(refusals)) {
    collectOne(dir, url, { runScrape: (u) => ({ ok: false, url: u, error, transport: route, cmd: 'stub' }), corpus: readCorpus(dir), transportName: route });
  }
  for (const url of Object.keys(refusals)) {
    for (const route of ['http-keyless', 'browser']) {
      assert.match(recentlyGone(dir, url, { transport: route })?.reason ?? 'not remembered', /^refused on \d{4}-\d{2}-\d{2}: the response is not text - not fetched again/, `${url}, asked as ${route}`);
    }
    for (const route of ['firecrawl-cli', 'firecrawl-cli-anonymous']) {
      assert.equal(recentlyGone(dir, url, { transport: route }), null, `${url}: the ${route} route was turned away from a page it converts`);
    }
  }
  let calls = 0;
  const converted = collectOne(dir, 'https://x.invalid/report.pdf', { corpus: readCorpus(dir), transportName: 'firecrawl-cli',
    runScrape: (url) => { calls += 1; return { ok: true, url, title: 'Report', markdown: PAGE, statusCode: 200, transport: 'firecrawl-cli', completeness: 'full', omitted: '', cmd: 'stub' }; } });
  assert.equal(converted.status, 'collected', JSON.stringify(converted));
  assert.equal(calls, 1);
  // What a page is on every route still stands for a Firecrawl route: a 404, a capture over the size one may hold.
  assert.deepEqual(standingFailure('HTTP 404', { route: 'firecrawl-cli' }), { status: 'gone', why: 'answered HTTP 404' });
  assert.deepEqual(standingFailure('the rendered page is larger than 8 MiB - not kept (ADR-0082)', { route: 'firecrawl-cli' }), { status: 'refused', why: 'over the size a capture may hold' });
});

// The phase-2 review of the transports, round 4 (2026-11-26), F4: the keyless route refuses a text/html page with one stray
// NUL byte - a CMS or database artefact - and the refusal stood for the browser route for 30 days, though Chromium does not
// sniff a text/html response and its HTML parser skips a NUL in a page's text, so the browser keeps the page whole. That
// refusal is not about the browser route; every other label's still is (Chromium sniffs text/plain and an unlabelled body,
// and a NUL makes either a file).
test('a text/html page the keyless route refused for a NUL byte is not remembered for the browser route', async () => {
  const { recentlyGone } = await import('../lib/collect.mjs');
  const { standingFailure } = await import('../lib/fetch-failure.mjs');
  const dir = makeProject();
  const tail = 'Fetch it with --transport firecrawl-cli, which converts documents such as PDFs to text, or cite an HTML page that carries the same text.';
  const said = (label) => `the response is ${label} and holds NUL bytes, which is not text - the keyless transport cannot keep a faithful copy of it. ${tail}`;
  const refusals = {
    'https://x.invalid/cms-page': said('labelled text/html'),
    'https://x.invalid/upper-page': said('labelled Text/HTML'),
    'https://x.invalid/plain-blob': said('labelled text/plain'),
    'https://x.invalid/bare-blob': said('unlabelled'),
  };
  for (const [url, error] of Object.entries(refusals)) {
    collectOne(dir, url, { runScrape: (u) => ({ ok: false, url: u, error, transport: 'http-keyless', cmd: 'stub' }), corpus: readCorpus(dir), transportName: 'http-keyless' });
  }
  const refused = /^refused on \d{4}-\d{2}-\d{2}: the response is not text - not fetched again/;
  for (const url of ['https://x.invalid/cms-page', 'https://x.invalid/upper-page']) {
    assert.equal(recentlyGone(dir, url, { transport: 'browser' }), null, `${url}: the browser route was turned away from a page it keeps`);
    assert.match(recentlyGone(dir, url, { transport: 'http-keyless' })?.reason ?? 'not remembered', refused, `${url}: the keyless route asks again for a page it cannot keep`);
    assert.equal(recentlyGone(dir, url, { transport: 'firecrawl-cli' }), null, url);
  }
  for (const url of ['https://x.invalid/plain-blob', 'https://x.invalid/bare-blob']) {
    assert.match(recentlyGone(dir, url, { transport: 'browser' })?.reason ?? 'not remembered', refused, `${url}: a body Chromium sniffs as a file is asked for again`);
  }
  let calls = 0;
  const rendered = collectOne(dir, 'https://x.invalid/cms-page', { corpus: readCorpus(dir), transportName: 'browser',
    runScrape: (url) => { calls += 1; return { ok: true, url, title: 'CMS page', markdown: PAGE, statusCode: 200, transport: 'browser', completeness: 'full', omitted: '', cmd: 'stub' }; } });
  assert.equal(rendered.status, 'collected', JSON.stringify(rendered));
  assert.equal(calls, 1);
  // The browser route's own refusal of a file stands for it, as before.
  assert.deepEqual(standingFailure('the response is application/pdf, which is not text - the browser transport cannot keep a faithful copy of it.', { route: 'browser' }),
    { status: 'refused', why: 'the response is not text' });
});

// Review of ADR-0174 (2026-10-18): GitHub answers a keyless client `403 ... API rate limit
// exceeded`, which the wait loop treats as a rate limit; remembered as a standing 403 it would
// have kept every route away from the page for 30 days. And a proxy's own 405 or 407 is its
// answer to every page, not this page's. Neither is remembered, on any route. The route says the limit, from the server's
// headers; the page's words had said it, and any page can say them (Fable's review, 2026-12-24, F-130).
test('a 403 its route says is a rate limit, and a proxy\'s 405 or 407, are never remembered as refusals', () => {
  const dir = makeProject();
  let calls = 0;
  const errors = {
    'https://api.example/repos/a/b': 'HTTP 403 - rate limited, x-ratelimit-remaining is 0 - the server said: "API rate limit exceeded for 203.0.113.9. (But here\'s the good news: Authenticated requests get a higher rate limit.)"',
    'https://x.invalid/proxy-auth': 'HTTP 407 - the server said: "Proxy Authentication Required"',
    'https://x.invalid/proxy-method': 'HTTP 405 - the server said: "Method Not Allowed"',
  };
  const runScrape = (url) => { calls += 1; return { ok: false, url, error: errors[url], transport: 'http-keyless', cmd: 'stub' }; };
  for (const url of Object.keys(errors)) collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'http-keyless', sleep: () => {}, maxRateLimitRetries: 0 });
  assert.equal(calls, 3);
  for (const transportName of ['http-keyless', 'browser']) {
    for (const url of Object.keys(errors)) {
      const again = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName, sleep: () => {}, maxRateLimitRetries: 0 });
      assert.equal(again.status, 'failed', `${transportName} ${url}: ${JSON.stringify(again)}`);
    }
  }
  assert.equal(calls, 9, 'each was asked again on each route');
});

// Review of #313 (2026-10-18): the waits were per page, so a host answering a bare 429 made
// every page on it wait its two minutes again - twenty pages, forty minutes, the corpus lock
// held throughout. A host that ran out of retries is noted for the run; a later page on it is
// asked once and not waited for, until one succeeds.
test('a host that ran out of rate-limit retries is not waited on again in the same run', () => {
  const dir = makeProject();
  const slept = [];
  let open = false;
  const runScrape = (url) => (open
    ? { ok: true, url, title: 'Page', markdown: PAGE, statusCode: 200, transport: 'http-keyless', completeness: 'full', cmd: 'stub' }
    : { ok: false, url, statusCode: 429, retryAfterMs: 60_000, error: 'HTTP 429 - rate limited, the server named no retry time', transport: 'http-keyless', cmd: 'stub' });
  const rateLimited = new Set();
  const one = (url) => collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'http-keyless', sleep: (ms) => slept.push(ms), rateLimited });
  for (const path of ['/a', '/b', '/c']) assert.equal(one(`https://busy.example${path}`).status, 'failed');
  assert.deepEqual(slept, [60_000, 60_000], 'the first page waited its two retries; the next two were not waited for');
  assert.ok(rateLimited.has('busy.example'));
  assert.equal(one('https://other.example/a').status, 'failed');
  assert.equal(slept.length, 4, 'another host still gets its own patience');
  open = true;
  assert.equal(one('https://busy.example/d').status, 'collected');
  assert.ok(!rateLimited.has('busy.example'), 'a success clears the note');

  // Through the coordinator: one run, one note, its own sleep seam.
  const run = makeProject();
  open = false;
  writeJson(resolve(run, PATHS.plan), {
    topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [],
    urls: ['https://busy.example/1', 'https://busy.example/2', 'https://busy.example/3', 'https://busy.example/4'],
  });
  const waits = [];
  const result = runResearch(run, { adapter: { name: 'http-keyless', runScrape, search: () => ({ ok: true, results: [] }) }, sleep: (ms) => waits.push(ms) });
  assert.equal(result.failed, 4);
  assert.deepEqual(waits, [60_000, 60_000], 'four pages on one refusing host waited two minutes, not eight');
});

// Found 2026-10-01 (break-test, PR #178): the browser transport fetches and does not search
// (ADR-0088), and two paths still called .search() on it - degrading a failed search to the
// fetch provider, and switching searches to an out-of-credits fallback - so an ordinary
// outage (DuckDuckGo's bot check) or a spent Firecrawl balance ended the run with
// "provider.search is not a function". A provider that cannot search is never asked to; the
// failure that happened is the one recorded.
test('a fetch-only transport is never asked to search, and the real search failure is the one recorded', () => {
  const failuresOf = (dir) => readText(resolve(dir, PATHS.failures)).trim().split('\n').map((line) => JSON.parse(line));
  const plan = { topic: 'Fixture', depth: 'normal', queries: [{ q: 'rate limits plan' }], urls: [] };
  const browser = { name: 'browser', runScrape: (url) => ({ ok: false, url, error: 'not fetched in this test', transport: 'browser' }) };

  // A separate search provider fails; the fetch provider beside it cannot search.
  const outage = makeProject();
  writeJson(resolve(outage, PATHS.plan), plan);
  const bot = { name: 'http-keyless', search: () => ({ ok: false, error: 'DuckDuckGo served its bot check' }) };
  runResearch(outage, { adapter: browser, searchAdapter: bot });
  const searched = failuresOf(outage).filter((f) => f.op === 'search');
  assert.ok(searched.some((f) => f.provider === 'http-keyless' && /bot check/.test(f.error)), JSON.stringify(searched));
  assert.ok(!searched.some((f) => f.provider === 'browser'), `the browser was asked to search: ${JSON.stringify(searched)}`);

  // Credits run out on the search, and the fallback cannot search: each query is asked of the route a run on that
  // fallback searches with (ADR-0295), and a failure there is that route's.
  const spent = makeProject();
  writeJson(resolve(spent, PATHS.plan), { ...plan, queries: [{ q: 'rate limits plan' }, { q: 'quota per minute' }] });
  runResearch(spent, { adapter: exhaustingAdapter({ searchExhausted: true }), fallbackAdapter: browser, fallbackSearcher: bot });
  const after = failuresOf(spent);
  assert.equal(after.filter((f) => f.op === 'credits-exhausted').length, 1, JSON.stringify(after));
  assert.deepEqual(after.filter((f) => f.op === 'search').map((f) => [f.query, f.provider, f.error]),
    [['rate limits plan', 'http-keyless', 'DuckDuckGo served its bot check'], ['quota per minute', 'http-keyless', 'DuckDuckGo served its bot check']],
    'each query\'s failure is recorded on the route that was asked');
});

// The phase-2 review of the docs, round 2 (2026-12-23), findings 3 and 5: with a browser installed `--fallback` switched the
// searches to a transport that cannot search, so a run whose credits were gone when it searched found nothing, and the
// remedy a stopped run prints fetched none of the pages it had left - on a runner and on almost every Windows machine, since
// Edge counts as a browser. A run ON the browser has always searched through the keyless route (ADR-0088).
test('a fallback that cannot search has its searches answered by the route a run on it searches with, and each record names who searched', async () => {
  const { selectSearch, searcherFor, TRANSPORTS } = await import('../lib/transport.mjs');
  const row = (n) => ({ url: `https://docs.example.com/rate-limits-plan-${n}`, title: 'Rate limits plan', description: 'rate limits for each plan' });
  const page = stubAdapter();
  const browser = { name: 'browser', runScrape: (url) => ({ ...page.runScrape(url), transport: 'browser' }) };
  const start = (queries) => {
    const dir = makeProject();
    writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture', depth: 'normal', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], urls: [], queries });
    return dir;
  };
  const queries = [{ q: 'rate limits plan one', why: 'U-01' }, { q: 'rate limits plan two', why: 'U-01' }, { q: 'rate limits plan three', why: 'U-01' }];
  const asked = [];
  const keyless = { name: 'http-keyless', search: (query) => { asked.push(query); return { ok: true, query, results: [row(asked.length)] }; }, runScrape: () => { throw new Error('the pages are the browser\'s to fetch'); } };
  const rows = (dir) => readText(resolve(dir, PATHS.failures), '').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

  // Nothing left at the first search: all three are answered, and their pages fetched.
  const empty = start(queries);
  const lines = [];
  const run = runResearch(empty, { adapter: exhaustingAdapter({ searchExhausted: true }), fallbackAdapter: browser, fallbackSearcher: keyless, log: (l) => lines.push(l) });
  assert.deepEqual(asked, queries.map((query) => query.q), 'each query was asked once');
  assert.equal(run.collected, 3, JSON.stringify(run.results, null, 1));
  assert.deepEqual(run.fellBack, { from: 'firecrawl-cli', to: 'browser', searches: 'http-keyless', reason: 'credits exhausted' });
  assert.deepEqual(run.discovered.map((d) => d.provider), ['http-keyless', 'http-keyless', 'http-keyless']);
  assert.equal(run.searchFailures, 0, 'a search the fallback answered is no failed search');
  assert.deepEqual(rows(empty).map((f) => [f.op, f.provider, f.fallback]), [['credits-exhausted', 'firecrawl-cli', 'browser']]);
  assert.equal(lines.filter((l) => /credits ran out on firecrawl-cli.* - browser takes its place/.test(l)).length, 1, lines.join('\n'));
  assert.equal(lines.filter((l) => /browser does not search - http-keyless answers firecrawl-cli's searches/.test(l)).length, 1, lines.join('\n'));
  const kept = readCorpus(empty).ledger.entries.filter((e) => e.op === 'scrape');
  assert.deepEqual(kept.map((e) => [e.transport, e.discoveredBy]), Array(3).fill(['browser', 'http-keyless']), 'the ledger names who fetched and who searched');

  // Credits gone at the second search: the first answer stays Firecrawl's, and what it found is fetched.
  asked.length = 0;
  let paid = 0;
  const once = { ...exhaustingAdapter({ afterScrapes: 0 }), search: (query) => (paid++ ? { ok: false, query, error: EXHAUSTED, results: [] } : { ok: true, query, results: [row(9)] }) };
  const midway = runResearch(start(queries), { adapter: once, fallbackAdapter: browser, fallbackSearcher: keyless });
  assert.equal(paid, 2, 'the empty account was asked again');
  assert.deepEqual(midway.discovered.map((d) => d.provider), ['firecrawl-cli', 'http-keyless', 'http-keyless']);
  assert.equal(midway.collected, 3, JSON.stringify(midway.results, null, 1));

  // A search the operator pointed elsewhere stays there; under a merge only the exhausted side's share moves.
  asked.length = 0;
  const own = { name: 'searxng', search: (query) => ({ ok: true, query, results: [row(20)] }) };
  const chosen = runResearch(start(queries.slice(0, 1)), { adapter: exhaustingAdapter({ afterScrapes: 0 }), searchAdapter: own, searchExplicit: true, fallbackAdapter: browser, fallbackSearcher: keyless });
  assert.deepEqual([asked, chosen.discovered.map((d) => d.provider), chosen.collected], [[], ['searxng'], 1], 'a search provider the operator chose was replaced');
  assert.deepEqual(chosen.fellBack, { from: 'firecrawl-cli', to: 'browser', reason: 'credits exhausted' }, 'a switch that moved no search says so of none');
  const serp = { name: 'serpapi', search: (query) => ({ ok: true, query, results: [row(30)] }) };
  const spent = exhaustingAdapter({ searchExhausted: true });
  const merged = runResearch(start(queries.slice(0, 1)), { adapter: spent, searchAdapter: serp, searchAdapters: [serp, spent], fallbackAdapter: browser, fallbackSearcher: keyless });
  assert.deepEqual(merged.discovered.map((d) => d.provider), ['serpapi+http-keyless']);

  // The route is the one selection gives a run on that transport, so the two cannot drift apart.
  const none = { env: {}, config: {} };
  for (const name of Object.keys(TRANSPORTS)) {
    assert.equal(searcherFor(TRANSPORTS[name]), selectSearch({ ...none, fetchSide: { name, adapter: TRANSPORTS[name] } }).adapter, name);
  }
  assert.equal(searcherFor(TRANSPORTS.browser), TRANSPORTS['http-keyless']);
});

// The phase-2 review of the docs, round 3 (2026-12-23), findings 2, 3 and 7. The summary said one thing of every run that left pages:
// "run again to fetch them", or "raise the budget" to a forced one, and "Firecrawl charges for it again" on every route. Each was
// false, or the dearer way, for some of the runs it was printed for. So its words are followed here, in each state they speak of, on
// an account that counts. Round 4 (2026-12-24), findings 2, 5 and 18: what was left was read from the run's own list, so a search
// that timed out, which that list left out, was missed by the summary and by the test alike. What is left is read here off the plan
// and the account's record of what was asked, answered and charged; nothing the run says of itself is taken for it.
const LEFT = {
  page: (name) => `https://docs.example/${name}`,
  found: (query) => (query === 'finds nothing' ? [] : [1, 2, 3, 4]).map((n) => `https://${query.replace(/^\W+|\W+$/g, '').replace(/\W+/g, '-')}.example/${n}`),
  // `fails` holds the searches that fail once, for another cause than credits, and `refuses` those a provider refuses for their
  // text, every time; `gone` answers 404 and `broken` 500, every time.
  account({ credits = 100, fails = [], refuses = [], broken = '', gone = '', route = 'firecrawl-cli' } = {}) {
    const record = { left: credits, pages: [], answers: [], tried: [], down: [], failing: new Set(fails) };
    const charge = (price) => { if (record.left < price) return false; record.left -= price; return true; };
    const answer = (provider, query, price) => {
      record.tried.push(query);
      if (refuses.includes(`${provider} ${query}`) || refuses.includes(query)) return { ok: false, query, textRefused: true, error: 'leave out the marks', results: [] };
      if (record.failing.delete(`${provider} ${query}`) || record.failing.delete(query)) { record.down.push(query); return { ok: false, query, error: 'HTTP 503', results: [] }; }
      if (!charge(price)) return { ok: false, query, error: EXHAUSTED, results: [] };
      record.answers.push(`${provider} ${query}`);
      return { ok: true, query, results: LEFT.found(query).map((url) => ({ url, title: query, description: query })) };
    };
    record.adapter = {
      name: route,
      ...(route === 'firecrawl-cli' ? { creditsExhausted: exhaustingAdapter().creditsExhausted } : {}),
      runScrape: (url) => {
        if (!charge(1)) return { ok: false, url, error: EXHAUSTED, transport: route, cmd: 'stub' };
        record.pages.push(url);
        if (url === broken) return { ok: false, url, error: 'HTTP 500', transport: route, cmd: 'stub' };
        return { ...stubAdapter().runScrape(url), transport: route, ...(url === gone ? { statusCode: 404 } : {}) };
      },
      search: (query) => answer(route, query, 2),
    };
    record.serpapi = { name: 'serpapi', search: (query) => answer('serpapi', query, 0) };
    return record;
  },
  urls: ['one', 'two', 'three'].map((name) => `https://docs.example/${name}`),
  free: { q: 'rate limits free', why: 'U-1' },
  paid: { q: 'rate limits paid', why: 'U-2' },
  burst: { q: 'rate limits burst', why: 'U-3' },
  marked: { q: '"rate limits" (all plans)', why: 'U-3' },
  // The words of a run that repeats nothing by being run again, of one that does so without --force, and of one that needs its own plan.
  again: /^To .*, run the same command again(, up to .* a run)?\.$/,
  plain: /^To .*, run the same command again without --force\.$/,
  alone: /^To .*, save this plan to a file and run the same command with --plan <that file>/,
  // The words in their parts: why the searches among them failed, the line that names the command, and the plan printed below it.
  parts(words) {
    const [, count = '0', reasons = '', line, printed] = /^(?:(\d+) search\(es\) failed, and will fail again while the reason holds:\n((?: {2}.*\n)+))?(.*)\n?([^]*)$/.exec(words);
    return { failed: Number(count), reasons: reasons.split('\n').map((reason) => reason.trim()).filter(Boolean), line, printed };
  },
};

/** Runs each state `[name, plan, how it is run, the words]`, holds its words to the plan and the account, and does what they say until they name nothing more. */
async function followWhatIsLeft(states) {
  const { restLines, refusedLines, planFrom, planProblems: refused } = await import('../lib/research-run.mjs');
  const { account, found, parts } = LEFT;
  for (const [name, own, { force = false, only = [], credits, held = '', gone = '', broken = '', fails, refuses = [], closed = [], perQuery = 2, merged = false, route, unserved = 0 }, said] of states) {
    const dir = makeProject();
    writeText(resolve(dir, PATHS.discovery), ['# Discovery Contract - left over', '', '## Unknowns', '', `| ${HEADERS.unknowns.join(' | ')} |`, `|${HEADERS.unknowns.map(() => '---').join('|')}|`,
      ...['U-1', 'U-2', 'U-3'].map((id) => `| ${id} | what? | why | ${closed.includes(id) ? 'CLOSED' : 'OPEN'} | |`), ''].join('\n'));
    const before = account({ gone, route });
    for (const url of [held, gone].filter(Boolean)) collectOne(dir, url, { runScrape: before.adapter.runScrape, corpus: readCorpus(dir), transportName: before.adapter.name });
    const did = account({ credits, fails, refuses, broken, gone, route });
    const go = (plan, forced, needles) => runResearch(dir, { adapter: did.adapter, ...(merged ? { searchAdapter: did.serpapi, searchAdapters: [did.serpapi, did.adapter] } : {}), plan, force: forced, only: needles, sleep: () => {} });
    const plan = planFrom({ topic: 'left over', depth: 'probe', maxScrapes: 10, refreshDays: 7, limit: 4, perQuery, ...own });

    // The plan alone: the entries this run may ask, the questions they are, and the pages each entry takes of its answer. An entry
    // whose search failed and whose question another entry then had answered takes none (`unserved` counts them). A question
    // every provider refuses for its text has no answer to wait for: it is none of them.
    const mayAsk = plan.queries.filter((query) => (!only.length || only.some((word) => query.q.includes(word))) && (force || !closed.includes(query.why))).slice(unserved);
    const marked = [...new Set(mayAsk.map((query) => query.q))].filter((question) => refuses.includes(question));
    const entries = mayAsk.filter((query) => !marked.includes(query.q));
    const questions = [...new Set(entries.map((query) => query.q))];
    const queued = (asked) => asked.reduce((all, query) => [...all, ...found(query.q).filter((url) => !all.includes(url)).slice(0, perQuery)], [...plan.urls]);
    const pagesOf = (asked) => queued(asked).filter((url) => force || (url !== held && url !== gone));
    const answered = () => questions.filter((question) => did.answers.some((one) => one.endsWith(question)));

    const run = go(plan, force, only);
    const first = [...did.pages];
    const had = answered();
    const served = entries.filter((query) => had.includes(query.q));
    const pages = pagesOf(served).filter((url) => !first.includes(url));
    const open = questions.filter((question) => !had.includes(question));
    const words = restLines(run, plan, { force, only: only.length > 0 });
    const { failed, reasons, line } = parts(words);
    assert.match(line, said, name);
    const down = open.filter((question) => did.down.includes(question));
    assert.deepEqual([failed, reasons.length > 0, reasons.every((reason) => reason.includes('HTTP 503'))], [down.length, down.length > 0, true], `${name}: why its searches failed: ${words}`);
    assert.deepEqual(refusedLines(run).split('\n').slice(1, -1), marked.map((question) => `  ${question} - ${merged ? 'serpapi: leave out the marks; firecrawl-cli: ' : ''}leave out the marks`), `${name}: ${refusedLines(run)}`);
    if (!words) assert.deepEqual([pages, open], [[], []], `${name}: nothing was said to be left`);
    else {
      assert.equal(Number(/fetch the (\d+) page\(s\) left/.exec(line)?.[1] ?? 0), pages.length, `${name}: the pages left: ${line}`);
      assert.equal(Number(/ask the (\d+) search\(es\) left/.exec(line)?.[1] ?? 0), open.length, `${name}: the searches left: ${line}`);
      const budget = Math.min(plan.maxScrapes || pages.length, DEPTH_SCRAPES.probe);
      const most = [pages.length > budget && `${budget} page(s)`, open.length > plan.maxSearches && `${plan.maxSearches} search(es)`].filter(Boolean).join(' and ');
      assert.equal(/, up to (.*) a run\./.exec(line)?.[1] ?? '', most, `${name}: ${line}`);
    }
    // Beside a plan of its own, what the same command would do again: the whole of it where it is forced, else each answered
    // question the plan asks on every run, which is one an unknown of is not CLOSED.
    if (LEFT.alone.test(line) && force) assert.ok(line.endsWith(' The same command alone starts over.'), `${name}: ${line}`);
    else if (LEFT.alone.test(line)) {
      const asked = had.filter((question) => entries.some((query) => query.q === question && !closed.includes(query.why)));
      assert.equal(Number(/ The same command alone asks (\d+) search\(es\) on /.exec(line)?.[1] ?? 0), asked.length, `${name}: ${line}`);
    }
    if (run.stopped) {
      assert.equal(run.stopped.skippedSearches, open.filter((question) => !did.tried.includes(question)).length, `${name}: the searches never attempted`);
      assert.equal(run.stopped.uncollected, queued(served).filter((url) => !first.includes(url)).length, `${name}: the pages never attempted`);
    }

    did.left = 100;
    let turn = { plan, force, only };
    for (let more = words, turns = 0; more; turns += 1) {
      assert.ok(turns < 9, `${name}: still left after ${turns} runs: ${more}`);
      const { line: what, printed } = parts(more);
      if (printed) {
        assert.deepEqual(refused(JSON.parse(printed)), [], name);
        turn = { ...turn, plan: planFrom(JSON.parse(printed)) };
        assert.deepEqual(turn.plan.queries.filter((query) => marked.includes(query.q)), [], `${name}: a search nobody can ask is handed back`);
      }
      if (what.includes('without --force')) turn.force = false;
      if (what.includes('without --only')) turn.only = [];
      more = restLines(go(turn.plan, turn.force, turn.only), turn.plan, { force: turn.force, only: turn.only.length > 0 });
    }
    assert.deepEqual(answered(), questions, `${name}: a question of the plan was never answered`);
    assert.equal(new Set(did.answers).size, did.answers.length, `${name}: an answer was paid for twice: ${did.answers}`);
    assert.deepEqual([...did.pages].sort(), pagesOf(entries).sort(), `${name}: each page of the plan, once`);
  }
}

test('what the summary says of the pages and searches a run left does them, in every state it is printed in', async () => {
  const { restLines, planFrom } = await import('../lib/research-run.mjs');
  const { urls, free, paid, account, again, plain, alone } = LEFT;
  const queries = [free, paid];
  await followWhatIsLeft([
    ['pages the plan names', { urls }, {}, again],
    ['pages the plan names, forced', { urls }, { force: true }, plain],
    ['forced, and the page left has a capture', { urls }, { force: true, held: urls[2] }, alone],
    ['a page failed, and is tried again before the one left', { urls }, { broken: urls[0] }, alone],
    ['pages the plan names, beside a search that would be asked again', { urls, queries: [{ q: 'finds nothing', why: 'U-3' }] }, {}, alone],
    ['pages searches found', { queries }, {}, alone],
    ['pages searches found, forced', { queries }, { force: true }, alone],
    ['one search of two', { queries }, { only: ['paid'], perQuery: 3 }, / and without --only\./],
    ['a plan that fetches no page', { queries: [paid], maxScrapes: 0 }, {}, alone],
    ['stopped at the first search', { urls, queries }, { credits: 0 }, again],
    ['stopped at the first search, forced', { queries }, { credits: 1, force: true }, again],
    ['stopped at the second search', { urls, queries }, { credits: 2 }, alone],
    ['stopped at a page', { queries }, { credits: 5 }, alone],
    ['stopped at a page the plan names, forced', { urls }, { credits: 1, force: true }, plain],
    // Searches over the cap (ADR-0304).
    ['searches over the cap', { queries: [free, paid, LEFT.burst], maxSearches: 1 }, {}, alone],
    ['searches over the cap, and pages over the budget', { urls, queries: [free, paid, LEFT.burst], maxSearches: 1 }, {}, alone],
    ['searches over the cap, forced', { queries, maxSearches: 1 }, { force: true }, alone],
    ['the one search the cap allows failed', { queries, maxSearches: 1 }, { fails: [free.q] }, again],
    ['the first search was refused for its text, and takes no place under the cap', { queries: [LEFT.marked, free], maxSearches: 1 }, { refuses: [LEFT.marked.q] }, /^$/],
  ]);

  // The printed plan is the run's own, less what it did: a page a search found keeps the type the kit gives one, its reason, and
  // that a search found it (ADR-0299).
  const dir = makeProject();
  const plan = planFrom({ topic: 'left over', depth: 'probe', maxScrapes: 10, refreshDays: 7, limit: 4, perQuery: 2, queries });
  const run = runResearch(dir, { adapter: account().adapter, plan });
  const { topic, depth, refreshDays, ...rest } = JSON.parse(restLines(run, plan).split('\n').slice(1).join(''));
  assert.deepEqual([topic, depth, refreshDays, rest.queries], ['left over', 'probe', 7, []]);
  assert.deepEqual(rest.urls, [1, 2].map((n) => ({ url: `https://rate-limits-paid.example/${n}`, type: 'S', why: 'U-2', from: 'search' })));
  // On the GitHub collector's runner the cap is said beside the lines a new dispatch is to be given (ADR-0304).
  for (const [maxSearches, said] of [[1, /that allow them all; a run asks 1 search\(es\) at most\.$/m], [2, /that allow them all\.$/m]]) {
    const capped = planFrom({ topic: 'left over', depth: 'normal', limit: 4, queries: [free, paid, LEFT.burst], maxSearches });
    assert.match(restLines(runResearch(makeProject(), { adapter: account().adapter, plan: capped }), capped, { collector: true }), said);
  }
  // A price is named where Firecrawl is asked to search, beside another provider too, and on no other route.
  for (const meter of ['firecrawl-cli', 'serpapi + firecrawl-cli']) assert.match(restLines({ ...run, searchMeter: meter }, plan), /at up to 2 Firecrawl credits each/, meter);
  for (const meter of ['http-keyless', 'searxng', 'serpapi']) assert.doesNotMatch(restLines({ ...run, searchMeter: meter }, plan), /Firecrawl|credit/, meter);
});

/** Runs `fn` with FETCHPROOF_ALLOW_INTERNAL_REDIRECTS set to `value`, or unset for undefined, and puts back what was there. */
function withInternalSwitch(value, fn) {
  const name = 'FETCHPROOF_ALLOW_INTERNAL_REDIRECTS';
  const before = process.env[name];
  const set = (to) => { if (to === undefined) delete process.env[name]; else process.env[name] = to; };
  set(value);
  try { return fn(); } finally { set(before); }
}

// Fable's review, 2026-12-24, F-2 (ADR-0299): a search result that is an address of this machine's network was fetched by the free
// routes as a page the operator had named, and what it served became a row of the corpus; 0 did not stop an address written out, a
// request's `prefer` let one skip the two-word test, and the plan a stopped run prints handed it to the next run as the operator's own.
const INSIDE = ['http://127.0.0.1:9200/limits', 'http://localhost:3000/limits', 'http://app.localhost/limits', 'http://[fd00::1]/limits', 'http://169.254.169.254/limits', 'http://198.18.0.7/limits'];
const FOUND_OUTSIDE = ['https://docs.example.com/limits', 'https://help.example.com/limits', 'https://third.example.com/limits'];
const foundByRank = (urls) => urls.map((url, i) => ({ url, title: 'service rate limits', description: 'the rate limits', position: i + 1 }));
/** An adapter that finds `results` and keeps the URL and the options of each page it is asked for; `pages` is how many it has credits for. */
function findingAdapter(results, { pages = 99 } = {}) {
  const asked = [];
  const runScrape = (url, ...options) => {
    if (asked.length >= pages) return { ok: false, url, error: EXHAUSTED, transport: 'firecrawl-cli', cmd: 'stub' };
    asked.push([url, ...options]);
    return { ...stubAdapter().runScrape(url), transport: 'firecrawl-cli' };
  };
  return { ...stubAdapter({ results: foundByRank(results) }), name: 'firecrawl-cli', creditsExhausted: exhaustingAdapter().creditsExhausted, asked, runScrape };
}

test('a page a search found inside this machine\'s network is passed over by name, costs nothing, and the next best takes its place', () => {
  const public_ = { allowInternalRedirects: false };
  for (const [value, options, prefer] of [[undefined, { ...public_, allowMadeUpAddresses: true }, []], ['0', public_, ['127.0.0.1', '198.18.0.7']], ['yes', public_, []]]) {
    const dir = makeProject();
    const adapter = findingAdapter([...INSIDE, ...FOUND_OUTSIDE]);
    const lines = [];
    const plan = { topic: 't', depth: 'normal', maxScrapes: 9, refreshDays: 30, limit: 9, perQuery: 2, prefer, queries: ['service rate limits', 'rate limits of the service'].map((q) => ({ q, why: 'U-1' })), urls: [] };
    const run = withInternalSwitch(value, () => runResearch(dir, { adapter, plan, log: (line) => lines.push(line) }));
    assert.deepEqual(adapter.asked, FOUND_OUTSIDE.map((url) => [url, options]), `${value}: the pages fetched, and how`);
    // Two a search, as it picks two; one that both searches found is named once.
    const said = lines.filter((line) => line.includes('passed over'));
    assert.deepEqual([said.length, new Set(said).size], [4, 4], lines.join('\n'));
    for (const line of said) assert.match(line, /passed over http\S+ - .*FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1/);
    assert.deepEqual([run.spent, run.failed, run.rest.urls], [3, 0, []], `${value}: a page passed over was charged, or left`);
    assert.equal(run.results.filter((r) => r.status === 'skipped' && /is an internal address|is this machine:/.test(r.reason)).length, 4, JSON.stringify(run.results));
    const written = [PATHS.ledger, PATHS.usage].map((file) => readText(resolve(dir, file)));
    for (const url of INSIDE) assert.ok(!written[0].includes(url) && !(readText(resolve(dir, PATHS.evidence)) ?? '').includes(url), `${url} is in the corpus`);
    assert.equal(JSON.parse(written[1].trim()).searchOutcomes[0].passedOver.length, 2, 'the usage row does not say what was passed over');
  }
  // One that a search found among pages inside alone fetches nothing, and is no failure.
  const only = findingAdapter(INSIDE);
  const run = withInternalSwitch(undefined, () => runResearch(makeProject(), { adapter: only, plan: { topic: 't', depth: 'normal', maxScrapes: 9, refreshDays: 30, limit: 9, perQuery: 2, prefer: [], queries: ['service rate limits'], urls: [] } }));
  assert.deepEqual([only.asked, run.spent, run.collected, run.failed], [[], 0, 0, 0]);
});

test('a page of this machine\'s network is fetched where the operator names it, found by a search too or not, and any found one with the switch at 1', () => {
  const named = INSIDE.slice(0, 2);
  const plan = { topic: 't', depth: 'normal', maxScrapes: 9, refreshDays: 30, limit: 9, perQuery: 1, prefer: [], queries: ['service rate limits'], urls: named.map((url) => ({ url, type: 'P', why: 'U-1' })) };
  const lines = [];
  const adapter = findingAdapter([...named, FOUND_OUTSIDE[0]]);
  withInternalSwitch(undefined, () => runResearch(makeProject(), { adapter, plan, log: (line) => lines.push(line) }));
  assert.deepEqual(adapter.asked, [...named.map((url) => [url]), [FOUND_OUTSIDE[0], { allowInternalRedirects: false, allowMadeUpAddresses: true }]], 'a page the plan names was held to a found page\'s rule');
  assert.ok(!lines.some((line) => line.includes('passed over')), lines.join('\n'));
  const lifted = findingAdapter(INSIDE);
  withInternalSwitch('1', () => runResearch(makeProject(), { adapter: lifted, plan: { ...plan, urls: [], perQuery: 6 } }));
  assert.deepEqual(lifted.asked, INSIDE.map((url) => [url, {}]), 'the operator\'s 1 did not lift the rule');
});

test('the plan a stopped run prints says which pages a search found, and the run that takes it up holds them to the same rule', async () => {
  const { restLines, planFrom } = await import('../lib/research-run.mjs');
  const plan = planFrom({ topic: 't', depth: 'normal', maxScrapes: 9, refreshDays: 30, limit: 9, perQuery: 2, queries: [{ q: 'service rate limits', why: 'U-2' }], urls: [{ url: 'http://10.0.0.5/ours', type: 'P', why: 'U-1' }] });
  const first = findingAdapter([INSIDE[0], ...FOUND_OUTSIDE], { pages: 0 });
  const run = withInternalSwitch(undefined, () => runResearch(makeProject(), { adapter: first, plan }));
  assert.equal(run.stopped?.provider, 'firecrawl-cli');
  const printed = JSON.parse(restLines(run, plan).split('\n').slice(1).join(''));
  assert.deepEqual(printed.urls, [{ url: 'http://10.0.0.5/ours', type: 'P', why: 'U-1' }, ...FOUND_OUTSIDE.slice(0, 2).map((url) => ({ url, type: 'S', why: 'U-2', from: 'search' }))]);
  // Taken up, with an address inside that an older run's list could hold: marked, it is passed over and is not left again.
  const second = findingAdapter([]);
  const again = withInternalSwitch(undefined, () => runResearch(makeProject(), { adapter: second, plan: planFrom({ ...printed, urls: [...printed.urls, { url: INSIDE[0], type: 'S', why: 'U-2', from: 'search' }] }) }));
  const found = { allowInternalRedirects: false, allowMadeUpAddresses: true };
  assert.deepEqual(second.asked, [['http://10.0.0.5/ours'], ...FOUND_OUTSIDE.slice(0, 2).map((url) => [url, found])]);
  assert.deepEqual([again.spent, again.rest.urls], [3, []]);
  // Listed as found and by the operator too, in either order, it is the operator's.
  const [marked, own] = [{ url: INSIDE[0], type: 'S', why: 'U-2', from: 'search' }, { url: INSIDE[0], type: 'P', why: 'U-1' }];
  for (const urls of [[marked, own], [own, marked]]) {
    const third = findingAdapter([]);
    withInternalSwitch(undefined, () => runResearch(makeProject(), { adapter: third, plan: planFrom({ ...printed, urls }) }));
    assert.deepEqual(third.asked, [[INSIDE[0]]]);
  }
});

// Round 4 (2026-12-24), finding 2: only a search refused for credits was left. One that timed out, met a server's error, a rate
// limit or DuckDuckGo's bot check was in no plan and in no word: with pages left beside it the plan named "nothing else", and a
// stopped run could say that nothing of the plan was left while one of its searches had no answer.
test('a search that failed for another cause than credits is left too, and the words that name it have it answered', async () => {
  const { urls, free, paid, burst, again, alone } = LEFT;
  await followWhatIsLeft([
    ['a search failed, and nothing else is left', { queries: [free] }, { fails: [free.q] }, again],
    ['a search failed beside pages left', { queries: [free, paid, burst] }, { fails: [burst.q] }, alone],
    ['a search failed beside pages the plan names', { urls, queries: [free] }, { fails: [free.q] }, again],
    ['a search failed, and an answered one is asked on every run', { queries: [free, { q: 'finds nothing', why: 'U-3' }] }, { fails: [free.q] }, alone],
    ['a search failed, forced', { urls: urls.slice(0, 1), queries: [free] }, { fails: [free.q], force: true }, alone],
    ['a search failed, then the account was empty', { queries: [free, paid, burst] }, { fails: [free.q], credits: 0 }, again],
    ['a search failed, then the account stopped the run at a page', { queries: [free, paid] }, { fails: [paid.q], credits: 3 }, alone],
    ['a search failed on both providers, then one answered and the other was empty', { queries: [free, paid] }, { fails: [`serpapi ${free.q}`, `firecrawl-cli ${free.q}`], credits: 0, merged: true }, alone],
    ['a search met the bot check of a free route', { queries: [free, paid] }, { fails: [paid.q], route: 'http-keyless' }, alone],
    // Round 5 (2026-12-24), finding 13: counted as answered by nobody, the one that found nothing was asked, and paid for, again.
    ['a search failed, forced, beside one that found nothing', { queries: [{ q: 'finds nothing', why: 'U-3' }, free] }, { fails: [free.q], force: true }, alone],
  ]);
});

// Round 5 (2026-12-24), finding 1: with every search that has no answer left, one the kit refuses for its text was too, and the
// command printed for it had it refused on every run. It is named apart, once, with its reason, and no plan hands it back.
test('a search refused for its text is not left: it is named once, to be reworded, and no words hand it back', async () => {
  const { urls, free, paid, marked, again, alone } = LEFT;
  const refuses = [marked.q];
  await followWhatIsLeft([
    ['nothing else is left', { queries: [marked] }, { refuses }, /^$/],
    ['written for two unknowns', { queries: [marked, { ...marked, why: 'U-2' }] }, { refuses }, /^$/],
    ['beside an answered search', { urls: urls.slice(0, 1), queries: [marked, { q: 'finds nothing', why: 'U-1' }] }, { refuses }, /^$/],
    ['beside pages the plan names', { urls, queries: [marked] }, { refuses }, again],
    ['beside pages searches found', { queries: [marked, free, paid] }, { refuses }, alone],
    ['beside a search that failed', { queries: [marked, free] }, { refuses, fails: [free.q] }, again],
    ['forced', { urls: urls.slice(0, 1), queries: [marked, free] }, { refuses, fails: [free.q], force: true }, alone],
    ['the account was empty at the next', { queries: [marked, free] }, { refuses, credits: 0 }, again],
    ['written for two unknowns, and the account was empty between them', { queries: [marked, free, { ...marked, why: 'U-2' }] }, { refuses, credits: 0 }, again],
    ['refused by both providers', { queries: [marked, free] }, { refuses, merged: true }, /^$/],
    ['refused by one provider while the other was down', { queries: [marked] }, { refuses: [`firecrawl-cli ${marked.q}`], fails: [`serpapi ${marked.q}`], merged: true }, again],
    ['refused by one provider and answered by the other', { queries: [marked] }, { refuses: [`firecrawl-cli ${marked.q}`], merged: true }, /^$/],
  ]);
});

// Round 4, findings 5 and 18. With one question written for two unknowns and a stop between them, the plan bought its answer
// again; and a stopped run that counted a page the cache holds, one remembered as gone, or a CLOSED unknown's search as left,
// or never said how many pages a run takes, passed every test.
test('a question is one search however many unknowns it is written for, and what the same plan would pass over is not left', async () => {
  const { urls, free, paid, again, plain, alone } = LEFT;
  const queries = [free, paid];
  const twice = [free, { ...free, why: 'U-3' }];
  await followWhatIsLeft([
    ['the stop between its two entries', { queries: [free, paid, twice[1]] }, { credits: 2 }, alone],
    ['the stop at its first entry', { queries: twice }, { credits: 0 }, again],
    ['one of its unknowns CLOSED, forced', { urls, queries: [{ q: 'finds nothing', why: 'U-1' }, { q: 'finds nothing', why: 'U-3' }] }, { force: true, closed: ['U-1'] }, alone],
    ['its one search is for a CLOSED unknown, forced', { urls, queries: [{ q: 'finds nothing', why: 'U-3' }] }, { force: true, closed: ['U-3'] }, plain],
    ['failed for its first entry, answered for its second', { queries: twice }, { fails: [free.q], unserved: 1 }, /^$/],
    ['failed for both its entries', { queries: twice }, { fails: [`firecrawl-cli ${free.q}`, free.q] }, again],
    ['more pages left than one run fetches', { queries }, { perQuery: 4 }, alone],
    ['stopped, and a page it names is held', { urls, queries }, { credits: 0, held: urls[2] }, again],
    ['stopped, and a page it names is remembered as gone', { urls, queries }, { credits: 0, gone: urls[1] }, again],
    ['stopped, and a search is for a CLOSED unknown', { urls, queries }, { credits: 0, closed: ['U-2'] }, again],
    ['stopped, forced, over a page held, one gone and a CLOSED unknown', { urls, queries }, { credits: 0, force: true, held: urls[2], gone: urls[1], closed: ['U-2'] }, again],
  ]);
});

// Found 2026-10-01 (break-test, PR #180): the capture's own path was trusted. A corpus checked
// out from someone else can carry a link at the name the collector will generate - dangling,
// it was followed and the page was CREATED outside the project; pointing at a file, that file
// was read for the duplicate check - or a research/raw that is itself a link out, and every
// capture was written there. The name is the kit's: a link there is refused, as is a folder
// whose real path leaves the project. A project that merely LIVES under a link (macOS /tmp
// is one) is judged by real path and still writes.
test('a capture is never written or read through a link out of the project, and a linked project still writes', () => {
  const url = 'https://x.invalid/linked';
  const date = '2026-10-01';
  const elsewhere = tempDir('fp-capture-outside-');
  const victim = path.join(elsewhere, 'victim.txt');
  fs.writeFileSync(victim, 'DO NOT TOUCH\n');
  const name = (dir) => resolve(dir, `${PATHS.raw}/${captureName(url, { date })}`);
  const refused = (err) => err?.code === 'OUTSIDE_PROJECT' && /link/.test(err.message);

  const dangling = makeProject();
  requireSymlink(path.join(elsewhere, 'created.md'), name(dangling), 'a capture name that is a link out of the project');
  assert.throws(() => writeRaw(dangling, { url, markdown: PAGE, statusCode: 200 }, { date }), refused);
  assert.equal(fs.existsSync(path.join(elsewhere, 'created.md')), false, 'the capture was created outside the project');

  const pointing = makeProject();
  requireSymlink(victim, name(pointing), 'a capture name that is a link out of the project');
  assert.throws(() => writeRaw(pointing, { url, markdown: PAGE, statusCode: 200 }, { date }), refused);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'DO NOT TOUCH\n');

  const linkedRaw = makeProject();
  fs.rmSync(resolve(linkedRaw, PATHS.raw), { recursive: true, force: true });
  fs.mkdirSync(path.join(elsewhere, 'raw'));
  fs.symlinkSync(path.join(elsewhere, 'raw'), resolve(linkedRaw, PATHS.raw), 'junction');
  assert.throws(() => writeRaw(linkedRaw, { url, markdown: PAGE, statusCode: 200 }, { date }), refused);
  assert.deepEqual(fs.readdirSync(path.join(elsewhere, 'raw')), [], 'a capture was written through a linked research/raw');

  const real = makeProject();
  const viaLink = path.join(tempDir('fp-linked-project-'), 'project');
  fs.symlinkSync(real, viaLink, 'junction');
  const entry = writeRaw(viaLink, { url, markdown: PAGE, statusCode: 200 }, { date });
  assert.ok(fs.existsSync(resolve(real, entry.file)), 'a project reached through a link could not write its own capture');
});

// Found 2026-10-01 (break-test, PR #180): front matter is one field per line, and the values
// came from the adapter as they were - so a page title "T\nurl: https://attacker.invalid/\n
// retrieved: 1999-01-01" wrote two more fields, and the corpus indexed the capture under a URL
// and date the ledger never recorded. Each value is one line now; the page itself is evidence
// and stays byte for byte.
test('a value with a line break cannot add a field to a capture\'s front matter', async () => {
  const { parseCapture } = await import('../lib/corpus.mjs');
  const dir = makeProject();
  const url = 'https://x.invalid/metadata';
  const body = `${PAGE}\nretrieved: 1999-01-01\nurl: https://in-the-body.invalid/\n`;
  const entry = writeRaw(dir, {
    url,
    title: 'A title\nurl: https://attacker.invalid/claimed\r\nretrieved: 1999-01-01',
    cmd: 'collector\ntransport: forged',
    statusCode: '200\ncompleteness: full',
    transport: 'stub',
    completeness: 'partial',
    omitted: 'first line\nsecond line',
    markdown: body,
  }, { date: '2026-10-01' });
  const text = readText(resolve(dir, entry.file));
  const { front } = parseCapture(text);
  assert.equal(front.url, url, 'a title replaced the URL the capture records');
  assert.equal(front.retrieved, '2026-10-01');
  assert.equal(front.transport, 'stub');
  assert.equal(front.completeness, 'partial');
  for (const key of ['title', 'command', 'omitted', 'statusCode']) assert.doesNotMatch(String(front[key]), /[\r\n]/, `${key} spans lines`);
  assert.ok(text.endsWith(`---\n${body}\n`), 'the page body was changed');
  assert.equal(readCorpus(dir).captures.byUrl.get(url)?.file, entry.file, 'the corpus does not index the capture under its own URL');
});

// Found 2026-10-01 (break-test, PR #180): the wait came straight from the vendor's text, and
// "retry after 999999999999s" is 31,000 years - slept in collectOne and searchPatiently while
// the corpus lock is held, so every other run on this project would wait too. A minute clears
// a per-minute window, which is what the documented limit is.
test('a vendor-stated rate-limit wait is capped at one minute', () => {
  assert.equal(rateLimitWaitMs('Rate limit exceeded; please retry after 999999999999s'), 60_000);
  assert.equal(rateLimitWaitMs('Rate limit exceeded; retry after 59s'), 60_000, 'a stated wait under the cap is kept');
  assert.equal(rateLimitWaitMs('Rate limit exceeded; retry after 5s'), 6_000);
});

// Found 2026-10-01 (break-test, PR #180): a search result's URL is the vendor's text, and
// selectCandidates queued `javascript:` and `file:` rows beside real pages - the browser
// transport hands a queued URL to Chromium as it is. Plan URLs were checked; search results
// were not. Only an http(s) URL with a host reaches a fetch adapter.
test('only an http(s) search result with a host is queued for a fetch', () => {
  const rows = ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<b>x</b>', 'ftp://ftp.example/r', 'https://', 'not a url',
    'https://docs.example.com/rate-limits', 'http://plain.example/rate-limits']
    .map((url) => ({ url, title: 'Rate limits' }));
  assert.deepEqual(selectCandidates(rows, { perQuery: 10 }).map((row) => row.url),
    ['https://docs.example.com/rate-limits', 'http://plain.example/rate-limits']);
});

// Found 2026-10-02 committing a decision corpus: a keyless capture of copyright.gov carried
// the CR bytes the page was served with, the ledger hashed them, and the scaffold's own
// .gitattributes (research/raw/* text eol=lf) made git store the file as LF - so a fresh
// clone failed handoff with "does not match the hash recorded at fetch" on a capture nobody
// had touched. The attributes file says what the design assumed: the hash is over LF bytes.
// The writer now makes that true, whatever the transport received.
test('a capture is written with LF line endings only, so git normalisation cannot change the bytes the ledger hashed', () => {
  const dir = makeProject();
  const entry = writeRaw(dir, { url: 'https://x.invalid/crlf', markdown: '# Title\r\n\r\nline one\r\nline two\rline three\n', cmd: 'x', transport: 'http-keyless', completeness: 'full' });
  const text = readText(resolve(dir, entry.file));
  assert.equal(text.includes('\r'), false, 'a CR survived into the capture');
  assert.ok(text.includes('\n---\n# Title\n\nline one\nline two\nline three\n'), JSON.stringify(text.slice(-60)));
  assert.equal(entry.bytes, Buffer.byteLength('# Title\n\nline one\nline two\nline three\n', 'utf8'), 'bytes counts the normalised body');
});

// ADR-0139: a vendor's cached answer travels into the capture's front matter and the ledger.
test('ADR-0139: a cached vendor answer is written into the capture and its ledger entry', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/cached';
  const scrape = (u) => ({ ok: true, url: u, title: 'Cached', markdown: `# Cached\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`, statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}`, cacheState: 'hit', cachedAt: '2026-10-02T16:46:39.718Z' });
  const outcome = collectOne(dir, url, { runScrape: scrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(outcome.status, 'collected', outcome.reason);
  const capture = readText(resolve(dir, outcome.entry.file));
  assert.match(capture, /^cacheState: hit$/m, capture.slice(0, 400));
  assert.match(capture, /^cachedAt: 2026-10-02T16:46:39\.718Z$/m);
  const entry = readCorpus(dir).ledger.entries.at(-1);
  assert.equal(entry.cacheState, 'hit');
  assert.equal(entry.cachedAt, '2026-10-02T16:46:39.718Z');
  // A live answer writes neither field.
  const live = collectOne(dir, 'https://x.invalid/live', { runScrape: (u) => ({ ...scrape(u), cacheState: '', cachedAt: '' }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.doesNotMatch(readText(resolve(dir, live.entry.file)), /cacheState|cachedAt/);
  assert.equal('cacheState' in readCorpus(dir).ledger.entries.at(-1), false);
});

// ADR-0140 (gap audit 2026-10-03, rank 3): the text a capture was converted from is kept beside
// it as `<capture>.source.html`, named and hashed in the ledger, verified like the capture,
// and never a capture itself.
test('ADR-0140: a source is written beside the capture, named in the ledger, verified, and never indexed as a capture', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/limits';
  const html = `<html>\r\n<body><main><p>${'The free plan allows 10 requests per minute. '.repeat(40)}</p></main></body>\r\n</html>`;
  const scrape = (u) => ({ ok: true, url: u, title: 'Limits', markdown: `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`, source: html, statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  const outcome = collectOne(dir, url, { runScrape: scrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(outcome.status, 'collected', outcome.reason);
  const sibling = outcome.entry.file.replace(/\.md$/, '.source.html');
  const kept = readText(resolve(dir, sibling));
  assert.equal(kept, html.replace(/\r\n/g, '\n'), 'the source is kept LF-folded, like the body');
  const corpus = readCorpus(dir);
  const entry = corpus.ledger.entries.at(-1);
  assert.equal(entry.source, sibling);
  assert.equal(entry.sourceSha256, bodyHashOf(dir, sibling));
  assert.equal(corpus.captures.entries.some((e) => e.file === sibling), false, 'a source is not a capture');
  assert.deepEqual(corpus.problems.filter((p) => /source/.test(JSON.stringify(p))), []);
  assert.equal(verifyLedger(dir, { corpus }).ok, true, JSON.stringify(verifyLedger(dir, { corpus }).problems));
  // The gate names nothing about the sibling: not uncited, not dangling.
  const { runChecks } = checksModule;
  const findings = runChecks(corpus, { localHooksPath: null }).filter((f) => /source\.html/.test(f.detail));
  assert.deepEqual(findings, [], JSON.stringify(findings));

  // Edited after the fetch: refused by name, like a capture. Deleted: missing, like a capture.
  writeText(resolve(dir, sibling), `${kept}<!-- edited -->`);
  const edited = verifyLedger(dir, { corpus: readCorpus(dir) });
  assert.ok(edited.problems.some((p) => p.rule === 'body-unmodified' && p.file === sibling), JSON.stringify(edited.problems));
  fs.unlinkSync(resolve(dir, sibling));
  const gone = verifyLedger(dir, { corpus: readCorpus(dir) });
  assert.ok(gone.problems.some((p) => p.rule === 'raw-missing' && p.file === sibling), JSON.stringify(gone.problems));
});

test('ADR-0140: no source is kept for a verbatim answer, an absent one, an oversized one, or a sibling that already differs', () => {
  const dir = makeProject();
  const markdown = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`;
  const base = (u, extra) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}`, ...extra });
  const entryOf = () => readCorpus(dir).ledger.entries.at(-1);
  const verbatim = collectOne(dir, 'https://x.invalid/text', { runScrape: (u) => base(u, { source: markdown }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(verbatim.status, 'collected');
  assert.equal('source' in entryOf(), false, 'a source that is the capture is not kept twice');
  assert.equal(fs.existsSync(resolve(dir, verbatim.entry.file.replace(/\.md$/, '.source.html'))), false);
  const absent = collectOne(dir, 'https://x.invalid/none', { runScrape: (u) => base(u, {}), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal('source' in entryOf(), false);
  assert.equal(fs.existsSync(resolve(dir, absent.entry.file.replace(/\.md$/, '.source.html'))), false);
  const big = collectOne(dir, 'https://x.invalid/big', { runScrape: (u) => base(u, { source: `<p>${'x'.repeat(CAPTURE_MAX_BYTES + 10)}</p>` }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(big.status, 'collected', 'an oversized source does not refuse the capture');
  assert.equal('source' in entryOf(), false);
  // Same markdown, same day, a different source: the capture file is reused and the sibling
  // is not overwritten; the second fetch names no source.
  const first = collectOne(dir, 'https://x.invalid/same', { runScrape: (u) => base(u, { source: '<html>one</html>' }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  const sibling = first.entry.file.replace(/\.md$/, '.source.html');
  assert.equal(readText(resolve(dir, sibling)), '<html>one</html>');
  const second = collectOne(dir, 'https://x.invalid/same', { runScrape: (u) => base(u, { source: '<html>two</html>' }), corpus: readCorpus(dir), force: true, transportName: 'stub-transport' });
  assert.equal(second.entry.file, first.entry.file, 'identical text reuses the capture');
  assert.equal(readText(resolve(dir, sibling)), '<html>one</html>', 'the first source stands');
  assert.equal('source' in entryOf(), false, 'the second fetch names no source it did not write');
  assert.equal(verifyLedger(dir, { corpus: readCorpus(dir) }).ok, true);
});


// Breaker review of bed6bc0 (2026-10-04): a link planted at the sibling's name made `writeSource`
// throw AFTER the capture was written, leaving an orphan capture with no ledger entry that the
// next run took for a cache hit; and an oversized source vanished without a trace.
// Breaker finding (2026-10-04): a link planted at the sibling's name. Two links, because
// they test two different guards: a DANGLING link is caught only by the path check (a
// write through it would create a file outside the project), while a link to an existing
// file is also caught by the "sibling already differs" rule. The targets live in the
// test's own scratch, never at a fixed host path - Windows stores a POSIX absolute target
// resolved against the current drive (`/etc/hostname` read back as `D:\etc\hostname`, CI
// 2026-10-04) - so the assertions compare real paths, and the links are made through
// requireSymlink: a host that refuses file symlinks reports UNSUP, not red.
test('ADR-0140: a sibling that cannot be written leaves the fetch ledgered without a source', () => {
  const markdown = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`;
  const base = (u, extra) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}`, ...extra });
  const elsewhere = tempDir('fp-source-outside-');
  const collect = (dir, url) => {
    const outcome = collectOne(dir, url, { runScrape: (u) => base(u, { source: '<html>x</html>' }), corpus: readCorpus(dir), transportName: 'stub-transport' });
    assert.equal(outcome.status, 'collected', outcome.reason);
    const entry = readCorpus(dir).ledger.entries.at(-1);
    assert.equal(entry.raw, outcome.entry.file, 'the fetch is in the ledger');
    assert.equal('source' in entry, false, 'a sibling that could not be written is not named');
    assert.match(entry.sourceOmitted, /outside|link|not kept/i, entry.sourceOmitted);
    assert.equal(verifyLedger(dir, { corpus: readCorpus(dir) }).ok, true);
    return entry;
  };
  const siblingName = (url) => captureName(url, { date: today(), title: 'Limits' }).replace(/\.md$/, '.source.html');

  const dangling = makeProject();
  const url = 'https://x.invalid/dangling';
  const danglingLink = resolve(dangling, `${PATHS.raw}/${siblingName(url)}`);
  requireSymlink(path.join(elsewhere, 'created.html'), danglingLink, 'a source name that is a link out of the project');
  const entry = collect(dangling, url);
  assert.match(entry.sourceOmitted, /could not be written/, 'a dangling link is refused by the path guard, not by content');
  assert.equal(fs.existsSync(path.join(elsewhere, 'created.html')), false, 'the source was written through the link, outside the project');
  assert.equal(fs.lstatSync(danglingLink).isSymbolicLink(), true, 'the link was replaced');

  const pointing = makeProject();
  const victim = path.join(elsewhere, 'victim.txt');
  fs.writeFileSync(victim, 'DO NOT TOUCH\n');
  const url2 = 'https://x.invalid/pointing';
  const link = resolve(pointing, `${PATHS.raw}/${siblingName(url2)}`);
  requireSymlink(victim, link, 'a source name that is a link out of the project');
  collect(pointing, url2);
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true, 'the link was replaced');
  assert.equal(fs.realpathSync(link), fs.realpathSync(victim), 'the link was redirected');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'DO NOT TOUCH\n', 'the link was followed');
});

test('ADR-0140: an oversized source is not kept, and the omission names the limit', () => {
  const dir = makeProject();
  const markdown = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`;
  const big = collectOne(dir, 'https://x.invalid/big', { runScrape: (u) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}`, source: `<p>${'x'.repeat(CAPTURE_MAX_BYTES + 10)}</p>` }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(big.status, 'collected', big.reason);
  const bigEntry = readCorpus(dir).ledger.entries.at(-1);
  assert.equal('source' in bigEntry, false);
  assert.match(bigEntry.sourceOmitted, /CAPTURE_MAX_BYTES|MB/, bigEntry.sourceOmitted);
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.raw)).filter((f) => f.endsWith('.source.html')), [], 'an oversized source was written');
  assert.equal(verifyLedger(dir, { corpus: readCorpus(dir) }).ok, true);
});

// Break-test pass 4, F4 (2026-10-04): `verifyLedger` skipped the hash check for ANY named file
// whose entry carried no hash - a rule written for captures of the first ledgers, which have
// none. A rechained ledger that names a source but drops its `sourceSha256` therefore passed
// with the sibling altered: a verifier that cannot verify a source must say so, never nod.
test('ADR-0140: a ledger entry that names a source without its hash is refused, not skipped', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/unhashed';
  const markdown = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`;
  const outcome = collectOne(dir, url, { runScrape: (u) => ({ ok: true, url: u, title: 'Limits', markdown, source: '<html>x</html>', statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` }), corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(outcome.status, 'collected', outcome.reason);
  const ledger = resolve(dir, 'research/raw/.fetches.jsonl');
  const entries = readText(ledger).trim().split('\n').map((line) => JSON.parse(line));
  const last = entries.at(-1);
  assert.ok(last.source && last.sourceSha256, 'the fixture entry names a hashed source');
  delete last.sourceSha256;
  last.entrySha256 = entryHash(last);                       // a forged chain, rehashed so chain-intact holds
  fs.writeFileSync(ledger, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  fs.writeFileSync(resolve(dir, last.source), '<html>TAMPERED</html>\n');
  const chain = verifyLedger(dir, { corpus: readCorpus(dir) });
  assert.equal(chain.ok, false, 'an unhashed source passed verification with its sibling altered');
  const named = chain.problems.filter((p) => p.file === last.source);
  assert.ok(named.some((p) => p.rule === 'body-unmodified' && p.kind === 'unhashed'), JSON.stringify(chain.problems));
});

// Mutation audit (2026-10-04): the guard against a sibling name that is the capture's own.
test('ADR-0140: writeSource never writes at the capture\'s own path', () => {
  const dir = makeProject();
  assert.equal(writeSource(dir, 'research/raw/2026-01-01-x.txt', '<html>src</html>', 'md body'), null);
  assert.equal(fs.existsSync(resolve(dir, 'research/raw/2026-01-01-x.txt')), false);
});

function searchCacheFixture({ seedDate = '2026-08-01', fresherAlias = false, force = false,
  searchAlias = false, extraPage = false, duplicateQueries = false, explicitExtra = false } = {}) {
  const dir = makeProject();
  const known = 'https://x.invalid/rate-limits';
  const alias = 'http://www.x.invalid/rate-limits/';
  const extra = 'https://y.invalid/rate-limits';
  const now = new Date('2026-10-08T12:00:00Z');
  const seed = (url, date) => collectOne(dir, url, {
    corpus: readCorpus(dir), runScrape: stubAdapter().runScrape, transportName: 'stub-transport',
    date, now: new Date(`${date}T12:00:00Z`), force: true,
  });
  assert.equal(seed(known, seedDate).status, 'collected');
  if (fresherAlias) assert.equal(seed(alias, '2026-10-08').status, 'collected');
  const corpus = readCorpus(dir);
  const searchUrl = searchAlias ? alias : known;
  const before = cacheDecision(corpus.captures, searchUrl, { refreshDays: 30, force, now });
  if (fresherAlias) assert.equal(cacheDecision(corpus.captures, alias, { refreshDays: 30, now }).hit, true,
    'the newer alias is fresh while the candidate exact spelling is stale');
  const searches = [];
  const scrapes = [];
  const adapter = {
    name: 'stub-transport',
    search: (query) => {
      searches.push(query);
      return { ok: true, query, cmd: `stub search ${query}`, results: [
        { url: searchUrl, title: 'Rate limits', description: 'Rate limits fixture' },
        ...(extraPage ? [
          { url: extra, title: 'Rate limits', description: 'Rate limits fixture' },
          { url: 'http://www.y.invalid/rate-limits/', title: 'Rate limits', description: 'Rate limits fixture' },
        ] : []),
      ] };
    },
    runScrape: (url) => { scrapes.push(url); return stubAdapter().runScrape(url); },
  };
  const plan = {
    topic: 'Fixture', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 1,
    prefer: ['x.invalid'], urls: explicitExtra ? [extra] : [],
    queries: duplicateQueries ? ['rate limits', 'limits rate'] : ['rate limits'],
  };
  const run = runResearch(dir, { adapter, plan, force, now, date: '2026-10-08', maxRateLimitRetries: 0 });
  assert.equal(verifyLedger(dir).ok, true, 'the synthetic collection must remain ledgered');
  return { run, before, searches, scrapes, searchUrl, extra };
}

test('a stale search-found capture reaches the existing freshness decision under each spelling', () => {
  for (const options of [{}, { searchAlias: true }, { fresherAlias: true }]) {
    const fixture = searchCacheFixture(options);
    assert.equal(fixture.before.reason, 'stale');
    assert.equal(fixture.searches.length, 1);
    assert.deepEqual(fixture.scrapes, [fixture.searchUrl], 'an existing stale capture was removed before cache judgment');
    assert.equal(fixture.run.attempts, 1);
    assert.equal(fixture.run.collected, 1);
  }
});

test('force recollects a search-found fresh capture without changing URL identity', () => {
  for (const searchAlias of [false, true]) {
    const fixture = searchCacheFixture({ seedDate: '2026-10-08', force: true, searchAlias });
    assert.equal(fixture.before.reason, 'forced');
    assert.equal(fixture.searches.length, 1);
    assert.deepEqual(fixture.scrapes, [fixture.searchUrl], 'force searched but silently excluded the page it found');
    assert.equal(fixture.run.attempts, 1);
    assert.equal(fixture.run.collected, 1);
  }
});

// Rank 9 of the 2026-10-04 gap audit: the ledger's `at` for a scrape was `T00:00:00.000Z` - a
// day written as a millisecond instant - while a failed fetch used the real time, so the two
// sorted against each other wrongly. The moment the fetch happened belongs in `at`; the day
// stays in the capture's `retrieved` and in the evidence row.
test('a scrape is stamped with the moment it happened, not midnight of its day', () => {
  const dir = makeProject();
  const when = new Date('2026-10-08T12:34:56.789Z');
  const markdown = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(40)}`;
  const outcome = collectOne(dir, 'https://x.invalid/limits', {
    runScrape: (u) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200,
      transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` }),
    corpus: readCorpus(dir), transportName: 'stub-transport', date: '2026-10-08', now: when,
  });
  assert.equal(outcome.status, 'collected', outcome.reason);
  const entry = readCorpus(dir).ledger.entries.at(-1);
  assert.equal(entry.at, '2026-10-08T12:34:56.789Z', 'the ledger holds the moment, not a midnight placeholder');
  const retrieved = readText(resolve(dir, outcome.entry.file)).match(/^retrieved: (.+)$/m);
  assert.equal(retrieved && retrieved[1], '2026-10-08', 'the day the capture was retrieved stays the day');
});

// Fable's review, 2026-12-24, F-66: every scrape of a run was stamped with the run's start, and a failure with its own time, so a page fetched
// after a failure stood before it, in the timeline and in a WARC. The day of a page's capture and rows is its entry's, across midnight too.
test('each page of a run is stamped with the time its own fetch returned, and its capture and rows with that day', () => {
  const dir = makeProject();
  let time = Date.parse('2026-12-24T23:59:56Z');
  const adapter = { ...stubAdapter(), runScrape: (url) => { time += 3000; return stubAdapter({ fail: url.endsWith('/b') }).runScrape(url); } };
  runResearch(dir, { adapter, clock: () => new Date(time), plan: { depth: 'quick', maxScrapes: 10, refreshDays: 30, queries: [], urls: ['a', 'b', 'c'].map((name) => `https://x.invalid/${name}`) } });
  const { ledger, evidence, captures } = readCorpus(dir);
  assert.deepEqual(ledger.entries.map((e) => [e.op, e.at]), [['scrape', '2026-12-24T23:59:59.000Z'], ['fail', '2026-12-25T00:00:02.000Z'], ['scrape', '2026-12-25T00:00:05.000Z']]);
  const days = ['2026-12-24', '2026-12-25'];
  assert.deepEqual([evidence.map((row) => row.retrieved), captures.entries.map((entry) => entry.retrieved), parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.map((row) => row.Retrieved)], [days, days, days]);

  // Phase 0's pages are stamped so too.
  const mapped = makeProject();
  const results = ['d', 'e'].map((name) => ({ url: `https://x.invalid/${name}`, title: 'Rate limits' }));
  decompose(mapped, { topic: 'Rate limits', adapter: { ...adapter, search: (query) => ({ ok: true, query, results }) }, maxScrapes: 2, clock: () => new Date(time) });
  assert.deepEqual(readCorpus(mapped).ledger.entries.map((e) => e.at), ['2026-12-25T00:00:08.000Z', '2026-12-25T00:00:11.000Z']);
});

test('fresh search hits leave selection room while same-run and plan aliases stay deduplicated', () => {
  const fresh = searchCacheFixture({ seedDate: '2026-10-08' });
  assert.equal(fresh.before.hit, true);
  assert.deepEqual(fresh.scrapes, [], 'a fresh result remains free to reuse');
  assert.equal(fresh.run.attempts, 0);
  for (const explicitExtra of [false, true]) {
    const fixture = searchCacheFixture({ seedDate: '2026-10-08', extraPage: true, duplicateQueries: true, explicitExtra });
    assert.deepEqual(fixture.scrapes, [fixture.extra], 'fresh known results or aliases displaced the one eligible page');
    assert.equal(fixture.searches.length, 2);
    assert.equal(fixture.run.attempts, 1);
    assert.equal(fixture.run.spent, 1);
    assert.equal(fixture.run.overBudget, 0, 'a duplicate must not consume another budget slot');
  }
});

// Independent audit 2026-11-04, F01's residual (ADR-0206): with a second evidence table GitHub
// shows below the one the reader reads, a collection appended its row to the first and numbered it from
// the first's rows, so the new id could repeat one the second holds and a citation of it resolve to
// another page. The collection is refused before it searches or fetches, dry runs too, and under the
// lock before the fetch; nothing is written.
test('a collection refuses before it spends when GitHub shows a second evidence table', () => {
  const dir = makePassingProject();
  const evidence = resolve(dir, PATHS.evidence);
  const head = `| ${HEADERS.evidence.join(' | ')} |\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
  writeText(evidence, `${readText(evidence)}\n## Collected later\n\n${head}\n| E-02 | 2026-11-08 | P | https://example.invalid/other | Another page. | research/raw/other.md |\n`);
  const files = [PATHS.evidence, PATHS.sources, PATHS.ledger];
  const before = files.map((rel) => readText(resolve(dir, rel)));
  let spent = 0;
  const adapter = {
    ...stubAdapter(),
    search: (query) => { spent += 1; return stubAdapter({ results: [{ url: 'https://a.invalid/1' }] }).search(query); },
    runScrape: (url) => { spent += 1; return stubAdapter().runScrape(url); },
  };
  const second = (err) => err.code === 'TABLE_HIDDEN' && err.message.startsWith('refusing to write to research/EVIDENCE.md: the table at line 9 '
    + 'is a second table with the columns of the table at line 3 that the checks read, and GitHub shows both');
  assert.throws(() => collectOne(dir, 'https://a.invalid/new', { corpus: readCorpus(dir), runScrape: adapter.runScrape }), second);
  assert.throws(() => runResearch(dir, { adapter, force: true }), second);
  assert.throws(() => runResearch(dir, { adapter, dryRun: true }), second);
  assert.equal(spent, 0, 'the collection spent before it learned its row would be numbered past a table no check reads');
  assert.deepEqual(files.map((rel) => readText(resolve(dir, rel))), before, 'the collection wrote');
});

// A residual of #442 (2026-11-06): a table whose header holds a column the writer does not write is
// refused by `alignToHeader` (UNSUPPORTED_HEADER), but only as the row is written, after the fetch:
// the capture and its ledger entry stayed on disk with no evidence row, the next run took the capture
// for a cache hit and never wrote one, and research.mjs printed the refusal under a stack, exit 1. The
// collection is refused before it searches or fetches, dry runs too, under the lock before the fetch,
// and in phase 0, naming the file; nothing is written.
test('a collection refuses before it spends when a table\'s header holds a column the writer does not write', () => {
  for (const [rel, from, to] of [[PATHS.evidence, '| Finding |', 'Claim'], [PATHS.sources, '| Used for |', 'Notes']]) {
    const dir = makePassingProject();
    const file = resolve(dir, rel);
    writeText(file, readText(file).replace(from, `| ${to} |`));
    const files = [PATHS.evidence, PATHS.sources, PATHS.ledger, PATHS.map];
    const before = files.map((name) => readText(resolve(dir, name)));
    let spent = 0;
    const adapter = {
      ...stubAdapter(),
      search: (query) => { spent += 1; return stubAdapter({ results: [{ url: 'https://a.invalid/1' }] }).search(query); },
      runScrape: (url) => { spent += 1; return stubAdapter().runScrape(url); },
    };
    const refused = (err) => err.code === 'UNSUPPORTED_HEADER'
      && err.message.startsWith(`refusing to write to ${rel}: the table's header holds "${to}", which is not in the expected set`);
    assert.throws(() => collectOne(dir, 'https://a.invalid/new', { corpus: readCorpus(dir), runScrape: adapter.runScrape }), refused);
    assert.throws(() => runResearch(dir, { adapter, force: true }), refused);
    assert.throws(() => runResearch(dir, { adapter, dryRun: true }), refused);
    // Phase 0 spends too; --force past the fixture's judged map, so the refusal is the one asked.
    assert.throws(() => decompose(dir, { topic: 'Fixture topic', adapter, maxScrapes: 1, force: true }), refused);
    assert.equal(spent, 0, `${rel}: the collection spent before it learned its row could not be written`);
    assert.deepEqual(files.map((name) => readText(resolve(dir, name))), before, `${rel}: the collection wrote`);
  }
});

// Found while fixing that residual (2026-11-09): a header that LACKS a column the writer writes was
// written into, the column's cell dropped with no word - a page collected into an evidence table
// without `Raw` got a row with no capture link, after the fetch was paid for. The writer refuses such
// a header now (ADR-0233), and so do the checks before a collection, which ask the writer's own rule.
test('a collection refuses before it spends when a table\'s header lacks a column the writer writes', () => {
  for (const [rel, name] of [[PATHS.evidence, 'Raw'], [PATHS.sources, 'Used for']]) {
    const dir = makePassingProject();
    const file = resolve(dir, rel);
    const lines = readText(file).split('\n');
    const at = lines.findIndex((line) => line.includes(`| ${name} |`));
    const col = lines[at].split('|').map((cell) => cell.trim()).indexOf(name);
    for (let i = at; i < lines.length && lines[i].trim().startsWith('|'); i += 1) {
      const cells = lines[i].split('|');
      cells.splice(col, 1);
      lines[i] = cells.join('|');
    }
    writeText(file, lines.join('\n'));
    const files = [PATHS.evidence, PATHS.sources, PATHS.ledger, PATHS.map];
    const before = files.map((other) => readText(resolve(dir, other)));
    let spent = 0;
    const adapter = {
      ...stubAdapter(),
      search: (query) => { spent += 1; return stubAdapter({ results: [{ url: 'https://a.invalid/1' }] }).search(query); },
      runScrape: (url) => { spent += 1; return stubAdapter().runScrape(url); },
    };
    const refused = (err) => err.code === 'UNSUPPORTED_HEADER'
      && err.message.startsWith(`refusing to write to ${rel}: the table's header lacks "${name}", which the writer writes`);
    assert.throws(() => collectOne(dir, 'https://a.invalid/new', { corpus: readCorpus(dir), runScrape: adapter.runScrape }), refused);
    assert.throws(() => runResearch(dir, { adapter, force: true }), refused);
    assert.throws(() => runResearch(dir, { adapter, dryRun: true }), refused);
    assert.throws(() => decompose(dir, { topic: 'Fixture topic', adapter, maxScrapes: 1, force: true }), refused);
    assert.equal(spent, 0, `${rel}: the collection spent before it learned its row would lose its ${name} cell`);
    assert.deepEqual(files.map((other) => readText(resolve(dir, other))), before, `${rel}: the collection wrote`);
  }
});

// The fresh-eyes review of #441 and #442 (2026-11-08), M-H1, a regression of #441: the keyless
// converter decodes `&lt;` and `&gt;` in a page's prose, and the collector wrote the sentence into
// the Finding cell as it stood - raw HTML that leaves the browser in a comment, so the reader put
// the evidence table in doubt (ADR-0203, decision 8), the next page's collection was refused with
// TABLE_HIDDEN and the gate's hygiene failed: in CI the paid run was lost. The writers now put a
// backslash before such a `<` (ADR-0207): GitHub shows the same sentence, the table stays judged,
// and a row nobody rewrote still reads as unrewritten.
test('a page whose prose holds raw HTML is collected without putting its table in doubt, and so is the next page', () => {
  const dir = makeProject(undefined, { content: true });
  const BS = String.fromCharCode(92);
  const prose = 'To open a comment in the output, write <?php if ($a > 1) echo "<!--"; ?> before the block and close it the same way after it.';
  const pages = {
    'https://php.example/comments': { title: 'Comments in output', markdown: `# Comments in output\n\n${prose}\n\nMore text about output buffering follows here, long enough to be a page.\n` },
    'https://php.example/second': { title: 'Second page', markdown: '# Second\n\nAn ordinary sentence about output buffering that is long enough to count.\n' },
  };
  const runScrape = (url) => ({ ok: true, url, ...pages[url], statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}` });
  assert.equal(collectOne(dir, 'https://php.example/comments', { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  const next = collectOne(dir, 'https://php.example/second', { runScrape, corpus: readCorpus(dir) });
  assert.equal(next.status, 'collected', 'the next page was refused');
  const table = parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence);
  assert.deepEqual(table.problems, []);
  assert.deepEqual(table.rows.map((r) => r.ID), ['E-01', 'E-02']);
  assert.equal(table.rows[0].Finding, prose.replaceAll('<', `${BS}<`), 'the Finding is the sentence with each `<` escaped');
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.problems.filter((p) => p.kind === 'table-split'), [], 'the gate\'s hygiene would fail');
  assert.deepEqual(findingsReviewState(dir, corpus).unrewritten, ['E-01', 'E-02'], 'a row nobody rewrote read as rewritten');
});

// The same review, M-H1, through a page's title: the collector wrote it into SOURCES.md as it
// stood, the sources table was put in doubt, and the next page was refused there.
test('a page title holding raw HTML leaves the sources table judged, and the next page is collected', () => {
  const dir = makeProject(undefined, { content: true });
  const BS = String.fromCharCode(92);
  const title = 'The <?xml-stylesheet href="a.xsl" type="text/xsl" ?> instruction and <![CDATA[ x > <!-- ]]> sections';
  const markdown = '# Page\n\nAn ordinary first sentence about processing instructions, long enough to be the finding.\n';
  const runScrape = (url) => ({ ok: true, url, title: url.endsWith('/pi') ? title : 'Second page', markdown, statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}` });
  assert.equal(collectOne(dir, 'https://xml.example/pi', { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  assert.equal(collectOne(dir, 'https://xml.example/second', { runScrape, corpus: readCorpus(dir) }).status, 'collected', 'the next page was refused');
  const sources = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources);
  assert.deepEqual(sources.problems, []);
  assert.deepEqual(sources.rows.map((r) => [r.URL, r.Title]),
    [['https://xml.example/pi', title.replaceAll('<', `${BS}<`)], ['https://xml.example/second', 'Second page']]);
});

// The fresh-eyes re-review of ab08129 (2026-11-08), F2, through the collector: a page sentence with a
// bare URL glued to raw HTML - `request http://localhost/<?php ...` - was written with the backslash
// before its `<`, which GitHub's autolink extension took into the link, so the evidence table was in
// doubt again and the next page refused, as M-H1 had done. Now the URL makes no link there (a
// backslash before its `:`), the table is judged, both pages are collected, and a row nobody
// rewrote still reads as unrewritten.
test('a page sentence with a bare URL glued to raw HTML is collected, and so is the next page', () => {
  const dir = makeProject(undefined, { content: true });
  const BS = String.fromCharCode(92);
  const prose = 'To open a comment in the output, request http://localhost/<?php if ($a > 1) echo "<!--"; ?> before the block and close it after.';
  const pages = {
    'https://php.example/one': { title: 'Comments in output', markdown: `# Comments in output\n\n${prose}\n\nMore text about output buffering follows here, long enough to be a page.\n` },
    'https://php.example/two': { title: 'Second page', markdown: '# Second\n\nAn ordinary sentence about output buffering that is long enough to count.\n' },
  };
  const runScrape = (url) => ({ ok: true, url, ...pages[url], statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}` });
  assert.equal(collectOne(dir, 'https://php.example/one', { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  assert.equal(collectOne(dir, 'https://php.example/two', { runScrape, corpus: readCorpus(dir) }).status, 'collected', 'the next page was refused');
  const table = parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence);
  assert.deepEqual(table.problems, []);
  assert.equal(table.rows[0].Finding, prose.replaceAll('<', `${BS}<`).replace('http:', `http${BS}:`));
  assert.deepEqual(findingsReviewState(dir, readCorpus(dir)).unrewritten, ['E-01', 'E-02'], 'a row nobody rewrote read as rewritten');
});

// The re-review of 86ffe70 (2026-11-09), C36d-F2, through a page's title (the code before 86ffe70 wrote the same): the
// reader paired code spans GitHub does not - between runs of 81 backticks, and where cmark-gfm's closer search refuses
// one - so `unglued`, which undoes the links the reader reads, read a URL inside such a span as code and left it
// glued to the escaped `<`: `Docs`, 81 backticks, `http://b.example/z<?x > <!-- ?>`, 81 backticks. GitHub linked it,
// took the backslash in, and hid the second row of EVIDENCE.md and of SOURCES.md and all after it, in both modes,
// while the kit judged both tables (rendered 2026-11-09). The URL is now written with a backslash before its `:`,
// both tables are shown and judged, and the next page is collected; between runs of 80, which GitHub pairs, the URL
// is code, and the title is written as before. On the code before, each URL was written glued.
test('a page title with a URL glued to raw HTML where GitHub pairs no code span is written with no URL glued', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const SQ = String.fromCharCode(39);
  const t = (n) => BT.repeat(n);
  const pi = '<?x > <!-- ?>';
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const glued = `http://b.example/z${pi}`;
  const undone = `http${BS}://b.example/z${esc}`;
  const shapes = [
    (url) => `Docs ${t(81)} ${url} ${t(81)} tail`,
    (url) => `Docs ${t(1)} x ${t(2)}a${t(3)}b${t(2)} ${t(3)}c ${url}${t(3)} d`,
    (url) => `Open a fence with ${t(3)}, quote a backtick as ${t(2)} ${t(1)} ${t(2)}, and see ${t(1)}${url}${t(1)} here`,
    (url, b = '<b>') => `the docs say ${t(2)}use the tags${SQ}${SQ}: ${BT}${b}${BT} and ${BT}${url}${BT} here`,
  ];
  const cases = [
    ...shapes.map((shape) => [shape(glued), shape(undone, `${BS}<b>`)]),
    [`Docs ${t(80)} ${glued} ${t(80)} tail`, `Docs ${t(80)} http://b.example/z${esc} ${t(80)} tail`],
  ];
  for (const [title, written] of cases) {
    const dir = makeProject(undefined, { content: true });
    const runScrape = (url) => ({ ok: true, url, title: url.endsWith('/one') ? title : 'Second page', markdown: '{}', statusCode: 200,
      transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}` });
    assert.equal(collectOne(dir, 'https://docs.example.com/one', { runScrape, corpus: readCorpus(dir) }).status, 'collected');
    assert.equal(collectOne(dir, 'https://docs.example.com/two', { runScrape, corpus: readCorpus(dir) }).status, 'collected', 'the next page was refused');
    const sources = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources);
    const evidence = parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence);
    assert.deepEqual(sources.rows.map((r) => r.Title), [written, 'Second page'], title.slice(0, 40));
    assert.deepEqual(evidence.rows.map((r) => [r.ID, r.Finding]), [['E-01', written], ['E-02', 'Second page']], title.slice(0, 40));
    assert.deepEqual([...sources.problems, ...evidence.problems], [], title.slice(0, 40));
  }
});

// The same re-review, F3: a URL reaches the collector as a builder's request, a remote agent's
// `collect` or a search spelled it, and `https://docs.example.com/<?x><!--?>` was written into both
// URL cells as given: both tables went in doubt and the next page was refused. The cells now hold it
// with its `<` as `%3C`, the next page is collected, and a forced re-fetch that came back unchanged
// still lets its row stand, as the collector compares the URL as it is written.
test('a requested URL holding raw HTML leaves both tables judged, and an unchanged re-fetch lets its row stand', () => {
  const dir = makeProject(undefined, { content: true });
  const url = 'https://docs.example.com/<?x><!--?>';
  const runScrape = (u) => ({ ok: true, url: u, title: 'Docs page', markdown: '# Docs\n\nAn ordinary sentence about the documented limits that is long enough to count.\n',
    statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  assert.equal(collectOne(dir, 'https://docs.example.com/next', { runScrape, corpus: readCorpus(dir) }).status, 'collected', 'the next page was refused');
  assert.deepEqual(readCorpus(dir).problems.filter((p) => p.kind === 'table-split'), []);
  const again = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), force: true });
  assert.match(again.reason, /E-01 stands/, 'an unchanged re-fetch wrote a second row');
  assert.deepEqual(parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).rows.map((r) => [r.ID, r.URL]),
    [['E-01', 'https://docs.example.com/%3C?x>%3C!--?>'], ['E-02', 'https://docs.example.com/next']]);
  assert.equal(parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.length, 2, 'a page has two sources rows');
});

// The fresh-eyes re-review of ab08129, outside its task (the breaker's lead): over a page with no
// title and no sentence the extractor takes - a short JSON answer - the collector drafts the URL it
// ASKED for, and `findingsReviewState` recomputed the draft from the URL the capture records. Behind
// a redirect - http to https, a moved path - the two differ, and a row nobody touched read as
// rewritten: a fail-open toward buildAuthorized. A Finding that is a web address and nothing else is
// the collector's draft there (ADR-0212); a claim written over it still counts as a rewrite.
test('an untouched row over a title-less page behind a redirect is unrewritten', () => {
  const dir = makeProject(undefined, { content: true });
  for (const [asked, final] of [['http://api.example.invalid/v1/limits', 'https://api.example.invalid/v1/limits'],
    ['https://api.example.invalid/latest', 'https://api.example.invalid/v2/limits']]) {
    const runScrape = () => ({ ok: true, url: final, title: '', markdown: '{"rpm": 60}', statusCode: 200,
      transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${asked}` });
    assert.equal(collectOne(dir, asked, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  }
  assert.deepEqual(readCorpus(dir).evidence.map((e) => [e.url, e.finding]), [
    ['https://api.example.invalid/v1/limits', 'http://api.example.invalid/v1/limits'],
    ['https://api.example.invalid/v2/limits', 'https://api.example.invalid/latest']], 'the rows are not the collector\'s drafts behind a redirect');
  const state = findingsReviewState(dir, readCorpus(dir));
  assert.deepEqual(state.unrewritten, ['E-01', 'E-02']);
  assert.equal(state.reviewed, false, 'a corpus nobody reviewed was judged reviewed');
  const file = resolve(dir, PATHS.evidence);
  writeText(file, readText(file).replace('| http://api.example.invalid/v1/limits |', '| The API allows 60 requests a minute. |'));
  assert.deepEqual(findingsReviewState(dir, readCorpus(dir)).unrewritten, ['E-02'], 'a claim written over the draft did not count as a rewrite');
});

// The re-review of c0bdbbf (2026-11-08), C36b-F5: the URL asked for may hold a space - a request's and a plan's rule
// ask only that `new URL()` parse it - and the collector drafts it as asked, so behind a redirect an untouched row
// over a page with no title and no sentence held no lone URL and read as rewritten, the fail-open the test above
// closes. The Finding is compared with the URL the fetch asked for, which the ledger's command records: the
// transports write a part holding a space as a JSON string (`command`), which `requestedUrl` reads whole. On the
// code before, the row read as reviewed.
test('an untouched row over a title-less page behind a redirect is unrewritten when the URL asked for holds a space', () => {
  const dir = makeProject(undefined, { content: true });
  const asked = 'http://api.example.invalid/v1/a b';
  const runScrape = () => ({ ok: true, url: 'https://api.example.invalid/v1/a%20b', title: '', markdown: '{"rpm": 60}', statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${JSON.stringify(asked)}` });
  assert.equal(collectOne(dir, asked, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  assert.deepEqual(readCorpus(dir).evidence.map((e) => e.finding), [asked], 'the row is not the collector\'s draft');
  const state = findingsReviewState(dir, readCorpus(dir));
  assert.deepEqual(state.unrewritten, ['E-01']);
  assert.equal(state.reviewed, false, 'a corpus nobody reviewed was judged reviewed');
  const file = resolve(dir, PATHS.evidence);
  writeText(file, readText(file).replace(`| ${asked} |`, '| The API allows 60 requests a minute. |'));
  assert.deepEqual(findingsReviewState(dir, readCorpus(dir)).unrewritten, [], 'a claim written over the draft did not count as a rewrite');
});

// Found while fixing the re-review of c0bdbbf (2026-11-08), C36b-F5: the URL asked for is read from the ledger's
// command, and a fetch whose command names no URL - a ledger an older collector wrote, a transport that records none -
// left the case to the lone-URL rule, which a URL holding a space misses: behind a redirect, an untouched row over a
// page with no title and no sentence read as rewritten, the fail-open the test above closes. The plan names the URLs
// it asks for (`research/plan.json`'s `urls`), and a Finding the same as one is the collector's draft too. A claim
// written over it still counts as a rewrite. On the code before, the row read as reviewed.
test('an untouched row over a title-less page behind a redirect is unrewritten when the URL asked for holds a space and the fetch names no URL', () => {
  const asked = 'http://api.example.invalid/v1/a b';
  for (const cmd of ['', 'agent page fetch']) {
    const dir = makeProject(undefined, { content: true });
    const plan = resolve(dir, PATHS.plan);
    writeText(plan, `${JSON.stringify({ ...JSON.parse(readText(plan)), urls: [{ url: asked, why: 'the free tier limits' }] }, null, 2)}\n`);
    const runScrape = () => ({ ok: true, url: 'https://api.example.invalid/v1/a%20b', title: '', markdown: '{"rpm": 60}', statusCode: 200,
      transport: 'stub-transport', completeness: 'full', omitted: '', cmd });
    assert.equal(collectOne(dir, asked, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
    assert.deepEqual(readCorpus(dir).evidence.map((e) => e.finding), [asked], 'the row is not the collector\'s draft');
    const state = findingsReviewState(dir, readCorpus(dir));
    assert.deepEqual(state.unrewritten, ['E-01'], `the command ${JSON.stringify(cmd)}`);
    assert.equal(state.reviewed, false, 'a corpus nobody reviewed was judged reviewed');
    const file = resolve(dir, PATHS.evidence);
    writeText(file, readText(file).replace(`| ${asked} |`, '| The API allows 60 requests a minute. |'));
    assert.deepEqual(findingsReviewState(dir, readCorpus(dir)).unrewritten, [], 'a claim written over the draft did not count as a rewrite');
  }
});

// Round 4 of the phase-2 review of the locks (2026-11-10), F1 and its class: collectOne read the evidence table, the
// sources table and the ledger with readers that answered "nothing there" for a reading another program refused for
// a moment. Its checks before the fetch passed, the page was paid for, and the rows were written over the tables; with
// the ledger, every capture read as a stray, and the entry appended started the chain again at seq 1. Each is now
// refused before the fetch, FILE_UNREADABLE: nothing is paid and nothing is written (ADR-0252).
test('a research run whose evidence table, sources table or ledger another program will not let it read fetches nothing and writes nothing', () => {
  for (const rel of [PATHS.evidence, PATHS.sources, PATHS.ledger]) {
    const dir = makePassingProject();
    const file = resolve(dir, rel);
    const watched = [PATHS.evidence, PATHS.sources, PATHS.ledger, PATHS.discovery].map((name) => [name, fs.readFileSync(resolve(dir, name), 'utf8')]);
    const corpus = readCorpus(dir);
    let fetched = 0;
    const runScrape = (url) => {
      fetched += 1;
      return { ok: true, url, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
    };
    const real = fs.readFileSync;
    let refused = 0;
    fs.readFileSync = function (p, ...rest) {
      if (path.resolve(String(p)) === file) {
        refused += 1;
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    let refusal = null;
    try {
      collectOne(dir, 'https://example.invalid/docs/new', { runScrape, corpus, transportName: 'stub' });
    } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
    assert.ok(refused >= 1, `${rel}: the premise: no reading was refused`);
    assert.equal(fetched, 0, `${rel}: the page was paid for over a reading another program refused`);
    for (const [name, text] of watched) assert.equal(fs.readFileSync(resolve(dir, name), 'utf8'), text, `${rel}: ${name} was written`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${rel}: ${refusal?.message}`);
    // The other program lets go: the page is fetched once, and recorded beside what was there.
    assert.equal(collectOne(dir, 'https://example.invalid/docs/new', { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'collected', rel);
    assert.equal(fetched, 1, rel);
    assert.deepEqual(readCorpus(dir).evidence.map((row) => row.id), ['E-01', 'E-02'], rel);
    assert.deepEqual(verifyLedger(dir).problems, [], `${rel}: the chain`);
  }
});

// A stub of fs.readFileSync that refuses the readings of `file` - another program holding it - while `when()` holds.
function refuseReadings(file, when = () => true) {
  const real = fs.readFileSync;
  const state = { refused: 0, stop: () => { fs.readFileSync = real; } };
  fs.readFileSync = function (p, ...rest) {
    if (path.resolve(String(p)) === file && when()) {
      state.refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  return state;
}

// Round 5 of the phase-2 review of the locks (2026-11-13), F4: a fresh capture on record for the page, that another
// program held when the run read the captures and again when it read them under its lock, was no capture to the
// cache decision - "not collected" - and the page was paid for again, under a second capture and a second row. It is
// read again as a writer reads (ADR-0252, amended 2026-11-13), and nothing is paid or written. Round 8 of that review
// (2026-11-15), F5: one still held is that page's outcome, not a refusal of the run - skipped, the capture named, not
// fetched - so a run's other pages are collected, and under auto-collect no queue pauses (ADR-0252, amended 2026-11-15).
// On the code before, the run was refused, FILE_UNREADABLE.
test('a research run whose fresh capture of the page another program holds pays for nothing and writes nothing', () => {
  const dir = makePassingProject();
  const url = 'https://example.invalid/docs/limits';
  const capture = readCorpus(dir).evidence[0].raw;
  const watched = [PATHS.evidence, PATHS.sources, PATHS.ledger, PATHS.discovery].map((name) => [name, fs.readFileSync(resolve(dir, name), 'utf8')]);
  const captures = fs.readdirSync(resolve(dir, PATHS.raw)).sort();
  let fetched = 0;
  const runScrape = (asked) => {
    fetched += 1;
    return { ok: true, url: asked, title: 'Limits', markdown: '# Limits\n\nThe free plan allows 20 requests per minute.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
  };
  // The premise: nothing held, the capture is a cache hit.
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'cached');
  const reading = refuseReadings(resolve(dir, capture));
  let outcome = null;
  try {
    outcome = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' });
  } catch (err) { outcome = { threw: `${err?.code}: ${err?.message}` }; } finally { reading.stop(); }
  assert.ok(reading.refused >= 2, 'the premise: the capture\'s readings were not refused');
  assert.equal(fetched, 0, 'the page was paid for again over a capture another program held');
  assert.equal(outcome.threw, undefined, `the run was refused: ${outcome.threw}`);
  assert.deepEqual([outcome.status, outcome.spent, outcome.entry], ['skipped', 0, null], JSON.stringify(outcome));
  assert.ok(outcome.reason.startsWith(`its capture on record ${capture} cannot be read (EBUSY) - another program may be holding it`), outcome.reason);
  for (const [name, text] of watched) assert.equal(fs.readFileSync(resolve(dir, name), 'utf8'), text, `${name} was written`);
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.raw)).sort(), captures, 'a capture was written');
  // The other program lets go: the capture is the cache hit it was, and nothing is paid.
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'cached');
  assert.equal(fetched, 0);
});

const LATER_RUN = 'and a later run that asks for the page writes its rows from them, for nothing, while the capture is fresh, unless the page is unchanged.';

// Round 5 of the phase-2 review of the locks (2026-11-13), F6: a table refused once the page was fetched - its capture
// written, its ledger entry appended - said "run again"; the next run takes the capture for a cache hit and writes no
// row for it, so the capture stood uncited. The refusal now says what it leaves and what recovers it: the capture by
// name, and the run that writes its rows (F-68, above). What it says of that run is checked here too.
test('a table refused after the fetch names the capture it leaves, and the next run writes its rows', () => {
  for (const rel of [PATHS.evidence, PATHS.sources]) {
    const dir = makePassingProject();
    const url = 'https://example.invalid/docs/new';
    let fetched = 0;
    const runScrape = (asked) => {
      fetched += 1;
      return { ok: true, url: asked, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
    };
    const ledgerFile = resolve(dir, PATHS.ledger);
    const real = fs.readFileSync;
    // Refused only once the ledger holds the page's entry: after the fetch.
    const reading = refuseReadings(resolve(dir, rel), () => real.call(fs, ledgerFile, 'utf8').includes(url));
    let refusal = null;
    try {
      collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' });
    } catch (err) { refusal = err; } finally { reading.stop(); }
    assert.ok(reading.refused >= 1, `${rel}: the premise: no reading was refused`);
    assert.equal(fetched, 1, rel);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${rel}: ${refusal?.message ?? 'the run went on'}`);
    const capture = real.call(fs, ledgerFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((e) => e.url === url).at(-1)?.raw;
    assert.ok(capture && fs.existsSync(resolve(dir, capture)), `${rel}: the premise: the capture was kept`);
    assert.ok(refusal.message.includes(`The page was fetched before this refusal: its capture ${capture} and its ledger entry are kept`), `${rel}: ${refusal.message}`);
    assert.ok(refusal.message.endsWith(LATER_RUN), `${rel}: ${refusal.message}`);
    // As it says: the next run, nothing refused, writes the page's rows from the capture, and pays for nothing.
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'cached', rel);
    assert.equal(fetched, 1, rel);
    assert.deepEqual(readCorpus(dir).evidence.map((row) => [row.id, row.raw === capture]), [['E-01', false], ['E-02', true]], rel);
    assert.equal(parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.filter((row) => row.URL === url).length, 1, rel);
  }
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F1: between a page's fetch and its ledger entry, collectOne read
// the ledger again to chain the entry, appended the entry once, and read the capture just written back once for its hash.
// A moment's hold on either file - a sync client reading the ledger, a scanner opening the new capture - stopped the run
// with the page paid for and no entry recording it, and the run again took the capture for a stray and paid for the page
// again. The ledger's reading, the append and the hash's reading are each tried again as a held rename is, and for a page
// paid for a sharing violation is waited out past that (ADR-0252, amended 2026-11-13). Each is held here for eight tries,
// past the five a reader makes, and the waits go through the run's `sleep`: no clock is read. Off Windows nothing is
// tried again, as a held rename is not, and the refusal says what it leaves (the test after).
test('a page whose ledger or new capture another program holds between the fetch and the entry is recorded, and not paid for again', () => {
  const url = 'https://example.invalid/docs/new';
  for (const held of ["the ledger's reading", "the ledger's append", "the capture's reading for its hash"]) {
    const dir = makePassingProject();
    const ledger = resolve(dir, PATHS.ledger);
    const capture = resolve(dir, `${PATHS.raw}/${captureName(url, { date: today(), title: 'New page' })}`);
    let fetched = 0;
    const runScrape = (asked) => {
      fetched += 1;
      return { ok: true, url: asked, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
    };
    const waits = [];
    const sleep = (ms) => { waits.push(ms); };
    // Held from the fetch on, for eight tries.
    let refused = 0;
    const holding = (p, file) => fetched > 0 && refused < 8 && path.resolve(String(p)) === file;
    const busy = (p) => Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY', syscall: 'open', path: String(p) });
    const read = fs.readFileSync;
    const append = fs.appendFileSync;
    fs.readFileSync = function (p, ...rest) {
      if ((held === "the ledger's reading" && holding(p, ledger)) || (held === "the capture's reading for its hash" && holding(p, capture))) {
        refused += 1;
        throw busy(p);
      }
      return read.call(this, p, ...rest);
    };
    fs.appendFileSync = function (p, ...rest) {
      if (held === "the ledger's append" && holding(p, ledger)) {
        refused += 1;
        throw busy(p);
      }
      return append.call(this, p, ...rest);
    };
    let outcome = null;
    let refusal = null;
    try {
      outcome = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub', sleep });
    } catch (err) { refusal = err; } finally { fs.readFileSync = read; fs.appendFileSync = append; }
    assert.equal(fetched, 1, held);
    if (process.platform !== 'win32') {
      assert.equal(refusal?.spent, 1, `${held}: ${refusal?.message ?? 'the run went on'}`);
      continue;
    }
    assert.equal(refusal, null, `${held}: ${refusal?.message}`);
    assert.equal(outcome.status, 'collected', held);
    assert.equal(refused, 8, `${held}: the premise: the file was not held`);
    assert.deepEqual(waits, [20, 40, 80, 160, 320, 500, 500, 500], `${held}: the waits`);
    // Recorded: the run again takes the capture from the cache, and nothing is paid for twice.
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'cached', held);
    assert.equal(fetched, 1, `${held}: the page was paid for again`);
    assert.deepEqual(verifyLedger(dir).problems, [], `${held}: the chain`);
  }
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F1, where the hold outlasts the wait: the run stops, and its
// refusal said "Nothing was written to it; run again" of the ledger, "could not write research/raw/.fetches.jsonl", or
// "could not write" the capture it had only read, of a page paid for. It says what it leaves now: the capture written,
// no ledger entry recording the fetch, and a later run fetching the page again (ADR-0240) - which the run again does. The
// wait is the one a collector gives another's lock, 120 seconds (provenance.mjs, LOCK_WAIT_MS), and no more; it goes
// through the run's `sleep`.
test('a hold that outlasts the wait between the fetch and the ledger entry says what it leaves, and the run again fetches the page', () => {
  const url = 'https://example.invalid/docs/new';
  for (const held of ["the ledger's reading", "the ledger's append", "the capture's reading for its hash"]) {
    const dir = makePassingProject();
    const ledger = resolve(dir, PATHS.ledger);
    const name = `${PATHS.raw}/${captureName(url, { date: today(), title: 'New page' })}`;
    const capture = resolve(dir, name);
    let fetched = 0;
    const runScrape = (asked) => {
      fetched += 1;
      return { ok: true, url: asked, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
    };
    let waited = 0;
    const sleep = (ms) => { waited += ms; };
    const busy = (p) => Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY', syscall: 'open', path: String(p) });
    const read = fs.readFileSync;
    const append = fs.appendFileSync;
    fs.readFileSync = function (p, ...rest) {
      if (held === "the capture's reading for its hash" && fetched > 0 && path.resolve(String(p)) === capture) throw busy(p);
      if (held === "the ledger's reading" && fetched > 0 && path.resolve(String(p)) === ledger) throw busy(p);
      return read.call(this, p, ...rest);
    };
    fs.appendFileSync = function (p, ...rest) {
      if (held === "the ledger's append" && fetched > 0 && path.resolve(String(p)) === ledger) throw busy(p);
      return append.call(this, p, ...rest);
    };
    let refusal = null;
    try {
      collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub', sleep });
    } catch (err) { refusal = err; } finally { fs.readFileSync = read; fs.appendFileSync = append; }
    assert.ok(refusal, `${held}: the run went on`);
    const words = writeFailure(refusal, dir) ?? refusal.message;
    assert.ok(words.includes(`The page was fetched before this refusal and its capture ${name} written, but no ledger entry records the fetch: `
      + 'a later run takes the capture for a stray and fetches the page again.'), `${held}: ${words}`);
    if (held === "the ledger's append") assert.ok(words.startsWith(`could not write ${path.join(...PATHS.ledger.split('/'))}: EBUSY (`), words);
    else if (held === "the ledger's reading") assert.ok(words.includes(`${PATHS.ledger.split('/').pop()} cannot be read (EBUSY) - another program may be holding it`), words);
    else {
      assert.ok(words.includes(`${name.split('/').pop()} cannot be read (EBUSY) for its hash - another program may be holding it`), words);
      assert.ok(!words.includes('Nothing was written to it'), `a capture just written is said to have had nothing written to it: ${words}`);
    }
    assert.equal(refusal.spent, 1, `${held}: the page paid for is not marked`);
    // Off Windows a held file is not waited for, as a held rename is not.
    if (process.platform === 'win32') assert.ok(waited > 100_000 && waited <= 120_000, `${held}: waited ${waited} ms`);
    // As the words say: the run again, nothing held, takes the capture for a stray and pays for the page again.
    const again = collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' });
    assert.equal(again.status, 'collected', held);
    assert.ok(again.reason.startsWith(`refreshed: no ledger entry records the last capture, ${name}`), again.reason);
    assert.equal(fetched, 2, held);
  }
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F5: a table whose reading is shared and whose write is not - a
// sync or backup client reading EVIDENCE.md - let the kit read it once the page was fetched, and refused the rename onto
// it, EPERM, past the rename's retry. The refusal was the system's alone, "could not write research/EVIDENCE.md": it
// named neither the capture it left nor the row to add, and the run again took the capture for a cache hit and wrote no
// row. It says now what a table refused for its reading says (round 5, F6).
test('a table write the system refuses after the fetch names the capture it leaves, and the next run writes its rows', () => {
  for (const rel of [PATHS.evidence, PATHS.sources]) {
    const dir = makePassingProject();
    const url = 'https://example.invalid/docs/new';
    let fetched = 0;
    const runScrape = (asked) => {
      fetched += 1;
      return { ok: true, url: asked, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
    };
    const ledgerFile = resolve(dir, PATHS.ledger);
    const table = resolve(dir, rel);
    const read = fs.readFileSync;
    const rename = fs.renameSync;
    let refused = 0;
    // Refused once the ledger holds the page's entry: after the fetch.
    fs.renameSync = function (from, to, ...rest) {
      if (path.resolve(String(to)) === table && read.call(fs, ledgerFile, 'utf8').includes(url)) {
        refused += 1;
        throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: 'EPERM', syscall: 'rename', path: String(from), dest: String(to) });
      }
      return rename.call(this, from, to, ...rest);
    };
    let refusal = null;
    try {
      collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' });
    } catch (err) { refusal = err; } finally { fs.renameSync = rename; }
    assert.ok(refused >= 1, `${rel}: the premise: no write was refused`);
    assert.equal(fetched, 1, rel);
    const capture = read.call(fs, ledgerFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((e) => e.url === url).at(-1)?.raw;
    assert.ok(capture && fs.existsSync(resolve(dir, capture)), `${rel}: the premise: the capture was kept`);
    const words = writeFailure(refusal, dir) ?? '';
    assert.ok(words.startsWith(`could not write ${path.join(...rel.split('/'))}: EPERM (`), `${rel}: ${words || refusal?.message}`);
    assert.ok(words.includes(`The page was fetched before this refusal: its capture ${capture} and its ledger entry are kept, ${LATER_RUN}`), `${rel}: ${words}`);
    assert.equal(refusal.spent, 1, rel);
    // As it says: the next run, nothing refused, writes the page's rows from the capture, and pays for nothing.
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub' }).status, 'cached', rel);
    assert.equal(fetched, 1, rel);
    assert.equal(readCorpus(dir).evidence.filter((row) => row.raw === capture).length, 1, rel);
    assert.equal(parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.filter((row) => row.URL === url).length, 1, rel);
  }
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F4: a refusal met on a page, after the run's checks before its
// first fetch, carried nothing of what the run had paid for, so research.mjs reported nothing to auto-collect, which
// failed the request as "collection accounting unavailable" and charged its whole reservation. The run marks such a
// refusal with what it had measured when it came (`measured`): the pages paid for before it, and the page itself where it
// was fetched first (ADR-0252, amended 2026-11-13). The real research child under the queue: auto-reservation.test.mjs.
// Round 8 of that review (2026-11-15), F5: the refusal this test met before a page's fetch - the page's fresh capture
// held - is that page's outcome now, skipped and named, and no refusal of the run (the test of such a capture, above). The
// one met before the fetch is a table held at the page's own check, once the page before it is recorded.
test('a refusal met on a page carries what the run had paid for when it came', () => {
  const fresh = 'https://example.invalid/docs/new';
  const other = 'https://example.invalid/docs/other';
  for (const [label, urls, hold, measured] of [
    ['a table held before the page is fetched', [fresh, other], (dir) => {
      const evidence = resolve(dir, PATHS.evidence);
      const read = fs.readFileSync;
      return refuseReadings(evidence, () => read.call(fs, evidence, 'utf8').includes(fresh));
    }, 1],
    ['a table held once the page was fetched', [fresh, other], (dir) => {
      const ledger = resolve(dir, PATHS.ledger);
      const read = fs.readFileSync;
      return refuseReadings(resolve(dir, PATHS.evidence), () => read.call(fs, ledger, 'utf8').includes(other));
    }, 2],
  ]) {
    const dir = makePassingProject();
    writeJson(resolve(dir, PATHS.plan), {
      topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [], queries: [], urls,
    });
    let fetched = 0;
    const adapter = { ...stubAdapter(), runScrape: (url) => { fetched += 1; return stubAdapter().runScrape(url); } };
    const reading = hold(dir);
    let refusal = null;
    try {
      runResearch(dir, { adapter, sleep: () => {} });
    } catch (err) { refusal = err; } finally { reading.stop(); }
    assert.ok(reading.refused >= 1, `${label}: the premise: no reading was refused`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${label}: ${refusal?.message ?? 'the run went on'}`);
    assert.equal(refusal.measured, measured, label);
    assert.equal(fetched, measured, `${label}: the pages fetched`);
  }
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F1: a clone can carry a link at research/EVIDENCE.md,
// research/SOURCES.md or the ledger to a file outside the project. The collector judged none of them: it paid for the
// page, then wrote the row or the entry through the link, to the file the link named. Each is judged before the fetch by
// the kit's one rule (ADR-0270): a link that leads out, or names nothing, is refused, `LINK_OUT`, naming the link and none
// of what it names - nothing paid, nothing written. A link to a file of the project is the project's own, written through
// as before (ADR-0079). requireSymlink names a host that refuses a file link, UNSUP.
test('a table or the ledger that is a link out of the project, or a link that names nothing, is refused before the page is fetched; one to a file of the project is written through', () => {
  const url = 'https://example.invalid/docs/new';
  const elsewhere = tempDir('fp-linked-table-');
  for (const rel of [PATHS.evidence, PATHS.sources, PATHS.ledger]) {
    for (const how of ['out', 'nothing']) {
      const dir = makePassingProject();
      const target = path.join(elsewhere, `${how}-${path.basename(rel)}`);
      if (how === 'out') fs.copyFileSync(resolve(dir, rel), target);
      const kept = how === 'out' ? fs.readFileSync(target) : null;
      fs.rmSync(resolve(dir, rel));
      requireSymlink(target, resolve(dir, rel), `${rel} as a link out of the project`);
      let fetched = 0;
      let refusal = null;
      try {
        collectOne(dir, url, { corpus: readCorpus(dir), transportName: 'stub', runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } });
      } catch (err) { refusal = err; }
      const label = `${rel} is a link that ${how === 'out' ? 'leads out of the project' : 'names nothing'}`;
      assert.equal(fetched, 0, `${label}: the page was paid for (${refusal?.message ?? 'the run went on'})`);
      assert.equal(refusal?.code, 'LINK_OUT', `${label}: ${refusal?.message}`);
      assert.ok(refusal.message.startsWith(label), refusal.message);
      assert.ok(!refusal.message.includes(elsewhere), `${label}: the refusal names where the link leads: ${refusal.message}`);
      if (how === 'out') assert.deepEqual(fs.readFileSync(target), kept, `${label}: written through the link`);
      else assert.equal(fs.existsSync(target), false, `${label}: the file the link names was created`);
    }
  }
  // A link to a file of the project is the project's own: the row is written through it, and the link stays.
  const dir = makePassingProject();
  const inside = resolve(dir, 'research/kept/EVIDENCE.md');
  fs.mkdirSync(path.dirname(inside), { recursive: true });
  fs.renameSync(resolve(dir, PATHS.evidence), inside);
  requireSymlink(inside, resolve(dir, PATHS.evidence), 'a link at research/EVIDENCE.md to a file of the project');
  assert.equal(collectOne(dir, url, { corpus: readCorpus(dir), transportName: 'stub', runScrape: stubAdapter().runScrape }).status, 'collected');
  assert.ok(fs.readFileSync(inside, 'utf8').includes(url), 'the row was not written through the link to the project\'s own file');
  assert.ok(fs.lstatSync(resolve(dir, PATHS.evidence)).isSymbolicLink(), 'the link was replaced by a file');
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F7: research/raw leading out of the project - a junction to
// another drive, or a clone's link - was judged only by the capture's write, after the page was paid for: every run paid
// a page and was refused. It is judged before the fetch now, by the kit's one rule (ADR-0270), and the run's checks before
// its first search judge it, and the logs beside the ledger, as a dry run's do: nothing searched, fetched or written.
test('research/raw or a log beside the ledger leading out of the project is refused before anything is searched or fetched', () => {
  const url = 'https://example.invalid/docs/new';
  {
    const dir = makePassingProject();
    const elsewhere = tempDir('fp-raw-outside-');
    const raw = resolve(dir, PATHS.raw);
    fs.cpSync(raw, elsewhere, { recursive: true });
    fs.rmSync(raw, { recursive: true, force: true });
    fs.symlinkSync(elsewhere, raw, 'junction');
    const before = fs.readdirSync(elsewhere).sort();
    let fetched = 0;
    let refusal = null;
    try {
      collectOne(dir, url, { corpus: readCorpus(dir), transportName: 'stub', runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } });
    } catch (err) { refusal = err; }
    assert.equal(fetched, 0, `research/raw linked out: the page was paid for (${refusal?.message ?? 'the run went on'})`);
    assert.equal(refusal?.code, 'LINK_OUT', refusal?.message);
    assert.ok(refusal.message.includes(`leads out of the project through the link ${PATHS.raw}`), refusal.message);
    assert.deepEqual(fs.readdirSync(elsewhere).sort(), before, 'a file was written where research/raw leads');
  }
  for (const rel of [PATHS.usage, PATHS.failures]) {
    const dir = makePassingProject();
    writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
      queries: [{ q: 'fixture rate limits' }], urls: [url] });
    const outside = path.join(tempDir('fp-log-outside-'), 'log.jsonl');
    fs.writeFileSync(outside, 'kept\n');
    requireSymlink(outside, resolve(dir, rel), `a link at ${rel} to a file outside the project`);
    let asked = 0;
    const adapter = { ...stubAdapter(), runScrape: (u) => { asked += 1; return stubAdapter().runScrape(u); }, search: (q) => { asked += 1; return stubAdapter().search(q); } };
    let refusal = null;
    try { runResearch(dir, { adapter, sleep: () => {} }); } catch (err) { refusal = err; }
    assert.equal(asked, 0, `${rel}: a search or a page was paid for (${refusal?.message ?? 'the run went on'})`);
    assert.equal(refusal?.code, 'LINK_OUT', `${rel}: ${refusal?.message}`);
    assert.equal(refusal.beforeSpending, true, `${rel}: the refusal is not marked as made before anything was spent`);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'kept\n', `${rel}: written through the link`);
  }
});

// The phase-2 review of the locks, round 8 (2026-11-15), F3: research/DISCOVERY.md linked out of the project was read by
// the run's corpus as no contract (`file-outside`), so no unknown was CLOSED, and every run paid again for the searches
// and pages of the closed unknowns it skips, until the link was replaced; the plan's check read the contract through the
// link. The run's checks before its first search judge the contract too, as a dry run's do (ADR-0270), and the plan's
// check reads no contract that is not the project's own. requireSymlink names a host that refuses a file link, UNSUP.
test('a contract that is a link out of the project is refused before anything is searched, and research.mjs --dry-run names it', () => {
  const dir = makePassingProject();
  writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [{ q: 'fixture free tier', why: 'U-1' }], urls: [] });
  const outside = path.join(tempDir('fp-contract-outside-'), 'DISCOVERY.md');
  fs.copyFileSync(resolve(dir, PATHS.discovery), outside);
  const kept = fs.readFileSync(outside);
  fs.rmSync(resolve(dir, PATHS.discovery));
  requireSymlink(outside, resolve(dir, PATHS.discovery), 'a link at research/DISCOVERY.md to a file outside the project');
  let asked = 0;
  const adapter = { ...stubAdapter(), runScrape: (u) => { asked += 1; return stubAdapter().runScrape(u); }, search: (q) => { asked += 1; return stubAdapter().search(q); } };
  const words = `${PATHS.discovery} is a link that leads out of the project`;
  for (const dryRun of [false, true]) {
    let refusal = null;
    try { runResearch(dir, { adapter, dryRun, sleep: () => {} }); } catch (err) { refusal = err; }
    assert.equal(asked, 0, `dry run ${dryRun}: a search or a page was paid for (${refusal?.message ?? 'the run went on'})`);
    assert.equal(refusal?.code, 'LINK_OUT', `dry run ${dryRun}: ${refusal?.message}`);
    assert.equal(refusal.beforeSpending, true, `dry run ${dryRun}: the refusal is not marked as made before anything was spent`);
    assert.ok(refusal.message.startsWith(words), refusal.message);
  }
  assert.equal(contractUnknownIds(dir), null, 'the plan\'s check read the contract through the link');
  const env = { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir('fp-contract-config-'), 'absent.json') };
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'research.mjs'), '--dry-run', '--transport', 'http-keyless', '--search-transport', 'http-keyless'],
    { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 2, `${r.stdout}${r.stderr}`);
  assert.ok(r.stderr.includes(words), r.stderr);
  assert.deepEqual(fs.readFileSync(outside), kept, 'written through the link');
});

// The phase-2 review of the locks, round 8 (2026-11-15), F4: a ledger this account may not write - read-only, as an
// operator protecting the evidence, or a sync or restore tool, leaves it - was only read before the spend: the page was
// paid for, the append was refused, nothing was recorded, and under auto-collect the request failed for good, its page
// paid again when the builder asked again. The checks before the first search open it for writing and close it, nothing
// written, and refuse it by the system's refusal, a measured 0, a dry run too (ADR-0252, amended 2026-11-15).
test('a ledger this account may not write is refused before anything is searched or fetched', () => {
  const dir = makePassingProject();
  writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [{ q: 'fixture rate limits' }], urls: ['https://example.invalid/docs/new'] });
  const ledger = resolve(dir, PATHS.ledger);
  const before = fs.readFileSync(ledger);
  // The POSIX mode or the Windows read-only attribute, restored for the harness's own clean-up.
  fs.chmodSync(ledger, 0o444);
  try {
    let writable = true;
    try { fs.closeSync(fs.openSync(ledger, 'r+')); } catch { writable = false; }
    requireCapability(!writable, 'READ-ONLY-WRITTEN', 'this account writes a read-only file (root on POSIX), so a ledger it may not write cannot be made');
    let asked = 0;
    const adapter = { ...stubAdapter(), runScrape: (u) => { asked += 1; return stubAdapter().runScrape(u); }, search: (q) => { asked += 1; return stubAdapter().search(q); } };
    for (const dryRun of [false, true]) {
      let refusal = null;
      try { runResearch(dir, { adapter, dryRun, sleep: () => {} }); } catch (err) { refusal = err; }
      assert.equal(asked, 0, `dry run ${dryRun}: a search or a page was paid for (${refusal?.message ?? 'the run went on'})`);
      assert.ok(['EPERM', 'EACCES'].includes(refusal?.code), `dry run ${dryRun}: ${refusal?.code} ${refusal?.message}`);
      assert.equal(refusal.beforeSpending, true, `dry run ${dryRun}: the refusal is not marked as made before anything was spent`);
      const said = writeFailure(refusal, dir);
      assert.ok(said?.startsWith('could not write ') && said.includes('.fetches.jsonl'), String(said));
    }
  } finally {
    fs.chmodSync(ledger, 0o644);
  }
  assert.deepEqual(fs.readFileSync(ledger), before, 'the ledger was written');
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F5: a source sibling the collector wrote and then could not
// read back for its hash was recorded "not kept", and stayed: every later reading of the corpus named it a file no fetch
// names, to be removed. What it wrote and cannot vouch for is removed now, so "not kept" is so.
test('a source sibling the collector wrote and cannot read back for its hash is removed, as its entry says', () => {
  const dir = makePassingProject();
  const url = 'https://example.invalid/docs/sourced';
  const capture = `${PATHS.raw}/${captureName(url, { date: today(), title: 'Sourced' })}`;
  const sibling = resolve(dir, sourcePathFor(capture));
  const reading = refuseReadings(sibling);
  let outcome;
  try {
    outcome = collectOne(dir, url, { corpus: readCorpus(dir), transportName: 'stub', sleep: () => {},
      runScrape: (asked) => ({ ok: true, url: asked, title: 'Sourced', markdown: '# Sourced\n\nThe API allows 60 requests per minute.\n',
        source: '<html><body><h1>Sourced</h1><p>The API allows 60 requests per minute.</p></body></html>', statusCode: 200, transport: 'stub', completeness: 'full' }) });
  } finally { reading.stop(); }
  assert.ok(reading.refused >= 1, 'the premise: the sibling\'s reading was not refused');
  assert.equal(outcome.status, 'collected', JSON.stringify(outcome));
  const entry = readCorpus(dir).ledger.entries.filter((e) => e.url === url).at(-1);
  assert.equal(entry.source, undefined, JSON.stringify(entry));
  assert.ok(String(entry.sourceOmitted).endsWith(' - not kept'), entry.sourceOmitted);
  assert.equal(fs.existsSync(sibling), false, `the sibling recorded "${entry.sourceOmitted}" stayed on disk`);
  assert.deepEqual(readCorpus(dir).problems.filter((p) => p.kind === 'source-unnamed'), [], 'the corpus names a sibling no fetch names');
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F6: the capture's reading for its hash, the ledger's reading
// and the append were each given a wait of LOCK_WAIT_MS of their own, so one page could hold the collector's lock about six
// minutes between its fetch and its entry, in silence, where the documents said two. They share one budget now, taken as
// the fetch returns (`stretchWaits`), and a wait past a step's first tries is said. Here the capture and the ledger are each
// held as long as a wait of its own allowed: the capture is waited out, the budget is spent, and the ledger's reading is
// refused saying what the page leaves. The waits go through the run's `sleep`: no clock is read. Off Windows a held file is
// not waited for (the tests before).
test('the waits between a page\'s fetch and its ledger entry share one budget of LOCK_WAIT_MS, and are said', () => {
  const url = 'https://example.invalid/docs/new';
  const dir = makePassingProject();
  const ledger = path.resolve(resolve(dir, PATHS.ledger));
  const name = `${PATHS.raw}/${captureName(url, { date: today(), title: 'New page' })}`;
  const capture = path.resolve(resolve(dir, name));
  let fetched = 0;
  const runScrape = (asked) => {
    fetched += 1;
    return { ok: true, url: asked, title: 'New page', markdown: '# New page\n\nThe new page states a fact.\n', statusCode: 200, transport: 'stub', completeness: 'full' };
  };
  let waited = 0;
  const sleep = (ms) => { waited += ms; };
  const said = [];
  // Each refused for 243 tries - all a wait of LOCK_WAIT_MS of its own allowed - then let go.
  const refused = new Map([[capture, 0], [ledger, 0]]);
  const read = fs.readFileSync;
  fs.readFileSync = function (p, ...rest) {
    const at = path.resolve(String(p));
    if (fetched > 0 && refused.has(at) && refused.get(at) < 243) {
      refused.set(at, refused.get(at) + 1);
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY', syscall: 'open', path: String(p) });
    }
    return read.call(this, p, ...rest);
  };
  let refusal = null;
  try {
    collectOne(dir, url, { runScrape, corpus: readCorpus(dir), transportName: 'stub', sleep, log: (line) => said.push(line) });
  } catch (err) { refusal = err; } finally { fs.readFileSync = read; }
  assert.equal(fetched, 1);
  assert.ok(refusal, 'the run went on over files held past the budget');
  assert.ok((writeFailure(refusal, dir) ?? refusal.message).includes('no ledger entry records the fetch'), refusal.message);
  if (process.platform === 'win32') {
    assert.ok(waited <= LOCK_WAIT_MS + 3 * 620, `the page held the collector's lock ${waited} ms between its fetch and its entry, past the ${LOCK_WAIT_MS} ms its wait allows`);
    assert.ok(waited > 100_000, `the premise: waited ${waited} ms`);
    const waiting = said.filter((line) => line.startsWith('  waiting    up to '));
    assert.equal(waiting.length, 1, `the wait was not said once: ${JSON.stringify(said)}`);
    assert.ok(waiting[0].includes(`s for ${name} - another program holds it; the page is paid for, and is recorded once the file can be read`), waiting[0]);
  } else {
    // Off Windows a held file is not waited for, as a held rename is not: the capture's first refused reading stops the run.
    assert.equal(waited, 0, `off Windows a held file was waited for: ${waited} ms`);
  }
});

// The phase-2 review of the locks, round 9, 2026-11-15, F2: from a working folder spelled as the share of its own drive
// (\localhost\E$\...), an in-project junction on the captures' path passed the kit's link rule, which resolves the root
// and the file by the system, while the captures' readers asked Node's walk of each side alone - the share's spelling for
// the root, the drive's for the capture behind the junction - so every capture was outside to them: each run paid for its
// page again, and the gate refused the captures. The readers ask by the rule's pair (`realInside`, ADR-0270, amended): two
// runs fetch the page once, and the corpus read from the share holds its capture. On Windows where the share answers;
// elsewhere, and where it does not, the project's own spelling, of which the same is asked.
test('a page behind an in-project junction on the captures\' path, from a working folder spelled as the share of its drive, is fetched once and read as the project\'s own', () => {
  const dir = makePassingProject();
  const raw = resolve(dir, PATHS.raw);
  const store = resolve(dir, 'research/raw-store');
  fs.renameSync(raw, store);
  fs.symlinkSync(store, raw, process.platform === 'win32' ? 'junction' : 'dir');
  const BS = String.fromCharCode(92);
  const share = process.platform === 'win32'
    ? [`${BS}${BS}localhost`, `${path.resolve(dir)[0]}${String.fromCharCode(36)}`, path.resolve(dir).slice(3)].join(BS) : '';
  const root = share && fs.existsSync(share) ? share : dir;
  const url = 'https://example.invalid/docs/behind-a-junction';
  writeJson(resolve(root, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [], urls: [url] });
  let fetched = 0;
  const adapter = { ...stubAdapter(), runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } };
  const runs = [runResearch(root, { adapter, sleep: () => {} }), runResearch(root, { adapter, sleep: () => {} })];
  const said = runs.map((run) => run.results.map((r) => `${r.url}=${r.status}`).join(', ')).join(' / ');
  assert.equal(fetched, 1, `${root === dir ? 'from the project\'s own spelling' : 'from the share'}, the page was paid for ${fetched} times in two runs: ${said}`);
  const corpus = readCorpus(root);
  assert.ok(corpus.captures.byUrl.get(url), `the corpus read from ${root} does not hold the capture`);
  const outside = [...corpus.problems.map((p) => p.kind), ...verifyLedger(root).problems.map((p) => p.rule)].filter((what) => /outside/.test(String(what)));
  assert.deepEqual(outside, [], `the capture is outside to a reader: ${outside.join(', ')}`);
});

// The same review, F4: a ledger an operator made append-only - on Windows an entry denying this account "write data"
// while the append stays allowed, on Linux chattr +a - was refused before every run and at every append, as "read-only
// or locked": the check before the spend opened it for reading and writing, which asks for more than the append does. It
// opens it as the append opens it (`assertWritable`, ADR-0252, amended): the page is fetched and its entry appended. The
// system's answer to such a ledger is made here as libuv's open meets it - an open that writes without appending refused,
// EPERM - since the protection is the operator's to set; the review measured it with a real ACL entry.
test('a ledger that may be appended to and not otherwise written is collected into: the page is fetched and its entry appended', () => {
  const dir = makePassingProject();
  const url = 'https://example.invalid/docs/appended';
  writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [], urls: [url] });
  const ledger = path.resolve(resolve(dir, PATHS.ledger));
  const before = readCorpus(dir).ledger.entries.length;
  const { O_WRONLY, O_RDWR, O_APPEND } = fs.constants;
  const writesOver = (flags) => (typeof flags === 'number'
    ? (flags & (O_WRONLY | O_RDWR)) !== 0 && (flags & O_APPEND) === 0
    : typeof flags === 'string' && !flags.startsWith('a') && /[w+]/.test(flags));
  let refused = 0;
  const open = fs.openSync;
  fs.openSync = function appendOnly(p, flags = 'r', ...rest) {
    if (path.resolve(String(p)) === ledger && writesOver(flags)) {
      refused += 1;
      throw Object.assign(new Error(`EPERM: operation not permitted, open '${p}'`), { code: 'EPERM', syscall: 'open', path: String(p) });
    }
    return open.call(this, p, flags, ...rest);
  };
  let fetched = 0;
  const adapter = { ...stubAdapter(), runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } };
  let run = null;
  let refusal = null;
  try { run = runResearch(dir, { adapter, sleep: () => {} }); } catch (err) { refusal = err; } finally { fs.openSync = open; }
  assert.equal(refusal, null, `an append-only ledger was refused: ${refusal?.code} ${refusal?.message}`);
  assert.equal(refused, 0, `the ledger was opened to be written over ${refused} times`);
  assert.equal([fetched, run.spent].join(), '1,1', `the page was not collected: ${run.results.map((r) => `${r.url}=${r.status}`).join(', ')}`);
  const entries = readCorpus(dir).ledger.entries;
  assert.equal(entries.length, before + 1, 'the page\'s entry was not appended');
  assert.equal(entries.at(-1).url, url);
  assert.equal(verifyLedger(dir).ok, true, 'the chain does not hold');
});

// The phase-2 review of the locks, round 10, 2026-11-27, F2: from a working folder spelled as the share of its own drive,
// the system names a junction whose target is on another volume by its own name, and for some seconds after any such
// look through the share every junction there; the collector's checks before the spend took that answer as it came, so
// with research/raw such a junction a page was paid for, and its capture and its ledger entry were written in the folder
// the junction names, outside the project. Such a link is not known now (`blindLink`, ADR-0270, amended 2026-11-27): the
// run is refused `LINK_OUT` before anything is fetched, and nothing is written behind it. The system's answer is made
// here as SMB gives it, each name at the link or under it named as it is spelled; the junction leads to a folder of the
// suite's own. On Windows where the share answers; elsewhere, and where it does not, the project's own spelling, where
// the link leads out by its real path and is refused the same way. The share is spelled by the system's own name for the
// folder: Windows CI hands out its temp folder by a short name (`RUNNER~1`), and under a root so spelled the refusal is
// the other one, so this test was red there (found beside round 6 of the review of the tests and harness, 2026-12-23).
test('from a working folder spelled as the share of its drive, research/raw behind a link the system names by its own name is refused before a page is fetched, and nothing is written behind it', () => {
  const dir = makePassingProject();
  const away = path.join(tempDir('fp-collect-share-away-'), 'raw');
  const raw = resolve(dir, PATHS.raw);
  fs.cpSync(raw, away, { recursive: true });
  fs.rmSync(raw, { recursive: true, force: true });
  fs.symlinkSync(away, raw, process.platform === 'win32' ? 'junction' : 'dir');
  const BS = String.fromCharCode(92);
  const native = fs.realpathSync.native;
  const named = native(dir);
  const share = process.platform === 'win32'
    ? [`${BS}${BS}localhost`, `${named[0]}${String.fromCharCode(36)}`, named.slice(3)].join(BS) : '';
  const root = share && fs.existsSync(share) ? share : dir;
  const url = 'https://example.invalid/docs/behind-a-share-link';
  writeJson(resolve(root, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [], urls: [url] });
  const tree = (folder) => fs.readdirSync(folder, { recursive: true }).map(String).sort()
    .map((name) => (fs.statSync(path.join(folder, name)).isFile() ? `${name}: ${fs.readFileSync(path.join(folder, name), 'utf8')}` : name));
  const before = tree(away);
  const linked = resolve(root, PATHS.raw);
  const atOrUnder = (p) => {
    const rel = path.relative(linked, path.resolve(String(p)));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  if (root === share) fs.realpathSync.native = (p, ...rest) => (atOrUnder(p) ? path.resolve(String(p)) : native(p, ...rest));
  let fetched = 0;
  const adapter = { ...stubAdapter(), runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } };
  let refusal = null;
  try { runResearch(root, { adapter, sleep: () => {} }); } catch (err) { refusal = err; } finally { fs.realpathSync.native = native; }
  try {
    assert.equal(fetched, 0, `from ${root}, the page was paid for behind the link`);
    assert.equal(refusal?.code, 'LINK_OUT', refusal?.message ?? 'the run was not refused');
    assert.ok(refusal.message.startsWith(root === share
      ? `${PATHS.raw} cannot be judged - the system gives no real path for the link ${PATHS.raw}, so where it leads is not known.`
      : `${PATHS.raw} is a link that leads out of the project.`), refusal.message);
    assert.deepEqual(tree(away), before, 'a capture, a ledger entry or a lock was written behind the link');
  } finally {
    // Removed here, so no removal of the scratch folders walks through it.
    try { const s = fs.lstatSync(raw); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(raw); else fs.unlinkSync(raw); } catch { /* gone */ }
  }
});

// The same review, F3: a ledger chain broken during a run - something outside the kit's lock edits the ledger between two
// pages - was met only by the record of the next page, after that page was paid for: the run was refused with it
// measured, its capture left for a later run to pay for again, and the refusal said "Nothing was collected." beside the
// pages the run had collected and kept. The chain is asked under the lock before each fetch now, as the record asks it
// (ADR-0122, amended 2026-11-27): the second page is not fetched, the refusal is measured at the page before it, and it
// says what it did not do.
test('a ledger chain broken between two pages of a run is refused before the second page is fetched, measured at the first, in words true beside it', () => {
  const dir = makePassingProject();
  const urls = ['https://example.invalid/docs/first-page', 'https://example.invalid/docs/second-page'];
  writeJson(resolve(dir, PATHS.plan), { topic: 'Fixture topic', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 1, maxScrapes: 10, prefer: [],
    queries: [], urls });
  const ledger = resolve(dir, PATHS.ledger);
  let fetched = 0;
  const adapter = { ...stubAdapter(), runScrape: (asked) => { fetched += 1; return stubAdapter().runScrape(asked); } };
  // Once the first page is collected and its section closed, another program edits the ledger's first entry and leaves
  // its hash as it was.
  let edited = false;
  const log = (line) => {
    if (edited || !line.startsWith('  collected ')) return;
    const lines = readText(ledger).split('\n');
    lines[0] = JSON.stringify({ ...JSON.parse(lines[0]), url: 'https://example.invalid/edited' });
    writeText(ledger, lines.join('\n'));
    edited = true;
  };
  let refusal = null;
  try { runResearch(dir, { adapter, sleep: () => {}, log }); } catch (err) { refusal = err; }
  assert.ok(edited, 'the premise: the first page was not collected');
  assert.equal(fetched, 1, 'the second page was fetched onto a chain that could not record it');
  assert.equal(refusal?.code, 'LEDGER_CHAIN_BROKEN', refusal?.message ?? 'the run was not refused');
  assert.equal(refusal.measured, 1, 'the refusal is not measured at the one page the run paid for');
  assert.doesNotMatch(refusal.message, /Nothing was collected/, 'the refusal says nothing was collected, beside the page it collected and kept');
  assert.ok(refusal.message.endsWith('Nothing was appended to the ledger.'), refusal.message);
  assert.equal(readCorpus(dir).captures.byUrl.get(urls[1]), undefined, 'a capture of the page the run was not to fetch');
});
