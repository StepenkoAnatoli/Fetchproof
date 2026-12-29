// collect.mjs - one URL's journey.
//
// `collectOne` (cache, force, fail entries, evidence and source rows) and `writeRaw`
// (the capture writer, which hands back the corpus's own index entry).
//
// It stamps `transport` and `completeness` from what the ADAPTER declared and invents
// neither. The Finding cell a row is born with is lib/finding.mjs's: the collector
// IMPORTS firstFinding and does not re-export it, so the extractor has one address.

import fs from 'node:fs';
import path from 'node:path';
import {
  PATHS, HEADERS, resolve, today, nowIso, sha256, titleFromUrl, hostOf, urlDigest, writeText, readText, readTextOrAbsent, readDocument, exists,
  sleepSync, urlKey, ageInDays, realInside, foldLineEndings, projectFile, NAMED_RUN_REFUSALS, readFileState, fileUnreadable,
  writeFailure, shownPath, ownPath, leadsOut, leadsOutWords, removeFile, RENAME_RETRIES,
} from './core.mjs';
import { retryWaitMs } from './firecrawl.mjs';
import { standingFailure } from './fetch-failure.mjs';
import {
  captureEntry, cacheDecision, citedCapture, evidenceRow, rememberCapture, appendRow, upsertRow, nextId, parseCapture, requestedUrl, rawPath,
  readCaptures, parseTable, readLedger, ledgerRank, CAPTURE_MAX_BYTES, assertTablesWritable, escapeUrl, alignToHeader,
} from './corpus.mjs';
import { appendFetch, assertAppendable, withLock, LOCK_WAIT_MS } from './provenance.mjs';
import { firstFinding } from './finding.mjs';
import { reviewedAsItStands } from './brief.mjs';
import { comparedCaptures, sameText } from './quotes.mjs';
import { supersededRows } from './checks.mjs';

/**
 * Refuse a capture path that would lead out of the project (found 2026-10-01, break-test).
 * The name is the kit's own, so a link AT it - dangling or not - is refused outright: a
 * dangling one was followed and the page created outside the project, and one to a file had
 * that file read for the duplicate check. The folder it goes in is judged by REAL path, so a
 * research/raw that links out is refused, while a project that merely lives under a link
 * (macOS /tmp is one) is not. The folder is judged by the rule every file of the project is judged by (`leadsOut`,
 * ADR-0270), which names a link on the path that names nothing or loops too; the name's own rule stays the stricter one.
 */
function assertCapturePath(root, abs) {
  const refuse = (where, why) => {
    const err = new Error(`${where}: ${why} - the kit writes captures only inside the project`);
    err.code = 'OUTSIDE_PROJECT';
    err.path = where;
    throw err;
  };
  let link = false;
  try { link = fs.lstatSync(abs).isSymbolicLink(); } catch { /* nothing there yet */ }
  if (link) refuse(abs, 'the capture\'s name is a link');
  const judged = leadsOut(root, abs);
  if (judged) refuse(judged.link ?? path.dirname(abs), leadsOutWords(root, abs, judged).what);
}

/** `research/raw/2026-09-13-rate-limits-firecrawl-552467ff.md` */
export function captureName(url, { date = today(), title = '' } = {}) {
  const slug = title ? String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : titleFromUrl(url);
  const host = hostOf(url).split('.').slice(-2, -1)[0] || 'page';
  return `${date}-${slug || 'page'}-${host}-${urlDigest(url)}.md`;
}

/** The source sibling of a capture: `<capture>.source.html` (ADR-0140). */
export function sourcePathFor(file) {
  return String(file).replace(/\.md$/, '.source.html');
}

/**
 * Write the text a capture was converted from beside it (ADR-0140), LF-folded like the body,
 * and return `{ file, sha256 }`; null when there is nothing to keep (no source, or a source
 * that IS the capture - a verbatim text or JSON answer); or `{ omitted }` naming why a source
 * that was given is not kept: over CAPTURE_MAX_BYTES, a sibling already on disk with other
 * content (a capture's files are written once), or a sibling name that cannot be written
 * (a link out of the project planted there). The reason rides on the ledger entry as
 * `sourceOmitted`, so a reader can tell "no source" from "not kept" (breaker review,
 * 2026-10-04: a planted link made this throw AFTER the capture was written, which left an
 * orphan capture with no ledger entry that the next run took for a cache hit). Found
 * 2026-10-03 (gap audit, rank 3): the converted Markdown was all the corpus kept, so a
 * conversion defect (G3) was permanent and the ledger certified it.
 */
export function writeSource(root, captureFile, source, markdown) {
  if (typeof source !== 'string' || !source.trim()) return null;
  const text = foldLineEndings(source);
  if (text === foldLineEndings(String(markdown ?? ''))) return null;
  const file = sourcePathFor(captureFile);
  if (file === captureFile) return null;
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > CAPTURE_MAX_BYTES) {
    return { omitted: `the source is ${(bytes / 1024 / 1024).toFixed(1)} MB, over the ${CAPTURE_MAX_BYTES / 1024 / 1024} MB a file under research/raw may be - not kept` };
  }
  const abs = resolve(root, file);
  let wrote = false;
  try {
    assertCapturePath(root, abs);
    if (exists(abs)) {
      if (readText(abs) !== text) return { omitted: `${file} already stands beside this capture with other content - not kept, a capture's files are written once` };
    } else {
      writeText(abs, text);
      wrote = true;
    }
    // Hashed inside the try: a reading of the sibling another program refuses past the retry is a source not kept,
    // where it stopped the run between the fetch and the ledger entry, the page paid for and unrecorded (round 6 of the
    // phase-2 review of the locks, 2026-11-13, F1).
    return { file, sha256: bodyHashOf(root, file) };
  } catch (err) {
    const why = err?.code === 'FILE_UNREADABLE' && err.unreadable ? err.unreadable : `could not be written (${err?.code ?? err?.message})`;
    if (!wrote) return { omitted: `${file} ${why} - not kept` };
    // This call wrote the sibling and cannot read it back for its hash: it is removed, as a refused write's scratch is,
    // so that "not kept" is so. It stayed, recorded "not kept", and every later reading of the corpus named it a file
    // no fetch names, to be removed (the phase-2 review of the locks, round 7, 2026-11-13, F5). A removal another
    // program's hold refuses too is said: the sibling stands, written and not recorded.
    try { removeFile(abs); } catch { /* said below */ }
    return { omitted: exists(abs)
      ? `${file} ${why} - written, and not recorded: it cannot be read for its hash, so no entry vouches for it; remove it once it can be read`
      : `${file} ${why} - not kept` };
  }
}

/**
 * Write one capture with its front-matter. Returns the corpus's own index entry, so a
 * caller stores a fact instead of reconstructing one.
 */
export function writeRaw(root, result, { date = today() } = {}) {
  const base = captureName(result.url, { date, title: result.title });
  // Front matter is one field per line, and these values come from the adapter - a page's
  // title, a vendor's error. A line break in one wrote more fields: a title carrying
  // "\nurl: ...\nretrieved: ..." re-indexed the capture under a URL and date the ledger never
  // recorded (found 2026-10-01, break-test). Each value is one line; the body stays verbatim.
  const one = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ');   // no trim: a value without a break is written as before
  const front = [
    '---',
    `url: ${one(result.url)}`,
    `retrieved: ${one(date)}`,
    `command: ${one(result.cmd)}`,
    `statusCode: ${one(result.statusCode)}`,
    `transport: ${one(result.transport)}`,
    `completeness: ${one(result.completeness ?? 'unspecified')}`,
    ...(result.omitted ? [`omitted: ${one(result.omitted)}`] : []),
    ...(result.title ? [`title: ${one(result.title)}`] : []),
    // A vendor's cached answer, written down when it says so (ADR-0139): the day the kit asked
    // is `retrieved`; the moment the vendor says it took the bytes is `cachedAt`.
    ...(result.cacheState ? [`cacheState: ${one(result.cacheState)}`] : []),
    ...(result.cachedAt ? [`cachedAt: ${one(result.cachedAt)}`] : []),
    '---',
    '',
  ].join('\n');
  // LF only, whatever the transport received. The body hash is taken over these bytes, and
  // the scaffold's .gitattributes (research/raw/* text eol=lf) makes git store the file as
  // LF - so a capture written with the CR bytes a server sent (copyright.gov, keyless,
  // 2026-10-02) hashed one way on the collector and checked out another way everywhere else,
  // failing handoff on a capture nobody had touched.
  const body = foldLineEndings(result.markdown);
  const text = `${front}${body}\n`;
  // A capture is never overwritten with different bytes. The name is date + title + URL
  // digest, so a re-collection the same day lands on the same name: an identical page
  // reuses the file, and a changed one goes to `.r2`, `.r3`... - sorting AFTER the
  // original, which is how readCaptures picks the latest of a day. Overwriting destroyed
  // the earlier reading and broke its ledger hash (found 2026-09-27).
  let file = `${PATHS.raw}/${base}`;
  for (let n = 2; ; n += 1) {
    assertCapturePath(root, resolve(root, file));      // before the read as well as the write
    if (!exists(resolve(root, file)) || readText(resolve(root, file)) === text) break;
    file = `${PATHS.raw}/${base.replace(/\.md$/, `.r${n}.md`)}`;
  }
  writeText(resolve(root, file), text);
  return captureEntry({
    file,
    url: result.url,
    retrieved: date,
    command: result.cmd ?? '',
    statusCode: result.statusCode ?? '',
    transport: result.transport ?? '',
    completeness: result.completeness ?? 'unspecified',
    omitted: result.omitted ?? '',
    bytes: Buffer.byteLength(body, 'utf8'),
  });
}

/**
 * The capture's body hash, taken over the exact bytes on disk. A reading another program refuses is tried again as a held
 * rename is, and `waitMs` waits out a sharing violation past that (`readFileState`); one still refused is
 * FILE_UNREADABLE. `collectOne` hashes so the capture it has just written, between the fetch and the ledger entry: one
 * reading refused there - a scanner opening a file just written - left the page paid for and unrecorded, and the next run
 * paid for it again (round 6 of the phase-2 review of the locks, 2026-11-13, F1).
 */
export function bodyHashOf(root, file, { waitMs = 0, sleep = sleepSync } = {}) {
  const abs = resolve(root, file);
  const read = readFileState(abs, { retry: true, bytes: true, waitMs, sleep });
  if (read.bytes !== undefined) return sha256(read.bytes);
  // Gone since it was written: Node's own ENOENT, as before.
  if (read.absent) return sha256(fs.readFileSync(abs));
  // A reader's refusal, in words for a file the kit has just written: a reader's "Nothing was written to it" is not so.
  const err = fileUnreadable(abs, read);
  if (!read.notFile) err.message = `${shownPath(abs)} ${read.unreadable} for its hash - another program may be holding it, or this account may not be allowed to read it.`;
  throw err;
}

/**
 * The waits between a page's fetch and its ledger entry, out of one budget of `total` (`LOCK_WAIT_MS`, two minutes)
 * taken when the fetch returns: `left()` is what is left of it, which each step - the capture's reading for its hash,
 * the ledger's reading, the append - is given as its `waitMs`, and `sleep(what)` is the run's `sleep` for the step on
 * `what`, which counts what it waits against the budget and logs one line once a step's waits pass its first 0.6 s of
 * tries. Each step had a budget of its own, so one page could wait about six minutes in silence, the run holding the
 * collector's lock, where the documents said two; and a run stopped by an operator or a tool's timeout in that silence
 * left the page paid for and unrecorded (the phase-2 review of the locks, round 7, 2026-11-13, F6). Past the budget a
 * step's waits are its first 0.6 s alone, so a page waits at most two minutes and three times 0.6 s.
 */
export function stretchWaits(sleep = sleepSync, log = () => {}, total = LOCK_WAIT_MS) {
  let waited = 0;
  // A step's first tries, 20 ms doubling (`RENAME_RETRIES` of them), are 620 ms: a wait past them is the long one.
  const firstTries = Array.from({ length: RENAME_RETRIES }, (_, i) => 20 * 2 ** i).reduce((sum, ms) => sum + ms, 0);
  return {
    left: () => Math.max(0, total - waited),
    sleep: (what) => {
      let step = 0;
      let said = false;
      return (ms) => {
        step += ms;
        waited += ms;
        if (!said && step > firstTries) {
          said = true;
          log(`  waiting    up to ${Math.ceil(Math.max(0, total - waited) / 1000)}s for ${what} - another program holds it; the page is paid for, and is recorded once the file can be read`);
        }
        sleep(ms);
      };
    },
  };
}

/**
 * Why a page is being fetched, in words. `cacheDecision` answers in codes for the code that
 * branches on them; this is for the operator reading the log. Printed verbatim, the code for
 * "no capture yet" made a fresh fetch log as "collected <url> - not-collected".
 */
function whyFetched(decision) {
  if (decision.reason === 'not-collected') return 'first capture';
  if (decision.reason === 'forced') return 'refreshed: --force';
  if (decision.reason === 'stale') return `refreshed: the last capture was ${decision.age} days old`;
  if (decision.reason === 'undated') return 'refreshed: the last capture carries no date';
  if (decision.reason === 'unrecorded') return `refreshed: no ledger entry records the last capture, ${decision.entry.file}`;
  return decision.reason;
}

/** Every capture of the project, for comparing one's text with another's (`sameText`). */
const capturesOf = (root) => comparedCaptures((file) => { const page = readText(resolve(root, file)); return page === null ? null : parseCapture(page).body; });

/**
 * What a refresh found, for the reader who has to know which rows to read again: whether the page's text changed since the row `was`,
 * which stood for it until now, and which row, `now`, holds it. '' where no row stood for it, or its capture is gone: there is nothing to
 * compare. By the text, as quotes are compared, and not by the file: on a later day an unchanged page gets a capture and a row of its own.
 * The line said "refreshed: --force" of a changed page and of that one alike (ADR-0313).
 */
function sinceThen(root, was, now) {
  const texts = capturesOf(root);
  if (!was || !texts.readable(was.raw)) return '';
  if (sameText(texts, was.raw, now.raw)) return `; the page reads as it did in ${was.id}, and ${now.id} holds it now`;
  return `; the page has changed since ${was.id}: read ${now.id}, and move what cites ${was.id}`;
}

/**
 * The source type a capture is BORN with.
 *
 * Not `P`. `P` is the only kind that carries a design, and "the fetcher reached it"
 * establishes nothing about who owns the fact - a random blog stamped primary is a
 * claim the collector is not entitled to make. A row starts as `S` (context) and the
 * agent promotes it after reading the page; a plan entry may declare `P` up front,
 * because a human wrote that URL down on purpose.
 */
export const DEFAULT_SOURCE_TYPE = 'S';

// The reading of a failure's text - FAILED_STATUS, GONE, the standing 4xx, the kit's own refusals
// and `standingFailure` over them - is lib/fetch-failure.mjs's since 2026-10-25 (ADR-0194): the
// gate asks the same question of a refresh (`cites-gone-page`), and the two must not disagree.

/**
 * The ledger's last word on a URL, when asking again would get the same answer, within the
 * refresh window: "gone" - a 404 or 410 (ADR-0100) - or "refused" - a standing 4xx, or one of
 * the kit's own refusals of what the page is (ADR-0174). Such a page is not fetched again until
 * the window passes or --force (found 2026-09-29: a plan URL that 404'd was fetched, and paid
 * for, again ten minutes later; 2026-10-11: an 11 MB page, a 403 and a PDF were paid for again
 * on every run). A 5xx, a timeout, a rate limit or a transport error is transient and gets no
 * such memory. `transport` names the route about to fetch: a standing 4xx is remembered only
 * when the ledger's failure was that route's, and a body refused as not text is not remembered
 * for a Firecrawl route, which converts it (fetch-failure.mjs). `entries` is the ledger as the caller read it: `collectOne`
 * reads it once under its lock, and a second reading refused for a moment read as no failure at all.
 */
export function recentlyGone(root, url, { refreshDays = 30, force = false, now = new Date(), transport = '', entries = null } = {}) {
  if (force) return null;
  const key = urlKey(url);
  const last = (entries ?? readLedger(root).entries).filter((e) => (e.op === 'fail' || e.op === 'scrape') && e.url && urlKey(e.url) === key).pop();
  if (!last || last.op !== 'fail') return null;
  const standing = standingFailure(last.error, { sameRoute: Boolean(transport) && last.transport === transport, route: transport });
  if (!standing) return null;
  const age = ageInDays(last.at, now);
  if (age === null || (refreshDays >= 0 && age > refreshDays)) return null;
  const on = String(last.at).slice(0, 10);
  const tail = `not fetched again for ${refreshDays} days; --force retries it`;
  return { status: standing.status, url, entry: null, spent: 0,
    reason: standing.status === 'gone' ? `${standing.why} on ${on} - ${tail}` : `refused on ${on}: ${standing.why} - ${tail}` };
}

/**
 * Refuses, before a collection spends anything, when the header of a table its rows go to - by
 * default the evidence and the sources tables, else the `[path, header]` pairs given - holds a
 * column the writer does not write, or lacks one it writes (ADR-0233). `alignToHeader` refuses
 * such a header (`UNSUPPORTED_HEADER`), but only as the row is written, after the fetch: the
 * capture and its ledger entry stayed on disk with no evidence row, the next run took the capture
 * for a cache hit and never wrote one, and research.mjs and decompose.mjs printed the refusal
 * under a stack and exit 1 (a residual of #442). Asked beside `assertTablesWritable` wherever
 * that is asked before a collection (ADR-0204, decision 3), and judged by `alignToHeader` itself,
 * so the two refuse the same headers; the refusal names the file, and is a named run refusal
 * (core.mjs). A table another program will not let this check read is refused too, as
 * `assertTablesWritable` refuses it (`readDocument`, ADR-0252), and so is one that is not the project's own file,
 * before it is read (`ownPath`, ADR-0270).
 */
export function assertHeadersWritable(root, tables = [[PATHS.evidence, HEADERS.evidence], [PATHS.sources, HEADERS.sources]]) {
  for (const [rel, header] of tables) {
    const table = parseTable(readDocument(ownPath(root, resolve(root, rel)), ''), header);
    // No table: the writer starts one with this header, which holds nothing to refuse.
    if (!table.found) continue;
    try {
      alignToHeader(header, header, table.header);
    } catch (err) {
      if (err?.code !== 'UNSUPPORTED_HEADER') throw err;
      const refusal = new Error(`refusing to write to ${rel}: ${String(err.message).replace(/^refusing to write: /, '')}`);
      refusal.code = err.code;
      throw refusal;
    }
  }
}

/**
 * The evidence row of `entry` added to the table read as `text`, its ID numbered from that reading: `{ id, finding }`. An ID the
 * contract cites and no row holds is passed over: it was a row's that the table lost, and given to another page's row it made
 * the citation rest on that page, with nothing to say so.
 */
function addRow(root, corpus, entry, { text, table, retrieved, type, finding }) {
  const cited = new Set((corpus.unknowns ?? []).flatMap((unknown) => unknown.cites));
  const taken = [...table.rows.map((r) => ({ id: r.ID })), ...corpus.evidence];
  let id = nextId('E', taken);
  for (; cited.has(id); id = nextId('E', taken)) taken.push({ id });
  appendRow(root, PATHS.evidence, HEADERS.evidence, [id, retrieved, type, entry.url, finding, entry.file], { text });
  corpus.evidence.push({ id, retrieved, type, url: entry.url, finding, raw: entry.file, line: 0 });
  return { id, finding };
}

/** Whether a table's URL cell holds `url`: as the writers write it (`escapeUrl`), or as given in a row written before they did. */
const holdsUrl = (cell, url) => cell === url || cell === escapeUrl(url);

/** What the kit itself writes in a source's "Used for", beside a reason or a search of the plan: ids alone, a builder's request, phase 0. */
const KIT_REASON = /^(?:[A-Z]+-\d+(?:[\s,]+(?:[A-Z]+-\d+|request \S+))*|phase 0: .*)$/;

/**
 * The cells of a page's row in SOURCES.md once it was fetched. Its title and day are the fetch's; its Type and "Used for" are the
 * plan's, but not over what somebody wrote there, which every refresh replaced without a word (the phase-2 review of the reader,
 * 2026-12-26, F14). The ledger holds the type the kit wrote last. Its reasons are in no record, so they are known by what the kit
 * writes; and a cell that holds every word of the plan's reason stays, with what was added to it.
 */
function sourceCells(root, corpus, entry, { ledger, type, title, day, usedFor }) {
  const held = parseTable(readDocument(ownPath(root, resolve(root, PATHS.sources)), ''), HEADERS.sources).rows.find((row) => holdsUrl(row.URL, entry.url));
  const [typed, said] = [held?.Type, held?.['Used for']].map((cell) => String(cell ?? '').trim());
  const last = ledger.findLast((e) => e?.op === 'scrape' && e.url === entry.url)?.type;
  const words = (text) => String(text ?? '').replaceAll('\\', '').split(/[\s,;]+/).filter(Boolean);
  const planned = [corpus.plan?.urls, corpus.plan?.queries].flatMap((list) => (Array.isArray(list) ? list : [])).flatMap((one) => [one, one?.why, one?.q]);
  const kits = KIT_REASON.test(said) || planned.some((one) => typeof one === 'string' && words(one).join(' ') === words(said).join(' '));
  const stays = said && (!kits || words(usedFor).every((word) => words(said).includes(word)));
  return [entry.url, typed && typed.toUpperCase() !== String(last ?? '').toUpperCase() ? typed : type, title, day, stays ? said : usedFor];
}

/**
 * Why a run writes no row for `entry`, a capture on record that no row cites (`cacheDecision`'s `uncited`), or '' where it writes one.
 * The evidence file, `text`, names the capture outside the rows read where somebody left the page out - below the table, or in one of
 * rejected pages - and where no check can read the rows, which a run then wrote a second time. The page's newest row, by the rule the
 * gate has for it (`supersededRows`), stands for a refresh that found the same text. And a brief answered over the corpus as it stands was answered without the row: written back by
 * a run that fetched nothing, a row somebody had deleted took the approval away - but not where a citation rests on an older text of
 * the page, which the gate fails, naming a run as a way to put the row back (the phase-2 review of the reader, 2026-12-26, F3 and F7;
 * ADR-0240, amended). The dry run asks here too.
 */
export function leftOut(corpus, entry, text = corpus.evidenceFile?.text ?? '') {
  if (text.includes(path.posix.basename(entry.file))) return `${PATHS.evidence} names it`;
  const compared = capturesOf(corpus.root);
  const holdsIt = (row) => corpus.captures.byFile.has(row.raw) && sameText(compared, row.raw, entry.file);
  const rows = corpus.evidence.filter((row) => urlKey(row.url) === urlKey(entry.url));
  const superseded = supersededRows({ ...corpus, evidence: rows });
  const newest = rows.find((row) => !superseded.has(row.id.toUpperCase()));
  if (newest && holdsIt(newest)) return `${newest.id}'s capture holds the same text`;
  const cited = new Set(corpus.unknowns.flatMap((unknown) => unknown.cites));
  return reviewedAsItStands(corpus) && !rows.some((row) => cited.has(row.id) && !holdsIt(row)) ? ANSWERED : '';
}

const ANSWERED = `${PATHS.brief} was answered without it`;
const noRow = (why) => `; no evidence row cites it, and ${why}, so none is written${why === ANSWERED ? ' - to take the page in, draft the brief again with --force, then run this again' : ''}`;

/**
 * The evidence row of a capture the ledger records and no row cites (`cacheDecision`'s `uncited`), written from the capture, with
 * its sources row where there is none: `{ id, finding }`, or `{ left }` where it gets none (`leftOut`), or null where the table holds one after all. A collector stopped
 * between a page's ledger entry and its rows left the page paid for, and every later run said "cached" and wrote nothing
 * (Fable's review, 2026-12-24, F-68; ADR-0240, amended). It is the row the collection was to write: the capture's day, the
 * ledger's source type, and a Finding drafted from the page, for an agent to rewrite.
 */
function missingRow(root, corpus, entry, { ledger, usedFor }) {
  const recorded = ledger.findLast((e) => e?.op === 'scrape' && rawPath(e.raw) === entry.file);
  const page = parseCapture(readText(resolve(root, entry.file), ''));
  if (!recorded || !page.body) return null;
  assertTablesWritable(root);
  assertHeadersWritable(root);
  // The table as it stands, under the lock: another collector may have written the row since this run read it.
  const text = readDocument(ownPath(root, resolve(root, PATHS.evidence)), '');
  const table = parseTable(text, HEADERS.evidence);
  if (citedCapture(corpus.captures, entry.file, table.rows.map((row) => evidenceRow(row)))) return null;
  const left = leftOut(corpus, entry, text);
  if (left) return { left };
  const type = recorded.type || DEFAULT_SOURCE_TYPE;
  const sources = parseTable(readDocument(ownPath(root, resolve(root, PATHS.sources)), ''), HEADERS.sources);
  if (!sources.rows.some((row) => holdsUrl(row.URL, entry.url))) {
    appendRow(root, PATHS.sources, HEADERS.sources, [entry.url, type, page.front.title || titleFromUrl(entry.url), entry.retrieved, usedFor]);
  }
  return addRow(root, corpus, entry, { text, table, retrieved: entry.retrieved, type, finding: firstFinding(page.body, page.front.title || entry.url) });
}

/**
 * Collect one URL: consult the cache, run the adapter through the `runScrape` seam,
 * write the capture, append the ledger entry, and add the evidence and source rows.
 *
 * Returns `{ status, entry, row, reason }` where `status` is
 * `cached` | `collected` | `failed` | `skipped`; `restored` on a cached page whose missing row was written.
 */
export function collectOne(root, url, {
  runScrape,
  corpus,
  type = DEFAULT_SOURCE_TYPE,
  usedFor = '',
  refreshDays = 30,
  force = false,
  // `now` is the run's own time, which the cache is judged by. The page is timed by `clock` as it is fetched; a caller that
  // fixes `now` alone fixes that too, and `date` fixes the day of its capture and rows.
  now: fixed = null,
  clock = fixed ? () => fixed : () => new Date(),
  date = '',
  transportName = '',
  // Which search provider ranked this URL, when a search is why it is being fetched.
  discoveredBy = '',
  dryRun = false,
  maxRateLimitRetries = 2,
  sleep = sleepSync,
  // The hosts that ran out of rate-limit retries earlier in this run (a Set the coordinator
  // keeps for one run): a later page on one is asked once and not waited for.
  rateLimited = null,
  log = () => {},
} = {}) {
  const now = fixed ?? clock();
  // A dry run decides and writes nothing, so it needs no exclusive section.
  if (dryRun) {
    const preview = cacheDecision(corpus.captures, url, { refreshDays, force, now, ledger: corpus.ledger?.entries, rows: corpus.evidence });
    if (preview.hit) {
      const left = preview.uncited ? leftOut(corpus, preview.entry) : '';
      return { status: 'cached', url, entry: preview.entry, spent: 0,
        reason: `not fetched: the capture of ${preview.entry.retrieved} is used${left ? noRow(left) : preview.uncited ? '; no evidence row cites it, so a run writes one from it' : ''}` };
    }
    return { status: 'skipped', url, entry: null, reason: `would collect (${whyFetched(preview)})`, spent: 0 };
  }

  // ONE WRITER BOUNDARY for the whole durable operation (ADR-0025).
  //
  // The cache decision, the capture write, the ID allocation, the ledger append and the
  // two row updates are one transaction or they are nothing. Locking only the ledger
  // append made the chain safe and left everything around it racing: two collectors
  // could allocate the same E-## id, choose the same capture filename, or lose each
  // other's row because both had read the table before either wrote it.
  //
  // The cache is re-read INSIDE the section, so a URL another collector finished while
  // we queued is a hit here rather than a second paid fetch.
  return withLock(root, () => {
    // The ledger as it stands, read once for the decision: the refresh ranks by it, and the decision asks it
    // whether the capture it would reuse is on record - a stray is fetched again (ADR-0240).
    // One that is there and cannot be read is refused before the fetch (ADR-0252): read as no
    // ledger, every capture was a stray, its page paid for again, and the entry then appended
    // started the chain again at seq 1.
    const ledger = readLedger(root, { strict: true }).entries;
    const fresh = refreshCaptures(root, corpus, ledger);
    let decision = cacheDecision(fresh, url, { refreshDays, force, now, ledger, rows: corpus.evidence });
    // A capture on record for this page that neither reading of the captures could read - another program holding it
    // at the run's start and again here - was no capture: "not collected", and the page was paid for again, under a
    // second capture and a second row (round 5 of the phase-2 review of the locks, 2026-11-13, F4). It is read again
    // as a writer reads (`readTextOrAbsent`, ADR-0252), and one still held, or that this account may not read, is this
    // page's outcome: not fetched, nothing paid, the capture named. It refused the run, and under auto-collect, met
    // after a page of the request was paid for, paused every queue on the machine for a condition of this page's own
    // (the phase-2 review of the locks, round 8, 2026-11-15, F5).
    if (!decision.hit && !force) {
      let indexed;
      try {
        indexed = heldCaptures(root, fresh, url, { ledger, rows: corpus.evidence });
      } catch (err) {
        if (err?.code !== 'FILE_UNREADABLE') throw err;
        return { status: 'skipped', url, entry: null, spent: 0,
          reason: `its capture on record ${shownPath(err.file, root)} ${err.unreadable} - another program may be holding it, or this `
            + 'account may not be allowed to read it - so the page was not fetched again, and nothing was paid for; run again once it can be read' };
      }
      if (indexed) decision = cacheDecision(fresh, url, { refreshDays, force, now, ledger, rows: corpus.evidence });
    }
    if (decision.hit) {
      const row = decision.uncited ? missingRow(root, corpus, decision.entry, { ledger, usedFor }) : null;
      return { status: 'cached', url, entry: decision.entry, spent: 0, ...(row?.id ? { row, restored: true } : {}),
        reason: `not fetched: the capture of ${decision.entry.retrieved} is used${row?.id ? `; no evidence row cited it, so ${row.id} was written from it - to `
          + 'leave the page out, delete the row and name the capture below the table' : row ? noRow(row.left) : ''}` };
    }
    const gone = recentlyGone(root, url, { refreshDays, force, now, transport: transportName, entries: ledger });
    if (gone) return gone;
    // A row this fetch would record where no reader reads it is refused before the money: the
    // writer refuses too, but after the fetch, and leaves the page with no row (ADR-0204). Asked
    // here, under the lock, a file changed during a run is caught.
    assertTablesWritable(root);
    // And a header the writer would refuse only once the page is paid for (a residual of #442).
    assertHeadersWritable(root);
    // And the ledger the entry goes in, as `appendFetch` asks it once the page is fetched: a chain another program broke
    // between two pages - an edit by hand, a second writer outside the lock - was met only by the record, after the next
    // page was paid for, and its capture was left for a later run to pay for again (the phase-2 review of the locks,
    // round 10, 2026-11-27, F3; ADR-0122, amended). A page answered from the cache, or gone, pays nothing and is not asked.
    assertAppendable(root);
    // And the folder the capture goes in, by the kit's one rule (`ownPath`, ADR-0270), before the fetch: `writeRaw` judges
    // it only after, so research/raw linked out of the project (ADR-0076's unsupported layout, a junction to another drive
    // or a clone's link) cost a page on every run, refused once it was paid for (the phase-2 review of the locks, round 7,
    // 2026-11-13, F7).
    ownPath(root, resolve(root, PATHS.raw));

    // A rate limit is not a failure, it is an instruction to wait. Bounded, because a
    // vendor that keeps refusing is a different problem from a busy minute, and a
    // collector that retried forever would hold this lock forever.
    // The wait is the result's own `retryAfterMs` when the transport read the server's
    // Retry-After (#313), else the vendor's error text. A server that asked for longer than
    // the cap is asked once more, after the cap, and not again.
    //
    // The waits are per page, so a host that kept refusing made every page on it wait again:
    // a plan of twenty pages on a host answering a bare 429 slept 40 minutes holding the corpus
    // lock (review of #313, 2026-10-18). A host that ran out of retries is noted for the run
    // (`rateLimited`); a later page on it is asked once and not waited for, until one succeeds.
    const host = hostOf(url);
    let result;
    let waits = 0;
    let lastTry = false;
    for (let attempt = 0; ; attempt += 1) {
      try {
        result = runScrape(url);
      } catch (err) {
        result = { ok: false, url, error: err.message };
      }
      if (result?.ok || attempt >= maxRateLimitRetries || lastTry) break;
      const wait = retryWaitMs(result);
      if (wait === null) break;
      if (rateLimited?.has(host)) {
        log(`  not waiting - ${host} already ran out of rate-limit retries in this run`);
        break;
      }
      waits += 1;
      lastTry = result?.retryAfterCapped === true;
      log(`  waiting    ${Math.round(wait / 1000)}s - ${url} hit the vendor rate limit`);
      sleep(wait);
    }
    if (result?.ok) rateLimited?.delete(host);
    else if (waits && retryWaitMs(result) !== null) rateLimited?.add(host);
    // The page's time is the moment its fetch returned, for its ledger entry, its capture and its rows alike, so the capture's
    // day is its entry's across midnight too. Every page of a run carried the run's start and a failure its own time, so a
    // page fetched after a failure was stamped before it (Fable's review, 2026-12-24, F-66).
    const fetchedAt = clock();
    const at = nowIso(fetchedAt);
    const day = date || today(fetchedAt);

    // An error page is not a capture (found 2026-09-28): Firecrawl answers ok with the page
    // a server sent, and Google's "Error 503 (Service Unavailable)" arrived with statusCode
    // 503 in its metadata and became an EVIDENCE row. The status was recorded and never
    // read. The keyless transport already treated a non-2xx answer as a failure; this makes
    // it the rule for every transport.
    //
    // The failure is then the PAGE's answer, not the transport's, and is marked so: the page's
    // title rides in its text, and a page titled "Insufficient credits" is not Firecrawl running
    // dry (#350) - only a transport's own failure is read for exhaustion.
    const status = Number(result?.statusCode);
    let statusRefused = false;
    if (result?.ok && Number.isInteger(status) && status >= 400) {
      result = { ...result, ok: false, error: `the page answered HTTP ${status}${result.title ? ` (${String(result.title).slice(0, 80)})` : ''} - an error page is not evidence` };
      statusRefused = true;
    }

    // From here the page is paid for. Until its ledger entry is appended, a refusal leaves the fetch unrecorded, and says so
    // (`unrecorded`); a later run takes what it left for nothing and fetches the page again (ADR-0240).
    let entry = null;
    const recording = (step) => { try { return step(); } catch (err) { throw unrecorded(err, entry?.file ?? null); } };
    // Every step from here to the entry - the capture's reading for its hash, the ledger's reading and the append - waits
    // out another program's hold out of one budget, taken now the fetch has returned (`stretchWaits`).
    const stretch = stretchWaits(sleep, log);
    const chain = { fetched: true, sleep: stretch.sleep(PATHS.ledger), waitMs: stretch.left };

    if (!result?.ok) {
      recording(() => appendFetch(root, {
        op: 'fail', url, raw: '', bodySha256: '',
        transport: result?.transport || transportName,
        discoveredBy,
        cmd: result?.cmd ?? '', error: result?.error ?? 'unknown failure', at,
      }, chain));
      return { status: 'failed', url, entry: null, reason: result?.error ?? 'unknown failure', spent: 1, waits, ...(statusRefused ? { statusRefused } : {}) };
    }

    // A page the reader will never read is not a capture: readCaptures refuses a file over
    // CAPTURE_MAX_BYTES as `capture-too-large` and the gate blocks on it, so a 40 MB answer
    // written here was a capture, a ledger entry and an evidence row the corpus then could
    // not hold (found 2026-10-02, break-test pass 3). Refused before anything is written.
    const bodyBytes = Buffer.byteLength(String(result.markdown ?? ''), 'utf8');
    if (bodyBytes > CAPTURE_MAX_BYTES) {
      const error = `the page's text is ${(bodyBytes / 1024 / 1024).toFixed(1)} MB, over the ${CAPTURE_MAX_BYTES / 1024 / 1024} MB a capture may hold - not kept`;
      recording(() => appendFetch(root, {
        op: 'fail', url, raw: '', bodySha256: '',
        transport: result.transport || transportName,
        discoveredBy,
        cmd: result.cmd ?? '', error, at,
      }, chain));
      return { status: 'failed', url, entry: null, reason: error, spent: 1, waits };
    }

    entry = recording(() => writeRaw(root, result, { date: day }));
    // The capture just written is read back for its hash as a writer reads, a held reading waited out as the append's is
    // (`bodyHashOf`): one reading, refused for a moment, left the paid page unrecorded (round 6 of the phase-2 review of
    // the locks, 2026-11-13, F1).
    const bodySha256 = recording(() => bodyHashOf(root, entry.file, { waitMs: stretch.left(), sleep: stretch.sleep(entry.file) }));
    const source = writeSource(root, entry.file, result.source, result.markdown);
    recording(() => appendFetch(root, {
      op: 'scrape',
      url: entry.url,
      type,
      raw: entry.file,
      bodySha256,
      source: source?.file,
      sourceSha256: source?.sha256,
      sourceOmitted: source?.omitted,
      transport: entry.transport || transportName,
      discoveredBy,
      completeness: entry.completeness,
      omitted: entry.omitted,
      cmd: entry.command,
      // The moment, not midnight of its day (rank 9, 2026-10-04 gap audit). The day stays in
      // `retrieved` on the capture and in the evidence row.
      at,
      cacheState: result.cacheState,
      cachedAt: result.cachedAt,
    }, chain));
    const reused = corpus.captures.byFile.has(entry.file);
    rememberCapture(corpus.captures, entry, { latest: true });   // the fetch that just happened is current, reused file or new

    // Ids are allocated from the table ON DISK, under the lock - a caller's in-memory
    // list can be stale by the time it gets here, and a duplicated E-## silently changes
    // what every citation to it means. Read once, and the row is written from that reading: a
    // reading refused for a moment held no rows, so the id came from the run's memory alone
    // and the row went in beside the one that stands for an unchanged page, or the file was
    // written over with it (`readDocument`, ADR-0252). A refusal from here on comes after the fetch, and says what
    // it leaves (`afterFetch`).
    const kept = (write) => { try { return write(); } catch (err) { throw afterFetch(err, entry.file); } };
    const text = kept(() => readDocument(ownPath(root, resolve(root, PATHS.evidence)), ''));
    const table = parseTable(text, HEADERS.evidence);
    kept(() => upsertRow(root, PATHS.sources, HEADERS.sources, sourceCells(root, corpus, entry, { ledger, type, title: result.title || titleFromUrl(entry.url), day, usedFor })));

    // A forced re-fetch that came back byte-identical reused the capture (writeRaw never
    // overwrites), so a row on disk may already cite this very file for this URL. Then the
    // row stands: the fetch is in the ledger - the attempt is evidence, and it was paid for -
    // but a second row would supersede the first and make every citation of unchanged content
    // move for nothing (found 2026-10-02, break-test pass 3: rows=2, ledger=2, captures=1).
    // The URL cell is read as `holdsUrl` says (the fresh-eyes re-review of ab08129, F3), and the Raw cell as every reader takes it, a
    // link, a code span or none: as written alone, such a row got a second one (the phase-2 review of the reader, 2026-12-26, F3).
    const rows = table.rows.map((r) => evidenceRow(r));
    // The row that stood for the page: the one of the capture that the cache would have used.
    const was = decision.entry ? rows.findLast((r) => r.raw && r.raw !== entry.file && citedCapture(corpus.captures, decision.entry.file, [r])) : null;
    const standing = rows
      .find((r) => holdsUrl(r.url, entry.url) && (r.raw || reused) && citedCapture(corpus.captures, entry.file, [r]));
    if (standing) {
      return {
        status: 'collected', url: entry.url, entry, row: { id: standing.id, finding: standing.finding },
        reason: `${whyFetched(decision)}; ${was ? `the page has changed since ${was.id} and reads as it did in ${standing.id}, which stands` : `the page is unchanged, so ${standing.id} stands`}`, spent: 1, waits,
      };
    }

    const finding = firstFinding(result.markdown, result.title || url);
    const row = kept(() => addRow(root, corpus, entry, { text, table, retrieved: day, type, finding }));
    return { status: 'collected', url: entry.url, entry, row, reason: `${whyFetched(decision)}${sinceThen(root, was, { id: row.id, raw: entry.file })}`, spent: 1, waits };
  });
}

/**
 * A refusal of the kit's own - a table that cannot be read (`FILE_UNREADABLE`), hidden from its readers, or headed
 * otherwise than the writer writes - met once the page was fetched, its capture written and its ledger entry appended,
 * told what it leaves and what recovers it: the capture and its entry, which a later run writes the page's rows from
 * (`missingRow`), but not where the page's newest row holds the same text (`leftOut`). Until ADR-0240's amendment of
 * 2026-12-25 no run did, and the row was to be added by hand (round 5 of the phase-2 review of the locks, 2026-11-13, F6;
 * ADR-0252's Consequences named the window). A write the system refused - the rename onto a table another program reads
 * without sharing its writes, EPERM - is told the same, after `writeFailure`'s
 * words (round 6 of the phase-2 review of the locks, 2026-11-13, F5). Any other error is passed on as it is.
 */
function afterFetch(err, capture) {
  return leaving(err, `The page was fetched before this refusal: its capture ${capture} and its ledger entry are kept, `
    + 'and a later run that asks for the page writes its rows from them, for nothing, while the capture is fresh, unless the page is unchanged.');
}

/**
 * A refusal met once the page was fetched and before its ledger entry was appended - the capture's write or its reading
 * for the hash, the ledger's reading or its append, each past its wait - told what it leaves: the capture written, if it
 * was, and the fetch unrecorded, so a later run takes the capture for a stray and fetches the page again (ADR-0240). The
 * ledger's append said "could not write research/raw/.fetches.jsonl", and its reading "Nothing was written to it; run
 * again", of a page paid for (round 6 of the phase-2 review of the locks, 2026-11-13, F1).
 */
function unrecorded(err, capture) {
  return leaving(err, capture
    ? `The page was fetched before this refusal and its capture ${capture} written, but no ledger entry records the fetch: `
      + 'a later run takes the capture for a stray and fetches the page again.'
    : 'The page was fetched before this refusal, and no ledger entry records the fetch: a later run fetches the page again.');
}

/**
 * `err` with what it leaves said: appended to the message of a refusal of the kit's own (`NAMED_RUN_REFUSALS`), or set as
 * `leaves` on a write the system refused, which `writeFailure` says after its words. Any other error passes as it is.
 * Each is marked `spent: 1`: thrown after the fetch, the page was paid for, and the run reports it (`runResearch`'s
 * `measured`).
 */
function leaving(err, words) {
  if (!err || typeof err !== 'object') return err;
  if (NAMED_RUN_REFUSALS.has(err.code)) err.message = `${err.message} ${words}`;
  else if (writeFailure(err)) err.leaves = words;
  err.spent = 1;
  return err;
}

/**
 * The captures on record for the page at `url` that the capture index does not hold, read again as a writer reads:
 * each named by a `scrape` entry of the ledger, or cited by an evidence row, for the page in any spelling of its URL
 * (`urlKey`) or for the URL it was asked for, that `readCaptures` would read - a file of research/raw itself, inside
 * the project, within the size a capture may be - and did not. Its reading is tried again as a held rename is
 * (`readTextOrAbsent`, ADR-0252), and the capture is indexed; one that is still held, or that this account may not
 * read, is refused, `FILE_UNREADABLE`, before the page is fetched. One that is gone is left as the index left it. True
 * when a capture was indexed, so the cache decision is asked again. The common case, every capture on record indexed,
 * reads nothing.
 */
function heldCaptures(root, captures, url, { ledger = [], rows = [] } = {}) {
  const key = urlKey(url);
  const forPage = (u) => Boolean(u) && urlKey(u) === key;
  const missing = (raw) => {
    const file = rawPath(raw);
    return file && !captures.byFile.has(file) ? file : '';
  };
  const files = new Set();
  for (const e of ledger) {
    const file = e?.op === 'scrape' && e.raw ? missing(e.raw) : '';
    if (file && (forPage(e.url) || forPage(requestedUrl(e.cmd)))) files.add(file);
  }
  for (const row of rows) {
    const file = row?.raw ? missing(row.raw) : '';
    if (file && forPage(row.url)) files.add(file);
  }
  let indexed = false;
  for (const file of files) {
    // The captures `readCaptures` reads, and only those: a file of research/raw itself, not a dotfile or a source
    // sibling, inside the project by its real path, a regular file, within the size a capture may be.
    const name = file.slice(PATHS.raw.length + 1);
    if (!file.startsWith(`${PATHS.raw}/`) || !name || name.includes('/') || name.startsWith('.') || name.endsWith('.source.html')) continue;
    const named = projectFile(root, file);
    if (named.problem || projectFile(resolve(root, PATHS.raw), name).problem) continue;
    let size = 0;
    try { size = fs.statSync(named.abs).size; } catch { /* the reading below names it */ }
    if (size > CAPTURE_MAX_BYTES) continue;
    const text = readTextOrAbsent(named.abs, null);
    if (text === null) continue;
    const { front, body } = parseCapture(text);
    rememberCapture(captures, captureEntry({
      file, url: front.url, retrieved: front.retrieved, command: front.command, statusCode: front.statusCode,
      transport: front.transport, completeness: front.completeness, omitted: front.omitted, bytes: Buffer.byteLength(body, 'utf8'),
    }), { rank: ledgerRank(ledger) });
    indexed = true;
  }
  return indexed;
}

/**
 * Re-read the capture index from disk and fold it into the caller's snapshot.
 *
 * A run reads its corpus once, then collects for minutes. Deciding freshness from that
 * first read means a page another collector finished in the meantime is fetched again and
 * paid for again.
 */
function refreshCaptures(root, corpus, entries) {
  // Only what the snapshot does not hold, and no sketches: those are the gate's (ADR-0036).
  // With the ledger's rank, so a capture another collector wrote since the snapshot is
  // current only if its fetch came later - the one ordering rule the reopen uses (`newer`,
  // 2026-10-03). The ledger's entries are the ones `collectOne` read under the lock, as
  // `recentlyGone` reads them per page.
  const rank = ledgerRank(entries);
  const known = new Set(corpus.captures.byFile.keys());
  const current = readCaptures(root, { known, sketches: false, rank });
  for (const entry of current.entries) rememberCapture(corpus.captures, entry, { rank });
  // A fetch since the snapshot may have REUSED a capture the snapshot already holds - identical
  // bytes are never written twice - so its position in the ledger moved while its bytes did
  // not. Every known capture the ledger names is decided again with the rank (2026-10-03).
  for (const file of rank.keys()) {
    if (known.has(file)) rememberCapture(corpus.captures, corpus.captures.byFile.get(file), { rank });
  }
  return corpus.captures;
}
