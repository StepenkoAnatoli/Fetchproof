// requests.mjs - a builder's fact request as a file, and what the collector does with it (ADR-0148).
//
// The builder decides WHAT is collected; the collector alone fetches it (ADR-0010). A request is
// one JSON file, `research/requests/<id>.json`, written by the builder - an AI agent or a
// person - and carried by git. It is the `fact-request` skill's request in machine-readable
// form. This module holds no I/O beyond the project's own files: it validates a request, writes
// it into the contract and plan.json, writes the plan for that one run, and records the result
// beside the request. Running the collection is `lib/auto-collect.mjs`.
//
// A request is untrusted input that arrived over git, so it is checked before anything reads it
// as an instruction: a fixed set of fields, bounded sizes, http(s) pages only, and no page on
// this machine's own network - the collector must not be talked into fetching its own panel or
// a cloud metadata endpoint (ADR-0110).

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { HEADERS, parseJson, readJson, readText, writeJson, today, nowIso } from './core.mjs';
import { duplicateKey, parseTable, appendRow, assertTablesWritable } from './corpus.mjs';
import { DEPTH_SCRAPES, readPlan, taggedRequest } from './research-run.mjs';
import { internalTarget, isInternal } from './http-transport.mjs';
import { configPath } from './machine.mjs';
import { withLockFile } from './provenance.mjs';

export const REQUESTS_DIR = 'research/requests';
export const REQUEST_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const MAX_REQUEST_BYTES = 16 * 1024;

/** The fields a request may carry, and the most of each. Anything else is refused. */
export const REQUEST_LIMITS = Object.freeze({
  fact: 300,
  blocks: 300,
  topic: 200,
  urls: 10,
  queries: 5,
  query: 200,
  prefer: 10,
  preferEntry: 100,
  maxPages: 25,
});
const FIELDS = new Set(['fact', 'blocks', 'urls', 'queries', 'prefer', 'unknown', 'maxPages', 'topic']);

/** The auto-collect settings, machine-local beside the machine config: no key is in them. */
export const AUTO_COLLECT_DEFAULTS = Object.freeze({
  mode: 'off',
  perRequestPages: 4,
  dailyPages: 20,
  intervalMinutes: 5,
  topicsFolder: '',
});
export const AUTO_COLLECT_MODES = Object.freeze(['off', 'auto']);

const text = (v) => typeof v === 'string' && v.trim() !== '';

/** Why `url` may not be requested, or '' when it may. Judged by spelling; the transports judge the address. */
export function urlProblem(url) {
  let u;
  try { u = new URL(String(url)); } catch { return 'is not a URL'; }
  if (!['http:', 'https:'].includes(u.protocol)) return 'is not http or https';
  if (u.username || u.password) return 'carries a user name or password';
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) return 'is this machine';
  if (net.isIP(host) && isInternal(host)) return 'is an internal address';
  return '';
}

/**
 * Every reason `request` (the parsed file) cannot be collected; [] when it can. `perRequestPages`
 * is the collector's cap: a request asking for more is refused, not quietly trimmed, so the
 * builder learns the limit instead of receiving less than it asked for.
 */
export function requestProblems(request, { perRequestPages = AUTO_COLLECT_DEFAULTS.perRequestPages } = {}) {
  const out = [];
  if (!request || typeof request !== 'object' || Array.isArray(request)) return ['the request must be a JSON object'];
  for (const key of Object.keys(request)) if (!FIELDS.has(key)) out.push(`unknown field "${key}" - a request has ${[...FIELDS].join(', ')}`);
  for (const key of ['fact', 'blocks']) {
    if (!text(request[key])) out.push(`"${key}" is required text`);
    else if (request[key].length > REQUEST_LIMITS[key]) out.push(`"${key}" is longer than ${REQUEST_LIMITS[key]} characters - name one fact`);
  }
  if (request.topic !== undefined && (!text(request.topic) || request.topic.length > REQUEST_LIMITS.topic)) {
    out.push(`"topic" must be text of at most ${REQUEST_LIMITS.topic} characters`);
  } else if (request.topic !== undefined && /[\r\n]/.test(request.topic)) {
    // Refused at intake, as new-project refuses it (#293), not recorded failed after approval.
    out.push('"topic" must be one line');
  }
  if (request.unknown !== undefined && !(typeof request.unknown === 'string' && /^U-\d+$/.test(request.unknown))) {
    out.push('"unknown" must name a contract row such as "U-3"');
  }
  if (request.unknown !== undefined && request.topic !== undefined) out.push('"unknown" names a row of THIS project; a new topic has no rows yet');
  const urls = request.urls ?? [];
  const queries = request.queries ?? [];
  const prefer = request.prefer ?? [];
  if (!Array.isArray(urls)) out.push('"urls" must be a list of pages');
  else {
    if (urls.length > REQUEST_LIMITS.urls) out.push(`at most ${REQUEST_LIMITS.urls} urls`);
    urls.forEach((url, i) => { const why = urlProblem(url); if (why) out.push(`urls[${i}] ${why}: ${String(url).slice(0, 200)}`); });
  }
  if (!Array.isArray(queries)) out.push('"queries" must be a list of search queries');
  else {
    if (queries.length > REQUEST_LIMITS.queries) out.push(`at most ${REQUEST_LIMITS.queries} queries`);
    queries.forEach((q, i) => { if (!text(q) || q.length > REQUEST_LIMITS.query) out.push(`queries[${i}] must be text of at most ${REQUEST_LIMITS.query} characters`); });
  }
  if (!Array.isArray(prefer)) out.push('"prefer" must be a list of domains');
  else {
    if (prefer.length > REQUEST_LIMITS.prefer) out.push(`at most ${REQUEST_LIMITS.prefer} prefer entries`);
    prefer.forEach((p, i) => {
      if (typeof p !== 'string' || p.length > REQUEST_LIMITS.preferEntry || !/^[a-z0-9.-]+(\/\S*)?$/i.test(p)) out.push(`prefer[${i}] must be a domain such as "docs.example.com"`);
    });
  }
  if (Array.isArray(urls) && Array.isArray(queries) && !urls.length && !queries.length) out.push('give the owner page in "urls", or "queries" to search for it');
  if (request.maxPages !== undefined) {
    if (!Number.isInteger(request.maxPages) || request.maxPages < 1 || request.maxPages > REQUEST_LIMITS.maxPages) {
      out.push(`"maxPages" must be a whole number from 1 to ${REQUEST_LIMITS.maxPages}`);
    } else if (request.maxPages > perRequestPages) {
      out.push(`"maxPages" ${request.maxPages} is over this collector's budget of ${perRequestPages} page(s) a request`);
    }
  }
  return out;
}

/** Resolve builder-supplied hosts before collection; the fetch transport still guards rebinding. */
export async function requestProblemsResolved(request, { resolveInternal = internalTarget, ...options } = {}) {
  const out = requestProblems(request, options);
  if (!Array.isArray(request?.urls)) return out;
  for (const [i, value] of request.urls.entries()) {
    const problem = urlProblem(value);
    if (problem) continue;
    const host = new URL(value).hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) continue;
    const internal = await resolveInternal(host);
    if (internal) out.push(`urls[${i}] ${internal}`);
  }
  return out;
}

/** The pages one request may spend: what it asked for, or the collector's cap. */
export function requestPages(request, perRequestPages) {
  return Number.isInteger(request?.maxPages) ? Math.min(request.maxPages, perRequestPages) : perRequestPages;
}

/** True when `file` is a symbolic link, dangling or not. */
function isSymlink(file) {
  try { return fs.lstatSync(file).isSymbolicLink(); } catch { return false; }
}

/** Refuse to write a collector-owned file through a link: `writeText` follows link targets. */
function refuseSymlink(file) {
  if (isSymlink(file)) throw new Error(`${path.basename(file)} is a symbolic link - the collector does not write through links`);
}

/** Reject linked path components under the project before reading or writing collector files. */
function refuseLinkedPath(project, relative) {
  let current = path.resolve(project);
  const root = current;
  for (const part of relative.split(/[\\/]+/).filter(Boolean)) {
    current = path.join(current, part);
    if (isSymlink(current)) throw new Error(`${path.relative(root, current)} is a symbolic link - the collector does not read or write through links`);
  }
}

/**
 * Every request in the project, oldest name first: `{ id, file, request, parseError, result }`.
 * A name that is not an id is listed with `ignored` and never read - the result file it would
 * need could not be named safely. So is a request that is, or whose `.plan.json`/`.result.json`
 * is, a symbolic link: a link committed by a builder would make the collector read or overwrite
 * a file of its own machine.
 */
export function listRequests(project) {
  const dir = path.join(project, REQUESTS_DIR);
  if (['research', REQUESTS_DIR].some((p) => isSymlink(path.join(project, p)))) return [];
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort(); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (/\.(result|plan)\.json$/.test(name)) continue;
    const id = name.slice(0, -'.json'.length);
    const file = path.join(dir, name);
    if (!REQUEST_ID.test(id)) { out.push({ id, file, ignored: 'the name must be lower-case letters, digits and dashes' }); continue; }
    const linked = [file, path.join(dir, `${id}.plan.json`), path.join(dir, `${id}.result.json`)].filter(isSymlink);
    if (linked.length) { out.push({ id, file, ignored: `${linked.map((f) => path.basename(f)).join(', ')} is a symbolic link` }); continue; }
    let request = null;
    let parseError = '';
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* listed, then unreadable */ }
    if (size > MAX_REQUEST_BYTES) parseError = `the file is larger than ${MAX_REQUEST_BYTES} bytes`;
    else {
      try { request = JSON.parse(readText(file, '')); } catch (err) { parseError = `does not parse as JSON (${err.message})`; }
    }
    out.push({ id, file, request, parseError, result: readJson(path.join(dir, `${id}.result.json`), null) });
  }
  return out;
}

/** The status of a contract unknown, or '' when it is not present. */
export function contractUnknownStatus(project, id) {
  const table = parseTable(readText(path.join(project, 'research', 'DISCOVERY.md'), ''), HEADERS.unknowns);
  const row = table.rows.find((entry) => String(entry.cells[0] ?? '').trim() === id);
  return String(row?.cells[3] ?? '').trim().toUpperCase();
}

/**
 * The contract row an earlier run of request `id` allocated, or ''. A request is processed again
 * when its result is untrusted here (the builder edited it, another collector, a restored
 * checkout), and the builder who wrote it never learned the row's id, so the row is found in
 * what the collector wrote into research/plan.json: the entries it added for the request carry
 * `U-n request <id>` in `why`. Never the request's own `<id>.plan.json`: it sits in the
 * builder's folder, and a builder's copy must not choose a row or delete an entry. Found
 * 2026-10-11 (#322): every re-run added another OPEN row for the same fact, and the gate failed
 * on the first one for good. The tag is read by `taggedRequest`, which the plan check shares.
 */
function earlierUnknown(plan, id) {
  for (const entry of [...plan.urls, ...plan.queries]) {
    const m = taggedRequest(entry?.why);
    if (m && m[2] === id) return m[1];
  }
  return '';
}

/**
 * Write the request into the project: its contract row (the row it names, the row an earlier
 * run of the same request made, or a new OPEN row), its entries in plan.json - replacing the
 * entries an earlier run of it wrote - and the plan for this run alone. Returns
 * `{ unknown, planFile }`; throws when the row it names does not exist, or is CLOSED.
 */
export function applyRequest(project, id, request, pages) {
  const planFile = `${REQUESTS_DIR}/${id}.plan.json`;
  refuseLinkedPath(project, 'research/DISCOVERY.md');
  refuseLinkedPath(project, 'research/plan.json');
  refuseLinkedPath(project, planFile);
  const planPath = path.join(project, 'research', 'plan.json');
  let plan;
  try {
    const source = readText(planPath);
    if (source === null) throw new Error('research/plan.json is missing');
    const duplicate = duplicateKey(source);
    if (duplicate) throw new Error(`research/plan.json ${duplicate}`);
    plan = parseJson(source);
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('research/plan.json must be a JSON object');
  } catch (err) {
    throw new Error(`cannot apply request: ${err.message}`);
  }
  // A contract the reader stops in above rows GitHub shows is refused, before a row is written or
  // a plan: the ids below the stop are not read, and the next one was a second U-2 (re-review of
  // 88fe19a, 2026-11-07, F1).
  assertTablesWritable(project, [['research/DISCOVERY.md', HEADERS.unknowns]]);
  const unknownRows = parseTable(readText(path.join(project, 'research', 'DISCOVERY.md'), ''), HEADERS.unknowns).rows;
  const ids = unknownRows.map((row) => String(row.cells[0] ?? '').trim()).filter(Boolean);
  plan.queries = Array.isArray(plan.queries) ? plan.queries : [];
  plan.urls = Array.isArray(plan.urls) ? plan.urls : [];
  const earlier = earlierUnknown(plan, id);
  // A row the operator has since deleted is not reused; the request gets a new one.
  let unknown = request.unknown || (ids.includes(earlier) ? earlier : '');
  if (unknown) {
    const row = unknownRows.find((entry) => String(entry.cells[0] ?? '').trim() === unknown);
    if (!row) throw new Error(`${unknown} is not a row of research/DISCOVERY.md`);
    if (String(row.cells[3] ?? '').trim().toUpperCase() === 'CLOSED') {
      throw new Error(`${unknown} is already CLOSED; a request cannot add searches to a closed unknown`);
    }
  } else {
    const next = ids.reduce((max, v) => Math.max(max, Number(/^U-(\d+)$/.exec(v)?.[1] ?? 0)), 0) + 1;
    unknown = `U-${next}`;
    appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, [unknown, request.fact.trim(), request.blocks.trim(), 'OPEN', '']);
  }
  const why = `${unknown} request ${id}`;
  const prefer = request.prefer ?? [];
  // Searches carry the request's tag as pages do, so a later run can find and replace them.
  const queries = (request.queries ?? []).map((q) => ({ q: q.trim(), why, ...(prefer.length ? { prefer } : {}) }));
  const urls = (request.urls ?? []).map((url) => ({ url, why, type: 'P' }));

  // An earlier run's entries are replaced, not added to. Only the entries this request added
  // carry its tag: a search the operator had already planned was never added, so it stays.
  plan.urls = plan.urls.filter((e) => taggedRequest(e?.why)?.[2] !== id);
  plan.queries = plan.queries.filter((e) => taggedRequest(e?.why)?.[2] !== id);
  for (const q of queries) if (!plan.queries.some((e) => (typeof e === 'string' ? e : e?.q) === q.q)) plan.queries.push(q);
  for (const u of urls) if (!plan.urls.some((e) => (typeof e === 'string' ? e : e?.url) === u.url)) plan.urls.push(u);
  writeJson(planPath, plan);

  const base = readPlan(project);
  const depth = Object.entries(DEPTH_SCRAPES).find(([, n]) => n >= pages)?.[0] ?? 'deep';
  writeJson(path.join(project, planFile), {
    topic: base.topic,
    depth,
    refreshDays: base.refreshDays,
    limit: base.limit,
    perQuery: base.perQuery,
    maxScrapes: pages,
    prefer: base.prefer,
    queries,
    urls,
  });
  return { unknown, planFile };
}

/** Record what became of a request, beside it, so the builder reads the answer after a pull. */
export function writeResult(project, id, result) {
  const file = path.join(project, REQUESTS_DIR, `${id}.result.json`);
  refuseSymlink(file);
  writeJson(file, { id, at: nowIso(), ...result });
  return file;
}

// ---------------------------------------------------------------- settings and the daily meter

export function autoCollectPath(env = process.env) {
  return path.join(path.dirname(configPath(env)), 'fetchproof.autocollect.json');
}

/** The meter's lock: beside the meter, so it is machine-local where the meter is (ADR-0237). */
function meterLockPath(env) {
  return path.join(path.dirname(configPath(env)), 'fetchproof.autocollect.lock');
}

/** What the meter's lock refusals say; the codes are the collector's, LOCK_HELD and LOCK_STUCK. */
const METER_WORDS = Object.freeze({
  lock: "the daily page meter's lock",
  section: "the daily page meter's lock",
  outcome: 'The meter was not changed.',
  holder: 'fetchproof process',
  slow: 'a slow meter write',
});

/**
 * How long a meter write waits on another process's: a holder reads and writes one small file, so
 * contention ends in milliseconds, and the panel waits with its page unanswered (ADR-0237).
 */
const METER_WAIT_MS = 10_000;

/**
 * The start of the name of a trusted-result record waiting beside the meter: one the meter refused
 * to take in, or one a write is about to take in (ADR-0237's amendment). Machine-local where the
 * meter is.
 */
const PENDING_TRUST = 'fetchproof.autocollect.trust-';

/** Where the record trusting `key`'s result waits beside the meter: one file a key, so a later record replaces an earlier one. */
function pendingTrustPath(env, key) {
  const name = `${PENDING_TRUST}${crypto.createHash('sha256').update(key).digest('hex').slice(0, 16)}.json`;
  return path.join(path.dirname(configPath(env)), name);
}

/** The records a waiting file holds, `{ key: { requestHash, resultHash } }`, or null when it holds none the kit can read. */
function trustRecords(text) {
  let parsed;
  try { parsed = parseJson(text ?? ''); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const records = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value && typeof value.requestHash === 'string' && typeof value.resultHash === 'string') {
      records[key] = { requestHash: value.requestHash, resultHash: value.resultHash };
    }
  }
  return Object.keys(records).length ? records : null;
}

/** Every record waiting beside the meter, with the text it was read from. A file that holds none is left alone. */
function waitingTrust(env) {
  const dir = path.dirname(configPath(env));
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => n.startsWith(PENDING_TRUST) && n.endsWith('.json')).sort()) {
    const file = path.join(dir, name);
    const text = readText(file, null);
    const records = trustRecords(text);
    if (records) out.push({ file, text, records });
  }
  return out;
}

/**
 * The meter as stored, or why the kit cannot read it. No file is the defaults: `{ stored: {} }`. A
 * file that is there and cannot be read - not a file, refused, not JSON, JSON that is not an object
 * - is `{ stored: {}, unreadable: { line, remedy } }`, and is never written over (the phase-2 review
 * of the locks, 2026-11-09, F2; ADR-0237's amendment): `readJson(file, {})` read all of them as an
 * empty meter, and the next write saved that - the cap and today's spend back to the defaults, the
 * pause gone, and every trusted result dropped, so each request the collector had answered was
 * processed again.
 */
function readStoredMeter(env) {
  const file = autoCollectPath(env);
  const unreadable = (what, held = false) => ({
    stored: {},
    unreadable: {
      line: `the daily page meter cannot be read: ${file} ${what}`,
      remedy: `Auto-collect writes nothing to it and collects nothing until it can be read. ${held
        ? 'Another program may be holding it, or this account may not be allowed to read it; nothing in it is lost, and the next write tries again.'
        : 'Repair it - one JSON object, as the panel saves it - or delete it to start again from the defaults: deleting it forgets today\'s spend, the pause and which results this collector wrote, and those requests are then collected again.'}`,
    },
  });
  let stat;
  try {
    stat = fs.statSync(file);
  } catch (err) {
    return err.code === 'ENOENT' ? { stored: {}, unreadable: null } : unreadable(`(${err.code ?? err.message})`, true);
  }
  if (!stat.isFile()) return unreadable(`is ${stat.isDirectory() ? 'a directory' : 'not a file'}, not the meter's JSON file`);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { return unreadable(`(${err.code ?? err.message})`, true); }
  let stored;
  try { stored = parseJson(text); } catch (err) { return unreadable(`does not parse as JSON (${err.message})`); }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return unreadable(`holds ${Array.isArray(stored) ? 'a JSON array' : stored === null ? 'JSON null' : `a JSON ${typeof stored}`}, not a JSON object`);
  }
  return { stored, unreadable: null };
}

/**
 * Read the meter, change it and write it back as one step against every other process
 * (independent audit 2026-11-04, FP-052 (E-9); ADR-0237). Every writer of the file goes through
 * here, and `writeAutoCollect` has no other caller: two processes reserving at once were both
 * admitted - each read room for its pages and no pause before either wrote - and a writer that
 * read before another's change put the file back without it. The step is synchronous and the lock
 * is never held across an await, so the panel's own process cannot wait on itself: its `running`
 * lock is held across a whole collection and this one never is, and nothing that holds this one
 * waits for `running`. A refusal of the lock carries status 409, so the panel shows its words.
 * Readers take no lock: `writeText` replaces the file whole, so a reader sees the meter before a
 * change or after it.
 *
 * A meter the kit cannot read is refused, `METER_UNREADABLE` with status 409, and nothing is
 * written (F2 above). Every trusted-result record waiting beside the meter is taken in by the write,
 * then removed - unless a later record replaced it meanwhile, which the next write takes in.
 */
function changeMeter(env, change) {
  try {
    return withLockFile(meterLockPath(env), () => {
      const read = readStoredMeter(env);
      if (read.unreadable) {
        throw Object.assign(new Error(`${read.unreadable.line}. The meter was not changed.\n${read.unreadable.remedy}`), { code: 'METER_UNREADABLE', status: 409 });
      }
      const state = shapeMeter(read);
      const waiting = waitingTrust(env);
      for (const { records } of waiting) Object.assign(state.trustedResults, records);
      const result = change(state);
      writeAutoCollect(state, env);
      for (const { file, text } of waiting) {
        if (readText(file, null) !== text) continue;
        try { fs.rmSync(file, { force: true }); } catch { /* left: the next write takes it in again, which changes nothing */ }
      }
      return result;
    }, { words: METER_WORDS, waitMs: METER_WAIT_MS });
  } catch (err) {
    if (err?.code === 'LOCK_HELD' || err?.code === 'LOCK_STUCK') err.status ??= 409;
    throw err;
  }
}

/** Why `patch` is not a valid settings change, or ''. */
export function settingsProblem(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return 'settings must be an object';
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'mode') { if (!AUTO_COLLECT_MODES.includes(value)) return `mode must be one of ${AUTO_COLLECT_MODES.join(', ')}`; continue; }
    if (key === 'perRequestPages') { if (!Number.isInteger(value) || value < 1 || value > REQUEST_LIMITS.maxPages) return `perRequestPages must be 1 to ${REQUEST_LIMITS.maxPages}`; continue; }
    if (key === 'dailyPages') { if (!Number.isInteger(value) || value < 0 || value > 1000) return 'dailyPages must be 0 to 1000'; continue; }
    if (key === 'intervalMinutes') { if (!Number.isInteger(value) || value < 1 || value > 1440) return 'intervalMinutes must be 1 to 1440'; continue; }
    if (key === 'topicsFolder') {
      if (typeof value !== 'string' || value.length > 200) return 'topicsFolder must be a folder inside the repository';
      const v = value.trim().replace(/\\/g, '/');
      if (v && (v.startsWith('/') || /^[a-z]:/i.test(v) || v.split('/').some((s) => s === '..' || s === '.') || !/^[A-Za-z0-9._/-]+$/.test(v))) {
        return 'topicsFolder is a path relative to the repository, such as "projects" - no "..", no drive, no leading slash';
      }
      if (v.split('/').some((part) => part.toLowerCase() === '.git')) return 'topicsFolder cannot name Git metadata';
      continue;
    }
    return `unknown setting "${key}"`;
  }
  return '';
}

/**
 * The settings and the meter. `problem` is '' when the file is read, or there is none; otherwise it
 * names the file, why the kit cannot read it and the remedy, the rest are the defaults, and every
 * writer refuses (`changeMeter`). Readers do not throw: the panel shows the problem, and a cycle
 * stops on it.
 */
export function readAutoCollect(env = process.env) {
  return shapeMeter(readStoredMeter(env));
}

function shapeMeter({ stored, unreadable }) {
  const settings = { ...AUTO_COLLECT_DEFAULTS };
  for (const key of Object.keys(AUTO_COLLECT_DEFAULTS)) {
    if (stored[key] !== undefined && !settingsProblem({ [key]: stored[key] })) settings[key] = stored[key];
  }
  const day = today();
  const spent = stored.spent && stored.spent.day === day && Number.isInteger(stored.spent.pages) ? stored.spent.pages : 0;
  const trustedResults = stored.trustedResults && typeof stored.trustedResults === 'object' && !Array.isArray(stored.trustedResults)
    ? stored.trustedResults : {};
  return {
    settings, spent: { day, pages: spent }, paused: typeof stored.paused === 'string' ? stored.paused : '', trustedResults,
    problem: unreadable ? `${unreadable.line}. ${unreadable.remedy}` : '',
  };
}

function writeAutoCollect(state, env) {
  writeJson(autoCollectPath(env), { ...state.settings, spent: state.spent, paused: state.paused, trustedResults: state.trustedResults ?? {} });
}

function resultTrustKey(project, id) {
  return JSON.stringify([path.resolve(project), id]);
}

function fileHash(file) {
  const contents = readText(file, null);
  return typeof contents === 'string'
    ? crypto.createHash('sha256').update(contents.replace(/\r\n/g, '\n')).digest('hex')
    : '';
}

/**
 * What a trusted-result record binds: the hashes of request `id` and of its result as they are now,
 * `{ requestHash, resultHash }`, or null while either cannot be read. The collector takes them as it
 * writes the result, so a record it can write only at a later check binds the result it wrote, not
 * whatever the pulls since have left on disk (round 2 of the phase-2 review of the locks, 2026-11-10,
 * F2; ADR-0237's amendment of 2026-11-10).
 */
export function resultHashes(project, id) {
  const requestHash = fileHash(path.join(project, REQUESTS_DIR, `${id}.json`));
  const resultHash = fileHash(path.join(project, REQUESTS_DIR, `${id}.result.json`));
  return requestHash && resultHash ? { requestHash, resultHash } : null;
}

/**
 * Remember collector-written results outside the shared repository, bound to their request.
 *
 * The record is written beside the meter first, as a file of its own, and then taken into the meter
 * (`changeMeter`). A meter write refused after the research child ran - its lock held past the wait,
 * the meter unreadable - threw away the record, and with it the only proof that the collector wrote
 * the result: a later cycle read the result as a builder's, ignored it and collected the request
 * again, its searches paid again (the phase-2 review of the locks, 2026-11-09, F1; ADR-0237's
 * amendment). Now the record waits beside the meter, `isTrustedResult` reads it there, and the next
 * meter write takes it in. The meter's refusal is still thrown, for the caller to report; a record
 * that could not be written beside the meter either is lost with it, and `isTrustedResult` says so.
 *
 * `besideOnly` writes the record beside the meter and stops there, throwing nothing: for a caller
 * whose meter write was refused a moment ago, which would otherwise sit out the lock's whole wait
 * again for a record the next write takes in anyway.
 *
 * `hashes` are what the record binds, as `resultHashes` gave them when the result was written; by
 * default they are taken now. A caller writing the record at a later check passes the ones it took
 * then: hashed again, the record bound a request the builder had changed since to the old result, and
 * a result the builder wrote to the collector's name (round 2 of the phase-2 review, F2).
 */
export function recordTrustedResult(project, id, env = process.env, { besideOnly = false, hashes = resultHashes(project, id) } = {}) {
  if (!hashes) return false;
  const { requestHash, resultHash } = hashes;
  const key = resultTrustKey(project, id);
  let kept = true;
  try { writeJson(pendingTrustPath(env, key), { [key]: { requestHash, resultHash } }); } catch { kept = false; /* the meter's write below is all there is */ }
  if (besideOnly) return kept;
  changeMeter(env, (state) => { state.trustedResults[key] = { requestHash, resultHash }; });
  return true;
}

/**
 * A result arriving over git is not authoritative unless this collector recorded it locally: in the
 * meter, or in a record still waiting beside it. A meter the kit cannot read holds no record here.
 */
export function isTrustedResult(project, id, env = process.env) {
  const key = resultTrustKey(project, id);
  const requestHash = fileHash(path.join(project, REQUESTS_DIR, `${id}.json`));
  const resultHash = fileHash(path.join(project, REQUESTS_DIR, `${id}.result.json`));
  if (!requestHash || !resultHash) return false;
  const matches = (trusted) => Boolean(trusted && trusted.requestHash === requestHash && trusted.resultHash === resultHash);
  return matches(readAutoCollect(env).trustedResults[key]) || matches(trustRecords(readText(pendingTrustPath(env, key), null))?.[key]);
}

export function saveAutoCollect(patch, env = process.env) {
  const problem = settingsProblem(patch);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  return changeMeter(env, (state) => {
    state.settings = { ...state.settings, ...patch };
    if (typeof state.settings.topicsFolder === 'string') state.settings.topicsFolder = state.settings.topicsFolder.trim().replace(/\\/g, '/');
    return state;
  });
}

/** Add today's pages to the meter. */
export function recordSpend(pages, env = process.env) {
  return changeMeter(env, (state) => {
    state.spent.pages += Math.max(0, Number(pages) || 0);
    return state;
  });
}

/**
 * Admit `pages` against today's cap and pause the queue until they are settled. The pause is what
 * holds a second collection back while this one runs; the meter's lock makes reading it and
 * setting it one step, so two processes cannot both find it clear (ADR-0237).
 *
 * The pause is this reservation's own: `pauseReason` and a nonce. `settleCollection` clears the
 * pause only while it is its reservation's, and two reservations given the same words - a request
 * of one id and page count in two projects, collected by two panels while the operator pressed
 * Resume - shared it, so the first to settle cleared the other's while that one still ran (the
 * phase-2 review of the locks, 2026-11-09, F6). A refusal carries status 409, so the panel shows
 * its words, where Check now answered only "the panel hit an error" (F4 of the same review).
 */
export function reserveCollection(pages, pauseReason, env = process.env) {
  if (!Number.isSafeInteger(pages) || pages < 0 || pages > REQUEST_LIMITS.maxPages || !pauseReason) {
    throw new Error('invalid collection reservation');
  }
  const nonce = crypto.randomBytes(4).toString('hex');
  return changeMeter(env, (state) => {
    if (state.paused) throw Object.assign(new Error('auto-collect is paused; collection was not started'), { status: 409 });
    if (state.spent.pages + pages > state.settings.dailyPages) {
      throw Object.assign(new Error('the daily page allowance changed; collection was not started'), { status: 409 });
    }
    const reservation = { day: state.spent.day, pages, pauseReason: `${String(pauseReason)} (reservation ${nonce})`, settled: false };
    state.spent.pages += pages;
    state.paused = reservation.pauseReason;
    return reservation;
  });
}

export function settleCollection(reservation, measured, pauseReason = '', env = process.env) {
  if (reservation.settled) return readAutoCollect(env);
  if (measured !== null && (!Number.isSafeInteger(measured) || measured < 0 || measured > reservation.pages)) {
    throw new Error('invalid collection settlement');
  }
  const settled = changeMeter(env, (state) => {
    const charged = measured ?? reservation.pages;
    const sameDay = state.spent.day === reservation.day;
    if (sameDay && state.spent.pages >= reservation.pages) state.spent.pages -= reservation.pages - charged;
    else state.spent.pages += charged;
    let nextPause = String(pauseReason);
    if (measured === null && !nextPause) nextPause = reservation.pauseReason;
    if (!sameDay && state.spent.pages > state.settings.dailyPages && !nextPause) {
      nextPause = 'collection crossed the daily meter boundary; its completion-day charge exceeds today\'s cap. Inspect the run before pressing Resume.';
    }
    if (state.paused === reservation.pauseReason || (!state.paused && nextPause)) state.paused = nextPause;
    return state;
  });
  reservation.settled = true;
  return settled;
}

/** Stop auto-collect until the operator resumes it; '' resumes. */
export function setPaused(reason, env = process.env) {
  return changeMeter(env, (state) => {
    state.paused = String(reason ?? '');
    return state;
  });
}
