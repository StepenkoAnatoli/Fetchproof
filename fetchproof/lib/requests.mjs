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
import { HEADERS, parseJson, readText, readFileState, readDocument, readDocumentState, notText, readTextOrAbsent, writeJson, writeText, removeFile, today, nowIso, ownPath } from './core.mjs';
import { duplicateKey, parseTable, appendRow, assertTablesWritable, hiddenLines } from './corpus.mjs';
import { DEPTH_SCRAPES, planFrom, taggedRequest, heldKeyProblems } from './research-run.mjs';
import { internalTarget, internalBySpelling } from './http-transport.mjs';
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
  // Searches a day of a provider that may charge for one (ADR-0300).
  dailySearches: 30,
  intervalMinutes: 5,
  topicsFolder: '',
});
export const AUTO_COLLECT_MODES = Object.freeze(['off', 'auto']);

const text = (v) => typeof v === 'string' && v.trim() !== '';

/** Why `url` may not be requested, or '' when it may. Judged by spelling; the transports judge the address. */
export function urlProblem(url) {
  // A list of one address reads as that address once it is made a string, and went into plan.json as a list, which no later run
  // could read (the phase-2 review of the collection, 2026-12-26, F12).
  if (typeof url !== 'string') return 'is not text';
  let u;
  try { u = new URL(url); } catch { return 'is not a URL'; }
  if (!['http:', 'https:'].includes(u.protocol)) return 'is not http or https';
  if (u.username || u.password) return 'carries a user name or password';
  return internalBySpelling(u.hostname);
}

/**
 * Every reason `request` (the parsed file) cannot be collected; [] when it can. `perRequestPages`
 * is the collector's cap: a request asking for more is refused, not quietly trimmed, so the
 * builder learns the limit instead of receiving less than it asked for.
 */
export function requestProblems(request, { perRequestPages = AUTO_COLLECT_DEFAULTS.perRequestPages, held } = {}) {
  const out = [];
  if (!request || typeof request !== 'object' || Array.isArray(request)) return ['the request must be a JSON object'];
  const keyed = heldKeyProblems(request, held);
  if (keyed.length) return keyed;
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

/**
 * Reject linked path components under the project before reading or writing collector files: a link on the way, in the
 * project or out of it, and then anything the kit's one rule finds there (`ownPath`: a folder the system resolves
 * elsewhere, ADR-0270), refused `LINK_OUT`, the link named, with the step that ends it - so the request waits, as ADR-0270
 * decision 7 says, until the link is replaced. The collector writes no file of a builder's request through a link that
 * stays in the project either, which the kit's other writers keep: one a pull brings in can name the repository's own
 * hooks. Refused with a plain error, every queued request was refused for good on it, and stayed refused once the link was
 * replaced (the phase-2 review of the locks, round 8, 2026-11-15, F9). The step is worded by what the link is: one that
 * names nothing was told to be replaced "with the file it names", which is not there (round 9, 2026-11-15, F8).
 */
function refuseLinkedPath(project, relative) {
  let current = path.resolve(project);
  const root = current;
  const parts = relative.split(/[\\/]+/).filter(Boolean);
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    if (!isSymlink(current)) continue;
    const named = path.relative(root, current).split(path.sep).join('/');
    const own = index === parts.length - 1 ? 'the file' : 'a folder';
    let names = '';
    let failed = '';
    try { names = fs.statSync(current).isDirectory() ? 'folder' : 'file'; } catch (err) { failed = err?.code ?? ''; }
    const what = failed === 'ENOENT' || failed === 'ENOTDIR' ? 'is a symbolic link that names nothing'
      : failed === 'ELOOP' ? 'is a symbolic link that leads back to itself' : 'is a symbolic link';
    const err = new Error(`${named} ${what} - the collector does not read or write through links`);
    err.code = 'LINK_OUT';
    err.file = current;
    err.unreadable = `${what} - the collector does not read or write through links`;
    err.fix = names ? `replace the link ${named} with the ${names} it names`
      : what === 'is a symbolic link' ? `replace the link ${named} with what it names, or remove it`
        : `remove the link ${named}, or put ${own} of the project in its place`;
    throw err;
  }
  ownPath(root, path.join(root, ...parts));
}

/**
 * The result file of request `id` in `project`, judged on the whole way before anything is spent for the request
 * (`refuseLinkedPath`): a topic request's result was judged only when it was written, once its pages were paid for, so
 * the cycle threw there, no result was written, and the request was collected and paid for again each later day (the
 * phase-2 review of the locks, round 9, 2026-11-15, F3).
 */
export function refuseResultLink(project, id) {
  refuseLinkedPath(project, `${REQUESTS_DIR}/${id}.result.json`);
}

/**
 * The files a builder's request has the collector write - the contract, plan.json and the request's own plan - judged
 * before any is read (`refuseLinkedPath`): asked by `applyRequest`, and by the check before it asks whether the project
 * holds the plan and the contract at all - a link there that names nothing was a project with neither, refused for good.
 */
export function refuseRequestLinks(project, id) {
  for (const rel of ['research/DISCOVERY.md', 'research/plan.json', `${REQUESTS_DIR}/${id}.plan.json`]) refuseLinkedPath(project, rel);
}

/**
 * A file read once, its three answers told apart (`readFileState`, ADR-0252): the text; absent (ENOENT); or
 * why it cannot be read. A reading another program refused for a moment was taken for a request or a result
 * that is not there: an answered request was collected again, its searches paid again, or refused and its
 * result rewritten (round 3 of the phase-2 review of the locks, 2026-11-10, F1; ADR-0237's amendment of that
 * day). Not tried again: a check that cannot read a request leaves it waiting, and the panel lists every 15 s.
 */
const readState = (file, options) => readFileState(file, options);

/** The hash a trusted-result record binds of a file's text: its SHA-256, line endings folded to LF. */
function textHash(text) {
  return crypto.createHash('sha256').update(String(text).replace(/\r\n/g, '\n')).digest('hex');
}

/**
 * The hash a trusted-result record binds of a request as the collector read it (`readState` with
 * `maxBytes`): of its text; of a request over `MAX_REQUEST_BYTES`, of its size alone, for no byte of it is
 * read. Such a request is refused for its size and nothing else, whatever it holds, so its size is all the
 * answer rests on. Each listing - every check, and the panel's status every 15 s - read and hashed it whole,
 * 50 MB in 1.8 s, before the cap was checked (round 4 of the phase-2 review of the locks, 2026-11-10, F4).
 */
function requestHashOf(read) {
  return read.oversized ? textHash(`a request over ${MAX_REQUEST_BYTES} bytes, of ${read.size} bytes`) : textHash(read.text);
}

/**
 * Every request in the project, oldest name first: `{ id, file, request, parseError, result, requestHash }`.
 * A name that is not an id is listed with `ignored` and never read - the result file it would
 * need could not be named safely. So is a request that is, or whose `.plan.json`/`.result.json`
 * is, a symbolic link: a link committed by a builder would make the collector read or overwrite
 * a file of its own machine.
 *
 * `requestHash` is the hash of the request as read here, which a trusted-result record binds: the
 * result answers the request this check read, and is never read back to be recorded (F1 of round 3, as
 * `readState`). A request or a result that is there and cannot be read is listed with `unreadable`,
 * naming the file and why, and the cycle leaves it waiting - neither collected nor refused, so nothing
 * is written beside it - where a refused reading of the result was "no result", and of the request a
 * request that "does not parse as JSON". A request removed since the folder was listed is not listed.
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
    // A request over the cap is refused by its size, looked at and never read (ADR-0110's bounded sizes). One whose bytes are no UTF-8
    // text is refused with the step that ends it, and its hash is of the text a reader makes of them, as before: read so, the
    // letters PowerShell's `Set-Content` had written went into the contract as replacement characters (the phase-2 review of the
    // reader, 2026-12-26, F13).
    const state = readDocumentState(file, { maxBytes: MAX_REQUEST_BYTES });
    const read = state.encoding ? { text: state.lossy } : state;
    if (read.absent) continue;
    const answer = readState(path.join(dir, `${id}.result.json`));
    let request = null;
    let parseError = '';
    if (read.oversized) parseError = `the file is larger than ${MAX_REQUEST_BYTES} bytes`;
    else if (state.encoding) parseError = `${state.unreadable}, ${notText(state).why} - ${notText(state).step}`;
    else if (read.text !== undefined) {
      try { request = parseJson(read.text); } catch (err) { parseError = `does not parse as JSON (${err.message})`; }
    }
    const unreadable = read.unreadable ? `${REQUESTS_DIR}/${name} ${read.unreadable}`
      : answer.unreadable ? `${REQUESTS_DIR}/${id}.result.json ${answer.unreadable}` : '';
    if (unreadable) { out.push({ id, file, request, parseError, result: null, unreadable }); continue; }
    let result = null;
    if (answer.text !== undefined) {
      try { result = parseJson(answer.text); } catch { /* not JSON: no result of the collector's, which writes JSON */ }
    }
    out.push({ id, file, request, parseError, result, requestHash: requestHashOf(read) });
  }
  return out;
}

/**
 * The status of a contract unknown, or '' when it is not present. A contract that is there and cannot be read
 * is refused, `FILE_UNREADABLE` (`readDocument`, ADR-0252): read as the empty text it held no rows, and a
 * resumed request was refused for good as naming "no row of research/DISCOVERY.md", its partial result
 * rewritten and pushed (round 4 of the phase-2 review of the locks, 2026-11-10, F2's class). A contract behind a link is
 * not read: refused `LINK_OUT` as the request's writes refuse it (`refuseLinkedPath`), the resumed request waits - read
 * through, a link out of the project chose the row a partial request resumes (round 8 of that review, 2026-11-15, F9).
 */
export function contractUnknownStatus(project, id) {
  refuseLinkedPath(project, 'research/DISCOVERY.md');
  const table = parseTable(readDocument(path.join(project, 'research', 'DISCOVERY.md'), ''), HEADERS.unknowns);
  const row = table.rows.find((entry) => String(entry.ID ?? '').trim() === id);
  return String(row?.Status ?? '').trim().toUpperCase();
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
 * The ids of unknowns that the project names in `research/`, its captures aside: in `texts`, already read, and in every other
 * Markdown and JSON file. A new row is numbered past them all. Numbered past the contract's own rows, it took the id of a row the
 * contract had lost and the map still cites, or one in a table whose header was gone (the phase-2 review of the reader,
 * 2026-12-26, F17). A number of more than six digits is no id of a contract. `own`, the result of the request itself, says nothing:
 * its row is not there, and the result may be one its builder wrote.
 */
function unknownsNamed(research, texts, own) {
  const apart = ['DISCOVERY.md', 'plan.json', own].map((name) => path.join(research, name));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) return at === path.join(research, 'raw') ? [] : walk(at);
    return entry.isFile() && /\.(?:md|json)$/i.test(entry.name) && !apart.includes(at) ? [readTextOrAbsent(at, '')] : [];
  });
  return [...texts, ...walk(research)].flatMap((text) => text.match(/\bU-\d{1,6}\b/gi) ?? []);
}

/**
 * Write the request into the project: its contract row (the row it names, the row an earlier
 * run of the same request made, or a new OPEN row), its entries in plan.json - replacing the
 * entries an earlier run of it wrote - and the plan for this run alone. Returns
 * `{ unknown, planFile, plan }`, `plan` the run's plan as written; throws when the row it names does
 * not exist, or is CLOSED.
 *
 * Each file is read once, and every reading comes before the first write. A contract or a plan.json that
 * is there and cannot be read is refused, `FILE_UNREADABLE` (`readDocument`, ADR-0252), with nothing
 * written, and the collector leaves the request waiting. The contract was read three times - judged, its
 * ids taken, then read again to add the row - each reading answering the empty text for any failure: all
 * three refused wrote the contract over with its header and the one new row, its build intent and every
 * other unknown gone, and the second alone refused gave the request a second U-1 row. plan.json refused was
 * "research/plan.json is missing", and the request was refused for good. And the plan.json just written was
 * read back for the run's settings, a refused reading giving the defaults (round 4 of the phase-2 review of
 * the locks, 2026-11-10, F1 and F2).
 */
export function applyRequest(project, id, request, pages) {
  const planFile = `${REQUESTS_DIR}/${id}.plan.json`;
  refuseRequestLinks(project, id);
  const planPath = path.join(project, 'research', 'plan.json');
  const source = readDocument(planPath, null);
  const contract = readDocument(path.join(project, 'research', 'DISCOVERY.md'), '');
  let plan;
  try {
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
  assertTablesWritable(project, [['research/DISCOVERY.md', HEADERS.unknowns, contract]]);
  const table = parseTable(contract, HEADERS.unknowns);
  // Rows whose header or delimiter row is gone are no table, so the new row would stand in one of its own below them: once it was
  // closed the gate passed, with an OPEN row above it that no check read (the phase-2 review of the reader, 2026-12-26, F17).
  const lines = table.found ? [] : contract.split(/\r?\n/);
  const { at } = hiddenLines(lines);
  const headless = lines.findIndex((line, i) => !at[i] && /^[^\p{L}\p{N}]*U-\d+(?![\p{L}\p{N}-])[^|]*\|/iu.test(line)) + 1;
  if (headless) {
    throw new Error(`research/DISCOVERY.md:${headless} is a row of unknowns below no header the kit reads, so no check reads it, and a row written now would head a table of its own - `
      + `give those rows the header | ${HEADERS.unknowns.join(' | ')} | over a |---| row, then send the request again`);
  }
  const unknownRows = table.rows;
  const ids = unknownRows.map((row) => String(row.ID ?? '').trim()).filter(Boolean);
  plan.queries = Array.isArray(plan.queries) ? plan.queries : [];
  plan.urls = Array.isArray(plan.urls) ? plan.urls : [];
  const earlier = earlierUnknown(plan, id);
  // Each file written, with its text as read: where a later write is refused, both are put back. The row stayed, not committed, so every later
  // request waited on it, and the request itself was refused for good (the phase-2 review of the reader, 2026-12-26, F10).
  const written = [];
  const writeOr = (rel, value) => {
    try { writeJson(path.join(project, rel), value); } catch (err) {
      for (const [name, text] of written) {
        try { writeText(path.join(project, name), text); } catch { err.leaves = `${name} keeps what this request had written to it.`; }
      }
      throw err;
    }
  };
  // A row the operator has since deleted is not reused; the request gets a new one.
  let unknown = request.unknown || (ids.includes(earlier) ? earlier : '');
  if (unknown) {
    const row = unknownRows.find((entry) => String(entry.ID ?? '').trim() === unknown);
    if (!row) throw new Error(`${unknown} is not a row of research/DISCOVERY.md`);
    if (String(row.Status ?? '').trim().toUpperCase() === 'CLOSED') {
      // "Cannot add searches" was said of a request for one page too, and named no way on (the phase-2 review of the docs, round 4,
      // 2026-12-24, finding 11); the way it then named fetched nothing while the page's capture was fresh (round 5, finding 4).
      throw new Error(`${unknown} is already CLOSED; a request cannot add pages or searches to a closed unknown. To have its fact checked again, send the request under a new id without "unknown" `
        + `once the page's capture is older than the plan's refreshDays (${planFrom(plan).refreshDays}); until then the page is not fetched again, so ask the collector in prose for a freshness-recheck`);
    }
  } else {
    const named = unknownsNamed(path.join(project, 'research'), [contract, source], path.join('requests', `${id}.result.json`));
    const next = [...ids, ...named].reduce((max, v) => Math.max(max, Number(/^U-(\d+)$/i.exec(v)?.[1] ?? 0)), 0) + 1;
    unknown = `U-${next}`;
    appendRow(project, 'research/DISCOVERY.md', HEADERS.unknowns, [unknown, request.fact.trim(), request.blocks.trim(), 'OPEN', ''], { text: contract });
    written.push(['research/DISCOVERY.md', contract]);
  }
  const why = `${unknown} request ${id}`;
  const prefer = request.prefer ?? [];
  // Searches carry the request's tag as pages do, so a later run can find and replace them.
  const queries = (request.queries ?? []).map((q) => ({ q: q.trim(), why, ...(prefer.length ? { prefer } : {}) }));
  const urls = (request.urls ?? []).map((url) => ({ url, why, type: 'P' }));

  // An earlier run's entries are replaced, not added to. Only the entries this request added carry its tag, so what the operator
  // had planned stays. They are written though another entry names the page, or asks the question: their tag is how the request's
  // row is found again, and without one each sending of it added a row (the phase-2 review of the reader, 2026-12-26, F16). A run
  // fetches a page planned twice once, and asks a question once.
  plan.urls = [...plan.urls.filter((e) => taggedRequest(e?.why)?.[2] !== id), ...urls];
  plan.queries = [...plan.queries.filter((e) => taggedRequest(e?.why)?.[2] !== id), ...queries];
  writeOr('research/plan.json', plan);
  written.push(['research/plan.json', source]);

  // The settings of the plan.json just written, from what was written: read back, a refused reading
  // gave the defaults.
  const base = planFrom(plan);
  const depth = Object.entries(DEPTH_SCRAPES).find(([, n]) => n >= pages)?.[0] ?? 'deep';
  const runPlan = {
    topic: base.topic,
    depth,
    refreshDays: base.refreshDays,
    limit: base.limit,
    perQuery: base.perQuery,
    maxScrapes: pages,
    prefer: base.prefer,
    queries,
    urls,
  };
  writeOr(planFile, runPlan);
  return { unknown, planFile, plan: runPlan };
}

/**
 * Record what became of a request, beside it, so the builder reads the answer after a pull. Returns
 * `{ file, resultHash }`: `resultHash` is the hash of the text written, which a trusted-result record
 * binds without reading the result back - read back, a reading another program refused for a moment
 * left the collector's own result unrecorded, and the next check collected the request again (round 3
 * of the phase-2 review of the locks, 2026-11-10, F1). Judged on the whole way (`refuseLinkedPath`), as the request's
 * other files are: only a link at the result's own name was refused, and a folder on the way that the system resolves
 * elsewhere was written through (the phase-2 review of the locks, round 8, 2026-11-15: the class of the two writers it
 * found outside its task).
 */
export function writeResult(project, id, result) {
  const file = path.join(project, REQUESTS_DIR, `${id}.result.json`);
  refuseLinkedPath(project, `${REQUESTS_DIR}/${id}.result.json`);
  const text = `${JSON.stringify({ id, at: nowIso(), ...result }, null, 2)}\n`;
  writeText(file, text);
  return { file, resultHash: textHash(text) };
}

// ---------------------------------------------------------------- settings and the daily meter

export function autoCollectPath(env = process.env) {
  return path.join(path.dirname(configPath(env)), 'fetchproof.autocollect.json');
}

/** The meter's lock: beside the meter, so it is machine-local where the meter is (ADR-0237). */
function meterLockPath(env) {
  return path.join(path.dirname(configPath(env)), 'fetchproof.autocollect.lock');
}

/**
 * What the meter's lock refusals say; the codes are the collector's, LOCK_HELD and LOCK_STUCK.
 *
 * `live` is what a live holder on this host most likely is, and what to do. A meter write holds the lock
 * for milliseconds, so one held through the whole wait is most likely another panel's, left when another
 * program refused its removal: the words named the panel's live pid as possibly reused and the deletion of
 * the lock as the remedy, where the panel is alive and removes the lock itself (round 3 of the phase-2
 * review of the locks, 2026-11-10, F3; ADR-0237's amendment of that day). The check for a reused pid
 * stays, after them (ADR-0025).
 */
const METER_WORDS = Object.freeze({
  lock: "the daily page meter's lock",
  section: "the daily page meter's lock",
  outcome: 'The meter was not changed.',
  holder: 'fetchproof process',
  slow: 'a slow meter write',
  live: (pid) => `Pid ${pid} is alive. A meter write holds this lock for milliseconds, so one held this long is most likely `
    + 'another fetchproof process\'s - a panel on this machine config - left when another program refused its removal for a moment; '
    + 'that process removes it itself once the other program lets go of the file. Wait and try again, or restart that process.',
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
  // Read as every file of the kit is: nothing is at a path that runs through a file either, which Linux and macOS answer
  // with ENOTDIR (the review from six points of view, 2026-12-24, F-9's class).
  const read = readFileState(file);
  if (read.absent) return { stored: {}, unreadable: null };
  if (read.notFile) return unreadable(`${read.unreadable}, not the meter's JSON file`);
  if (read.text === undefined) return unreadable(`(${read.code ?? read.unreadable})`, true);
  let stored;
  try { stored = parseJson(read.text); } catch (err) { return unreadable(`does not parse as JSON (${err.message})`); }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return unreadable(`holds ${Array.isArray(stored) ? 'a JSON array' : stored === null ? 'JSON null' : `a JSON ${typeof stored}`}, not a JSON object`);
  }
  const field = meterFieldProblem(stored);
  if (field) return unreadable(field);
  return { stored, unreadable: null };
}

/**
 * How a field of the stored meter is not what the kit writes, or '' when each is. A field the kit would
 * not write - a setting the panel would not save, a spend that is not a day and a whole number of pages,
 * a pause that is not text, a trusted-result record that is not two hashes - was read as that field's
 * default, and the next write saved the default: a cap typed by hand as text ("dailyPages": "5") came back
 * as 20, and today's spend typed so as 0, which the cap then admitted again (round 3 of the phase-2 review
 * of the locks, 2026-11-10, F2; ADR-0237's amendment of that day). Such a meter is refused as one that
 * does not parse is. A field that is not there is its default, as a meter that is not there is: a meter an
 * older kit wrote has no `trustedResults`.
 */
function meterFieldProblem(stored) {
  const shown = (value) => {
    const json = JSON.stringify(value) ?? String(value);
    return json.length > 80 ? `${json.slice(0, 80)}...` : json;
  };
  const object = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const problems = [];
  for (const key of Object.keys(AUTO_COLLECT_DEFAULTS)) {
    if (stored[key] === undefined) continue;
    const problem = settingsProblem({ [key]: stored[key] });
    if (problem) problems.push(`"${key}": ${shown(stored[key])}, which the panel never saves (${problem})`);
  }
  const { spent, paused, trustedResults } = stored;
  const count = (value) => Number.isSafeInteger(value) && value >= 0;
  // No count of searches is one of 0: the kits before ADR-0300 wrote none.
  if (spent !== undefined && !(object(spent) && typeof spent.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(spent.day)
    && count(spent.pages) && (spent.searches === undefined || count(spent.searches)))) {
    problems.push(`"spent": ${shown(spent)}, where the kit writes the day as "YYYY-MM-DD" and its pages and searches as whole numbers from 0`);
  }
  if (paused !== undefined && typeof paused !== 'string') problems.push(`"paused": ${shown(paused)}, where the kit writes text`);
  if (trustedResults !== undefined && !object(trustedResults)) {
    problems.push(`"trustedResults": ${shown(trustedResults)}, where the kit writes an object of records`);
  } else if (trustedResults !== undefined) {
    const bad = Object.entries(trustedResults)
      .find(([, record]) => !(object(record) && typeof record.requestHash === 'string' && typeof record.resultHash === 'string'));
    if (bad) problems.push(`the trusted-result record ${shown(bad[0])}: ${shown(bad[1])}, where the kit writes a "requestHash" and a "resultHash" of text`);
  }
  return problems.length ? `holds ${problems.join('; and ')}` : '';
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
        try { removeFile(file); } catch { /* left: the next write takes it in again, which changes nothing */ }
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
    if (key === 'dailyPages' || key === 'dailySearches') { if (!Number.isInteger(value) || value < 0 || value > 1000) return `${key} must be 0 to 1000`; continue; }
    if (key === 'intervalMinutes') { if (!Number.isInteger(value) || value < 1 || value > 1440) return 'intervalMinutes must be 1 to 1440'; continue; }
    if (key === 'topicsFolder') {
      if (typeof value !== 'string' || value.length > 200) return 'topicsFolder must be a folder inside the repository';
      const v = value.trim().replace(/\\/g, '/');
      if (v && (v.startsWith('/') || /^[a-z]:/i.test(v) || v.split('/').some((s) => s === '..' || s === '.') || !/^[A-Za-z0-9._/-]+$/.test(v))) {
        return 'topicsFolder is a path relative to the repository, such as "research/topics" - no "..", no drive, no leading slash';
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
  const spent = (key) => (stored.spent && stored.spent.day === day && Number.isInteger(stored.spent[key]) ? stored.spent[key] : 0);
  const trustedResults = stored.trustedResults && typeof stored.trustedResults === 'object' && !Array.isArray(stored.trustedResults)
    ? stored.trustedResults : {};
  return {
    settings, spent: { day, pages: spent('pages'), searches: spent('searches') }, paused: typeof stored.paused === 'string' ? stored.paused : '', trustedResults,
    problem: unreadable ? `${unreadable.line}. ${unreadable.remedy}` : '',
  };
}

function writeAutoCollect(state, env) {
  writeJson(autoCollectPath(env), { ...state.settings, spent: state.spent, paused: state.paused, trustedResults: state.trustedResults ?? {} });
}

function resultTrustKey(project, id) {
  return JSON.stringify([path.resolve(project), id]);
}

/**
 * Whether the record `key` is of request `id` in this very folder by another spelling: both have one real path. A folder that is
 * not there has none.
 */
function sameRequest(key, project, id) {
  try {
    const [folder, its] = JSON.parse(key);
    return its === id && fs.realpathSync.native(folder) === fs.realpathSync.native(project);
  } catch { return false; }
}

/**
 * Request `id` and its result as they are now, read once each: `{ hashes: { requestHash, resultHash } }`;
 * `{ absent: true }` when either is not there; or `{ unreadable, notFile }`, naming the file and why it
 * cannot be read - `notFile` when something other than a file stands in its place, otherwise a reading
 * refused (another program holding the file, a permission), which says nothing of what it holds (round 3
 * of the phase-2 review of the locks, 2026-11-10, F1).
 */
export function resultState(project, id) {
  // The request as `listRequests` reads it: one over the cap by its size, never read (round 4, F4).
  const files = [[`${id}.json`, { maxBytes: MAX_REQUEST_BYTES }], [`${id}.result.json`]]
    .map(([name, options]) => ({ name, ...readState(path.join(project, REQUESTS_DIR, name), options) }));
  if (files.some((file) => file.absent)) return { absent: true };
  const bad = files.find((file) => file.notFile) ?? files.find((file) => file.unreadable);
  if (bad) return { unreadable: `${REQUESTS_DIR}/${bad.name} ${bad.unreadable}`, notFile: Boolean(bad.notFile) };
  return { hashes: { requestHash: requestHashOf(files[0]), resultHash: textHash(files[1].text) } };
}

/**
 * What a trusted-result record binds: the hashes of request `id` and of its result as they are now,
 * `{ requestHash, resultHash }`, or null while either cannot be read (`resultState` says why). A record
 * the collector can write only at a later check binds the hashes of what it wrote, never whatever the
 * pulls since have left on disk (round 2 of the phase-2 review of the locks, 2026-11-10, F2; ADR-0237's
 * amendment of 2026-11-10): `listRequests`' `requestHash` and `writeResult`'s `resultHash`.
 */
export function resultHashes(project, id) {
  return resultState(project, id).hashes ?? null;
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
 * `hashes` are what the record binds: those of the request as the collector read it and of the result
 * as it wrote it; by default they are taken now. A caller writing the record at a later check passes the
 * ones it took then: hashed again, the record bound a request the builder had changed since to the old
 * result, and a result the builder wrote to the collector's name (round 2 of the phase-2 review, F2).
 * Hashes that are not two texts are no record, and nothing is written: a meter holding such a record
 * cannot be read (`meterFieldProblem`).
 */
export function recordTrustedResult(project, id, env = process.env, { besideOnly = false, hashes = resultHashes(project, id) } = {}) {
  if (!hashes || typeof hashes.requestHash !== 'string' || typeof hashes.resultHash !== 'string') return false;
  const { requestHash, resultHash } = hashes;
  const key = resultTrustKey(project, id);
  let kept = true;
  try { writeJson(pendingTrustPath(env, key), { [key]: { requestHash, resultHash } }); } catch { kept = false; /* the meter's write below is all there is */ }
  if (besideOnly) return kept;
  changeMeter(env, (state) => { state.trustedResults[key] = { requestHash, resultHash }; });
  return true;
}

/**
 * Whether request `id`'s result is this collector's, `{ trusted, unreadable }`. A result arriving over
 * git is not authoritative unless this collector recorded it locally: in the meter, or in a record still
 * waiting beside it. `unreadable` names what could not be read when the answer is not known - the
 * request, the result, the meter or the record beside it there and unreadable - and is '' when it is:
 * a file that is not there, or no record. A reading refused for a moment was "untrusted", and the
 * cycle collected an answered request again (round 3 of the phase-2 review of the locks, 2026-11-10,
 * F1). Something other than a file where a record would wait beside the meter is no record: none can be
 * written there.
 *
 * A record goes by the folder as it was spelled, and a folder renamed in letter case alone, or one above it, had none any more:
 * each request it had answered was collected and paid for again (the phase-2 review of the tests and harness, round 9,
 * 2026-12-24, finding 3). So a record of the same hashes holds too where its folder is this one (`sameRequest`).
 */
export function resultTrust(project, id, env = process.env) {
  const now = resultState(project, id);
  if (!now.hashes) return { trusted: false, unreadable: now.unreadable ?? '' };
  const key = resultTrustKey(project, id);
  const matches = (trusted) => Boolean(trusted && trusted.requestHash === now.hashes.requestHash && trusted.resultHash === now.hashes.resultHash);
  const meter = readStoredMeter(env);
  const { trustedResults } = shapeMeter(meter);
  if (matches(trustedResults[key])) return { trusted: true, unreadable: '' };
  const beside = pendingTrustPath(env, key);
  const waiting = readState(beside);
  if (waiting.text !== undefined && matches(trustRecords(waiting.text)?.[key])) return { trusted: true, unreadable: '' };
  const respelled = [trustedResults, ...waitingTrust(env).map(({ records }) => records)].flatMap((records) => Object.entries(records));
  if (respelled.some(([other, record]) => matches(record) && sameRequest(other, project, id))) return { trusted: true, unreadable: '' };
  if (meter.unreadable) return { trusted: false, unreadable: meter.unreadable.line };
  if (waiting.unreadable && !waiting.notFile) return { trusted: false, unreadable: `the record beside the daily page meter ${beside} ${waiting.unreadable}` };
  return { trusted: false, unreadable: '' };
}

/** `resultTrust`'s answer alone: true only when the result is known to be this collector's. A meter the kit cannot read holds no record here. */
export function isTrustedResult(project, id, env = process.env) {
  return resultTrust(project, id, env).trusted;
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

/** Add today's pages to the meter: whole pages only, since a meter holding any other spend cannot be read (`meterFieldProblem`). */
export function recordSpend(pages, env = process.env) {
  const add = Math.trunc(Number(pages));
  return changeMeter(env, (state) => {
    state.spent.pages += Number.isSafeInteger(add) && add > 0 ? add : 0;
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
 *
 * `searches` are the most this collection can ask of a provider that may charge for one, admitted against the day's own
 * limit of them as the pages are against theirs (ADR-0300).
 */
export function reserveCollection(pages, pauseReason, env = process.env, searches = 0) {
  if (!Number.isSafeInteger(pages) || pages < 0 || pages > REQUEST_LIMITS.maxPages || !Number.isSafeInteger(searches) || searches < 0 || !pauseReason) {
    throw new Error('invalid collection reservation');
  }
  const nonce = crypto.randomBytes(4).toString('hex');
  return changeMeter(env, (state) => {
    if (state.paused) throw Object.assign(new Error('auto-collect is paused; collection was not started'), { status: 409 });
    if (state.spent.pages + pages > state.settings.dailyPages) {
      throw Object.assign(new Error('the daily page allowance changed; collection was not started'), { status: 409 });
    }
    if (searches && state.spent.searches + searches > state.settings.dailySearches) {
      throw Object.assign(new Error('the daily search allowance changed; collection was not started'), { status: 409 });
    }
    const reservation = { day: state.spent.day, pages, searches, pauseReason: `${String(pauseReason)} (reservation ${nonce})`, settled: false };
    state.spent.pages += pages;
    state.spent.searches += searches;
    state.paused = reservation.pauseReason;
    return reservation;
  });
}

/**
 * Charge a reservation what was measured. `measured` null leaves its pages charged, and `searches` null its searches: what a run
 * whose report never came spent is not known. More searches than were reserved are charged as they were asked; they pause nothing.
 */
export function settleCollection(reservation, measured, pauseReason = '', env = process.env, searches = null) {
  if (reservation.settled) return readAutoCollect(env);
  if (measured !== null && (!Number.isSafeInteger(measured) || measured < 0 || measured > reservation.pages)) {
    throw new Error('invalid collection settlement');
  }
  const settled = changeMeter(env, (state) => {
    const sameDay = state.spent.day === reservation.day;
    const charge = (key, reserved, charged) => {
      if (sameDay && state.spent[key] >= reserved) state.spent[key] -= reserved - charged;
      else state.spent[key] += charged;
    };
    charge('pages', reservation.pages, measured ?? reservation.pages);
    const reserved = reservation.searches ?? 0;
    charge('searches', reserved, searches ?? reserved);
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
