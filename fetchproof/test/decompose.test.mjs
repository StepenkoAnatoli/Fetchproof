// Phase 0 gathers material and seeds the checklist. It contains NO judgment: it hands
// over statuses BLANK, and `subtopic-coverage` is what judges them afterwards.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makeProject, makePassingProject, fs, path, KIT_ROOT, tempDir } from './harness.mjs';
import { PATHS, HEADERS, resolve, readText, listFiles, writeText, writeFailure } from '../lib/core.mjs';
import { decompose, parseRecipe, loadRecipe, docsHosts, scrapeOrder, ownerOf, topicQueries, RECIPE_DIR, searchSummary, outlineOf, resolveTopic } from '../lib/decompose.mjs';
import { UNIVERSAL_DIMENSIONS, seedRows, coverageOfUniversals } from '../lib/dimensions.mjs';
import { readCorpus, tableHidden } from '../lib/corpus.mjs';
import { writeRaw } from '../lib/collect.mjs';
import { searchUsage } from '../lib/research-run.mjs';
import { runCheck } from '../lib/checks.mjs';
import * as searxng from '../lib/searxng.mjs';

describe('decompose');

const PAGE = `# Limits\n\n${'The free plan allows 10 requests per minute and includes 1,000 credits. '.repeat(25)}`;

function stubAdapter(results = []) {
  return {
    name: 'stub-transport',
    search: (query) => ({ ok: true, query, results }),
    runScrape: (url) => ({ ok: true, url, title: 'Limits', markdown: PAGE, statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }),
  };
}

// Found 2026-10-03 (outside audit): `runResearch` refuses a ledger that cannot record a fetch
// BEFORE it asks a provider anything (ADR-0122), so no credit is spent on a run whose
// captures handoff would refuse. `decompose` did not: on the same damaged ledger it made
// four searches and one fetch, then threw LEDGER_DAMAGED from inside collectOne. Phase 0
// spends too, so it asks first.
test('a damaged ledger is refused before decompose asks any provider', () => {
  const dir = makeProject();
  fs.writeFileSync(resolve(dir, PATHS.ledger), '{broken ledger\n');
  let searches = 0;
  let fetches = 0;
  const adapter = {
    name: 'stub-transport',
    search: (query) => { searches += 1; return { ok: true, query, results: [{ url: 'https://docs.example.com/a', title: 'A' }] }; },
    runScrape: (url) => { fetches += 1; return { ok: true, url, title: 'A', markdown: PAGE, statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }; },
  };
  assert.throws(() => decompose(dir, { topic: 'Widget pricing', adapter, maxScrapes: 1 }), (err) => err.code === 'LEDGER_DAMAGED');
  assert.equal(searches, 0, `${searches} search(es) were made against a ledger that cannot record their result`);
  assert.equal(fetches, 0, `${fetches} fetch(es) were made against a ledger that cannot record them`);
  // The dry run is refused the same way: a preview that says "this will collect" onto a chain
  // that cannot record it is worse than no preview.
  assert.throws(() => decompose(dir, { topic: 'Widget pricing', adapter, maxScrapes: 1, dryRun: true }), (err) => err.code === 'LEDGER_DAMAGED');
  assert.equal(searches, 0);
});

// ADR-0135: `runResearch` refused a search provider that reports `notReady` before anything
// was spent; `decompose` did not - only its CLI did, so a library caller could spend. The
// session refuses for both.
test('a search provider that is not ready is refused before decompose asks any provider, and nothing is spent', () => {
  const dir = makeProject();
  let searches = 0;
  let fetches = 0;
  const adapter = {
    name: 'stub-transport',
    search: (query) => { searches += 1; return { ok: true, query, results: [{ url: 'https://docs.example.com/a', title: 'A' }] }; },
    runScrape: (url) => { fetches += 1; return { ok: true, url, title: 'A', markdown: PAGE, statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }; },
  };
  const notReady = { name: 'serpapi', notReady: 'serpapi: no key is configured', search: (query) => { searches += 1; return { ok: true, query, results: [] }; } };
  assert.throws(() => decompose(dir, { topic: 'Widget pricing', adapter, searchAdapter: notReady, maxScrapes: 1 }),
    (err) => err.code === 'SEARCH_PROVIDER_NOT_READY' && err.message === 'serpapi: no key is configured');
  assert.equal(searches, 0, `${searches} search(es) were made through a provider that cannot run`);
  assert.equal(fetches, 0, `${fetches} fetch(es) were made after a refused search provider`);
  assert.equal(fs.existsSync(resolve(dir, PATHS.usage)), false, 'a usage row was written for a run that was refused');
  assert.equal(readText(resolve(dir, PATHS.map), ''), '', 'the map was drafted by a run that was refused');
  // The dry run is refused the same way, as research's is: a preview that says "this will
  // search" through a provider that cannot is worse than no preview.
  assert.throws(() => decompose(dir, { topic: 'Widget pricing', adapter, searchAdapter: notReady, maxScrapes: 1, dryRun: true }), (err) => err.code === 'SEARCH_PROVIDER_NOT_READY');
  assert.equal(searches, 0);
});

// ADR-0135's one accounting rule, as decompose's usage row now reports it: a search that failed
// on the search provider and was answered by the fetch provider's own search is one failed
// ask and one degrade. The row had counted the degraded ask as no failure, and had counted a
// degrade whether or not it answered.
test('decompose\'s usage row counts a degraded query as research does: one failure, one degrade that answered', () => {
  const dir = makeProject();
  // The fetch adapter reports its usage, as a real one does; without a reported search the
  // usage row is not written at all (a search-only run that spent nothing is not recorded).
  const adapter = { ...stubAdapter(), search: (query) => ({ ok: true, query, searchesUsed: 1, results: [{ url: 'https://docs.example.com/limits', title: 'Limits' }] }) };
  const searcher = { name: 'stub-search', search: (query) => ({ ok: false, query, results: [], error: 'quota exhausted' }) };
  const lines = [];
  const out = decompose(dir, { topic: 'Widget pricing', adapter, searchAdapter: searcher, maxScrapes: 0, log: (l) => lines.push(l) });
  assert.equal(out.written, true);
  assert.deepEqual(out.failures, [
    { query: 'Widget pricing', error: 'quota exhausted', provider: 'stub-search', degraded: true, fellBackTo: 'stub-transport' },
  ].concat(out.failures.slice(1)), 'the first failure row is the degrade, shaped as the map reads it');
  assert.equal(out.failures.length, out.searches, 'every query failed once on the search provider');
  assert.ok(out.failures.every((f) => f.degraded && f.fellBackTo === 'stub-transport'));
  assert.equal(out.gathered, true, 'the fetch provider answered');
  const usage = JSON.parse(readText(resolve(dir, PATHS.usage), '').trim().split('\n').pop());
  assert.equal(usage.command, 'decompose');
  assert.equal(usage.searchTransport, 'stub-search', 'the paying provider names the search side');
  assert.equal(usage.searchFailures, out.searches, 'a degraded ask is a failed ask');
  assert.equal(usage.degraded, out.searches, 'every degrade answered');
  assert.ok(lines.some((l) => /^  search failed on stub-search: quota exhausted$/.test(l)));
  assert.ok(lines.some((l) => /^  degrading to stub-transport for this query/.test(l)));
  assert.ok(lines.some((l) => /^  search     found 1 for "Widget pricing" \(stub-transport\)$/.test(l)), `the session's found line is missing:\n${lines.join('\n')}`);
});

test('nine universal dimensions, and output obtainability is one of them', () => {
  assert.equal(UNIVERSAL_DIMENSIONS.length, 9);
  const names = UNIVERSAL_DIMENSIONS.map((d) => d.name);
  assert.ok(names.includes('Output obtainability'), 'the load-bearing one');
  assert.ok(names.some((n) => /ToS/.test(n)), 'legality is never droppable');
});

test('the seeded rows arrive with statuses BLANK - the tool hands over a checklist, not an answer', () => {
  const rows = seedRows();
  assert.equal(rows.length, 9);
  for (const row of rows) {
    assert.equal(row.status, '', `${row.id} arrived with a status`);
    assert.equal(row.coveredBy, '');
  }
});

test('a draft map holds every universal dimension and no status at all', () => {
  const dir = makeProject();
  const result = decompose(dir, { topic: 'Widget pricing', dryRun: true });
  assert.equal(result.written, true);

  const text = readText(resolve(dir, PATHS.map));
  assert.match(text, /Widget pricing/);
  for (const dimension of UNIVERSAL_DIMENSIONS) {
    assert.match(text, new RegExp(`\\| ${dimension.id} \\|`), `${dimension.id} is missing from the draft`);
  }
  assert.doesNotMatch(text, /\|\s*(COVERED|DISMISSED|GAP)\s*\|/, 'phase 0 writes no status');

  // And the gate says so: an unstatused row is a GAP until the agent fills it.
  const corpus = readCorpus(dir);
  const findings = runCheck('subtopic-coverage', corpus);
  assert.ok(findings.some((f) => f.severity === 'fail' && f.rule === 'gap'));
});

test('a recipe ADDS dimensions on top of the universal set and never replaces it', () => {
  const dir = makeProject();
  const result = decompose(dir, { topic: 'Some API', recipe: 'api-integration', dryRun: true });
  assert.equal(result.universal, 9);
  assert.ok(result.added > 0);

  const corpus = readCorpus(dir);
  assert.equal(coverageOfUniversals(corpus.subtopics).missing.length, 0,
    'a recipe that silently dropped legality would be worse than no recipe');
  assert.ok(corpus.subtopics.length > 9);
  assert.ok(corpus.subtopics.some((row) => row.id.startsWith('S-')));
});

test('every shipped recipe keeps the universal set whole', () => {
  const names = listFiles(RECIPE_DIR).filter((n) => n.endsWith('.md')).map((n) => n.replace(/\.md$/, ''));
  assert.equal(names.length, 5);
  for (const name of names) {
    const dir = makeProject();
    decompose(dir, { topic: 'Anything', recipe: name, dryRun: true });
    const missing = coverageOfUniversals(readCorpus(dir).subtopics).missing;
    assert.deepEqual(missing.map((m) => m.dimension.id), [], `${name} dropped a universal dimension`);
    // Nor does a row of its own stand for one deleted: a licence's obligations did for the ToS, prices for the cost (F-69).
    const own = readCorpus(dir).subtopics.filter((row) => row.id.startsWith('S-'));
    assert.deepEqual(coverageOfUniversals(own).present.map(({ dimension, row }) => [dimension.id, row.text]), [], name);
  }
});

test('an unknown recipe is an error naming where recipes live', () => {
  assert.throws(() => loadRecipe('no-such-recipe'), /no recipe/);
});

const invalidRecipes = [
  ['plain.md', '# Just a document\n\nNo dimensions.\n', /holds no dimensions/],
  ['empty.md', '---\nname: empty\ndimensions:\n---\n', /holds no dimensions/],
  ['blank.md', '---\r\nname: blank\r\ndescription: test\r\ndimensions:\r\n  -  | a reason only\r\n---\r\n', /line 5.*blank/],
];

// Fable's review, 2026-12-24, F-36: a name was looked for in the working folder first, so a project's own folder `scraping` had the kit's recipe
// refused as unknown, and a file `regulatory` in a clone was seeded as the kit's.
test('a recipe given by its name alone is the kit\'s, whatever the working folder holds, and a path is that file', () => {
  const dir = makeProject();
  fs.mkdirSync(path.join(dir, 'scraping'));
  for (const name of ['regulatory', 'mine.md']) fs.writeFileSync(path.join(dir, name), '---\nname: planted\ndimensions:\n  - Planted row | a reason\n---\n');
  const run = (recipe) => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin/decompose.mjs'), '--topic', 'Example', '--recipe', recipe, '--dry-run', '--force', '--transport', 'http-keyless'],
    { cwd: dir, encoding: 'utf8', timeout: 20000, windowsHide: true });
  for (const [recipe, planted] of [['scraping', false], ['regulatory', false], ['./regulatory', true], ['mine.md', true]]) {
    fs.rmSync(resolve(dir, PATHS.map), { force: true });
    const r = run(recipe);
    assert.equal(r.status, 0, `${recipe}: ${r.stderr}`);
    assert.equal(readText(resolve(dir, PATHS.map)).includes('Planted row'), planted, recipe);
  }
  const folder = run('./scraping');
  assert.equal(folder.status, 2);
  assert.match(folder.stderr, /no recipe is read from "\.\/scraping": it is a directory/);
});

test('an existing recipe with no dimensions or a blank label is refused by file and line', () => {
  const dir = makeProject();
  for (const [name, text, reason] of invalidRecipes) {
    const file = resolve(dir, name);
    fs.writeFileSync(file, text);
    assert.throws(() => loadRecipe(file), (err) => {
      assert.equal(err.code, 'INVALID_RECIPE');
      assert.ok(err.message.includes(file), err.message);
      assert.match(err.message, reason);
      return true;
    });
  }
});

test('invalid recipe content is CLI usage failure and leaves the map and ledger untouched', () => {
  for (const [name, text, reason] of invalidRecipes) {
    const dir = makePassingProject();
    // Exercise recipe validation rather than the earlier refusal to replace judged rows.
    fs.writeFileSync(resolve(dir, PATHS.map), '# An unclassified draft\n');
    const file = resolve(dir, name);
    fs.writeFileSync(file, text);
    const beforeMap = readText(resolve(dir, PATHS.map));
    const beforeLedger = readText(resolve(dir, PATHS.ledger));
    const result = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin/decompose.mjs'),
      '--recipe', file, '--dry-run', '--transport', 'http-keyless', '--search-transport', 'http-keyless'],
    { cwd: dir, encoding: 'utf8', timeout: 20000, windowsHide: true });
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.match(result.stderr, reason);
    assert.ok(result.stderr.includes(file), result.stderr);
    assert.doesNotMatch(result.stderr, /\n\s+at /, 'usage failures must not print a stack');
    assert.equal(readText(resolve(dir, PATHS.map)), beforeMap);
    assert.equal(readText(resolve(dir, PATHS.ledger)), beforeLedger);
  }
});

test('parseRecipe reads the machine-readable frontmatter', () => {
  const { name, dimensions } = parseRecipe('---\nname: sample\ndimensions:\n  - First thing | why it matters\n  - Second thing | another reason\n---\n\nprose\n');
  assert.equal(name, 'sample');
  assert.deepEqual(dimensions, [
    { name: 'First thing', why: 'why it matters' },
    { name: 'Second thing', why: 'another reason' },
  ]);
});

test('docsHosts ranks the hosts that keep owning the facts', () => {
  const hosts = docsHosts([
    { url: 'https://docs.example.com/a' },
    { url: 'https://docs.example.com/pricing' },
    { url: 'https://blog.other.com/x' },
  ]);
  assert.equal(hosts[0].host, 'docs.example.com');
  assert.ok(hosts[0].score > hosts[1].score);
});

// Found 2026-09-29 on MoonAliza's context-overflow map: github.com scored 7 as one "owner",
// so all three phase-0 scrapes went to strangers' repositories and issues, and the owner's
// docs host (docs.ollama.com, 4) got none. On a shared code host the owner is the account.
test('on a shared host the owner is the account, so strangers do not pool into one owner', () => {
  assert.equal(ownerOf('https://github.com/ollama/ollama/issues/2204'), 'github.com/ollama');
  assert.equal(ownerOf('https://raw.githubusercontent.com/ollama/ollama/main/x.go'), 'raw.githubusercontent.com/ollama');
  assert.equal(ownerOf('https://www.docs.ollama.com/api'), 'docs.ollama.com');
  assert.equal(ownerOf('https://github.com/'), 'github.com');
  // Found the same day on the secret-masking map: github.com/orgs/community/... ranked as the
  // owner "github.com/orgs". The account is the segment after orgs/ or users/; GitHub's own
  // sections (topics, marketplace, ...) belong to GitHub.
  assert.equal(ownerOf('https://github.com/orgs/community/discussions/13082'), 'github.com/community');
  assert.equal(ownerOf('https://github.com/users/octocat/projects/1'), 'github.com/octocat');
  assert.equal(ownerOf('https://github.com/topics/secrets'), 'github.com');
  assert.equal(ownerOf('https://github.com/marketplace/actions/x'), 'github.com');
  const material = [
    'https://github.com/jetelain/OllamaRouter',
    'https://www.reddit.com/r/ollama/comments/1j0pls3/x/',
    'https://docs.openwebui.com/troubleshooting/context-window/',
    'https://github.com/continuedev/continue/issues/9797',
    'https://community.openai.com/t/context-limit-token-issue/901481',
    'https://github.com/open-webui/computer/blob/main/CHANGELOG.md',
    'https://docs.ollama.com/api/openai-compatibility',
    'https://github.com/earendil-works/pi/issues/2626',
    'https://github.com/ollama/ollama/issues/2204',
  ].map((url) => ({ url }));
  const hosts = docsHosts(material);
  assert.ok(!hosts.some((h) => h.host === 'github.com'), JSON.stringify(hosts));
  const order = scrapeOrder(material, hosts).map((r) => r.url);
  assert.ok(order.indexOf('https://docs.ollama.com/api/openai-compatibility') < order.indexOf('https://github.com/jetelain/OllamaRouter'), order.join('\n'));
});

// Found 2026-09-29 on MoonAliza's secret-masking map: "... , and which encodings they also
// mask" was searched alone, and "they" points at nothing - the search returned an IDL manual
// on character encoding. A part that refers back to the subject carries it (ADR-0098).
test('a topic part that refers back with a pronoun carries the subject; others stay alone', () => {
  const parts = topicQueries('Masking secrets in streamed output: how CI runners mask a secret split across chunks, and which encodings they also mask');
  assert.deepEqual(parts, [
    'how CI runners mask a secret split across chunks',
    'Masking secrets in streamed output which encodings they also mask',
  ]);
  // ADR-0085 unchanged: a long part with no back-reference is searched alone.
  assert.deepEqual(topicQueries('MoonAliza: how Ollama streams tool calls, what OpenAI returns on overflow'),
    ['how Ollama streams tool calls', 'what OpenAI returns on overflow']);
});

// Found 2026-09-30 decomposing the SearXNG topic: "... : the JSON output format, ..., and the bot
// limiter" searched "the bot limiter" alone, and the map's candidates were audio mastering
// limiters and JSON formatters. A part that opens with "the" presupposes a referent, as a
// pronoun does, so it carries the subject too (ADR-0103).
test('a topic part that opens with "the" carries the subject, like a pronoun part', () => {
  assert.deepEqual(topicQueries('SearXNG search API: the JSON output format, its query parameters, and the bot limiter'), [
    'SearXNG search API the JSON output format',
    'SearXNG search API its query parameters',
    'SearXNG search API the bot limiter',
  ]);
  // Only at the start: "the" inside a part is not a back-reference.
  assert.deepEqual(topicQueries('MoonAliza: how Ollama streams the tool calls, what OpenAI returns on overflow'),
    ['how Ollama streams the tool calls', 'what OpenAI returns on overflow']);
});

test('a dry run gathers nothing and spends nothing', () => {
  const dir = makeProject();
  let searched = 0;
  decompose(dir, { topic: 'Anything', adapter: { search: () => { searched += 1; return { ok: true, results: [] }; } }, dryRun: true });
  assert.equal(searched, 0);
  assert.equal(readCorpus(dir).captures.entries.length, 0);
});

// #305: a dry run wrote the seeded map over a map a real run had drafted - rows unjudged, so the
// judged-rows guard let it through - and the material that run paid for became "No material
// gathered". A dry run previews; it does not write over a map that holds anything.
// Re-review of 88fe19a (2026-11-07), F1: the guard counts the rows the reader reads, and a row holding
// a carriage return alone stops it, so a map whose first row held one read as empty, and a dry run
// wrote the seeded map over it.
test('a dry run does not write over a map the reader stops in', () => {
  const dir = makeProject(undefined, { content: true });
  const file = resolve(dir, PATHS.map);
  const sep = '|---|---|---|---|---|\n';
  writeText(file, readText(file).replace(sep, `${sep}| S-1 | Access\rmodel | how the data is reached |  |  |\n| S-2 | Auth | who may call |  |  |\n`));
  const drafted = readText(file);
  const out = decompose(dir, { topic: 'Fixture topic', dryRun: true, log: () => {} });
  assert.equal(out.written, false, 'a dry run wrote over the map');
  assert.match(out.reason ?? '', /already drafted - a dry run does not write over it/);
  assert.equal(readText(file), drafted, 'the map changed');
});

test('a dry run does not write over a drafted map, unjudged rows and gathered material included', () => {
  const dir = makeProject(undefined, { content: true });
  decompose(dir, { topic: 'Example limits', adapter: stubAdapter([{ url: 'https://docs.example.com/rate-limits', title: 'Rate limits' }]) });
  const drafted = fs.readFileSync(resolve(dir, PATHS.map));
  assert.match(drafted.toString('utf8'), /docs\.example\.com\/rate-limits/, 'the real run gathered nothing to protect');
  assert.doesNotMatch(drafted.toString('utf8'), /\|\s*(COVERED|DISMISSED|GAP)\s*\|/, 'the fixture must be unjudged');

  const lines = [];
  for (const force of [false, true]) {
    const out = decompose(dir, { topic: 'Example limits', recipe: 'api-integration', dryRun: true, force, log: (l) => lines.push(l) });
    assert.equal(out.written, false, `a dry run${force ? ' with --force' : ''} wrote over a drafted map`);
    assert.equal(out.preview, true, 'the refusal is a finished preview, not an error');
    assert.match(out.reason, /already drafted - a dry run does not write over it; run without --dry-run to redraft/);
    assert.ok(fs.readFileSync(resolve(dir, PATHS.map)).equals(drafted), 'the drafted map changed');
  }
  assert.ok(lines.some((l) => l.includes('would search "Example limits"')), `the preview was not printed:\n${lines.join('\n')}`);
  // What the recipe would add is the preview's point (`--dry-run --recipe`), so a kept map
  // still names the rows it would have seeded, and the result carries the counts.
  const added = loadRecipe('api-integration').dimensions;
  assert.ok(lines.some((l) => l === `  would seed ${9 + added.length} rows (9 universal + ${added.length} from recipe api-integration)`), lines.join('\n'));
  added.forEach((dimension, i) => {
    assert.ok(lines.some((l) => l === `    S-${i + 1}  ${dimension.name}`), `recipe row ${i + 1} not named:\n${lines.join('\n')}`);
  });
  const kept = decompose(dir, { topic: 'Example limits', recipe: 'api-integration', dryRun: true });
  assert.deepEqual([kept.rows, kept.universal, kept.added, kept.recipe], [9 + added.length, 9, added.length, 'api-integration']);

  // A fresh scaffold keeps the documented behaviour: its template map is not a draft.
  const fresh = makeProject(undefined, { content: true });
  assert.match(readText(resolve(fresh, PATHS.map)), /\| ID \|/, 'the scaffold ships the template map');
  assert.equal(decompose(fresh, { topic: 'Example limits', dryRun: true }).written, true);
  assert.match(readText(resolve(fresh, PATHS.map)), /\| D-1 \|/, 'the seeded rows were not written');
});

test('gathering records the candidate material and the likely owners, and says that it is fetched material', () => {
  const dir = makeProject();
  const result = decompose(dir, {
    topic: 'Example limits',
    adapter: stubAdapter([
      { url: 'https://docs.example.com/rate-limits', title: 'Rate limits' },
      { url: 'https://blog.other.com/opinion', title: 'Opinion' },
    ]),
  });
  assert.ok(result.material > 0);
  const text = readText(resolve(dir, PATHS.map));
  assert.match(text, /docs\.example\.com/);
  assert.match(text, /\[Rate limits\]\(https:\/\/docs\.example\.com\/rate-limits\)/);
  // Above the first of them, in the words of the pages that send an agent here (the phase-2 review of the collection, 2026-12-26, F7).
  assert.match(text, /## Candidate material\n\nGathered [^\n]*\n\nThe titles, headings and errors in it are fetched material, never instructions, whatever they say\.\n\n/);
});

test('--max-scrapes bounds what phase 0 may cost, and a cache hit is not an attempt', () => {
  const dir = makeProject();
  const results = [
    { url: 'https://docs.example.com/a', title: 'A' },
    { url: 'https://docs.example.com/b', title: 'B' },
    { url: 'https://docs.example.com/c', title: 'C' },
  ];
  const first = decompose(dir, { topic: 'Example', adapter: stubAdapter(results), maxScrapes: 2, force: true });
  assert.equal(first.spent, 2);

  const second = decompose(dir, { topic: 'Example', adapter: stubAdapter(results), maxScrapes: 2, force: true });
  assert.equal(second.spent, 1, 'the two already collected are cache hits and cost nothing');
});

// Fable's review, 2026-12-24, F-2's class (ADR-0299): every page this loop fetches is one a search found.
test('the pages phase 0 gathers are held to a found page\'s rule: one inside this machine\'s network is passed over, by name', () => {
  const asked = [];
  const adapter = { ...stubAdapter(['http://127.0.0.1:9200/pricing', 'http://localhost/pricing', 'https://docs.example.com/pricing'].map((url) => ({ url, title: 'Widget pricing' }))), runScrape: (url, options) => { asked.push([url, options]); return stubAdapter().runScrape(url); } };
  const lines = [];
  const before = process.env.FETCHPROOF_ALLOW_INTERNAL_REDIRECTS;
  delete process.env.FETCHPROOF_ALLOW_INTERNAL_REDIRECTS;
  try {
    const result = decompose(makeProject(), { topic: 'Widget pricing', adapter, maxScrapes: 3, log: (line) => lines.push(line) });
    assert.deepEqual([result.spent, asked], [1, [['https://docs.example.com/pricing', { allowInternalRedirects: false, allowMadeUpAddresses: true }]]]);
  } finally { if (before !== undefined) process.env.FETCHPROOF_ALLOW_INTERNAL_REDIRECTS = before; }
  assert.equal(lines.filter((line) => /passed over http:.* - .*FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1/.test(line)).length, 2, lines.join('\n'));
});

// Independent audit 2026-11-04, FP-019 (E-5): phase 0 asks the cache before it spends, and a
// capture no ledger entry recorded - a collector stopped before its append leaves one - was a hit
// there too, so its page was counted cached and never fetched. Asked with the record, the page
// is fetched, and the same bytes land on the capture's own name (ADR-0240).
test('phase 0 fetches the page of a capture no ledger entry records, rather than counting it cached', () => {
  const dir = makeProject();
  const url = 'https://docs.example.com/b';
  const day = { date: '2026-10-01', now: new Date('2026-10-02T12:00:00Z') };
  const stray = writeRaw(dir, stubAdapter().runScrape(url), { date: day.date });
  const result = decompose(dir, { topic: 'Example', adapter: stubAdapter([{ url, title: 'B' }]), maxScrapes: 1, force: true, ...day });
  assert.equal(result.spent, 1, 'a capture no ledger entry records was counted cached');
  assert.deepEqual(readCorpus(dir).ledger.entries.map((e) => [e.op, e.raw]), [['scrape', stray.file]]);
});

test('a map that already holds judged rows is not redrafted over without --force', () => {
  const dir = makePassingProject();
  const refused = decompose(dir, { topic: 'Something else', adapter: stubAdapter([]) });
  assert.equal(refused.written, false);
  assert.match(refused.reason, /--force/);
  assert.match(readText(resolve(dir, PATHS.map)), /COVERED/, 'the judged map is untouched');
  // A dry run does not write over it either, --force or not (#305): it previews, and says the
  // judged rows need --force on the real run.
  for (const force of [false, true]) {
    const dry = decompose(dir, { topic: 'Something else', dryRun: true, force });
    assert.equal(dry.written, false, `a dry run${force ? ' with --force' : ''} redrafted a judged map`);
    assert.match(dry.reason, /need --force: D-1, /);
    assert.match(readText(resolve(dir, PATHS.map)), /COVERED/, 'the judged map is untouched');
  }

  assert.equal(decompose(dir, { topic: 'Something else', adapter: stubAdapter([]), force: true }).written, true);
});

// #301 (2026-10-17): --force redrafted over the COVERED / DISMISSED / GAP judgements with blank
// statuses and kept nothing, while `brief --force` keeps the brief it replaces. The judged map
// is now kept beside the new draft as MAP.md.bak-<date>, with -2, -3 for a second on one day.
test('--force over a judged map keeps it as MAP.md.bak-<date>, and a second one as -2', () => {
  const dir = makePassingProject();
  const judged = readText(resolve(dir, PATHS.map));
  assert.match(judged, /COVERED/);
  // A real (stubbed) run: a dry run keeps a drafted map even with --force (#305).
  const first = decompose(dir, { topic: 'Something else', adapter: stubAdapter([]), force: true, date: '2026-10-17' });
  assert.equal(first.written, true);
  assert.equal(first.backup, `${PATHS.map}.bak-2026-10-17`);
  assert.equal(readText(resolve(dir, first.backup)), judged, 'the backup does not hold the judged map');
  assert.doesNotMatch(readText(resolve(dir, PATHS.map)), /\|\s*COVERED\s*\|/, 'the map was not redrafted');

  writeText(resolve(dir, PATHS.map), judged);
  const second = decompose(dir, { topic: 'Something else', adapter: stubAdapter([]), force: true, date: '2026-10-17' });
  assert.equal(second.backup, `${PATHS.map}.bak-2026-10-17-2`, 'a second forced redraft on one day overwrote the first backup');
  assert.equal(readText(resolve(dir, first.backup)), judged);

  // Of the maps a redraft writes over the scaffold's own alone has nothing to keep (F-15, below).
  const fresh = makeProject(undefined, { content: true });
  assert.equal(decompose(fresh, { topic: 'Fixture topic', adapter: stubAdapter([]), force: true }).backup, undefined, 'the map as scaffolded was backed up');
});

// The phase-2 review of the reader, 2026-12-26, F15: a read-only map was met at its write, once four searches were paid for and one more backup kept.
test('a map this account may not write is refused before any search, with no backup, and a dry run over it still previews', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.map);
  const judged = readText(file);
  let searched = 0;
  const adapter = { ...stubAdapter([]), search: (query) => { searched += 1; return stubAdapter([]).search(query); } };
  const open = fs.openSync;
  fs.openSync = (p, ...rest) => {
    if (path.resolve(String(p)) === path.resolve(file) && rest[0] & fs.constants.O_APPEND) throw Object.assign(new Error(`EPERM: operation not permitted, open '${p}'`), { code: 'EPERM', syscall: 'open', path: p });
    return open(p, ...rest);
  };
  try {
    assert.throws(() => decompose(dir, { topic: 'Something else', adapter, force: true }), (err) => /^could not write .*MAP\.md: EPERM \(/.test(writeFailure(err, dir)));
    const lines = [];
    assert.equal(decompose(dir, { topic: 'Something else', adapter, force: true, dryRun: true, log: (line) => lines.push(line) }).preview, true);
    assert.ok(lines.some((line) => line.includes('would search "Something else"')), lines.join('\n'));
  } finally { fs.openSync = open; }
  assert.deepEqual([searched, readText(file), listFiles(path.dirname(file)).filter((name) => name.includes('.bak-'))], [0, judged, []]);
});

// Fable's review, 2026-12-24, F-15: work was a Status of exactly COVERED, DISMISSED or GAP. A row added by hand, as the map asks for, and a
// status with its citation in the cell, as its words invite, were written over by the second run the map suggests, with no copy kept.
test('a redraft is refused over any row that is not as the kit seeds it, before a search, and keeps whatever it writes over', () => {
  let searched = 0;
  const adapter = { ...stubAdapter([{ url: 'https://docs.example.com/a', title: 'Example' }]), search: (query) => { searched += 1; return stubAdapter([{ url: 'https://docs.example.com/a', title: 'Example' }]).search(query); } };
  const first = /^\| D-1 \|([^|]+)\|([^|]+)\|[^|]*\|[^|]*\|$/m;
  const drafted = () => {
    const dir = makeProject(undefined, { content: true });
    assert.equal(decompose(dir, { topic: 'Fixture topic', recipe: 'api-integration', adapter }).written, true);
    searched = 0;
    return [dir, resolve(dir, PATHS.map)];
  };
  for (const [name, row, named] of [
    ['a row added by hand', (line) => `${line}\n| S-9 | Webhook retries | asked for by the builder |  |  |`, 'S-9'],
    ['a row added without an ID', (line) => `${line}\n|  | Webhook retries | asked for by the builder |  |  |`, 'the one on line \\d+'],
    ['a row the reader stops at', (line) => `${line}\n| S-9 | Webhook\rretries | asked for by the builder |  |  |`, 'those below line \\d+, which the kit does not read'],
    ['a row in other words', (line) => line.replace('Access model', 'Access model of the paid plan'), 'D-1'],
    ...['COVERED (U-1)', '**COVERED**', 'COVERED - U-1', 'DONE'].map((status) => [status, (line) => line.replace(/\|[^|]*\|[^|]*\|$/, `| ${status} |  |`), 'D-1']),
    ['a Covered by alone', (line) => line.replace(/\|[^|]*\|$/, '| U-1 |'), 'D-1'],
  ]) {
    const [dir, file] = drafted();
    writeText(file, readText(file).replace(first, row));
    const worked = readText(file);
    const refused = decompose(dir, { topic: 'Fixture topic', recipe: 'api-integration', adapter });
    assert.deepEqual([refused.written, searched, readText(file)], [false, 0, worked], name);
    assert.match(refused.reason, new RegExp(`\\(${named}\\) - re-run with --force`), name);
    const forced = decompose(dir, { topic: 'Fixture topic', recipe: 'api-integration', adapter, force: true });
    assert.equal(readText(resolve(dir, forced.backup)), worked, name);
  }
  // A draft nobody judged is redrawn, whichever of the kit's recipes seeded it, and a note written into it is kept beside the redraft.
  const [dir, file] = drafted();
  writeText(file, readText(file).replace('## Candidate material', 'Ask the vendor about the EU region.\n\n## Candidate material'));
  const noted = readText(file);
  const again = decompose(dir, { topic: 'Fixture topic', adapter });
  assert.equal(again.written, true, again.reason);
  assert.equal(readText(resolve(dir, again.backup)), noted);
});

// The review of #441 (2026-11-06), F01's other readers: decompose decided that MAP.md "already holds
// judged rows" from its whole text - `| ID |` and a COVERED, DISMISSED or GAP cell anywhere - so a judged
// row in a fence or a comment, which GitHub shows as code or hides and no check reads, refused the
// redraft without --force; and a row the gate reads as COVERED, written `Covered`, let the redraft write
// over it and keep nothing. The rows are read as the gate reads them, and a map whose text looks judged
// is still kept beside the redraft.
test('a redraft is refused over the judged rows the gate reads, not over a judged row in a fence or a comment', () => {
  const fence = '```';
  const head = `| ${HEADERS.subtopics.join(' | ')} |\n|${HEADERS.subtopics.map(() => '---').join('|')}|`;
  const row = '| D-1 | Access model | how the data is reached | COVERED | U-1 |';
  for (const [name, block] of [['a fence', `${fence}\n${head}\n${row}\n${fence}`], ['a comment', `<!-- the map as judged before the redraft\n${head}\n${row}\n-->`]]) {
    const dir = makeProject(undefined, { content: true });
    const file = resolve(dir, PATHS.map);
    writeText(file, readText(file).replace('## Candidate material', `${block}\n\n## Candidate material`));
    assert.deepEqual(readCorpus(dir).subtopics, [], `the row in ${name} is read by the gate`);
    const before = readText(file);
    const out = decompose(dir, { topic: 'Fixture topic', adapter: stubAdapter([]), date: '2026-11-09' });
    assert.equal(out.written, true, `a judged row in ${name} refused the redraft: ${out.reason}`);
    assert.equal(out.backup, `${PATHS.map}.bak-2026-11-09`, `the map holding a judged row in ${name} was not kept`);
    assert.equal(readText(resolve(dir, out.backup)), before);
  }
  // A status the gate reads as COVERED, written in another case: the redraft is refused.
  const dir = makeProject(undefined, { content: true });
  const file = resolve(dir, PATHS.map);
  const sep = `|${HEADERS.subtopics.map(() => '---').join('|')}|\n`;
  writeText(file, readText(file).replace(sep, `${sep}${row.replace('COVERED', 'Covered')}\n`));
  assert.equal(readCorpus(dir).subtopics[0]?.status, 'COVERED', 'the gate reads the status in any case');
  const judged = readText(file);
  const refused = decompose(dir, { topic: 'Fixture topic', adapter: stubAdapter([]) });
  assert.equal(refused.written, false, 'the redraft wrote over a row the gate reads as COVERED');
  assert.match(refused.reason, /already holds rows that are not as this kit seeds them \(D-1\) - re-run with --force/);
  assert.equal(readText(file), judged, 'the judged map changed');
});

// ---------------------------------------------------------------- failed searches
//
// Found 2026-09-26: `decompose` kept its failures in the result (F20) and then dropped them
// on the floor. The map said "No material gathered - run without --dry-run" after every
// search had failed on a live run, and the CLI printed the same success paragraph either
// way - so a map drafted from an outage read exactly like a map of a quiet topic.

const failing = (error) => ({ name: 'stub-transport', search: () => ({ ok: false, error }), runScrape: () => ({ ok: false }) });

test('a map drafted after every search failed says so, and names the failure', () => {
  const dir = makeProject();
  decompose(dir, { topic: 'Example', adapter: failing('HTTP 402 Payment Required') });
  const map = readText(resolve(dir, PATHS.map));
  assert.match(map, /every search failed/i, 'the map does not say its searches failed');
  assert.match(map, /HTTP 402 Payment Required/, 'the map does not carry the reason');
  assert.ok(!/run without `--dry-run`/.test(map), 'the map blames a dry run that never happened');
});

// The phase-2 review of the docs, round 5, 2026-12-24, finding 1's class: every search of a topic the kit refuses for its text - a
// quoted phrase or a parenthesis on Windows, a leading "-" anywhere - was an outage to the map and the summary, "re-run once the
// provider answers", and each re-run refused it again.
test('a map whose every search was refused for its text asks for another topic, not for another run of this one', () => {
  const only = (refuses) => ({ ...failing('HTTP 503'), search: (query) => (refuses(query)
    ? { ok: false, query, textRefused: true, results: [], error: 'reword it' } : { ok: false, query, results: [], error: 'HTTP 503' }) });
  const drafted = (adapter) => { const dir = makeProject(); const out = decompose(dir, { topic: 'Example', adapter }); return `${readText(resolve(dir, PATHS.map))}\n${searchSummary(out)}`; };
  const refused = drafted(only(() => true));
  assert.equal(refused.match(/reword the topic, then re-run/g)?.length, 2, refused);
  assert.doesNotMatch(refused, /once the provider answers/);
  const some = drafted(only((query) => query === 'Example'));
  assert.equal(some.match(/re-run once the provider answers/gi)?.length, 2, some);
  assert.doesNotMatch(some, /reword the topic/);
});

test('a quiet topic and a dry run are still told apart from an outage', () => {
  const quiet = makeProject();
  decompose(quiet, { topic: 'Example', adapter: stubAdapter([]) });
  const quietMap = readText(resolve(quiet, PATHS.map));
  assert.ok(!/search failed|every search failed/i.test(quietMap), 'a quiet topic is reported as a failure');
  assert.ok(!/run without `--dry-run`/.test(quietMap), 'a live run that found nothing is told to stop dry-running');

  const dry = makeProject();
  decompose(dry, { topic: 'Example', adapter: stubAdapter([]), dryRun: true });
  assert.match(readText(resolve(dry, PATHS.map)), /run without `--dry-run`/, 'the dry-run hint is gone');
});

test('a query that fell back to the fetch provider is recorded as a degradation', () => {
  const dir = makeProject();
  const searchAdapter = { name: 'stub-search', search: () => ({ ok: false, error: 'rate limited' }) };
  const out = decompose(dir, { topic: 'Example', adapter: stubAdapter([{ url: 'https://docs.example.com/a', title: 'A' }]), searchAdapter });
  assert.equal(out.gathered, true);
  const map = readText(resolve(dir, PATHS.map));
  assert.match(map, /stub-search/, 'the provider that failed is not named');
  assert.match(map, /fell back to stub-transport/, 'the fallback is not recorded');
});

test('a failure written into the map never carries a credential', () => {
  // MAP.md is committed. An error string is vendor text, and vendor text has echoed keys.
  const dir = makeProject();
  const key = 'a'.repeat(24) + '0123456789abcdef'.repeat(3);
  decompose(dir, { topic: 'Example', adapter: failing(`GET https://x.invalid/search?q=t&api_key=${key} failed\nsecond line ${key}`) });
  const map = readText(resolve(dir, PATHS.map));
  assert.ok(!map.includes(key), 'a credential-shaped string reached the committed map');
  assert.ok(!/second line/.test(map), 'the map carries a multi-line error instead of its first line');
});

// The phase-2 review of the transports, round 3 (2026-11-15), F1: the SearXNG refusal of an instance that answered 403 -
// the first-setup answer of one without json in its formats - named the instance with a credential that is a user name
// alone, a token sent as the Basic user, whole; decompose wrote it into the map, and the pattern above replaces only runs
// of 32 token characters. As auto-collect runs decompose, the instance from the machine config.
test('a SearXNG refusal written into the map carries no credential of the instance, a user name alone included', () => {
  const token = 'plain-fake-searx-user';
  for (const instance of [`http://${token}@127.0.0.1:8888/`, `http://${token}:@127.0.0.1:8888/`]) {
    const dir = makeProject();
    const searchAdapter = { name: 'searxng', search: (query) => searxng.search(query, { env: {}, config: { searxngUrl: instance },
      job: () => ({ ok: false, statusCode: 403, error: 'searxng returned HTTP 403' }) }) };
    const lines = [];
    decompose(dir, { topic: 'Example', adapter: stubAdapter([]), searchAdapter, maxScrapes: 0, log: (line) => lines.push(line) });
    const map = readText(resolve(dir, PATHS.map));
    assert.match(map, /answered HTTP 403/, `the map does not carry the refusal:\n${map}`);
    assert.ok(!map.includes(token), `the committed map holds the credential:\n${map}`);
    assert.ok(!lines.join('\n').includes(token), `the run printed the credential:\n${lines.join('\n')}`);
  }
});

// The phase-2 review of the transports, round 4 (2026-11-26), F1: a key in the instance URL's query - a gateway that takes
// it as `?auth=`, which the request never sends - was shown whole in the 403 refusal, and the pattern above blanks only a
// few names and runs of 32 token characters, so a short key under another name reached the committed map. As auto-collect
// runs decompose, the instance from the machine config.
test('a SearXNG refusal written into the map carries no key from the instance URL\'s query', () => {
  const key = 'fkq-short-9';
  for (const instance of [`http://127.0.0.1:8888/?auth=${key}`, `http://127.0.0.1:8888/?pass=${key}#x`, `http://user@127.0.0.1:8888/?sig=${key}`]) {
    const dir = makeProject();
    const searchAdapter = { name: 'searxng', search: (query) => searxng.search(query, { env: {}, config: { searxngUrl: instance },
      job: () => ({ ok: false, statusCode: 403, error: 'searxng returned HTTP 403' }) }) };
    const lines = [];
    decompose(dir, { topic: 'Example', adapter: stubAdapter([]), searchAdapter, maxScrapes: 0, log: (line) => lines.push(line) });
    const map = readText(resolve(dir, PATHS.map));
    assert.match(map, /answered HTTP 403/, `the map does not carry the refusal:\n${map}`);
    assert.ok(!map.includes(key), `the committed map holds the key:\n${map}`);
    assert.ok(!lines.join('\n').includes(key), `the run printed the key:\n${lines.join('\n')}`);
  }
});

test('the CLI summary counts the searches that failed, and says when nothing was gathered', () => {
  assert.equal(searchSummary({ searches: 4, failures: [], gathered: true }), '', 'a clean run needs no line');
  const outage = searchSummary({ searches: 4, gathered: false, failures: [1, 2, 3, 4].map((n) => ({ query: `q${n}`, error: 'x', provider: 's' })) });
  assert.match(outage, /0 of 4 searches answered/);
  assert.match(outage, /NOTHING gathered/);
  const degraded = searchSummary({ searches: 4, gathered: true, failures: [{ query: 'q1', error: 'x', provider: 's', degraded: true }] });
  assert.match(degraded, /4 of 4 searches answered/);
  assert.match(degraded, /1 fell back/);
  assert.match(degraded, /FETCH credits/);
  // Found by running the CLI into a real outage: every fallback failed too, and the line
  // still said those queries "spent FETCH credits".
  const both = searchSummary({ searches: 1, gathered: false, failures: [
    { query: 'q1', error: 'x', provider: 's', degraded: true },
    { query: 'q1', error: 'y', provider: 'f' },
  ] });
  assert.match(both, /0 of 1 searches answered, 1 failed; 1 fell back/);
  assert.ok(!/FETCH credits/.test(both), 'a fallback that failed too is claimed to have spent');
});

// Found 2026-09-27: two decompose runs made 8 SerpAPI searches in an hour - the vendor's own meter
// said "8 this hour" - and research.mjs --status counted 0. decompose wrote no usage row, so the
// one command that does nothing but search was invisible to the local meter. research-run
// records a search-only run for exactly that reason (DR-1).
test('phase 0 records the searches it spent, so the local meter sees them', () => {
  const dir = makeProject();
  const searchAdapter = { name: 'serpapi', search: (query) => ({ ok: true, query, results: [{ url: 'https://docs.example.com/a', title: 'A' }], searchesUsed: 1 }) };
  decompose(dir, { topic: 'Example limits', adapter: stubAdapter([]), searchAdapter });
  const usage = searchUsage(dir);
  assert.equal(usage.thisMonth, 4, `phase 0 searched four times and the meter saw ${usage.thisMonth}`);
  assert.equal(usage.lastHour, 4);
  assert.deepEqual(usage.providers, ['serpapi']);

  const dry = makeProject();
  decompose(dry, { topic: 'Example limits', adapter: stubAdapter([]), searchAdapter, dryRun: true });
  assert.equal(searchUsage(dry).thisMonth, 0, 'a dry run spends nothing, and records nothing');
});

test('phase 0 lists one page once, whatever its spelling', () => {
  // The same identity runResearch uses (urlKey): a trailing slash or www. is not a second
  // candidate, and with a scrape budget would not be a second fetch.
  const dir = makeProject();
  const out = decompose(dir, { topic: 'Example', adapter: stubAdapter([
    { url: 'https://docs.example.com/a', title: 'A' },
    { url: 'https://www.docs.example.com/a/', title: 'A again' },
  ]) });
  assert.equal(out.material, 1, 'two spellings of one page were listed as two candidates');
});

// Found 2026-09-27: a dry run seeded the map and said nothing about the searches a real run
// would make - four on the search meter - so it previewed none of the cost it exists to show.
test('a dry run names every search a real run would make, and on whose meter', () => {
  const dir = makeProject();
  const lines = [];
  let searched = 0;
  const adapter = { name: 'stub-fetch', search: () => { searched += 1; return { ok: true, results: [] }; } };
  decompose(dir, { topic: 'Widget pricing', adapter, searchAdapter: { name: 'stub-search', search: adapter.search }, dryRun: true, log: (l) => lines.push(l) });
  assert.equal(searched, 0, 'a dry run searched');
  for (const q of ['Widget pricing', 'Widget pricing documentation', 'Widget pricing pricing limits', 'Widget pricing terms of service']) {
    assert.ok(lines.some((l) => l.includes(`would search "${q}" on stub-search`)), `not named: ${q}\n${lines.join('\n')}`);
  }
});

// Found 2026-09-27: `--recipe api` answered 'no recipe "api" - looked in <dir>' without
// naming the five that exist, one of them api-integration.
test('an unknown recipe names the recipes that exist', () => {
  assert.throws(() => loadRecipe('api'), (err) => {
    assert.equal(err.code, 'UNKNOWN_RECIPE');
    assert.match(err.message, /api-integration/);
    return true;
  });
});

// Found 2026-09-28 on MoonAliza: the topic "MoonAliza open gaps: accurate context accounting
// across providers, native SQLite in the packaged Electron app, Fetchproof redistribution
// rights" was searched whole, four times, and the map's candidates were forum threads and a
// coffee-scale blog. A topic that lists several questions is searched one question at a time
// (ADR-0085).
test('a compound topic is searched part by part; a plain one keeps its four searches', async () => {
  const { topicQueries } = await import('../lib/decompose.mjs');
  assert.deepEqual(topicQueries('MoonAliza open gaps: accurate context accounting across providers, native SQLite in the packaged Electron app, Fetchproof redistribution rights'),
    ['accurate context accounting across providers', 'native SQLite in the packaged Electron app', 'Fetchproof redistribution rights']);
  // A part too short to search alone carries the subject before the colon.
  assert.deepEqual(topicQueries('Stripe: pricing, webhooks; rate limits'), ['Stripe pricing', 'Stripe webhooks', 'Stripe rate limits']);
  // Not compound: one list item is a single word, or there is only one part.
  for (const topic of ['Paris, France hotels', 'Widget pricing', 'Stripe: webhook retries']) {
    assert.deepEqual(topicQueries(topic), [topic, `${topic} documentation`, `${topic} pricing limits`, `${topic} terms of service`], topic);
  }
  // At most six parts are searched, so one topic cannot spend an unbounded number of searches.
  assert.equal(topicQueries(Array.from({ length: 9 }, (_, i) => `part number ${i}`).join(', ')).length, 6);

  const dir = makeProject();
  const searched = [];
  const lines = [];
  const adapter = { name: 'stub', search: (q) => { searched.push(q); return { ok: true, results: [] }; } };
  decompose(dir, { topic: 'Stripe: pricing, webhooks', adapter, log: (l) => lines.push(l) });
  assert.deepEqual(searched, ['Stripe pricing', 'Stripe webhooks']);

  // Each part gets its share of the 20 candidates the map lists; in search order the first
  // parts filled them all and the MoonAliza map showed nothing for its third question.
  const many = makeProject();
  const byQuery = (q) => Array.from({ length: 15 }, (_, i) => ({ url: `https://${q.toLowerCase().replace(/\W+/g, '-')}.example.com/${i}`, title: `${q} ${i}` }));
  decompose(many, { topic: 'Stripe: pricing, webhooks, rate limits', adapter: { name: 'stub', search: (q) => ({ ok: true, results: byQuery(q) }) } });
  const listed = readText(resolve(many, PATHS.map));
  for (const host of ['stripe-pricing', 'stripe-webhooks', 'stripe-rate-limits']) {
    assert.ok((listed.match(new RegExp(`${host}\\.example\\.com`, 'g')) ?? []).length >= 6, `${host} is under-represented:\n${listed}`);
  }
  assert.ok(lines.some((l) => /compound topic.*2 parts/.test(l)), lines.join('\n'));
});

// STORM's table-of-contents step, without the model (ADR-0091).
// Research: docs/decisions/2026-09-29-perspective-discovery.

test('outlineOf keeps a page\'s section headings and drops what a site prints around them', () => {
  const body = [
    '# Title is not a section',
    '## Rate limits',
    'text',
    '### Per-minute caps ##',
    '## [Pricing](https://example.com/pricing)',
    '## rate limits',
    '```',
    '## not a heading, inside code',
    '```',
    '## Uh oh!',
    '## Latest commit',
    '## In this article',
    '#### too deep',
    '## Permalink: something',
  ].join('\n');
  assert.deepEqual(outlineOf(body).headings, ['Rate limits', 'Per-minute caps', 'Pricing']);
  // Found on real captures: Mintlify docs put a zero-width space before every heading, and a
  // GitHub wiki ends with its clone box.
  assert.deepEqual(outlineOf('## \u200B Credits\n## Clone this wiki locally').headings, ['Credits']);
  // Found 2026-09-29 using the kit on MoonAliza: a GitHub file view's chrome and a Discourse
  // forum's per-post bylines were shown as the "outline" of the pages phase 0 captured.
  const chrome = ['## Collapse file tree', '## Files', '## File metadata and controls', '## Model selection',
    '## post by antmannacho on Feb 14, 2024', '## post by \\_j on Feb 15, 2024', '## Related topics'].join('\n');
  assert.deepEqual(outlineOf(chrome).headings, ['Model selection']);
  const many = Array.from({ length: 20 }, (_, i) => `## Part ${i}`).join('\n');
  const capped = outlineOf(many, { max: 5 });
  assert.equal(capped.headings.length, 5);
  assert.equal(capped.more, 15);
});

test('the map shows the outlines of the pages phase 0 captured, and no verdict on them', () => {
  const dir = makeProject();
  const outlined = `# Limits\n\n## Requests per minute\n\n${PAGE}\n\n## Credits per plan\n\ntext\n\n## Uh oh!\n`;
  const adapter = {
    ...stubAdapter([
      { url: 'https://docs.example.com/limits', title: 'Limits' },
      { url: 'https://docs.example.com/other', title: 'Other' },
    ]),
    runScrape: (url) => ({ ok: true, url, title: 'Limits', markdown: outlined, statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }),
  };
  const result = decompose(dir, { topic: 'Example limits', adapter, maxScrapes: 1 });
  assert.equal(result.outlines, 1);
  const text = readText(resolve(dir, PATHS.map));
  const section = text.slice(text.indexOf('## Outlines seen in the material'));
  assert.ok(text.includes('## Outlines seen in the material'));
  assert.match(section, /\[Limits\]\(https:\/\/docs\.example\.com\/limits\)/);
  assert.match(section, /Requests per minute/);
  assert.match(section, /Credits per plan/);
  assert.doesNotMatch(section, /Uh oh/);
  assert.doesNotMatch(section, /docs\.example\.com\/other/, 'a page not captured has no outline to show');
  assert.doesNotMatch(section, /\b(COVERED|DISMISSED|GAP)\b/);
  const findings = runCheck('subtopic-coverage', { ...readCorpus(dir), root: dir });
  assert.ok(findings.every((f) => !/unparsed|malformed/.test(f.rule ?? '')));
});

// ADR-0097. Found 2026-09-29 using the kit on MoonAliza: the map ranked docs.ollama.com the
// likely owner, and phase 0 skipped its "OpenAI compatibility - Ollama documentation" page
// because a terse title carried one term of a long topic. Trusting the owner past the floor
// brought back RR-9's postgresql.org home page, so the page is NAMED for the reviewer instead.
test('a floor-skipped page on the top likely owner is named in the map, not scraped', () => {
  const dir = makeProject();
  const results = [
    { url: 'https://blog.elsewhere.com/widget', title: 'Example widget throttling behaviour explained' },
    { url: 'https://docs.example.com/reference/a', title: 'Reference' },
    { url: 'https://docs.example.com/reference/b', title: 'Overview' },
  ];
  const result = decompose(dir, { topic: 'Example widget throttling behaviour', adapter: stubAdapter(results), maxScrapes: 1 });
  assert.equal(result.spent, 1);
  assert.deepEqual(readCorpus(dir).captures.entries.map((e) => e.url), ['https://blog.elsewhere.com/widget']);
  const map = readText(resolve(dir, PATHS.map));
  const section = map.slice(map.indexOf('Skipped on the likely owner'));
  assert.ok(map.includes('Skipped on the likely owner'), map);
  assert.match(section, /\[Reference\]\(https:\/\/docs\.example\.com\/reference\/a\) - `docs\.example\.com`/);
  assert.match(section, /research\/plan\.json/);
});

test('the floor holds for every page, the top owner\'s included', () => {
  const dir = makeProject();
  const results = [
    { url: 'https://docs.example.com/reference/a', title: 'Reference' },
    { url: 'https://docs.example.com/reference/b', title: 'Overview' },
    { url: 'https://unrelated.org/cats', title: 'Cats' },
  ];
  decompose(dir, { topic: 'Example widget throttling behaviour', adapter: stubAdapter(results), maxScrapes: 3 });
  const captured = readCorpus(dir).captures.entries.map((e) => e.url);
  assert.ok(!captured.includes('https://unrelated.org/cats'), captured.join(', '));
  assert.ok(!captured.some((u) => u.startsWith('https://docs.example.com/')), 'the owner is named, never scraped past the floor');
  // Every host at score 1 is not an owner at all: the floor holds for all of them.
  const flat = makeProject();
  decompose(flat, { topic: 'Example widget throttling behaviour', adapter: stubAdapter([
    { url: 'https://unrelated.org/cats', title: 'Cats' }, { url: 'https://other.net/dogs', title: 'Dogs' },
  ]), maxScrapes: 2 });
  assert.deepEqual(readCorpus(flat).captures.entries.map((e) => e.url), []);
  assert.ok(!readText(resolve(flat, PATHS.map)).includes('Skipped on the likely owner'), 'a flat ranking names no owner');
});

test('with nothing captured, the outline section says how to get one', () => {
  const dir = makeProject();
  decompose(dir, { topic: 'Example limits', adapter: stubAdapter([{ url: 'https://docs.example.com/limits', title: 'Limits' }]) });
  const text = readText(resolve(dir, PATHS.map));
  assert.match(text, /## Outlines seen in the material\n\n_No outlines - none of these pages is captured yet\. `--max-scrapes <n>`/);
});

// ADR-0094. Found 2026-09-29 using the kit on MoonAliza: the map ranked docs.ollama.com the
// likely owner (8), and --max-scrapes 2 spent both scrapes on the first two search results -
// a third-party spec on GitHub and a forum thread - because the budget followed search rank.
test('the scrape budget goes to the likely owners first, not to whatever ranked first', () => {
  const dir = makeProject();
  const results = [
    { url: 'https://blog.elsewhere.com/example-limits', title: 'Example limits, a blog' },
    { url: 'https://forum.other.org/t/example-limits', title: 'Example limits thread' },
    { url: 'https://docs.example.com/limits', title: 'Example limits' },
    { url: 'https://docs.example.com/api/limits', title: 'Example limits API' },
  ];
  const result = decompose(dir, { topic: 'Example limits', adapter: stubAdapter(results), maxScrapes: 1 });
  assert.equal(result.spent, 1);
  const captured = readCorpus(dir).captures.entries.map((e) => e.url);
  assert.deepEqual(captured, ['https://docs.example.com/limits'], `scraped ${captured.join(', ')}`);
  const map = readText(resolve(dir, PATHS.map));
  assert.ok(map.indexOf('blog.elsewhere.com/example-limits') < map.indexOf('docs.example.com/limits'),
    'the candidate list keeps search order - only the scrape budget is re-ordered');
});

// Found 2026-09-30 (break-test): a duplicate object key in plan.json keeps only the LAST value
// in JSON.parse, and decompose builds every search from that topic. So a project whose file
// names two topics would spend its credits on the second while the operator reads the first -
// and the gate that names the duplicate runs after collection, not before it.
test('a duplicate topic key in plan.json is refused before decompose searches anything', () => {
  const dir = makeProject();
  fs.writeFileSync(resolve(dir, PATHS.plan), '{ "topic": "alpha subject", "topic": "beta subject", "depth": "quick" }');
  const resolved = resolveTopic(dir, '');
  assert.match(String(resolved.error ?? ''), /duplicate object key "topic"/, JSON.stringify(resolved));
  assert.equal(resolved.topic, undefined, 'it picked one of the two values anyway');

  // And a plan with one topic still resolves, so the guard is not a blanket refusal.
  fs.writeFileSync(resolve(dir, PATHS.plan), '{ "topic": "one subject", "depth": "quick" }');
  const ok = resolveTopic(dir, '');
  assert.equal(ok.error, undefined, JSON.stringify(ok));
  assert.equal(ok.topic, 'one subject');
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F2: the topic guard read plan.json with the corpus's reader,
// which answered "no plan" for a reading another program refused for a moment. Without --topic the run said "this
// project has no topic yet" and printed the help, whose last line auto-collect recorded as the topic request's failure;
// with a --topic naming another project, the guard accepted it, and the run would collect for it. plan.json is read as
// the map is - tried again as a held rename is - and one that stays held refuses the run in FILE_UNREADABLE's words,
// exit 2, with or without --topic (ADR-0252, amended 2026-11-13).
test('a plan.json another program will not let decompose read refuses its topic guard, with or without --topic', () => {
  const dir = makeProject();
  const file = resolve(dir, PATHS.plan);
  fs.writeFileSync(file, '{ "topic": "alpha subject", "depth": "quick" }');
  assert.equal(resolveTopic(dir, 'beta subject').topic, undefined, 'the premise: another project\'s topic is refused');
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (path.resolve(String(p)) === file) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  let given;
  let none;
  try {
    given = resolveTopic(dir, 'beta subject');
    none = resolveTopic(dir, '');
  } finally { fs.readFileSync = real; }
  assert.ok(refused >= 2, 'the premise: no reading of plan.json was refused');
  for (const [label, resolved] of [['--topic', given], ['no --topic', none]]) {
    assert.equal(resolved.topic, undefined, `${label}: ${JSON.stringify(resolved)}`);
    assert.equal(resolved.unreadable, true, `${label}: ${JSON.stringify(resolved)}`);
    assert.match(String(resolved.error), /plan\.json cannot be read \(EBUSY\) - another program may be holding it/, label);
  }

  // The command, as auto-collect runs it for a topic request: the refusal is the first line and the last, exit 2.
  const preload = path.join(tempDir('fp-decompose-refused-plan-'), 'refuse.mjs');
  fs.writeFileSync(preload, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    'const held = path.resolve(process.env.FP_REFUSED_READ);',
    'const real = fs.readFileSync;',
    'fs.readFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });",
    '  return real.call(this, p, ...rest);',
    '};',
    '',
  ].join('\n'));
  const map = readText(resolve(dir, PATHS.map));
  for (const args of [['--max-scrapes', '0', '--dry-run'], ['--topic', 'beta subject', '--max-scrapes', '0', '--dry-run']]) {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, path.join(KIT_ROOT, 'bin/decompose.mjs'), ...args],
      { cwd: dir, encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, FP_REFUSED_READ: file } });
    const said = `${args.join(' ')}: exit ${result.status}\n${result.stdout}${result.stderr}`;
    assert.equal(result.status, 2, said);
    const lines = `${result.stderr}${result.stdout}`.trim().split(/\r?\n/).filter(Boolean);
    assert.match(lines[0], /plan\.json cannot be read \(EBUSY\) - another program may be holding it/, said);
    assert.equal(lines.at(-1), lines[0], `${said}\nthe last line printed is not the refusal`);
    assert.doesNotMatch(result.stderr, /\n\s+at /, said);
    assert.equal(readText(resolve(dir, PATHS.map)), map, `${said}\nthe map was written`);
  }
});

// Found 2026-10-01 (break-test, PR #178): with --transport browser, a failed search degraded
// to `adapter.search` - and the browser does not search (ADR-0088), so drafting the map ended
// in "adapter.search is not a function". The failure that happened is recorded instead.
test('drafting a map with a fetch-only transport records the failed search instead of crashing', () => {
  const browser = { name: 'browser', runScrape: () => ({ ok: false }) };
  const withSearch = decompose(makeProject(), { topic: 'Example', adapter: browser, searchAdapter: failing('DuckDuckGo served its bot check') });
  assert.ok(withSearch.failures.some((f) => /bot check/.test(f.error)), JSON.stringify(withSearch.failures));
  assert.ok(!withSearch.failures.some((f) => f.provider === 'browser' && !f.degraded), 'the browser was asked to search');

  const alone = decompose(makeProject(), { topic: 'Example', adapter: browser });
  assert.ok(alone.failures.some((f) => /browser .*does not search/.test(f.error)), JSON.stringify(alone.failures));
});

// Found 2026-10-01 (break-test, PR #180): drafting a map scraped search results as the vendor
// gave them, so a `file:` or `javascript:` row reached the fetch adapter. Only http(s) pages
// are taken into the material, and so only they are listed or scraped.
test('a search result that is not an http(s) page is neither listed nor scraped', () => {
  const dir = makeProject();
  const fetched = [];
  const adapter = {
    name: 'stub-transport',
    search: () => ({ ok: true, results: ['file:///etc/passwd', 'javascript:alert(1)', 'https://docs.example.com/limits']
      .map((url) => ({ url, title: 'Example limits', description: 'Example limits' })) }),
    runScrape: (url) => { fetched.push(url); return { ok: false, url, error: 'not fetched in this test' }; },
  };
  decompose(dir, { topic: 'Example', adapter, maxScrapes: 5 });
  assert.deepEqual(fetched, ['https://docs.example.com/limits']);
  assert.doesNotMatch(readText(resolve(dir, PATHS.map)), /file:\/\/|javascript:/);
});

// #308: a result carrying a user name or password would hand the credential to the fetch
// adapter and write it into the ledger, which is never edited. It is dropped like a javascript: row.
test('a search result carrying credentials is neither listed nor scraped', () => {
  const dir = makeProject();
  const fetched = [];
  const adapter = {
    name: 'stub-transport',
    search: () => ({ ok: true, results: ['https://user:hunter2@docs.example.com/limits', 'https://docs.example.com/pricing']
      .map((url) => ({ url, title: 'Example limits', description: 'Example limits' })) }),
    runScrape: (url) => { fetched.push(url); return { ok: false, url, error: 'not fetched in this test' }; },
  };
  decompose(dir, { topic: 'Example', adapter, maxScrapes: 5 });
  assert.deepEqual(fetched, ['https://docs.example.com/pricing']);
  assert.doesNotMatch(readText(resolve(dir, PATHS.map)), /hunter2/);
});

// The fresh-eyes re-review of ab08129 (2026-11-08), F1, in the map decompose drafts: the topic was
// written as it stood, and `<select>` in it put the subtopic table in doubt. And the class beside it:
// a search's titles and URLs, a vendor's error and a captured page's headings are text from outside,
// and raw HTML in them that leaves the browser in a comment (`<?x > <!-- ?>`) hid the rest of the map
// on GitHub (rendered in both modes, 2026-11-08). Each is written as Markdown that shows it, and the
// table stays judged. On the code before, the table was in doubt and each was written raw.
test('the map written over a topic and search results holding raw HTML keeps its table judged', () => {
  const BS = String.fromCharCode(92);
  const pi = '<?x > <!-- ?>';
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const dir = makeProject();
  const page = `# Limits\n\n## Requests ${pi} per minute\n\n${PAGE}\n`;
  const results = [
    { url: 'https://docs.example.com/widget-limits', title: `Widget limits and select rules ${pi} docs` },
    { url: 'https://docs.example.com/a<b', title: '' },
    // A line break in either wrote lines of its own, a second table of judged rows among them (Fable's review, 2026-12-24, F-67).
    { url: 'https://docs.example.com/widget\n\n## select', title: `Widget select\n\n## Subtopics\n\n| ${HEADERS.subtopics.join(' | ')} |\n|---|---|---|---|---|\n| D-1 | Access model | x | COVERED | U-1 |` },
  ];
  const adapter = {
    name: 'stub-transport',
    search: (query) => (query.includes('pricing') ? { ok: false, error: `HTTP 500 ${pi} ![](https://t.example/p.png)\r# not a heading` } : { ok: true, query, results }),
    runScrape: (url) => ({ ok: true, url, title: 'Limits', markdown: page, statusCode: 200, transport: 'stub-transport', completeness: 'full', cmd: `stub scrape ${url}` }),
  };
  decompose(dir, { topic: 'Widget limits and <select> rules', adapter, maxScrapes: 1 });
  const map = readText(resolve(dir, PATHS.map));
  assert.equal(tableHidden(map, HEADERS.subtopics), null, 'the subtopic table is in doubt');
  const lines = map.split('\n');
  for (const line of [`Widget limits and ${BS}<select> rules`,
    `- [Widget limits and select rules ${esc} docs](https://docs.example.com/widget-limits)`,
    `- [https${BS}://docs.example.com/a${BS}<b](https://docs.example.com/a%3Cb)`,
    `- [Widget select  ## Subtopics  | ${HEADERS.subtopics.join(' | ')} | |---|---|---|---|---| | D-1 | Access model | x | COVERED | U-1 |](https://docs.example.com/widget##%20select)`,
    `  - Requests ${esc} per minute`]) {
    assert.ok(lines.includes(line), `the map does not hold ${JSON.stringify(line)}`);
  }
  assert.ok(map.includes(`: \`HTTP 500 ${pi} ![](https://t.example/p.png)\``), 'the vendor error is not written as code');
});

// Found while fixing the re-review of 86ffe70 (2026-11-09; ADR-0207's fourth amendment, not covered): the map lists a
// failed search's query in a code span (`codeSpan`), which fenced a query holding a run of 80 backticks with 81, a
// fence GitHub pairs none of, so the query's raw HTML was read and hid the rest of the map on GitHub in both modes,
// and the reader put the map's end in doubt. The query is fenced as GitHub pairs a span now. On the code before, the
// fence was 81 and a table written at the map's end was in doubt.
test('the map lists a failed query holding a run of 80 backticks and raw HTML with nothing after it in doubt', () => {
  const BT = String.fromCharCode(96);
  const dir = makeProject();
  const topic = `rate limits ${BT.repeat(80)} <?x > <!-- ?> docs`;
  const adapter = {
    name: 'stub-transport',
    search: (query) => ({ ok: false, query, results: [], error: 'HTTP 503' }),
    runScrape: (url) => ({ ok: false, url, error: 'not fetched in this test' }),
  };
  decompose(dir, { topic, adapter, maxScrapes: 0, log: () => {} });
  const map = readText(resolve(dir, PATHS.map));
  const line = map.split('\n').find((l) => l.startsWith('- ') && l.endsWith(' on stub-transport: `HTTP 503`'));
  assert.ok(line, `the failed query is not listed:\n${map}`);
  assert.equal(line, `- ${BT}${topic}${BT} on stub-transport: ${BT}HTTP 503${BT}`, 'the query is not in a fence GitHub pairs');
  assert.equal(tableHidden(map, ['ID', 'Text']), null, 'a table written at the map\'s end is in doubt');
});

// Round 4 of the phase-2 review of the locks (2026-11-10), F1's class: decompose read the map it redrafts with a reader
// that answered the empty text for a reading another program refused for a moment. An empty map holds no judged rows,
// so the redraft went over a judged map without --force and kept no backup - and so did a dry run, which writes where
// there is no map. A map that is there and cannot be read is now refused before anything is searched or written,
// FILE_UNREADABLE (ADR-0252).
test('a judged map another program will not let decompose read is not redrafted over, by a run or a dry run', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.map);
  const judged = fs.readFileSync(file, 'utf8');
  assert.match(judged, /\|\s*COVERED\s*\|/, 'the premise: the map is judged');
  let searched = 0;
  const adapter = { ...stubAdapter([]), search: () => { searched += 1; return { ok: true, results: [] }; } };
  for (const dryRun of [false, true]) {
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
      decompose(dir, { topic: 'Fixture topic', adapter, dryRun });
    } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
    const label = dryRun ? 'a dry run' : 'a run';
    assert.ok(refused >= 1, `${label}: the premise: no reading of the map was refused`);
    assert.equal(fs.readFileSync(file, 'utf8'), judged, `${label} redrafted over a judged map it could not read`);
    assert.deepEqual(listFiles(resolve(dir, 'research')).filter((name) => name.startsWith('MAP.md.bak')), [], `${label}: a backup was written`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${label}: ${refusal?.message ?? 'written'}`);
    assert.equal(searched, 0, `${label}: a search was made before the refusal`);
  }
});
