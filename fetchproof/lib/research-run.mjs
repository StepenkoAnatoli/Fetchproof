// research-run.mjs - many URLs, one run.
//
// The coordinator: plan / query / url fan-out, discovery, candidate selection, budget
// tiers, cache policy. `collectOne` does the writing; this decides what to ask for.
//
// Every scrape spends a credit, so the budget is a first-class input: a tier caps the
// run, a cache hit is never an attempt, and `--dry-run` spends nothing.

import { PATHS, HEADERS, resolve, readJson, readText, readDocument, today, hostOf, uniq, sleepSync, urlKey, operatorPath, ownPath, leadsOut, isInside } from './core.mjs';
import * as firecrawl from './firecrawl.mjs';
import { readCorpus, cacheDecision, appendJsonLine, parseTable, assertTablesWritable } from './corpus.mjs';
import { assertAppendable } from './provenance.mjs';
import { collectOne, recentlyGone, assertHeadersWritable, DEFAULT_SOURCE_TYPE } from './collect.mjs';
import { creditsPolicy, ranDry } from './credits.mjs';
import { searchSession, searchPatiently, mergeByRank } from './search-session.mjs';
import * as wayback from './witness.mjs';
import { internalBySpelling } from './http-transport.mjs';
import { heldKeys } from './machine.mjs';
import { internalRedirectsSetting, keyIn } from './runtime.mjs';
import { printableLine, printableJson } from './render.mjs';

// The asking of the search providers moved to `search-session.mjs` (ADR-0135); both names
// stay importable from here.
export { mergeByRank, searchPatiently };

/** The budget tiers, in credits of scrape. Tuned for a ~1,000-credit free month. */
export const DEPTH_SCRAPES = Object.freeze({
  probe: 2,
  quick: 4,
  normal: 10,
  deep: 25,
});

export const DEPTHS = Object.freeze(Object.keys(DEPTH_SCRAPES));

/** The most results a search is asked for: Firecrawl's maximum, by its CLI reference (docs/decisions/2026-10-02-firecrawl-cli-1-25). */
export const MOST_RESULTS = 100;

/** The searches one run asks where the plan sets no `maxSearches`, and the most it may set (ADR-0304). */
export const SEARCHES_A_RUN = 20;
export const MOST_SEARCHES = 50;

/**
 * `readPlan(root, file)` - the plan to run, defaulting to the project's own.
 *
 * `file` was missing entirely until 2026-09-20, while `bin/research.mjs --help` had been
 * documenting `--plan <file>` the whole time. The CLI called `readPlan(root)` and threw
 * the filename away, so `--plan probe.json` re-ran the default plan and looked like it
 * had worked. A flag that silently ignores its argument is worse than an absent one: the
 * operator watches a run happen and believes it was theirs.
 */
/**
 * A `prefer` value as a list of entries, whether the plan wrote a list or a string.
 *
 * A string is split on commas and whitespace - the way collect.yml splits its `prefer`
 * input - so "docs.x.com, github.com/actions/upload-artifact" is two entries. Until
 * 2026-09-27 a string was silently lost: dropped at the top level by an Array.isArray
 * guard, and spread into single characters per query, so a plan that plainly stated a
 * preference ranked as if it had none.
 */
export function preferList(value) {
  if (Array.isArray(value)) return value.map((entry) => String(entry ?? '').trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/[\s,]+/).filter(Boolean);
  return [];
}

/**
 * Everything in a parsed plan this kit cannot use, named - or [] when it is sound.
 *
 * readPlan replaces what it cannot use with a default, which suits a reader but not the
 * moment before a run: "depth": "thorough" ran as quick, "maxScrapes": "five" as 10, a
 * query written {"query": ...} was skipped so the run did nothing, and "not a url" and
 * ftp:// were queued for fetching - all in silence (found 2026-09-27).
 *
 * Two fields decide whether a fetched page can count at all, and both were taken on trust
 * until 2026-10-17 (#291): a url `type` outside P, S and L, and a `why` naming an unknown
 * the contract does not declare, were fetched and recorded, and only the gate - after the
 * spend - said the row was unusable. `unknowns` is the contract's ids (`readCorpus(root)
 * .unknowns`); null when there is no contract to judge against, and `why` is not judged.
 * A `why` that names no unknown at all is allowed - an exploratory query - and is said by
 * `planWarnings`, not refused here.
 *
 * A URL carrying a user name or password is refused (#308): the ledger records every URL
 * and command verbatim and is never edited, so a credential pasted from an address bar
 * would stay in the repository's history. The problem names the host, never the secret.
 */
const SOURCE_TYPES = Object.freeze(['P', 'S', 'L']);
// A URL that does not parse is still repeated in its problem; whatever stands between its
// scheme and an `@` is masked first, so a credential in it is not printed either.
const maskUserinfo = (url) => String(url).replace(/^([a-z][a-z0-9+.-]*:[\\/]*)[^\\/?#]*@/i, '$1…@');
/**
 * A `why` the collector wrote for a builder request, `U-n request <id>` (`requests.mjs`, #322),
 * or null. The one reader of that tag: `requests.mjs` finds and replaces its entries with it,
 * and `unknownIds` reads such a `why` by its tag alone - the id is the builder's name and may
 * hold `u-9`, which the scan below read as unknown U-9, so the plan check refused the project's
 * own plan (review of the 2026-10-19 sweep).
 */
export const taggedRequest = (why) => (typeof why === 'string' ? /^(U-\d+) request ([a-z0-9-]+)$/.exec(why) : null);
const unknownIds = (why) => {
  const tag = taggedRequest(why);
  return tag ? [tag[1]] : uniq((String(why ?? '').match(/\bU-\d+\b/gi) ?? []).map((id) => id.toUpperCase()));
};

/**
 * Each place in `file` - a plan or a builder's request, parsed - that holds a key this machine holds, named and never quoted: the run
 * would send it to a provider, a query or an address, and write it into the project, which is committed (`keyIn`; ADR-0306). Judged
 * before any other problem, whose words quote what they find.
 */
export function heldKeyProblems(file, held = heldKeys()) {
  return Object.entries(file).flatMap(([field, value]) => (Array.isArray(value) ? value.map((one, i) => [`${field}[${i}]`, one]) : [[field, value]]))
    .map(([place, value]) => [place, keyIn(JSON.stringify([place, value]), held)]).filter(([, key]) => key)
    .map(([place, key]) => `${keyIn(place, held)?.shown ?? place} holds the value of ${key.name}, a key this machine holds: nothing is sent. Take it out, and revoke that key where it was issued if this file was committed or shared`);
}

export function planProblems(plan, { unknowns = null, held = heldKeys() } = {}) {
  const out = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return ['the plan must be a JSON object'];
  const keyed = heldKeyProblems(plan, held);
  if (keyed.length) return keyed;
  if (plan.depth !== undefined && !DEPTHS.includes(plan.depth)) out.push(`depth must be one of ${DEPTHS.join(', ')}, not ${JSON.stringify(plan.depth)}`);
  for (const [key, min, max] of [['refreshDays', 0], ['maxScrapes', 0], ['limit', 1, MOST_RESULTS], ['perQuery', 1], ['maxSearches', 1, MOST_SEARCHES]]) {
    if (plan[key] !== undefined && !(Number.isInteger(plan[key]) && plan[key] >= min && plan[key] <= (max ?? Infinity))) {
      out.push(`${key} must be a whole number ${max ? `from ${min} to ${max}` : `of at least ${min}`}, not ${JSON.stringify(plan[key])}`);
    }
  }
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  const declared = Array.isArray(unknowns) ? new Set(unknowns.map((id) => String(id).toUpperCase())) : null;
  const judgeWhy = (entry, at) => {
    if (!declared || !entry || typeof entry !== 'object') return;
    const missing = unknownIds(entry.why).filter((id) => !declared.has(id));
    if (missing.length) out.push(`${at} is for ${missing.map((id) => `"${id}"`).join(', ')}, which ${PATHS.discovery} does not declare`);
  };
  if (plan.queries !== undefined && !Array.isArray(plan.queries)) out.push('queries must be a list: [{ "q": "..." }]');
  else (plan.queries ?? []).forEach((query, i) => {
    if (!(text(query) || (query && typeof query === 'object' && text(query.q)))) out.push(`queries[${i}] has no "q": ${JSON.stringify(query)}`);
    judgeWhy(query, `queries[${i}]`);
  });
  if (plan.urls !== undefined && !Array.isArray(plan.urls)) out.push('urls must be a list: [{ "url": "https://..." }]');
  else (plan.urls ?? []).forEach((entry, i) => {
    const url = typeof entry === 'string' ? entry : entry?.url;
    if (typeof url !== 'string') { out.push(`urls[${i}] has no "url": ${JSON.stringify(entry)}`); return; }
    let parsed = null;
    try { parsed = new URL(url); } catch { /* not a URL */ }
    // Before the protocol check, whose message repeats the URL: this one must not.
    if (parsed && (parsed.username || parsed.password)) {
      out.push(`urls[${i}] carries credentials (…@${parsed.host}) - the ledger records every URL and command verbatim and is never edited; `
        + 'a page behind a login is a KNOWN-UNKNOWN with a day-one verification step, not a fetch');
    } else if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) out.push(`urls[${i}] is not an http(s) URL: ${maskUserinfo(url)}`);
    // Read as the gate reads a row's type - trimmed, any case - and a blank one is absent:
    // the run types it P, as it always has.
    const type = entry && typeof entry === 'object' ? entry.type : undefined;
    if (type !== undefined && type !== null && String(type).trim() !== '' && !SOURCE_TYPES.includes(String(type).trim().toUpperCase())) {
      out.push(`urls[${i}] has source type ${JSON.stringify(type)} - expected P, S, or L`);
    }
    judgeWhy(entry, `urls[${i}]`);
  });
  return out;
}

/**
 * The unknown ids `research/DISCOVERY.md` declares, as `planProblems` takes them - or null
 * when it declares none (absent, or the scaffold's empty table): nothing to judge a `why`
 * against, and the gate already says the contract is unwritten. Only the contract is read,
 * with the corpus loader's own table parser and id rule; `readCorpus` would read every
 * capture and the ledger first, seconds on a large corpus, on every run and dry run.
 * A contract that is not the project's own file is not read (`leadsOut`, ADR-0270), and declares none here: the run's
 * checks before spending refuse it by name (the phase-2 review of the locks, round 8, 2026-11-15, F3).
 */
export function contractUnknownIds(root) {
  const contract = resolve(root, PATHS.discovery);
  if (leadsOut(root, contract)) return null;
  const ids = parseTable(readText(contract), HEADERS.unknowns).rows
    .map((row) => String(row.ID ?? '').trim())
    .filter((id) => /^U-\d+$/i.test(id));
  return ids.length ? ids : null;
}

/**
 * What a sound plan will do that the operator may not intend - said, never refused (#291).
 *
 * An entry whose `why` names no unknown is allowed, because an exploratory query is; but the
 * row it produces supports no closure, and that is worth one line before anything is spent.
 */
export function planWarnings(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return [];
  const out = [];
  const say = (entry, at) => {
    if (!unknownIds(entry && typeof entry === 'object' ? entry.why : '').length) {
      out.push(`${at} names no unknown - the row will not support any closure`);
    }
  };
  if (Array.isArray(plan.queries)) plan.queries.forEach((query, i) => say(query, `queries[${i}]`));
  if (Array.isArray(plan.urls)) plan.urls.forEach((entry, i) => say(entry, `urls[${i}]`));
  return out;
}

export function readPlan(root, file = '') {
  // A plan named inside the project that is not the project's own file is read as no plan (`leadsOut`, ADR-0270).
  const at = file ? operatorPath(root, file) : resolve(root, PATHS.plan);
  return planFrom(isInside(root, at) && leadsOut(root, at) ? null : readJson(at, null));
}

/**
 * The plan to run from a plan already read and parsed - `readPlan`'s defaults for what it cannot use, the
 * same for null. A caller that has read the plan once runs it from that reading: research.mjs judged the
 * plan's text, then read it twice more, and a reading refused for a moment between them was the default
 * plan, no queries and no urls - refused as empty, or run as nothing and recorded collected (round 4 of the
 * phase-2 review of the locks, 2026-11-10, F2; ADR-0252).
 */
export function planFrom(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return { topic: '', depth: 'quick', refreshDays: 30, limit: 8, perQuery: 3, maxScrapes: 10, maxSearches: SEARCHES_A_RUN, prefer: [], queries: [], urls: [] };
  return {
    topic: plan.topic ?? '',
    depth: DEPTHS.includes(plan.depth) ? plan.depth : 'quick',
    refreshDays: Number.isFinite(plan.refreshDays) ? plan.refreshDays : 30,
    limit: Number.isFinite(plan.limit) ? Math.min(plan.limit, MOST_RESULTS) : 8,
    perQuery: Number.isFinite(plan.perQuery) ? plan.perQuery : 3,
    maxScrapes: Number.isFinite(plan.maxScrapes) ? plan.maxScrapes : 10,
    maxSearches: Number.isFinite(plan.maxSearches) ? Math.min(plan.maxSearches, MOST_SEARCHES) : SEARCHES_A_RUN,
    prefer: preferList(plan.prefer),
    queries: Array.isArray(plan.queries) ? plan.queries : [],
    urls: Array.isArray(plan.urls) ? plan.urls : [],
  };
}

/**
 * One `prefer` entry, read as the host it names and, optionally, a path on that host.
 *
 * A bare host ("tavily.com") covers that host and its subdomains, as it always has. A host
 * with a path ("github.com/actions/upload-artifact") covers that path and everything under
 * it, on exactly that host: on a host that serves everyone, the host is not the owner.
 * Found 2026-09-26 - dispatched with `prefer: github.com` to collect upload-artifact's
 * release notes, collect run 36279879229 captured an unrelated repository's Actions run
 * page, because every page on GitHub earned the owner's bonus (ADR-0044).
 *
 * Read the way people paste it: a scheme, `www.`, case, a trailing slash, a query and a
 * fragment are all ignored. An entry with no host is no preference - `null`, never a
 * pattern that matches everything.
 */
export function parsePreference(entry) {
  const text = String(entry ?? '').trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[?#].*$/, '')
    .replace(/^www\./, '');
  const slash = text.indexOf('/');
  const host = slash === -1 ? text : text.slice(0, slash);
  if (!host) return null;
  return { host, path: slash === -1 ? '' : text.slice(slash).replace(/\/+$/, '') };
}

function matchesPreference(url, preference) {
  const host = hostOf(url);
  if (!preference.path) return host === preference.host || host.endsWith(`.${preference.host}`);
  if (host !== preference.host) return false;
  let path;
  try { path = new URL(String(url)).pathname.toLowerCase().replace(/\/+$/, ''); } catch { return false; }
  // At a segment boundary: /actions/upload-artifact is not /actions/upload-artifact-v2.
  return path === preference.path || path.startsWith(`${preference.path}/`);
}

/**
 * Prefer the page that OWNS the fact. A URL on a preferred domain - or under a preferred
 * path on a shared host - outranks one that is merely about it, and a docs/pricing/terms
 * path outranks a blog post on the same host.
 */
export function rankCandidate(url, { prefer = [], why = '' } = {}) {
  let value = 0;
  const preferences = prefer.map(parsePreference).filter(Boolean);
  if (preferences.some((preference) => matchesPreference(url, preference))) value += 10;
  if (/\b(docs?|developer|api|reference)\b/.test(url)) value += 4;
  if (/\b(pricing|plans|billing|limits|rate-limits|quotas)\b/.test(url)) value += 4;
  if (/\b(terms|tos|legal|licen[cs]e|privacy)\b/.test(url)) value += 3;
  if (/\b(blog|news|medium\.com|reddit\.com|youtube\.com|stackoverflow\.com)\b/.test(url)) value -= 5;
  if (/\b(login|signin|signup|cart|checkout)\b/.test(url)) value -= 8;
  if (mentionsWhy(url, why)) value += 1;
  return value;
}

/**
 * Does the URL mention one of the first two words of the reason? A plain case-insensitive
 * substring test, NOT a regex built from the reason.
 *
 * Two defects, found 2026-09-30 on the same line (break-test). A reason holding an
 * unbalanced metacharacter in its first two words - `a(b`, `[x`, `a{2,1}` - threw a raw
 * `SyntaxError: Invalid regular expression` straight out of an exported ranking function, so
 * one malformed reason in a plan took down a whole collection instead of one candidate. And a
 * reason that was only whitespace, or began with whitespace, built `|` or `|pricing` - an
 * EMPTY alternative, which matches every URL - so every candidate silently earned the bonus
 * and the ranking became noise. Both are the same root cause: caller text was used as a
 * pattern instead of as words.
 */
function mentionsWhy(url, why) {
  const words = String(why ?? '').split(/\s+/).filter(Boolean).slice(0, 2);
  if (words.length === 0) return false;
  const haystack = String(url).toLowerCase();
  return words.some((word) => haystack.includes(word.toLowerCase()));
}

/**
 * One page, one name: the identity used to decide "we already have this page".
 *
 * Scheme, `www.`, host case, a trailing slash and the fragment are dropped; the path's case
 * and the query string are kept, because either can name a different page. Found
 * 2026-09-27: collect run 36283114657 fetched a dispatched .../ui-and-api, then fetched the
 * search result .../ui-and-api/ as a second page - two credits for one. Identity only: the
 * URL a capture records is still the one that was fetched.
 */
export { urlKey };

/**
 * Does a search result carry the query it answers? Title, snippet and URL are read, because
 * ranking reads only the URL - and on 2026-09-27 a query for "postgres
 * pg_sync_replication_slots function" came back with only generic "postgres" pages, the home
 * page scored 0 as the best of them, and the kit spent a scrape on a page about nothing the
 * query asked.
 *
 * A result must carry at least TWO of the query's distinctive terms (4+ characters, not a
 * stopword), or half of them when the query has only three (ADR-0068). An identifier is matched as a phrase with `_` and `-` read as spaces, so
 * `sync_replication_slots` matches "sync replication slots" in a title or a URL. A query with
 * fewer than two distinctive terms is not judged: overlap cannot tell its results apart.
 */
const RELEVANCE_STOPWORDS = new Set(['with', 'what', 'when', 'which', 'does', 'from', 'that', 'this', 'into', 'about', 'your', 'have', 'will', 'there', 'their', 'than', 'then', 'them', 'they', 'how', 'the', 'and', 'for']);
const plain = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function queryTerms(query) {
  return [...new Set(String(query ?? '').toLowerCase().split(/\s+/)
    // "Ollama's" is the word "ollama": a possessive read as "ollama s" matched no page.
    .map((word) => plain(word.replace(/['\u2019]s(?=[^a-z0-9]*$)/, '')))
    .filter((term) => term.replace(/ /g, '').length >= 4 && !RELEVANCE_STOPWORDS.has(term)))];
}
export function matchesQuery(row, query) {
  const terms = queryTerms(query);
  if (terms.length < 2) return true;
  let url = String(row?.url ?? '');
  try { url = decodeURIComponent(url); } catch { /* a malformed escape is read as written */ }
  const text = ` ${plain(`${row?.title ?? ''} ${row?.description ?? ''} ${url}`)} `;
  const hits = terms.filter((term) => text.includes(term)).length;
  // Two terms, or half of a query shorter than four. "Half" alone asked a title for five of a
  // ten-term topic sentence and rejected 36 of the 38 pages real searches had found here
  // (ADR-0068); two still rejects a page that shares only the product's name with the query.
  return hits >= Math.min(2, Math.ceil(terms.length / 2));
}

/** Is this URL on a domain the plan's `prefer` names? */
export function isPreferred(url, prefer = []) {
  return prefer.map(parsePreference).filter(Boolean).some((preference) => matchesPreference(url, preference));
}

/**
 * Whether a URL a VENDOR returned may be handed to a fetch adapter: http or https, with a
 * host. A search result is the vendor's text, and `javascript:` or `file:` rows were queued
 * beside real pages - the browser transport passes a URL to Chromium as it is (found
 * 2026-10-01, break-test). Plan URLs are the operator's and checked where they are read.
 *
 * A URL with a user name or password is not one either (#308): it would be handed to the
 * fetch adapter and written, credential and all, into the ledger that is never edited.
 */
export function isWebUrl(value) {
  try {
    const url = new URL(String(value));
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * How a page a SEARCH found is fetched (ADR-0299): never from this machine's network, which only a page the operator names is
 * fetched from. `refuses(url)` says why one is passed over before any fetch, by its spelling, or ''; `options` hold the
 * transport to a public page's rule, where a name is judged by what it resolves to (ADR-0155). With the switch unset, a name a
 * proxy tool answers with an address it made up still goes through, as it did; `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1` lifts
 * all of it.
 */
export function foundPageRule(env = process.env) {
  const { value } = internalRedirectsSetting(env);
  if (value === true) return { refuses: () => '', options: {} };
  return {
    refuses: (url) => internalBySpelling(new URL(url).hostname),
    options: { allowInternalRedirects: false, ...(value === undefined ? { allowMadeUpAddresses: true } : {}) },
  };
}

/** Why a page a search found was passed over, for the run's log and its results. */
export const passedOver = (why) => `a search found it, and its host ${why}: from this machine's network only a page you name yourself is fetched (FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1 lifts this)`;

export function selectCandidates(results, { prefer = [], perQuery = 3, seen = new Set(), query = '' } = {}) {
  const taken = new Set();
  return results
    .filter((row) => isWebUrl(row?.url))
    // Only a result that carries the query is worth a scrape (RR-9). `query` is optional so
    // a caller ranking a list it built itself is not judged.
    // A domain the operator named in `prefer` is taken on their word: they said it carries the
    // fact, and a page there titled "Pricing" can hold the limits the query asks about.
    .filter((row) => !query || matchesQuery(row, query) || isPreferred(row.url, prefer))
    .map((row) => ({ ...row, score: rankCandidate(row.url, { prefer }) }))
    // `seen` may hold keys (runResearch) or raw URLs (older callers); either excludes.
    .filter((row) => row.url && !seen.has(row.url) && !seen.has(urlKey(row.url)))
    .sort((a, b) => b.score - a.score)
    // Two spellings of one page in the same list are one candidate: the better-ranked.
    .filter((row) => { const key = urlKey(row.url); if (taken.has(key)) return false; taken.add(key); return true; })
    .slice(0, perQuery);
}

// One lookup for one newly collected page, recorded beside the corpus - never in raw/ or the
// ledger - so a witness cannot alter or fail the capture it witnesses (ADR-0106).
function witnessCapture(root, url, raw, lookup, log) {
  let record;
  try { record = lookup(url, { timestamp: wayback.waybackTimestamp(new Date()) }); } catch (err) {
    record = { witnessed: false, reason: `the lookup failed: ${err?.message ?? err}` };
  }
  if (!record || typeof record !== 'object') record = { witnessed: false, reason: 'the lookup returned nothing' };
  try { appendJsonLine(root, PATHS.witnesses, { at: new Date().toISOString(), url, raw: raw ?? '', ...record }); } catch (err) {
    log(`  witness   ${url} - not recorded: ${err.message}`);
    return;
  }
  log(`  witness   ${url} - ${record.witnessed ? record.snapshot : record.reason}`);
}

/**
 * Runs `work(usage)` and writes its row of the usage log, `usage.row(cut)`, once, as it ends: `cut` is the error that ended it,
 * if one did, and the row says `interrupted` with its code. `row` gives null for a run that spent nothing. Written at the end
 * alone, a run a refusal ended left none, and `--status` counted none of the searches it had paid for (Fable's review,
 * 2026-12-24, F-71). A killed run still leaves none.
 */
export function withUsage(root, work) {
  const usage = { row: () => null };
  const write = (cut) => {
    const row = usage.row(cut);
    if (row) appendJsonLine(root, PATHS.usage, { at: new Date().toISOString(), ...row, ...(cut ? { interrupted: String(cut.code ?? cut.name ?? 'error') } : {}) });
  };
  let result;
  try {
    result = work(usage);
  } catch (err) {
    // The refusal is the one to read: a log that cannot be written then is not named over it.
    try { write(err ?? {}); } catch { /* as said */ }
    throw err;
  }
  write();
  return result;
}

/** What a search on `meter` can cost where Firecrawl is asked it, or ''. */
const searchPrice = (meter, limit) => (meter.split(' + ').includes(firecrawl.name) ? `, at up to ${firecrawl.searchCredits(limit)} Firecrawl credits each` : '');

/** The line that says how many searches a run asks at most, and at what price, before the first (ADR-0304). */
export const searchesAhead = (count, meter, limit) => `  searches   up to ${count} on ${meter}${searchPrice(meter, limit)}`;

/**
 * Run the plan.
 *
 * `{ transport, budget, attempts, spent, cached, failed, results, discovered }`.
 * Nothing is collected when `dryRun` is set - `attempts` still shows what it would
 * cost, against the same cap - and a cache hit never counts against the budget.
 */
export function runResearch(root, options) {
  return withUsage(root, (usage) => runPlan(root, options, usage));
}

function runPlan(root, {
  adapter,
  // The SEARCH side (ADR-0027). Absent means "the fetch adapter", which is what every
  // caller did before the split - so an un-updated caller behaves exactly as before.
  searchAdapter = null,
  // Several providers: asked one after another, in the order given, and interleaved by rank
  // (the search session's `askAll`). One stays one.
  searchAdapters = null,
  // The operator named the search provider: a failure on it is not degraded (#317).
  searchExplicit = false,
  // Taken once, when the fetch adapter reports its credits are exhausted (ADR-0086): the
  // rest of the run fetches through it, and the searches that adapter would have answered
  // go to `fallbackSearcher` - left out, to the route a run on that fallback searches with
  // (`searcherFor`, ADR-0295). Null means no fallback.
  fallbackAdapter = null,
  fallbackSearcher = null,
  // The run was told to go on when credits run out (`--fallback`), whether or not its own transport can.
  goOn = Boolean(fallbackAdapter),
  plan = null,
  depth = '',
  refreshDays = null,
  force = false,
  dryRun = false,
  // The opt-in Wayback witness (ADR-0106): off, nothing is sent to the Internet Archive.
  witness = false,
  witnessLookup = null,
  only = [],
  // The clock each page is timed by as it is fetched - its ledger entry, its capture and its rows alike (`collectOne`). A caller
  // that fixes `now`, the run's own time, fixes it too; `date` fixes the captures' day alone.
  now: fixed = null,
  clock = fixed ? () => fixed : () => new Date(),
  date = '',
  maxRateLimitRetries = 2,
  sleep = sleepSync,
  log = () => {},
  // Given the run's search session as it is made, so a caller can read its meters however the run ends.
  onSession = () => {},
} = {}, usage) {
  const now = fixed ?? clock();
  // What ran out of rate-limit retries in this run - a search provider, a host a page is on -
  // is asked again without being waited for, so the waits do not add up per query and per page.
  const searchLimited = new Set();
  const rateLimited = new Set();
  const ask = (provider, text) => searchPatiently(provider, text, { limit: settings.limit, maxRateLimitRetries, sleep, log, limited: searchLimited });

  // Credits run out mid-run: WHAT a run does then - switch once to the fallback (ADR-0086)
  // or stop and leave the rest `uncollected` (ADR-0129) - is one policy with one state
  // owner, `credits.mjs`. This coordinator sequences the run and asks which provider serves
  // each call; `credits.stopped` / `credits.fellBack` are read back for the summary.
  const credits = creditsPolicy({
    adapter,
    fallbackAdapter,
    fallbackSearcher,
    goOn,
    ask,
    record: (row) => appendJsonLine(root, PATHS.failures, row),
    log,
  });
  // HOW a query is put to the search providers - the merge, the one degrade, the meters, the
  // failure rows - is the session's (ADR-0135); this coordinator decides what to do with
  // each answer. Its failure rows land in the failure log as `op: "search"`.
  const session = searchSession({
    adapter, searchAdapter, searchAdapters, searchExplicit, askOne: ask, credits, log,
    record: (f) => appendJsonLine(root, PATHS.failures, {
      at: new Date().toISOString(), op: 'search', query: f.query, provider: f.provider, error: f.error,
      ...(f.degraded ? { degraded: true } : {}),
    }),
  });
  onSession(session);

  // Every refusal in this block is made before anything is spent, and says so: the error carries
  // `beforeSpending: true`, so research.mjs can report a measured 0 to auto-collect, whose queue
  // read the missing report as an unmeasured run - the request's pages charged, the queue paused
  // and the request failed, for a run that never reached a provider (the phase-2 review of the
  // locks, 2026-11-09, F5).
  try {
    // Refuse an incompatible vendor CLI BEFORE anything is spent.
    //
    // The Firecrawl CLI is the one dependency outside this repository's control: no
    // lockfile pins it, it is installed globally, and it can change under a working
    // install. Every adapter test drives a stub, so a payload-shape change is exactly what
    // the suite cannot see - and the place it would surface is mid-collection, after
    // credits are gone. A dry run is checked too: a preview that says "this will work" on a
    // CLI that cannot is worse than no preview.
    //
    // Only a different MAJOR refuses. An unreadable or unparseable version proceeds, because
    // a CLI that prints its version differently is not evidence that scraping is broken.
    if (adapter?.name === firecrawl.name) {
      const compatibility = firecrawl.cliCompatibility();
      if (!compatibility.supported) {
        // The detail quotes what the CLI printed for `--version`, whole, and research and decompose print this
        // refusal through `printableLines`, which keeps a line feed as a line end: it is quoted as one line, so a
        // version followed by lines of its own writes none here (the phase-2 review of the CLI output, 2026-11-10,
        // F1's class; ADR-0218, amended). `compatibility` keeps it as it is.
        const err = new Error(`${printableLine(compatibility.detail)}
${compatibility.remedy}`);
        err.code = 'CLI_INCOMPATIBLE';
        err.compatibility = compatibility;
        throw err;
      }
      if (compatibility.level !== 'supported') log(`note: ${compatibility.detail}`);
    }

    // A search provider that cannot run refuses here, beside the CLI check, for the same
    // reason: this is the last point before anything is spent. selectSearch REPORTS the
    // problem rather than throwing, so --dry-run and doctor can describe it; the refusal
    // belongs where the money is.
    session.assertReady();

    // A ledger that cannot record a fetch refuses here too, for the same reason (ADR-0122):
    // a chain whose hashes no longer link, a torn tail, an unparsed line. Every fetch recorded
    // after a break is refused by handoff and preflight, so the credits it would cost are not
    // spent. `appendFetch` asks again under the lock; this is the copy that runs before the
    // money. A dry run is refused the same way, as the CLI check above is: a preview that
    // says "this will collect" onto a chain that cannot record it is worse than no preview.
    // First, every file and folder of the project the run writes besides the ledger and the tables (which their own
    // checks judge) is the project's own (`ownPath`, ADR-0270): research/raw, where the captures and the lock go, and the
    // logs appended beside them. research/raw linked out of the project was refused only once a page was paid for, and a
    // clone's link at a log had each row appended to the file it named (the phase-2 review of the locks, round 7,
    // 2026-11-13, F7 and F1's class). And the contract, which the run reads to skip the searches of CLOSED unknowns: linked
    // out, it was read as no contract, nothing was CLOSED, and every run paid again for what it skips (round 8,
    // 2026-11-15, F3). So would one that is not UTF-8 text be (`readDocument`, ADR-0302).
    for (const rel of [PATHS.raw, PATHS.usage, PATHS.failures, PATHS.discovery, ...(witness ? [PATHS.witnesses] : [])]) ownPath(root, resolve(root, rel));
    readDocument(resolve(root, PATHS.discovery));
    assertAppendable(root);
    // And an evidence or sources table no reader reads, which the writer would refuse only
    // after the fetch, leaving the capture with no row (ADR-0204). A dry run too, as above.
    assertTablesWritable(root);
    // And a header holding a column the writer does not write, refused the same way and for the
    // same reason (a residual of #442).
    assertHeadersWritable(root);
  } catch (err) {
    if (err && typeof err === 'object') err.beforeSpending = true;
    throw err;
  }

  const settings = plan ?? readPlan(root);
  const tier = depth || settings.depth;
  const budget = Math.min(settings.maxScrapes, DEPTH_SCRAPES[tier] ?? DEPTH_SCRAPES.quick);
  const maxSearches = settings.maxSearches ?? SEARCHES_A_RUN;
  const freshness = refreshDays === null ? settings.refreshDays : refreshDays;
  const corpus = readCorpus(root);

  const results = [];
  const discovered = [];
  // What each search came to, kept in the usage line for the collector serving a builder's
  // request (auto-collect, #321): a search whose matching results were all captured already
  // makes no target and leaves no ledger entry, yet its pages are there to read.
  const searchOutcomes = [];
  // `attempts` is what the BUDGET counts - the scrapes a run would make, whether or not
  // it makes them. `spent` is what it actually cost. A dry run has attempts and no
  // spend; conflating the two made a preview ignore the very cap it was previewing.
  let attempts = 0;
  // The searches asked, or that a dry run would ask, against `maxSearches`; and the questions it leaves.
  let searched = 0;
  const overSearches = new Set();
  let spent = 0;
  let cached = 0;
  // Of those cached, the pages whose missing evidence row was written from the capture (`collectOne`).
  let restored = 0;
  let failed = 0;
  let overBudget = 0;
  // What the run leaves undone, for the run that does the rest (`restOfRun`): each page over the budget or uncollected, as a
  // plan names it, and each question with no answer - `queries` holds the plan's entries for them, `searches` counts each
  // once. `apart` counts the pages the same plan would not fetch without `--force` - a search found them, or the cache holds
  // them - `answered` the questions that got an answer, and `asksAgain` those of them the plan asks on every run. `failed`
  // counts the questions left whose search failed for another cause than the credits, and `reasons` says why. `refused` holds
  // the questions that are not left: refused for their text, they would be refused again as written.
  const rest = { urls: [], queries: [], searches: 0, failed: 0, reasons: [], refused: [], apart: 0, answered: 0, asksAgain: 0 };
  const { live, onExhaustion, countUncollected, countSkippedSearch } = credits;

  const seen = new Set();
  const targets = [];
  // A page a search found inside this machine's network is no target: said, and neither fetched, left nor counted (ADR-0299).
  const foundPage = foundPageRule();
  const passOver = (target) => {
    const reason = passedOver(foundPage.refuses(target.url));
    results.push({ ...target, status: 'skipped', reason });
    log(`  passed over ${target.url} - ${reason}`);
  };

  // The plan's own URLs, compared with each other by `urlKey`: a page written down twice -
  // with and without `www.`, a trailing slash, a fragment - is queued once, and the other
  // spellings are named as skipped rather than dropped. Until 2026-10-02 only search results
  // were compared with the plan, so such a plan paid for the page once per spelling.
  // Those the operator named come first, so a page listed as found too is the operator's.
  const queued = new Map();
  const foundLast = (entry) => (entry?.from === 'search' ? 1 : 0);
  for (const entry of [...settings.urls].sort((a, b) => foundLast(a) - foundLast(b))) {
    const url = typeof entry === 'string' ? entry : entry.url;
    if (!url) continue;
    const target = {
      url,
      type: (typeof entry === 'object' && entry.type) || 'P',
      usedFor: (typeof entry === 'object' && entry.why) || '',
      from: 'plan.urls',
      // A page an earlier run's search found and left (`leave`), which is still not one the operator names.
      ...(entry?.from === 'search' ? { found: true } : {}),
    };
    const key = urlKey(url);
    const first = queued.get(key);
    if (first) {
      const reason = `same page as ${first}, queued once`;
      results.push({ ...target, status: 'skipped', reason });
      log(`  skipped   ${url} - ${reason}`);
      continue;
    }
    queued.set(key, url);
    // Seen before any search runs, so a search result that is this page - in any spelling -
    // is not queued a second time.
    seen.add(key);
    if (target.found && foundPage.refuses(url)) passOver(target);
    else targets.push(target);
  }

  // The contract's answer to "is this search still needed": a query whose `why` names
  // unknowns that are all CLOSED is a search for an answered question. A search is paid on
  // every run, unlike a page still fresh, so this one is skipped and said - `--force` means
  // "spend again", for a search as for a page (ADR-0127). Found
  // 2026-10-02 running the kit five times over MoonAliza's finished projects: one plan's query
  // named U-01 and U-04, both closed, and every run would have paid it.
  const statusOf = new Map(corpus.unknowns.map((u) => [String(u.id).toUpperCase(), u.status]));
  const closedUnknowns = (why) => {
    const ids = unknownIds(why);
    return ids.length && ids.every((id) => statusOf.get(id) === 'CLOSED') ? ids : [];
  };

  // One question, one search (#300). URLs were queued once per page; a query written twice -
  // two unknowns sharing a question, a decompose draft edited by hand - was searched once per
  // copy, and on a metered provider each copy is a paid call whose results the first already
  // returned. Compared trimmed and case-folded, the first answer is kept and each later copy
  // is ranked from it with its own `prefer` and `why`, against the same `seen` set - so each
  // copy still takes pages of its own, for its own unknown, as when it was searched again. A
  // copy reuses only a search that ran and answered: one skipped as closed, or one that
  // failed, leaves the next copy to search. A stopped run ranks a copy from the answer it holds
  // too: that costs nothing, and the plan it printed bought the answer a second time (the phase-2
  // review of the docs, round 4, 2026-12-24, finding 5).
  const queryKey = (text) => String(text).trim().toLowerCase();
  const answered = new Map();
  // The plan's entries this run may ask, in the plan's order: what has no answer once they are gone through is left.
  const asks = [];

  // A run that a refusal ends has spent what it has: its row of the usage log is written too (`withUsage`).
  //
  // A run that only searched still spent something - on a different meter. Logging only
  // when `spent` was non-zero would make a search-only run invisible in the usage record
  // (DR-1). A search outcome alone writes it too: keyless search and SearXNG report no usage,
  // and no provider does on a failed ask, so a run whose search failed or found nothing left
  // no row, and auto-collect, which reads `searchOutcomes` from it, recorded the request as
  // collected with 0 pages (review of the 2026-10-19 sweep). Such a row says `searchesUsed: 0`,
  // which `searchUsage` skips, so no meter moves.
  usage.row = (cut) => {
    const { searchesUsed, searchesOn, searchCreditsEstimate, searchFailures, degraded } = session.meters();
    const paid = spent + (cut?.spent === 1 ? 1 : 0);
    if (dryRun || !(paid || searchesUsed || searchOutcomes.length)) return null;
    return {
      depth: tier, budget, attempts, spent: paid, cached, failed,
      transport: adapter.name,
      ...(credits.fellBack ? { fellBackTo: credits.fellBack.to } : {}),
      ...(credits.stopped ? { stopped: credits.stopped.during } : {}),
      searchTransport: session.name,
      searchesUsed,
      searchesOn,
      ...(searchCreditsEstimate ? { searchCreditsEstimate } : {}),
      searchFailures,
      degraded,
      ...(searchOutcomes.length ? { searchOutcomes } : {}),
    };
  };

  const entries = settings.queries.map((query) => ({
    query, text: typeof query === 'string' ? query : query.q, why: typeof query === 'object' ? (query.why ?? '') : '',
  })).filter(({ text }) => text && (!only.length || only.some((needle) => text.toLowerCase().includes(needle.toLowerCase()))));
  // Fewer are asked where a question stands in the plan twice, or the run stops.
  const most = Math.min(entries.filter(({ why }) => force || !closedUnknowns(why).length).length, maxSearches);
  if (!dryRun && most) log(searchesAhead(most, session.meter, settings.limit));

  for (const { query, text, why } of entries) {
    const prefer = uniq([...preferList(settings.prefer), ...preferList(typeof query === 'object' ? query?.prefer : null)]);
    const closed = closedUnknowns(why);
    if (closed.length && !force) {
      const reason = `${closed.join(', ')} ${closed.length === 1 ? 'is' : 'are'} closed in research/DISCOVERY.md; --force searches again`;
      discovered.push({ query: text, results: [], note: `not run - ${reason}` });
      log(`  ${dryRun ? 'would skip' : 'skipped   '} search "${text}" - ${reason}`);
      continue;
    }
    const key = queryKey(text);
    const copy = asks.some((ask) => ask.key === key);
    const entry = { key, query, open: !closed.length };
    asks.push(entry);
    const earlier = answered.get(key);
    if (credits.stopped && !earlier) {
      if (!copy) countSkippedSearch();
      discovered.push({ query: text, results: [], note: 'not run - credits exhausted, the run stopped' });
      log(`  skipped   search "${text}" - credits exhausted, the run stopped`);
      continue;
    }
    // The cap binds a dry run too, as the page budget does (ADR-0304).
    if (!earlier && searched >= maxSearches) {
      overSearches.add(key);
      const reason = `search cap reached (maxSearches ${maxSearches})`;
      discovered.push({ query: text, results: [], note: `not run - ${reason}` });
      log(`  skipped   search "${text}" - ${reason}`);
      continue;
    }
    if (earlier && dryRun) {
      const reason = `same query as "${earlier.text}", searched once`;
      discovered.push({ query: text, results: [], note: `not run - ${reason}` });
      log(`  skipped   search "${text}" - ${reason}`);
      continue;
    }
    if (dryRun) {
      answered.set(key, { text });
      discovered.push({ query: text, results: [], note: 'search not run under --dry-run' });
      searched += 1;
      // Named, because a preview that omits the searches previews nothing for a plan made of
      // them (found 2026-09-27). Pages are not known until the search runs; the query and the
      // meter it would spend on are.
      log(`  would search "${text}" on ${session.meter}, keeping up to ${settings.perQuery} page(s)`);
      continue;
    }
    // What a search came back with, reported the same way whichever path ran it: an empty
    // search and one whose every result misses the query are both recorded, because each
    // leaves the operator with nothing to read for this query (RR-8, RR-9). The merged path
    // had reported neither (found 2026-09-27).
    const noteOutcome = (results, provider) => {
      if (!results.length) {
        log(`  search found nothing: ${text} (${provider})`);
        appendJsonLine(root, PATHS.failures, { at: new Date().toISOString(), op: 'search-empty', query: text, provider });
        return;
      }
      if (!results.some((row) => matchesQuery(row, text) || isPreferred(row.url, prefer))) {
        log(`  no result matched "${text}" - none of the ${results.length} carry two of its terms; nothing scraped for it`);
        appendJsonLine(root, PATHS.failures, {
          at: new Date().toISOString(), op: 'search-off-topic', query: text, provider, results: results.length,
        });
      }
    };
    let found;
    if (earlier) {
      found = earlier.found;
      const reason = `same query as "${earlier.text}", searched once`;
      discovered.push({ query: text, results: found.results, provider: found.provider, searchId: found.searchId, note: `not run - ${reason}; its results ranked for this entry` });
      log(`  skipped   search "${text}" - ${reason}; its results ranked for this entry`);
    } else {
      found = session.ask(text);
      // One refused for its text was not sent, and takes no place under the cap.
      if (!found.refusedText) searched += 1;
      if (!found.ok) {
        if (found.refusedText) entry.refused = { text: found.refusedText, reason: found.error };
        else if (!credits.stopped) entry.failed = String(found.error || 'no reason was given');
        // As the session shows it: a text that holds a key, with the value withheld.
        searchOutcomes.push({ query: found.query.slice(0, 200), failed: true });
        continue;
      }
      answered.set(key, { text, found });
      discovered.push({ query: text, results: found.results, provider: found.provider, searchId: found.searchId });
      noteOutcome(found.results, found.provider);
    }
    const decided = (row) => cacheDecision(corpus.captures, row.url, { refreshDays: freshness, force, now, ledger: corpus.ledger.entries, rows: corpus.evidence });
    const captured = (row) => decided(row).hit;
    const eligible = found.results.filter((row) => isWebUrl(row?.url) && !captured(row));
    // Those inside this machine's network it would pick, by the same rule, are passed over; the next best takes each one's place.
    const inside = selectCandidates(eligible.filter((row) => foundPage.refuses(row.url)), { prefer, perQuery: settings.perQuery, seen, query: text });
    for (const row of inside) {
      passOver({ url: row.url, type: DEFAULT_SOURCE_TYPE, usedFor: why || text, from: 'search', found: true });
      seen.add(urlKey(row.url));
    }
    const picked = selectCandidates(eligible.filter((row) => !foundPage.refuses(row.url)), { prefer, perQuery: settings.perQuery, seen, query: text });
    // The captured results this search would have picked, by the same rule.
    const held = selectCandidates(found.results.filter((row) => isWebUrl(row?.url) && captured(row)),
      { prefer, perQuery: settings.perQuery, query: text });
    searchOutcomes.push({
      query: text.slice(0, 200), results: found.results.length,
      held: held.map((row) => row.url), targets: picked.map((row) => row.url),
      ...(inside.length ? { passedOver: inside.map((row) => row.url) } : {}),
    });
    // A captured page no evidence row cites is a target too, which costs nothing: its row is written from the capture (F-68).
    const rowless = held.filter((row) => decided(row).uncited && !seen.has(urlKey(row.url)));
    for (const candidate of [...rowless, ...picked]) {
      // Discovered by a search, not chosen by a person: context until an agent reads the
      // page and promotes it. Ranking preference is not source authority. The target row is
      // this coordinator's, and the two paths spell it differently (ADR-0135 leaves that):
      // under a merge `rankedBy` names ALL finders - a URL both returned is attributed to
      // both - and alone it names WHICH provider ranked it, not just which query found it
      // (DR-2); two providers' rankings are two different provenance claims, and a bare
      // query string cannot carry both.
      targets.push(found.merged ? {
        url: candidate.url,
        type: DEFAULT_SOURCE_TYPE,
        usedFor: why,
        why,
        from: 'search',
        found: true,
        rankedBy: (candidate.providers ?? [candidate.provider]).filter(Boolean).join('+'),
      } : {
        url: candidate.url,
        type: DEFAULT_SOURCE_TYPE,
        usedFor: why || text,
        why,
        from: `query: ${text} (via ${found.provider})`,
        found: true,
        rankedBy: found.provider,
      });
      // Recorded either way, so the next query cannot pick this page again and lose its own
      // best result to a duplicate.
      seen.add(urlKey(candidate.url));
    }
  }

  // What is left to ask is read off the plan and the answers: each question with none, whatever kept it from one - the
  // credits, a timeout, a server's error, a rate limit, a bot check. It was counted as the run went, a refusal for credits
  // alone, so a search that failed otherwise was in no plan and in no word of the summary, and was not asked again (the
  // same review, finding 2). A question is open while the unknown of any of its entries is. One refused for its text, at any of
  // its entries, is not left: it was, and the command printed for it had it refused again on every run (round 5 of that review,
  // finding 1).
  if (!dryRun) {
    const questions = (list) => new Set(list.map((ask) => ask.key)).size;
    const unanswered = asks.filter((ask) => !answered.has(ask.key));
    const refused = new Map(unanswered.filter((ask) => ask.refused).map((ask) => [ask.key, ask.refused]));
    const left = unanswered.filter((ask) => !refused.has(ask.key));
    rest.queries = left.map((ask) => ask.query);
    rest.searches = questions(left);
    rest.failed = questions(left.filter((ask) => ask.failed));
    rest.reasons = uniq(left.map((ask) => ask.failed).filter(Boolean));
    rest.refused = [...refused.values()];
    rest.answered = answered.size;
    rest.asksAgain = questions(asks.filter((ask) => ask.open && answered.has(ask.key)));
  }

  // A page left, named as a plan names one, and marked where a search found it: the run that fetches it holds it to a found
  // page's rule (ADR-0299). One the cache holds, or the ledger remembers as gone, is left by a forced run alone.
  const leave = (target) => {
    const seenAs = { refreshDays: freshness, now, ledger: corpus.ledger.entries, rows: corpus.evidence };
    const held = cacheDecision(corpus.captures, target.url, seenAs).hit
      || recentlyGone(root, target.url, { refreshDays: freshness, now, transport: live(adapter).name, entries: corpus.ledger.entries }) !== null;
    if (held && !force) return;
    const why = target.from === 'plan.urls' ? target.usedFor : target.why;
    rest.urls.push({ url: target.url, type: target.type, ...(why ? { why } : {}), ...(target.found ? { from: 'search' } : {}) });
    if (held || target.from !== 'plan.urls') rest.apart += 1;
  };

  for (const target of targets) {
    if (credits.stopped) {
      countUncollected();
      leave(target);
      const reason = 'not attempted - credits exhausted, the run stopped';
      results.push({ ...target, status: 'uncollected', reason });
      log(`  uncollected ${target.url} - ${reason}`);
      continue;
    }
    seen.add(urlKey(target.url));
    // With the record as the run read it, so a stray takes a budget slot as the fetch it is
    // (ADR-0240). A capture this run writes is cited by the row `collectOne` adds to
    // `corpus.evidence`, so it never reads as a stray here; one another collector recorded since
    // may, and costs a slot `collectOne` then answers from the cache.
    const decision = cacheDecision(corpus.captures, target.url, { refreshDays: freshness, force, now, ledger: corpus.ledger.entries, rows: corpus.evidence });
    // A page that answered 404/410 within the window, or that the kit refused for what it is
    // (ADR-0174), is not fetched and takes no budget slot: the slot is for a page that may
    // exist (found 2026-09-29, a remembered 404 had crowded out the one real page a
    // maxScrapes 1 run had room for). Logged as what it is, `gone` or `refused`.
    // A standing 4xx is remembered for the route that got it: the live transport is asked.
    const gone = decision.hit ? null : recentlyGone(root, target.url, { refreshDays: freshness, force, now, transport: live(adapter).name });
    if (gone) {
      results.push({ ...target, ...gone });
      log(`  ${gone.status.padEnd(9)} ${target.url} - ${gone.reason}`);
      continue;
    }
    // The budget binds in a DRY RUN too. A preview that ignores it answers a different
    // question from the one execution will answer - it shows work that would never
    // happen, and hides the cap the operator is previewing against.
    if (!decision.hit && attempts >= budget) {
      const reason = `budget exhausted (${budget} scrapes at depth ${tier})`;
      results.push({ ...target, status: 'skipped', reason });
      // Said on the terminal, not only in the result. Found 2026-09-27: a plan naming five
      // pages with a budget of 2 printed two lines, and the three pages the operator wrote
      // down were left out without a word.
      log(`  skipped   ${target.url} - ${reason}`);
      overBudget += 1;
      leave(target);
      continue;
    }
    if (!decision.hit) attempts += 1;
    // A refusal met on a page - a capture, a table or the ledger another program holds - stops the run, and carries what
    // the run had paid for when it came (`measured`): the pages before it, and this one where it was fetched first
    // (`collectOne` marks such an error `spent: 1`). research.mjs reports it to auto-collect before it exits, as it reports
    // a measured 0 for a refusal before spending: without it, a capture held at its page's fetch failed the request as
    // "collection accounting unavailable" and charged its whole reservation (round 6 of the phase-2 review of the locks,
    // 2026-11-13, F4).
    const fetchWith = (fetcher) => {
      try {
        return collectOne(root, target.url, {
          runScrape: (url) => fetcher.runScrape(url, ...(target.found ? [foundPage.options] : [])),
          corpus,
          type: target.type,
          usedFor: target.usedFor,
          refreshDays: freshness,
          force,
          date,
          now,
          clock,
          transportName: fetcher.name,
          // Empty for a plan URL: this run ranked nothing for it. A person wrote it down, or an earlier run left it.
          discoveredBy: target.rankedBy ?? '',
          dryRun,
          maxRateLimitRetries,
          sleep,
          rateLimited,
          log,
        });
      } catch (err) {
        if (err && typeof err === 'object') err.measured = spent + (err.spent === 1 ? 1 : 0);
        throw err;
      }
    };
    let outcome = fetchWith(live(adapter));
    // The refused request cost nothing (a 402 is not charged), so it is not a failed page:
    // the same page is fetched again through the fallback. A failure that is the PAGE's own
    // answer is never exhaustion, whatever its title says (#350).
    if (outcome.status === 'failed' && !outcome.statusRefused && ranDry(live(adapter), outcome.reason)) {
      onExhaustion(outcome.reason, `fetch ${target.url}`);
      if (credits.stopped) {
        countUncollected();
        leave(target);
        outcome = { status: 'uncollected', reason: 'credits exhausted - the run stopped here' };
      } else {
        outcome = fetchWith(fallbackAdapter);
      }
    }
    if (outcome.status === 'collected') spent += 1;
    if (outcome.status === 'cached') cached += 1;
    if (outcome.restored) restored += 1;
    if (outcome.status === 'failed') { failed += 1; spent += 1; }
    results.push({ ...target, ...outcome });
    log(`  ${outcome.status.padEnd(9)} ${target.url}${outcome.reason ? ` - ${outcome.reason}` : ''}`);
    if (witness && !dryRun && outcome.status === 'collected') witnessCapture(root, target.url, outcome.entry?.file, witnessLookup ?? wayback.lookup, log);
  }

  const { searchesUsed, searchesOn, searchesAnswered, searchCreditsEstimate, searchFailures, searchFailuresOn, degraded } = session.meters();
  return {
    transport: adapter.name,
    searchTransport: session.name,
    depth: tier, budget, maxScrapes: settings.maxScrapes, attempts, spent, cached, restored, failed,
    // Pages the budget and questions the cap left out this run, and what the run that does the rest needs to know (`restOfRun`).
    overBudget,
    maxSearches, overSearches: overSearches.size,
    rest,
    // What actually landed on disk, as distinct from what the run cost. `spent` is
    // collected + failed, because a failed fetch can still consume budget; reporting it as
    // "collected" told the operator they had pages they did not have.
    collected: spent - failed,
    searchesUsed, searchesOn, searchesAnswered, searchCreditsEstimate, searchFailures, searchFailuresOn, degraded,
    // What a search is priced by: every provider each is asked of, and how many results it asks for.
    searchMeter: session.meter, searchLimit: settings.limit,
    ...(dryRun ? { wouldSearch: searched } : {}),
    // { from, to, reason } once the run switched transports (ADR-0086), and `searches` where
    // another route answered its searches (ADR-0295), else null.
    fellBack: credits.fellBack,
    // { reason, provider, during, uncollected, skippedSearches } once exhaustion stopped the
    // run (ADR-0129), else null.
    stopped: credits.stopped,
    // Pages the searches found that this project already holds: nothing to fetch, and there to read.
    held: new Set(searchOutcomes.flatMap((outcome) => outcome.held ?? []).map((url) => urlKey(url))).size,
    results, discovered,
  };
}

/**
 * Why a run gave nothing to read, in words, or '' (ADR-0311): it collected no page, met none already captured, and a page or a
 * search of it failed. A page not asked for again, as its last fetch failed for good, counts as failed: the same plan run twice
 * would say failure and then success. A run whose searches were answered and found nothing did not fail. A page left for the
 * budget changes nothing: what was tried gave nothing.
 */
export function cameToNothing(run) {
  if (run.collected || run.cached || run.held) return '';
  const notAgain = run.results.filter((page) => page.status === 'gone' || page.status === 'refused').length;
  return [
    run.failed && `${run.failed} page(s) failed`,
    notAgain && `${notAgain} page(s) were not asked for again, as their last fetch failed`,
    run.rest.failed && `${run.rest.failed} search(es) failed`,
    run.rest.refused.length && `${run.rest.refused.length} search(es) cannot be asked as written`,
  ].filter(Boolean).join(', ');
}

/**
 * The run summary's line for its searches: how many were answered and by whom, and what they cost where they cost credits.
 *
 * It printed `searches 0 on serpapi` after a run in which SerpAPI had timed out and the
 * merge carried on without it (tavily-terms, 2026-09-22). True, and it read as "not used".
 * A provider that was asked and failed now says so, and says where the reason is.
 */
export function searchSummaryLine(run) {
  const name = run.searchTransport;
  // An estimate is labelled as one, and the vendor's own number is named beside it (ADR-0065).
  const credits = run.searchCreditsEstimate ? ` (≈${run.searchCreditsEstimate} credits, estimated by the documented 2 per 10 results; doctor shows the balance)` : '';
  // Each provider that answered is named with its own count: with one of a merge down, the other's searches were printed as
  // its. A run result from before `searchesAnswered` is read by its meter.
  const by = Object.entries(run.searchesAnswered ?? {});
  const counted = by.length ? by.map(([provider, answered]) => `${answered} on ${provider}`).join(', ') : `${run.searchesUsed} on ${name}`;
  // The failures are the search side's, and after a switch those of the route that searches in its place (ADR-0295).
  const failed = uniq([name, run.fellBack?.searches ?? run.fellBack?.to]).map((one) => [one, Number(run.searchFailuresOn?.[one] ?? 0)]).filter(([, n]) => n);
  if (!failed.length) return `searches   ${counted}${credits}`;
  const said = failed.map(([one, n]) => `${n} attempt${n === 1 ? '' : 's'} failed on ${one}`).join(', ');
  return `searches   ${counted}${credits} - ${said}, reasons in ${PATHS.failures}`;
}

/**
 * The run that does what this one left: `{ plan, force }`, or null where nothing is left. A `plan` of null is the plan this
 * run had, run again, under `--force` where `force` says so; else it is a plan of what is left alone: the pages over the
 * budget or uncollected, and the plan's entries for each question with no answer.
 *
 * The same command is named where it repeats none of this run's work. Run again it asks each answered search whose unknown is
 * not CLOSED, takes new results of an earlier search before the pages left of a later one, tries a failed page before a page
 * left, and under `--force` starts over. One sentence was printed for all of these - "run again to fetch them", for a forced
 * run "raise the budget to fetch them" - and for some it was false, for others the dearer way (the phase-2 review of the docs,
 * round 3, 2026-12-23, findings 2 and 3).
 */
export function restOfRun(run, plan, { force = false } = {}) {
  const { urls, queries, apart, answered, asksAgain } = run.rest;
  if (!urls.length && !queries.length) return null;
  const again = run.budget > 0 || !urls.length;
  const repeated = run.failed + asksAgain + apart;
  if (again && !(force ? run.collected + run.failed + answered : repeated)) return { plan: null, force };
  if (again && force && !repeated && !queries.length) return { plan: null, force: false };
  return { plan: { ...plan, depth: run.depth, maxScrapes: run.budget ? plan.maxScrapes : urls.length, queries, urls }, force };
}

/**
 * That run in words, for the summary: the command, and the plan to save where it needs one of its own. A price is named only
 * where Firecrawl is asked to search: "Firecrawl charges for it again" was printed on every route (the same review, finding 7).
 *
 * `collector` is a run on the GitHub collector's runner, where nobody can save a plan or run a command again, and whose
 * package takes no page of another run: what is left is named as its `queries` take it, a page or a search to a line (seen
 * beside round 4's findings, 2026-12-24).
 */
export function restLines(run, plan, { force = false, only = false, collector = false } = {}) {
  const rest = restOfRun(run, plan, { force });
  if (!rest) return '';
  const { urls, queries, searches, failed, reasons, asksAgain } = run.rest;
  // The reason comes before the command: asked again as it was, a search that failed for want of a CLI, a login or a key
  // fails again (the phase-2 review of the docs, round 5, 2026-12-24, finding 1).
  const why = failed ? `${failed} search(es) failed, and will fail again while the reason holds:\n${reasons.map((reason) => `  ${inOneLine(reason)}\n`).join('')}` : '';
  if (collector) {
    const some = [urls.length && `${urls.length} page(s) to fetch`, searches && `${searches} search(es) to ask`].filter(Boolean).join(' and ');
    const lines = uniq([...urls.map((page) => page.url), ...queries.map((entry) => String(entry.q ?? entry).trim())]);
    return `${why}This run left ${some}, and a page of another run cannot be added to its package. To have any of them, start the collector again: give its queries a line for each you want, and for each page you need of this package, and set a depth and max_pages that allow them all${searches > run.maxSearches ? `; a run asks ${run.maxSearches} search(es) at most` : ''}.
${lines.map((line) => `  ${printableLine(line)}\n`).join('')}`;
  }
  const left = [urls.length && `fetch the ${urls.length} page(s) left`, searches && `ask the ${searches} search(es) left`].filter(Boolean).join(' and ');
  const budget = Math.min((rest.plan ?? plan).maxScrapes, DEPTH_SCRAPES[run.depth]);
  const most = [urls.length > budget && `${budget} page(s)`, searches > run.maxSearches && `${run.maxSearches} search(es)`].filter(Boolean).join(' and ');
  const each = most && `, up to ${most} a run`;
  if (!rest.plan) return `${why}To ${left}, run the same command again${force && !rest.force ? ' without --force' : ''}${each}.\n`;
  const alone = force ? ' The same command alone starts over.'
    : asksAgain ? ` The same command alone asks ${asksAgain} search(es) on ${run.searchMeter} again${searchPrice(run.searchMeter, run.searchLimit)}, and may find other pages.` : '';
  return `${why}To ${left}, save this plan to a file and run the same command with --plan <that file>${only && !queries.length ? ' and without --only' : ''}${each}.${alone}
${printableJson(JSON.stringify(rest.plan)).replace(/\{"(?:url|q)":/g, '\n  $&')}
`;
}

/** A failure's words as one line of the summary; the log line above it and `research/raw/.failures.jsonl` hold them whole. */
function inOneLine(text) {
  const line = printableLine(String(text).trim());
  return line.length > 300 ? `${line.slice(0, 297)}...` : line;
}

/**
 * The questions refused for their text, each once with its reason, or ''. They are in no plan and under no command: only
 * other words can have an answer (the phase-2 review of the docs, round 5, 2026-12-24, finding 1).
 */
export function refusedLines(run, { collector = false } = {}) {
  const { refused } = run.rest;
  if (!refused.length) return '';
  return `${refused.length} search(es) cannot be asked as written; reword each in ${collector ? "the next run's queries" : 'the plan'}:
${refused.map(({ text, reason }) => `  ${inOneLine(text)} - ${inOneLine(reason)}\n`).join('')}`;
}

/** What has been spent, read from the run log the collector keeps. */
export function usageSummary(root) {
  const corpus = readCorpus(root);
  const scrapes = corpus.ledger.entries.filter((e) => e.op === 'scrape').length;
  const failures = corpus.ledger.entries.filter((e) => e.op === 'fail').length;
  return {
    captures: corpus.captures.entries.length,
    scrapes,
    failures,
    evidence: corpus.evidence.length,
    ledgerEntries: corpus.ledger.entries.length,
    search: searchUsage(root),
  };
}

/**
 * What the SEARCH meter has cost lately, read from the usage log this kit already keeps.
 *
 * This is RR-5, narrowed deliberately. The requirement asked for a throttle that keeps
 * the kit under 50 requests an hour. A throttle was the wrong instrument: it would be
 * the kit refusing work on a guess about a counter it cannot see, when the vendor
 * already answers a throttled request with an error that RR-3 handles by degrading. A
 * guard that duplicates the vendor's own answer can only add a way to be wrong.
 *
 * What was genuinely missing is the operator being able to SEE the meter. So this counts
 * rather than blocks, and the caps it names are the free tier's (E-25, E-27), stated as
 * context rather than enforced.
 *
 * What the caps MEAN is the search adapter's to say, not this module's: since 2026-09-26
 * (U-9, U-10) the SerpAPI adapter exports `METER_NOTES`, and `--status` prints the notes of
 * whichever adapter was selected. The month counted here is a calendar month.
 *
 * Counts this kit's own spend. It cannot see searches made from another machine on the
 * same account, and it over-counts a repeat served from the vendor's free 1-hour cache
 * (E-09), which the payload gives no way to detect. Both limits are reported.
 */
export const FREE_TIER_PER_HOUR = 50;
export const FREE_TIER_PER_MONTH = 250;

export function searchUsage(root, { now = new Date(), provider = '' } = {}) {
  // A log that is not the project's own file is not read (`leadsOut`, ADR-0270): read through a clone's link, the provider
  // names of a file outside the project were printed by `--status` (the phase-2 review of the locks, round 7, F3's class).
  const file = resolve(root, PATHS.usage);
  const lines = leadsOut(root, file) ? '' : readText(file, '').trim();
  const rows = lines ? lines.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];

  const hourAgo = now.getTime() - 3600_000;
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  let lastHour = 0;
  let thisMonth = 0;
  let creditsEstimate = 0;
  const providers = new Set();

  for (const row of rows) {
    // A row that says who paid (since 2026-09-28) is counted per provider; an older row is
    // attributed to its searchTransport, as it always was.
    const by = row.searchesOn && typeof row.searchesOn === 'object' ? row.searchesOn : null;
    const used = by
      ? (provider ? Number(by[provider] ?? 0) : Object.values(by).reduce((sum, n) => sum + Number(n || 0), 0))
      : Number(row.searchesUsed);
    if (!Number.isFinite(used) || used <= 0) continue;
    if (!by && provider && row.searchTransport !== provider) continue;
    const at = Date.parse(row.at);
    if (!Number.isFinite(at)) continue;
    if (by) for (const [name, n] of Object.entries(by)) { if (Number(n) > 0) providers.add(name); }
    else if (row.searchTransport) providers.add(row.searchTransport);
    if (at >= hourAgo) lastHour += used;
    if (at >= monthStart) thisMonth += used;
    if (at >= monthStart && Number.isFinite(Number(row.searchCreditsEstimate))) creditsEstimate += Number(row.searchCreditsEstimate);
  }

  return {
    lastHour,
    thisMonth,
    providers: [...providers],
    // Search credits this month as the adapters ESTIMATED them - never a vendor's count.
    creditsEstimate,
    perHourCap: FREE_TIER_PER_HOUR,
    perMonthCap: FREE_TIER_PER_MONTH,
    // Named so nobody reads these numbers as the vendor's.
    // Per project: the usage file lives in research/raw/ (Found 2026-09-27: this said "this box").
    caveat: 'counted from this project\'s own runs on this machine',
    // Of a provider that answers a repeat from a cache of its own, free - SerpAPI (E-09).
    cacheCaveat: 'a repeat served from the provider\'s free cache is counted here but not billed',
  };
}

/**
 * How much of the topic's own vocabulary appears in what was just collected.
 *
 * REPORTED, NEVER ENFORCED, and the measurement that settled that is worth keeping.
 *
 * It exists because a collection can return eight captures about the wrong subject and pass
 * every structural check in the kit. On 2026-09-22 a run on the EU Deforestation Regulation
 * returned SEC filings, CFPB regulations and California water boards - the search had
 * matched the word "regulation" - and `preflight` had nothing to say, because no check asks
 * whether the evidence is about the topic.
 *
 * Two thresholds were measured against that failure and every committed corpus here:
 *
 *   PER CAPTURE, share >= 0.5: rejected. It flags RFC 9728 in the agent-interface corpus,
 *   which never says "MCP" - and not saying it is exactly what makes it an independent
 *   witness. The rule would punish the best evidence in the corpus.
 *
 *   PER CORPUS, at least one capture >= 0.5: rejected too, and this is the decisive one.
 *   `delivery-architecture` scores max 0.25 with zero strong captures - IDENTICAL to the
 *   failure - because its topic is "How Fetchproof should be delivered to a non-technical
 *   user" and its evidence is GitHub Actions documentation. Semantically related, lexically
 *   disjoint. No threshold separates that from a corpus about the wrong subject entirely.
 *
 * Telling those apart needs meaning, which ADR-0013 refuses. So the number is printed at the
 * moment it helps - right after collecting, before anyone has read the pages - and decides
 * nothing. A reviewer seeing 0.25 on a fresh collection knows to check the URLs; on the EUDR
 * run that is precisely the step that caught it, performed by hand.
 *
 * A HIGH SCORE MEANS NOTHING WHEN THE TOPIC IS MADE OF COMMON WORDS, and that is not
 * hypothetical either. The first real use after shipping was a collection on Tavily's terms,
 * topic "...data retention training on inputs outputs zero retention enterprise tier opt
 * out". It reported **0.92, eight of eight above threshold** - on a corpus where SEVEN OF
 * EIGHT captures were generic "zero data retention" marketing from unrelated vendors and
 * only `tavily.com/terms` was on topic. Every one of those pages genuinely contains "data",
 * "retention", "training", "zero" and "enterprise", so the arithmetic was right and the
 * signal was useless.
 *
 * So the number is informative in ONE direction only: a low score is worth investigating,
 * and a high score is worth nothing unless the topic carried distinctive terms. `deforestation`
 * and `2023/1115` are distinctive; `data` and `service` are not, and this function cannot
 * tell the difference without a corpus-wide notion of rarity it does not have.
 */
const TOPIC_STOPWORDS = new Set(['the', 'a', 'an', 'of', 'for', 'and', 'or', 'to', 'in', 'on',
  'at', 'by', 'after', 'before', 'current', 'date', 'with', 'from', 'is', 'are', 'as', 'eu',
  'its', 'it', 'this', 'that', 'how', 'what', 'when', 'does', 'do', 'can', 'not', 'without',
  'versus', 'vs', 'should', 'be', 'was', 'were', 'has', 'have', 'than', 'they', 'their']);

export function topicTerms(topic) {
  return [...new Set(String(topic ?? '').toLowerCase()
    .replace(/[^a-z0-9/.-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean))]
    .filter((word) => word.length > 2 && !TOPIC_STOPWORDS.has(word));
}

/**
 * `{ terms, best, strong }` over the given capture bodies, or `null` when the topic carries
 * too few distinctive terms to say anything - which is not the same as a low score.
 */
export function topicMatch(topic, bodies) {
  const terms = topicTerms(topic);
  if (terms.length < 3 || !bodies.length) return null;
  const shares = bodies.map((body) => {
    const lower = String(body ?? '').toLowerCase();
    return terms.filter((term) => lower.includes(term)).length / terms.length;
  });
  return {
    terms: terms.length,
    best: Math.max(...shares),
    strong: shares.filter((share) => share >= 0.5).length,
  };
}
