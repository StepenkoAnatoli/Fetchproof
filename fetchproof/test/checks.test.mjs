// Each rule, run on its own against a corpus fixture. A rule that can only be tested by
// building a whole project and fishing one finding out of an array is a rule nobody
// tests (ADR-0004).

import path from 'node:path';
import { test, describe, assert, makeProject, makePassingProject, corrupt, rechained, fs, tempDir } from './harness.mjs';
import { PATHS, HEADERS, resolve, writeText, readText, today, sha256File, ageInDays } from '../lib/core.mjs';
import { KIT_ROOT } from '../lib/scaffold.mjs';
import { writeRaw, collectOne } from '../lib/collect.mjs';
import { runResearch, planProblems } from '../lib/research-run.mjs';
import { readCorpus, captureOf, appendRow, sectionOf, parseCapture } from '../lib/corpus.mjs';
import { CHECKS, CHECK_NAMES, runCheck, runChecks, supersededRows } from '../lib/checks.mjs';
import { verifyLedger, appendFetch } from '../lib/provenance.mjs';
import { renderBrief } from '../lib/brief.mjs';
import { firstFinding } from '../lib/finding.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { UNIVERSAL_DIMENSIONS, coverageOfUniversals } from '../lib/dimensions.mjs';

describe('checks');

function snapshot(dir) {
  const corpus = readCorpus(dir);
  corpus.chain = verifyLedger(dir, { corpus });
  return corpus;
}

const failures = (findings) => findings.filter((f) => f.severity === 'fail');
const warnings = (findings) => findings.filter((f) => f.severity === 'warn');

test('the registry holds thirteen checks in a pinned order', () => {
  assert.equal(CHECKS.length, 13);
  assert.deepEqual(CHECK_NAMES, [
    'discovery-contract', 'citations', 'provenance', 'transport-provenance',
    'gate-integrity', 'unknown-closure', 'subtopic-coverage', 'capture-completeness',
    'evidence-supersession', 'collection-attempts', 'hygiene', 'corpus-shape',
    'corroboration',
  ]);
});

test('an unknown check name is an error naming the known checks, never a silent pass', () => {
  assert.throws(() => runCheck('no-such-check', snapshot(makePassingProject())), /Known checks/);
  assert.throws(() => runChecks(snapshot(makePassingProject()), { only: ['nope'] }), /Known checks/);
});

test('every check passes on a corpus that deserves it', () => {
  const corpus = snapshot(makePassingProject());
  for (const name of CHECK_NAMES) {
    const findings = runCheck(name, corpus, { localHooksPath: null });
    assert.equal(failures(findings).length, 0, `${name}: ${findings.map((f) => f.detail).join('; ')}`);
  }
});

test('discovery-contract: a status that is not CLOSED or KNOWN-UNKNOWN fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'in progress'));
  const findings = runCheck('discovery-contract', snapshot(dir));
  assert.ok(failures(findings).some((f) => f.rule === 'status'));
});

// Fable's review, 2026-12-24, F-25: the scaffold's own words under Build intent were read as an intent. The brief gave them as
// its Intent, and a package made from it authorized building.
test('discovery-contract: a build intent that is empty, or holds no word beside the scaffold\'s, fails', () => {
  const asked = sectionOf(fs.readFileSync(path.join(KIT_ROOT, 'template', 'research', 'DISCOVERY.md'), 'utf8'), 'Build intent');
  const [first, second] = asked.replace(/_/g, '').replace(/\n/g, ' ').split(/(?<=\.) /);
  assert.ok(first.startsWith('What is being built') && second.endsWith('works.'), 'the premise: the scaffold asks in two sentences');
  const dir = makePassingProject();
  const contract = readText(resolve(dir, PATHS.discovery));
  const read = (intent, next = '## Unknowns') => {
    writeText(resolve(dir, PATHS.discovery), contract.replace(/## Build intent[\s\S]*?## Unknowns/, () => `## Build intent\n\n${intent}\n\n${next}`));
    const corpus = snapshot(dir);
    return [failures(runCheck('discovery-contract', corpus)).map((f) => f.rule), corpus.intent];
  };
  for (const none of ['', asked, `${first} ${second}`, `- ${second}\n- ${first}`, `**${first.toUpperCase()}**`]) assert.deepEqual(read(none), [['build-intent'], ''], none);
  for (const own of [`${asked}\n\nA client that waits its turn.`, `A client that waits its turn. ${second}`, `> ${first}\n\nA CLI, for one team.`, 'What is being built: a CLI.']) {
    assert.deepEqual(read(own), [[], own], own);
  }
  // The phase-2 review of the reader, 2026-12-26, F19 and F20: nor what GitHub shows nobody beside them, nor what stands under the next
  // heading, however that is written, nor a TODO. A rule under an intent, which GitHub reads as a heading, ends none.
  for (const none of [`${asked}\n\n<!-- ask Ana -->`, `${asked} <!-- fill\nthis in -->`, `${asked}<br>`, `${asked}\n\n&nbsp;`, `${asked}\n\n[//]: # (x)`,
    `${asked}\n\n[^1]: a note`, `---\n\n<!-- An importer. -->`, '~~An importer.~~', 'TODO', '_TBD_', '**TODO**', 'TODO: decide with Ana', `**TODO** - ${asked}`]) assert.deepEqual(read(none), [['build-intent'], ''], none);
  for (const next of ['Unknowns\n--------', ' ## Unknowns', '   ## Unknowns', '**Unknowns**', '', '  ## Notes\n\nAsk Ana what it may cost.\n\n## Unknowns']) {
    for (const none of ['', asked]) assert.deepEqual(read(none, next), [['build-intent'], ''], `${none ? 'the scaffold\'s words' : 'nothing'}, then "${next}"`);
    assert.deepEqual(read('A CLI, for one team.', next)[0], [], `an intent, then "${next}"`);
  }
  for (const own of ['An importer for a shop.\n---', `${asked}\n\nAn importer for a shop.\n---`, 'An importer.\n---\nIt reads PDFs.', 'Todo lists for teams.', 'An importer.\n\n**TODO**: ask Ana how many a month.',
    '~~TODO~~ An importer.', '<https://example.invalid/the-spec>', '| Goal | For |\n|---|---|\n| An importer | shops |']) assert.deepEqual(read(own), [[], own], own);
});

// The second half since 2026-12-26 (GPT's review, 2026-12-25): the refusal of a capture gone after the corpus was read had no test.
test('citations: a row whose capture is not on disk fails, gone before the corpus was read or after it', () => {
  const dir = makePassingProject();
  const read = snapshot(dir);
  const capture = read.captures.entries[0];
  fs.rmSync(resolve(dir, capture.file));
  assert.ok(failures(runCheck('citations', snapshot(dir))).some((f) => f.rule === 'raw-missing'));
  assert.deepEqual(failures(runCheck('citations', read)).map((f) => [f.rule, f.detail]), [['raw-missing', `E-01 cites ${capture.file}, which is not on disk`]]);
});

test('unknown-closure: a CLOSED unknown citing nothing fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/E-01:[^|]*/, 'it is obviously true '));
  assert.ok(failures(runCheck('unknown-closure', snapshot(dir))).some((f) => f.rule === 'no-evidence'));
});

test('unknown-closure: a citation that names no row fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('E-01', 'E-99'));
  assert.ok(failures(runCheck('unknown-closure', snapshot(dir))).some((f) => f.rule === 'dangling-citation'));
});

test('unknown-closure: stale evidence warns against the operator\'s maxAgeDays', () => {
  const dir = makePassingProject(undefined, { date: '2020-01-01' });
  const findings = runCheck('unknown-closure', snapshot(dir), { maxAgeDays: 180 });
  assert.ok(findings.some((f) => f.rule === 'stale-evidence'));
});

// Found 2026-10-03 (output-reliability audit, G8): freshness read the table's Retrieved cell,
// which is hand-editable and was never reconciled with the capture it cites. Editing E-19's
// date alone made its stale warning disappear while the capture on disk still said 2026-09-20.
test('unknown-closure: freshness is judged by the capture\'s date, not the editable table date', () => {
  const dir = makePassingProject(undefined, { date: '2020-01-01' });
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \| )\d{4}-\d{2}-\d{2}/m, `$1${today()}`));
  const findings = runCheck('unknown-closure', snapshot(dir), { maxAgeDays: 180 });
  const stale = findings.find((f) => f.rule === 'stale-evidence');
  assert.ok(stale, `the table date alone made stale evidence fresh: ${JSON.stringify(findings)}`);
  assert.match(stale.detail, /2020-01-01/, stale.detail);
});

test('unknown-closure: a row whose capture carries no date is judged by the table date', () => {
  const dir = makePassingProject(undefined, { date: '2020-01-01' });
  const corpus = snapshot(dir);
  for (const capture of corpus.captures.entries) capture.retrieved = '';
  assert.ok(runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).some((f) => f.rule === 'stale-evidence'));
});

// The phase-2 review of the docs, round 4, 2026-12-24, finding 1: "re-collect with --refresh-days" collected nothing where a search had found the
// page - the flag reaches the pages the plan's `urls` name, and a search for a closed unknown is not run again - and the next preflight printed
// the same line. The words are followed here to the end: the plan is edited as they say, the run is made, the citation moves, the line is gone.
// Round 5, 2026-12-24, finding 2: the entry the line asked for had no type, which is P, so a page the reviewer had graded S or L came back
// PRIMARY and the warning about it was said no more. The same came of a page the plan names with another type than its row's, or with none, so
// the line has that entry changed first. And finding 6: where the last refresh was refused for good, the flag the line named left the page
// alone, and the line came back.
test('unknown-closure: what the stale line says collects the page again, with its grade, one a search found too, and then the line is gone', () => {
  const url = 'https://example.invalid/docs/limits';
  const adapter = {
    name: 'stub', search: () => assert.fail('a search was made'),
    runScrape: (asked) => ({ ok: true, url: asked, title: 'Limits', markdown: 'The free plan allows 5 requests per minute. '.repeat(60), statusCode: 200, transport: 'stub', completeness: 'full', cmd: `stub scrape ${asked}` }),
  };
  const queries = [{ q: 'free tier limits', why: 'U-1' }];
  const staleLine = (corpus) => runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).find((f) => f.rule === 'stale-evidence');
  const others = (corpus) => runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).filter((f) => f.severity !== 'pass' && f.rule !== 'stale-evidence').map((f) => f.rule);
  const add = (type, way) => `add { "url": "${url}", "type": "${type}", "why": "U-1" } to \`urls\` in research/plan.json, then ${way}`;
  const give = (type, way, why = 'U-1') => `give the page's first entry in \`urls\` in research/plan.json the row's type, { "url": "${url}", "type": "${type}", "why": "${why}" }, then ${way}`;
  const flag = 're-collect with --refresh-days 180';
  const force = 're-collect with --force, which fetches the plan\'s pages and asks its searches again';
  const unasked = ': a search for a closed unknown is not run again';
  const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const refused = (days, why) => `its last fetch, on ${daysAgo(days).slice(0, 10)}, got no page (${why}): cite another page, or `;
  const listed = [{ url: `${url}/`, type: 'P', why: 'U-1' }];
  for (const [name, urls, said, { type = 'P', failed = null } = {}] of [
    ['a page a search found', [], `${add('S', flag)}${unasked}`, { type: 'S' }],
    ['a page a search found, graded a lead', [], `${add('L', flag)}${unasked}`, { type: 'L' }],
    ['a page a search found, promoted', [], `${add('P', flag)}${unasked}`],
    ['a page the plan names, in another spelling', listed, flag],
    ['the plan names it with no type, the row is a lead', [url], give('L', flag), { type: 'L' }],
    ['the plan names it primary for a request, the row is secondary', [{ url: `${url}/`, type: 'P', why: 'U-1 request limits-1' }], give('S', flag, 'U-1 request limits-1'), { type: 'S' }],
    ['the plan names it secondary, the row is primary', [{ url, type: 'S', why: 'U-1' }], give('P', flag)],
    ['the plan names it as the row is, in small letters, and again with no type', [{ url, type: ' s ', why: 'U-1' }, `${url}/`], flag, { type: 'S' }],
    ['the plan names it with no type, and again as the row is', [{ url: `${url}/` }, { url, type: 'S', why: 'U-1' }], give('S', flag), { type: 'S' }],
    ['the plan names it primary, the row is secondary, and its last refresh was refused', listed, `${refused(50, 'the page answered HTTP 403')}${give('S', force)}`, { type: 'S', failed: [50, 'the page answered HTTP 403'] }],
    ['a plan that does not parse', null, `${flag}; that reaches the pages \`urls\` names in research/plan.json, so add a page a search found there first, with the type its row has`],
    ['its last refresh was refused', listed, `${refused(50, 'the page answered HTTP 403')}${force}`, { failed: [50, 'the page answered HTTP 403'] }],
    ['its last refresh found it gone', listed, `${refused(180, 'answered HTTP 404')}${force}`, { failed: [180, 'the page answered HTTP 404'] }],
    ['its last refresh was refused, and a search found it', [], `${refused(50, 'the page answered HTTP 403')}${add('S', force)}`, { type: 'S', failed: [50, 'the page answered HTTP 403'] }],
    ['its last refresh met a server error', listed, flag, { failed: [50, 'the page answered HTTP 500'] }],
    ['it was refused longer ago than the limit', listed, flag, { failed: [181, 'the page answered HTTP 403'] }],
  ]) {
    const dir = makePassingProject(undefined, { date: '2020-01-01' });
    corrupt(dir, PATHS.evidence, (text) => text.replace('| 2020-01-01 | P |', `| 2020-01-01 | ${type} |`));
    if (failed) appendFetch(dir, { op: 'fail', url, transport: 'stub', error: failed[1], cmd: `stub scrape ${url}`, at: daysAgo(failed[0]) });
    const file = resolve(dir, PATHS.plan);
    const plan = { ...JSON.parse(readText(file)), queries, urls: [...(urls ?? [])] };
    writeText(file, urls ? JSON.stringify(plan) : JSON.stringify(plan).slice(0, -1));
    const stale = staleLine(snapshot(dir));
    assert.equal(stale?.severity, 'warn', `${name}: the premise, a stale row`);
    assert.ok(stale.detail.endsWith(` (limit 180) - ${said}`), `${name}: ${stale.detail}`);
    const before = others(snapshot(dir));
    assert.deepEqual(before, { P: [], S: ['secondary-only'], L: ['lead-only'] }[type], `${name}: the premise, what is said of the row`);

    // Followed as printed: the entry the line prints, added or in the first one's place, or, where the rule alone is said, the page's row.
    const [, entry, added] = /(\{.*?\})(?:( to `urls`)|, then )/.exec(stale.detail) ?? [];
    if (entry) plan.urls.splice(added ? plan.urls.length : 0, added ? 0 : 1, JSON.parse(entry));
    else if (/\badd /.test(said)) plan.urls.push({ url, type });
    const run = runResearch(dir, { adapter: { ...adapter, search: said.includes('--force') ? (query) => ({ ok: true, query, results: [] }) : adapter.search },
      plan, ...(said.includes('--force') ? { force: true } : { refreshDays: 180 }), log: () => {} });
    assert.equal(run.collected, 1, `${name}: ${JSON.stringify(run.results)}`);
    const corpus = snapshot(dir);
    assert.match(staleLine(corpus).detail, /E-02 is already a fresher capture of the same URL; re-read it and move the citation$/, name);
    assert.equal(corpus.evidence.find((row) => row.id === 'E-02').type, type, `${name}: the page's grade`);
    corrupt(dir, PATHS.discovery, (text) => text.replace('E-01:', 'E-02:'));
    assert.equal(staleLine(snapshot(dir)), undefined, `${name}: the line is still there`);
    assert.deepEqual(others(snapshot(dir)), before, `${name}: what is said of the row`);
  }
  // A row's page is where its fetch landed; a plan that names the address the fetch asked for reaches it too.
  const moved = snapshot(makePassingProject(undefined, { date: '2020-01-01' }));
  moved.ledger.entries[0].cmd = 'firecrawl scrape https://example.invalid/old --json';
  moved.plan.urls = ['https://example.invalid/old'];
  assert.match(staleLine(moved).detail, / - re-collect with --refresh-days 180$/);
  // And that address is the one a refused refresh is filed under.
  moved.ledger.entries.push({ op: 'fail', url: 'https://example.invalid/old', transport: 'stub', error: 'the page answered HTTP 410', at: daysAgo(1) });
  assert.match(staleLine(moved).detail, / - its last fetch, on \S+, got no page \(answered HTTP 410\): cite another page, or re-collect with --force, /);
  moved.ledger.entries.pop();
  // Where the plan names both addresses, the run fetches the first, so that entry's type is the one to change; and it is shown by its address.
  Object.assign(moved.evidence[0], { type: 'S' });
  const named = { url: moved.evidence[0].url, type: 'S', why: 'U-1' };
  moved.plan.urls = [named, 'https://example.invalid/old'];
  assert.match(staleLine(moved).detail, / - re-collect with --refresh-days 180$/);
  moved.plan.urls.reverse();
  assert.match(staleLine(moved).detail, / - give the page's first entry in .*, \{ "url": "https:\/\/example\.invalid\/old", "type": "S", "why": "U-1" \}, then /);
  // A password the plan holds in the address, which the run would refuse, is not printed.
  const secret = ['pass', 'word'].join('-');
  moved.plan.urls = [{ url: named.url.replace('//', `//name:${secret}@`), why: 'U-1' }];
  assert.ok(staleLine(moved).detail.includes(`, { "url": "${named.url}", "type": "S", "why": "U-1" }, then `) && !staleLine(moved).detail.includes(secret), staleLine(moved).detail);
  // A cell that holds no web address is not given as one to add.
  moved.evidence[0].url = 'the vendor\'s console';
  assert.match(staleLine(moved).detail, / - re-collect with --refresh-days 180; that reaches the pages `urls` names in /);
  // A row with no grade is not given one: the entry asks for it, and a plan holding it as printed is refused before anything is spent.
  const ungraded = snapshot(makePassingProject(undefined, { date: '2020-01-01' }));
  Object.assign(ungraded.evidence[0], { type: '' });
  ungraded.plan.urls = [];
  const [, asks] = /\badd (\{.*?\}) to `urls`/.exec(staleLine(ungraded).detail);
  assert.match(planProblems({ urls: [JSON.parse(asks)] }).join(), /expected P, S, or L/);
  ungraded.plan.urls = [ungraded.evidence[0].url];
  assert.match(staleLine(ungraded).detail, / - re-collect with --refresh-days 180$/);

  // A refresh that found the page unchanged, whose row was never written or was deleted: a run fetches nothing and writes none, and the line came
  // back. It names the capture and the row to write by hand, and followed so it ends (the last review before the push, 2026-12-27, finding 10).
  const dir = makePassingProject(undefined, { date: '2020-01-01' });
  const [{ file: first }] = snapshot(dir).captures.entries;
  const same = { ...adapter, runScrape: (asked) => ({ ...adapter.runScrape(asked), markdown: parseCapture(readText(resolve(dir, first))).body }) };
  const plan = { ...JSON.parse(readText(resolve(dir, PATHS.plan))), queries: [], urls: listed };
  const refresh = () => runResearch(dir, { adapter: same, plan, refreshDays: 180, log: () => {} }).collected;
  const rows = readText(resolve(dir, PATHS.evidence));
  assert.equal(refresh(), 1);
  writeText(resolve(dir, PATHS.evidence), rows);
  assert.deepEqual([refresh(), readText(resolve(dir, PATHS.evidence))], [0, rows], 'the premise: a run writes the row');
  const [, file] = /\(limit 180\) - (research\/raw\/\S+) is already a fresher capture of the same URL, and no evidence row names it: write its row in research\/EVIDENCE\.md by hand with the page's URL, the capture's date and that file in the Raw cell, then re-read it and move the citation$/
    .exec(staleLine(snapshot(dir)).detail) ?? assert.fail(staleLine(snapshot(dir)).detail);
  const [old, moved2] = [snapshot(dir), snapshot(dir)];
  old.captures.byFile.get(file).retrieved = '2020-02-01';
  moved2.evidence.push({ ...moved2.evidence[0], id: 'E-02', url: `${url}/moved`, raw: file });
  for (const other of [old, moved2]) assert.match(staleLine(other).detail, / then re-collect with --refresh-days 180: /);
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', snapshot(dir).captures.byFile.get(file).retrieved, 'P', url, 'Limits', file]);
  assert.match(staleLine(snapshot(dir)).detail, /E-02 is already a fresher capture of the same URL; re-read it and move the citation$/);
  corrupt(dir, PATHS.discovery, (text) => text.replace('E-01:', 'E-02:'));
  assert.deepEqual([staleLine(snapshot(dir)), others(snapshot(dir))], [undefined, []]);
});

test('unknown-closure: a KNOWN-UNKNOWN with no verification step fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/\| CLOSED \|[^|]*\|/, '| KNOWN-UNKNOWN |  |'));
  assert.ok(failures(runCheck('unknown-closure', snapshot(dir))).some((f) => f.rule === 'verification-step'));
});

// The phase-2 review of the reader, 2026-12-26, F18: an id the contract had struck through, or held in a comment, closed its unknown and stood in
// the brief as verified, and a step or a reason in a comment alone was one.
test('what a cell strikes through or hides is no citation, no step and no reason, and what it shows is read', () => {
  const dir = makePassingProject();
  const judged = (check, rel, from, to) => {
    const was = readText(resolve(dir, rel));
    corrupt(dir, rel, (text) => text.replace(from, () => to));
    const corpus = snapshot(dir);
    writeText(resolve(dir, rel), was);
    return { cites: corpus.unknowns[0].cites, failed: failures(runCheck(check, corpus)) };
  };
  const cell = (status, evidence) => judged('unknown-closure', PATHS.discovery, /\| CLOSED \|[^|]*\|/, `| ${status} | ${evidence} |`);
  for (const evidence of ['~~E-02~~ E-01: 10 a minute', 'E-01 <!-- was E-02 -->', '[E-01](EVIDENCE.md#E-02)', '`E-01`', '**E&#45;01**<br>10 a minute', 'E-01: <10 ms']) {
    assert.deepEqual(cell('CLOSED', evidence), { cites: ['E-01'], failed: [] }, evidence);
  }
  for (const evidence of ['~~E-01~~ nothing found yet', '<!-- E-01 -->', '<a title="E-01"></a>', '[see](#E-01)']) {
    const { cites, failed } = cell('CLOSED', evidence);
    assert.deepEqual([cites, failed.map((f) => f.rule)], [[], ['no-evidence']], evidence);
    assert.match(failed[0].detail, /cites no E-## row - E-01 in its Evidence cell is struck through, or stands in a comment, a tag or a link's target, and cites nothing$/);
  }
  for (const step of ['<!-- ask the vendor -->', '~~ask the vendor~~', '<br>', '&nbsp;']) {
    assert.deepEqual(cell('KNOWN-UNKNOWN', step).failed.map((f) => f.detail), ['U-1 is KNOWN-UNKNOWN with an empty Evidence cell, as GitHub shows it - name the day-one verification step'], step);
  }
  for (const step of ['read the limits page', '<https://example.invalid/limits>', '[the limits page](https://example.invalid/limits)']) assert.deepEqual(cell('KNOWN-UNKNOWN', step).failed, [], step);
  const reason = judged('subtopic-coverage', PATHS.map, '| DISMISSED | public docs, personal research, no redistribution |', '| DISMISSED | <!-- personal research --> |');
  assert.deepEqual(reason.failed.map((f) => f.rule), ['dismissed-without-reason']);
  assert.match(reason.failed[0].detail, / is DISMISSED with no reason that GitHub shows - /);
  assert.match(judged('subtopic-coverage', PATHS.map, '| COVERED | U-1 |', '| COVERED | ~~U-1~~ |').failed[0].detail, /cites no U-## unknown - U-1 in its Covered by cell is struck through/);
});

test('subtopic-coverage: a GAP row fails by name', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('| D-1 | Access model | Decides the collection design | COVERED | U-1 |', '| D-1 | Access model | Decides the collection design | GAP |  |'));
  const findings = failures(runCheck('subtopic-coverage', snapshot(dir)));
  assert.ok(findings.some((f) => f.rule === 'gap' && f.detail.includes('D-1')));
});

test('subtopic-coverage: a reasonless DISMISSED is a silent gap wearing a label', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('| DISMISSED | public docs, personal research, no redistribution |', '| DISMISSED |  |'));
  assert.ok(failures(runCheck('subtopic-coverage', snapshot(dir))).some((f) => f.rule === 'dismissed-without-reason'));
});

test('subtopic-coverage: a COVERED row citing an unknown that does not exist fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('| COVERED | U-1 |', '| COVERED | U-42 |'));
  assert.ok(failures(runCheck('subtopic-coverage', snapshot(dir))).some((f) => f.rule === 'covered-by-unknown-that-does-not-exist'));
});

// Independent audit 2026-11-04, FP-037 (B-7), its case T13: `e-01`, or `E-01` written with an en dash,
// in a CLOSED unknown's Evidence cell is no citation, and the finding said the unknown "cites no E-##
// row" of a cell that showed one, sending the agent to collect evidence it held. Such words are named
// with the ID each should be, and stay no citation; a word of another table's form is not named
// (ADR-0244).
test('unknown-closure and subtopic-coverage: a cell citing nothing names its words written like an ID, which stay no citation', () => {
  for (const cite of ['e-01', `E${String.fromCharCode(0x2013)}01`]) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, (text) => text.replace('E-01:', `${cite} and covid-19:`));
    const f = failures(runCheck('unknown-closure', snapshot(dir))).find((x) => x.rule === 'no-evidence');
    assert.ok(f, `${cite} was read as a citation`);
    assert.ok(f.detail.includes(`\`${cite}\` in its Evidence cell is not read as a citation: write E-01`), f.detail);
    assert.equal(/covid/i.test(f.detail), false, f.detail);
  }
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('| Access model | Decides the collection design | COVERED | U-1 |', '| Access model | Decides the collection design | COVERED | u-1 |'));
  const f = failures(runCheck('subtopic-coverage', snapshot(dir))).find((x) => x.rule === 'covered-without-citation');
  assert.ok(f && f.detail.includes('`u-1` in its Covered by cell is not read as a citation: write U-1'), JSON.stringify(f));
});

// Independent audit 2026-11-04, FP-037 (B-7), its case T10: U-1's row ID written `U-1` with a
// non-breaking hyphen was failed by hygiene as malformed, and then each of the five COVERED rows citing
// U-1 failed as citing an unknown that does not exist - six fails for one character. The typo is one
// finding; a citation of an unknown that is not there still fails (ADR-0244).
test('subtopic-coverage: an unknown whose row ID is a near miss is named once, by hygiene, not again for each subtopic citing it', () => {
  const misspelt = `U${String.fromCharCode(0x2011)}1`;
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| U-1 |', `| ${misspelt} |`));
  corrupt(dir, PATHS.map, (text) => text.replace('| Load-bearing | COVERED | U-1 |', '| Load-bearing | COVERED | U-1, U-42 |'));
  const corpus = snapshot(dir);
  assert.deepEqual(failures(runCheck('hygiene', corpus)).map((f) => `${f.rule} ${f.row}`), [`malformed-id ${misspelt}`]);
  const coverage = failures(runCheck('subtopic-coverage', corpus));
  assert.deepEqual(coverage.map((f) => `${f.rule} ${f.row}`), ['covered-by-unknown-that-does-not-exist D-9'], JSON.stringify(coverage));
  assert.match(coverage[0].detail, /D-9 cites U-42,/, coverage[0].detail);
});

// Independent audit 2026-11-04, sections 4 and 7: with DISCOVERY.md away, each citation in the map failed as naming an unknown
// that does not exist, beside the one finding that says why.
test('subtopic-coverage: a contract no unknown is read from is one finding, not one for each citation in the map', () => {
  const lose = {
    missing: (dir) => fs.rmSync(resolve(dir, PATHS.discovery)),
    'without its table': (dir) => corrupt(dir, PATHS.discovery, (text) => text.replace(/^\|.*\n/gm, '')),
  };
  for (const [name, change] of Object.entries(lose)) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.map, (text) => text.replace('| COVERED | U-1 |', '| COVERED | U-1, U-42 |'));
    const citing = snapshot(dir).subtopics.filter((row) => row.status === 'COVERED').length;
    assert.ok(citing > 1, 'the fixture needs more than one COVERED row for this to ask anything');
    change(dir);
    const corpus = snapshot(dir);
    assert.equal(failures(runCheck('discovery-contract', corpus)).length > 0, true, `${name}: the cause is named`);
    const coverage = failures(runCheck('subtopic-coverage', corpus));
    assert.deepEqual(coverage.map((f) => f.rule), ['covered-by-unknown-that-does-not-exist'], `${name}: ${JSON.stringify(coverage)}`);
    assert.ok(coverage[0].detail.startsWith(`${citing} COVERED rows of `) && /discovery-contract/.test(coverage[0].detail), coverage[0].detail);
  }
});

test('subtopic-coverage: omitting a universal dimension fails; dismissing it does not', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.split('\n').filter((line) => !line.startsWith('| D-4 ')).join('\n'));
  const findings = failures(runCheck('subtopic-coverage', snapshot(dir)));
  assert.ok(findings.some((f) => f.rule === 'dimension-omitted' && f.detail.includes('ToS')));
});

test('subtopic-coverage: a contract with no map warns "no coverage claim" and does not fail', () => {
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.map));
  const findings = runCheck('subtopic-coverage', snapshot(dir));
  assert.equal(failures(findings).length, 0);
  assert.ok(findings.some((f) => f.rule === 'no-coverage-claim'));
});

test('coverageOfUniversals matches on id or on the dimension\'s own words', () => {
  const { missing } = coverageOfUniversals([{ id: 'D-1', text: 'anything' }, { id: 'X-9', text: 'Terms of service and licensing' }]);
  assert.equal(missing.length, UNIVERSAL_DIMENSIONS.length - 2);

  // Whole words, and none that a topic's own row uses (Fable's review, 2026-12-24, F-69): these four rows stood for eight dimensions, so
  // a map with those deleted passed.
  const held = (...texts) => coverageOfUniversals(texts.map((text, i) => ({ id: `S-${i + 1}`, text }))).present.map(({ dimension }) => dimension.id);
  assert.deepEqual(held('Photos by author', 'Accessibility of the costume platform limit', 'Fresh data shape', 'Throttle legal output runtime'), ['D-5']);
  for (const dimension of UNIVERSAL_DIMENSIONS) assert.deepEqual(held(dimension.name), [dimension.id]);
  // Its ID decides first: a row that names another dimension's words does not take its place.
  assert.equal(coverageOfUniversals([{ id: 'S-1', text: 'The schema' }, { id: 'D-5', text: 'Shape' }]).present[0].row.id, 'D-5');
});

test('transport-provenance: a non-Firecrawl transport is named, per row', () => {
  const dir = makePassingProject();
  rechained(dir, () => ({ transport: 'agent page fetch' }));
  const findings = runCheck('transport-provenance', snapshot(dir));
  assert.ok(findings.some((f) => f.rule === 'transport-not-metered' && f.transport === 'agent page fetch'));
});

test('capture-completeness: a CLOSED unknown resting only on partial captures is flagged', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => text.replace('completeness: full', 'completeness: partial\nomitted: chunk 0 of 3'));
  const findings = runCheck('capture-completeness', snapshot(dir));
  assert.ok(findings.some((f) => f.rule === 'partial-only'));
});

test('capture-completeness: partial without a reason is flagged too', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => text.replace('completeness: full', 'completeness: partial'));
  assert.ok(runCheck('capture-completeness', snapshot(dir)).some((f) => f.rule === 'partial-unnamed'));
});

test('capture-completeness: a page that SAYS it failed to render is flagged, though it arrived whole', () => {
  // The gap `completeness` cannot see. It grades the TRANSPORT - how much of the response
  // arrived - and a page whose body is built by script arrives complete and empty. Found
  // when a GitHub Discussion graded `full` while carrying page furniture and no discussion.
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => `${text}\n\nThere was an error while loading. Please reload this page.\n`);

  const findings = runCheck('capture-completeness', snapshot(dir));
  const hit = findings.find((f) => f.rule === 'partial-render');
  assert.ok(hit, 'a page reporting its own load failure must be reported');
  assert.equal(hit.severity, 'warn', 'three of four real matches were usable captures, so this cannot block');
  assert.match(hit.detail, /Confirm the text cited from it is present/);

  // The grade is untouched: the bytes really did all arrive. Saying otherwise would make
  // `completeness` lie about the transport in order to describe the content.
  assert.equal(readCorpus(dir).captures.entries[0].completeness, 'full');
});

test('capture-completeness: a render warning is for captures a closure cites, not context-only rows', () => {
  // Found 2026-09-29 on MoonAliza's secret-masking corpus: a phase-0 GitHub Discussion, kept
  // as a context-only row that no unknown cites, drew the render warning - whose instruction,
  // "confirm the text you cite is present", has no cited text to confirm (ADR-0099).
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => `${text}\n\nThere was an error while loading. Please reload this page.\n`);
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |', '| CLOSED | settled by the owner in person |'));
  const findings = runCheck('capture-completeness', snapshot(dir));
  assert.ok(!findings.some((f) => f.rule === 'partial-render'), JSON.stringify(findings));
});

test('capture-completeness: an ordinary capture is not accused of failing to render', () => {
  // The false-positive guard. This rule matches sentences a page PRINTS, so a corpus of
  // normal pages must stay silent - otherwise the warning becomes noise and gets ignored,
  // which is worse than not having it.
  const findings = runCheck('capture-completeness', snapshot(makePassingProject()));
  assert.ok(!findings.some((f) => f.rule === 'partial-render'));
});

test('hygiene: a capture nobody cites is a warning, never a failure', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, `${PATHS.raw}/2026-01-01-orphan-example-00000000.md`), '---\nurl: https://example.invalid/orphan\nretrieved: 2026-01-01\n---\n\nbody\n');
  const findings = runCheck('hygiene', snapshot(dir));
  assert.equal(failures(findings).length, 0);
  assert.ok(findings.some((f) => f.rule === 'uncited-capture'));
});

// Break-test pass 4, F5a (2026-10-04): the warning said "was collected" of a file no fetch
// produced - a planted twin, a stray copy - which is the one thing the reader needs to know
// about it. The ledger says whether a fetch wrote it; the wording follows the ledger.
test('hygiene: an uncited capture no fetch produced is named as such, a collected one as collected', () => {
  const dir = makePassingProject();
  const planted = `${PATHS.raw}/2026-01-01-planted-example-00000000.md`;
  writeText(resolve(dir, planted), '---\nurl: https://example.invalid/planted\nretrieved: 2026-01-01\n---\n\nbody\n');
  const fetched = writeRaw(dir, { url: 'https://example.invalid/fetched', markdown: 'body of a page nobody cited\n', statusCode: 200 }, { date: '2026-01-01' });
  appendFetch(dir, { url: 'https://example.invalid/fetched', type: 'P', raw: fetched.file, bodySha256: sha256File(resolve(dir, fetched.file)), transport: 'stub', completeness: 'full', omitted: '', cmd: 'stub' });
  const findings = runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'uncited-capture');
  const byFile = Object.fromEntries(findings.map((f) => [f.file, f.detail]));
  assert.match(byFile[planted] ?? '', /no ledger entry records a fetch of it/, JSON.stringify(byFile));
  assert.doesNotMatch(byFile[planted] ?? '', /was collected/);
  assert.match(byFile[fetched.file] ?? '', /was collected but no evidence row cites it/, JSON.stringify(byFile));
});

// Independent audit 2026-11-04, FP-049 (E-6): a Raw cell naming its capture in another letter case
// read "with no cached page behind it" (citations/raw-missing) beside a warning that nothing cited
// the capture (hygiene/uncited-capture) - and on Linux corpus-shape's raw-dangling too: three
// findings for one spelling, none of them its cause. It is one finding now, the same on every
// machine, naming both spellings and the Raw cell to write (ADR-0248).
test('citations: a Raw cell naming its capture in another letter case is one raw-spelling finding, naming both spellings', () => {
  const dir = makePassingProject();
  const file = readCorpus(dir).captures.entries[0].file;
  const cited = `Research/Raw/${path.posix.basename(file, '.md').toUpperCase()}.md`;
  corrupt(dir, PATHS.evidence, (text) => text.replace(file, cited));
  const verdict = runPreflight(dir);
  const named = verdict.findings.filter((f) => f.severity === 'fail' || f.rule === 'uncited-capture' || f.rule === 'raw-dangling');
  assert.deepEqual(named.map((f) => `${f.check}/${f.rule}`), ['citations/raw-spelling'], JSON.stringify(named));
  const [finding] = named;
  assert.equal(finding.file, file);
  assert.ok(finding.detail.includes(`E-01 cites ${cited}, which is the capture ${file} spelled another way`), finding.detail);
  assert.ok(finding.detail.includes(`write the Raw cell as ${file}`), finding.detail);
  corrupt(dir, PATHS.evidence, (text) => text.replace(cited, file));
  assert.equal(runPreflight(dir).pass, true, 'the citation written as the file is named passes');
});

test('corpus-shape: a row whose arity does not match its header is reported, not absorbed', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => `${text}| E-02 | 2026-01-01 |\n`);
  const corpus = snapshot(dir);
  assert.ok(corpus.problems.some((p) => p.kind === 'table-arity'));
  assert.ok(runCheck('corpus-shape', corpus).some((f) => f.rule === 'table-arity'));
});

// Independent audit 2026-11-04, FP-011 (B-2): readCorpus read a missing EVIDENCE.md, or a
// directory in its place, as an empty table. corpus-shape said "the corpus parses cleanly",
// citations said "0 evidence rows, each with a cached page", and the only failures were the
// dangling citations, which sent the reader to edit citations rather than restore the table.
const lostTable = (dir, rule) => {
  const corpus = snapshot(dir);
  return ['corpus-shape', 'citations'].map((name) => {
    const findings = runCheck(name, corpus);
    const named = failures(findings).filter((f) => f.rule === rule);
    assert.equal(named.length, 1, `${name} did not name the lost table once: ${JSON.stringify(findings)}`);
    assert.equal(findings.some((f) => f.severity === 'pass'), false, `${name} passed over the lost table: ${JSON.stringify(findings)}`);
    return named[0].detail;
  });
};

test('corpus-shape and citations: a deleted EVIDENCE.md is named as the cause, and neither check passes over it', () => {
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.evidence));
  for (const detail of lostTable(dir, 'evidence-missing')) {
    assert.ok(detail.includes(`${PATHS.evidence} does not exist`), detail);
  }
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false);
  // The citations that now point at nothing are still named: they are true.
  assert.ok(verdict.failures.some((f) => f.rule === 'dangling-citation'), JSON.stringify(verdict.failures.map((f) => f.rule)));
});

test('corpus-shape and citations: a directory where EVIDENCE.md belongs is named as unreadable, not read as an empty table', () => {
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.evidence));
  fs.mkdirSync(resolve(dir, PATHS.evidence));
  for (const detail of lostTable(dir, 'evidence-missing')) {
    assert.ok(detail.includes(`${PATHS.evidence} is not a readable file`), detail);
  }
});

test('corpus-shape and citations: an EVIDENCE.md that holds no evidence table is named, not read as zero rows', () => {
  const prose = makePassingProject();
  writeText(resolve(prose, PATHS.evidence), `# Evidence

The rows were here.
`);
  // Kept only as a fenced example, the table is shown as code, so it is not the table (F01).
  const fenced = makePassingProject();
  corrupt(fenced, PATHS.evidence, (text) => {
    const header = text.indexOf('| ID |');
    return `${text.slice(0, header)}~~~
${text.slice(header)}~~~
`;
  });
  for (const dir of [prose, fenced]) {
    for (const detail of lostTable(dir, 'evidence-unparsed')) {
      assert.ok(detail.includes(`${PATHS.evidence} holds no evidence table`), detail);
    }
  }
});

// The review of #441, finding 3: an evidence table a fence or a comment left open above it hides was named
// as lost, and both checks said to restore the file - from git, which undid every edit since. The reader
// names the block and the line it starts at, and the checks give its remedy now; any other reason the
// reader gives is hygiene's table-split, which they point to, as ADR-0233 sends a map's (ADR-0199, amended).
test('corpus-shape and citations: an evidence table the reader names as hidden gets the remedy that keeps the file', () => {
  const kept = 'rather than restoring the file or editing the citations that now point at nothing';
  // [name, the edit, the words, from the lines of the opener and the header]
  const cases = [
    ['a fence never closed', (text) => text.replace('| ID |', '~~~\n\n| ID |'),
      (opener, header) => `its header at line ${header} is in a fenced code block that starts at line ${opener}, which is never closed - close it where it should end`],
    ['a comment never closed', (text) => text.replace('| ID |', '<!-- drafting\n\n| ID |'),
      (opener, header) => `its header at line ${header} is in an HTML comment that starts at line ${opener}, which is never closed - close it where it should end`],
    ['a comment its list item cuts off', (text) => text.replace('| ID |', "- <!-- an item's note\n\n| ID |"),
      (opener, header) => `its header at line ${header} is below an HTML comment that starts at line ${opener} and is cut off at line ${header}, where the `
        + 'block holding it ends, which GitHub leaves open to the end of the file - close the comment inside its block'],
    ['a delimiter row of another count', (text) => text.replace('|---|', '|'),
      (opener, header) => `hygiene's table-split at ${PATHS.evidence}:${header} names what keeps it from GitHub - make that fix`],
  ];
  for (const [name, edit, says] of cases) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.evidence, edit);
    const lines = readText(resolve(dir, PATHS.evidence), '').split('\n');
    const at = (lead) => lines.findIndex((line) => line.startsWith(lead)) + 1;
    const opener = Math.max(at('~~~'), at('<!--'), at('- <!--'));
    for (const detail of lostTable(dir, 'evidence-unparsed')) {
      assert.ok(detail.includes(`; the table is there, but ${says(opener, at('| ID |'))}, ${kept}`), `${name}: ${detail}`);
    }
  }
});

// Independent audit 2026-11-04, FP-034 (B-4): corpus-shape's capture-no-url said "capture has no url in its
// front-matter", naming no capture: the renderer prints a problem's detail, and its file only without one.
test('corpus-shape: a capture with no url in its front-matter is named', () => {
  const dir = makePassingProject();
  const raw = fs.readdirSync(resolve(dir, PATHS.raw)).find((name) => name.endsWith('.md'));
  corrupt(dir, `${PATHS.raw}/${raw}`, (text) => text.split('\n').filter((line) => !line.startsWith('url:')).join('\n'));
  const named = runCheck('corpus-shape', snapshot(dir)).filter((f) => f.rule === 'capture-no-url');
  assert.equal(named.length, 1, JSON.stringify(named));
  assert.ok(named[0].detail.includes(`${PATHS.raw}/${raw} has no url in its front-matter`), named[0].detail);
});

test('preflight: a corpus of known-unknowns only does not pass with its EVIDENCE.md gone', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |', '| KNOWN-UNKNOWN | day one: read the limits page |'));
  assert.equal(runPreflight(dir).pass, true, 'the known-unknown corpus fails with its table, so this proves nothing');
  fs.rmSync(resolve(dir, PATHS.evidence));
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false, 'a corpus passed with its evidence table gone');
  assert.deepEqual(verdict.failures.map((f) => `${f.check}/${f.rule}`), ['citations/evidence-missing', 'corpus-shape/evidence-missing']);
});

// Independent audit 2026-11-04, FP-011 (B-2)'s residual, its harness case S21 and its open question 9:
// a MAP.md that is there and holds no subtopic table the reader reads - kept in a fence or a comment,
// rewritten as prose, emptied - was read as no map at all, so its GAP rows went unjudged and the gate
// passed on the one "no coverage claim" warning a project without a map gets. It fails now, named as
// the cause; a MAP.md that is not there keeps that warning (the owner's decision of 2026-11-08, D5 b;
// ADR-0233).
const withGap = (dir) => corrupt(dir, PATHS.map, (text) => text.replace('| D-1 | Access model | Decides the collection design | COVERED | U-1 |',
  '| D-1 | Access model | Decides the collection design | GAP | |'));

test('subtopic-coverage: a MAP.md holding no subtopic table GitHub shows fails, naming the file, and its GAP rows do not pass under the no-map warning', () => {
  const inBlock = (open, close) => (dir) => corrupt(dir, PATHS.map, (text) => {
    const header = text.indexOf('| ID |');
    const end = text.indexOf('\n', text.indexOf('| D-9 |'));
    return `${text.slice(0, header)}${open}\n${text.slice(header, end)}\n${close}${text.slice(end)}`;
  });
  const cases = {
    'kept in a fenced code block': inBlock('~~~', '~~~'),
    'kept in an HTML comment': inBlock('<!--', '-->'),
    'rewritten as prose': (dir) => writeText(resolve(dir, PATHS.map), '# MAP - topic decomposition\n\nThe subtopics were here.\n'),
    emptied: (dir) => writeText(resolve(dir, PATHS.map), ''),
  };
  for (const [label, lose] of Object.entries(cases)) {
    const dir = makePassingProject();
    withGap(dir);
    assert.deepEqual(runPreflight(dir).failures.map((f) => f.rule), ['gap'], `${label}: the GAP row does not fail while its table is read, so this proves nothing`);
    lose(dir);
    const findings = runCheck('subtopic-coverage', snapshot(dir));
    assert.deepEqual(findings.map((f) => [f.severity, f.rule]), [['fail', 'map-unparsed']], `${label}: ${JSON.stringify(findings)}`);
    assert.ok(findings[0].detail.startsWith(`${PATHS.map} holds no subtopic table (a header row of ${HEADERS.subtopics.join(' | ')}, outside a code block or an HTML comment)`), findings[0].detail);
    assert.ok(findings[0].detail.endsWith('restore the table from git, or move it out of the code block or the comment that holds it'), findings[0].detail);
    assert.deepEqual(runPreflight(dir).failures.map((f) => `${f.check}/${f.rule}`), ['subtopic-coverage/map-unparsed'], `${label}: the gate passed with the map unread`);
  }
});

test('subtopic-coverage: a MAP.md whose table a block never closed hides sends the reader to the line hygiene names', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('## Subtopics', '## Subtopics\n\n~~~'));
  const corpus = snapshot(dir);
  const split = runCheck('hygiene', corpus).find((f) => f.rule === 'table-split');
  assert.ok(split?.line, `hygiene names no line, so this proves nothing: ${JSON.stringify(runCheck('hygiene', corpus))}`);
  const findings = runCheck('subtopic-coverage', corpus);
  assert.deepEqual(findings.map((f) => [f.severity, f.rule]), [['fail', 'map-unparsed']], JSON.stringify(findings));
  assert.ok(findings[0].detail.endsWith(`hygiene's table-split at ${PATHS.map}:${split.line} names what keeps that table from GitHub, and the fix`), findings[0].detail);
});

test('subtopic-coverage: a directory where MAP.md belongs is named as unreadable, and a MAP.md that is not there keeps its warning', () => {
  const dir = makePassingProject();
  withGap(dir);
  fs.rmSync(resolve(dir, PATHS.map));
  fs.mkdirSync(resolve(dir, PATHS.map));
  const findings = runCheck('subtopic-coverage', snapshot(dir));
  assert.deepEqual(findings.map((f) => [f.severity, f.rule]), [['fail', 'map-unreadable']], JSON.stringify(findings));
  assert.ok(findings[0].detail.startsWith(`${PATHS.map} is not a readable file (a directory, or a file that could not be read)`), findings[0].detail);
  fs.rmdirSync(resolve(dir, PATHS.map));
  assert.deepEqual(runCheck('subtopic-coverage', snapshot(dir)).map((f) => [f.severity, f.rule]), [['warn', 'no-coverage-claim']]);
});

// The same residual, for SOURCES.md: a source list that is there and holds no table the reader reads
// was not named. No check reads the list, so it is a warning, and a list that is not there is not
// named (the owner's decision of 2026-11-08, D5 b; ADR-0233).
test('corpus-shape: a SOURCES.md holding no source table is named as a warning, and a missing one is not named', () => {
  const cases = {
    'rewritten as prose': [(dir) => writeText(resolve(dir, PATHS.sources), '# Sources\n\nThe list was here.\n'), 'sources-unparsed',
      `${PATHS.sources} holds no source table (a header row of ${HEADERS.sources.join(' | ')}, outside a code block or an HTML comment)`],
    'kept in an HTML comment': [(dir) => corrupt(dir, PATHS.sources, (text) => `${text.replace('| URL |', '<!--\n| URL |')}-->\n`), 'sources-unparsed',
      `${PATHS.sources} holds no source table`],
    'a directory in its place': [(dir) => { fs.rmSync(resolve(dir, PATHS.sources)); fs.mkdirSync(resolve(dir, PATHS.sources)); }, 'sources-unreadable',
      `${PATHS.sources} is not a readable file`],
  };
  for (const [label, [lose, rule, opening]] of Object.entries(cases)) {
    const dir = makePassingProject();
    lose(dir);
    const findings = runCheck('corpus-shape', snapshot(dir));
    assert.deepEqual(findings.map((f) => [f.severity, f.rule]), [['warn', rule]], `${label}: ${JSON.stringify(findings)}`);
    assert.ok(findings[0].detail.startsWith(opening), findings[0].detail);
    assert.equal(runPreflight(dir).pass, true, `${label}: a lost source list blocked the gate`);
  }
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.sources));
  assert.deepEqual(runCheck('corpus-shape', snapshot(dir)).map((f) => [f.severity, f.rule]), [['pass', 'shape']]);
});

// Independent audit 2026-11-04, its harness case S04 and open question 9: a plan.json that is not there
// passed the gate, while a truncated one failed (`plan-unparsed`). The plan is required and a gate
// marker, as the contract, the evidence table and raw/ are, and corpus-shape names its loss in every
// gated project (ADR-0233).
test('corpus-shape: a missing plan.json fails, named as the cause, and so does a directory in its place', () => {
  for (const [label, lose, opening] of [
    ['deleted', (dir) => fs.rmSync(resolve(dir, PATHS.plan)), `${PATHS.plan} does not exist`],
    ['a directory in its place', (dir) => { fs.rmSync(resolve(dir, PATHS.plan)); fs.mkdirSync(resolve(dir, PATHS.plan)); },
      `${PATHS.plan} is not a readable file (a directory, or a file that could not be read)`],
  ]) {
    const dir = makePassingProject();
    lose(dir);
    const findings = runCheck('corpus-shape', snapshot(dir));
    assert.deepEqual(findings.map((f) => [f.severity, f.rule]), [['fail', 'plan-missing']], `${label}: ${JSON.stringify(findings)}`);
    assert.ok(findings[0].detail.startsWith(`${opening} - a gated project keeps its collection plan there`), findings[0].detail);
    assert.deepEqual(runPreflight(dir).failures.map((f) => `${f.check}/${f.rule}`), ['corpus-shape/plan-missing'], `${label}: the gate passed without its plan`);
  }
});

// Found 2026-10-03 (output-reliability audit, G2): `U_99` was dropped by readCorpus and
// runChecks reported nothing - a blocking question vanished on a typo.
test('hygiene: a row whose ID does not match its table fails, naming the table, the ID and the line - once', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}| U_99 | Is the service usable? | Blocks the design | OPEN | |\n`);
  const line = readText(resolve(dir, PATHS.discovery)).split(/\r?\n/).findIndex((l) => l.startsWith('| U_99')) + 1;
  const findings = runChecks(snapshot(dir));
  const named = findings.filter((f) => /U_99/.test(f.detail ?? ''));
  assert.equal(named.length, 1, `expected one finding naming U_99, got ${JSON.stringify(named)}`);
  const [f] = named;
  assert.equal(f.severity, 'fail');
  assert.equal(f.check, 'hygiene');
  assert.equal(f.rule, 'malformed-id');
  assert.equal(f.row, 'U_99');
  assert.equal(f.line, line);
  assert.match(f.detail, new RegExp(`${PATHS.discovery}:${line}`), 'the table and line are not named');
  assert.match(f.detail, /U-/, 'no remedy naming the expected form');
});

test('order is part of the interface: findings arrive in registry order', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const names = runChecks(snapshot(dir)).map((f) => f.check);
  const seen = [...new Set(names)];
  const expected = CHECK_NAMES.filter((name) => seen.includes(name));
  assert.deepEqual(seen, expected);
});

// ---------------------------------------------------------------- supersession-aware checks
//
// ADR-0026 requires a re-collection to add a row and leave the old one standing. Two
// checks predated that ADR and warned about the very state it requires. Nobody noticed
// for four days, because nobody had performed a refresh - the first real one, on
// 2026-09-20, produced twelve warnings where the corpus had just been cleaned to nine.

/**
 * Take the passing fixture and REFRESH its one page: a second capture of the same URL,
 * collected later, with the unknown moved onto it. This is exactly the shape ADR-0026
 * prescribes, built through the real files so the real parser sees it.
 */
function withRefresh(dir, { transportOfOld = 'agent page fetch (no Firecrawl egress)', citeOld = false } = {}) {
  // The existing capture is DISCOVERED, not named.
  //
  // These two lines were literals - `2026-09-20-limits-example-a4e22bcd.md` and a
  // `2026-09-21-...` successor - and `makePassingProject` names its capture with
  // `today()`. So the fixture agreed with the test on exactly one calendar day. On
  // 2026-09-21 the copy failed with ENOENT and four tests went red, having passed all
  // through the day before.
  //
  // A test that only works on the date it was written is a test with an expiry nobody
  // wrote down. The refreshed name is derived from the real one so the pair cannot
  // disagree again, whatever the clock says.
  const rawDir = resolve(dir, PATHS.raw);
  const existing = fs.readdirSync(rawDir).filter((name) => name.endsWith('.md'));
  if (existing.length !== 1) {
    throw new Error(`withRefresh expects the fixture's single capture, found ${existing.length}: ${existing.join(', ')}`);
  }
  const oldRaw = `${PATHS.raw}/${existing[0]}`;

  // The refresh is a LATER day, derived from the capture's own date rather than written
  // down. `duplicate-url` exists to catch two rows for one URL on the SAME day, so a
  // refresh dated today - which is what the fixture produces - is correctly a duplicate.
  const oldDate = existing[0].slice(0, 10);
  const newDate = new Date(`${oldDate}T00:00:00Z`);
  newDate.setUTCDate(newDate.getUTCDate() + 1);
  const nextDay = newDate.toISOString().slice(0, 10);
  const newRaw = `${PATHS.raw}/${nextDay}-limits-example-refreshed.md`;
  const url = 'https://example.invalid/docs/limits';

  // The fresher capture, and a ledger entry for it.
  fs.copyFileSync(resolve(dir, oldRaw), resolve(dir, newRaw));
  const ledger = readText(resolve(dir, PATHS.ledger), '').trim().split('\n');
  const first = JSON.parse(ledger[0]);
  ledger[0] = JSON.stringify({ ...first, transport: transportOfOld });
  ledger.push(JSON.stringify({
    ...first, seq: 2, at: `${nextDay}T00:00:00.000Z`, raw: newRaw, transport: 'firecrawl-cli', prev: first.entrySha256,
  }));
  writeText(resolve(dir, PATHS.ledger), `${ledger.join('\n')}\n`);

  // The fresher row.
  const evidence = readText(resolve(dir, PATHS.evidence), '');
  writeText(resolve(dir, PATHS.evidence),
    `${evidence.trimEnd()}\n| E-02 | ${nextDay} | P | ${url} | A re-read of the same page. | ${newRaw} |\n`);

  // The unknown moves to it, unless a test wants the stale citation left in place.
  if (!citeOld) {
    writeText(resolve(dir, PATHS.discovery),
      readText(resolve(dir, PATHS.discovery), '').split('| CLOSED | E-01').join('| CLOSED | E-02'));
  }
  return dir;
}

test('a refresh does not trip duplicate-url - two rows for one URL is the DESIGN', () => {
  const corpus = snapshot(withRefresh(makePassingProject()));
  const dupes = runCheck('hygiene', corpus).filter((f) => f.rule === 'duplicate-url');
  assert.deepEqual(dupes.map((f) => f.detail), [], 'a refresh was reported as a hygiene problem');
});

test('two rows for one URL fetched the SAME DAY is still a duplicate', () => {
  // The real thing the check was written for; it has to survive the fix above.
  const dir = makePassingProject();
  // Same-day means the FIXTURE's day, read from the capture it wrote - not a literal.
  // This line carried `2026-09-20` twice and so agreed with the fixture on exactly one
  // calendar day, which is the defect the helper above was just fixed for.
  const existing = fs.readdirSync(resolve(dir, PATHS.raw)).find((name) => name.endsWith('.md'));
  const sameDay = existing.slice(0, 10);
  const evidence = readText(resolve(dir, PATHS.evidence), '');
  writeText(resolve(dir, PATHS.evidence),
    `${evidence.trimEnd()}\n| E-02 | ${sameDay} | P | https://example.invalid/docs/limits | Same day, second row. | ${PATHS.raw}/${existing} |\n`);

  const dupes = runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'duplicate-url');
  assert.equal(dupes.length, 1, 'a same-day duplicate stopped being reported');
  assert.match(dupes[0].detail, /same day/);
});

// Independent audit 2026-11-04, FP-036 (B-6): the warning said "on the same day" whatever the two rows'
// Retrieved cells held. A row below the current one, citing an older capture of its URL, is warned of
// with the two rows dated apart: each row's date is named now, and the day only where it is one.
test("duplicate-url names the two rows' dates, and the same day only where it is one", () => {
  const dir = makePassingProject();
  const existing = fs.readdirSync(resolve(dir, PATHS.raw)).find((name) => name.endsWith('.md'));
  const day = existing.slice(0, 10);
  const earlier = new Date(`${day}T00:00:00Z`);
  earlier.setUTCDate(earlier.getUTCDate() - 1);
  const before = earlier.toISOString().slice(0, 10);
  const older = `${PATHS.raw}/${before}-limits-example-older.md`;
  fs.copyFileSync(resolve(dir, `${PATHS.raw}/${existing}`), resolve(dir, older));
  const evidence = readText(resolve(dir, PATHS.evidence), '');
  const add = (date, raw) => writeText(resolve(dir, PATHS.evidence),
    `${evidence.trimEnd()}\n| E-02 | ${date} | P | https://example.invalid/docs/limits | A second read. | ${raw} |\n`);
  const said = () => runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'duplicate-url').map((f) => f.detail);
  add(before, older);
  assert.deepEqual(said(), [`E-02, retrieved ${before}, cites the same URL as E-01, retrieved ${day} - one row per fetched page`]);
  add(day, `${PATHS.raw}/${existing}`);
  assert.deepEqual(said(), [`E-02 cites the same URL as E-01 on the same day, ${day} - one row per fetched page`]);
});

test('transport-provenance goes quiet about a superseded row nothing relies on', () => {
  // Six such warnings stood in this project's own corpus after its refresh. Reporting
  // the provenance of a capture no claim rests on buries the rows that carry one.
  const corpus = snapshot(withRefresh(makePassingProject()));
  const warned = runCheck('transport-provenance', corpus).filter((f) => f.severity === 'warn');
  assert.deepEqual(warned.map((f) => f.detail), [],
    'a released historical row was still reported');
});

test('transport-provenance still speaks up when the superseded row IS still cited', () => {
  // The safety property. Going quiet must depend on nothing relying on the row - not on
  // the row merely being old. A claim resting on an unmetered capture is still that.
  const corpus = snapshot(withRefresh(makePassingProject(), { citeOld: true }));
  const warned = runCheck('transport-provenance', corpus).filter((f) => f.severity === 'warn');
  assert.equal(warned.length, 1, 'a cited unmetered capture stopped being reported');
  assert.match(warned[0].detail, /E-01/);
});

test('supersededRows maps each replaced row to the row that replaced it', () => {
  const map = supersededRows(snapshot(withRefresh(makePassingProject())));
  assert.equal(map.get('E-01').id, 'E-02');
  assert.equal(map.has('E-02'), false, 'the newest row was marked superseded');
});

test('an unrefreshed corpus has nothing superseded, and no check changes behaviour', () => {
  const corpus = snapshot(makePassingProject());
  assert.equal(supersededRows(corpus).size, 0);
  for (const name of CHECK_NAMES) {
    assert.equal(failures(runCheck(name, corpus, { localHooksPath: null })).length, 0, name);
  }
});

// G4 of the output-reliability audit (2026-10-03). `supersededRows` ordered same-day rows by
// their place in the TABLE and never read the ledger, so with captures A and B of one URL
// fetched A, then B, then A - the third fetch reuses A's file, as `collectOne` does for
// identical bytes - the collector held A current while this check said B had superseded it,
// and swapping the two evidence rows swapped the verdict. A same-day tie is now broken by
// the ledger's order, the rule `newer` (corpus.mjs) already applies for the collector.
function abaProject({ dateOfA = null, dateOfB = null } = {}) {
  const date = dateOfA ?? today();
  const dir = makePassingProject(tempDir('fp-checks-aba-'), { date });
  const url = 'https://example.invalid/docs/limits';
  const a = readCorpus(dir).captures.entries[0];
  const b = writeRaw(dir, {
    url, title: 'Limits', cmd: a.command, statusCode: 200, transport: 'firecrawl-cli', completeness: 'full',
    markdown: `# Limits\n\n${'The free plan now allows 20 requests per minute and includes 500 credits. '.repeat(30)}`,
  }, { date: dateOfB ?? date });
  assert.notEqual(b.file, a.file, 'the fixture wrote B over A, so it proves nothing');
  const fetched = (entry, at) => appendFetch(dir, {
    op: 'scrape', url, type: 'P', raw: entry.file, bodySha256: sha256File(resolve(dir, entry.file)),
    transport: 'firecrawl-cli', completeness: 'full', cmd: entry.command, at,
  });
  // The ledger already holds A (seq 1). Then B, then A's bytes again - its capture is reused
  // and recorded last - so the ledger reads A, B, A.
  fetched(b, `${b.retrieved}T01:00:00.000Z`);
  fetched(a, `${b.retrieved}T02:00:00.000Z`);
  const rows = (...lines) => {
    const header = readText(resolve(dir, PATHS.evidence)).split('\n').filter((l) => l.startsWith('|')).slice(0, 2);
    writeText(resolve(dir, PATHS.evidence), `# Evidence\n\n${header.join('\n')}\n${lines.join('\n')}\n`);
    return snapshot(dir);
  };
  const row = (id, entry) => `| ${id} | ${entry.retrieved} | P | ${url} | A reading of the page. | ${entry.file} |`;
  return { dir, url, a, b, rows, row };
}

test('supersededRows: on one day the ledger says which capture is current, whatever the table order', () => {
  const { url, a, b, rows, row } = abaProject();
  for (const order of [[row('E-01', a), row('E-02', b)], [row('E-02', b), row('E-01', a)]]) {
    const corpus = rows(...order);
    assert.equal(corpus.chain.ok, true, 'the fixture ledger does not verify, so the rank it gives is not real');
    assert.equal(corpus.captures.byUrl.get(url).file, a.file, 'the collector itself holds A current');
    const ids = order.map((line) => line.slice(2, 6)).join(', ');
    assert.equal(supersededRows(corpus).get('E-02')?.id, 'E-01', `E-02 (B) was not superseded by E-01 (A) with the rows ordered ${ids}`);
    assert.equal(supersededRows(corpus).has('E-01'), false, `the row the ledger holds current was marked superseded with the rows ordered ${ids}`);
  }
});

test('supersededRows: a later retrieval date still wins over the ledger\'s order', () => {
  // B is retrieved the day after A, then A's bytes come back and its capture is reused: the
  // ledger reads A, B, A, but B's date is later, and the date decides first - as in `newer`.
  const { a, b, rows, row } = abaProject({ dateOfB: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) });
  for (const order of [[row('E-01', a), row('E-02', b)], [row('E-02', b), row('E-01', a)]]) {
    const map = supersededRows(rows(...order));
    assert.equal(map.get('E-01')?.id, 'E-02', 'the later date lost to the ledger');
    assert.equal(map.has('E-02'), false);
  }
});

test('supersededRows: a capture no fetch recorded ranks below one the ledger holds, then by table order', () => {
  const { dir, a, rows, row } = abaProject();
  // Same-day captures nobody fetched: copies of A under names the ledger never saw.
  const unranked = (name) => {
    const file = `${PATHS.raw}/${a.retrieved}-${name}.md`;
    fs.copyFileSync(resolve(dir, a.file), resolve(dir, file));
    return { ...a, file };
  };
  const c = unranked('limits-copy-c');
  const d = unranked('limits-copy-d');
  for (const order of [[row('E-01', a), row('E-02', c)], [row('E-02', c), row('E-01', a)]]) {
    assert.equal(supersededRows(rows(...order)).get('E-02')?.id, 'E-01', 'a file no fetch produced outranked a fetched one');
  }
  // Among unranked rows the table's order decides, as it did before: the last row wins.
  assert.equal(supersededRows(rows(row('E-02', c), row('E-03', d))).get('E-02')?.id, 'E-03');
  assert.equal(supersededRows(rows(row('E-03', d), row('E-02', c))).get('E-03')?.id, 'E-02');
});

// Review of the G4 and G8 fixes (2026-10-03). Freshness and supersession read the capture's
// date through `captureOf`, which for a row with a BLANK Raw cell answers the URL's latest
// capture - a later fetch the row never read. So blanking E-01's Raw cell made a 2026-01-01
// reading fresh by borrowing a fetch from today, lost the stale warning, and drew a
// date-mismatch telling the operator to write today's date into the row. The capture a row
// is judged by is the one it names; a row naming none is judged by its cell.
test('unknown-closure and hygiene: a row with a blank Raw cell is judged by its own date, not by a later capture of its URL', () => {
  const { a, b, rows, row } = abaProject({ dateOfA: '2020-01-01', dateOfB: today() });
  const corpus = rows(row('E-01', { ...a, file: '' }));
  assert.equal(corpus.captures.byUrl.get(b.url).file, b.file, 'the URL\'s latest capture is today\'s, which the row never read');
  assert.equal(corpus.evidence[0].raw, '', 'the fixture row names no capture');
  const stale = runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).find((f) => f.rule === 'stale-evidence');
  assert.ok(stale, 'a later fetch of the URL made a 2020 reading fresh');
  assert.match(stale.detail, /2020-01-01|days ago/, stale.detail);
  const mismatch = runCheck('hygiene', corpus).filter((f) => f.rule === 'date-mismatch');
  assert.deepEqual(mismatch, [], `a row naming no capture has nothing to reconcile against: ${JSON.stringify(mismatch)}`);
});

// Supersession ordered same-URL rows by the TABLE cell first, against G8's own rule that the
// capture's date is the one judged: E-01 fetched 09-20 with its cell edited to 09-30, E-02
// fetched 09-25 and cited by U-1 - one table edit failed the gate on the genuinely newest
// row and told the operator to cite the older one.
test('supersededRows: the capture\'s date decides which row is current, not the editable table cell', () => {
  const { a, b, rows, row } = abaProject({ dateOfA: '2026-09-20', dateOfB: '2026-09-25' });
  for (const order of [[row('E-01', { ...a, retrieved: '2026-09-30' }), row('E-02', b)], [row('E-02', b), row('E-01', { ...a, retrieved: '2026-09-30' })]]) {
    const corpus = rows(...order);
    const map = supersededRows(corpus);
    assert.equal(map.get('E-01')?.id, 'E-02', 'the edited cell outranked the later capture');
    assert.equal(map.has('E-02'), false, 'the newest capture was marked superseded');
    assert.ok(runCheck('hygiene', corpus).some((f) => f.rule === 'date-mismatch' && f.row === 'E-01'), 'the edit itself is still named');
  }
});

// The stale-evidence hint named a fresher row by comparing table cells, so an old row whose
// cell was edited to today hid the fresh capture that could replace it.
test('unknown-closure: the fresher row a stale citation is pointed at is found by capture date', () => {
  const { a, b, rows, row } = abaProject({ dateOfA: '2020-01-01', dateOfB: today() });
  const corpus = rows(row('E-01', { ...a, retrieved: today() }), row('E-02', b));
  const stale = runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).find((f) => f.rule === 'stale-evidence');
  assert.ok(stale, 'E-01 is judged by its 2020 capture');
  assert.match(stale.detail, /E-02 is already a fresher capture/, stale.detail);
});

// A future date in the CAPTURE hid the row's age as well as one in the cell did, and only
// date-mismatch reported it; a collector whose clock was ahead is still not evidence.
test('hygiene: a capture retrieved in the future fails future-date, whatever the table cell says', () => {
  const corpus = snapshot(makePassingProject());
  const future = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  const capture = captureOf(corpus, corpus.evidence[0]);
  capture.retrieved = future;
  assert.equal(captureOf(corpus, corpus.evidence[0]).retrieved, future, 'the in-memory capture is the one the row names');
  const f = runCheck('hygiene', corpus).find((x) => x.rule === 'future-date');
  assert.ok(f, 'a future date in the capture passed without a word');
  assert.equal(f.severity, 'fail');
  assert.equal(f.row, 'E-01');
  assert.ok(f.detail.includes(capture.file) && f.detail.includes(future), f.detail);
  assert.equal(runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).some((x) => x.rule === 'stale-evidence'), false);
});

// Two readings the mutation audit (2026-10-03) found no test pinned: a capture dated by a full
// timestamp agrees with a day-only cell, and a cell that does not parse is one finding.
test('hygiene: a capture\'s full timestamp agrees with a day-only cell, and an unparseable cell is one finding', () => {
  const corpus = snapshot(makePassingProject());
  captureOf(corpus, corpus.evidence[0]).retrieved = `${today()}T17:38:25.128Z`;
  const findings = runCheck('hygiene', corpus);
  assert.equal(findings.some((f) => f.rule === 'date-mismatch'), false, JSON.stringify(findings.filter((f) => f.rule === 'date-mismatch')));

  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \| )\d{4}-\d{2}-\d{2}/m, '$1not-a-date'));
  const hygiene = runCheck('hygiene', snapshot(dir));
  assert.equal(hygiene.filter((f) => f.rule === 'unparseable-date').length, 1, JSON.stringify(hygiene));
  assert.equal(hygiene.some((f) => f.rule === 'date-mismatch'), false, 'an unparseable cell is unparseable-date\'s to name, once');
});

// `fn`, run with this process's time zone set to `zone` and then restored. Set in the process: a
// `TZ=` prefix in Git Bash did not reach node on the operator's machine. The offset is asserted, so
// a node that ignored the zone fails the case rather than passing it unrun. Deleting TZ left node on
// Windows in the zone set last, so the host's own zone is set back before TZ is deleted, and checked.
const ZONES = [['UTC', 0], ['Pacific/Auckland', -720], ['America/Los_Angeles', 420]];
function inZone([zone, offsetInAugust], fn) {
  const saved = process.env.TZ;
  const host = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let result;
  process.env.TZ = zone;
  try {
    assert.equal(new Date(Date.UTC(2026, 7, 10)).getTimezoneOffset(), offsetInAugust, `node did not take the time zone ${zone}`);
    result = fn();
  } finally {
    process.env.TZ = saved ?? host;
    if (saved === undefined) delete process.env.TZ;
  }
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, host, `the time zone ${host} was not restored`);
  return result;
}

// Independent audit 2026-11-04, FP-012 (B-3): a Retrieved cell that is not an ISO day was read at this
// machine's midnight and its day taken in UTC, so `2026/09/20` against a capture of 2026-09-20 drew
// date-mismatch east of UTC and nothing west of it - one corpus, two verdicts under --strict. One
// grammar now: an ISO day, or a timestamp naming its offset; anything else is unparseable-date in every
// zone, `2026-02-30` too (gap audit 2026-10-03, rank 13). A capture's full timestamp, which captures
// written before 2026-09-19 carry, still agrees with a day-only cell (ADR-0244).
test('hygiene: a Retrieved cell that is not an ISO day is unparseable-date in every time zone, and no zone makes a correct row a date-mismatch', () => {
  const corpus = snapshot(makePassingProject(undefined, { date: '2026-09-20' }));
  const row = corpus.evidence[0];
  const capture = captureOf(corpus, row);
  const dates = () => runCheck('hygiene', corpus).filter((f) => /date/.test(f.rule)).map((f) => `${f.rule} ${f.row}`);
  for (const zone of ZONES) {
    inZone(zone, () => {
      for (const cell of ['2026/09/20', 'Sep 20, 2026', '2026-9-20', '2026-09-20T00:00:00', '2026-02-30']) {
        row.retrieved = cell;
        assert.deepEqual(dates(), ['unparseable-date E-01'], `${zone[0]}: ${cell}`);
      }
      row.retrieved = '2026-09-20';
      assert.deepEqual(dates(), [], `${zone[0]}: the ISO cell`);
      capture.retrieved = '2026-09-20T23:38:25.128Z';
      assert.deepEqual(dates(), [], `${zone[0]}: a capture's full timestamp against the day-only cell`);
      capture.retrieved = '2026-09-20';
    });
  }
  row.retrieved = 'Sep 20, 2026';
  assert.match(runCheck('hygiene', corpus).find((f) => f.rule === 'unparseable-date').detail, /written YYYY-MM-DD/);
});

// The independent audit 2026-11-04's open question 10 (B-3's age half, reasoned there, not run): a row's
// age came from the same reading, so at 05:00 UTC in Los Angeles `Aug 10, 2026` was 89 days old and
// `2026-08-10` 90, and stale-evidence at maxAgeDays 89 held or fell by the spelling alone. An ISO day is
// the same age in every zone; any other spelling is no age, and a row judged by such a cell is
// unparseable-date's to name, not aged (ADR-0244).
test('unknown-closure: a row is aged by an ISO day alone, the same in every time zone, and any other spelling is no age', () => {
  const now = new Date('2026-11-08T05:00:00.000Z');
  const corpus = snapshot(makePassingProject(undefined, { date: '2020-01-01' }));
  const row = corpus.evidence[0];
  row.raw = '';
  for (const zone of ZONES) {
    inZone(zone, () => {
      assert.equal(ageInDays('2026-08-10', now), 90, zone[0]);
      assert.equal(ageInDays('2026-09-13T17:38:25.128Z', now), 55, zone[0]);
      assert.equal(ageInDays('2026-08-10T23:00:00+02:00', now), 89, zone[0]);
      for (const other of ['Aug 10, 2026', '2026/08/10', '2026-8-10', '2026-08-10T00:00:00', '2026-02-30', '2026-00-13', 'foo 12']) {
        assert.equal(ageInDays(other, now), null, `${zone[0]}: ${other}`);
      }
      for (const [cell, aged] of [['2020-01-01', true], ['Jan 1, 2020', false], ['2020/01/01', false]]) {
        row.retrieved = cell;
        assert.equal(runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).some((f) => f.rule === 'stale-evidence'), aged, `${zone[0]}: ${cell}`);
        assert.equal(runCheck('hygiene', corpus).some((f) => f.rule === 'unparseable-date'), !aged, `${zone[0]}: ${cell}`);
      }
    });
  }
});

// Gap audit 2026-10-03, rank 1: the row the parser could not keep is a FAIL, like a mistyped ID.
test('hygiene: a table-split problem fails by name, once, and corpus-shape does not repeat it', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/(\| U-1 \|[^\n]*\n)/, '$1\n| U-2 | A second blocking question? | It decides the design | OPEN | |\n'));
  const corpus = snapshot(dir);
  const findings = runChecks(corpus, { localHooksPath: null }).filter((f) => /table-split/.test(f.rule) || /U-2/.test(f.detail));
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.equal(findings[0].check, 'hygiene');
  assert.equal(findings[0].rule, 'table-split');
  assert.equal(findings[0].severity, 'fail');
  assert.match(findings[0].detail, /DISCOVERY\.md:\d+/);
});

// #331: a row that lost its leading pipe ended the evidence table, and every row below it was
// then a table-split and every unknown citing one a dangling citation - for rows that are there.
test('hygiene: a row without its leading pipe is a row, so no split and no dangling citation is reported', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \| .*)$/m, (row) => `${row.replace(/^\| E-01 \| /, 'E-02 | ')}\n${row}`));
  const findings = runChecks(snapshot(dir), { localHooksPath: null })
    .filter((f) => f.rule === 'table-split' || f.rule === 'dangling-citation');
  assert.deepEqual(findings, []);
});

// ---------------------------------------------------------------- corroboration

/** Rewrite the fixture's evidence table and the unknown that cites it. */
function withEvidence(dir, rows, cites) {
  const header = readText(resolve(dir, PATHS.evidence)).split('\n').slice(0, 4).join('\n');
  writeText(resolve(dir, PATHS.evidence), `${header}
| ID | Retrieved | Type | URL | Finding | Raw |
|---|---|---|---|---|---|
${rows.join('\n')}
`);
  corrupt(dir, PATHS.discovery, (text) => text.replace(/\| CLOSED \|[^|]*\|/, `| CLOSED | ${cites} |`));
  return dir;
}

/**
 * A page of `words` different words. Under 44 it holds fewer than MIN_SHINGLES (40) different
 * 5-word runs, so `sketch` returns null for it; two pages of different stems share no run.
 */
const wordsPage = (words, stem = 'word') => Array.from({ length: words }, (_, i) => `${stem}${i}`).join(' ');

/**
 * Two different pages on two sites, each long enough to be compared, cited as `cites`: the
 * corroborated case. Rows that name a capture the fixture does not have carry no sketch, and
 * since 2026-11-08 they are `unjudged` (ADR-0210), so they cannot stand for it.
 */
const twoDocuments = (cites = 'E-01 and E-02') => withRealPages([
  { url: 'https://example.invalid/a', markdown: wordsPage(60, 'alpha') },
  { url: 'https://other.invalid/b', markdown: wordsPage(60, 'beta') },
], cites);

/** The sketch the snapshot holds for the capture an evidence row names. */
const citedSketch = (corpus, id) => corpus.captures.sketches.get(captureOf(corpus, corpus.evidence.find((row) => row.id === id))?.file);

test('corroboration: one row is reported, because one reading proves one reading', () => {
  // The hole this check was added for. Before it, a corpus in which every unknown rested
  // on a single page passed preflight AND --strict with nothing to say - and from inside
  // such a corpus a single correct source and a single lucky one are the same thing.
  const findings = runCheck('corroboration', snapshot(makePassingProject()));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].rule, 'single-source');
  assert.match(findings[0].detail, /rests on E-01 alone/);
});

test('corroboration: two rows from ONE host is a second reading, not a second witness', () => {
  // The distinction that matters and that the count alone cannot make. Two pages from one
  // vendor catch a misreading; they cannot catch the vendor being wrong about itself.
  const dir = withEvidence(makePassingProject(), [
    '| E-01 | 2026-09-14 | P | https://example.invalid/docs/limits | ten a minute | research/raw/x.md |',
    '| E-02 | 2026-09-14 | P | https://example.invalid/docs/pricing | ten a minute | research/raw/x.md |',
  ], 'E-01 and E-02 agree');
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].rule, 'one-voice');
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].detail, /all are example\.invalid/);
});

test('corroboration: two hosts is independent support, and passes', () => {
  // Two different pages, long enough to be compared. Until 2026-11-08 both rows named a
  // capture the fixture does not have, so neither had a sketch, and the pass this asserts
  // was given for two pages nothing compared - the independent audit's FP-010. That case is
  // `unjudged` now, below (ADR-0210).
  const findings = runCheck('corroboration', snapshot(twoDocuments()));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'independent');
  assert.match(findings[0].detail, /2 distinct documents across 2 hosts; closest pair 0\.00$/);
});

// Independent audit 2026-11-04, FP-010 (B-1). `sketch` returns null for a page with too little
// text to fingerprint, `documentGroups` made each such row a document of its own, and two
// byte-identical captures of 19 to 43 words on two registrable domains graded `independent` -
// the best grade, for a pair nothing compared - while the same text at 44 words graded
// `mirror`. Under evidencePolicy=strict the short pair therefore passed and the longer one failed.
test('corroboration: two identical pages too short to compare are unjudged, never independent (FP-010)', () => {
  const pair = (words) => withRealPages([
    { url: 'https://a.example.com/limits', markdown: wordsPage(words) },
    { url: 'https://b.example.net/limits', markdown: wordsPage(words) },
  ]);
  for (const words of [20, 43]) {
    const corpus = snapshot(pair(words));
    assert.deepEqual(['E-01', 'E-02'].map((id) => citedSketch(corpus, id)), [null, null],
      `${words} words were fingerprinted, so this proves nothing`);
    const findings = runCheck('corroboration', corpus);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, 'unjudged', `${words} words: ${findings[0].rule}: ${findings[0].detail}`);
    assert.equal(findings[0].severity, 'warn', 'it reports, and never fails on its own');
    assert.equal(findings[0].detail, 'U-1 cites 2 rows across 2 hosts, but E-01 and E-02 hold too little text to compare '
      + '(fewer than 40 different 5-word runs), so whether they are independent witnesses or one republished copy was not measured');
  }
  // The word threshold: at 44 the pair is fingerprinted, and the same text is one document.
  const long = runCheck('corroboration', snapshot(pair(44)))[0];
  assert.equal(long.rule, 'mirror', long.detail);

  // The verdict it decided. Under evidencePolicy=strict the short pair passed.
  const home = tempDir('fp-unjudged-policy-');
  const config = path.join(home, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ evidencePolicy: 'strict' }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: config };
  const verdict = runPreflight(pair(20), { env, only: ['corroboration'] });
  assert.equal(verdict.evidencePolicy, 'strict', 'the config did not select the policy, so this proves nothing');
  assert.deepEqual(verdict.failures.map((f) => [f.rule, f.promoted]), [['unjudged', 'evidencePolicy=strict']], 'evidencePolicy=strict passed a pair nothing compared');
});

// Independent audit 2026-11-04, FP-010 (B-1), the other half. Two different pages on two sites
// are two witnesses whatever else is cited, so a short third citation - an API answer, a
// changelog line - does not take the grade away: it is named, and not counted. It was counted,
// as a document of its own: "3 distinct documents across 3 hosts" for a page nothing compared.
test('corroboration: a page too short to compare does not spoil two compared documents, and is not counted (FP-010)', () => {
  const dir = withRealPages([
    { url: 'https://vendor.example.com/limits', markdown: wordsPage(60, 'alpha') },
    { url: 'https://other.example.net/limits', markdown: wordsPage(60, 'beta') },
    { url: 'https://third.example.org/limits', markdown: wordsPage(20, 'gamma') },
  ]);
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'independent');
  assert.equal(findings[0].detail, 'U-1 rests on 2 distinct documents across 2 hosts; closest pair 0.00; E-03 holds too little '
    + 'text to compare (fewer than 40 different 5-word runs), so it is not counted');
});

// Independent audit 2026-11-04, FP-010 (B-1): the fixture ADR-0036 named the regression test of
// its null rule. Two rows whose Raw cells name a capture that is not on disk have no sketch
// either, and they graded `independent` - two distinct documents that nothing compared.
// `citations` fails the missing captures; this check no longer counts them as documents.
test('corroboration: a row with no capture, or one never fingerprinted, is not counted as a document (FP-010)', () => {
  const dir = withEvidence(makePassingProject(), [
    '| E-01 | 2026-09-14 | P | https://example.invalid/docs/limits | ten a minute | research/raw/x.md |',
    '| E-02 | 2026-09-14 | P | https://other.invalid/reference | ten a minute | research/raw/x.md |',
  ], 'E-01 and E-02 agree');
  const missing = runCheck('corroboration', snapshot(dir))[0];
  assert.equal(missing.rule, 'unjudged', missing.detail);
  assert.match(missing.detail, /, but E-01 and E-02 have no capture to compare, so whether/);

  // A snapshot that holds no sketch for a capture - read as the collector reads its own,
  // without them - says that, not "too little text".
  const corpus = snapshot(twoDocuments());
  assert.equal(runCheck('corroboration', corpus)[0].rule, 'independent', 'the pages were not compared, so this proves nothing');
  corpus.captures.sketches.clear();
  const unsketched = runCheck('corroboration', corpus)[0];
  assert.equal(unsketched.rule, 'unjudged', unsketched.detail);
  assert.match(unsketched.detail, /, but E-01 and E-02 were not fingerprinted, so whether/);
});

// FP-010's escape (ADR-0210). With no compared second witness the unknown is not corroborated,
// so a reviewer's reasoned [single-witness: ...] note settles it on the record. It was reported
// `single-witness-stale` - the note called false - because the pair nothing compared counted.
test('corroboration: a reasoned single-witness note settles an unjudged pair, and is not called stale (FP-010)', () => {
  const dir = withRealPages([
    { url: 'https://a.example.com/limits', markdown: wordsPage(20) },
    { url: 'https://b.example.net/limits', markdown: wordsPage(20) },
  ], 'E-01 and E-02 [single-witness: both pages print the vendor one-line notice word for word, so they are one witness]');
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'single-witness', findings[0].detail);
  assert.match(findings[0].detail, /was not measured - accepted on the record: both pages print the vendor/);
});

// The mirror regression. `lira.epac.to` republishes Node's single-executable
// documentation six major versions behind `nodejs.org`, and the host heuristic graded
// that pair `independent` - its BEST grade - for one witness plus a staleness the
// freshness check cannot see, because freshness grades when a page was FETCHED.
//
// These use the real two captures rather than synthetic near-duplicates: the whole
// question is whether the threshold survives contact with a genuinely stale mirror,
// which two copies of lorem ipsum would not test.

const seaRawDir = path.join(KIT_ROOT, '..', 'docs', 'decisions', '2026-09-21-sea-assets', 'research', 'raw');

function realCapture(needle) {
  const name = fs.readdirSync(seaRawDir).find((f) => f.includes(needle) && f.endsWith('.md'));
  assert.ok(name, `no capture matching ${needle}`);
  const text = fs.readFileSync(path.join(seaRawDir, name), 'utf8');
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/** Put real page bodies into the fixture under chosen URLs, and cite them all (or as `cites` says). */
function withRealPages(pages, cites = pages.map((_, i) => `E-0${i + 1}`).join(' and ')) {
  const dir = makePassingProject();
  const rows = [];
  pages.forEach((page, i) => {
    const entry = writeRaw(dir, {
      url: page.url,
      title: `page ${i + 1}`,
      markdown: page.markdown,
      cmd: `firecrawl scrape ${page.url}`,
      statusCode: 200,
      transport: 'firecrawl-cli',
      completeness: 'full',
    }, { date: '2026-09-21' });
    rows.push(`| E-0${i + 1} | 2026-09-21 | P | ${page.url} | finding ${i + 1} | ${entry.file} |`);
  });
  return withEvidence(dir, rows, cites);
}

test('corroboration: a row named twice in the prose is one source, not a mirror of itself', () => {
  // Found by running the document grouping over a real corpus. `citedIds` returns every
  // E-## mention in the Evidence cell, so prose that names E-01 twice yielded the SAME row
  // twice; grouping then folded the duplicate and reported a "republished copy" about a row
  // that was only ever mentioned twice. Host-counting hid it - duplicates inflated the row
  // count but collapsed in the host Set, so the old finding was right by accident.
  const dir = withEvidence(makePassingProject(), [
    '| E-01 | 2026-09-14 | P | https://example.invalid/docs/limits | ten a minute | research/raw/x.md |',
  ], 'E-01 says ten a minute, and E-01 also gives the credit total');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].rule, 'single-source', 'one row mentioned twice is still one row');
  assert.match(findings[0].detail, /rests on E-01 alone/);
  assert.doesNotMatch(findings[0].detail, /republished/);
});

test('corroboration: a stale mirror on a second host is one document, not two witnesses', () => {
  const dir = withRealPages([
    { url: 'https://nodejs.org/api/single-executable-applications.html', markdown: realCapture('-nodejs-') },
    { url: 'https://lira.epac.to/DOCS/nodejs/api/single-executable-applications.html', markdown: realCapture('epac') },
  ]);
  const findings = runCheck('corroboration', snapshot(dir));

  // The precondition that made the old behaviour wrong: these ARE two different hosts,
  // so host-counting alone had every reason to call this independent. It still must not.
  assert.equal(findings[0].rule, 'mirror');
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].detail, /across 2 hosts but they are the same document/);
});

test('corroboration: a Japanese page on two hosts is one document, not two witnesses (#333)', () => {
  // Thirty sentences ended by 。 alone: the word rule read thirty tokens, too few to judge, so
  // the pair graded `independent` - the inversion, for a script without word spaces (ADR-0176).
  const WHO = ['無料プラン', '有料プラン', '管理者', '利用者', '開発者', '請求担当'];
  const WHAT = ['一分あたりの要求数', '月間の上限', '保存期間', '同時接続数', '応答の形式'];
  const DO = ['確認できます', '変更できません', '設定画面に表示されます', '翌月に戻ります', '通知されます'];
  const page = Array.from({ length: 30 }, (_, i) => `${WHO[i % 6]}では${WHAT[i % 5]}を${DO[(i * 2) % 5]}`).join('。');
  const dir = withRealPages([
    { url: 'https://vendor.example.jp/docs/limits', markdown: page },
    { url: 'https://mirror.example.net/vendor/limits', markdown: page },
  ]);
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].rule, 'mirror', findings[0].detail);
  assert.match(findings[0].detail, /across 2 hosts but they are the same document/);
});

test('corroboration: a mirror does not outrank two genuinely different pages', () => {
  // The inversion stated as an ordering. A mirror must never grade better than the
  // honest `one-voice` that two real pages from one vendor earn.
  const mirrored = runCheck('corroboration', snapshot(withRealPages([
    { url: 'https://nodejs.org/api/single-executable-applications.html', markdown: realCapture('-nodejs-') },
    { url: 'https://lira.epac.to/DOCS/nodejs/api/single-executable-applications.html', markdown: realCapture('epac') },
  ])))[0];
  assert.notEqual(mirrored.severity, 'pass', 'a mirror must not pass while one-voice warns');
});

test('corroboration: a third, genuinely different page rescues a mirrored pair', () => {
  const dir = withRealPages([
    { url: 'https://nodejs.org/api/single-executable-applications.html', markdown: realCapture('-nodejs-') },
    { url: 'https://lira.epac.to/DOCS/nodejs/api/single-executable-applications.html', markdown: realCapture('epac') },
    { url: 'https://github.com/nodejs/single-executable/discussions/17', markdown: realCapture('bundling') },
  ]);
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'independent');
  // Two documents, not three rows - and the count of folded copies is stated rather
  // than silently absorbed, so a reader can see why three rows bought two witnesses.
  assert.match(findings[0].detail, /2 distinct documents across 2 hosts/);
  assert.match(findings[0].detail, /1 of 3 rows are republished copies/);
});

// collection-attempts had no tests until 2026-09-26. It counted an attempt only when the
// unknown's cell named a URL present in the ledger, so a KNOWN-UNKNOWN citing the E-row it
// reached for - the stronger proof, since an E-row is a CAPTURE of that URL - was warned as
// never attempted. Found by a real corpus (docs/decisions/2026-09-26-actions-sept-changes U-2).

test('collection-attempts: a KNOWN-UNKNOWN citing a captured E-row was reached for', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED |', '| KNOWN-UNKNOWN |'));
  const findings = runCheck('collection-attempts', snapshot(dir));
  assert.equal(warnings(findings).length, 0, findings.map((f) => f.detail).join('\n'));
});

test('collection-attempts: naming the URL itself still counts, as it always did', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |',
    '| KNOWN-UNKNOWN | tried https://example.invalid/docs/limits; verify on day one |'));
  assert.equal(warnings(runCheck('collection-attempts', snapshot(dir))).length, 0);
});

test('collection-attempts: a KNOWN-UNKNOWN that reached for nothing is still warned', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |',
    '| KNOWN-UNKNOWN | login-walled; verify on day one |'));
  const findings = warnings(runCheck('collection-attempts', snapshot(dir)));
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /no recorded fetch attempt/);
});

test('collection-attempts: citing an E-row that does not exist is not an attempt', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |',
    '| KNOWN-UNKNOWN | E-09 would say; verify on day one |'));
  assert.equal(warnings(runCheck('collection-attempts', snapshot(dir))).length, 1);
});

// The re-review of c0bdbbf (2026-11-08), C36b-F3: the writers write a URL cell with its `<` as `%3C` (ADR-0207), and
// the ledger keeps the URL as fetched; collection-attempts compared the cited row's cell with the ledger's URL as
// strings, so a KNOWN-UNKNOWN resting on the page the kit fetched from `.../users/<id>` was warned as never reached
// for, and failed the gate under --strict. The two are compared as URLs, as the check's neighbours compare them. On
// the code before, it warned.
test('collection-attempts: a KNOWN-UNKNOWN citing an E-row fetched from a URL holding a `<` was reached for', () => {
  const dir = makeProject();
  const url = 'https://docs.example.com/v1/users/<id>';
  const runScrape = (u) => ({ ok: true, url: u, title: 'Users endpoint', statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '',
    markdown: '# Users\n\nThe users endpoint returns one user by its id, and this page says nothing about rate limits at all.\n', cmd: `stub scrape ${u}` });
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  assert.equal(readCorpus(dir).evidence[0].url, 'https://docs.example.com/v1/users/%3Cid>');
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the rate limit of the users endpoint?', 'It sizes the client queue', 'KNOWN-UNKNOWN',
    'E-01 is the page reached for, and it does not state one; day one: ask the vendor']);
  const findings = runCheck('collection-attempts', snapshot(dir));
  assert.deepEqual(findings.filter((f) => f.severity !== 'pass').map((f) => f.detail), []);
});

// Found while fixing the re-review of c0bdbbf (2026-11-08), C36b-F3: collection-attempts matched a ledger URL in a
// KNOWN-UNKNOWN's Evidence text as a string, in the text as written. The text is Markdown, and a URL holding a `<` is
// written there with a backslash before it - as the reader's remedy asks, and as `appendRow` writes a cell, a backslash
// before its `:` too - or as `%3C` or `&lt;`; so an unknown that named the page it failed to fetch, citing no row,
// read as never reached for, and failed the gate under --strict. Each URL the text names, read as GitHub shows it, is
// compared as a URL (`urlKey`). A URL the ledger holds no fetch of is still warned. On the code before, each spelling
// below was warned.
test('collection-attempts: a KNOWN-UNKNOWN naming a URL holding a `<` whose fetch failed was reached for, however the cell spells it', () => {
  const BS = String.fromCharCode(92);
  const url = 'https://docs.example.com/v1/users/<id>';
  const tail = ' (a login wall); day one: ask the vendor';
  const runScrape = (u) => ({ ok: false, url: u, error: 'HTTP 401 - a login wall', cmd: `stub scrape ${u}`, transport: 'stub-transport' });
  const cases = [
    ['as appendRow writes it', `tried ${url}${tail}`, 0],
    ['its < escaped by hand', `tried ${url.replace('<', `${BS}<`)}${tail}`, 0],
    ['%3C', `tried ${url.replace('<', '%3C')}.${tail}`, 0],
    ['%3C and %3E', `tried (${url.replace('<', '%3C').replace('>', '%3E')})${tail}`, 0],
    ['&lt;', `tried ${url.replace('<', '&lt;')}${tail}`, 0],
    ['another URL', `tried ${url.replace('<id>', `${BS}<other>`)}${tail}`, 1],
  ];
  for (const [name, cell, warned] of cases) {
    const dir = makeProject();
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'failed');
    const byHand = name !== 'as appendRow writes it';
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the rate limit of the users endpoint?', 'It sizes the client queue',
      'KNOWN-UNKNOWN', byHand ? 'EVIDENCE-CELL' : cell]);
    if (byHand) corrupt(dir, PATHS.discovery, (text) => text.replace('EVIDENCE-CELL', cell));
    const corpus = snapshot(dir);
    assert.deepEqual(corpus.problems.filter((p) => p.kind === 'table-split'), [], `${name}: the contract's table is in doubt`);
    assert.equal(warnings(runCheck('collection-attempts', corpus)).length, warned, `${name}: ${corpus.unknowns[0].evidence}`);
  }
});

// The re-review of 90d6b4e (2026-11-09), C41-F3: each URL a KNOWN-UNKNOWN's Evidence names was tried with its trailing
// punctuation cut one character at a time, so `.../billing/...` was tried as `.../billing/..`, which the URL parser reads
// as the host's root: an unknown naming a page the ledger never fetched read as reached for where the ledger held the
// root under another spelling - the scheme, `www.` or a trailing slash. GitHub takes trailing dots and question marks
// off a link, so no link it shows ends in a segment of dots, and no such try is made. The page itself, and a dot segment
// written inside a URL, read as before. On the code before, the first five below read as reached for.
test('collection-attempts: an ellipsis after a URL is not read as the folder above it', () => {
  const BS = String.fromCharCode(92);
  const warned = (evidence, ledgerUrl) => warnings(runCheck('collection-attempts', {
    unknowns: [{ id: 'U-1', text: 'What does the enterprise plan cost?', status: 'KNOWN-UNKNOWN', evidence, cites: [], line: 9 }],
    evidence: [],
    ledger: { present: true, entries: [{ seq: 1, op: 'scrape', url: ledgerUrl, ok: true }] },
  })).length;
  for (const [evidence, ledgerUrl, want] of [
    ['Login-walled: https://www.vendor.example/billing/... (day one: sign in)', 'https://vendor.example/', 1],
    ['Behind a login at http://vendor.example/pricing/enterprise/... (day one: ask sales)', 'https://vendor.example/pricing', 1],
    ['Not public: https://docs.vendor.example/api/limits/... (day one: ask support)', 'https://www.docs.vendor.example/api', 1],
    ['Did it say https://www.vendor.example/billing/..? (day one: sign in)', 'https://vendor.example/', 1],
    [`Login-walled: https://www.vendor.example/billing${BS}${BS}... (day one: sign in)`, 'https://vendor.example/', 1],
    ['Login-walled: https://www.vendor.example/billing/... (day one: sign in)', 'https://vendor.example/billing', 0],
    ['See https://www.vendor.example/billing/.... (day one: sign in)', 'https://vendor.example/billing', 0],
    ['Login-walled: https://www.vendor.example/billing/../ (day one: sign in)', 'https://vendor.example/', 0],
  ]) {
    assert.equal(warned(evidence, ledgerUrl), want, `${evidence}, against a ledger holding ${ledgerUrl}`);
  }
});

test('corroboration: a KNOWN-UNKNOWN is not asked for sources it was never going to have', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED |', '| KNOWN-UNKNOWN |'));
  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'pass');
  assert.match(findings[0].detail, /no closed unknown to weigh/);
});

test('corroboration: it never fails on its own, whatever it finds', () => {
  // Deliberately incapable of blocking a build by itself. Single-sourcing is often the
  // right answer - a vendor's own reference is the authority on that vendor - so this
  // check reports the SHAPE of the support and leaves the judgement to a reviewer, or to
  // an operator who has chosen `evidencePolicy=strict`.
  for (const dir of [makePassingProject(), withEvidence(makePassingProject(), [
    '| E-01 | 2026-09-14 | P | https://example.invalid/a | x | research/raw/x.md |',
    '| E-02 | 2026-09-14 | P | https://example.invalid/b | x | research/raw/x.md |',
  ], 'E-01 and E-02')]) {
    for (const f of runCheck('corroboration', snapshot(dir))) {
      assert.notEqual(f.severity, 'fail', 'corroboration must never fail a corpus on its own');
    }
  }
});

// ---------------------------------------------------------------- accepted judgements

test('corroboration: a reasoned single-witness note is accepted, and shows its reason', () => {
  // The mechanism `corroboration` was missing. It reports the shape of support and leaves
  // the judgement to a reviewer (ADR-0036) - and gave the reviewer nowhere to put it, so a
  // claim correctly left single-sourced looked like one nobody checked, forever, and
  // `strict` was unsatisfiable by any corpus containing an honest one.
  const dir = withEvidence(makePassingProject(), [
    '| E-01 | 2026-09-14 | P | https://example.invalid/docs/limits | ten a minute | research/raw/x.md |',
  ], 'E-01 [single-witness: the vendor stating its own tier limits, and no second party can testify to what it includes]');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'single-witness');
  assert.match(findings[0].detail, /accepted on the record: the vendor stating its own tier/);
});

test('corroboration: a note without a real reason is NOT a mute button', () => {
  // Otherwise the weakest possible acknowledgement and no acknowledgement at all would be
  // indistinguishable, and the mechanism would be a way to turn the check off quietly.
  for (const note of ['[single-witness: n/a]', '[single-witness:]', '[single-witness: vendor]']) {
    const dir = withEvidence(makePassingProject(), [
      '| E-01 | 2026-09-14 | P | https://example.invalid/docs/limits | ten a minute | research/raw/x.md |',
    ], `E-01 ${note}`);
    const findings = runCheck('corroboration', snapshot(dir));
    assert.equal(findings[0].severity, 'warn', `${note} must not pass`);
    assert.equal(findings[0].rule, 'single-witness-unreasoned');
  }
});

test('corroboration: a note left on an unknown that HAS been corroborated is reported', () => {
  // The annotation must not rot. Once a second document arrives, a note claiming none can
  // exist is a false statement sitting in the contract, and this is the only moment
  // anything can notice. Two pages that were compared (ADR-0210: a pair nothing compared is
  // not corroboration, and its note stands).
  const dir = twoDocuments('E-01 and E-02 [single-witness: this reason is long enough to clear the floor but is now false]');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].rule, 'single-witness-stale');
  assert.match(findings[0].detail, /remove the note or the claim is false/);
});

test('corroboration: the stale-note warning says it counts sites, not authors', () => {
  // Found 2026-09-29: a paper on arxiv.org and its authors' repository on github.com are two
  // sites and one voice. The note saying so was right, and the warning called it false - a
  // claim the check cannot make, because it sees hosts, never who wrote the pages.
  const dir = twoDocuments('E-01 and E-02 [single-witness: the authors describing their own system, in the paper and in its repository]');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].rule, 'single-witness-stale');
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].detail, /counts sites, not authors/);
  assert.match(findings[0].detail, /if these pages share an author, the note stands/);
});

test('capture-completeness: a recorded render review closes partial-render', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => `${text}\n\nThere was an error while loading. Please reload this page.\n`);
  corrupt(dir, PATHS.evidence, (text) => text.replace(
    'The free plan allows 10 requests per minute and includes 1,000 credits.',
    'The free plan allows 10 requests per minute. [render-reviewed: searched the capture and confirmed the quoted rate limit is present; the failed widget is page furniture]',
  ));

  const findings = runCheck('capture-completeness', snapshot(dir));
  const hit = findings.find((f) => f.rule.startsWith('partial-render'));
  assert.equal(hit.rule, 'partial-render-reviewed');
  assert.equal(hit.severity, 'pass');
});

test('capture-completeness: the render review is read from the ROW, never the capture', () => {
  // `verifyLedger` hashes the whole capture file, front-matter included, so annotating a
  // capture would break `body-unmodified`. A capture is evidence and stays byte-immutable;
  // the judgement about it is corpus prose. The first design put it in front-matter and the
  // ledger refused it - this pins the constraint so it cannot be undone by tidying.
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => text.replace(
    '---\n\n',
    'renderReview: searched the capture and confirmed the quoted rate limit is present\n---\n\n',
  ));
  corrupt(dir, capture.file, (text) => `${text}\n\nThere was an error while loading.\n`);

  const findings = runCheck('capture-completeness', snapshot(dir));
  assert.ok(findings.some((f) => f.rule === 'partial-render'),
    'a note in the capture front-matter must NOT satisfy the review - the ledger hashes it');
  // Nor does one the page prints, in the row the kit drafts from it (the phase-2 review of the reader, 2026-12-26, F24).
  const page = 'The API limit is 100 requests per minute [render-reviewed: every limit on this page was read and is present].';
  corrupt(dir, PATHS.evidence, (text) => text.replace('The free plan allows 10 requests per minute and includes 1,000 credits.', firstFinding(page)));
  assert.match(readCorpus(dir).evidence[0].finding, /render-reviewed: every limit/);
  assert.ok(runCheck('capture-completeness', snapshot(dir)).some((f) => f.rule === 'partial-render'), 'the page recorded its own review');
});

// Independent audit 2026-11-04, FP-018 (E-4): gate-integrity counted the LINES of research/overrides.log,
// and a line is not an override - doctor appended one for a standing local core.hooksPath on every run,
// and the edit gate appends one for research/GATE_OFF on every edit it judges - so "N overrides
// recorded" grew with routine runs. Each override is counted once, by its kind and detail, and named
// with the lines that record it (ADR-0236); a GATE_OFF by its kind, with each gate's lines (the phase-2 review of
// the gates and hooks, 2026-11-10, F6). On the code before, it said 6.
test('gate-integrity counts each override once, by its kind and detail, and names the lines that record it', () => {
  const dir = makePassingProject();
  const TAB = String.fromCharCode(9);
  const line = (minute, kind, detail) => `2026-09-17T00:0${minute}:00.000Z${TAB}${kind}${TAB}${detail}`;
  writeText(resolve(dir, PATHS.overrides), `${[
    line(0, 'local-hooks-path', '.husky'), line(1, 'local-hooks-path', '.husky'), line(2, 'local-hooks-path', '.husky'),
    line(3, 'GATE_OFF', 'edit gate'), line(4, 'GATE_OFF', 'edit gate'), line(5, 'GATE_OFF', 'commit gate'),
  ].join('\n')}\n`);
  const hit = runCheck('gate-integrity', snapshot(dir)).find((f) => f.rule === 'overrides-recorded');
  assert.equal(hit?.severity, 'warn', JSON.stringify(hit));
  assert.match(hit.detail, /^2 overrides recorded in research\/overrides\.log: /, hit.detail);
  for (const named of [/local-hooks-path \.husky \(3 lines\)/, /GATE_OFF edit gate \(2 lines\) and commit gate \(1 line\)/]) {
    assert.match(hit.detail, named);
  }
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 9: a repository core.hooksPath set to the empty
// string, under which git runs none of the gate's hooks, passed gate-integrity: the value was tested for truth, and "" is
// false. It is named as it is (ADR-0131, amended 2026-11-26).
test('gate-integrity names an empty repository core.hooksPath, which displaces the gate', () => {
  const dir = makePassingProject();
  const hit = (value) => runCheck('gate-integrity', snapshot(dir), { localHooksPath: value }).find((f) => f.rule === 'local-hooks-path');
  assert.ok(hit('')?.detail.includes('core.hooksPath="" (empty, so git runs none of the gate\'s hooks), which displaces'), JSON.stringify(hit('')));
  assert.equal(hit(null), undefined, 'no value was named as one');
  assert.ok(hit('.husky')?.detail.includes('core.hooksPath=.husky, which displaces'), JSON.stringify(hit('.husky')));
});

// The phase-2 review of the gates and hooks (2026-11-10), F6: gate-integrity counted the distinct pairs of kind and
// detail, and the gates record a use of research/GATE_OFF with the detail "commit gate" or "edit gate", so one
// GATE_OFF both gates used read as two overrides - where AGENTS.md counts three overrides in all, GATE_OFF one of
// them, and ADR-0236 decision 3 counts each once. A GATE_OFF is one override by its kind, with each gate's lines.
test('gate-integrity counts one GATE_OFF both gates used as one override, with each gate\'s lines beside it', () => {
  const dir = makePassingProject();
  const TAB = String.fromCharCode(9);
  const LF = String.fromCharCode(10);
  const line = (minute, kind, detail) => `2026-09-17T00:0${minute}:00.000Z${TAB}${kind}${TAB}${detail}`;
  writeText(resolve(dir, PATHS.overrides), `${[
    line(0, 'GATE_OFF', 'edit gate'), line(1, 'GATE_OFF', 'commit gate'), line(2, 'GATE_OFF', 'edit gate'),
  ].join(LF)}${LF}`);
  const hit = runCheck('gate-integrity', snapshot(dir)).find((f) => f.rule === 'overrides-recorded');
  assert.equal(hit?.severity, 'warn', JSON.stringify(hit));
  assert.equal(hit.detail, '1 override recorded in research/overrides.log: GATE_OFF edit gate (2 lines) and commit gate (1 line)');
});

// Independent audit 2026-11-04, FP-050 (E-7): a line of research/overrides.log with no tab was counted as
// an override of kind `undefined` - "2 overrides recorded" for one record and one garbage line. A line
// that is no record is named, by its line, as malformed, and is not counted; its text stays in the
// machine's own log (ADR-0081, ADR-0236). On the code before, nothing named it.
test('gate-integrity names a line of the override log that is no record, and does not count it as an override', () => {
  const dir = makePassingProject();
  const TAB = String.fromCharCode(9);
  writeText(resolve(dir, PATHS.overrides), `2026-09-17T00:00:00.000Z${TAB}GATE_OFF${TAB}commit gate\ngarbage\n`);
  const findings = runCheck('gate-integrity', snapshot(dir));
  const recorded = findings.find((f) => f.rule === 'overrides-recorded');
  assert.match(recorded.detail, /^1 override recorded in research\/overrides\.log: GATE_OFF commit gate \(1 line\)$/, recorded.detail);
  const malformed = findings.find((f) => f.rule === 'overrides-malformed');
  assert.ok(malformed, `no finding names the line that is no record: ${JSON.stringify(findings)}`);
  assert.equal(malformed.severity, 'warn');
  assert.match(malformed.detail, /^1 line of research\/overrides\.log is not an override record .*: line 2\./, malformed.detail);
  assert.doesNotMatch(malformed.detail, /garbage/, 'the line\'s text is quoted out of the machine\'s own log');
});

test('gate-integrity passes on what it MEASURED, not on a state of the world', () => {
  // It used to say "no override in effect". What it measured is that no override was
  // RECORDED - and the escape hatch this kit documents most prominently, `git commit
  // --no-verify`, records nothing. doctor.mjs has said so in its header since it was
  // written: the bypassed hook cannot report itself.
  //
  // Found by sweeping all thirteen pass messages for claims wider than their measurement.
  // It was the only one; the rest state what they counted. Pinned because the shorter
  // sentence is the tempting one, and it is the false one.
  const dir = makePassingProject();
  const hit = runCheck('gate-integrity', snapshot(dir)).find((f) => f.rule === 'gate');
  assert.equal(hit.severity, 'pass');
  assert.match(hit.detail, /recorded/, 'the pass must say what it actually established');
  assert.match(hit.detail, /--no-verify/, 'and name the bypass it cannot see');
  assert.ok(!/no override in effect/.test(hit.detail),
    'a pass that asserts no override is in effect claims more than any check here can know');
});

// The GATE_OFF warning ended "and it is recorded", and preflight records nothing: it reads that the
// file is there, and each use is the gates' to record - they say on each whether the line was
// written (ADR-0225). Found while fixing their reason (independent audit 2026-11-04, FP-083 (H-2)).
test('gate-integrity\'s GATE_OFF warning claims no record of its own, and says where a use is recorded', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.gateOff), 'deliberately off\n');
  const hit = runCheck('gate-integrity', snapshot(dir)).find((f) => f.rule === 'gate-off');
  assert.equal(hit?.severity, 'warn', JSON.stringify(hit));
  assert.doesNotMatch(hit.detail, /and it is recorded/, 'preflight claims a record it never wrote');
  assert.ok(hit.detail.includes(PATHS.overrides), `the warning does not say where a use is recorded: ${hit.detail}`);
  assert.equal(fs.existsSync(resolve(dir, PATHS.overrides)), false, 'reading the corpus wrote an override line');
});

test('partial-render tells the reviewer where the note goes, and it is not front-matter', () => {
  // The test above pins that front-matter does not satisfy the review. This pins that the
  // MESSAGE does not send the reviewer there - which it did, for as long as the check
  // existed. Found by following it on a real corpus: adding the `renderReview:` front-matter
  // line it named turned a 1-warning PASS into a blocking `provenance/body-unmodified`
  // failure, and left this warning standing. An instruction that breaks the gate when
  // obeyed is worse than no instruction, so the wording is load-bearing and pinned here.
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => `${text}\n\nThere was an error while loading.\n`);

  const hit = runCheck('capture-completeness', snapshot(dir)).find((f) => f.rule === 'partial-render');
  assert.equal(hit.severity, 'warn');
  assert.match(hit.detail, /\[render-reviewed: /, 'must name the syntax the check actually parses');
  assert.match(hit.detail, /EVIDENCE row/, 'must name where the note goes');
  assert.match(hit.detail, /Do not edit the capture/, 'must say why it cannot go in the capture');
  assert.ok(!/front-matter line/.test(hit.detail),
    'must not direct the reviewer to edit front-matter - the ledger hashes the capture whole');
});

test('a row named INSIDE a single-witness note is not thereby cited', () => {
  // The footgun this removes. `citedIds` returns every E-## mention in the cell, and the
  // reason a reviewer writes lives in that same cell - so explaining why no second witness
  // exists, by pointing at a row that demonstrates it, turned that row into a citation.
  // The unknown read as corroborated while its own note denied it, and
  // `single-witness-stale` fired on a corpus that was correct. It caught its author three
  // times in two days before the mechanism was changed rather than the prose. The two pages
  // are compared ones (ADR-0210): cited, the pair would be corroboration and the note stale;
  // a pair nothing compared would be `unjudged`, which a note settles, and prove nothing here.
  const dir = twoDocuments('E-01 [single-witness: the vendor is the authority on its own limits, and E-02 shows what a third party repeating it is worth]');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'single-witness',
    'the note mentioned E-02; mentioning is not citing');
  assert.match(findings[0].detail, /^U-1 rests on E-01 alone/);
  assert.doesNotMatch(findings[0].detail, /stale/);
});

test('a row cited OUTSIDE the note still counts', () => {
  // The other half: stripping must not swallow real citations that happen to sit near one.
  const dir = twoDocuments('E-01 and E-02 both say so');

  const findings = runCheck('corroboration', snapshot(dir));
  assert.equal(findings[0].severity, 'pass');
  assert.equal(findings[0].rule, 'independent', 'two genuine citations are still two');
});

// Found 2026-09-27: an evidence row could name a different URL from the page its capture was
// fetched from, and preflight passed. The URL cell is what the brief and SOURCES show a reader
// as the source, so a slip there misattributes the claim with nothing to catch it.
test('an evidence row naming a URL other than its capture\'s fails citations', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace('https://example.invalid/docs/limits', 'https://example.invalid/docs/pricing'));
  const findings = runCheck('citations', readCorpus(dir));
  const hit = findings.find((f) => f.rule === 'url-mismatch');
  assert.ok(hit && hit.severity === 'fail', JSON.stringify(findings));
  assert.match(hit.detail, /E-01 names https:\/\/example\.invalid\/docs\/pricing.*fetched from https:\/\/example\.invalid\/docs\/limits/);

  const spelled = makePassingProject();
  corrupt(spelled, PATHS.evidence, (text) => text.replace('https://example.invalid/docs/limits', 'https://www.example.invalid/docs/limits/'));
  assert.equal(runCheck('citations', readCorpus(spelled)).some((f) => f.rule === 'url-mismatch'), false,
    'another spelling of the same page is the same page');
});

// Found 2026-09-27: a ledger whose last line was torn failed preflight with only the JSON error.
// `doctor --fix-arity` repairs exactly that case, and nothing said so.
test('a torn ledger tail names the repair; a broken line inside the chain does not', () => {
  const dir = makePassingProject();
  const ledger = resolve(dir, PATHS.ledger);
  const whole = readText(ledger);
  writeText(ledger, `${whole}{"seq":2,"at":"x","op":"scr`);
  const tail = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'ledger-unparsed');
  assert.ok(tail, 'no ledger-unparsed finding');
  assert.match(tail.detail, /doctor\.mjs"? --fix-arity/, tail.detail);

  writeText(ledger, `{"seq":0,"broken\n${whole}`);
  const inside = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'ledger-unparsed');
  assert.ok(inside, 'no ledger-unparsed finding for a broken first line');
  assert.doesNotMatch(inside.detail, /--fix-arity/, 'fix-arity only drops a torn tail');
  assert.match(inside.detail, /git/, inside.detail);
});

// Found 2026-09-27: an evidence row pasted twice failed with "U-1 rests on E-01, which has
// been superseded by E-01". The duplicate ID is the problem, and hygiene names it; a row is
// never superseded by itself.
test('a duplicated evidence row is not reported as superseded by itself', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \|.*)$/m, '$1\n$1'));
  const corpus = snapshot(dir);
  assert.equal(supersededRows(corpus).has('E-01'), false, 'E-01 was superseded by E-01');
  const findings = runCheck('evidence-supersession', corpus);
  assert.equal(findings.some((f) => /superseded by E-01/.test(f.detail)), false, JSON.stringify(findings));
  const hygiene = runCheck('hygiene', corpus);
  assert.ok(hygiene.some((f) => f.rule === 'duplicate-id'), 'the duplicate ID is not named');
  assert.equal(hygiene.some((f) => /E-01 cites the same URL as E-01/.test(f.detail)), false, 'a row compared with itself');
});

// Found 2026-09-27: a Retrieved date of 2030-01-01 passed without a word. No page was fetched in
// the future, and a future date also hides the row's age from every freshness check.
test('a retrieval date in the future fails hygiene', () => {
  const dir = makePassingProject();
  // A year from TODAY, not a literal: a fixed "future" date becomes the past on its own
  // (2030-01-01 did, on a forward clock; found 2026-09-30, break-test).
  const future = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \| )\d{4}-\d{2}-\d{2}/m, `$1${future}`));
  const f = runCheck('hygiene', snapshot(dir)).find((x) => x.rule === 'future-date');
  assert.ok(f, 'no finding for a date in the future');
  assert.equal(f.severity, 'fail');
  assert.ok(f.detail.includes(`E-01 has retrieval date ${future}, which is in the future`), f.detail);
});

// Found 2026-10-03 (output-reliability audit, G8): a table date that disagrees with the capture's
// own `retrieved` was not reported anywhere, so a date typed into the table stood unchallenged.
test('a table date that disagrees with its capture\'s retrieved date warns date-mismatch', () => {
  const dir = makePassingProject(undefined, { date: '2026-09-20' });
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \| )\d{4}-\d{2}-\d{2}/m, `$1${today()}`));
  const corpus = snapshot(dir);
  const f = runCheck('hygiene', corpus).find((x) => x.rule === 'date-mismatch');
  assert.ok(f, 'no finding for a table date that disagrees with the capture');
  assert.equal(f.severity, 'warn');
  assert.equal(f.row, 'E-01');
  assert.ok(f.detail.includes(today()) && f.detail.includes('2026-09-20'), f.detail);
  assert.ok(f.detail.includes(corpus.evidence[0].raw), f.detail);
});

test('a passing project whose table and capture agree has no date-mismatch finding', () => {
  const findings = runCheck('hygiene', snapshot(makePassingProject()));
  assert.equal(findings.some((f) => f.rule === 'date-mismatch'), false, JSON.stringify(findings));
});

// Found 2026-09-27: renaming "## Build intent" (to "## Intent") failed as "## Build intent is
// empty", and the intent was right there under its new name. Missing and empty are told apart.
test('a missing Build intent heading is named as missing, not empty', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('## Build intent', '## Intent'));
  const f = runCheck('discovery-contract', snapshot(dir)).find((x) => x.rule === 'build-intent');
  assert.ok(f, 'no build-intent finding');
  assert.match(f.detail, /has no "## Build intent" heading/, f.detail);
  assert.doesNotMatch(f.detail, /is empty/, f.detail);
});

// Found 2026-09-27: a contract with two U-1 rows passed the gate. The ID is how everything
// else refers to an unknown - the map's COVERED cells, the brief, a reviewer - so two rows
// under one ID leave every such reference ambiguous, and the single-source warning for
// U-1 printed twice, word for word.
test('an ID used twice fails hygiene, and a finding is not printed twice', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/^(\| U-1 \|.*)$/m, '$1\n$1'));
  const corpus = snapshot(dir);
  const dup = runCheck('hygiene', corpus).find((f) => f.rule === 'duplicate-id');
  assert.ok(dup, 'the duplicate ID is not named');
  assert.equal(dup.severity, 'fail', `a duplicate ID only ${dup.severity}s`);
  const details = runCheck('corroboration', corpus).map((f) => `${f.rule} ${f.detail}`);
  assert.equal(new Set(details).size, details.length, `printed twice: ${details.join(' / ')}`);
});

// Found 2026-09-27: the brief a builder reads first still said "Gate: FAIL" and lacked
// the unknown closed since it was drafted, and preflight and handoff both passed.
test('hygiene warns when the brief was drafted from a corpus that has since changed', () => {
  const dir = makePassingProject();
  const quiet = (corpus) => runCheck('hygiene', corpus).filter((f) => f.rule === 'brief-stale');
  assert.equal(quiet(snapshot(dir)).length, 0, 'the scaffold is not a stale brief');
  renderBrief(dir);
  assert.equal(quiet(snapshot(dir)).length, 0, 'a brief drafted from this corpus is current');
  corrupt(dir, PATHS.evidence, (text) => text.replace(/(\| E-01 \|(?:[^|]*\|){3})[^|]*/, '$1 a finding rewritten after the draft '));
  const stale = quiet(snapshot(dir));
  assert.equal(stale.length, 1, 'a changed finding left the brief current');
  assert.equal(stale[0].severity, 'warn');
  assert.match(stale[0].detail, /brief\.mjs/);
  // The stamp was anchored to the end of the file, so a line appended after it silenced
  // this warning (found 2026-10-03, review of the G1 fix).
  corrupt(dir, PATHS.brief, (text) => `${text}\nReviewed by: agent\n`);
  assert.equal(quiet(snapshot(dir)).length, 1, 'a line after the stamp silenced brief-stale');
});

// Review of the G1 fix (2026-10-03, ADR-0138): a drafted brief with no stamp - every brief
// drafted before ADR-0055 - keeps its approval because its currency cannot be checked, and
// that was silent. Hygiene says so; a scaffold's template brief and a hand-written legacy
// brief are not drafts and get no such warning.
test('hygiene warns brief-unstamped for a drafted brief with no stamp, and for nothing else', () => {
  const dir = makePassingProject();
  const unstamped = (corpus) => runCheck('hygiene', corpus).filter((f) => f.rule === 'brief-unstamped');
  assert.equal(unstamped(snapshot(dir)).length, 0, 'the scaffold is not an unstamped draft');
  renderBrief(dir);
  assert.equal(unstamped(snapshot(dir)).length, 0, 'a stamped draft');
  corrupt(dir, PATHS.brief, (text) => text.replace(/\n?<!-- fetchproof:brief-draft [^>]*-->\s*$/, '\n'));
  const found = unstamped(snapshot(dir));
  assert.equal(found.length, 1, 'an unstamped draft passed in silence');
  assert.equal(found[0].severity, 'warn');
  assert.match(found[0].detail, /ADR-0055/);
  assert.match(found[0].detail, /--force/);
  assert.equal(runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'brief-stale').length, 0, 'unstamped is not stale');
  // Fable's review, 2026-12-24, F-74: one drafted by 0.9.5, whose stamp the kit wrote under its old name, was told the same, and
  // the remedy put its review aside. It is named for what it is, with the one word to change.
  corrupt(dir, PATHS.brief, (text) => `${text}\n<!-- research-kit:brief-draft body=${'0'.repeat(16)} inputs=${'0'.repeat(16)} gate=pass -->\n`);
  const [old, ...more] = unstamped(snapshot(dir));
  assert.deepEqual([more, /under its old name/.test(old.detail), /fetchproof:brief in it wherever it says research-kit:brief/.test(old.detail), /--force/.test(old.detail)], [[], true, true, false], old.detail);
  writeText(resolve(dir, PATHS.brief), '# A brief somebody wrote by hand\n\n## Intent\n\nBuild it.\n');
  assert.equal(unstamped(snapshot(dir)).length, 0, 'a legacy brief was never drafted, so it was never stamped');
});

// Found 2026-09-27: a `research.mjs --force` the same day was reported both as a refresh
// (evidence-supersession: "superseded by E-02") and as a duplicate row ("the same URL on the
// same day - one row per fetched page"). Two fetches recorded in the ledger are a refresh;
// a pasted row has one fetch behind it, and that is still a duplicate.
test('a same-day refresh with two fetches in the ledger is not a duplicate-url', () => {
  const dir = makeProject();
  const url = 'https://x.invalid/limits';
  const scrape = (markdown) => (u) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200,
    transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  const body = `# Limits\n\n${'The free plan allows 10 requests per minute. '.repeat(20)}`;
  collectOne(dir, url, { runScrape: scrape(body), corpus: readCorpus(dir), transportName: 'stub-transport' });
  collectOne(dir, url, { runScrape: scrape(body), corpus: readCorpus(dir), force: true, transportName: 'stub-transport' });
  const dupes = runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'duplicate-url');
  assert.deepEqual(dupes.map((f) => f.detail), [], 'a same-day refresh was called a duplicate');
});

// Found 2026-09-27 reviewing ADR-0055's fix: a brief drafted while only the map was
// incomplete kept "Gate: FAIL (9 blocking)" after the map rows were statused and the gate
// passed - the inputs hash covered the contract and the evidence, not the map.
test('hygiene calls the brief stale when only the map has changed', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  corrupt(dir, PATHS.map, (text) => text.replace(/\| (COVERED|DISMISSED) \|/, '| GAP |'));
  const stale = runCheck('hygiene', snapshot(dir)).filter((f) => f.rule === 'brief-stale');
  assert.equal(stale.length, 1, 'a map change left the brief current');
});

// Found 2026-09-28 by the first measurement (docs/measurement-2026-09-28.md): the registry
// says unknown-closure checks that every CLOSED unknown rests on "a real, fresh, primary row",
// but it only warned about L rows - three corpora closed everything on S rows and passed with
// no warning. AGENTS.md Rule 4: P carries the design, S is context.
test('a closure resting only on secondary rows is flagged', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (t) => t.replace(/\| P \| (https:\/\/example\.invalid)/, '| S | $1'));
  const findings = runCheck('unknown-closure', readCorpus(dir));
  const flagged = findings.find((f) => f.rule === 'secondary-only');
  assert.equal(flagged?.severity, 'warn', JSON.stringify(findings));
  assert.match(flagged.detail, /U-1 rests only on secondary \(S\) rows/);
  assert.equal(runCheck('unknown-closure', readCorpus(makePassingProject())).find((f) => f.rule === 'secondary-only'), undefined);
});

// Found 2026-09-28: citing docs.firecrawl.dev (E-21) beside www.firecrawl.dev (E-13) turned
// the root corpus's U-8 "independent" on hostname alone - the exact trap its own
// [single-witness: ...] note warned about ("one company describing itself"). Independence is
// judged by site, the registrable domain, and hosting platforms keep each owner apart.
test('two subdomains of one company are one voice; two owners on one platform are not', async () => {
  const { siteOf } = await import('../lib/core.mjs');
  assert.equal(siteOf('https://docs.firecrawl.dev/billing'), siteOf('https://www.firecrawl.dev/'));
  assert.equal(siteOf('https://api.example.co.uk/x'), 'example.co.uk');
  assert.notEqual(siteOf('https://alice.github.io/a'), siteOf('https://bob.github.io/b'));
  assert.notEqual(siteOf('https://firecrawl.dev/'), siteOf('https://serpapi.com/'));
  // A port is no part of a site, and an address is one whole: http://1.2.3.4:8080 was the site "3.4", so one host was two voices and
  // two addresses ending alike were one (Fable's review, 2026-12-24, F-86).
  for (const [url, site] of [['http://1.2.3.4:8080/', '1.2.3.4'], ['http://1.2.3.4/', '1.2.3.4'], ['http://9.9.3.4:8080/', '9.9.3.4'], ['http://localhost:3000/a', 'localhost'],
    ['https://docs.example.com:8443/', 'example.com'], ['https://docs.example.co.uk.:8443/', 'example.co.uk'], ['http://[2001:db8::1]:8080/', '[2001:db8::1]'], ['http://[2001:db8::1]/', '[2001:db8::1]']]) {
    assert.equal(siteOf(url), site, url);
  }
});

// Found 2026-10-01 (break-test, PR #188): `findings.push(...check.run(...))` passes every
// finding as an ARGUMENT, and an engine takes only so many - between 60,000 and 130,000
// depending on the Node line and its stack. One check over a corpus big enough to produce
// that many findings threw `RangeError: Maximum call stack size exceeded` out of runChecks,
// so preflight, doctor, brief and audit died with a raw V8 stack instead of a verdict, and
// the commit gate answered "internal error" (exit 2, closed). 66,000 rows with no URL, no
// claim and no capture give `citations` alone about three findings each - past the limit of
// every engine measured - and read in under two seconds.
test('a check that yields more findings than an engine takes as arguments still reaches a verdict', () => {
  const dir = makeProject(tempDir('fp-checks-wide-'), { content: true });
  const evidence = resolve(dir, PATHS.evidence);
  const header = readText(evidence).split('\n').filter((line) => line.startsWith('|')).slice(0, 2);
  const rows = [];
  for (let i = 0; i < 66_000; i += 1) rows.push(`| E-${i} | 2026-10-01 | P |  |  | raw/missing-${i}.md |`);
  writeText(evidence, `# Evidence\n\n${header.join('\n')}\n${rows.join('\n')}\n`);
  const corpus = readCorpus(dir);
  assert.equal(corpus.evidence.length, 66_000, 'the fixture did not parse as 66,000 rows, so it proves nothing');
  let findings;
  assert.doesNotThrow(() => { findings = runChecks(corpus, { only: ['citations'] }); }, 'the verdict died with a RangeError');
  assert.ok(findings.length >= 130_000, `only ${findings.length} findings: below the largest engine limit measured, so a spread might not have thrown`);
});

test('supersededRows: adopted URL aliases share date and ledger ordering without superseding the same ID', () => {
  const alias = 'http://www.example.invalid/docs/limits/#reading';
  const p = abaProject({ dateOfA: '2020-01-01', dateOfB: today() });
  const aliasRow = (entry) => p.row('E-02', entry).replace(p.url, alias);
  let corpus = p.rows(p.row('E-01', p.a), aliasRow(p.b));
  assert.equal(corpus.chain.ok, true, 'the actual capture ledger must verify before its ordering is tested');
  assert.equal(supersededRows(corpus).get('E-01')?.id, 'E-02', 'an adopted URL alias hid the later capture');
  assert.ok(runCheck('evidence-supersession', corpus).some((f) => f.rule === 'cites-superseded-row' && f.superseded === 'E-01' && f.by === 'E-02'));

  corpus = p.rows(p.row('E-01', { ...p.a, retrieved: today() }), aliasRow({ ...p.b, retrieved: '2020-01-01' }));
  assert.equal(corpus.chain.ok, true);
  assert.equal(supersededRows(corpus).get('E-01')?.id, 'E-02', 'editable table dates overruled the named captures');
  assert.ok(runCheck('hygiene', corpus).some((f) => f.rule === 'date-mismatch' && f.row === 'E-01'));

  const q = abaProject();
  const a = q.row('E-01', q.a);
  const b = q.row('E-02', q.b).replace(q.url, alias);
  for (const order of [[a, b], [b, a]]) {
    corpus = q.rows(...order);
    assert.equal(corpus.chain.ok, true);
    assert.equal(supersededRows(corpus).get('E-02')?.id, 'E-01', 'the A, B, A ledger lost to URL spelling or table order');
    assert.equal(supersededRows(corpus).has('E-01'), false);
  }
  corpus = q.rows(a, q.row('E-01', q.b).replace(q.url, alias));
  assert.equal(corpus.chain.ok, true);
  assert.equal(supersededRows(corpus).size, 0, 'two spellings under one ID must not supersede themselves');
  const hygiene = runCheck('hygiene', corpus);
  assert.ok(hygiene.some((f) => f.rule === 'duplicate-id' && f.row === 'E-01'));
  assert.equal(hygiene.some((f) => f.rule === 'duplicate-url'), false, 'duplicate-id owns the same-ID ambiguity');
});

test('unknown-closure: a fresher capture under an adopted URL alias is named while the cited row keeps its own date', () => {
  const { url, a, b, rows, row } = abaProject({ dateOfA: '2020-01-01', dateOfB: today() });
  const fresh = row('E-02', b).replace(url, 'http://www.example.invalid/docs/limits/#reading');
  for (const old of [{ ...a, retrieved: today() }, { ...a, file: '' }]) {
    const corpus = rows(row('E-01', old), fresh);
    assert.equal(corpus.chain.ok, true, 'the fresh alternative must have an actual verified fetch');
    const stale = runCheck('unknown-closure', corpus, { maxAgeDays: 180 }).find((f) => f.rule === 'stale-evidence');
    assert.ok(stale, 'the old cited reading borrowed the newer capture\'s date');
    assert.match(stale.detail, /E-02 is already a fresher capture/, stale.detail);
    assert.doesNotMatch(stale.detail, /re-collect with --refresh-days/, 'the fresher reading is already present');
    const mismatches = runCheck('hygiene', corpus).filter((f) => f.rule === 'date-mismatch' && f.row === 'E-01');
    assert.equal(mismatches.length, old.file ? 1 : 0, 'only a named capture can disagree with a table date');
  }
});

test('hygiene: an adopted URL alias pasted as another row differs from a recorded refresh and distinct query or path case', () => {
  const dir = makePassingProject(tempDir('fp-checks-url-hygiene-'));
  const original = readText(resolve(dir, PATHS.evidence));
  const initial = readCorpus(dir).captures.entries[0];
  const alias = 'http://www.example.invalid/docs/limits/#reading';
  const pasted = original.split('\n').find((line) => line.startsWith('| E-01 |')).replace(initial.url, alias);
  writeText(resolve(dir, PATHS.evidence), `${original}${pasted.replace('| E-01 |', '| E-02 |')}\n`);
  let corpus = snapshot(dir);
  assert.equal(corpus.chain.ok, true, 'pasting the row must leave the one real fetch intact');
  assert.equal(corpus.ledger.entries.length, 1);
  assert.ok(runCheck('hygiene', corpus).some((f) => f.rule === 'duplicate-url' && f.row === 'E-02'), 'a pasted alias row was mistaken for a separate page');

  writeText(resolve(dir, PATHS.evidence), `${original}${pasted}\n`);
  corpus = snapshot(dir);
  assert.equal(supersededRows(corpus).size, 0);
  const duplicateId = runCheck('hygiene', corpus);
  assert.ok(duplicateId.some((f) => f.rule === 'duplicate-id' && f.row === 'E-01'));
  assert.equal(duplicateId.some((f) => f.rule === 'duplicate-url'), false);

  writeText(resolve(dir, PATHS.evidence), original);
  const fetched = [];
  const scrape = (url) => {
    fetched.push(url);
    return { ok: true, url, title: 'Limits', statusCode: 200,
      markdown: `# Limits\n\n${'The free plan now allows 20 requests per minute and includes 500 credits. '.repeat(30)}`,
      transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${url}` };
  };
  const refreshed = collectOne(dir, alias, { force: true, type: 'P', date: today(), corpus: readCorpus(dir),
    runScrape: scrape, transportName: 'stub-transport' });
  assert.equal(refreshed.status, 'collected');
  corpus = snapshot(dir);
  assert.equal(corpus.chain.ok, true, 'the forced alias refresh must have a second verified fetch');
  assert.equal(corpus.ledger.entries.length, 2);
  assert.equal(supersededRows(corpus).get('E-01')?.id, 'E-02');
  assert.equal(runCheck('hygiene', corpus).some((f) => f.rule === 'duplicate-url'), false, 'two actual fetches are a same-day refresh');

  const distinct = [`${initial.url}?version=2`, 'https://example.invalid/docs/Limits'];
  for (const url of distinct) {
    const result = collectOne(dir, url, { type: 'P', date: today(), corpus: readCorpus(dir), runScrape: scrape,
      transportName: 'stub-transport' });
    assert.equal(result.status, 'collected', `${url} was merged under a new identity rule`);
  }
  corpus = snapshot(dir);
  assert.equal(corpus.chain.ok, true);
  assert.equal(corpus.ledger.entries.length, 4);
  assert.deepEqual(fetched, [alias, ...distinct]);
  assert.deepEqual([...supersededRows(corpus)].map(([id, current]) => [id, current.id]), [['E-01', 'E-02']]);
  assert.equal(runCheck('hygiene', corpus).some((f) => f.rule === 'duplicate-url'), false);
  assert.deepEqual(corpus.evidence.slice(1).map((row) => row.url), [alias, ...distinct], 'the captured URL spellings must remain visible');
});

// ---------------------------------------------------------------- cites-gone-page (ADR-0194)
//
// Found 2026-10-25 (plan v0.4 §8): a refresh that the page answered 404 or 410 leaves an
// `op: 'fail'` ledger entry and nothing else - no capture, no row - so `supersededRows` saw no
// replacement, the old row stayed current, and a claim resting on a deleted page passed the
// gate: the quiet failure ADR-0026 exists to prevent. Each refresh below goes through the real
// collector (`collectOne`) with only the page's answer stubbed - the network boundary - so the
// fail entry the gate reads is worded exactly as the collector words one.

const LIMITS_URL = 'https://example.invalid/docs/limits';
const COLLECTOR_404 = 'the page answered HTTP 404 (Not Found) - an error page is not evidence';
/** Re-collect the fixture's page through the real collector; `answer` is what the page said. */
function refreshAnswered(dir, answer, { transportName = 'stub-transport', url: asked = LIMITS_URL } = {}) {
  return collectOne(dir, asked, {
    runScrape: (url) => ({ url, transport: transportName, cmd: `stub scrape ${url}`, completeness: 'full', omitted: '', ...answer }),
    corpus: readCorpus(dir), force: true, type: 'P', transportName, maxRateLimitRetries: 0, sleep: () => {},
  });
}
const errorPage = (statusCode, title = 'Not Found') => ({ ok: true, title, markdown: `# ${title}`, statusCode });
const transportError = (error) => ({ ok: false, error });
const pageBack = { ok: true, title: 'Limits', statusCode: 200,
  markdown: `# Limits\n\n${'The free plan now allows 20 requests per minute and includes 500 credits. '.repeat(30)}` };
const goneFindings = (dir) => runCheck('evidence-supersession', snapshot(dir)).filter((f) => f.rule === 'cites-gone-page');
const lastFailDay = (dir) => readCorpus(dir).ledger.entries.filter((e) => e.op === 'fail').pop().at.slice(0, 10);

test('cites-gone-page: a refresh the page answered 404, after the cited row\'s scrape, fails the citation', () => {
  const dir = makePassingProject();
  assert.equal(refreshAnswered(dir, errorPage(404)).status, 'failed', 'the stub did not produce the collector\'s fail entry');
  assert.equal(snapshot(dir).chain.ok, true, 'the fail entry must sit on an intact chain');
  const findings = runCheck('evidence-supersession', snapshot(dir));
  const gone = findings.filter((f) => f.rule === 'cites-gone-page');
  assert.equal(gone.length, 1, JSON.stringify(findings));
  assert.equal(gone[0].severity, 'fail');
  assert.equal(gone[0].detail, `U-1 rests on E-01. A refresh on ${lastFailDay(dir)} found the page gone (HTTP 404). `
    + 'Re-research U-1 or record in E-01\'s Finding that the page now answers HTTP 404 and why the earlier reading still holds.');
  assert.deepEqual([gone[0].row, gone[0].cited, gone[0].status], ['U-1', 'E-01', 404]);
  assert.equal(findings.some((f) => f.severity === 'pass'), false,
    'a pass beside the failure says nothing was re-collected, which the failure contradicts');
});

test('cites-gone-page: a 410 in the keyless wording, by another transport than the row\'s, fails too', () => {
  const dir = makePassingProject();
  refreshAnswered(dir, transportError('HTTP 410 - the server said: "this page was removed"'), { transportName: 'http-keyless' });
  const gone = goneFindings(dir);
  assert.equal(gone.length, 1);
  assert.match(gone[0].detail, /found the page gone \(HTTP 410\)/);
});

// Fable's review, 2026-12-24, F-130: "rate limit exceeded" was looked for in the whole recorded text, which quotes the page's own
// title, so a page that answered 404 under that title was a rate limit and never gone. The status is read, and the route says a limit.
test('cites-gone-page: a 404 is gone whatever the page says of itself, a rate limit included', () => {
  for (const answer of [transportError('HTTP 404 - the server said: "rate limit exceeded, retry after 30s"'), errorPage(404, 'Rate limit exceeded')]) {
    const dir = makePassingProject();
    refreshAnswered(dir, answer);
    assert.deepEqual(goneFindings(dir).map((f) => f.status), [404], JSON.stringify(readCorpus(dir).ledger.entries.at(-1).error));
  }
});

test('cites-gone-page: a refresh asked under another spelling of the URL is the same page, by urlKey', () => {
  const dir = makePassingProject();
  refreshAnswered(dir, errorPage(404), { url: 'http://www.example.invalid/docs/limits/#reading' });
  assert.equal(readCorpus(dir).ledger.entries.at(-1).url, 'http://www.example.invalid/docs/limits/#reading', 'the fail was not recorded under the other spelling');
  assert.equal(goneFindings(dir).length, 1, 'a 404 under another spelling of the cited URL was missed');
});

test('cites-gone-page: a blank Raw cell still finds the row\'s own scrape, by the capture its URL names', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/\| (research\/raw\/[^|]+\.md) \|(\r?\n)$/, '|  |$2'));
  assert.equal(readCorpus(dir).evidence[0].raw, '', 'the fixture did not blank the Raw cell, so it proves nothing');
  refreshAnswered(dir, errorPage(404));
  assert.equal(goneFindings(dir).length, 1, 'a blank Raw cell hid the gone page');
});

// Nor does such an answer bring a gone page back (Fable's review, 2026-12-24, F-41): only the URL's last entry was read, so
// one more run of the collector on a bad day, its answer a 503 or a timeout, turned the gate green over a page found gone.
test('cites-gone-page: a busy server, a standing refusal, a rate limit or the kit\'s own refusal is not gone, and brings no gone page back', () => {
  const answers = {
    'a 500': errorPage(500, 'Internal Server Error'),
    'a 503 from the keyless route': transportError('HTTP 503 - the server said: "try later"'),
    'a standing 403': errorPage(403, 'Forbidden'),
    'a 401': errorPage(401, 'Unauthorized'),
    'a 429': errorPage(429, 'Too Many Requests'),
    'GitHub\'s rate-limited 403': transportError('HTTP 403 - rate limited, x-ratelimit-remaining is 0 - the server said: "API rate limit exceeded for 203.0.113.9"'),
    'a timeout': transportError('the page did not answer within 60 s'),
    'an unanchored 404': transportError('404 not found'),
    // FAILED_STATUS is anchored: "HTTP 404" quoted inside other text is not the page's answer
    // (found 2026-10-26, Phase 4b mutation F5: unanchored, this read as a gone page).
    'a 404 named mid-text': transportError('the proxy logged HTTP 404 for an asset'),
    'over the size a capture may hold': transportError('the page\'s text is 41.0 MB, over the 10 MB a capture may hold - not kept'),
  };
  for (const [what, answer] of Object.entries(answers)) {
    const dir = makePassingProject();
    assert.equal(refreshAnswered(dir, answer).status, 'failed', `${what}: the collector did not record a failure`);
    assert.deepEqual(goneFindings(dir), [], `${what} was read as a page that is gone`);
    refreshAnswered(dir, errorPage(404));
    refreshAnswered(dir, answer);
    assert.equal(goneFindings(dir).length, 1, `${what} after a 404 ended the gone state with no page fetched`);
  }
});

test('cites-gone-page: a 404 the page recovered from is history - the row scraped after it, or a later scrape, stands', () => {
  // The page came back: the 404 sits BEFORE the cited row's own scrape.
  const back = makePassingProject();
  refreshAnswered(back, errorPage(404));
  assert.equal(refreshAnswered(back, pageBack).status, 'collected');
  corrupt(back, PATHS.discovery, (text) => text.replace('| CLOSED | E-01', '| CLOSED | E-02'));
  assert.deepEqual(goneFindings(back), [], 'a 404 before the cited row\'s scrape was read as gone');

  // The old row is still cited, and a successful scrape came after the 404: the ledger's last
  // word on the URL is a page, so this is a supersession (ADR-0026), not a gone page.
  const later = makePassingProject();
  refreshAnswered(later, errorPage(404));
  refreshAnswered(later, pageBack);
  const findings = runCheck('evidence-supersession', snapshot(later));
  assert.equal(findings.some((f) => f.rule === 'cites-gone-page'), false, JSON.stringify(findings));
  assert.ok(findings.some((f) => f.rule === 'cites-superseded-row' && f.superseded === 'E-01'), JSON.stringify(findings));
});

test('cites-gone-page: the ledger\'s order decides "after", not the entries\' dates', () => {
  // Until 2026-10-04 a scrape entry was stamped with midnight of its day while a fail carried
  // the real time, so on one day the dates put a morning 404 AFTER the scrape that followed
  // it. The ledger is append-only and hash-chained: its position is the order of the fetches.
  const dir = makePassingProject();
  const first = readCorpus(dir).ledger.entries[0];
  const day = first.at.slice(0, 10);
  appendFetch(dir, { op: 'fail', url: LIMITS_URL, transport: 'stub-transport', cmd: 'stub', error: COLLECTOR_404, at: `${day}T09:00:00.000Z` });
  appendFetch(dir, { ...first, at: `${day}T00:00:00.000Z` });
  assert.equal(snapshot(dir).chain.ok, true, JSON.stringify(snapshot(dir).chain.problems));
  assert.deepEqual(goneFindings(dir), [], 'a scrape recorded after the 404 lost to its midnight date');

  // And the other way: a 404 recorded after the scrape is gone, whatever date it carries.
  const late = makePassingProject();
  appendFetch(late, { op: 'fail', url: LIMITS_URL, transport: 'stub-transport', cmd: 'stub', error: COLLECTOR_404, at: '2000-01-01T00:00:00.000Z' });
  assert.equal(goneFindings(late).length, 1, 'a 404 recorded after the scrape was dated out of the question');
});

test('cites-gone-page: a 404 recorded before the row\'s own scrape is not gone, even as its URL\'s last entry', () => {
  // Defensive: in an honest ledger the cited row's scrape is one of its URL's entries, so the
  // last of them cannot precede it. A row whose own fetch is recorded under a URL that urlKey
  // does not join to the row's cell is the shape where only the "after" test decides. The copy
  // asks for the URL it is filed under: one that kept `first`'s command would be a later scrape
  // that ASKED for the row's URL, which clears a gone state on its own (ADR-0193 decision 8), and
  // the test would stay green with the "after" test removed (r1 review, BR-3).
  const dir = makePassingProject();
  const first = readCorpus(dir).ledger.entries[0];
  const moved = 'https://example.invalid/docs/limits-moved';
  appendFetch(dir, { op: 'fail', url: LIMITS_URL, transport: 'stub-transport', cmd: 'stub', error: COLLECTOR_404 });
  appendFetch(dir, { ...first, url: moved, cmd: `stub scrape ${moved}`, at: undefined });
  assert.deepEqual(goneFindings(dir), [], 'a 404 before the row\'s own scrape was read as gone');
});

test('cites-gone-page: only a fail is gone - a scrape that carries an error text is a page', () => {
  // Defensive: the collector writes `error` on fail entries only, so with the "is a fail" test
  // removed every collector-written ledger still read the same and every test stayed green (r1
  // review, BR-3 follow-up). A URL's last entry that is a scrape got content, whatever it carries.
  const dir = makePassingProject();
  assert.equal(refreshAnswered(dir, pageBack).status, 'collected');
  const refresh = readCorpus(dir).ledger.entries.at(-1);
  appendFetch(dir, { ...refresh, error: COLLECTOR_404, at: undefined });
  assert.equal(readCorpus(dir).ledger.entries.at(-1).op, 'scrape', 'the last entry is not a scrape, so this proves nothing');
  assert.deepEqual(goneFindings(dir), [], 'a scrape carrying an error text was read as a gone page');
});

test('cites-gone-page: a row whose capture no ledger scrape recorded has no scrape to be after - provenance names it', () => {
  // Found 2026-10-26 (Phase 4b mutation C3): without the "no own scrape" stop, such a row read
  // as gone too, a second failure for a row provenance already fails.
  const dir = makePassingProject();
  const raw = readCorpus(dir).evidence[0].raw;
  const copy = raw.replace(/[^/]+\.md$/, 'never-recorded.md');
  fs.copyFileSync(path.join(dir, raw), path.join(dir, copy));
  corrupt(dir, PATHS.evidence, (text) => text.replace(`| ${raw} |`, `| ${copy} |`));
  assert.equal(readCorpus(dir).evidence[0].raw, copy, 'the fixture did not rename the Raw cell, so it proves nothing');
  assert.equal(readCorpus(dir).ledger.entries.some((e) => e.file === copy), false, 'a ledger entry records the copy');
  refreshAnswered(dir, errorPage(404));
  assert.equal(readCorpus(dir).ledger.entries.at(-1).op, 'fail', 'the 404 was not recorded, so this proves nothing');
  assert.deepEqual(goneFindings(dir), [], 'a row with no recorded scrape was read as gone after it');
});

test('cites-gone-page: a row nobody cites is history, and the check passes', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |', '| KNOWN-UNKNOWN | day one: read the limits page |'));
  assert.equal(readCorpus(dir).unknowns[0].cites.length, 0, 'the fixture still cites E-01, so it proves nothing');
  refreshAnswered(dir, errorPage(404));
  const findings = runCheck('evidence-supersession', snapshot(dir));
  assert.deepEqual(findings.filter((f) => f.severity !== 'pass'), [], JSON.stringify(findings));
  assert.ok(findings.some((f) => f.severity === 'pass'), 'the check said nothing at all');
});

test('cites-gone-page: a row whose Finding names the status has said so, as raw-error-status allows', () => {
  const named = makePassingProject();
  corrupt(named, PATHS.evidence, (text) => text.replace('| The free plan allows', '| The page now answers 404; it said the free plan allows'));
  refreshAnswered(named, errorPage(404));
  assert.deepEqual(goneFindings(named), [], 'a row that names the 404 was flagged');

  // The exemption is for THIS status: a row naming 410 has not said the page answered 404.
  const other = makePassingProject();
  corrupt(other, PATHS.evidence, (text) => text.replace('| The free plan allows', '| Once answered 410; the free plan allows'));
  refreshAnswered(other, errorPage(404));
  assert.equal(goneFindings(other).length, 1, 'a row naming another status was exempted');

  // And for the status as a number, not its digits inside a longer one (found 2026-10-26, Phase
  // 4b mutation C6: without the word boundary, "4100 requests a day" exempted a 410 page).
  for (const [finding, status] of [['Allows 4100 requests a day; the free plan allows', 410], ['Ticket 14040 says the free plan allows', 404]]) {
    const digits = makePassingProject();
    corrupt(digits, PATHS.evidence, (text) => text.replace('| The free plan allows', `| ${finding}`));
    assert.ok(readCorpus(digits).evidence[0].finding.startsWith(finding), 'the fixture did not change the Finding, so it proves nothing');
    refreshAnswered(digits, errorPage(status, 'Gone'));
    assert.equal(goneFindings(digits).length, 1, `a Finding holding the digits ${status} inside a longer number exempted a gone page`);
  }
});

test('cites-gone-page: a page gone after an earlier refresh fails the row that superseded the first', () => {
  const dir = makePassingProject();
  assert.equal(refreshAnswered(dir, pageBack).status, 'collected');
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01', '| CLOSED | E-02'));
  refreshAnswered(dir, errorPage(410, 'Gone'));
  const findings = runCheck('evidence-supersession', snapshot(dir));
  const gone = findings.filter((f) => f.rule === 'cites-gone-page');
  assert.deepEqual(gone.map((f) => [f.row, f.cited, f.status]), [['U-1', 'E-02', 410]], JSON.stringify(findings));
  assert.ok(findings.some((f) => f.rule === 'superseded-and-released'), 'the released history row lost its pass');
});

test('cites-gone-page fails under every evidence policy, and with --strict', () => {
  const dir = makePassingProject();
  refreshAnswered(dir, errorPage(404));
  for (const evidencePolicy of ['pluralist', 'strict']) {
    const home = tempDir('fp-gone-policy-');
    const config = path.join(home, 'config.json');
    fs.writeFileSync(config, JSON.stringify({ evidencePolicy }));
    const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: config };
    for (const strict of [false, true]) {
      const verdict = runPreflight(dir, { env, strict });
      assert.equal(verdict.evidencePolicy, evidencePolicy, 'the config did not select the policy, so this proves nothing');
      const gone = verdict.findings.filter((f) => f.rule === 'cites-gone-page');
      assert.deepEqual(gone.map((f) => f.severity), ['fail'], `evidencePolicy=${evidencePolicy} strict=${strict}`);
      assert.equal(verdict.pass, false, `evidencePolicy=${evidencePolicy} strict=${strict} passed a gone page`);
    }
  }
});

// ---------------------------------------------------------------- quote-survived-refresh's readers (ADR-0193)
//
// Plan v0.4 §7.4: a citation whose quoted words survived the refresh still cites the old row, so
// the old row is not history - not "superseded and relied on by nothing" (`isReleasedHistory`) -
// and every reader that asks keeps answering as it did when the citation reopened. The state is
// built through the real collector: E-01 (firecrawl-cli), refreshed by http-keyless as E-02, which
// U-1 is moved to with a quote; then refreshed again by firecrawl-cli as E-03, which holds it.

const RECHECK_SENTENCE = 'The free plan allows 10 requests per minute and includes 1,000 credits.';
const RECHECK_PAGE = `# Limits\n\n${`${RECHECK_SENTENCE} `.repeat(30)}`;

function survivedThroughKeyless() {
  const dir = makePassingProject(tempDir('fp-recheck-readers-'), { date: '2026-10-01' });
  const fetch = (transportName, date) => {
    const result = collectOne(dir, LIMITS_URL, {
      runScrape: (url) => ({ ok: true, url, title: 'Limits', markdown: RECHECK_PAGE, statusCode: 200, transport: transportName,
        cmd: `stub scrape ${url}`, completeness: 'full', omitted: '' }),
      corpus: readCorpus(dir), force: true, type: 'P', transportName, date, maxRateLimitRetries: 0, sleep: () => {},
    });
    assert.equal(result.status, 'collected', `the refresh was not collected: ${result.reason}`);
    return result.entry.file;
  };
  const keyless = fetch('http-keyless', '2026-10-20');
  corrupt(dir, PATHS.evidence, (text) => text.replace(new RegExp(`^(\\| E-02 \\|.*\\| )[^|]*( \\| ${keyless} \\|)$`, 'm'),
    `$1${RECHECK_SENTENCE} [quote: ${RECHECK_SENTENCE}]$2`));
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01', '| CLOSED | E-02'));
  fetch('firecrawl-cli', '2026-10-22');
  const corpus = snapshot(dir);
  assert.deepEqual(corpus.unknowns[0].cites, ['E-02'], 'the fixture did not move U-1 to E-02');
  const state = runCheck('evidence-supersession', corpus).filter((f) => f.row === 'U-1');
  assert.deepEqual(state.map((f) => [f.rule, f.superseded, f.by]), [['quote-survived-refresh', 'E-02', 'E-03']],
    `the fixture is not the quote-survived state, so it proves nothing: ${JSON.stringify(state)}`);
  return corpus;
}

test('transport-provenance still reports a superseded row whose quote survived: it is cited, so it is not history', () => {
  const findings = runCheck('transport-provenance', survivedThroughKeyless());
  assert.deepEqual(findings.filter((f) => f.rule === 'transport-not-metered').map((f) => [f.row, f.transport]), [['E-02', 'http-keyless']],
    `E-02 carries U-1's claim and was not a metered fetch: ${JSON.stringify(findings)}`);
});

test('hygiene treats the quote-survived refresh as a refresh: no duplicate-url, no uncited capture', () => {
  const findings = runCheck('hygiene', survivedThroughKeyless());
  assert.deepEqual(findings.filter((f) => f.rule === 'duplicate-url' || f.rule === 'uncited-capture'), [], JSON.stringify(findings));
});

// ADR-0194 decision 6, and the first two alternatives it rejected: the gate reads "gone" from
// lib/fetch-failure.mjs, which imports nothing, so that it never loads the collector - and
// through it a transport - to read a string. Nothing pinned that (U6 review F3, 2026-10-25): an
// `import './firecrawl.mjs';` added to checks.mjs left checks, architecture-map and repo-hygiene
// green. So the import graph is read from the source, statically: importing the modules would
// load them, and could not tell what a module merely reaches. A dynamic `import(` is refused
// in the closure, because a static reading cannot follow one. child_process is refused below
// checks.mjs only: preflight's closure spawns local processes - git from gate.mjs, handoff.mjs
// and machine.mjs, and the suite from the commit gate in gate.mjs - none of them a collector,
// while no module in either closure may name a network builtin.
// A declaration starts a line or follows a semicolon on one (found 2026-10-26, Phase 4b mutation
// I5: anchored at a line start only, an import of firecrawl.mjs written after the semicolon that
// ends the fetch-failure.mjs import, on the same line, was not read).
const STATIC_IMPORT = /(?:^|;)\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|;)\s*import\s*['"]([^'"]+)['"]/gm;
const COLLECTOR_OR_TRANSPORT = /collect|firecrawl|transport|research|serpapi|searxng|search-session|browser-guard/;
// The module builtin is refused with them: its createRequire loads any file by a string this
// reading cannot follow, as require( does (found 2026-10-26, Phase 4b mutation I4: a lazy
// createRequire call in checks.mjs that loaded firecrawl.mjs left this test green).
const NETWORK_BUILTINS = ['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns', 'module'];
const REQUIRE_CALL = /\brequire\s*\(|\bcreateRequire\b/;

function importClosure(entry) {
  const modules = new Map(); // file -> { kit: [resolved files], builtins: [names], dynamic }
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop();
    if (modules.has(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    const kit = [];
    const builtins = [];
    for (const m of source.matchAll(STATIC_IMPORT)) {
      const spec = m[1] ?? m[2];
      if (!spec.startsWith('.')) { builtins.push(spec.replace(/^node:/, '')); continue; }
      const target = path.resolve(path.dirname(file), spec);
      assert.ok(fs.existsSync(target), `${path.relative(KIT_ROOT, file)} imports ${spec}, which the reader could not resolve`);
      kit.push(target);
      todo.push(target);
    }
    modules.set(file, { kit, builtins, dynamic: /\bimport\s*\(/.test(source) || REQUIRE_CALL.test(source) });
  }
  return modules;
}

test('the gate imports no collector or transport, and fetch-failure.mjs imports nothing (ADR-0194)', () => {
  const failure = importClosure(path.join(KIT_ROOT, 'lib', 'fetch-failure.mjs'));
  assert.deepEqual([...failure.values()].map((m) => [...m.kit, ...m.builtins, m.dynamic]), [[false]],
    'lib/fetch-failure.mjs imports something: the gate would load it to read a string');

  for (const [entry, noProcess] of [[path.join(KIT_ROOT, 'lib', 'checks.mjs'), true], [path.join(KIT_ROOT, 'bin', 'preflight.mjs'), false]]) {
    const closure = importClosure(entry);
    const names = [...closure.keys()].map((file) => path.relative(KIT_ROOT, file).replace(/\\/g, '/'));
    const label = path.relative(KIT_ROOT, entry).replace(/\\/g, '/');
    // The reader must have followed the graph, or every assertion below is vacuous.
    assert.ok(names.includes('lib/fetch-failure.mjs') && names.includes('lib/corpus.mjs'), `${label}: closure not followed: ${names}`);
    assert.deepEqual(names.filter((name) => COLLECTOR_OR_TRANSPORT.test(path.basename(name))), [],
      `${label} reaches a collector or transport module`);
    const refused = noProcess ? [...NETWORK_BUILTINS, 'child_process'] : NETWORK_BUILTINS;
    const reached = [...closure].flatMap(([file, m]) => m.builtins.filter((b) => refused.includes(b))
      .map((b) => `${path.relative(KIT_ROOT, file)} -> ${b}`));
    assert.deepEqual(reached, [], `${label} reaches a builtin with a route out of the corpus`);
    assert.deepEqual(names.filter((_, i) => [...closure.values()][i].dynamic), [],
      `${label}: a dynamic import(), require( or createRequire, which this static reading cannot follow`);
  }
});
