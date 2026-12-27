// http-transport.mjs - the KEYLESS adapter, and the second one.
//
// A seam with one implementation is a hypothesis. This is what makes the transport seam
// real: the same seven-function shape as the Firecrawl adapter, pinned by test.
//
// Pure Node ESM, no dependencies. Built-in `fetch` is asynchronous and the adapter shape
// is synchronous, so the module re-execs ITSELF with a JSON job on stdin and reads the
// answer back - a child-process rendezvous, not a second protocol.
//
// It never reads an API key, never charges a credit, stamps `transport: 'http-keyless'`,
// and grades its own completeness honestly: `full` only at >= 1500 characters of
// markdown, otherwise `partial` with the reason named.

import { spawnSync } from './programs.mjs';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import dns from 'node:dns';
import { holdsWithin } from './core.mjs';
import { fetchEnv, CHILD_OUTPUT_LIMIT, boundedBody, outputOverflow, fetchFailureWithin, noAnswerWithin, internalRedirectsSetting, withoutSecrets, childEnded, partialContentReason } from './runtime.mjs';
import { MAX_RATE_LIMIT_WAIT_MS } from './firecrawl.mjs';

export const name = 'http-keyless';
export const FULL_THRESHOLD = 1500;
const USER_AGENT = 'fetchproof/1.0 (+keyless transport; https://example.invalid/fetchproof)';

// ---------------------------------------------------------------- the rendezvous

const SELF = fileURLToPath(import.meta.url);

/**
 * How long the child's fetch may take, first byte asked to last byte read; a job's `timeout`
 * overrides it. It is shorter than the parent's wait (`runJob`), so the child, not a killed
 * process, says what happened - in the same words (`noAnswerWithin`, runtime.mjs).
 */
const FETCH_BUDGET_MS = 45_000;

// The child's fetch uses a configured proxy only when told to: fetchEnv (runtime.mjs).
function runJob(job, { timeout = 60_000, spawn = spawnSync, nodePath = process.execPath, env = process.env, allowInternalRedirects, allowMadeUpAddresses = false } = {}) {
  // ADR-0110: undefined lets the child decide from the URL asked for; the operator's opt-out,
  // or a caller's explicit choice, overrides it.
  // An unreadable value is a refusal, never the default (#290, internalRedirectsSetting).
  const allow = allowInternalRedirects ?? internalRedirectsSetting(env).value;
  const result = spawn(nodePath, [SELF], {
    input: JSON.stringify({ ...job, ...(allow === undefined ? {} : { allowInternalRedirects: allow }), ...(allowMadeUpAddresses ? { allowMadeUpAddresses } : {}) }),
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: fetchEnv(env),
    maxBuffer: CHILD_OUTPUT_LIMIT,
  });
  // The page did not answer in time; say that, not "spawnSync ETIMEDOUT" (found 2026-09-27).
  if (result.error?.code === 'ETIMEDOUT') return { ok: false, error: noAnswerWithin(timeout) };
  const overflow = outputOverflow(result, 'the keyless fetch');
  if (overflow) return { ok: false, error: overflow };
  // What the child or Node said is another program's words, and is recorded without the environment's secrets
  // (`withoutSecrets`); a child that printed nothing is one line of its stderr (`childEnded`), not the stack whole
  // (the phase-2 review of the transports, round 2, 2026-11-14, F1). The page's own bytes are never rewritten.
  if (result.error) return { ok: false, error: withoutSecrets(result.error.message, env) };
  const text = String(result.stdout ?? '').trim();
  if (!text) return { ok: false, error: childEnded(result, 'the keyless fetch child', env) };
  let answer;
  try {
    answer = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: withoutSecrets(`keyless transport emitted unparseable output: ${err.message}`, env) };
  }
  return typeof answer?.error === 'string' && answer.error ? { ...answer, error: withoutSecrets(answer.error, env) } : answer;
}

// ---------------------------------------------------------------- tag pairs, in linear time

/**
 * Every span a lazy pair regex would match - `/<(names)\b[^>]*>([\s\S]*?)<\/\1>/gi` and its
 * relatives - in order and non-overlapping, found in time linear in the page.
 *
 * The regexes themselves were quadratic on a page with unclosed tags (found 2026-09-30,
 * break-test): an opening tag with no closing tag after it scans to the end of the page, fails,
 * and the next opening tag scans again - 9.4 s for 391 KB of `<div>word`, minutes for a larger
 * page, in the collecting process with no timeout. Here the next '>' and the next closing tag
 * are remembered as the scan moves forward, so no stretch of the page is searched twice.
 *
 *   open   a global regex for where a pair may start; `close(match)` names its closing tag
 *   tag    'attributes' - the opening tag ends where the tag stripper ends a tag (tagEnd): at
 *                         the first '>' outside a quoted attribute value
 *          'none'       - the body starts right after the name (`<script\b[\s\S]*?</script>`)
 *          { find, match } - the same opening tag, which must carry an attribute: `find`
 *          (global) locates where the attribute may start, `match` (sticky) matches the
 *          attribute, which must end before the tag does
 *   close  (openMatch) => the closing pattern's regex source, searched case-insensitively
 *
 * The opening tag ended at the first '>' after the name until 2026-10-25 (review of the B3 fix,
 * F1): a list item, heading, cell, link or content block carrying `title="Tier 3 > unlimited"`
 * kept `unlimited">` as the start of its text. It now ends as a stripped tag ends, so the same
 * tag reads the same way in every pass.
 *
 * The attribute form takes the RIGHTMOST hit inside the tag, as `<a\b[^>]*href=...` backtracked
 * to it. Every hit is listed once, left to right, so the many `<a` of `<a <a <a ...` with one '>'
 * do not search the same stretch each - quadratic again, before 2026-09-30.
 *
 * A pair that finds no closing tag is tried again from the next character, as the regex does, so
 * an opening tag can start inside the one before it: inside one of its quoted values, where a
 * different tag end, body and closing tag follow. So a tag end is remembered by every '=' its scan
 * passed (`ends`), and the tags starting along one long tag do not each scan the rest of it:
 * `<li y='a' ` repeated with no `</li>` would otherwise rescan every later attribute from each.
 * And the closing tags and attribute hits are listed (`occurrences`), as the questions come in
 * any order: a closing tag remembered only forward was searched for again, to the end of the page,
 * after each list item inside a quoted value of the one before it.
 */
function tagPairs(text, { open, tag = 'attributes', close }) {
  const pairs = [];
  const closers = new Map();
  const nextClose = (source, from) => {
    let c = closers.get(source);
    if (!c) {
      const re = new RegExp(source, 'gi');
      let len = 0;
      c = occurrences((after) => { re.lastIndex = after; const m = re.exec(text); len = m ? m[0].length : 0; return m ? m.index : -1; }, () => len);
      closers.set(source, c);
    }
    const k = c.first(from);
    return k < c.at.length ? { at: c.at[k], len: c.items[k] } : { at: -1, len: 0 };
  };
  let scan = null;
  let hits = null;
  const starts = new RegExp(open.source, open.flags.includes('g') ? open.flags : `${open.flags}g`);
  let pos = 0;
  while (pos < text.length) {
    starts.lastIndex = pos;
    const m = starts.exec(text);
    if (!m) break;
    const at = m.index;
    let bodyStart;
    let tagMatch = null;
    if (tag === 'none') {
      bodyStart = at + m[0].length;
    } else {
      scan ??= { text, last: text.lastIndexOf('>'), gt: nextOf(text, '>'), eq: nextOf(text, '='), comments: commentsOf(text), rawText: rawTextOf(text), ends: new Map(), passed: [], passedEnd: -1 };
      if (at >= scan.last) break;           // no '>' from here on: no later tag can end either
      // The '=' the last tag's scan passed are remembered only for a tag starting inside it: a
      // later start cannot reach them otherwise, and remembering every '=' of the page made the
      // link passes about 1.5x slower.
      if (at < scan.passedEnd) for (const equals of scan.passed) scan.ends.set(equals, scan.passedEnd);
      scan.passed.length = 0;
      const end = tagEnd(scan, at);
      if (tag !== 'attributes') {
        if (!hits) {
          let hit = null;
          hits = occurrences((after) => {
            for (tag.find.lastIndex = after; ;) {
              const f = tag.find.exec(text);
              if (!f) return -1;
              tag.match.lastIndex = f.index;
              hit = tag.match.exec(text);
              if (hit) return f.index;
              tag.find.lastIndex = f.index + 1;
            }
          }, () => hit);
        }
        // The rightmost hit after the name whose attribute ends inside the tag. At most one hit
        // runs past the tag's '>': the value of the one before it would have to hold its quote.
        const from = at + m[0].length;
        let h = hits.first(end) - 1;
        while (h >= 0 && hits.at[h] >= from && hits.at[h] + hits.items[h][0].length > end) h -= 1;
        if (h < 0 || hits.at[h] < from) { pos = at + 1; continue; }
        tagMatch = hits.items[h];
      }
      bodyStart = end + 1;
    }
    const c = nextClose(close(m), bodyStart);
    if (c.at === -1) { pos = at + 1; continue; }   // as the regex does: fail here, try the next position
    const end = c.at + c.len;
    pairs.push({ index: at, end, from: bodyStart, to: c.at, open: m, tag: tagMatch, body: text.slice(bodyStart, c.at), whole: text.slice(at, end) });
    pos = end;
  }
  return pairs;
}

/**
 * Every tag replaced by `by`, and the number of tags replaced. A tag is a '<', at least one
 * character, and the first '>' outside a quoted attribute value - as `/<[^>]+>/g` read it, except
 * that a '>' inside `"…"` or `'…'` does not end a tag that starts as HTML starts one (tagEnd).
 * Found 2026-10-25 (reasoning-layer plan, B3): `<span title="Tier 3 > unlimited API requests">`
 * left `unlimited API requests">` in the capture, text no reader of the page sees and that the
 * quote check then accepted.
 *
 * A quote opens a value only right after `=` and optional whitespace, as in HTML: the apostrophe
 * of `title=O'Brien` is part of an unquoted value, and one in text opens nothing. A quote whose
 * partner does not come before the last '>' could end no tag, so it is no quote: the tag ends at
 * its first '>' as before. Failing the tag there instead, and trying the next '<', would look for
 * that quote's partner again from every '<' before it, each time to the end of the page.
 *
 * After the last '>' no tag can end, and there each '<' made the regex scan to the end of the page
 * and fail - quadratic in a run of `<li <a ...` with no '>' (found 2026-09-30). So no tag starts
 * at or after that last '>'. Every other scan ends at a '>' and the next resumes after it, and a
 * quote's partner is looked up once per quote that opens. A quote with no partner before the last
 * '>' is the last of its kind before it, so that lookup - the one that can run past the tag -
 * fails at most once for each kind of quote. Linear.
 */
function stripTags(text, by) {
  const last = text.lastIndexOf('>');
  if (last === -1) return { text, tags: 0 };
  const scan = { text, last, gt: nextOf(text, '>'), eq: nextOf(text, '='), comments: commentsOf(text), rawText: rawTextOf(text) };
  let out = '';
  let tags = 0;
  let kept = 0;
  for (let at = text.indexOf('<'); at !== -1 && at < last; ) {
    const end = tagEnd(scan, at);
    if (end === -1) { at = text.indexOf('<', at + 1); continue; }
    out += text.slice(kept, at) + by;
    tags += 1;
    kept = end + 1;
    at = text.indexOf('<', kept);
  }
  return { text: out + text.slice(kept), tags };
}

/**
 * The next `ch` at or after a position, remembered while the scan moves forward, as `tagPairs`
 * remembers the next '>': a tag with no '=' before its '>' costs two lookups and no regex.
 * Reading every tag through a sticky regex and an array of parts made extraction 1.3-2x slower
 * than the regex it replaced, and the http-linear timing test 30-80% longer (measured 2026-10-25).
 * A position before the last one asked searches again. In tagPairs, where a tag can start inside
 * the one before it, that happens about once per such start, and the search runs only to the next
 * `ch`: an any-order list (`occurrences`) here was up to 1.7x slower on the http-linear shapes, and
 * no shape found made this one superlinear (measured 2026-10-25, review of the B3 fix).
 */
function nextOf(text, ch) {
  let from = -1;
  let at = -1;
  return (pos) => {
    if (from === -1 || pos < from || (at !== -1 && pos > at)) { from = pos; at = text.indexOf(ch, pos); }
    return at;
  };
}

/**
 * Every match of `next(from)` (its index, or -1 for none) in a text, listed left to right as far
 * as the questions reach, with `item()` kept beside each: `first(pos)` is the index in the list of
 * the first match at or after `pos`, or the list's length. Positions may be asked in any order:
 * each match is searched for once, however often the questions go back and forth across it.
 */
function occurrences(next, item = () => null) {
  const at = [];
  const items = [];
  let done = 0;          // every match before `done` is listed; -1 once the text has no more
  let k = 0;             // the last answer
  const first = (pos) => {
    while (done !== -1 && (!at.length || at[at.length - 1] < pos)) {
      const found = next(done);
      if (found === -1) done = -1;
      else { at.push(found); items.push(item()); done = found + 1; }
    }
    if (k < at.length && at[k] >= pos && (k === 0 || at[k - 1] < pos)) return k;
    if (k + 1 < at.length && at[k] < pos && at[k + 1] >= pos) return (k += 1);
    let lo = 0;
    let hi = at.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (at[mid] < pos) lo = mid + 1; else hi = mid; }
    return (k = lo);
  };
  return { at, items, first };
}

const QUOTE_OPENS = /=[\t\n\f\r ]*["']/y;

/**
 * The comments of a text, as tagEnd reads them (2026-10-27, review of PR #440, BR-2 and R-1).
 * `end(pos)` is the first `-->` at or after `pos`, or -1. `inside(p)` says whether the '<' at `p`
 * lies inside a comment: after the last `<!--` before it, and before that comment's `-->` - or,
 * for a `<!--` with no `-->` after it, before its first '>'. The last `<!--` before `p` decides,
 * so a `<!--` inside another comment opens one of its own, as `-->` searched from `<!--` reads it.
 * `stop(open)` is where the comment opened by the `<!--` at `open` stops - its `-->`, or with none
 * after it its first '>' - or -1 when neither follows; `inside` and `rawTextOf` both read it there.
 * Every lookup is remembered as the scan moves forward (nextOf, occurrences), and a page with no
 * comment answers at once: no stretch is searched twice for a `<!--`, a `-->` or that comment's '>'.
 */
function commentsOf(text) {
  const end = nextOf(text, '-->');
  const gt = nextOf(text, '>');
  const stop = (open) => { const close = end(open + 4); return close !== -1 ? close : gt(open + 4); };
  if (!text.includes('<!--')) return { end, stop, inside: () => false };
  const opens = occurrences((after) => text.indexOf('<!--', after));
  let open = -1;
  let until = -1;
  return {
    end,
    stop,
    inside(p) {
      const k = opens.first(p) - 1;
      if (k < 0) return false;
      if (opens.at[k] !== open) {
        open = opens.at[k];
        until = stop(open);
        if (until === -1) until = Infinity;
      }
      return p < until;
    },
  };
}

/**
 * The elements whose content HTML reads as text, never as tags (RCDATA and RAWTEXT). mainContent
 * and htmlToMarkdown remove <script>, <style>, <noscript> and <iframe> whole first (BLOCK_DROP),
 * but resultLinks and titleOf read the raw page, where an `<a class='` in a script ran on to an
 * apostrophe in the first result's snippet and took that result with it (2026-10-27, review of
 * PR #440, FRA2-1). <plaintext> is obsolete, and nothing ends it.
 */
const RAW_TEXT = /<(textarea|title|xmp|noembed|noframes|script|style|noscript|iframe)\b/gi;
/** A RAW_TEXT opening tag (its name in group 1), or a `<!` or `<?`, inside which nothing opens. */
const DATA_NEXT = new RegExp(`<[!?]|${RAW_TEXT.source}`, 'gi');

/**
 * Whether the '<' at `p` lies in the content of a RAW_TEXT element (2026-10-27, review of PR #440,
 * FRA-2 of the BR-2 fix): after a RAW_TEXT opening tag, and at or before the first closing tag of
 * that name after it - to the end of the text when none follows, where HTML too reads the rest of
 * the page as the element's text. The elements are found FORWARD, as HTML reads them: inside one,
 * no '<' opens another, so the next opening tag is looked for only after its closing tag. Taking
 * the last opening tag before `p` instead, an `'<iframe></iframe>'` string in a script ended the
 * script at that `</iframe>`, and an `<a class='` after it took a search result with it again
 * (FRA3-1). Nor does one open inside a comment, which is stepped over to where commentsOf stops it
 * (an instance of its own, whose lookups only move forward), or inside any other `<!` or `<?`,
 * stepped over to its first '>', as tagEnd reads them: a `<!-- <title> -->` ran on to a `</title>`
 * in a later script string, and the script was never opened (FRA4-1). One exception: an opening
 * tag, or a `<!--`, inside a quoted attribute value (or anywhere inside a tag) is still taken as
 * one, as tag ends are not read here; such a `<!--` steps the scan to its `-->` (FRA5-2, recorded).
 * The elements found so far are listed once, and each stretch is searched once.
 */
function rawTextOf(text) {
  const comments = commentsOf(text);
  const gt = nextOf(text, '>');
  const opens = [];
  const untils = [];
  let pos = 0;
  let done = false;
  const extend = (p) => {
    while (!done && (!opens.length || untils[untils.length - 1] < p)) {
      DATA_NEXT.lastIndex = pos;
      const m = DATA_NEXT.exec(text);
      if (!m) { done = true; break; }
      if (!m[1]) {
        const stop = text.startsWith('<!--', m.index) ? comments.stop(m.index) : gt(m.index + 1);
        if (stop === -1) { done = true; break; }   // it runs to the end: nothing opens after it
        pos = stop + 1;
        continue;
      }
      const re = new RegExp(`</${m[1]}\\b`, 'gi');
      re.lastIndex = m.index + 1;
      const c = re.exec(text);
      opens.push(m.index); untils.push(c ? c.index : Infinity);
      if (!c) { done = true; break; }
      pos = c.index + 1;
    }
  };
  return (p) => {
    extend(p);
    let lo = 0; let hi = opens.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (opens[mid] < p) lo = mid + 1; else hi = mid; }
    return lo > 0 && p <= untils[lo - 1];
  };
}

/**
 * A letter or '/': after a '<', where HTML starts a tag. A `<!` or `<?` starts a comment, a
 * declaration or a processing instruction, which reads no quoted value (tagEnd).
 */
const startsTag = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '/';

/**
 * Where the tag opened by the '<' at `at` ends, or -1 for `<>`: no tag, as `[^>]+` needs one
 * character. The one reading of a tag's end, for the stripper and for every pass that reads a tag
 * by name (tagPairs). Where the scan has gone from an '=' on depends on that '=' alone, so with
 * `ends` (tagPairs) a scan reaching a remembered '=' stops there, and the '=' it passed are left in
 * `passed` for tagPairs to remember.
 *
 * Only a '<' that starts a tag reads quoted values. Any other - `a <= "x > y" and more` in text -
 * ends at its first '>' as `/<[^>]+>/` read it: reading its `="` as a value swallowed the rest of
 * the sentence, to the '>' after the next '"' (found 2026-10-25, review of the B3 fix, F2). It is
 * still stripped as a tag, as before B3: reading it as text instead, as HTML does, also keeps
 * `<\/jats:title>` in the abstract of a captured Crossref record, so it would change what counts
 * as a tag on a page already in the corpus.
 *
 * A comment is no tag: `<!--` ends at the next `-->`, as HTML ends it, and nothing inside it opens
 * a quoted value. Read as a tag that starts with '!', a `="` or `='` in a comment ran on to the
 * next quote of its kind on the page, and the page's <main> lost its words to one "tag" (found
 * 2026-10-27, review of PR #440, BR-2). A `<!--` with no `-->` after it ends at its first '>' and
 * reads no quoted value, as `/<[^>]+>/` read it: HTML reads the rest of the page as the comment,
 * which would take every word after it out of the capture.
 *
 * A pass that finds a tag by name (tagPairs) still finds one written inside a comment, as it did
 * before B3, and such a tag reads no quoted value either: it ends at its first '>', as before B3.
 * Reading its quotes, `<!-- <div class='promo -->` ran on to the apostrophe of "It's" in the
 * content after the comment, and the content block was neither kept nor reported dropped: a
 * capture of the sidebar graded `full` (found 2026-10-27, review of PR #440, R-1 of the BR-2 fix).
 * Where a comment lies is read by `commentsOf`.
 *
 * Any other `<!` - a DOCTYPE, `<![CDATA[`, a bogus comment - and any `<?` ends at its first '>' and
 * reads no quoted value, as HTML ends a bogus comment and as `/<[^>]+>/` read it: what follows that
 * '>' is text a reader sees. Reading their quotes, `<?php $label = 'Upgrade ?>` ran on to the next
 * apostrophe on the page, and <main> lost its words (2026-10-27, review of PR #440, FRA-2). So does
 * a tag in the content of a <textarea>, <title>, <xmp>, <noembed>, <noframes>, <script>, <style>,
 * <noscript> or <iframe> (RAW_TEXT, `rawTextOf`), which HTML reads as text.
 */
function tagEnd(scan, at) {
  const { text, last, gt, eq, ends } = scan;
  if (text[at + 1] === '>') return -1;
  if (text[at + 1] === '!' && text.startsWith('<!--', at)) {
    const close = scan.comments.end(at + 4);
    return close === -1 ? gt(at + 1) : close + 2;
  }
  if (!startsTag(text[at + 1]) || scan.comments.inside(at) || scan.rawText(at)) return gt(at + 1);
  let i = at + 1;
  const passed = ends ? scan.passed : null;
  let end;
  for (;;) {
    // Every step lands at or before the last '>', so a '>' is always ahead.
    const close = gt(i);
    const equals = eq(i);
    if (equals === -1 || equals > close) { end = close; break; }
    if (ends) {
      const known = ends.size ? ends.get(equals) : undefined;
      if (known !== undefined) { end = known; break; }
      passed.push(equals);
    }
    QUOTE_OPENS.lastIndex = equals;
    const partner = QUOTE_OPENS.test(text) ? text.indexOf(text[QUOTE_OPENS.lastIndex - 1], QUOTE_OPENS.lastIndex) : -1;
    i = partner !== -1 && partner < last ? partner + 1 : equals + 1;
  }
  if (ends) scan.passedEnd = end;
  return end;
}

/** `text.replace(pairRegex, fn)`, through tagPairs. */
function replacePairs(text, spec, fn) {
  const parts = [];
  let last = 0;
  for (const pair of tagPairs(text, spec)) {
    parts.push(text.slice(last, pair.index), fn(pair));
    last = pair.end;
  }
  parts.push(text.slice(last));
  return parts.join('');
}

/** `<name\b[^>]*>BODY</name>` for any of `names`, the closing tag matching the opening one. */
const named = (names) => ({ open: new RegExp(`<(${names})\\b`, 'gi'), close: (m) => `<\\/${m[1]}>` });

// ---------------------------------------------------------------- html -> markdown

const BLOCK_DROP = { ...named('script|style|noscript|svg|iframe|form|template'), tag: 'none' };

/**
 * One numeric character reference. HTML reads 0, a surrogate, and anything past U+10FFFF
 * as U+FFFD: String.fromCodePoint THROWS on the last, so one malformed entity crashed the
 * whole scrape (Arena break test 8, 2026-09-28).
 */
function codePoint(n) {
  return Number.isSafeInteger(n) && n > 0 && n <= 0x10FFFF && (n < 0xD800 || n > 0xDFFF)
    ? String.fromCodePoint(n) : '\uFFFD';
}

export function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  // One pass over every reference kind at once: three passes in turn decoded `&#38;lt;` to
  // `&lt;` and then to `<`, so a page spelling an ampersand numerically was read twice
  // (found 2026-10-03, review of the G3 fix).
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ref) => {
    if (/^#x/i.test(ref)) return codePoint(parseInt(ref.slice(2), 16));
    if (ref[0] === '#') return codePoint(Number(ref.slice(1)));
    return named[ref.toLowerCase()] ?? all;
  });
}

/**
 * Word density picks the block a reader came for - but a page's critical sentence is
 * often in a SHORTER sibling (a quota exception, a footnote, a caveat box). Discarding
 * those and still calling the result `full` is how a capture loses the one fact a claim
 * rests on while reporting that nothing is missing.
 *
 * So this returns the chosen block AND what it left behind, and the caller grades
 * honestly on both.
 */
const BLOCKS = named('article|main|section|div');
const SEMANTIC_MIN_WORDS = 100;

/**
 * The block the page itself declares as its content: the largest <main> or <article> with
 * at least SEMANTIC_MIN_WORDS words, as `tagPairs` gives it, or null.
 *
 * Searched on its own, not among the div blocks. That search is lazy and non-overlapping,
 * so when <main> sits inside wrapper divs - as it does on GitHub Docs - the outer div's
 * match ends at the first </div> inside <main>, and <main> is never a candidate. On
 * 2026-09-27 that kept the 262-character summary of a Docs article and dropped the
 * 17,385-character <main> around it; Firecrawl captured the same page whole.
 */
function declaredContent(html) {
  // Counted once each: with the best one's words counted again for every candidate, a page of one long <main> and many short ones took
  // time that grew with the square of it (Fable's review, 2026-12-24, F-63).
  const candidates = tagPairs(html, named('main|article'))
    .map((pair) => ({ pair, words: wordsOf(pair.body) }))
    .filter(({ words }) => words >= SEMANTIC_MIN_WORDS);
  if (!candidates.length) return null;
  return candidates.reduce((best, one) => (one.words > best.words ? one : best)).pair;
}

/** How many times over a page's length may be read, in all, in search of blocks whose every word the kept part holds (`leftOut`). */
const SEARCHES_AT_MOST = 64;

/**
 * The `blocks` (`tagPairs`) of five words or more that the kept part `best` does not hold, as `{ words, text }`; `places` are its spans
 * in the page, in order.
 *
 * A block whose text stands in the kept part all the same is not lost - a copy for small screens, a notice said twice - so each
 * was searched for in it from its start, and a page of many small blocks took time that grew with its square: 11.6 s for 760 KB
 * of short <div>s, about 1.5 hours at the size a page may have, in the collecting process, which has no deadline (Fable's review,
 * 2026-12-24, F-63). A block's place answers first now, then its words: one that the kept part does not hold - so with every
 * block left out on the pages this repository keeps - answers with no search. The rest are searched for, up to
 * SEARCHES_AT_MOST lengths of the page in all (`holdsWithin`); past that a block counts as left out, as what cannot be shown to be
 * kept does. So is the kept part in the blocks that may wrap it, for as much again.
 */
function leftOut(blocks, best, places, pageLength) {
  const pieces = (text) => text.split(/[\s<>]+/);
  const held = new Set(pieces(best));
  const [purse, wrapping] = [1, 2].map(() => ({ left: SEARCHES_AT_MOST * pageLength }));
  let at = 0;
  const inPlace = ({ from, to }) => {
    while (at + 1 < places.length && places[at + 1].index <= from) at += 1;
    return places[at].index <= from && to <= places[at].end;
  };
  const inWords = (text) => {
    // The first and last piece may be cut short in the block, so those between them are compared.
    return pieces(text).slice(1, -1).every((piece) => held.has(piece)) && holdsWithin(purse, best, text);
  };
  return blocks.filter((block) => !inPlace(block))
    .map(({ body }) => ({ words: wordsOf(body), text: body }))
    .filter(({ words, text }) => words >= 5 && !inWords(text) && !holdsWithin(wrapping, text, best));
}

export function mainContent(html) {
  const cleaned = replacePairs(String(html), BLOCK_DROP, () => ' ');

  // A page that marks its content, and puts real text in it, is believed. What is dropped
  // is then whatever has words OUTSIDE that block - navigation, sidebars, footers, and any
  // caveat box the page put elsewhere - counted the same way as below, so the grade stays
  // honest about what the capture left out.
  const declared = declaredContent(cleaned);
  if (declared) {
    // Cut out where it stands: looked for by its text, a block that repeats itself took the square of the page's length (F6).
    const outside = `${cleaned.slice(0, declared.from)} ${cleaned.slice(declared.to)}`;
    // Outside the declared content, a block that is mostly link text is navigation -
    // breadcrumbs, sidebars, "skip to content" - not content the capture lost. Counting it
    // graded every keyless docs capture `partial` (20 such blocks on the Docs page above).
    // A block of prose outside <main> is still reported: that is where a caveat box would be.
    const dropped = tagPairs(outside, BLOCKS)
      .map((p) => ({ words: wordsOf(p.body), text: p.body }))
      .filter((entry) => entry.words >= 5 && linkShare(entry.text) < 0.5);
    return { html: declared.body, dropped, chosenWords: wordsOf(declared.body), totalWords: wordsOf(cleaned), basis: 'declared' };
  }

  const blocks = tagPairs(cleaned, BLOCKS);

  // Selection considers only substantial blocks; the DROP analysis considers them all.
  // Filtering short blocks out of both is how a 60-character caveat box - exactly the
  // shape a quota exception takes - disappeared without ever being counted as missing.
  let best = cleaned;
  let bestScore = density(cleaned);
  // Where the kept part lies in the page: all of it, one block, or its sections.
  let places = [{ index: 0, end: cleaned.length }];
  for (const block of blocks) {
    if (block.body.length <= 200) continue;
    const value = density(block.body);
    if (value > bestScore) { best = block.body; bestScore = value; places = [block]; }
  }

  // A run of sections is the content, not a set of rivals for it (found 2026-09-28):
  // nodejs.org/api/fs.html is 314 <section>s with no <main>, and the densest one - 1,095
  // characters - was kept while ~40,500 words were graded away as outside it. When the
  // chosen block holds under a quarter of the page's words and the page's sections hold at
  // least half, the sections are taken together, in order.
  const totalWords = wordsOf(cleaned);
  const sections = tagPairs(cleaned, named('section'));
  const sectionWords = sections.reduce((sum, s) => sum + wordsOf(s.whole), 0);
  let basis = 'densest';
  if (sections.length >= 3 && wordsOf(best) < totalWords / 4 && sectionWords >= totalWords / 2) {
    best = sections.map((s) => s.whole).join('\n');
    basis = 'sections';
    places = sections;
  }

  // Around a run of sections, as around a declared <main>, a block that is mostly links is
  // navigation, not content the capture lost.
  const dropped = leftOut(blocks, best, places, cleaned.length).filter((entry) => basis !== 'sections' || linkShare(entry.text) < 0.5);

  return { html: best, dropped, chosenWords: wordsOf(best), totalWords, basis };
}

/** The share of a block's words that sit inside links: near 1 for navigation, near 0 for prose. */
function linkShare(html) {
  const total = wordsOf(html);
  if (!total) return 0;
  const linked = tagPairs(String(html), named('a')).reduce((sum, p) => sum + wordsOf(p.body), 0);
  return linked / total;
}

function wordsOf(html) {
  return decodeEntities(stripTags(String(html), ' ').text).split(/\s+/).filter(Boolean).length;
}

function density(html) {
  const stripped = stripTags(html, ' ');
  const tags = stripped.tags + 1;
  const words = decodeEntities(stripped.text).split(/\s+/).filter(Boolean).length;
  return words / tags;
}

export function htmlToMarkdown(html) {
  let text = String(html);
  text = replacePairs(text, BLOCK_DROP, () => ' ');
  text = replacePairs(text, { open: /<!--/g, tag: 'none', close: () => '-->' }, () => ' ');
  // The block passes convert their bodies WITHOUT decoding entities: the page-level pass
  // below strips every tag that is left, and a `<` decoded here would be read there as the
  // start of one. A list item holding `x &lt; 5 and y &gt; 2` came out as `x 2`, a table cell
  // and a heading the same, while a paragraph - converted once - survived (found 2026-10-03,
  // output-reliability audit G3). Entities are decoded exactly once, at the end.
  text = replacePairs(text, { open: /<h([1-6])\b/gi, close: (m) => `<\\/h${m[1]}>` },
    (p) => `\n\n${'#'.repeat(Number(p.open[1]))} ${inline(p.body, { decode: false })}\n\n`);
  text = replacePairs(text, named('li'), (p) => `\n- ${inline(p.body, { decode: false })}`);
  text = replacePairs(text, named('tr'), (p) => {
    const cells = tagPairs(p.body, { open: /<t[dh]\b/gi, close: () => '<\\/t[dh]>' }).map((c) => inline(c.body, { decode: false }));
    return cells.length ? `\n| ${cells.join(' | ')} |` : '\n';
  });
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|section|article|tbody|table|ul|ol|blockquote)>/gi, '\n\n');
  text = inline(text);
  return text.replace(/\n{3,}/g, '\n\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').trim();
}

// A link is an <a> whose opening tag carries an href, matched as the regex matched it; the tag
// ends where every tag ends (tagEnd), so a quoted '>' before or after the href ends nothing.
const LINK = { open: /<a\b/gi, tag: { find: /href=/gi, match: /href=["']([^"']*)["']/iy }, close: () => '<\\/a>' };

/**
 * Inline markup to Markdown. `decode: false` leaves entities as written, for a body that a
 * later pass will strip tags from and decode (the block passes above); the page-level pass
 * decodes once. A link's label is never decoded on its own: the tag-stripping pass below
 * runs over it afterwards, and a `<` decoded first was read there as a tag (`[limit 2](/x)`
 * for `limit &lt; 10 and burst &gt; 2`, in a paragraph; found 2026-10-03, review of the G3
 * fix). Its emptiness is judged on the decoded text, so `&nbsp;` alone is as empty as a space.
 */
function inline(html, { decode = true } = {}) {
  const finish = (text) => (decode ? decodeEntities(text) : text);
  let text = replacePairs(String(html), LINK, (p) => {
    const label = stripTags(p.body, '').text.trim();
    return decodeEntities(label).trim() ? `[${label}](${p.tag[1]})` : '';
  });
  text = replacePairs(text, named('strong|b'), (p) => `**${p.body}**`);
  text = replacePairs(text, named('em|i'), (p) => `*${p.body}*`);
  text = replacePairs(text, named('code'), (p) => `\`${p.body}\``);
  return finish(stripTags(text, ' ').text).replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * A page's name: its `<title>`, else its first `<h1>`, on one line. The `<h1>` fallback is
 * collapsed as the title is since 2026-11-08: it kept a line break the page wrote or encoded
 * (`A&#13;B` came back "A", CR, "B") and a tab. The cell and front-matter writers write a line
 * break as a space, but the error an error-status page is recorded with carried the title as it
 * was, and a tab reached the front matter (a residual of the re-review of 88fe19a, 2026-11-07,
 * F1). The browser route names a page here too.
 */
export function titleOf(html) {
  const [tag] = tagPairs(String(html), named('title'));
  if (tag) return decodeEntities(tag.body).replace(/\s+/g, ' ').trim();
  const [h1] = tagPairs(String(html), named('h1'));
  return h1 ? inline(h1.body).replace(/\s+/g, ' ').trim() : '';
}

/**
 * An honest self-assessment. `capture-completeness` then judges it.
 *
 * Length alone is not completeness: an extraction can be long and still have dropped
 * the section a claim needs. A capture is `full` only when it is substantial AND the
 * extractor discarded nothing a reader would have seen.
 */
export function gradeCompleteness(markdown, extraction = null) {
  const length = String(markdown).length;
  const reasons = [];

  if (length < FULL_THRESHOLD) {
    reasons.push(`only ${length} characters of main content were extracted (below the ${FULL_THRESHOLD}-character bar)`);
  }
  const dropped = extraction?.dropped ?? [];
  if (dropped.length) {
    const words = dropped.reduce((sum, entry) => sum + entry.words, 0);
    reasons.push(
      `${dropped.length} sibling section(s) totalling ~${words} words were outside ${extraction?.basis === 'declared' ? "the page's main content" : 'the densest block'} and are not in this capture`,
    );
  }

  if (!reasons.length) return { completeness: 'full', omitted: '' };
  return { completeness: 'partial', omitted: reasons.join('; ') };
}

/**
 * The grade with the child's charset fallback beside it. Found 2026-10-03 (output-reliability
 * audit, G7): a body the child could only read as UTF-8, against a charset it did not know,
 * was graded like one read as declared. It is not known to be the page, whatever its length,
 * and the reason names the charset the server declared.
 */
function withDecodeFallback(grade, job) {
  if (!job.decodeFallback) return grade;
  return { completeness: 'partial', omitted: [grade.omitted, job.decodeFallback].filter(Boolean).join('; ') };
}

/**
 * Why a page the server sent compressed is not known to be whole, or '' when it came as the
 * scrape asks for it, uncompressed (independent audit 2026-11-04, FP-015 (E-1); ADR-0216).
 *
 * Node's fetch decodes gzip, deflate and br with a flush that reads a stream cut short to its
 * end without an error. A server that sent the first half of a gzip page as a whole HTTP
 * message, its Content-Length matching, had the half read as the page, HTTP 200, graded `full`:
 * only the stream's own trailer, which fetch does not check, said it was cut. No option of
 * fetch's turns the decoding off, so the scrape asks for `Accept-Encoding: identity`, and a
 * coding the server sends anyway - any but `identity`, decoded or not - is named here.
 */
function compressedReason(job) {
  const codings = String(job.contentEncoding ?? '').split(',').map((c) => c.trim().toLowerCase()).filter((c) => c && c !== 'identity');
  if (!codings.length) return '';
  return `the server sent the page compressed (Content-Encoding: ${codings.join(', ')}) although none was asked for, `
    + 'and a compressed body cut short reads without an error - it is not known to be the whole page';
}

/**
 * Why a body the server ended by closing its connection is not known to be whole, or '' when its length was declared -
 * a Content-Length, or a chunked Transfer-Encoding (`framed` true) - or the route did not see (undefined). RFC 9112 (6.3,
 * rule 8) reads such a body as "the number of octets received prior to the server closing the connection", so a server
 * that crashed or a proxy that timed out mid-body gave half a page with no error, graded full (the phase-2 review of
 * the transports, round 2, 2026-11-14, F8). ADR-0216's "a cut in transit is refused" holds for the two framings that
 * declare a length. The keyless child reports `framed`; on the browser route the guard does, for a plain-http page.
 */
export function unframedReason(framed) {
  return framed === false
    ? 'the server declared no length and ended the body by closing the connection, as a cut does - it is not known to be the whole page'
    : '';
}

/**
 * Why the body is not known to be the page, from how it travelled: sent compressed, a 206 not shown to be every byte,
 * ended by a closed connection. The verbatim and the page grades both add these; the rule, said once for every route,
 * is that a capture is graded full only when the kit can show its body is the whole page asked for (ADR-0246, amended
 * 2026-11-14).
 */
function transitReasons(job) {
  // The child counts the bytes after fetch decoded them, and a range counts the coded ones (RFC 9110, 14.4 and 8.4): a body
  // sent with a content coding has no count to hold its range to, and the decoded one had been quoted as what arrived (the
  // phase-2 review of the transports, round 3, 2026-11-15, F4).
  const coded = compressedReason(job);
  const bodyBytes = Number.isFinite(job.bodyBytes) && !coded ? job.bodyBytes : null;
  return [coded, partialContentReason(job.statusCode, job.contentRange, bodyBytes), unframedReason(job.framed)].filter(Boolean);
}

/**
 * A body that holds a NUL byte, as the child read it - not UTF-16, whose code units carry one for every ASCII
 * character and which the decoder reads away - is no text, whatever its Content-Type says: git's test, and the kit's
 * own for a file (`looksBinary`, ADR-0128, the first 8000 bytes). A single-byte decoder takes every byte, so a PDF or
 * random bytes served as `text/plain; charset=ISO-8859-1` - an old Apache default for a file of unknown type - were
 * kept, graded full (the phase-2 review of the transports, round 2, 2026-11-14, F15). Refused in ADR-0105's words, so
 * the refusal is the standing one (`fetch-failure.mjs`).
 */
export const BINARY_PROBE = 8000;
const holdsNul = (text) => String(text ?? '').slice(0, BINARY_PROBE).includes(String.fromCharCode(0));

// ---------------------------------------------------------------- the adapter

export function command(argv) {
  return ['http-keyless', ...argv].map((p) => (/\s/.test(p) ? JSON.stringify(p) : p)).join(' ');
}

/**
 * What a response's Content-Type says about how to keep it.
 *
 * `html` - a page: extract the main content, and grade by what extraction kept (the length
 * bar and the dropped siblings). A response with no Content-Type is treated as html, which
 * is what every response was before the type was read.
 * `text` - JSON, XML, CSV, plain text, Markdown: kept verbatim, and graded on whether the
 * body arrived at all. Nothing was extracted, so nothing can have been dropped. Found
 * 2026-09-26: a complete 748-character GitHub API response was graded `partial` by the
 * HTML length bar.
 * `binary` - PDF, images, archives: `response.text()` is not a faithful copy of these, so
 * `scrape` refuses them by name and keeps no capture (ADR-0105). They had been kept and
 * graded partial, which put megabytes of unrecoverable text into a committed corpus.
 */
export function bodyKind(contentType) {
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (!type || type === 'text/html' || type === 'application/xhtml+xml') return 'html';
  if (type.startsWith('text/')) return 'text';
  if (/^application\/([\w.+-]+\+)?(json|xml|yaml|x-yaml|x-ndjson|csv|javascript)$/.test(type)) return 'text';
  return 'binary';
}

function verbatim(url, job, argv) {
  const body = job.body ?? '';
  const reasons = [];
  if (!body.length) reasons.push('the response body was empty');
  if (job.decodeFallback) reasons.push(job.decodeFallback);
  reasons.push(...transitReasons(job));
  return {
    ok: true,
    url: job.url ?? url,
    title: '',
    markdown: body,
    statusCode: job.statusCode ?? '',
    transport: name,
    cmd: command(argv),
    completeness: reasons.length ? 'partial' : 'full',
    omitted: reasons.join('; '),
  };
}

/** How long a server's own reason may run in a failure message: one line, not its page. */
export const REASON_MAX = 160;

/**
 * What the server said when it refused: a JSON `message`, an HTML title, or the first line
 * of a text body - one line, bounded, '' when it said nothing readable. Found 2026-10-02: a
 * keyless fetch of a github.com page answered 403 and the kit recorded "HTTP 403", nothing
 * else; the body named the refuser (a sandbox proxy, not GitHub), and it took curl to learn
 * that (docs/decisions/2026-10-02-github-plain-fetch-refusal). The reason rides beside the
 * status, in the ledger and on the terminal, so the next refusal explains itself.
 */
export function serverReason({ contentType = '', body = '' } = {}) {
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  const text = String(body ?? '');
  let reason = '';
  if (/json/.test(type)) {
    try { const parsed = JSON.parse(text); if (parsed && typeof parsed.message === 'string') reason = parsed.message; } catch { /* not JSON after all: nothing to quote */ }
  } else if (/html/.test(type)) {
    reason = titleOf(text) ?? '';
  } else if (/^text\//.test(type)) {
    reason = text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? '';
  }
  reason = reason.replace(/\s+/g, ' ').trim();
  if (!reason) return '';
  return reason.length > REASON_MAX ? `${reason.slice(0, REASON_MAX)}...` : reason;
}

/**
 * The job's failure, with the server's own reason beside the status when it gave one - another program's words, so
 * without the secrets of `env`, the environment the child fetched with (`withoutSecrets`).
 */
function refusal(job, env = process.env) {
  const said = withoutSecrets(serverReason(job), env);
  return said ? `${job.error} - the server said: "${said}"` : job.error;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * An HTTP-date as epoch milliseconds, or null: the three forms RFC 9110 (5.6.7) has a recipient
 * accept, each read as UTC - IMF-fixdate `Sun, 06 Nov 1994 08:49:37 GMT`, the obsolete RFC 850
 * `Sunday, 06-Nov-94 08:49:37 GMT` (a two-digit year more than 50 years ahead is the previous
 * century, as 5.6.7 says) and asctime `Sun Nov  6 08:49:37 1994`.
 *
 * Date.parse was the reader, and it is too lenient and too local: it took "-5", "1.5" and
 * "5, 10" for dates long past, so a 429 was retried at once, and it read an asctime date - which
 * names no zone - as this machine's local time, three hours early on a +0300 PC (reviews of
 * #313, 2026-10-18). Anything that is not one of the three forms is no date.
 */
export function httpDate(value, now = Date.now()) {
  const text = String(value ?? '').trim();
  const clock = (h, m, s) => [Number(h), Number(m), Number(s)];
  let day; let month; let year; let time;
  let m = /^[A-Za-z]{3}, (\d{2}) ([A-Za-z]{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(text);
  if (m) { [day, month, year, time] = [Number(m[1]), m[2], Number(m[3]), clock(m[4], m[5], m[6])]; }
  else if ((m = /^[A-Za-z]{6,9}, (\d{2})-([A-Za-z]{3})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(text))) {
    [day, month, time] = [Number(m[1]), m[2], clock(m[4], m[5], m[6])];
    year = 2000 + Number(m[3]);
    if (year > new Date(now).getUTCFullYear() + 50) year -= 100;
  } else if ((m = /^[A-Za-z]{3} ([A-Za-z]{3}) ( \d|\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(text))) {
    [day, month, year, time] = [Number(m[2]), m[1], Number(m[6]), clock(m[3], m[4], m[5])];
  } else {
    return null;
  }
  const index = MONTHS.indexOf(month.toLowerCase());
  if (index === -1 || day < 1 || day > 31 || time[0] > 23 || time[1] > 59 || time[2] > 60) return null;
  const at = Date.UTC(year, index, day, ...time);
  // A day past the month's end (31 Feb) rolls into the next month; that is not a date either.
  return new Date(at).getUTCDate() === day ? at : null;
}

/**
 * How long a server that refused for load asks to be left alone, or null (#313): `{ ms, capped }`.
 *
 * A 429 is an instruction to wait, and a 503 or a 403 is one when it carries `Retry-After`. The header
 * is delta-seconds or an HTTP-date (RFC 9110, 10.2.3); a 429 without a usable one waits the
 * minute the Firecrawl parser falls back to (`rateLimitWaitMs`). The number is the server's,
 * so it is capped as the vendor's is, at MAX_RATE_LIMIT_WAIT_MS, and `capped` says the server
 * asked for longer - the wait loop then tries once more, not until its bound. Found
 * 2026-10-11: the header was read nowhere, and on the keyless route - the one capped per IP -
 * a one-second 429 lost the page, a ledger entry and a `--force` each time.
 */
export function retryAfter(statusCode, header, { now = Date.now() } = {}) {
  const status = Number(statusCode);
  if (![403, 429, 503].includes(status)) return null;
  const value = String(header ?? '').trim();
  let asked = null;
  if (/^\d+$/.test(value)) asked = Number(value) * 1000;
  else {
    const at = httpDate(value, now);
    if (at !== null) asked = Math.max(0, at - now);
  }
  if (asked === null) return status === 429 ? { ms: MAX_RATE_LIMIT_WAIT_MS, capped: false, said: '' } : null;
  const ms = Math.min(asked, MAX_RATE_LIMIT_WAIT_MS);
  return { ms, capped: asked > ms, said: `${Math.ceil(asked / 1000)}s` };
}

/**
 * What a refusal asks of the wait, as both free routes say it: `{ words, wait }` - the words after the status, and the wait as the
 * adapter's answer carries it - or null when it asks for none.
 *
 * A 403 is a rate limit when the server's headers say so, a Retry-After or `x-ratelimit-remaining: 0`, as GitHub documents its own
 * (docs/decisions/2026-10-02-github-plain-fetch-refusal, E-02). Until 2026-12-25 it was one for the page's words alone.
 */
export function asksToWait(statusCode, { header, remaining }) {
  const status = Number(statusCode);
  const spent = status === 403 && String(remaining ?? '').trim() === '0';
  const retry = retryAfter(status, header) ?? (spent ? { ms: MAX_RATE_LIMIT_WAIT_MS, capped: false, said: '' } : null);
  if (!retry) return null;
  const when = retry.said ? `the server asks for a retry after ${retry.said}` : spent ? 'x-ratelimit-remaining is 0' : 'the server named no retry time';
  return { words: status === 503 ? ` - ${when}` : ` - rate limited, ${when}`,
    wait: { retryAfterMs: retry.ms, ...(retry.capped ? { retryAfterCapped: true } : {}) } };
}

/** A failed job as the adapter answers it: the error, and the wait the server asked for. */
function failedJob(job, env) {
  return {
    error: refusal(job, env),
    ...(Number.isFinite(job.retryAfterMs) ? { retryAfterMs: job.retryAfterMs } : {}),
    ...(job.retryAfterCapped ? { retryAfterCapped: true } : {}),
  };
}

export function scrape(url, opts = {}) {
  const argv = ['scrape', String(url)];
  // A capture asks for its page uncompressed, so that only the HTTP framing - which refuses a
  // body cut short by its length or its chunks - stands between the page and what is kept, not
  // a decoder that reads a compressed stream cut short to its end (ADR-0216); a page sent
  // compressed anyway is graded partial below. `search` and `map` keep no capture and ask as
  // fetch does.
  const job = runJob({ kind: 'fetch', url: String(url), uncompressed: true }, opts);
  if (!job.ok) return { ok: false, url, ...failedJob(job, opts.env), cmd: command(argv), transport: name };
  const kind = bodyKind(job.contentType);
  // A binary body is refused, not kept (ADR-0105). Read as text it loses every byte UTF-8
  // cannot hold, so the capture could neither be reopened as the file nor hold a quote. A body
  // holding a NUL byte is binary whatever its label says (`holdsNul`).
  const type = String(job.contentType ?? '').split(';')[0].trim();
  if (kind === 'binary' || holdsNul(job.body)) {
    return { ok: false, url, cmd: command(argv), transport: name,
      error: `the response is ${kind === 'binary' ? type : `${type ? `labelled ${type}` : 'unlabelled'} and holds NUL bytes`}, which is not text - the keyless transport cannot keep a faithful copy of it. `
        + 'Fetch it with --transport firecrawl-cli, which converts documents such as PDFs to text, or cite an HTML page that carries the same text.' };
  }
  if (kind !== 'html') return verbatim(url, job, argv);
  const html = job.body ?? '';
  const extraction = mainContent(html);
  const markdown = htmlToMarkdown(extraction.html);
  let grade = withDecodeFallback(gradeCompleteness(markdown, extraction), job);
  const transit = transitReasons(job);
  if (transit.length) grade = { completeness: 'partial', omitted: [grade.omitted, ...transit].filter(Boolean).join('; ') };
  return {
    ok: true,
    url: job.url ?? url,
    title: titleOf(html),
    markdown,
    source: html,          // the text this Markdown was converted from (ADR-0140)
    statusCode: job.statusCode ?? '',
    transport: name,
    cmd: command(argv),
    ...grade,
  };
}

/** DuckDuckGo-lite: the keyless route to a result list, parsed from its HTML. */
export function search(query, { limit = 8, ...opts } = {}) {
  const argv = ['search', String(query)];
  const endpoint = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const job = runJob({ kind: 'fetch', url: endpoint }, opts);
  if (!job.ok) return { ok: false, query, ...failedJob(job, opts.env), cmd: command(argv), results: [] };
  // DuckDuckGo answers an automated-looking request with a bot check, not an error: HTTP 200,
  // an anomaly modal, no result links. Parsed as a page, that was "no results" and ok: true,
  // so a refused search looked like a quiet topic (found 2026-09-27). It is a failed search,
  // reported with its reason. The user agent stays honest: getting past the check is not
  // this adapter's business.
  if (/anomaly-modal|bots use DuckDuckGo too/i.test(String(job.body ?? '')) && !/class=["']result-link["']/i.test(String(job.body ?? ''))) {
    return {
      ok: false, query, cmd: command(argv), results: [],
      error: 'DuckDuckGo served its bot check instead of results - the keyless search was refused from this network; retry later, or use a keyed search provider',
    };
  }
  const results = [];
  for (const link of resultLinks(job.body)) {
    const href = unwrapRedirect(hrefOf(link.href));
    if (!link.marked && /duckduckgo\.com/.test(href)) continue;
    results.push({ url: href, title: link.title, description: '' });
  }
  const seen = new Set();
  const unique = results.filter((r) => r.url && !seen.has(r.url) && seen.add(r.url));
  return { ok: true, query, cmd: command(argv), results: unique.slice(0, limit) };
}

/**
 * The result links of a keyless search page: those DuckDuckGo marks `result-link`, or, when it
 * marks none, every absolute link. Raw hrefs and inline titles, in page order.
 */
export function resultLinks(body) {
  const text = String(body ?? '');
  const marked = tagPairs(text, { open: /<a\b/gi, tag: { find: /href=/gi, match: /href=["']([^"']+)["'][^>]*class=["']result-link["']/iy }, close: () => '<\\/a>' });
  if (marked.length) return marked.map((p) => ({ href: p.tag[1], title: inline(p.body), marked: true }));
  return tagPairs(text, { open: /<a\b/gi, tag: { find: /href=/gi, match: /href=["'](https?:\/\/[^"']+)["']/iy }, close: () => '<\\/a>' })
    .map((p) => ({ href: p.tag[1], title: inline(p.body), marked: false }));
}

/**
 * An href attribute is HTML, so its value is decoded before it is a URL: `?a=1&amp;b=2`
 * means `b=2`. Taken raw, search and map returned URLs whose second parameter was
 * "amp;b" (Arena break test 8, 2026-09-28).
 */
function hrefOf(attribute) {
  return decodeEntities(attribute).trim();
}

function unwrapRedirect(href) {
  const match = String(href).match(/[?&]uddg=([^&]+)/);
  if (match) { try { return decodeURIComponent(match[1]); } catch { /* fall through */ } }
  return String(href);
}

/** Same-domain link mapping from one page. */
export function map(url, { limit = 50, ...opts } = {}) {
  const argv = ['map', String(url)];
  const job = runJob({ kind: 'fetch', url: String(url) }, opts);
  if (!job.ok) return { ok: false, url, error: refusal(job, opts.env), cmd: command(argv), links: [] };
  let origin;
  try { origin = new URL(job.url ?? url); } catch { return { ok: false, url, error: 'unparseable url', cmd: command(argv), links: [] }; }
  const links = new Set();
  // The whole attribute, then decoded: the old pattern refused any href holding a '#', so
  // `&#38;` and every link to a section of another page were dropped. A link to a section
  // of THIS page names no new page; any other fragment is dropped from the page it names.
  for (const m of String(job.body ?? '').matchAll(/href=["']([^"']*)["']/gi)) {
    const href = hrefOf(m[1]);
    if (!href || href.startsWith('#')) continue;
    try {
      const resolved = new URL(href, origin);
      resolved.hash = '';
      if (resolved.host !== origin.host) continue;
      if (!/^https?:$/.test(resolved.protocol)) continue;
      links.add(resolved.toString());
    } catch { /* not a link we can use */ }
  }
  return { ok: true, url, cmd: command(argv), links: [...links].slice(0, limit) };
}

/** No key, no credits, nothing to ask about. */
export function status() {
  return { ok: true, transport: name, authenticated: false, credits: null, raw: 'keyless transport: no API key, no credits, no metering' };
}

export function runScrape(url, opts = {}) {
  return scrape(url, opts);
}

export default { name, scrape, search, map, command, status, runScrape };

// ---------------------------------------------------------------- internal addresses

/**
 * Where a page on the web may not send the collector (ADR-0110): loopback, the private ranges,
 * link-local (the cloud metadata endpoint, 169.254.169.254), carrier-grade NAT, unspecified,
 * multicast and reserved space, their IPv6 counterparts, and IPv4 written as IPv6 - which
 * `isInternal` judges as the IPv4 it carries (`embeddedIPv4`, ADR-0211). Of IPv6, site-local
 * fec0::/10 too: deprecated, given to nobody else, and still used by the networks that have it
 * (RFC 3879, section 4), QEMU's own for a virtual machine among them.
 */
const INTERNAL = (() => {
  const list = new net.BlockList();
  for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) {
    list.addSubnet(address, prefix, 'ipv4');
  }
  for (const [address, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) {
    list.addSubnet(address, prefix, 'ipv6');
  }
  return list;
})();

/**
 * The eight 16-bit words of an IPv6 address `net.isIP` accepts, however it is spelled: `::`
 * compressed or not, any case, a dotted IPv4 tail (`::ffff:127.0.0.1`, as `dns.lookup` may
 * answer), a zone id (`%eth0`, which names an interface, not an address).
 */
function ipv6Words(address) {
  let text = String(address).replace(/%.*$/, '').toLowerCase();
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const words = (part) => (part ? part.split(':').map((word) => parseInt(word, 16)) : []);
  const [head, tail] = text.split('::');
  if (tail === undefined) return words(head);
  const left = words(head);
  const right = words(tail);
  return [...left, ...new Array(8 - left.length - right.length).fill(0), ...right];
}

/**
 * The IPv4 address an IPv6 address carries, in the forms that carry one, or null (ADR-0211):
 * IPv4-mapped `::ffff:0:0/96` and IPv4-compatible `::/96` (RFC 4291, 2.5.5), the NAT64
 * well-known prefix `64:ff9b::/96` (RFC 6052), all in the last 32 bits; the local-use NAT64
 * prefix `64:ff9b:1::/48` (RFC 8215), read in its /96 form, the last 32 bits too; and 6to4's
 * `2002::/16` (RFC 3056), bits 16-47. The low 32 bits of any other prefix are not an IPv4
 * address, and are not read as one.
 */
function embeddedIPv4(words) {
  const zero = (from, to) => words.slice(from, to).every((word) => word === 0);
  const v4 = (high, low) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  if (zero(0, 5) && (words[5] === 0 || words[5] === 0xffff)) return v4(words[6], words[7]);
  if (words[0] === 0x64 && words[1] === 0xff9b && (zero(2, 6) || words[2] === 1)) return v4(words[6], words[7]);
  if (words[0] === 0x2002) return v4(words[1], words[2]);
  return null;
}

export const isInternal = (address) => {
  const family = net.isIP(address);
  if (family === 0) return false;
  if (family === 4) return INTERNAL.check(address, 'ipv4');
  // IPv4 written as IPv6 is judged as the IPv4 it carries, so a public address inside one stays
  // public: on an IPv6-only network DNS64 answers every IPv4-only site with 64:ff9b::<its IPv4>.
  // A rule for the prefix would not do: BlockList applied a ::ffff:0:0/96 rule to every IPv4
  // address, which made 8.8.8.8 internal, and a 64:ff9b::/96 rule would refuse every DNS64
  // answer. Only `::ffff:` was decoded until 2026-11-08, so 64:ff9b::7f00:1 (NAT64),
  // 2002:7f00:1::1 (6to4) and ::7f00:1 (IPv4-compatible) were the public web, and a redirect to
  // [64:ff9b::7f00:1] was attempted (independent audit 2026-11-04, FP-070 (D-6)).
  const v4 = embeddedIPv4(ipv6Words(address));
  return (v4 !== null && INTERNAL.check(v4, 'ipv4')) || INTERNAL.check(address, 'ipv6');
};

/**
 * The addresses a proxy tool that keeps name resolution to itself makes up, one for each name it is asked: 198.18.0.0/15 and
 * fc00::/18. A connection to one goes to the tool, which knows the name.
 */
const MADE_UP = (() => {
  const list = new net.BlockList();
  list.addSubnet('198.18.0.0', 15, 'ipv4');
  list.addSubnet('fc00::', 18, 'ipv6');
  return list;
})();

/**
 * What the addresses a NAME resolved to are judged by, before a fetch and as it connects alike: `isInternal`, but for the
 * made-up ones where `allowMadeUpAddresses` lets them through, as it does for a page a search found (ADR-0299). An address
 * written out is never judged by it.
 */
export const internalAnswer = (allowMadeUpAddresses = false) => (allowMadeUpAddresses
  ? (address) => isInternal(address) && !MADE_UP.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4') : isInternal);

/** A host as the rules below compare one: no brackets, no root dot, lower case. */
export const bareHost = (hostname) => String(hostname ?? '').replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();

/**
 * Why `hostname` is this machine's network by its spelling alone, or '': the one rule for a page a request names, one a
 * search found, a redirect, and where a render ended. No name is resolved here.
 */
export function internalBySpelling(hostname) {
  const host = bareHost(hostname);
  if (host === 'localhost' || host.endsWith('.localhost')) return 'is this machine';
  return net.isIP(host) && isInternal(host) ? 'is an internal address' : '';
}

/**
 * Why `hostname` is internal, or null. A name is resolved, and is internal if any address it
 * resolves to is (`internalAnswer`). A name this machine cannot resolve is not judged: through a proxy the proxy
 * resolves it, and a name nothing here can reach is not this machine's network.
 */
export async function internalTarget(hostname, { allowMadeUpAddresses = false } = {}) {
  const host = bareHost(hostname);
  const spelled = internalBySpelling(host);
  if (spelled || net.isIP(host)) return spelled ? `${host} ${spelled}` : null;
  let addresses;
  try { addresses = await dns.promises.lookup(host, { all: true, verbatim: true }); } catch { return null; }
  const internal = internalAnswer(allowMadeUpAddresses);
  const inside = addresses.find((a) => internal(a.address));
  return inside ? `${host} resolves to ${inside.address}, an internal address` : null;
}

/**
 * `lookup`, refusing an internal answer (ADR-0114). Node's fetch resolves a name through
 * `dns.lookup` when it connects, so the fetch child wraps it: the addresses judged are the
 * addresses connected to. `internalTarget` alone resolved a name to judge it, and fetch resolved
 * it again - a name server answering "public" first and "internal" second got the collector
 * into this machine's network (DNS rebinding, left open by ADR-0110).
 *
 * `allowInternal()` is read at each lookup: an internal URL the operator asked for is theirs.
 * `exempt` names the proxy hosts: behind a proxy the connection goes to the proxy, which may well
 * sit on an internal network, and the proxy resolves the target. `allowMadeUpAddresses` is the early judgment's own
 * (`internalAnswer`), so that a second answer is held to what the first was.
 */
export function guardedLookup(lookup, { allowInternal = () => false, exempt = [], allowMadeUpAddresses = false } = {}) {
  const internal = internalAnswer(allowMadeUpAddresses);
  const skip = new Set(exempt.map((h) => String(h).toLowerCase()));
  return function lookupGuarded(hostname, options, callback) {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? {} : options;
    lookup(hostname, opts, (err, address, family) => {
      if (err || allowInternal() || skip.has(String(hostname).toLowerCase())) return cb(err, address, family);
      const found = (Array.isArray(address) ? address : [{ address }]).find((a) => internal(a.address));
      if (!found) return cb(null, address, family);
      return cb(Object.assign(new Error(`${hostname} resolved to ${found.address}, an internal address, when it was fetched - `
        + 'a page on the web may not send the collector into this machine\'s network'), { code: 'EINTERNAL', hostname }));
    });
  };
}

/** The hosts of the proxy variables: the connection behind a proxy goes to one of them. */
function proxyHosts(env) {
  return ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].flatMap((name) => {
    try { return env[name] ? [new URL(env[name].includes('://') ? env[name] : `http://${env[name]}`).hostname.replace(/^\[|\]$/g, '')] : []; } catch { return []; }
  });
}

// ---------------------------------------------------------------- the child half

/**
 * When this file is the process entry point it IS the job runner: read one JSON job on
 * stdin, do the async work, print one JSON line.
 */
async function child() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  let job;
  try {
    job = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, error: `unparseable job: ${err.message}` }));
    return;
  }
  if (job.kind !== 'fetch') {
    process.stdout.write(JSON.stringify({ ok: false, error: `unknown job kind "${job.kind}"` }));
    return;
  }
  const budget = job.timeout ?? FETCH_BUDGET_MS;
  let signal = null;
  try {
    // The URL asked for is held to the rule its redirects are: http and https, nothing else
    // (ADR-0211). Only a redirect's scheme was judged, so a `data:` job came back `ok: true`,
    // HTTP 200, with the body the job itself carried - a capture nobody fetched, stamped
    // http-keyless - and `file:` was refused only because undici does not implement it
    // (independent audit 2026-11-04, FP-045 (D-5)). Every shipped caller filters ^https?://
    // first; this is the one process that fetches, and it reads its job off a pipe.
    const first = new URL(job.url);
    if (!/^https?:$/.test(first.protocol)) throw new Error(`a ${first.protocol} URL is not fetched - the keyless transport fetches only http and https pages`);
    // Redirects are followed here, one hop at a time, so each hop's destination can be judged
    // (ADR-0110): a page on the web redirecting to 127.0.0.1 or 169.254.169.254 was captured,
    // with whatever that internal page held (found 2026-09-30, break-test). An internal URL
    // the operator asked for is theirs, and so are the redirects that stay inside it.
    const allowInternal = job.allowInternalRedirects === true
      || (job.allowInternalRedirects !== false && await internalTarget(new URL(job.url).hostname) !== null);
    // A caller that said `false` refused this machine's network for the whole fetch, and a NAME
    // asked for is judged by what it resolves to before anything is fetched (ADR-0155): a
    // literal address the caller spelled out is the caller's, as it is at the guard. The name
    // is judged again at connection time, where its addresses are the ones used (ADR-0114);
    // this earlier judgment names the refusal plainly and opens no connection.
    const { allowMadeUpAddresses } = job;
    if (job.allowInternalRedirects === false) {
      const asked = new URL(job.url);
      const why = net.isIP(asked.hostname.replace(/^\[|\]$/g, '')) ? null : await internalTarget(asked.hostname, { allowMadeUpAddresses });
      if (why) {
        process.stdout.write(JSON.stringify({ ok: false, url: job.url, error: `refused to fetch ${asked.host} - ${why}. `
          + 'This fetch was asked to stay out of this machine\'s network; if you meant that address, fetch it as your own '
          + '(the default policy), or set FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1.' }));
        return;
      }
    }
    // Every connection fetch makes is judged where it is made: a second resolution of a name
    // cannot answer differently from the one judged (ADR-0114).
    dns.lookup = guardedLookup(dns.lookup, { allowInternal: () => allowInternal, exempt: proxyHosts(process.env), allowMadeUpAddresses });
    signal = AbortSignal.timeout(budget);
    const init = {
      redirect: 'manual',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        // Fetch asks for gzip and deflate (and br over https) unless told otherwise, and reads
        // a compressed stream cut short to its end without an error (ADR-0216): the scrape
        // asks for the page as it is.
        ...(job.uncompressed === true ? { 'accept-encoding': 'identity' } : {}),
      },
      signal,
    };
    let url = job.url;
    let response = await fetch(url, init);
    for (let hops = 0; [301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location'); hops += 1) {
      if (hops === 20) throw new Error('redirect count exceeded');
      const next = new URL(response.headers.get('location'), url);
      await response.body?.cancel();
      if (!/^https?:$/.test(next.protocol)) throw new Error(`a redirect to a ${next.protocol} URL is not followed`);
      const why = allowInternal ? null : await internalTarget(next.hostname, { allowMadeUpAddresses });
      if (why) {
        process.stdout.write(JSON.stringify({ ok: false, url: job.url, error: `refused to follow a redirect from ${new URL(url).host} to ${next.host} - ${why}. `
          + 'A page on the web may not send the collector into this machine\'s network. If you meant that address, fetch it directly, '
          + 'or set FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1.' }));
        return;
      }
      url = next.href;
      response = await fetch(url, init);
    }
    // Read in the charset the server declared, and a charset the decoder did not know is
    // named on the answer, so the parent can grade the capture by it (G7, 2026-10-03).
    const { text: body, fallback: decodeFallback, bytes: bodyBytes } = await boundedBody(response, 'the page');
    // How the body's end was known (ADR-0246, amended 2026-11-14): a declared length or a chunked coding, or neither -
    // a connection's close, which a cut reads as too; a 204 or a 304 has no body to end. And how many bytes arrived,
    // which a 206's range is held to.
    const framed = response.status === 204 || response.status === 304 || response.headers.get('content-length') !== null
      || /\bchunked\b/i.test(response.headers.get('transfer-encoding') ?? '');
    // A refusal that asks to wait carries the server's wait to the parent's loop (#313).
    const asks = response.ok ? null : asksToWait(response.status, { header: response.headers.get('retry-after'), remaining: response.headers.get('x-ratelimit-remaining') });
    process.stdout.write(JSON.stringify({
      ok: response.ok,
      url,
      statusCode: response.status,
      contentType: response.headers.get('content-type') ?? '',
      // Fetch has decoded what it knows how to; the header still says what the server sent.
      contentEncoding: response.headers.get('content-encoding') ?? '',
      // Which part of the page a 206 holds (ADR-0246): `ok` is true for it, as for any 2xx.
      contentRange: response.headers.get('content-range') ?? '',
      body,
      bodyBytes,
      framed,
      decodeFallback,
      error: response.ok ? '' : `HTTP ${response.status}${asks?.words ?? ''}`,
      ...asks?.wait,
    }));
  } catch (err) {
    // The budget running out, before an answer or while its body was still arriving, is said
    // with the budget, as the parent says its own (independent audit 2026-11-04, FP-053 (E-10)):
    // fetch threw the timeout signal's own words, "The operation was aborted due to timeout".
    process.stdout.write(JSON.stringify({ ok: false, url: job.url, error: fetchFailureWithin(err, { signal, budget }) }));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await child();
}
