// corpus.mjs - the research corpus has one owner (ADR-0003).
//
// One reader (readCorpus / readCaptures / parseTable / parseCapture / readOverrides),
// one writer family (appendRow / upsertRow / appendJsonLine), the cache decision over
// the capture index, and the format's joins (traceOf / captureOf / claimOf, ADR-0015).
//
// Malformation is reported, never absorbed: a row whose arity does not match its header
// becomes a corpus problem, and the corpus never decides whether a problem blocks.

import fs from 'node:fs';
import path from 'node:path';
import {
  PATHS, HEADERS, resolve, relative, isInside, exists, isDirectory, readText, readJson, readTextOrAbsent, readDocument, readDocumentState,
  writeText, notText, appendLine, listFiles, sha256File, ageInDays, hostOf, parseJson, urlKey, projectFile,
  leadsOut, leadsOutWords, leadsOutRefusal, ownPath, realPath, readFileState, fileUnreadable,
} from './core.mjs';
import { sketch } from './similarity.mjs';
import { letters, mapStruck, ownLetters, STILL_TO_DO, unlink } from './finding.mjs';
import { parseJsonNoDuplicates } from './release/json.mjs';
import { today } from './core.mjs';
import { pathKey } from './artifact-zip.mjs';
// A cycle (render.mjs reads corpus.mjs), safe: neither module uses the other's bindings while it loads.
import { printable, printsInCommand } from './render.mjs';

// ---------------------------------------------------------------- table machinery

/** Split one markdown table row into cells, honouring `\|` escapes. */
export function splitRow(line) {
  const body = String(line).trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

// A NUL that a page, a title or a request brings is written as U+FFFD, as CommonMark reads one. Written as it came, it was the kit that made
// the file every reader of it then refused, and saving that as UTF-8, the step named, kept it (the phase-2 review of the reader,
// 2026-12-26, F4).
const noNul = (text) => String(text ?? '').replaceAll('\u0000', '\uFFFD');

// A cell is written on one line: GitHub ends a line at a carriage return alone too, and a fetched
// title holding one split the row it was written into (re-review of 88fe19a, 2026-11-07, F1).
export function escapeCell(value) {
  return noNul(value).replace(/\r\n?|\n/g, ' ').replace(/\|/g, '\\|').trim();
}

const BACKSLASH = String.fromCharCode(92);
const VERTICAL_TAB = String.fromCharCode(11);
const FORM_FEED = String.fromCharCode(12);
const CARRIAGE_RETURN = String.fromCharCode(13);
// A line named in a reader's words, with each carriage return alone shown as a space: printed as it stands,
// it moved a terminal's cursor back over the words (the reader residuals: the culprit's naming).
const crFree = (text) => String(text).split(CARRIAGE_RETURN).join(' ');
// Every line the kit names is the file's, counted at LF, as git and `grep -n` count it; GitHub ends a line at a
// carriage return alone too, so a table GitHub makes past one stands at another line on GitHub (`gline`), which is said
// beside the file's where the two differ. The writers named such a table at GitHub's count and the reader at the file's,
// line 4 and line 3 for one header (the reader residuals: which count a line is).
const GITHUB_LINE = (n) => ` (line ${n} as GitHub counts lines, a carriage return alone ending one)`;
const onGitHub = (t) => (t && t.cr && t.gline !== t.line + 1 ? GITHUB_LINE(t.gline) : '');

/**
 * `text` with a backslash written before every `<` that no backslash escapes yet, so that GitHub
 * reads no raw HTML in it. Before ASCII punctuation a backslash escapes it, and a run of them
 * escapes in pairs, so a `<` after an odd run is escaped already and is left as it is: the text
 * written again is unchanged. A `<` that opens an autolink (`AUTOLINK_URI`, `AUTOLINK_EMAIL`, the
 * reader's) is left too: GitHub tries an autolink first, and what a scheme and a colon or an
 * address follow is no tag, so GitHub writes it as text where it reads no autolink. GitHub shows
 * the `<`, and the backslash only inside a code span. A bare URL that would run up to such a `<`
 * and take its backslash in is kept from being a link (`unglued`). A quote of the text still
 * matches its capture, as the comparison drops backslashes on both sides (`normalizeForMatch`). The
 * writers write a cell so (`escapedCells`, ADR-0207). It reads `text` as one run of inline text - a
 * cell, a heading, a line - as GitHub reads a cell; text placed otherwise goes through `escapeAnywhere`.
 * A text holding a vertical tab or a form feed is read out of context (`unlinked`), as `unglued` reads
 * one past four readings: GitHub's bare link runs on over both where the reader's link stopped, so a
 * `[` or a backtick after one opened a bracket or a code span in the reader's reading that GitHub's
 * link took in, and a later URL glued to an escaped `<` was left glued - `Docs http://a.example/x`, a
 * vertical tab, `[y http://b.example/z<?x > <!-- ?>` in a page's title hid the rest of EVIDENCE.md and
 * SOURCES.md on GitHub while the kit judged both (the re-review of e5d445e, C36c-F1). The reader now
 * reads a bare link as GitHub does there (`urlMatch`, `wwwMatch`); a text holding them is not left to it.
 */
export function escapeRawHtml(text) {
  const s = String(text ?? '');
  if (!s.includes('<')) return s;
  const out = escapedAngles(s);
  if (!out.includes('://') && !out.includes('www.')) return out;
  return out.includes(VERTICAL_TAB) || out.includes(FORM_FEED) ? unlinked(out) : unglued(out);
}

/**
 * `text` with no raw HTML that GitHub reads in it wherever the writer places it: in a paragraph of
 * its own or among others, in a list item or a quote, or after other text in the same paragraph.
 * `escapeRawHtml` reads the text as one run of inline text, as GitHub reads a cell, and where GitHub
 * reads it otherwise a bare link it did not see took in the backslash before a `<`: the paragraphs of
 * a prior, which GitHub reads each on its own, so a `[` left open or a backtick in one hid a URL of
 * the next (the re-review of c0bdbbf, C36b-F2); and a quote a gate warning copies out of the brackets
 * of its cell, which GitHub does not link inside (C36b-F1). Here each `<` is escaped as there, and
 * the backslash goes before the `:` or the dot of every bare link whose run reaches an escaped `<`,
 * read at every place with nothing open around it (`unlinked`): more than GitHub would link, which
 * shows no change outside a code span. Written again, it is unchanged.
 */
export function escapeAnywhere(text) {
  const s = String(text ?? '');
  if (!s.includes('<')) return s;
  return unlinked(escapedAngles(s));
}

// The `<` escape both share: a backslash before each `<` no backslash escapes yet, but an autolink's.
function escapedAngles(s) {
  let out = '';
  let run = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '<' && run % 2 === 0 && !sticky(AUTOLINK_URI, s, i) && !sticky(AUTOLINK_EMAIL, s, i)) out += BACKSLASH;
    out += ch;
    run = ch === BACKSLASH ? run + 1 : 0;
  }
  return out;
}

const NO_LABELS = new Map();
// How many of the reader's readings may undo links in `unglued` before the rest is read out of context.
const UNGLUE_READINGS = 4;

/**
 * Whether `c` is a space where GitHub's autolink extension asks `cmark_isspace` (cmark_ctype.c, read
 * 2026-11-08): a space, a tab, a line feed or a carriage return, and no vertical tab and no form feed.
 * A bare link runs up to the first of them or a `<`, and one that starts `www.` is made only at the
 * text's start or after one of them, a `*`, a `_`, a `~` or a `(` (`url_match`, `www_match`; the
 * reader's `urlMatch` and `wwwMatch`, rendered in both of GitHub's modes on 2026-11-09).
 */
const LINK_SPACE = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/**
 * Where GitHub's bare link from `from` stops running: the first space, tab, line feed, carriage
 * return or `<` (`url_match` and `www_match` run to `cmark_isspace`, which holds no vertical tab and
 * no form feed, and `autolink_delim` cuts at a `<`), or the end of `text`.
 */
function linkStop(text, from) {
  let i = from;
  for (; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 32 || code === 9 || code === 10 || code === 13 || code === 60) break;
  }
  return i;
}

// A bare link that stops at `stop` takes in the backslash before the `<` there.
const gluedAt = (text, stop) => text[stop] === '<' && text[stop - 1] === BACKSLASH;

// `text` with a backslash before each of the positions `at`, written in one pass.
function withBackslashes(text, at) {
  let out = '';
  let from = 0;
  for (const p of [...at].sort((a, b) => a - b)) {
    out += `${text.slice(from, p)}${BACKSLASH}`;
    from = p;
  }
  return `${out}${text.slice(from)}`;
}

/**
 * `text` with no bare link that takes in the backslash before a `<`. GitHub's autolink extension
 * (`url_match`, `www_match`; the reader's `urlMatch` and `wwwMatch`) runs a bare http, https or ftp
 * URL, or one that starts `www.`, up to the first space or `<`, a backslash before that `<`
 * included: the link took the escape in, and the `<` opened raw HTML again - `http://localhost/<?php`
 * put its table in doubt with the backslash written (the fresh-eyes re-review of ab08129, F2), and
 * `.../users/<user_id>` showed a backslash the page never had, in a link to `%5C` (F4). Where the
 * reader's own reading of `text` makes such a link, a backslash goes before the `:` after its scheme,
 * or before the dot after its `www`: GitHub shows that character alone and makes no link there, so
 * the text reads as before, without the link, and the `<` stays escaped (rendered in both of
 * GitHub's modes on 2026-11-08).
 *
 * One reading undoes such links in order, every one whose context the ones undone before it leave as
 * it was: what a link undone ran over, and the raw HTML the reader read after it, is read as text
 * from then on, so a backtick or a bracket there may open a code span or a link text around what
 * follows, and the reading stops after the link that exposes one. What an undone link uncovers - a
 * link it ran over, one that raw HTML took in - and what follows such a stop, the next reading finds.
 * A reading per link, over the whole text each time, took 8 s for a 21 KB title holding 1,000 of
 * them, inside the corpus lock (the re-review of c0bdbbf, C36b-F4); here one reading undoes them all.
 * Past `UNGLUE_READINGS` readings that undid something - a text built to uncover one link per
 * reading - the rest is undone out of context, in one pass (`unlinked`), so the work grows with the
 * text alone. A link is judged by where GitHub's stops (`linkStop`), past the punctuation
 * `autolinkDelim` takes off its end. A text holding a vertical tab or a form feed, past which the
 * reader's link once stopped short of GitHub's (rendered in both modes, 2026-11-08), is not read here:
 * `escapeRawHtml` undoes its links out of context (the re-review of e5d445e, C36c-F1).
 */
function unglued(text) {
  let out = text;
  for (let reading = 0; ; reading += 1) {
    const links = [];
    footnoteRefs(out, NO_LABELS, [], links);
    const at = [];
    let stop = -1;
    for (let k = 0; k < links.length; k += 1) {
      const link = links[k];
      // The links come in order, and one that starts before the last stop runs to it too.
      if (link.end >= stop) stop = linkStop(out, link.end);
      if (!gluedAt(out, stop)) continue;
      at.push(out[link.at] === ':' ? link.at : link.at + 3);
      const exposed = out.slice(link.at, links[k + 1]?.at ?? out.length);
      if (exposed.includes('`') || exposed.includes('[') || exposed.includes(']')) break;
    }
    if (!at.length) return out;
    if (reading === UNGLUE_READINGS) return unlinked(out);
    out = withBackslashes(out, at);
  }
}

// What ends the scheme of a bare URL whose `:` comes next: http, https or ftp, in any case.
const SCHEME_END = /(?:https?|ftp)$/i;

// Where a backslash keeps GitHub from making the bare link that may be tried at `i`, or -1: the `:`
// after an http, https or ftp scheme, or the dot after a `www`.
const linkTarget = (text, i) => (text[i] === ':' && text[i + 1] === '/' && text[i + 2] === '/' && SCHEME_END.test(text.slice(Math.max(0, i - 5), i)) ? i
  : text[i] === 'w' && text.startsWith('www.', i) ? i + 3 : -1);

// The end of the autolink, `<scheme:...>` or `<address>`, that opens at the `<` at `p`, or -1.
function autolinkEnd(text, p) {
  for (const autolink of [AUTOLINK_URI, AUTOLINK_EMAIL]) if (sticky(autolink, text, p)) return autolink.lastIndex;
  return -1;
}

/**
 * `text`, whose `<` are escaped as `escapedAngles` escapes them, with a backslash before the `:` after
 * the scheme of each bare http, https or ftp URL, and before the dot after each `www.`, whose run
 * GitHub ends at an escaped `<` (`linkStop`, `gluedAt`) - read at every place, whatever bracket,
 * backtick or block is around it, and wherever the text starts. GitHub links no more than that, and a
 * backslash before a `:` or a dot shows nothing outside a code span. An autolink `escapedAngles` left
 * as it stands is passed over: GitHub starts no bare link inside one, and one undone there would be
 * no autolink, so its `<` would be escaped when the text is written again. One pass.
 */
function unlinked(text) {
  const at = [];
  let stop = -1;
  let skip = 0;
  let run = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '<' && run % 2 === 0 && i >= skip) {
      for (const autolink of [AUTOLINK_URI, AUTOLINK_EMAIL]) if (sticky(autolink, text, i)) skip = Math.max(skip, autolink.lastIndex);
    }
    run = c === BACKSLASH ? run + 1 : 0;
    if (i < skip) continue;
    const target = linkTarget(text, i);
    if (target < 0) continue;
    if (i >= stop) stop = linkStop(text, i);
    if (gluedAt(text, stop)) at.push(target);
  }
  return at.length ? withBackslashes(text, at) : text;
}

/**
 * `text` as `escapeAnywhere` writes it, but with each code span it pairs itself as it stands, where
 * the writer places it as the whole of one paragraph's text, or as its end after text holding no
 * backtick, no bracket and no `<`: a gate warning's list item and its Fix line, each part of a
 * KNOWN-UNKNOWN's Evidence cell after its label. `escapeAnywhere` writes a backslash before each `<`
 * in a code span too, and before the `:` of a URL that runs into one, and GitHub shows both there:
 * a day-one step `curl -H "Authorization: Bearer <token>" https://api.example.com/v1/users/<id>`,
 * copied from the brief, failed in curl, and a warning quoting `<select>` showed a backslash before
 * it (the re-review of e5d445e, C36c-F2 and C36c-F3). The text before the part pairs no backtick of it.
 *
 * Its code spans are read as GitHub reads them once nothing but a bare link it keeps can take a
 * backtick in (`codeSpans`, which reads such a link as the reader does), and nothing else is let to:
 * each `<` outside them is escaped as `escapedAngles` escapes it, so GitHub reads no raw HTML there,
 * and a backslash goes before the `:` or the dot of each bare URL outside them whose run reaches an
 * escaped `<`, as `unlinked` writes it, or the backticks that open a span, which its link would take
 * in. GitHub then pairs the backticks as `codeSpans` does, and a `<` left inside a span is code. The
 * text is `escapeAnywhere`'s whole where that puts no backslash inside a span; where it holds `](` or
 * `][`, after which a link's destination, title or label takes backticks in; where a span holds a line
 * end, at which the next line may open a block; and where the reader, reading the result, finds raw
 * HTML or a link glued to an escaped `<` in it (`footnoteRefs`) - so where the writer's reading and the
 * reader's part, every `<` is escaped. Written again, it is unchanged.
 */
export function escapeAroundCode(text) {
  const s = String(text ?? '');
  const anywhere = escapeAnywhere(s);
  if (anywhere === s || !s.includes('`') || s.includes('](') || s.includes('][')) return anywhere;
  const spans = codeSpans(s);
  // A span over a line end is not read as one: a block the next line opened would end the paragraph in it.
  if (spans.some((span) => /[\n\r]/.test(s.slice(span.start, span.end)))) return anywhere;
  let next = 0;
  const inside = insertedAt(s, anywhere).some((p) => {
    while (next < spans.length && spans[next].end <= p) next += 1;
    return next < spans.length && spans[next].start < p;
  });
  if (!inside) return anywhere;
  // The `<` escaped outside the spans, then the bare links undone there; a span is passed over whole.
  const angles = new Set();
  for (let i = 0, k = 0, run = 0; i < s.length; i += 1) {
    if (k < spans.length && i === spans[k].start) {
      i = spans[k].end - 1;
      k += 1;
      run = 0;
      continue;
    }
    if (s[i] === '<' && run % 2 === 0 && autolinkEnd(s, i) < 0) angles.add(i);
    run = s[i] === BACKSLASH ? run + 1 : 0;
  }
  const at = [...angles];
  let skip = 0;
  let stop = -1;
  for (let i = 0, k = 0, run = 0; i < s.length; i += 1) {
    if (k < spans.length && i === spans[k].start) {
      i = spans[k].end - 1;
      k += 1;
      run = 0;
      continue;
    }
    const c = s[i];
    if (c === '<' && run % 2 === 0 && i >= skip) skip = Math.max(skip, autolinkEnd(s, i));
    run = c === BACKSLASH ? run + 1 : 0;
    if (i < skip) continue;
    const target = linkTarget(s, i);
    if (target < 0) continue;
    if (i >= stop) stop = linkStop(s, i);
    const glued = s[stop] === '<' && (s[stop - 1] === BACKSLASH || angles.has(stop));
    if (glued || (k < spans.length && spans[k].start < stop)) at.push(target);
  }
  const out = withBackslashes(s, at);
  const raw = [];
  const links = [];
  footnoteRefs(out, NO_LABELS, raw, links);
  return raw.length || links.some((link) => gluedAt(out, linkStop(out, link.end))) ? anywhere : out;
}

/**
 * The code spans of `text`, `{ start, end }` each and in order, as GitHub reads them where no raw
 * HTML takes a backtick in (`escapeAroundCode`): a run of backticks that no backslash escapes opens
 * one, and the run cmark-gfm's search finds closes it (`backtickCloser`, which the reader's
 * `footnoteRefs` asks too) - the next run of exactly its length, over backslashes, which escape
 * nothing inside, but none for an opener of more than 80 backticks, nor where the search's memo
 * refuses one. An autolink is read first, as GitHub reads it, and holds none. This had taken cmark's
 * 1000 and no memo, as the reader had, so a `<` in a span GitHub does not pair was written raw, and
 * the read-back, pairing it too, passed it: a server's charset quoted between runs of 81 backticks in
 * a gate warning hid the brief's verified table and its judged sections on GitHub while preflight
 * passed (the re-review of 86ffe70, C36d-F1).
 *
 * A bare link GitHub makes outside every bracket (`urlMatch`, `wwwMatch`, read as the reader reads
 * them) takes its backticks in, so they open nothing - unless its run stops at a `<` that opens no
 * autolink: `escapeAroundCode` undoes that link, as the `<` is escaped or a span its backticks open
 * holds it, and GitHub reads them as openers. Asked about a backtick such a link keeps, the search
 * reached the end and its memo refused a span GitHub pairs later in the text, and the `<` in it was
 * escaped, a backslash GitHub showed in the span: `https://api.example.com/v1/x` and a backtick, then a
 * fence quoted as two, three and two backticks, then `curl -H "Authorization: Bearer <token>"` in a
 * span of three (the re-review of a638fba, C36e-F2; rendered in both modes, 2026-11-09). The search
 * still notes the runs inside such a link as it passes them, as cmark-gfm's does.
 */
function codeSpans(text) {
  const closer = backtickCloser(text);
  const spans = [];
  let brackets = 0;
  // Where a link is undone so, every link that starts in its run stops at the same `<`, and is undone too.
  let glued = 0;
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === BACKSLASH) {
      i += PUNCT.test(text[i + 1] ?? '') ? 2 : 1;
    } else if (c === '<') {
      const end = autolinkEnd(text, i);
      i = end < 0 ? i + 1 : end;
    } else if (c === '`') {
      let q = i + 1;
      while (text[q] === '`') q += 1;
      const end = closer(q - i, q);
      if (end >= 0) spans.push({ start: i, end: end + (q - i) });
      i = end < 0 ? q : end + (q - i);
    } else {
      // Such a text holds no `](` or `][`, and no label is defined for it, so a `]` makes no link and closes
      // the bracket last opened; inside one, GitHub's autolink extension makes no link.
      if (c === '[') brackets += 1;
      else if (c === ']' && brackets) brackets -= 1;
      let link = brackets || i < glued ? -1 : c === ':' ? urlMatch(text, i) : c === 'w' ? wwwMatch(text, i) : -1;
      if (link >= 0) {
        const stop = linkStop(text, i);
        if (text[stop] === '<' && (text[stop - 1] === BACKSLASH || autolinkEnd(text, stop) < 0)) {
          glued = stop;
          link = -1;
        }
      }
      i = link >= 0 ? link : i + 1;
    }
  }
  return spans;
}

// The places in `text` before which `written`, `text` with backslashes written into it before
// characters that are not backslashes, holds one more.
function insertedAt(text, written) {
  const at = [];
  for (let i = 0, j = 0; j < written.length; j += 1) {
    if (text[i] === written[j]) i += 1;
    else at.push(i);
  }
  return at;
}

/**
 * `url` as the writers write it into Markdown: each `<` as `%3C`, which is how the URL parser writes
 * it, so `urlKey` reads it as the same URL and GitHub reads no raw HTML in it. A URL reaches a
 * table as another machine or a search spelled it - a builder's request, a remote agent's
 * `collect`, a search result - and one holding `<?x><!--?>` put both tables it was written into in
 * doubt (the fresh-eyes re-review of ab08129, F3). A backslash is no remedy there: `urlKey` reads
 * one in a path as a slash.
 */
export function escapeUrl(url) {
  return String(url ?? '').replace(/</g, '%3C').replaceAll('\u0000', '%00');
}

/**
 * `text` as one line of Markdown that shows it: its line ends as spaces, a backslash before a code
 * fence it opens with - which runs past the line, to the end of the file, and takes every table
 * below it in - and no raw HTML (`escapeRawHtml`). Written again, it is unchanged. The scaffold and
 * the drafters write a topic so: written as it stood into the contract's heading and the map's
 * Topic section, `Styling the <select> element` put both tables in doubt, and a topic opening with
 * three backticks put the map's in a fence (the fresh-eyes re-review of ab08129, F1).
 */
export function escapeLine(text) {
  const one = noNul(text).replace(/\r\n?|\n/g, ' ');
  return escapeRawHtml(one.replace(/^( {0,3})(`{3}|~{3})/, (all, indent, fence) => `${indent}${BACKSLASH}${fence}`));
}

/**
 * `text`, Markdown the writers wrote, as GitHub shows its characters: each backslash that escapes an ASCII
 * punctuation character dropped, and the character kept. That undoes `escapeLine`, `escapeRawHtml` and
 * `escapeAnywhere`, which write nothing but such backslashes, so a topic the scaffold wrote into the map reads back
 * as it was given; a backslash the text held before such a character is dropped too, as GitHub drops it. The map's
 * Topic is read as written, Markdown wherever it goes (ADR-0207, amended); where it is printed or stored as plain
 * text - the audit's and the package's manifests, `new-project`'s "already a project about" line - it is read so:
 * `Styling the <select> element` had shown the backslash before `<select>` there (found while fixing the fresh-eyes
 * re-review of ab08129, and named in ADR-0207's amendment of 2026-11-08 as not covered).
 */
export function unescapeMarkdown(text) {
  return String(text ?? '').replace(ESCAPED_PUNCT, '$1');
}

/**
 * `text`, one run of inline Markdown, as GitHub shows its characters: as `unescapeMarkdown` reads it, and each entity
 * reference the kit decodes (`entityAt`) read as its character - `&lt;` as `<`; the rest as written, the syntax of a
 * code span or a link included. A URL holding a `<` is written into a cell with a backslash before it, as the reader's
 * remedy asks and the writers write it (`appendRow` puts one before such a URL's `:` too), or as `&lt;`; so read, a cell
 * names the URL the ledger holds (`collection-attempts`).
 */
export function shownText(text) {
  const s = String(text ?? '');
  if (!s.includes(BACKSLASH) && !s.includes('&')) return s;
  let out = '';
  for (let p = 0; p < s.length;) {
    if (s[p] === BACKSLASH && PUNCT.test(s[p + 1] ?? '')) {
      out += s[p + 1];
      p += 2;
      continue;
    }
    const entity = s[p] === '&' ? entityAt(s, p) : null;
    out += entity && !entity.unknown ? entity.value : s[p];
    p = entity && !entity.unknown ? entity.end : p + 1;
  }
  return out;
}

// A tag, and no autolink: what follows its name is a space, a `/` or the `>`.
const TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:[\s/][^<>]*)?>/g;

/** `text` with a space for each comment that ends in it and each tag, of which GitHub shows nothing. */
function untagged(text) {
  let out = '';
  let from = 0;
  for (let at = text.indexOf('<!--'), end; at >= 0; at = text.indexOf('<!--', from)) {
    end = text.indexOf('-->', at + 2);
    if (end < 0) break;
    out += `${text.slice(from, at)} `;
    from = end + 3;
  }
  return (out + text.slice(from)).replace(TAG, ' ');
}

/**
 * What a reader on GitHub sees of `text`, a cell's or a section's Markdown: no comment, no tag, no link's target and nothing it strikes
 * through, with its entities and escapes read (`shownText`). An id the contract had struck out, or held in a comment, closed its unknown
 * all the same, and a comment beside the scaffold's words was an intent (the phase-2 review of the reader, 2026-12-26, F18, F19).
 */
export function seenText(text) {
  const bare = unlink(untagged(String(text ?? '')));
  return shownText(mapStruck(bare, () => ' ') ?? bare);
}

/**
 * `text` as an inline code span, which GitHub shows as it stands: between runs of backticks one
 * longer than any it holds, with a space inside each where it begins or ends with one. In a span
 * of one backtick, a backtick in the text closed it, and what followed was read as Markdown.
 *
 * A fence GitHub pairs, as the writer places one - first in its paragraph, or after text holding no
 * backtick - where nothing before it leaves a run unclosed (`backtickCloser`): one longer than any run
 * the text holds while that is `MAX_BACKTICKS` or fewer, else the shortest the text holds no run of,
 * which the closer search reaches past the longer runs. A text holding a run of 80 or more was fenced
 * with 81 or more, which cmark-gfm pairs none of, so the text was read as Markdown: a failed search's
 * query holding a run of 80 and `<?x > <!-- ?>` hid the rest of the map on GitHub in both modes, and the
 * reader put the map's end in doubt (found while fixing the re-review of 86ffe70; ADR-0207's fourth
 * amendment, not covered, whose trigger this is). A text with a run of every length from 1 to 80 -
 * more than 3,000 backticks - leaves no fence GitHub pairs, and is written as text: each ASCII
 * punctuation character behind a backslash, which GitHub shows alone, so no span, entity, link
 * syntax or raw HTML in it is read. Not all of it shows as typed: GitHub still finds an emoji
 * shortcode such as `:+1:`, an email address, an `@mention` and a bare web address in the text it
 * shows, and makes an emoji or a link of each - the emoji and the email in both of its modes, the
 * mention in one, the web address in the other (the re-review of 90d6b4e, C41-F5: a page of every
 * run from 1 to 80, rendered in both modes on 2026-11-09; the words had said nothing in it is read).
 * No caller reaches it: the longest text one passes is `decompose`'s failed query, which
 * `scrubError` cuts to 160 characters.
 */
export function codeSpan(text) {
  const s = noNul(text);
  const runs = new Set();
  for (const [run] of s.matchAll(/`+/g)) runs.add(run.length);
  let length = 1;
  for (const run of runs) length = Math.max(length, run + 1);
  if (length > MAX_BACKTICKS) for (length = 1; runs.has(length);) length += 1;
  if (length > MAX_BACKTICKS) return s.replace(PUNCT_ALL, (c) => `${BACKSLASH}${c}`);
  const fence = '`'.repeat(length);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${s}${pad}${fence}`;
}

export function tableRow(cells) {
  return `| ${cells.map(escapeCell).join(' | ')} |`;
}

// A space in cmark-gfm's table scanners (ext_scanners.re) is a space, a tab, a vertical tab or a
// form feed; a cell runs to the next pipe that no backslash escapes.
const SPACECHAR = (c) => c === ' ' || c === '\t' || c === '\v' || c === '\f';

function cellEnd(text, at) {
  if (text[at] !== '|') return 0;
  let j = at + 1;
  while (j < text.length && SPACECHAR(text[j])) j += 1;
  return j - at;
}

/**
 * How many cells GitHub reads in one line of a table, counted as cmark-gfm's `row_from_string`
 * counts them: a leading pipe opens the row, and every cell, empty or not, before a pipe counts.
 * A line of a lone `|` holds none. From 65,536 cells on, GitHub reads no row at all.
 */
function rowCells(text) {
  const n = text.length;
  let i = cellEnd(text, 0);
  let count = 0;
  while (i < n) {
    let j = i;
    while (j < n && (text[j] !== '|' || (j > i && text[j - 1] === '\\'))) j += 1;
    const pipe = cellEnd(text, j);
    if (j > i || pipe) count += 1;
    i = j + pipe;
    if (!pipe) break;
  }
  return count;
}

/**
 * How many cells a delimiter row holds as GitHub reads one (`scan_table_start`): each is dashes,
 * with an optional colon at either end, between pipes, the outer ones optional. 0 if it is not one.
 */
function delimiterCells(text) {
  const n = text.length;
  let i = text[0] === '|' ? 1 : 0;
  let count = 0;
  for (;;) {
    let j = i;
    while (j < n && SPACECHAR(text[j])) j += 1;
    if (j === n && count > 0) return count;
    if (text[j] === ':') j += 1;
    const dash = j;
    while (text[j] === '-') j += 1;
    if (j === dash) return 0;
    if (text[j] === ':') j += 1;
    while (j < n && SPACECHAR(text[j])) j += 1;
    count += 1;
    if (j === n) return count;
    if (text[j] !== '|') return 0;
    i = j + 1;
  }
}

// A separator as the kit writes and finds one: pipes, dashes, colons and spaces, a pipe past the
// first character, a dash somewhere. Read in one pass: the regular expression it replaces
// backtracked over a long line of them (review of #441's reader, 2026-11-07, F-E).
function isSeparator(line) {
  const t = line.trim();
  return t.length >= 2 && /^[\s:|-]*$/.test(t) && t.indexOf('|', 1) > 0 && line.includes('-');
}

// The block starts of cmark-gfm's scanners (scanners.re), each read at `p` in `s`, one line that
// ends in a single line feed. A space there is any of space, tab, vertical tab, form feed, CR, LF.
const HTML_SPACE = (c) => c === ' ' || c === '\t' || c === '\v' || c === '\f' || c === '\r' || c === '\n';
const HTML_BLOCK_TAGS = new Set(('address article aside base basefont blockquote body caption center col colgroup dd '
  + 'details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header '
  + 'hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param section source title '
  + 'summary table tbody td tfoot th thead tr track ul').split(' '));
const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[A-Za-z0-9:._-]/;
const UNQUOTED = (c) => c !== undefined && !HTML_SPACE(c) && !'"\'=<>`'.includes(c);

/** The type, 1 to 7, of the HTML block that starts at `p`, or 0; type 7 never interrupts a paragraph. */
function htmlStart(s, p, overParagraph) {
  if (s[p] !== '<') return 0;
  const type1 = /<(?:script|pre|textarea|style)(?:[ \t\v\f\r\n]|>)/iy;
  type1.lastIndex = p;
  if (type1.test(s)) return 1;
  if (s.startsWith('<!--', p)) return 2;
  if (s.startsWith('<?', p)) return 3;
  if (s[p + 1] === '!' && /[A-Z]/.test(s[p + 2] ?? '')) return 4;
  if (s.slice(p, p + 9).toUpperCase() === '<![CDATA[') return 5;
  let q = p + 1 + (s[p + 1] === '/' ? 1 : 0);
  const name = /[A-Za-z0-9]*/y;
  name.lastIndex = q;
  const tag = name.exec(s)[0];
  q += tag.length;
  if (HTML_BLOCK_TAGS.has(tag.toLowerCase()) && (HTML_SPACE(s[q]) || s[q] === '>' || s.startsWith('/>', q))) return 6;
  return !overParagraph && htmlTag(s, p) ? 7 : 0;
}

// The end of a whole open or closing tag at `p` - an HTML block's (`scan_html_block_start_7`) or raw
// HTML in a paragraph's text - read left to right once: an attribute name followed by `=` must take
// a value, so no reading of it is undone. The index past its `>`, or -1; `find` finds a quote.
function htmlTagEnd(s, p, find = (c, from) => s.indexOf(c, from)) {
  const skip = (k, ok) => { while (ok(s[k])) k += 1; return k; };
  const closing = s[p + 1] === '/';
  let k = p + (closing ? 2 : 1);
  if (!/[A-Za-z]/.test(s[k] ?? '')) return -1;
  k = skip(k + 1, (c) => c !== undefined && /[A-Za-z0-9-]/.test(c));
  while (!closing) {
    const name = skip(k, HTML_SPACE);
    if (name === k || !NAME_START.test(s[name] ?? '')) break;
    k = skip(name + 1, (c) => c !== undefined && NAME_CHAR.test(c));
    const eq = skip(k, HTML_SPACE);
    if (s[eq] !== '=') continue;
    const value = skip(eq + 1, HTML_SPACE);
    const quote = s[value];
    if (quote === '"' || quote === "'") {
      const end = find(quote, value + 1);
      if (end < 0) return -1;
      k = end + 1;
    } else {
      k = skip(value, UNQUOTED);
      if (k === value) return -1;
    }
  }
  k = skip(k, HTML_SPACE);
  if (!closing && s[k] === '/') k += 1;
  return s[k] === '>' ? k + 1 : -1;
}

// A whole open or closing tag alone on its line: an HTML block of type 7.
function htmlTag(s, p) {
  let k = htmlTagEnd(s, p);
  if (k < 0) return false;
  while (s[k] === ' ' || s[k] === '\t' || s[k] === '\f') k += 1;
  return k === s.length - 1;
}

// Whether the HTML block of `type` ends on this line, looked for from `p` (the start line too).
function htmlEnds(type, s, p) {
  if (type === 1) {
    const end = /<\/(?:script|pre|textarea|style)>/gi;
    end.lastIndex = p;
    return end.test(s);
  }
  const marker = ['', '', '-->', '?>', '>', ']]>'][type];
  return marker ? s.indexOf(marker, p) >= 0 : false;
}

// A fence opens with three or more backticks or tildes; after backticks, none on the rest of the line.
function fenceOpens(s, p) {
  const c = s[p];
  if (c !== '`' && c !== '~') return 0;
  let k = p;
  while (s[k] === c) k += 1;
  if (k - p < 3 || (c === '`' && s.indexOf('`', k) >= 0)) return 0;
  return k - p;
}

// It closes with a run of its own character at least as long, then spaces or tabs alone.
function fenceCloses(s, p, fence) {
  let k = p;
  while (s[k] === fence.char) k += 1;
  if (k - p < 3 || k - p < fence.length) return false;
  while (s[k] === ' ' || s[k] === '\t') k += 1;
  return k === s.length - 1;
}

const ATX = /#{1,6}(?:[ \t]+|\n)/y;
const SETEXT = /(?:=+|-+)[ \t]*\n/y;
const FOOTNOTE = /\[\^([^\] \t\r\n\0]+)\]:[ \t]*/y;
const sticky = (re, s, p) => { re.lastIndex = p; return re.exec(s); };
// What GitHub reads otherwise than as text in a paragraph, a heading or a cell (`footnoteRefs`): ASCII
// punctuation behind a backslash, the autolinks it tries before raw HTML, and the characters a run of
// text ends before - the autolink extension's `:` and `w` among them.
const PUNCT = /[!-/:-@[-`{-~]/;
const PUNCT_ALL = new RegExp(PUNCT.source, 'g');
const ESCAPED_PUNCT = new RegExp(`${BACKSLASH}${BACKSLASH}(${PUNCT.source})`, 'g');
const AUTOLINK_URI = /<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^\x00-\x20<>]*>/y;
const AUTOLINK_EMAIL = /<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*>/y;
const INLINE_SPECIAL = /[\n`\\&<[\]!:w]/g;
const LIST_SPACE = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';

// ---------------------------------------------------------------- GitHub's inline reading
// What cmark-gfm reads in a paragraph's, a heading's or a cell's text, as far as a footnote reference
// depends on it (inlines.c, houdini_html_u.c, references.c and the autolink extension), checked
// against `gh api markdown` on 2026-11-07 (re-review of dde656a, F-2 and F-3). A space here is one of
// the six of HTML_SPACE, the scanners' `spacechar`. Where cmark-gfm asks `cmark_isspace` instead - to
// trim a text, to end an autolink - it holds four of them, with no vertical tab and no form feed
// (cmark_ctype.c, read 2026-11-08). The kit reads the four where a bare link ends and where a `www.` one
// may start (`LINK_SPACE`, since 2026-11-09: read as six, both had judged tables GitHub hid), and the six
// where a text is trimmed, as before.

const trimSpace = (s) => {
  let a = 0;
  let b = s.length;
  while (a < b && HTML_SPACE(s[a])) a += 1;
  while (b > a && HTML_SPACE(s[b - 1])) b -= 1;
  return s.slice(a, b);
};
const rtrimSpace = (s) => {
  let b = s.length;
  while (b > 0 && HTML_SPACE(s[b - 1])) b -= 1;
  return s.slice(0, b);
};

// The entity names the kit decodes. GitHub decodes all of HTML5's (`houdini_unescape_ent`), so a
// label holding another name is one the kit cannot read as GitHub does.
const ENTITY = new Map([['amp', '&'], ['AMP', '&'], ['lt', '<'], ['LT', '<'], ['gt', '>'], ['GT', '>'],
  ['quot', '"'], ['QUOT', '"'], ['apos', "'"], ['nbsp', '\xA0'], ['Hat', '^']]);
const ENTITY_NAME = /^[A-Za-z][A-Za-z0-9]{1,30}$/;

/**
 * The entity reference at the `&` at `p`: `{ value, end, unknown }`, or null where GitHub reads the
 * `&` as text. A numeric one has one to eight digits, and 0, a surrogate or a number past U+10FFFF
 * reads as U+FFFD. A name the kit does not know keeps its text and is `unknown`.
 */
function entityAt(text, p) {
  if (text[p + 1] === '#') {
    const hex = text[p + 2] === 'x' || text[p + 2] === 'X';
    const digit = hex ? /[0-9A-Fa-f]/ : /[0-9]/;
    const first = p + (hex ? 3 : 2);
    let i = first;
    let code = 0;
    while (i < text.length && digit.test(text[i])) {
      code = Math.min(code * (hex ? 16 : 10) + parseInt(text[i], 16), 0x110000);
      i += 1;
    }
    if (i === first || i - first > 8 || text[i] !== ';') return null;
    if (code === 0 || (code >= 0xD800 && code < 0xE000) || code >= 0x110000) code = 0xFFFD;
    return { value: String.fromCodePoint(code), end: i + 1, unknown: false };
  }
  for (let i = p + 3; i < Math.min(text.length, p + 33); i += 1) {
    if (text[i] === ' ') return null;
    if (text[i] !== ';') continue;
    const name = text.slice(p + 1, i);
    if (ENTITY.has(name)) return { value: ENTITY.get(name), end: i + 1, unknown: false };
    return ENTITY_NAME.test(name) ? { value: text.slice(p, i + 1), end: i + 1, unknown: true } : null;
  }
  return null;
}

/**
 * A label as GitHub compares one (`normalize_map_label`): case-folded, its ends trimmed, each run of
 * spaces one space; null if nothing is left. GitHub folds by its own tables (`case_fold_switch.inc`),
 * from an older Unicode than Node's: a character in the blocks they cover (`FOLDED`) folds as
 * lowering, raising and lowering it again does, but for the dotless i, which folds to itself; any
 * other is kept as it is (G-3).
 */
const FOLDED = [
  [0xb5, 0x58f], [0x10a0, 0x10ff], [0x13a0, 0x13ff], [0x1c80, 0x1c88], [0x1e00, 0x1fff], [0x2126, 0x2183],
  [0x24b6, 0x24cf], [0x2c00, 0x2c2e], [0x2c60, 0x2cff], [0xa640, 0xa69f], [0xa722, 0xa7b7], [0xab70, 0xabbf],
  [0xfb00, 0xfb17], [0xff21, 0xff3a], [0x10400, 0x1044f], [0x104b0, 0x104ff], [0x10c80, 0x10cff], [0x118a0, 0x118ff],
  [0x1e900, 0x1e95f],
];
const NON_ASCII = /[^\x00-\x7f]/;
function foldChar(ch) {
  const code = ch.codePointAt(0);
  if (code < 0x80) return ch.toLowerCase();
  if (code === 0x131 || !FOLDED.some(([lo, hi]) => code >= lo && code <= hi)) return ch;
  return ch.toLowerCase().toUpperCase().toLowerCase();
}
function normalizeLabel(label) {
  let folded = '';
  if (!NON_ASCII.test(label)) folded = label.toLowerCase();
  else for (const ch of label) folded += foldChar(ch);
  let out = folded.replace(/[ \t\n\v\f\r]+/g, ' ');
  if (out.startsWith(' ')) out = out.slice(1);
  if (out.endsWith(' ')) out = out.slice(0, -1);
  return out === '' ? null : out;
}

// GitHub looks no label up that is empty or over 1000 bytes (`cmark_map_lookup`).
const lookable = (label) => label.length > 0 && label.length <= 1000 && Buffer.byteLength(label, 'utf8') <= 1000;
const utf8Units = (code) => (code < 0x80 ? 1 : code < 0x800 || (code >= 0xD800 && code < 0xE000) ? 2 : 3);

/**
 * The link label at `p` (`link_label`): `{ raw, end }`, the text between its brackets trimmed and the
 * index past its `]`; or null - no `[` at `p`, an unescaped `[` before the `]`, no `]`, or over 1000
 * bytes. A backslash before punctuation escapes it.
 */
function linkLabel(text, p) {
  if (text[p] !== '[') return null;
  let bytes = 0;
  let i = p + 1;
  for (; i < text.length && text[i] !== '[' && text[i] !== ']'; i += 1) {
    if (text[i] === '\\' && PUNCT.test(text[i + 1] ?? '')) {
      i += 1;
      bytes += 1;
    }
    bytes += utf8Units(text.charCodeAt(i));
    if (bytes > 1000) return null;
  }
  return text[i] === ']' ? { raw: trimSpace(text.slice(p + 1, i)), end: i + 1 } : null;
}

const spaceChars = (s, p) => {
  let k = p;
  while (k < s.length && HTML_SPACE(s[k])) k += 1;
  return k - p;
};

/**
 * The length of the link destination at `p` (`manual_scan_link_url`), or -1: between pointy
 * brackets on one line, or a run of no spaces up to a space, a line end or a `)` that no `(` in it
 * opened, with 32 `(` open at most. A `(` still open where the run ends is kept, as cmark-gfm keeps
 * it (G-4); a run that reaches the end of the text is no destination.
 */
function linkDestination(text, p) {
  let i = p;
  if (text[i] === '<') {
    for (i += 1; ; i += 1) {
      if (i >= text.length || text[i] === '\n' || text[i] === '<') return -1;
      if (text[i] === '>') break;
      if (text[i] === '\\') i += 1;
    }
    return i + 1 >= text.length ? -1 : i + 1 - p;
  }
  let depth = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\' && PUNCT.test(text[i + 1] ?? '')) {
      i += 2;
    } else if (c === '(') {
      depth += 1;
      i += 1;
      if (depth > 32) return -1;
    } else if (c === ')') {
      if (depth === 0) break;
      depth -= 1;
      i += 1;
    } else if (HTML_SPACE(c)) {
      if (i === p) return -1;
      break;
    } else {
      i += 1;
    }
  }
  return i >= text.length ? -1 : i - p;
}

/**
 * The length of the link title at `p` (`scan_link_title`, the longest match), or 0. A quote that no
 * backslash precedes ends a quoted title, and so does a closing parenthesis a parenthesized one; one
 * a backslash precedes may end it too, where nothing later can.
 */
function linkTitle(text, p) {
  const open = text[p];
  if (open !== '"' && open !== "'" && open !== '(') return 0;
  const close = open === '(' ? ')' : open;
  let last = -1;
  for (let i = p + 1; i < text.length; i += 1) {
    const c = text[i];
    if (c !== close && !(open === '(' && c === '(')) continue;
    const escaped = text[i - 1] === '\\';
    if (!escaped) return c === close ? i + 1 - p : last < 0 ? 0 : last + 1 - p;
    if (c === close) last = i;
  }
  return last < 0 ? 0 : last + 1 - p;
}

/** The index past the `)` of the inline link that the `(` at `p` opens, after a link text, or -1. */
function inlineLinkEnd(text, p) {
  if (text[p] !== '(') return -1;
  const urlAt = p + 1 + spaceChars(text, p + 1);
  const n = linkDestination(text, urlAt);
  if (n < 0) return -1;
  const endUrl = urlAt + n;
  const startTitle = endUrl + spaceChars(text, endUrl);
  const endTitle = startTitle === endUrl ? startTitle : startTitle + linkTitle(text, startTitle);
  const endAll = endTitle + spaceChars(text, endTitle);
  return text[endAll] === ')' ? endAll + 1 : -1;
}

const skipSpaces = (s, p) => {
  let k = p;
  while (s[k] === ' ' || s[k] === '\t') k += 1;
  return k;
};
// The index past the line end at `p` (`skip_line_end`): CR, LF or both, or `p` at the end; else -1.
function lineEnd(s, p) {
  let k = p;
  if (s[k] === '\r') k += 1;
  if (s[k] === '\n') k += 1;
  return k > p || k >= s.length ? k : -1;
}
// Spaces and tabs, with one line end among them at most (`spnl`).
function spnl(s, p) {
  const q = skipSpaces(s, p);
  const k = lineEnd(s, q);
  return k < 0 ? q : skipSpaces(s, k);
}

/**
 * The link reference definition at `p` (`cmark_parse_reference_inline`): the index past it, its
 * label added to `labels`, or 0. Its title may move to the next line; where something but spaces
 * follows it there, the definition ends before it, at its destination's line end.
 */
function refDefAt(chunk, p, labels) {
  const label = linkLabel(chunk, p);
  if (!label || label.raw === '' || chunk[label.end] !== ':') return 0;
  let pos = spnl(chunk, label.end + 1);
  const n = linkDestination(chunk, pos);
  if (n < 0) return 0;
  const beforeTitle = pos + n;
  pos = spnl(chunk, beforeTitle);
  const title = pos === beforeTitle ? 0 : linkTitle(chunk, pos);
  let end = lineEnd(chunk, skipSpaces(chunk, title ? pos + title : beforeTitle));
  if (end < 0 && title) end = lineEnd(chunk, skipSpaces(chunk, beforeTitle));
  if (end < 0) return 0;
  const key = normalizeLabel(label.raw);
  if (key !== null) labels.push(key);
  return end;
}

/**
 * The link reference definitions a paragraph's lines open with (`resolve_reference_link_definitions`):
 * `{ labels, used }`, their labels, normalized, and how many whole lines they take.
 */
function parseRefDefs(texts) {
  const chunk = `${texts.join('\n')}\n`;
  const labels = [];
  let at = 0;
  while (chunk[at] === '[') {
    const end = refDefAt(chunk, at, labels);
    if (!end) break;
    at = end;
  }
  let used = 0;
  for (let i = 0; i < at; i += 1) if (chunk[i] === '\n') used += 1;
  return { labels, used };
}

// The autolink extension (autolink.c), tried at a `:` and a `w` outside every link text.
const ALPHA = /[A-Za-z]/;

// Whether the character at `i` may stand in a host name (`is_valid_hostchar`): no space, no punctuation.
function hostCharAt(text, i) {
  const code = text.codePointAt(i);
  if (code === undefined || code === 9 || code === 10 || code === 12 || code === 13 || code === 32
    || code === 160 || code === 5760 || (code >= 8192 && code <= 8202) || code === 8239 || code === 8287
    || code === 12288) return false;
  return code < 128 ? !PUNCT.test(text[i]) : !/\p{P}/u.test(String.fromCodePoint(code));
}

/**
 * The length of the domain at `p` (`check_domain`), or 0: an underscore in one of its last two
 * labels rejects it, unless it has more than ten dots, and without `short` it needs a dot. Its first
 * character goes unchecked. GitHub reads it byte by byte, so a character past ASCII ends it.
 */
function checkDomain(text, p, short) {
  const size = text.length - p;
  let dots = 0;
  let before = 0;
  let last = 0;
  let i = 1;
  if (text.charCodeAt(p) < 0x80) {
    for (; i < size - 1; i += 1) {
      if (text[p + i] === '\\' && i < size - 2) i += 1;
      const c = text[p + i];
      if (c === '_') {
        last += 1;
      } else if (c === '.') {
        before = last;
        last = 0;
        dots += 1;
      } else if (c !== '-' && (text.charCodeAt(p + i) >= 0x80 || !hostCharAt(text, p + i))) {
        break;
      }
    }
  }
  if ((before || last) && dots <= 10) return 0;
  return short || dots ? i : 0;
}

/**
 * Where an autolink from `p` that would run to `end` ends (`autolink_delim`): before a `<`, and
 * before the punctuation it ends with - a `)` only past the parentheses it opens, and an entity's
 * `;` together with the entity.
 */
function autolinkDelim(text, p, end) {
  let opening = 0;
  let closing = 0;
  for (let i = p; i < end; i += 1) {
    if (text[i] === '<') {
      end = i;
      break;
    }
    if (text[i] === '(') opening += 1;
    else if (text[i] === ')') closing += 1;
  }
  while (end > p) {
    const c = text[end - 1];
    if (c === ')') {
      if (closing <= opening) return end;
      closing -= 1;
      end -= 1;
    } else if ('?!.,:*_~\'"'.includes(c)) {
      end -= 1;
    } else if (c === ';') {
      let k = end - 2;
      while (k > p && ALPHA.test(text[k])) k -= 1;
      end = k < end - 2 && text[k] === '&' ? k : end - 1;
    } else {
      return end;
    }
  }
  return end;
}

// The end of the URL autolink whose scheme's `:` is at `p` (`url_match`), or -1.
function urlMatch(text, p) {
  if (text.length - p < 4 || text[p + 1] !== '/' || text[p + 2] !== '/') return -1;
  let start = p;
  while (start > 0 && p - start <= 5 && ALPHA.test(text[start - 1])) start -= 1;
  const scheme = text.slice(start, p).toLowerCase();
  if ((scheme !== 'http' && scheme !== 'https' && scheme !== 'ftp') || !hostCharAt(text, p + 3)) return -1;
  const domain = checkDomain(text, p + 3, true);
  if (!domain) return -1;
  let end = p + 3 + domain;
  while (end < text.length && !LINK_SPACE(text[end]) && text[end] !== '<') end += 1;
  end = autolinkDelim(text, p, end);
  return end > p ? end : -1;
}

// The end of the www autolink at `p` (`www_match`), or -1: after a space, `*`, `_`, `~` or `(`. Both
// bare links run on over a vertical tab and a form feed, and this one starts after neither, as
// `cmark_isspace` holds neither (`LINK_SPACE`). Read as spaces there, a link ended at one where GitHub's
// ran on and took in the backslash before a `<` (found while fixing the re-review of c0bdbbf, 2026-11-08),
// and a link started after one where GitHub made none and paired a backtick the reader's link had taken in
// (found while fixing the re-review of e5d445e, 2026-11-09): either way the reader judged a table GitHub
// hid in both modes (rendered 2026-11-09).
function wwwMatch(text, p) {
  if (p > 0 && !'*_~('.includes(text[p - 1]) && !LINK_SPACE(text[p - 1])) return -1;
  if (!text.startsWith('www.', p)) return -1;
  const domain = checkDomain(text, p, false);
  if (!domain) return -1;
  let end = p + domain;
  while (end < text.length && !LINK_SPACE(text[end]) && text[end] !== '<') end += 1;
  end = autolinkDelim(text, p, end);
  return end > p ? end : -1;
}

const unescapePipes = (s) => s.replace(/\\\|/g, '|');

/**
 * The texts of the first `max` cells GitHub reads in one line of a table, as `rowCells` counts them:
 * each with its escaped pipes unescaped and its ends trimmed. A cell past the header's is dropped.
 * Given `bounds`, each cell's start and end in `text`, as written, are added to it.
 */
function rowCellTexts(text, max, bounds = null) {
  const n = text.length;
  const cells = [];
  let i = cellEnd(text, 0);
  while (i < n && cells.length < max) {
    let j = i;
    while (j < n && (text[j] !== '|' || (j > i && text[j - 1] === '\\'))) j += 1;
    const pipe = cellEnd(text, j);
    if (j > i || pipe) {
      cells.push(trimSpace(unescapePipes(text.slice(i, j))));
      bounds?.push([i, j]);
    }
    i = j + pipe;
    if (!pipe) break;
  }
  return cells;
}

// The place in its line of index `p` of a cell's text (`rowCellTexts`), whose cell is written at `from` to
// `to` of `line`: past the spaces its start was trimmed of, and one place more for each backslash it lost
// before a pipe.
function cellPlace(line, [from, to], p) {
  let r = from;
  while (r < to && HTML_SPACE(line[r])) r += 1;
  for (let u = 0; u < p && r < to; u += 1) r += line[r] === '\\' && line[r + 1] === '|' ? 2 : 1;
  return r;
}

/**
 * The text of the ATX heading in the line `s` whose marker ends at `from` (`chop_trailing_hashtags`):
 * a closing run of number signs goes where a space or a tab precedes it.
 */
function atxContent(s, from) {
  const line = rtrimSpace(s.slice(0, -1));
  let end = line.length;
  let k = end;
  while (k > 0 && line[k - 1] === '#') k -= 1;
  if (k < end && k > 0 && (line[k - 1] === ' ' || line[k - 1] === '\t')) end = rtrimSpace(line.slice(0, k)).length;
  return from < end ? line.slice(from, end) : '';
}

// The longest run of backticks GitHub pairs (cmark-gfm's `MAXBACKTICKS`, src/inlines.c:34, read
// 2026-11-09): a longer opener closes no code span. cmark's own is 1000, which the kit had taken.
const MAX_BACKTICKS = 80;

/**
 * Where GitHub closes the code spans of `text`, a paragraph's, a heading's or a cell's text read from
 * its start, as cmark-gfm's `scan_to_closing_backticks` finds each closer (src/inlines.c:309-349, read
 * 2026-11-09): a function of an opening run's length and the index past it, asked for the openers in
 * the order GitHub reads them, that gives the index of the run closing it, or -1. An opener of more
 * than `MAX_BACKTICKS` closes none. Otherwise the search runs from it to the next run of its length,
 * and notes where each run it passes starts, by length, the closer included; a search that reaches
 * the end notes that it did, and from then on an opener of a length whose run last noted starts
 * before it finds no closer - though a later run may have that length, as a later search noted an
 * earlier run over the one the first search saw. So after a lone backtick, a span of two holding a
 * run of three refuses the next span of three, and the raw HTML that span would hold is HTML to
 * GitHub; and after a run that nothing closes - the two backticks that open a LaTeX-style quote - a
 * span's own closer refuses the next span of its length (each rendered in both of GitHub's modes,
 * 2026-11-09). The kit had paired up to 1000 with no memo: the reader judged a table GitHub hid past
 * such a span, and `codeSpans` kept its raw HTML (the re-review of 86ffe70, C36d-F1 and C36d-F2).
 * Linear, as cmark's: at most one search reaches the end, and every other stops at its own closer,
 * past which the next opener lies.
 */
function backtickCloser(text) {
  const starts = [];
  const lengths = [];
  for (let p = text.indexOf('`'); p >= 0;) {
    let q = p + 1;
    while (text[q] === '`') q += 1;
    starts.push(p);
    lengths.push(q - p);
    p = text.indexOf('`', q);
  }
  const last = new Array(MAX_BACKTICKS + 1).fill(0);
  let scanned = false;
  let next = 0;
  return (length, from) => {
    if (length > MAX_BACKTICKS || (scanned && last[length] <= from)) return -1;
    while (next < starts.length && starts[next] < from) next += 1;
    for (let k = next; k < starts.length; k += 1) {
      if (lengths[k] <= MAX_BACKTICKS) last[lengths[k]] = starts[k];
      if (lengths[k] === length) return starts[k];
    }
    scanned = true;
    return -1;
  };
}

/**
 * The index past the `>` that ends an inline comment, CDATA section or processing instruction whose
 * body starts at `from` in `text`, as cmark-gfm's scanners end one (`htmlcomment`, `cdata` and
 * `processinginstruction`, src/scanners.re lines 57, 63 and 59, read 2026-11-09), or -1: the first `>`
 * after a run of `c`, counted from `from`, whose length leaves `rest` over a multiple of `every`. Each
 * scanner eats a run of its character in steps that leave no end inside: a comment ends at a run of
 * dashes of 2, 5, 8 ... before its `>`, so not at `--->` or `---->`, and runs on to a later `-->`; CDATA
 * at a run of `]` of the same lengths, not at `]]]>`; a processing instruction at an odd run of `?`, not
 * at `??>`. The reader had ended each at its first `-->`, `]]>` or `?>`: a backtick GitHub reads past
 * such an end, or inside where GitHub ends it later, was read otherwise, and the closer search's memo
 * carried that to every later span of the text, so a table GitHub hid was judged; a comment GitHub ran
 * on to a later `-->`, over an attribute's quote mark the browser was then left in, too (the re-review
 * of a638fba, C36e-F1; rendered in both of GitHub's modes, 2026-11-09).
 */
function scannedEnd(text, from, c, every, rest) {
  let run = 0;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '>' && run % every === rest) return i + 1;
    run = text[i] === c ? run + 1 : 0;
  }
  return -1;
}

/**
 * The footnote references GitHub reads in `source`, a paragraph's, a heading's or a cell's text, in
 * the order it reads them (`parse_inline`, `handle_close_bracket`): `{ label, start, raw, unknown }` -
 * the label as GitHub compares it, before it is normalized; the index of its `[` and its text as
 * written; and the first entity in its label whose name the kit does not know, or null. GitHub makes
 * a reference of a bracketed text whose first text starts with `^` where it makes no link of it: no
 * `(` opening an inline link follows it, and no label that `refmap` holds (the link reference
 * definitions' labels, normalized). Its label is its text up to the first thing in it that is not
 * text. Not in a code span, an autolink or raw HTML; a link's text keeps the references in it.
 *
 * Given `spans`, the raw HTML GitHub writes as it stands is added to it, `{ start, end }` in `source`:
 * in a link's text too, but not in an image's, which GitHub writes escaped, nor in a reference's
 * brackets, which it drops (G-1). Given `links`, each bare link the autolink extension makes is added
 * to it, `{ at, end }`: the index of the `:` or the `w` it was tried at, and of its end (`unglued`).
 */
function footnoteRefs(source, refmap, spans = null, links = null) {
  const refsPossible = source.includes('[') && (source.includes('^') || source.includes('&#') || source.includes('&Hat;'));
  if (!refsPossible && !links && !(spans && source.includes('<'))) return [];
  const text = rtrimSpace(source);
  // A code span closes where cmark-gfm's search closes it: no run of more than 80 backticks, and none
  // its memo refuses (`backtickCloser`).
  const closer = backtickCloser(text);
  // What was looked for once is not looked for again: a quote's next place.
  const quotes = new Map();
  const find = (c, from) => {
    const held = quotes.get(c);
    if (held && held.from <= from && (held.found < 0 || held.found >= from)) return held.found;
    const found = text.indexOf(c, from);
    quotes.set(c, { from, found });
    return found;
  };
  // cmark-gfm's `FLAG_SKIP_HTML_*` (src/inlines.c lines 47 to 50 and 937 to 994, read 2026-11-09): a
  // comment, CDATA, a declaration or a processing instruction that finds no end in the text is text, and
  // none of its kind is tried again in the text. The comment's flag is asked at every `<!`, so after a
  // comment with no end CDATA and a declaration are text too: their backticks are openers, and GitHub hid
  // the rest of the page past a span that then refused, in both modes (2026-11-09). Each kind reads to the
  // end once at most, so the reading stays linear.
  const skip = { comment: false, cdata: false, declaration: false, pi: false };
  // The end of an autolink at the `<` at `p` (`handle_pointy_brace`), or -1; and of raw HTML there - a
  // comment (`<!-->` and `<!--->` end at once), CDATA, a declaration (`<!`, capitals, then a space), a
  // processing instruction or a tag.
  const autolinkAt = (p) => {
    for (const autolink of [AUTOLINK_URI, AUTOLINK_EMAIL]) if (sticky(autolink, text, p)) return autolink.lastIndex;
    return -1;
  };
  const rawHtmlAt = (p) => {
    if (text[p + 1] === '!') {
      if (skip.comment) return -1;
      if (text[p + 2] === '-' && text[p + 3] === '-') {
        if (text[p + 4] === '>') return p + 5;
        if (text[p + 4] === '-' && text[p + 5] === '>') return p + 6;
        const end = scannedEnd(text, p + 4, '-', 3, 2);
        skip.comment = end < 0;
        return end;
      }
      if (text[p + 2] === '[') {
        if (skip.cdata || !text.startsWith('CDATA[', p + 3)) return -1;
        const end = scannedEnd(text, p + 9, ']', 3, 2);
        skip.cdata = end < 0;
        return end;
      }
      if (skip.declaration) return -1;
      let k = p + 2;
      while (/[A-Z]/.test(text[k] ?? '')) k += 1;
      if (k === p + 2 || !HTML_SPACE(text[k])) return -1;
      const end = text.indexOf('>', k + 1);
      skip.declaration = end < 0;
      return end < 0 ? -1 : end + 1;
    }
    if (text[p + 1] === '?') {
      if (skip.pi) return -1;
      const end = scannedEnd(text, p + 2, '?', 2, 1);
      skip.pi = end < 0;
      return end;
    }
    return htmlTagEnd(text, p, find);
  };
  // The nodes GitHub makes, as far as a label depends on them: text (`v`, with the name of an entity
  // the kit does not know), a link or an image (`kids`), a reference, and the rest. While no bracket
  // is open only links and references are kept. Once a link is made, a bracket that opens no image
  // closes as text until another one opens (`no_link_openers`), so one below the link that a later
  // bracket followed may still make a link or a reference (G-2). Each bracket notes how many `spans`
  // were found before it.
  const OTHER = { t: 'other' };
  const nodes = [];
  const stack = [];
  let noLinkOpeners = false;
  const keep = (node) => { if (stack.length) nodes.push(node); };
  const textNode = (v, unknown = null) => keep({ t: 'text', v, unknown });
  for (let p = 0; p < text.length;) {
    const c = text[p];
    if (c === '\n') {
      keep(OTHER);
      p = skipSpaces(text, p + 1);
    } else if (c === '`') {
      let q = p + 1;
      while (text[q] === '`') q += 1;
      const end = closer(q - p, q);
      if (end < 0) textNode(text.slice(p, q));
      else keep(OTHER);
      p = end < 0 ? q : end + (q - p);
    } else if (c === '\\') {
      const next = text[p + 1] ?? '';
      if (PUNCT.test(next)) textNode(next);
      else if (next === '\n') keep(OTHER);
      else textNode('\\');
      p += PUNCT.test(next) || next === '\n' ? 2 : 1;
    } else if (c === '&') {
      const entity = entityAt(text, p);
      textNode(entity ? entity.value : '&', entity?.unknown ? entity.value : null);
      p = entity ? entity.end : p + 1;
    } else if (c === '<') {
      const auto = autolinkAt(p);
      const end = auto >= 0 ? auto : rawHtmlAt(p);
      if (end < 0) textNode('<');
      else keep(OTHER);
      if (auto < 0 && end >= 0 && spans) spans.push({ start: p, end });
      p = end < 0 ? p + 1 : end;
    } else if (c === '[' || (c === '!' && text[p + 1] === '[' && text[p + 2] !== '^')) {
      const image = c === '!';
      if (stack.length) stack[stack.length - 1].bracketAfter = true;
      if (!image) noLinkOpeners = false;
      stack.push({ at: nodes.length, start: image ? p + 1 : p, pos: image ? p + 2 : p + 1, image, bracketAfter: false, spans: spans ? spans.length : 0 });
      nodes.push({ t: 'text', v: image ? '![' : '[', unknown: null });
      p += image ? 2 : 1;
    } else if (c === ']') {
      const initial = p + 1;
      p = initial;
      const opener = stack[stack.length - 1];
      if (!opener) continue;
      if (!opener.image && noLinkOpeners) {
        stack.pop();
        textNode(']');
        continue;
      }
      // A link: inline, or by the label after it or, where none follows, its own text, defined.
      let after = inlineLinkEnd(text, initial);
      if (after < 0 && refmap.size) {
        const label = linkLabel(text, initial);
        const own = !opener.bracketAfter && initial - 1 - opener.pos <= 1000 ? text.slice(opener.pos, initial - 1) : '';
        const raw = label?.raw || own;
        if (lookable(raw) && refmap.has(normalizeLabel(raw))) after = label ? label.end : initial;
      }
      if (after >= 0) {
        const kids = nodes.splice(opener.at).slice(1);
        stack.pop();
        if (!opener.image) noLinkOpeners = true;
        else if (spans) spans.length = opener.spans;
        nodes.push({ t: 'link', kids });
        p = after;
        continue;
      }
      // A reference takes in what its brackets hold, references too.
      const first = nodes[opener.at + 1];
      if (first?.t === 'text' && first.v[0] === '^' && (first.v.length > 1 || nodes.length > opener.at + 2)) {
        let label = first.v.slice(1);
        let unknown = null;
        for (let k = opener.at + 2; k < nodes.length && nodes[k].t === 'text'; k += 1) {
          label += nodes[k].v;
          unknown ??= nodes[k].unknown;
        }
        nodes.length = opener.at;
        stack.pop();
        if (spans) spans.length = opener.spans;
        nodes.push({ t: 'fn', label, start: opener.start, raw: text.slice(opener.start, initial), unknown });
        continue;
      }
      stack.pop();
      textNode(']');
    } else {
      // A run of text; at a `:` or a `w` outside every bracket, an autolink first (autolink.c).
      const link = stack.length ? -1 : c === ':' ? urlMatch(text, p) : c === 'w' ? wwwMatch(text, p) : -1;
      if (link >= 0) {
        links?.push({ at: p, end: link });
        p = link;
        continue;
      }
      INLINE_SPECIAL.lastIndex = p + 1;
      const next = INLINE_SPECIAL.exec(text)?.index ?? text.length;
      if (stack.length) textNode(text[next] === '\n' ? rtrimSpace(text.slice(p, next)) : text.slice(p, next));
      p = next;
    }
  }
  const found = [];
  const walk = [[nodes, 0]];
  while (walk.length) {
    const frame = walk[walk.length - 1];
    if (frame[1] >= frame[0].length) {
      walk.pop();
      continue;
    }
    const node = frame[0][frame[1]++];
    if (node.t === 'fn') found.push(node);
    else if (node.t === 'link') walk.push([node.kids, 0]);
  }
  return found;
}

/**
 * The length of the list marker at `p` (`parse_list_marker`), or 0. Over a paragraph a marker must
 * be followed by more than spaces, and an ordered one must be numbered 1.
 */
function listMarker(s, p, overParagraph) {
  let k = p;
  if (s[k] === '*' || s[k] === '-' || s[k] === '+') {
    k += 1;
  } else if (s[k] >= '0' && s[k] <= '9') {
    let start = 0;
    let digits = 0;
    do { start = start * 10 + (s.charCodeAt(k) - 48); k += 1; digits += 1; } while (digits < 9 && s[k] >= '0' && s[k] <= '9');
    if ((overParagraph && start !== 1) || (s[k] !== '.' && s[k] !== ')')) return 0;
    k += 1;
  } else {
    return 0;
  }
  if (!LIST_SPACE(s[k])) return 0;
  if (overParagraph) {
    let j = k;
    while (s[j] === ' ' || s[j] === '\t') j += 1;
    if (s[j] === '\n') return 0;
  }
  return k - p;
}

/**
 * Where a thematic break may start in `s`, found once for the whole line: from `p` on, only one of
 * `*`, `-`, `_` and spaces or tabs, three of it at least.
 */
function breakTest(s) {
  let k = s.length - 2;
  while (k >= 0 && (s[k] === ' ' || s[k] === '\t')) k -= 1;
  const ch = s[k];
  if (ch !== '*' && ch !== '-' && ch !== '_') return () => false;
  let bad = -1;
  let seen = 0;
  let third = -1;
  for (let j = k; j >= 0; j -= 1) {
    if (s[j] === ch) {
      seen += 1;
      if (seen === 3) third = j;
    } else if (s[j] !== ' ' && s[j] !== '\t') {
      bad = j;
      break;
    }
  }
  return (p) => s[p] === ch && p > bad && p <= third;
}

// The tags GitHub's tagfilter writes out as text (`&lt;`) where it weighs a `<`, as cmark-gfm's
// `is_tag` (tagfilter.c) reads them: one of nine names, then a space, a tab, a line end or `>`, or
// `/>`. `cmark_isspace` holds no vertical tab and no form feed, so a name before either is written as
// it stands, and so is one before a `/` not followed by `>` (the fresh-eyes review of #441 and #442,
// I-F2). The tagfilter weighs every `<` of an HTML block, and only the first of a raw HTML span in a
// paragraph, a heading or a cell (html.c): the rest of the span is written as it stands (I-F1).
const FILTERED = /<\/?(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?:[ \t\n\r>]|\/>)/iy;
// A start tag of those names that GitHub writes as it stands opens raw text in the browser - RCDATA,
// RAWTEXT, script data or PLAINTEXT - which takes in what GitHub writes after it, tables too, up to an
// end tag of its name that GitHub writes as it stands, if any. GitHub's two renderings read the name
// apart (`gh api markdown`, 2026-11-08): mode gfm, like the browser, up to a space, a `/` or a `>`;
// mode markdown up to the first character not a letter, a digit or one of `.`, `_`, `:`, `-`, so a
// `"`, an `=` or a vertical tab after it ends it too. The name is read here as either may read it:
// one of the nine with none of those after it (ADR-0203, amended 2026-11-08).
const RAW_TEXT = /(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?![A-Za-z0-9._:-])/iy;
const HTML_WHITE = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
// GitHub's own processing of the HTML it writes reads an `<svg>` or a `<math>` element apart from the browser (the
// reader gate's batch 2, rendered in both modes on 2026-11-10): where an HTML block, a paragraph or a heading leaves one
// open, it writes nothing more after the next void element an HTML block holds (`<hr>`, `<br>`, `<img>`, ...) in either
// mode, nor, in its markdown rendering, after the next thematic break; and it may write nothing more after a void element
// the block that opens one holds past its start tag, before an end tag closes it (the reader gate's batch 4, rendered in
// both modes on 2026-11-10; an end tag that closes the element past it may let GitHub show what follows, as D1, D2, D3
// and D6 did in both modes: the re-review of 287c45e, C68-F5). Which end tag closes one, each rendering reads its own way
// (`inner`; C68-F2).
const FOREIGN = new Set(['svg', 'math']);
// A start tag either reading may name `svg` or `math`, as a paragraph's text may hold one (`foreignName`).
const FOREIGN_START = /<(?:svg|math)(?![A-Za-z0-9._:-])/i;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// How much of a name `seen` keeps: `<a<a<a ...` is one name to the browser from each `<` to the end of the line, and a line of
// 64 KB of it held a package's validator for half a minute (the phase-2 review of the collection, 2026-12-26, F16).
const NAME_KEPT = 64;
// The name of the tag that starts at `p`, as the browser reads one: up to a space, a `/` or a `>`.
const tagName = (text, p) => {
  let e = p;
  while (e < text.length && !HTML_WHITE(text[e]) && text[e] !== '/' && text[e] !== '>') e += 1;
  return text.slice(p, e).toLowerCase();
};

// The `<svg>` or `<math>` element the end tag at the `</` at `k` of `text` closes, where both readings name it (the
// browser's `tagName`, the markdown rendering's `mdName`), and in which of GitHub's renderings: `[name, 'both']` where its
// `>` follows the name (in any letter case) straight; else `[name, 'markdown']` - GitHub's gfm rendering did not close one
// at an end tag with a space, a tab or a form feed before its `>`, which its markdown rendering closed it at (the reader
// gate's batch 4, each rendered in both modes on 2026-11-13), and one with an attribute or a `/` there, not rendered, is
// read so too. Null where either reading names another element: the browser reads `</svg` and a vertical tab as none (the
// fresh-eyes review of 80f74ad, F3).
const foreignEnd = (text, k) => {
  const name = tagName(text, k + 2);
  if (!FOREIGN.has(name) || mdName(text, k + 2) !== name) return null;
  return [name, text[k + 2 + name.length] === '>' ? 'both' : 'markdown'];
};
// The `<svg>` or `<math>` element the start tag whose name starts at `p` of `text` opens in either reading, or null.
const foreignName = (text, p) => {
  const name = tagName(text, p);
  if (FOREIGN.has(name)) return name;
  const md = mdName(text, p);
  return FOREIGN.has(md) ? md : null;
};
// The browser's tokenizer one character `c` on in a tag (`feedHtml`'s states): 3 its name, 7 before an attribute, 8 an
// attribute's name, 6 before its value, 4 and 5 a value quoted with `"` or `'`, 9 one unquoted.
const tagStep = (state, c) => {
  const white = HTML_WHITE(c);
  if (state === 3) return white || c === '/' ? 7 : 3;
  if (state === 7) return !white && c !== '/' ? 8 : 7;
  if (state === 8) return c === '/' ? 7 : c === '=' ? 6 : 8;
  if (state === 6) return c === '"' ? 4 : c === "'" ? 5 : white ? 6 : 9;
  if (state === 4) return c === '"' ? 7 : 4;
  if (state === 5) return c === "'" ? 7 : 5;
  return white ? 7 : state;
};
// Whether the start tag from `start` to `end` of `text` closes itself as the browser reads one: a `/` before its `>` read
// past its name, an attribute or a quoted value (state 7), not one in an unquoted value - `<svg x=a/>` stays open (the
// fresh-eyes review of 80f74ad, F3).
const selfCloses = (text, start, end) => {
  if (text[end - 2] !== '/') return false;
  let state = 3;
  for (let i = start + 2; i < end - 1; i += 1) state = tagStep(state, text[i]);
  return state === 7;
};

// The `<svg>` and `<math>` elements open in GitHub's two renderings once an HTML block, a paragraph or a heading opened
// one (`owner.foreign`, null while none is). GitHub's two renderings do not read them alike (the re-review of 287c45e,
// C68-F2; its pages rendered in both modes on 2026-11-14, which every rule below fits). The gfm rendering reads GitHub's
// HTML as the HTML standard's tree builder does in its fragment case: no start tag is a way out of an svg or a math, so a
// `<div>`, an `<hr>` or an `<img>` inside one is an element of it, a start tag of either name opens one inside one open, a
// `<svg/>` none, and an end tag closes the innermost open of its name - but past an integration point (an svg's
// `<foreignObject>` or `<desc>`, a math's `<mi>` and the like) a start tag opens an HTML element, which a `/` does not
// close and at which the end tag of an svg stops, closing nothing (LP5, LM5). The markdown rendering reads it with
// libxml2's HTML parser first, which closes nothing at an end tag of default priority - `</svg>`, `</math>`, a paragraph's
// `</p>` - past an open element of higher priority, as a `<div>` or a table's part is (LP1, PD1), and a `/` closes any
// element there; then as the gfm rendering does. So the `</svg>` of an svg nested in one an HTML block left open leaves
// that one open (the re-review of 4b51608, C60-F1), and a `</svg>` past a `<div>` opened inside the svg closes nothing in
// the markdown rendering. The reader read each such end tag as closing it, and judged tables GitHub hid. So the elements
// are counted, for each rendering and name: `open.gfm` and `open.markdown` hold, for `svg` and `math`, null or `{ n, line,
// said, by }` - how many are open, the 1-based line of the outermost one's start tag, the name the words give it (its own,
// or that of the one a paragraph's end tag closed, past which the paragraph opened it: `closesForeign`), and `by`,
// 'paragraph' or 'heading' where no HTML block opened it. And the elements open inside them that bear on what an end tag
// closes are stacked, for each rendering (`inner`, a list each entry of which points to the one below it, `{ name, kind,
// line, depth, next }`, so a push or a pop is one step and two readings share what they read alike): in the markdown
// rendering an element of libxml2's higher end priority (`block`) and an svg or a math opened inside one (`level`); in the
// gfm rendering an integration point (`point`), an element past one (`html`), and an svg or a math opened past one
// (`level`); and where the two readings of one HTML block stack apart, a `split` (`foreignSplit`). An end tag of an svg
// or a math closes one where the stack lets it (`innerEnd`), else nothing, and the first it kept from closing one is
// `stuck`, for the words. `end` holds, for each name, the 1-based line of the last end tag that closed one in the
// markdown rendering alone; `ended`, whether the HTML block that opened the outermost one has ended; `tag`, the name of a
// start tag read up to its `>`, which a `/` there closes, and `undo`, the renderings whose stack it pushed onto as a `/`
// there takes back (`feedHtml`); `around`, the element the block opened last before the outermost one, whose end tag
// closes them all in both renderings where no stack holds an element inside them and no element of its name was opened
// inside them (`inside`; the re-review of c641676, C79-F4). Counted, not stacked: any other end tag of an element around
// one, which may close it with that element, leaves it counted open (X4F, which GitHub's gfm rendering shows; the safe
// side), and an end tag the stacks cannot place closes nothing - only ever more open, never less (C68-F2: fail closed,
// one step a tag; the merge of two readings fails closed only with the `split`, C79-F5, and `foreignMax` alone did not).
// Each change makes a new object, as the block read from text as well (`alt`) starts from the same one.
const RENDERINGS = ['gfm', 'markdown'];
const NONE_OPEN = { svg: null, math: null };
const NO_INNER = { gfm: null, markdown: null };
const NO_FOREIGN = { open: { gfm: NONE_OPEN, markdown: NONE_OPEN }, end: {}, ended: false, tag: '', inner: NO_INNER };
// The elements of libxml2's end priority above an svg's (HTMLparser.c, `htmlEndPriority`: div 150, the table's parts 160
// to 190, head, body and html 200 and over), past which its end tag closes nothing in the markdown rendering (LP1, LT2).
const OVER_SVG = new Set(['div', 'td', 'th', 'tr', 'thead', 'tbody', 'tfoot', 'table', 'head', 'body', 'html']);
// The HTML integration points of the HTML standard's tree builder, as the browser names them: past one, a start tag opens
// an HTML element (LP5, LM5). Each is one only as an element of its own namespace - `<foreignObject>`, `<desc>` and
// `<title>` in an svg, the others in a math (`pointIn`): a `<desc>` in a math is a MathML element, past which `</math>`
// closes it (the re-review of c641676, C79-F6: A6b, shown in both modes) - and an `<annotation-xml>` only with an HTML
// encoding (`htmlEncoded`; LA1).
const POINTS = new Set(['foreignobject', 'desc', 'title', 'mi', 'mo', 'mn', 'ms', 'mtext', 'annotation-xml']);
const SVG_POINTS = new Set(['foreignobject', 'desc', 'title']);
// The start tags that may end a paragraph's open `<p>` (`closesForeign`), for the markdown rendering and wherever more is
// the safe side: cmark-gfm's block tags, and those that start raw text or code. It is a superset: the HTML standard's in-body
// rules close a `<p>` at fewer (`P_CLOSERS`), and libxml2's start-tag auto-close at some of the rest - a `<td>`, a `<tr>`,
// a `<title>` - not at an `<option>`, a `<legend>` or a `<frame>` (the re-review of c641676, C79-F2 and F9: it was said to be
// either reading's set, and the gfm rendering's stack popped a `<p>` at a `<td>` GitHub ignores).
const ENDS_P = new Set([...HTML_BLOCK_TAGS, 'pre', 'listing', 'xmp', 'plaintext', 'hgroup', 'search']);
// The start tags at which the HTML standard's in-body rules close an open `<p>` (in button scope), as GitHub's gfm rendering
// reads them past an integration point: the block tags of the "close a p element" step, the headings, `<pre>`, `<listing>`,
// `<xmp>`, `<plaintext>`, `<li>`, `<dd>`, `<dt>` and `<table>` (in no-quirks mode, as GitHub's fragment is: T-QUIRKS shown in
// gfm). Not `<form>`, which closes none while an earlier `<form>` is open (FORM, hidden in gfm), and not `<td>` (A1, S-TD),
// `<option>` or the other cmark-gfm block tags, which close none (the re-review of c641676, C79-F2, rendered 2026-11-26).
const P_CLOSERS = new Set(['address', 'article', 'aside', 'blockquote', 'center', 'details', 'dialog', 'dir', 'div', 'dl', 'fieldset',
  'figcaption', 'figure', 'footer', 'header', 'hgroup', 'main', 'menu', 'nav', 'ol', 'p', 'search', 'section', 'summary', 'ul',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'listing', 'xmp', 'plaintext', 'li', 'dd', 'dt', 'table']);
// ASCII lower case, as the HTML standard compares an attribute's value (`toLowerCase` folds more: the Kelvin sign is `k`).
const asciiLower = (text) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());
// Whether the `<annotation-xml>` start tag at the `<` at `k` of `text` is an HTML integration point, as the HTML standard's
// tree builder reads one: its first attribute named `encoding`, in any letter case, holds `text/html` or
// `application/xhtml+xml`, ASCII case-insensitively. The tag is read with the browser's tokenizer to the `>` that ends it,
// past quoted values - a `>` in one ends no tag, and the encoding past it was missed (A2) - and any `encoding` counted
// before (A4's MathML-Content, shown in both modes). A value that holds a character reference, which the browser decodes,
// and a tag that runs on past `text`, are read as one: the safe side (ENC1; the re-review of c641676, C79-F2 and F6).
const htmlEncoded = (text, k) => {
  const attrs = new Map();
  let i = k + 1;
  while (i < text.length && !HTML_WHITE(text[i]) && text[i] !== '/' && text[i] !== '>') i += 1;
  let name = null;
  let value = '';
  let quote = '';
  let state = 'before';
  const done = () => {
    if (name !== null && !attrs.has(name)) attrs.set(name, value);
    name = null;
    value = '';
  };
  const judge = () => {
    done();
    const v = attrs.get('encoding');
    if (v === undefined) return false;
    return v.includes('&') || asciiLower(v) === 'text/html' || asciiLower(v) === 'application/xhtml+xml';
  };
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (state === 'before') {
      if (HTML_WHITE(c)) continue;
      if (c === '/') state = 'self';
      else if (c === '>') return judge();
      else { name = asciiLower(c); state = 'name'; }
    } else if (state === 'name') {
      if (HTML_WHITE(c)) state = 'after';
      else if (c === '/') { done(); state = 'self'; }
      else if (c === '>') return judge();
      else if (c === '=') state = 'value';
      else name += asciiLower(c);
    } else if (state === 'after') {
      if (HTML_WHITE(c)) continue;
      if (c === '/') { done(); state = 'self'; }
      else if (c === '=') state = 'value';
      else if (c === '>') return judge();
      else { done(); name = asciiLower(c); state = 'name'; }
    } else if (state === 'value') {
      if (HTML_WHITE(c)) continue;
      if (c === '"' || c === "'") { quote = c; state = 'quoted'; }
      else if (c === '>') return judge();
      else { value = c; state = 'bare'; }
    } else if (state === 'quoted') {
      if (c === quote) { done(); state = 'past'; } else value += c;
    } else if (state === 'past') {
      if (HTML_WHITE(c)) state = 'before';
      else if (c === '/') state = 'self';
      else if (c === '>') return judge();
      else { state = 'before'; i -= 1; }
    } else if (state === 'bare') {
      if (HTML_WHITE(c)) { done(); state = 'before'; }
      else if (c === '>') return judge();
      else value += c;
    } else if (c === '>') return judge();
    else { state = 'before'; i -= 1; }
  }
  return true;
};
// Whether the start tag `name` at the `<` at `k` of `text`, read in GitHub's gfm rendering inside an svg or a math and past
// no integration point, opens one: by its namespace - an svg's where the innermost element open there is one (`ns`), a
// math's where it is a math; where the reader cannot tell which (`ns` null: both are counted open, none on top of the
// stack), any of `POINTS` is read as one, the safe side.
const pointIn = (name, ns, text, k) => {
  if (!POINTS.has(name)) return false;
  if (SVG_POINTS.has(name)) return ns !== 'math';
  if (name === 'annotation-xml') return ns !== 'svg' && htmlEncoded(text, k);
  return ns !== 'svg';
};
// The namespace of the innermost `<svg>` or `<math>` open in GitHub's gfm rendering past no integration point: the `level` on
// top of the stack `top`, else the one name of the elements counted open (`svg`, `math`, counts), or null where both are.
const nsOf = (top, svg, math) => (top?.kind === 'level' ? top.name : svg && !math ? 'svg' : math && !svg ? 'math' : null);
// Whether the end tag at the `</` at `k` of `text` has its `>` straight after its name (the name as written, in any letter
// case). GitHub's gfm rendering closes a foreign element - an svg's or a math's, an integration point - only at such an end
// tag (`foreignEnd`; the reader gate's batch 4: `</svg >`; the re-review of c641676, C79-F2: `</foreignObject >`, A3, A3P).
const endTight = (text, k) => {
  let e = k + 2;
  while (e < text.length && !HTML_WHITE(text[e]) && text[e] !== '/' && text[e] !== '>') e += 1;
  return text[e] === '>';
};
// `f` with `k` more of `name` open in rendering `r`, given `at`'s `line`, `said` and `by` where none was open.
const foreignMore = (f, r, name, k, at) => {
  const now = f.open[r][name];
  return { ...f, open: { ...f.open, [r]: { ...f.open[r], [name]: now ? { ...now, n: now.n + k } : { n: k, line: at.line, said: at.said, ...(at.by ? { by: at.by } : {}), ...(at.kept ? { kept: at.kept } : {}) } } } };
};
// `f` with one fewer of `name` open in rendering `r`, where one is; null once none is open in either rendering, unless
// `keep` (a paragraph's reading, which may open more before its end).
const foreignLess = (f, r, name, keep = false) => {
  const now = f.open[r][name];
  if (!now) return f;
  const open = { ...f.open, [r]: { ...f.open[r], [name]: now.n > 1 ? { ...now, n: now.n - 1 } : null } };
  return keep || RENDERINGS.some((x) => open[x].svg || open[x].math) ? { ...f, open } : null;
};
// Whether `f` holds an svg or a math open in rendering `r`.
const foreignIn = (f, r) => Boolean(f && (f.open[r].svg || f.open[r].math));
// `f` with `name` pushed on rendering `r`'s stack as a `kind` at the 1-based line `line`, or with its top popped.
const innerPush = (f, r, name, kind, line) => {
  const top = f.inner[r];
  const depth = (top?.depth ?? 0) + 1;
  const node = { name, kind, line, depth, next: top };
  if (r === 'gfm' && kind === 'html') node.near = nearOf(top, name, depth);
  return { ...f, inner: { ...f.inner, [r]: node } };
};
const innerPop = (f, r) => ({ ...f, inner: { ...f.inner, [r]: f.inner[r].next } });
// The elements that bound the scope an in-body end tag pops through in the HTML standard (`has an element in scope`), past
// an integration point; a `<button>` bounds a `</p>`'s (button scope) and an `<ol>` or a `<ul>` an `</li>`'s (list item
// scope). The points themselves bound it too, and the stack holds no other foreign element but a `level`.
const SCOPE_BOUNDS = new Set(['applet', 'caption', 'html', 'marquee', 'object', 'table', 'td', 'th', 'template']);
// The end tags whose in-body rule pops through to an HTML element of their name in scope: `</p>`, `</li>`, `</dd>`, `</dt>`,
// a heading's (to any heading), and the block end tags.
const BLOCK_ENDS = new Set(['address', 'article', 'aside', 'blockquote', 'button', 'center', 'details', 'dialog', 'dir', 'div', 'dl',
  'fieldset', 'figcaption', 'figure', 'footer', 'header', 'hgroup', 'listing', 'main', 'menu', 'nav', 'ol', 'pre', 'search', 'section',
  'summary', 'ul', 'p', 'li', 'dd', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const HEADING_NAME = /^h[1-6]$/;
// `f` with the gfm rendering's stack popped as an end tag of the element `name` pops it there (`tight`, its `>` straight
// after its name): an integration point on top of its name only at a tight end tag, as GitHub closes a foreign element
// (`</foreignObject >` closes none: the re-review of c641676, C79-F2, A3); an HTML element on top of its name; and, for the
// end tags of `BLOCK_ENDS`, the HTML elements above one of their name (any heading for a heading's) where none of them
// bounds the scope - a `</div>` past a `<span>` closed both on GitHub, where the stack kept the svg open (C79-F6: A5, shown
// in both modes). Any other end tag pops its own top only, and none pops past a point or a level: the safe side.
const gfmEndPop = (f, name, tight) => {
  const top = f.inner.gfm;
  if (!top || top.kind === 'level') return f;
  if (top.kind === 'point') return top.name === name && tight ? innerPop(f, 'gfm') : f;
  if (top.name === name) return innerPop(f, 'gfm');
  let g = f;
  for (let d = scopeDepth(top, name); d > 0; d -= 1) g = innerPop(g, 'gfm');
  return g;
};
// How deep in the gfm rendering's stack from `top` (1 on top) stands the HTML element an end tag `name` of `BLOCK_ENDS`
// pops through to, past HTML elements none of which bounds its scope, or 0 where none does (`gfmEndPop`, `closesForeign`).
// Each html entry holds the depth of the nearest such element of each name in the run of html entries it tops (`near`),
// so the look-up is one step: a walk down the stack at each end tag took time in the square of the elements open (the
// re-review of c641676, C79-F6, as first fixed: 8,000 end tags of an element open nowhere past 8,000 open elements).
const scopeDepth = (top, name) => {
  if (!BLOCK_ENDS.has(name) || top?.kind !== 'html') return 0;
  const at = top.near[HEADING_NAME.test(name) ? HEADING_KEY : name];
  return at === undefined ? 0 : top.depth - at + 1;
};
// The `near` of an html entry `name` at depth `depth` pushed on `below`: the entry below's where it is an html one, with
// this one's depth for its name (any heading under one key, as any heading's end tag pops to any heading), none past an
// element that bounds every scope, no `p` past a `<button>` and no `li` past an `<ol>` or a `<ul>`. One that changes
// nothing shares the map below it, so a push copies a map of at most the names of `BLOCK_ENDS` at most.
const HEADING_KEY = '#heading';
const NO_NEAR = Object.freeze({});
const nearOf = (below, name, depth) => {
  if (SCOPE_BOUNDS.has(name)) return NO_NEAR;
  const base = below?.kind === 'html' ? below.near : NO_NEAR;
  const cut = name === 'button' ? 'p' : name === 'ol' || name === 'ul' ? 'li' : null;
  if (!BLOCK_ENDS.has(name) && !cut) return base;
  const near = { ...base };
  if (cut) delete near[cut];
  if (BLOCK_ENDS.has(name)) near[HEADING_NAME.test(name) ? HEADING_KEY : name] = depth;
  return near;
};
// What a start tag does to the stacks of `f`, whose svg and math elements are open in each rendering where `open` says: the
// tag read by the browser's name `name` and the markdown rendering's `md`, at the `<` at `k` of `text`, the 1-based line
// `line`; `own`, the counts of a paragraph's own svg and math elements open in the gfm rendering, which `f` does not hold
// yet. Returns `[f, undo, did]`, `undo` the renderings whose push a `/` before its `>` takes back, `did` what it pushed on
// each stack (`push`, the kind) and popped (`pop`), for a paragraph's own (`closesForeign`). In the markdown rendering,
// inside one open, an svg or a math (`level`) or an element of higher end priority (`block`). In the gfm rendering, past an
// integration point or an element past one, an svg or a math (`level`) or any other element but a void one (`html`) - a
// `<p>` on top closed first by a start tag the HTML standard's in-body rules close one at (`P_CLOSERS`: cmark-gfm's block
// tags popped it at a `<td>` GitHub ignores, the re-review of c641676, C79-F2: A1); elsewhere inside one, an integration
// point of the namespace open there (`point`, `pointIn`).
const innerStart = (f, open, name, md, text, k, line, own = null) => {
  const undo = {};
  const did = { gfm: { push: null, pop: false }, markdown: { push: null, pop: false } };
  if (open.markdown && (FOREIGN.has(md) || OVER_SVG.has(md))) {
    did.markdown.push = FOREIGN.has(md) ? 'level' : 'block';
    f = innerPush(f, 'markdown', md, did.markdown.push, line);
    undo.markdown = true;
  }
  if (open.gfm) {
    const top = f.inner.gfm;
    if (top && top.kind !== 'level') {
      if (FOREIGN.has(name)) {
        did.gfm.push = 'level';
        undo.gfm = true;
      } else if (!VOID.has(name)) {
        if (top.kind === 'html' && top.name === 'p' && P_CLOSERS.has(name)) {
          f = innerPop(f, 'gfm');
          did.gfm.pop = true;
        }
        did.gfm.push = 'html';
      }
    } else if (pointIn(name, nsOf(top, (f.open.gfm.svg?.n ?? 0) + (own?.svg ?? 0), (f.open.gfm.math?.n ?? 0) + (own?.math ?? 0)), text, k)) {
      did.gfm.push = 'point';
      undo.gfm = true;
    }
    if (did.gfm.push) f = innerPush(f, 'gfm', name, did.gfm.push, line);
  }
  return [f, undo, did];
};
// `f` with the stack of rendering `r` popped as the end tag of an svg or a math `name` pops it where it closes one, or
// null where it closes none there: in the markdown rendering, with a `level` of its name on top, or none; in the gfm
// rendering, with a `level` of its name on top, an integration point on top with none below it or a `level` of its name
// below it (the end tag passes it, as it passes any foreign element), or none. An element of higher end priority on top,
// an HTML element, or a level of the other name keeps it from closing one (the safe side, where it may close one deeper).
const innerEnd = (f, r, name) => {
  const top = f.inner[r];
  if (!top) return f;
  if (top.kind === 'level') return top.name === name ? innerPop(f, r) : null;
  if (r === 'gfm' && top.kind === 'point') {
    const below = top.next;
    if (!below) return innerPop(f, r);
    if (below.kind === 'level' && below.name === name) return innerPop(innerPop(f, r), r);
  }
  return null;
};
// `f`, where the end tag of an svg or a math `end` at the 1-based line `line` closes none in rendering `r` past the top of
// its stack: the first such of each rendering is kept, with the element on top that kept it from closing one (`stuck`).
const stuckAt = (f, r, line, end) => (f.stuck?.[r] ? f : { ...f, stuck: { ...f.stuck, [r]: { line, end, name: f.inner[r].name, at: f.inner[r].line, ...(f.inner[r].kind === 'split' ? { split: f.inner[r].from } : {}) } } });
// The outermost element `f` holds open in rendering `r`, `[name, { n, line, said, by }]`, or null.
const foreignLead = (f, r) => {
  const { svg, math } = f.open[r];
  if (svg && math) return math.line < svg.line ? ['math', math] : ['svg', svg];
  return svg ? ['svg', svg] : math ? ['math', math] : null;
};
// Of the two readings of one HTML block (`endHtml`), each rendering's and name's greater count, and its deeper stack.
const foreignMax = (a, b) => {
  if (!a || !b || a === b) return a ?? b;
  const more = (x, y) => (!x || (y && y.n > x.n) ? y : x);
  const deeper = (x, y) => (!x || (y && y.depth > x.depth) ? y : x);
  const open = {};
  const inner = {};
  for (const r of RENDERINGS) {
    open[r] = { svg: more(a.open[r].svg, b.open[r].svg), math: more(a.open[r].math, b.open[r].math) };
    inner[r] = deeper(a.inner[r], b.inner[r]);
  }
  return { ...a, open, inner, end: { ...b.end, ...a.end }, stuck: { ...b.stuck, ...a.stuck } };
};
// Whether two stacks of one rendering hold the same entries down to the node they share.
const sameStack = (x, y) => {
  for (; x !== y; x = x.next, y = y.next) if (!x || !y || x.name !== y.name || x.kind !== y.kind) return false;
  return true;
};
// The two readings of the HTML block at the 1-based line `line`, read from the markup left open at line `from` and from text
// (`endHtml`): `foreignMax`, and where their stacks of a rendering differ, a `split` entry on top of the deeper one, which
// no end tag pops and past which none closes an svg or a math (`innerEnd`). GitHub follows one reading and the reader
// cannot tell which: the deeper stack is the one that blocks less where the other's `block` keeps an end tag from closing
// (the re-review of c641676, C79-F5: X1, hidden in the markdown rendering, was judged; X2, its control, shown in both
// modes, is refused with it).
const foreignSplit = (a, b, line, from) => {
  const f = foreignMax(a, b);
  if (!a || !b || a === b) return f;
  let g = f;
  for (const r of RENDERINGS) {
    if (sameStack(a.inner[r], b.inner[r])) continue;
    const top = g.inner[r];
    g = { ...g, inner: { ...g.inner, [r]: { name: 'split', kind: 'split', line, from, depth: (top?.depth ?? 0) + 1, next: top } } };
  }
  return g;
};
// The record a void element `hit` in an HTML block makes past the elements `f` holds open (`foreign`), or a thematic break
// (`hit` null): the outermost one open, with `same` where the block that opened it holds the void element, `by` where a
// paragraph or a heading opened it, `kept` where an element that paragraph opened inside it kept the paragraph's end from
// closing it, and `stuck` where an end tag closed none past an element on a stack (its line, its name, that element's name
// and line, and `who`, the renderings in words); `gfm`, the end tag's line, where the kit reads GitHub's gfm rendering
// alone as holding one open, as an end tag only the markdown rendering closed it at leaves it; `only` 'gfm' there where
// no such end tag of its name is known - the markdown rendering may hold one open too, as GO1x showed before the stacks
// read it so (the re-review of 287c45e, C68-F6); and `markdown` where the markdown rendering alone holds one, past a
// paragraph that closed one and opened another (`closesForeign`), or the void element is one by that rendering's name
// alone (`feedHtml`).
const foreignRecord = (f, hit) => {
  const g = foreignLead(f, 'gfm');
  const m = foreignLead(f, 'markdown');
  const [name, lead] = g && m ? (m[1].line < g[1].line ? m : g) : g ?? m;
  const sm = m && f.stuck?.markdown;
  const sg = g && f.stuck?.gfm;
  const both = sm && sg && sm.line === sg.line && sm.end === sg.end && sm.name === sg.name && sm.at === sg.at;
  const stuck = both ? { ...sm, who: 'GitHub' } : sm ? { ...sm, who: "GitHub's markdown rendering" } : sg ? { ...sg, who: "GitHub's gfm rendering" } : null;
  const record = { kind: 'tag', line: lead.line, foreign: lead.said, hit, ...(f.ended ? {} : { same: true }), ...(lead.by ? { by: lead.by } : {}), ...(lead.kept ? { kept: lead.kept } : {}), ...(stuck ? { stuck } : {}) };
  if (!m) return { ...record, ...(lead.said === name && f.end[name] ? { gfm: f.end[name] } : { only: 'gfm' }) };
  return g ? record : { ...record, markdown: true };
};
// `f` as the markdown rendering holds it, where it holds one open there: for a void element by that rendering's name alone.
const markdownOnly = (f) => (foreignIn(f, 'markdown') ? { ...f, open: { gfm: NONE_OPEN, markdown: f.open.markdown } } : null);

// Where a paragraph or a heading stands, for `closesForeign`: `around`, the end tags of the containers GitHub writes around
// it (`blockquote`; `li`, `ul` and `ol`); `item`, whether its innermost container is a list item; `note`, whether it is in a
// footnote definition; `seen`, the names of the start tags its owner's raw HTML has read before it.
const NO_WHERE = { around: new Set(), item: false, note: false, seen: new Set() };
// What the raw HTML of a paragraph's `text` (or a heading's, `heading` its level) - its lines `lines`, 0-based - read with
// the link reference definitions known so far (`refmap`), leaves open of the elements `f` holds open (`foreign`, or null)
// and of those it opens itself. GitHub writes the paragraph's tags as they stand inside its `<p>` (or the heading's tag),
// and its `</p>` closes what the paragraph opened inside it (W8: `Text <svg> more`, then `<hr>`, shown in both modes on
// 2026-11-10) - but not what it opened once that element had ended: past a raw `</p>` (in a heading any heading's end tag),
// a start tag that closes a `<p>` while none of its own svg or math elements is open (but one of the element's own name,
// which opens another GitHub's end tag closes: PP1, PS4), an end tag of an element open around it - a container's, one the
// owner's raw HTML opened before (`endsAround`; an end tag of an element open nowhere ends nothing: the re-review of
// c641676, C79-F3, B1 to B3) - or an end tag that closed one `f` holds, and the `<p>` with it (the re-review of 4b51608,
// C60-F1; of 287c45e, C68-F4: PE1, PE2, PD2, OD1, SE2 and PI1 hidden in both modes, H2E in gfm) - nor what the end tag
// cannot reach past an element the paragraph opened inside its own svg, of higher end priority in the markdown rendering
// (PD1) or an integration point in the gfm one (`blocks`; C68-F2), or past a start tag of the element's own name inside
// it, which takes GitHub's end tag (`same`; C79-F1: FP1 to FP3, FP6). So an end tag closes the paragraph's own element of its name first,
// and only past those one `f` holds, as the stacks let it (`innerEnd`); what the paragraph opens and leaves open so is open
// past it, named after the element whose end tag ended the paragraph's, or by its own line (`by`). A start tag closes itself
// by the browser's rule (`selfCloses`), as it does in the markdown rendering. GitHub writes an image's text escaped, and an
// image a later definition makes is not known yet, so past a `![` a start tag is read as one and an end tag closes nothing:
// one may end the paragraph's element (any but an svg's or a math's, and one of those where `f` holds one open), and what
// the paragraph opens is open past it then (IM1, PI1), while `![logo](x.png) <svg width="16"></svg>` closes its svg at the
// `</p>` (IS1, shown). A span the tagfilter writes out is no tag. An end tag the markdown rendering alone closes one at is
// kept (`end`, its line).
function closesForeign(text, f, refmap, lines, heading = 0, where = NO_WHERE) {
  if (!text.includes('<')) return f;
  const spans = [];
  footnoteRefs(text, refmap, spans);
  const image = text.indexOf('![');
  const by = heading ? 'heading' : 'paragraph';
  const own = { gfm: { svg: 0, math: 0 }, markdown: { svg: 0, math: 0 } };
  const ownAt = { gfm: {}, markdown: {} };
  // The entries the paragraph pushed that are still on each stack, the topmost last, true for one past which GitHub's end
  // tag of its element closes nothing it holds (`blocks` counts them); whether that element has ended (`scoped`), and the
  // element of `f` whose end tag ended it (`popped`); how many of each name it opened and has not closed (`opened`).
  const mine = { gfm: [], markdown: [] };
  const blocks = { gfm: 0, markdown: 0 };
  const scoped = { gfm: false, markdown: false };
  const popped = { gfm: null, markdown: null };
  const opened = { gfm: new Map(), markdown: new Map() };
  // The start tags named as the element GitHub writes the text in, read inside its own svg or math: each takes the end tag
  // GitHub writes for that element, which closes nothing more (`same`: its name, line, how many of its own elements were open
  // and how many entries the paragraph had on the stack; the re-review of c641676, C79-F1). In a list item, `<li>` too: a
  // tight list writes `</li>` where a loose one writes `</p>`, and the reader cannot tell which (LU1, LU3).
  const same = { gfm: [], markdown: [] };
  const sameNames = heading ? new Set([`h${heading}`]) : where.item ? new Set(['p', 'li']) : new Set(['p']);
  const ownCount = (r) => own[r].svg + own[r].math;
  let w = f ?? { ...NO_FOREIGN, ended: true };
  const ownIn = (r) => own[r].svg > 0 || own[r].math > 0;
  // An entry of the paragraph's off the stack, and with it the start tags of its element's name it held (`same`, kept in
  // the order of their entries and of their own elements, so what goes is a run at its end: one step a tag).
  const unmine = (r) => {
    if (mine[r].length && mine[r].pop()) blocks[r] -= 1;
    while (same[r].length && same[r][same[r].length - 1].at > mine[r].length) same[r].pop();
  };
  const pop = (r) => {
    w = innerPop(w, r);
    unmine(r);
  };
  // Past an integration point the gfm rendering writes the paragraph's element as an HTML element, which an end tag of
  // the paragraph does not pass: an outer element's end tag closes nothing there (`x </svg> y` past a `<foreignObject>`).
  // There it ends only as the HTML standard's in-body rules end it (`onStack`).
  let onStack = false;
  if (w.inner.gfm && w.inner.gfm.kind !== 'level') {
    w = innerPush(w, 'gfm', heading ? `h${heading}` : 'p', 'html', lines[0] + 1);
    mine.gfm.push(false);
    onStack = true;
  }
  // Whether an end tag `n` the paragraph did not open may end its element, in GitHub's markdown rendering, and in its gfm
  // one where the element is not on the stack (fail closed): its own end tag - `</p>`, in a heading any heading's (H2E) -
  // the end tag of a container GitHub writes around it (`where.around`: BQ2 `> x </blockquote><svg> y`, hidden in the
  // markdown rendering), any in a footnote, whose body's elements are open around it, libxml2's implied `html`, `body` and
  // `head`, and the name of an element the owner's raw HTML opened before (`where.seen`, never cleared: OD2T's `<div>` a
  // paragraph opened). Any other end tag closes nothing around it in either rendering (the re-review of c641676, C79-F3:
  // B1, B2, B3, shown in both modes, were refused).
  const endsAround = (n) => (heading ? HEADING_NAME.test(n) : n === 'p') || where.around.has(n) || where.note || n === 'html' || n === 'body' || n === 'head' || where.seen.has(n.slice(0, NAME_KEPT));
  // The paragraph's element ends: what it holds closes with it, but past an entry that keeps its end tag from passing, or
  // while a start tag of its name inside its own svg holds GitHub's end tag (`same`: FPT1, hidden in the markdown rendering).
  const ended = (r) => {
    if (scoped[r]) return;
    scoped[r] = true;
    if (blocks[r] || same[r].length) return;
    own[r] = { svg: 0, math: 0 };
    while (mine[r].length) pop(r);
  };
  let row = 0;
  let seen = 0;
  for (const { start, end } of spans) {
    if (sticky(FILTERED, text, start)) continue;
    for (; seen < start; seen += 1) if (text[seen] === '\n') row += 1;
    const line = lines[row] + 1;
    const past = image >= 0 && image < start;
    if (text[start + 1] === '/') {
      const closes = foreignEnd(text, start);
      if (closes) {
        const [named, how] = closes;
        for (const r of how === 'both' ? RENDERINGS : ['markdown']) {
          if (past) {
            if (w.open[r][named]) ended(r);
            continue;
          }
          const next = innerEnd(w, r, named);
          if (!next) {
            if (own[r][named] || w.open[r][named]) w = stuckAt(w, r, line, named);
            continue;
          }
          for (let d = (w.inner[r]?.depth ?? 0) - (next.inner[r]?.depth ?? 0); d > 0; d -= 1) unmine(r);
          w = next;
          if (own[r][named] > 0) {
            own[r][named] -= 1;
            while (same[r].length && same[r][same[r].length - 1].own > ownCount(r)) same[r].pop();
          } else if (w.open[r][named]) {
            popped[r] ??= w.open[r][named];
            w = foreignLess(w, r, named, true);
            own[r] = { svg: 0, math: 0 };
            same[r] = [];
            scoped[r] = true;
          } else continue;
          if (how === 'markdown') w = { ...w, end: { ...w.end, [named]: line } };
        }
        continue;
      }
      const name = tagName(text, start + 2);
      const md = mdName(text, start + 2);
      const done = { gfm: null, markdown: null };
      if (!past) {
        // One of the element's name the paragraph's svg holds takes it, where nothing the paragraph opened since is open
        // above it, and ends nothing (`same`; FP7, FP8 shown in both modes).
        for (const r of RENDERINGS) {
          const last = same[r][same[r].length - 1];
          if (last && last.name === (r === 'gfm' ? name : md) && last.at === mine[r].length) {
            same[r].pop();
            done[r] = 'same';
          }
        }
        // An end tag of an element on top of a stack pops it: in the markdown rendering one an HTML block opened as well,
        // which ends the paragraph's element too, as its end tag closes what it holds; in the gfm rendering only one the
        // paragraph opened - an integration point only at an end tag whose `>` follows its name (`endTight`; C79-F2:
        // A3P) - and in a heading any heading's end tag the heading's own.
        const top = w.inner.markdown;
        if (!done.markdown && top?.kind === 'block' && top.name === md) {
          const outer = !mine.markdown.length;
          pop('markdown');
          if (outer) ended('markdown');
          else done.markdown = 'stack';
        }
        const g = w.inner.gfm;
        if (!done.gfm && mine.gfm.length && g.kind !== 'level' && (g.kind !== 'point' || endTight(text, start))
          && (g.name === name || (heading && HEADING_NAME.test(name) && HEADING_NAME.test(g.name)))) {
          const element = onStack && mine.gfm.length === 1;
          pop('gfm');
          if (element) ended('gfm');
          else done.gfm = 'stack';
        }
      }
      for (const r of RENDERINGS) {
        const n = r === 'gfm' ? name : md;
        if (done[r] === 'same') continue;
        if (!past && opened[r].get(n) > 0) {
          opened[r].set(n, opened[r].get(n) - 1);
          continue;
        }
        if (done[r] || VOID.has(n) || FOREIGN.has(name) || FOREIGN.has(md)) continue;
        // Past an integration point, where the gfm rendering holds the element as an HTML element, an end tag ends it only
        // where the in-body rules pop through it, to an element of its name below it in scope; never "any other end tag"
        // (the re-review of c641676, C79-F2: S-SPAN, `</span>` then `</svg>` past a `<foreignObject>`, hidden in gfm).
        if (r === 'gfm' && onStack) {
          if (!scoped.gfm) {
            const d = scopeDepth(w.inner.gfm, name);
            if (d > 0 && d >= mine.gfm.length) ended('gfm');
            else for (let j = 0; j < d; j += 1) pop('gfm');
          }
          continue;
        }
        if (endsAround(name) || endsAround(md)) ended(r);
      }
      continue;
    }
    const name = tagName(text, start + 1);
    const md = mdName(text, start + 1);
    const self = selfCloses(text, start, end);
    // A start tag that closes a `<p>` ends the paragraph's element where it holds none of its own svg or math elements
    // open, a heading's as well (the safe side: the browser leaves a heading open there) - in the gfm rendering, where the
    // element is on the stack, only one the in-body rules close a `<p>` at (`P_CLOSERS`; C79-F2: S-TD's `<td>`). But one
    // named as the element, `<p>` in a paragraph and `<h1>` to `<h6>` in a heading, opens another in its place, whose end
    // tag GitHub's closes with what it holds, in both renderings (`fresh`; C79-F3: PP1 `The price sits in a <p> inside the
    // <svg> badge.`, PS4 `## The <h2> tag and the <svg> icon`, shown in both modes, were refused).
    const fresh = { gfm: false, markdown: false };
    for (const r of RENDERINGS) {
      if (ownIn(r)) continue;
      const n = r === 'gfm' ? name : md;
      if (!self && (heading ? HEADING_NAME.test(n) : n === 'p') && !blocks[r] && !same[r].length) {
        scoped[r] = false;
        fresh[r] = true;
      } else if (r === 'gfm' && onStack ? P_CLOSERS.has(name) : ENDS_P.has(name) || ENDS_P.has(md)) ended(r);
    }
    const open = { gfm: foreignIn(w, 'gfm') || ownIn('gfm'), markdown: foreignIn(w, 'markdown') || ownIn('markdown') };
    const [next, undo, did] = innerStart(w, open, name, md, text, start, line, own.gfm);
    w = next;
    for (const r of RENDERINGS) {
      if (did[r].pop) unmine(r);
      if (!did[r].push) continue;
      if (self && undo[r]) {
        w = innerPop(w, r);
        continue;
      }
      const blocking = ownIn(r) && (r === 'markdown' ? did[r].push === 'block' : did[r].push !== 'level');
      mine[r].push(blocking);
      if (blocking) blocks[r] += 1;
    }
    const named = foreignName(text, start + 1);
    if (named && !self) {
      for (const r of RENDERINGS) {
        if (!own[r][named]) ownAt[r][named] = line;
        own[r][named] += 1;
      }
    } else if (!named && !self) {
      for (const r of RENDERINGS) {
        const n = r === 'gfm' ? name : md;
        if (VOID.has(n)) continue;
        if (ownIn(r) && sameNames.has(n) && !did[r].push) same[r].push({ name: n, line, own: ownCount(r), at: mine[r].length });
        else if (!fresh[r]) opened[r].set(n, (opened[r].get(n) ?? 0) + 1);
      }
    }
  }
  // GitHub's end tag of the paragraph's element closes what it holds, unless the element has ended or an entry above it
  // keeps the end tag from passing: the paragraph's own elements are open past it then, and the topmost such entry, where
  // the element has not ended, is named for the words (`kept`: its remedy closes it, PD1).
  for (const r of RENDERINGS) {
    if (scoped[r] || blocks[r] || same[r].length) {
      const last = same[r][same[r].length - 1];
      let kept = null;
      for (let e = w.inner[r], j = mine[r].length - 1; !scoped[r] && !kept && j >= (last?.at ?? 0); e = e.next, j -= 1) if (mine[r][j]) kept = { name: e.name, at: e.line };
      if (!scoped[r] && !kept && last) kept = { name: last.name, at: last.line };
      for (const name of FOREIGN) if (own[r][name]) w = foreignMore(w, r, name, own[r][name], popped[r] ?? { line: ownAt[r][name], said: name, by, kept });
    } else while (mine[r].length) pop(r);
  }
  return RENDERINGS.some((r) => foreignIn(w, r)) ? w : null;
}

// The markup the `<` at `k` of `text` starts, as a remedy names it: `<!--`, or the `<`, a `/`, `!` or
// `?` after it and the name characters after those (`<br`, `</a`, `<?`, `<!DOCTYPE`); `nth`, which of
// the line's markup of that spelling it is, and `of`, how many the line holds. "The `<` at line N" named
// a line, not which of its `<` to escape (the re-review of 04f91ef, C37c-F3).
function openerAt(text, k) {
  let e = k + 1;
  if (text.startsWith('<!--', k)) e = k + 4;
  else {
    if (text[e] === '/' || text[e] === '!' || text[e] === '?') e += 1;
    while (e < text.length && NAME_CHAR.test(text[e])) e += 1;
  }
  const label = text.slice(k, e);
  let nth = 0;
  let of = 0;
  for (let p = text.indexOf(label); p >= 0; p = text.indexOf(label, p + 1)) {
    if (label === '<!--' || !NAME_CHAR.test(text[p + label.length] ?? '')) {
      of += 1;
      if (p <= k) nth += 1;
    }
  }
  return { label, nth, of };
}

/**
 * Reads `text`, an HTML block's line as GitHub writes it out or a line of raw HTML in a paragraph's,
 * with the browser's tokenizer, from the state `owner` holds: GitHub's page is one HTML document, so
 * a comment or a tag left open where an HTML block ends goes on in the browser over what follows it,
 * whatever CommonMark ended. State 0 is text; 1 a comment, closed by `-->` or `--!>`; 2 a bogus
 * comment (`<!`, `<?`, `</` and no letter), closed by `>`; 3 a tag name; 7 before an attribute; 8 an
 * attribute's name; 6 before its value; 4 and 5 a value quoted with `"` or `'`; 9 one unquoted.
 * `<!-->` and `<!--->` close as they open; a tag the tagfilter writes out as text opens nothing - in
 * an HTML block's line, where it weighs every `<` (`filter`); in a span, which it weighs at its first
 * `<` only, the caller weighs that one. `owner.since` is the 1-based line of the `<` that left text,
 * and `owner.sinceAt` that line's text and the `<`'s place in it, which a remedy names (the re-review
 * of 04f91ef, C37c-F3): the whole line's, where `text` is a part of it a carriage return alone ends
 * (`whole`, the line and where `text` starts in it), as the remedy names the line, not the part (the
 * re-review of 4de067e, C37d-F4); back in text, `owner.record` is cleared. `owner.select` is the 1-based line of
 * a `<select>` the browser is in, which drops the tags GitHub writes after it, a table's too, until
 * `</select>`, another `<select>`, an `<input>` or a `<keygen>` closes it (G-5) - or 0. `owner.raw` is the first
 * start tag that opens raw text (`RAW_TEXT`) read in text, `{ line, name, start }`, its 1-based line,
 * its name and the line of the span it is in (`owner.span`, set by the inline scan), or null: what the
 * browser reads after it no check follows (I-F1, I-F2); `owner.sinceSpan` is the span's line when it
 * left text. From the first markup GitHub's markdown rendering may read otherwise (`mdAlike`), `owner.md`
 * reads the line as that rendering does (`feedMarkdown`), and every line its owner reads after it, until
 * both are back in text; a raw-text tag it reads is `owner.raw` too, with `markdown` (the re-review of
 * 934a194, C37-F1). In a table's cell (`owner.cell`, 'head' or 'row', set by the inline scan), `owner.part`
 * is the first tag read in text that changes the table the browser builds (`PART_START`, `partEnd`): `{ line,
 * k, tag }`, its 1-based line, the place of its `<` in `text` and the tag as the browser names it, with
 * `markdown` where only that rendering reads it; a `<table>` the cell opens is `owner.nest`, `{ depth, line, k,
 * tag }`, until the cell's own `</table>` closes it, and the part, with `rows`, once a row or a cell starts in it
 * (`cellTag`; the reader gate's batch 1, 2026-11-09). Each marker's next place is kept, so a line is read in
 * linear time.
 */
function feedHtml(owner, text, line, filter = true, whole = [text, 0]) {
  let { state } = owner;
  let i = 0;
  const leave = (next) => {
    if (state === 0 && next !== 0) { owner.since = line + 1; owner.sinceSpan = owner.span; owner.sinceAt = [whole[0], whole[1] + i]; }
    if (next === 0) owner.record = null;
    state = next;
  };
  let mdAt = owner.md ? 0 : -1;
  // In a cell, the markdown rendering's reading starts from the browser's at the first markup the two may read apart:
  // a `<table>` both read alike before it is open to both (the re-review of b228080, C37f-F7).
  let mdFrom = null;
  const found = new Map();
  const next = (marker, from) => {
    let place = found.get(marker);
    if (place === undefined || (place >= 0 && place < from)) found.set(marker, (place = text.indexOf(marker, from)));
    return place;
  };
  for (; i < text.length; i += 1) {
    if (state === 1) {
      const a = next('-->', i);
      const b = next('--!>', i);
      if (a < 0 && b < 0) break;
      i = a >= 0 && (b < 0 || a < b) ? a + 2 : b + 3;
      leave(0);
    } else if (state === 2) {
      const k = text.indexOf('>', i);
      if (k < 0) break;
      i = k;
      leave(0);
    } else if (state === 0) {
      const k = text.indexOf('<', i);
      if (k < 0) break;
      i = k;
      if (filter && sticky(FILTERED, text, k)) continue;
      const c = text[k + 1] ?? '';
      if (mdAt < 0 && !mdAlike(text, k)) {
        mdAt = k;
        if (owner.cell) mdFrom = { nest: owner.nest ? { ...owner.nest, levels: [...owner.nest.levels] } : null, mode: owner.mode, own: owner.own };
      }
      if (text.startsWith('<!--', k)) {
        if (text[k + 4] === '>') i = k + 4;
        else if (text.startsWith('->', k + 4)) i = k + 5;
        else { leave(1); i = k + 3; }
      } else if (c === '!' || c === '?') {
        leave(2);
        i = k + 1;
      } else if (c === '/') {
        const d = text[k + 2] ?? '';
        if (/[A-Za-z]/.test(d)) {
          const name = tagName(text, k + 2);
          if (name === 'select') owner.select = 0;
          if (owner.cell) cellTag(owner, name, true, line, k);
          if ((owner.cell || owner.past) && name === 'template' && owner.template?.depth) owner.template.depth -= 1;
          // An end tag closes the innermost `<svg>` or `<math>` open of its name (`foreign`), only where both readings name
          // it: `</svg` and a vertical tab is `svg` to the markdown rendering and not to the browser (the fresh-eyes review
          // of 80f74ad, F3), as either reading opens one. And in GitHub's gfm rendering only one whose `>` follows its
          // name: it closed none past a space, a tab or a form feed there, which leaves one open to that rendering alone
          // (`end`, the line; `foreignEnd`; the reader gate's batch 4, rendered on 2026-11-13). No other end tag ends what
          // GitHub hides past a void element the svg holds: an end tag of an element the block opened above the svg was
          // read so, by its name alone, and one that closes nothing holding the void element - the inner `</div>` of
          // `<div><svg><img src="x.png"><div></div>`, a `</p>`, a `</td>` - left tables GitHub hid judged (the re-review
          // of 4b51608, C60-F2). So it is read on the safe side: `<div><svg><img src="x.png"></div>`, shown in both modes
          // (the reader gate's batch 2, W4), is refused. An end tag of an element on top of a stack pops it, by the markdown
          // rendering's name in that rendering and the browser's in the gfm one - an integration point only at an end tag
          // whose `>` follows its name, and a block's end tag through the HTML elements above one of its name in scope
          // (`gfmEndPop`; the re-review of c641676, C79-F2 and F6); and one of an svg or a math closes one only where the
          // stack lets it (`innerEnd`), else nothing (the re-review of 287c45e, C68-F2: LP1, LP5). And the end tag of an
          // element this block opened before the svg or the math it left open closes them all, as both renderings do, where
          // neither stack holds an element inside them and none of that name was opened inside them (`around`, `inside`;
          // the re-review of c641676, C79-F4: K9B2, a README icon's `<svg>` the `</a>` around it closes, shown in both
          // modes; AA1, an `<a>` inside the svg, and AD1, a `<div>` inside it, stay open).
          if (filter && owner.foreign) {
            let f = owner.foreign;
            const md = mdName(text, k + 2);
            if (f.inner.markdown?.kind === 'block' && f.inner.markdown.name === md) f = innerPop(f, 'markdown');
            f = gfmEndPop(f, name, endTight(text, k));
            if (!f.ended && md === name && f.around === name && !f.inside?.has(name) && !f.inner.gfm && !f.inner.markdown) {
              owner.foreign = null;
              leave(3);
              i = k + 2;
              continue;
            }
            const closes = foreignEnd(text, k);
            if (closes) {
              const [named, how] = closes;
              for (const r of how === 'both' ? RENDERINGS : ['markdown']) {
                if (!f?.open[r][named]) continue;
                const next = innerEnd(f, r, named);
                if (!next) {
                  f = stuckAt(f, r, line + 1, named);
                  continue;
                }
                f = foreignLess(next, r, named);
                if (how === 'markdown' && f) f = { ...f, end: { ...f.end, [named]: line + 1 } };
              }
            }
            owner.foreign = f;
          } else if (filter && owner.blockOpen?.stack.length) {
            // An end tag pops the elements this block opened through the innermost of its name, by either name: one read
            // closed that either rendering keeps open only keeps an svg from closing (`around`, C79-F4). The names are
            // counted, so one of an element open nowhere costs a look-up, and each pop one step: a search at each end tag
            // took time in the square of the elements open (the lead's run of C86: 8,000 `</i>` past 8,000 `<b>`).
            const { stack: opens, count } = owner.blockOpen;
            const md = mdName(text, k + 2);
            if (count.get(name) > 0 || count.get(md) > 0) {
              for (;;) {
                const e = opens.pop();
                for (const x of e.name === e.md ? [e.name] : [e.name, e.md]) count.set(x, count.get(x) - 1);
                if (e.name === name || e.name === md || e.md === name || e.md === md) break;
              }
            }
          }
          leave(3);
          i = k + 2;
        } else if (d === '>') i = k + 2;
        else { leave(2); i = k + 1; }
      } else if (/[A-Za-z]/.test(c)) {
        const name = tagName(text, k + 1);
        if (name === 'select') owner.select = owner.select ? 0 : line + 1;
        else if (name === 'input' || name === 'keygen') owner.select = 0;
        if (owner.cell) cellTag(owner, name, false, line, k);
        // A `<template>` in a cell takes the cells, rows and tables GitHub writes after it into that element, up to
        // its end tag (C37f-F3), in the browser's reading: the markdown rendering's reads it as any element.
        if ((owner.cell || owner.past) && name === 'template') {
          if (!owner.template?.depth) owner.template = { line: line + 1, k, depth: 0 };
          owner.template.depth += 1;
        }
        // An `<svg>` or a `<math>` an HTML block opens - inside one open too, counted (`foreign`) - and a void element an
        // HTML block writes while one is open: past one left open where its block ended (the reader gate's batch 2), or
        // past the start tag of one this block opened and has not closed (`same`): GitHub writes nothing it shows after
        // that void element either, in either mode, where the reader waited for a later block (the reader gate's batch
        // 4: `<div><svg>` and `<hr>` in one block hid the table below it) - one by the browser's name in both, one by the
        // markdown rendering's alone in that rendering (`<hr"x">` is `hr` there: the re-review of 287c45e, C68-F2, VM1).
        // Inside one open, a start tag goes on the stacks (`innerStart`). And the first void element an HTML block holds,
        // by either name, is kept for a footnote GitHub writes inside one the body left open (`voidAt`; C68-F2: K9).
        if (filter && !owner.cell) {
          const named = foreignName(text, k + 1);
          const md = mdName(text, k + 1);
          let undo = null;
          // The first void element by the browser's name, which is one by the markdown rendering's too, and the first by
          // the markdown rendering's alone: the footnote carry reads both (the re-review of c641676, C79-F5: K9M, a
          // `<br"x">` before a `<br>`, where the second was never read).
          if (VOID.has(name)) owner.voidAt ??= { line: line + 1, hit: name, markdown: false };
          else if (VOID.has(md)) owner.voidMd ??= { line: line + 1, hit: md, markdown: true };
          if (owner.foreign) {
            const open = { gfm: foreignIn(owner.foreign, 'gfm'), markdown: foreignIn(owner.foreign, 'markdown') };
            [owner.foreign, undo] = innerStart(owner.foreign, open, name, md, text, k, line + 1);
            if (!named && !VOID.has(name)) {
              owner.foreign.inside?.add(name);
              owner.foreign.inside?.add(md);
            }
          } else if (!named && !VOID.has(name) && !VOID.has(md)) {
            // The elements this block opens while no svg or math is open, by both names (`around`, C79-F4).
            const opens = (owner.blockOpen ??= { stack: [], count: new Map() });
            opens.stack.push({ name, md });
            for (const x of md === name ? [name] : [name, md]) opens.count.set(x, (opens.count.get(x) ?? 0) + 1);
          }
          if (named) {
            const outer = !owner.foreign;
            let f = owner.foreign ?? NO_FOREIGN;
            for (const r of RENDERINGS) f = foreignMore(f, r, named, 1, { line: line + 1, said: named });
            // The element this block opened last and has not closed, where both readings name it alike and no raw text is
            // open: the one the svg or the math is in (`around`), whose end tag closes it in both renderings.
            const parent = owner.blockOpen?.stack[owner.blockOpen.stack.length - 1];
            if (outer) f = { ...f, around: parent && parent.name === parent.md && !owner.raw ? parent.name : null, inside: new Set() };
            owner.foreign = { ...f, tag: named, undo };
          } else if (owner.foreign) {
            if (undo.gfm || undo.markdown) owner.foreign = { ...owner.foreign, undo };
            const by = VOID.has(name) ? owner.foreign : VOID.has(md) ? markdownOnly(owner.foreign) : null;
            if (by) owner.foreignHit ??= { record: foreignRecord(by, VOID.has(name) ? name : md), line: line + 1 };
          }
        }
        const raw = owner.raw ? null : sticky(RAW_TEXT, text, k + 1);
        // The browser opens raw text where its own reading of the name (`name`) is the raw-text one; past a
        // vertical tab, a quote mark or `=` after it only GitHub's markdown rendering does, and the words name
        // that rendering (`markdown`): they said "the browser" there (found fixing the re-review of 934a194, C37-F1).
        if (raw) owner.raw = { line: line + 1, name: raw[0].toLowerCase(), start: owner.span, ...(name === raw[0].toLowerCase() ? {} : { markdown: true }) };
        leave(3);
        i = k + 1;
      }
    } else {
      const c = text[i];
      if (c === '>' && state !== 4 && state !== 5) {
        // An `<svg/>` or a `<math/>` closes itself, and leaves no more open than before it (`foreign`): a `/` read past
        // its name, an attribute or a quoted value (state 7); one in an unquoted value is the value's, `<svg x=a/>` stays
        // open (the fresh-eyes review of 80f74ad, F3). One nested in one open leaves that one open (the re-review of
        // 4b51608, C60-F1: T1). So too what its start tag pushed on a stack where a `/` closes it (`undo`).
        if (owner.foreign?.tag || owner.foreign?.undo) {
          const { tag, undo } = owner.foreign;
          let f = owner.foreign;
          if (text[i - 1] === '/' && state === 7) {
            if (tag) for (const r of RENDERINGS) f = f && foreignLess(f, r, tag);
            for (const r of RENDERINGS) if (f && undo?.[r]) f = innerPop(f, r);
          }
          owner.foreign = f && { ...f, tag: '', undo: null };
        }
        leave(0);
      } else state = tagStep(state, c);
    }
  }
  owner.state = state;
  if (mdAt < 0) return;
  const md = (owner.md ??= { state: 0, since: 0, sinceSpan: 0, raw: null, ...mdFrom });
  md.span = owner.span;
  md.cell = owner.cell;
  md.last = owner.last;
  feedMarkdown(md, text, line, filter, mdAt, whole);
  if (md.raw && !owner.raw) owner.raw = { ...md.raw, markdown: true };
  if (md.part) {
    owner.part ??= { ...md.part, markdown: true };
    md.part = null;
  }
  if (!md.state && !state && !md.nest) owner.md = null;
}

// The tags that change the table the browser builds where GitHub writes them as they stand in a cell, as the
// HTML standard's "in cell" insertion mode reads them and as both of GitHub's renderings showed them (the
// reader gate's batch 1, 2026-11-09): a start tag of a table's part ends the cell - `<td>` and `<th>` open
// another, the rest end its row too - and an end tag of the table, of the row, or of the row group the cell is
// in ends them. `<table>` opens a table inside the cell, which takes in the cells and rows after it unless the
// cell's own `</table>` closes it; a row or a cell written inside it is that table's, which the browser builds
// with rows of its own (rendered, 2026-11-10: a reading of GitHub's table that counts every row under it counts
// them too). `</td>` and `</th>` end the cell alone, the row keeping its cells, and the end tag of a group the
// cell is not in is dropped. The cell's own end tag (`</td>` in a row, `</th>` in the header) leaves the browser in
// the row, where a `<table>` ends the table: GitHub then cuts the row and leaves the rest of the table as loose text
// (the re-review of b228080, C37f-F1). Tables do not nest directly: a `<table>` in the table the cell opened closes
// it and opens another, and only a caption holds one, so in `<table><table></table></table>` the last `</table>`
// ends the cell's table (C37f-F2), and `<table><table></table>` stands whole in the cell (C37f-F6).
const PART_START = new Set(['caption', 'col', 'colgroup', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr']);
const partEnd = (name, cell) => name === 'table' || name === 'tr' || name === (cell === 'head' ? 'thead' : 'tbody');
// A tag `reader` (the browser's reading or the markdown rendering's) reads in text in a cell, `end` if an end
// tag: the first that changes the table is its `part`, `{ line, k, tag }`, with `ends` where it ends the table
// there (`ended`, so a `<select>` after it is no cell's: C37f-F4); a `<table>` the cell opens is its `nest` until
// the cell closes it, `{ levels, line, k, tag }` - a level for each table open in it, true where its caption is
// open - and is its part, with `rows`, once a row or a cell starts inside it (a caption, a column or a row group
// alone builds no row). `mode` is where the browser is past the cell's own end tag: 'row', or 'table' past a tag
// that ended the row in the row's last cell (`last`). There a start tag of `td` or `th` adds a cell at the row's
// end, and one of a caption, a column or a row group, `</tbody>` or `</tr>`, ends the row, and the row GitHub writes
// next - the kit's next row, or the one a writer adds - stands in the table as written (the gate's batch 2: both
// modes showed every such page whole with a row appendRow wrote, rendered 2026-11-10); a row, or a cell past such a
// tag, adds a row, and `<table>` or `</table>` ends the table.
function cellTag(reader, name, end, line, k) {
  const ends = () => { reader.ended = true; reader.select = 0; };
  if (reader.part) {
    // Past a part that leaves the table open (`after`: the browser in a cell it added, a caption, or the table, a row or
    // a row group), a `</table>`, or a `<table>` outside a cell or a caption, ends the table there all the same, and a
    // `<select>` after it takes in what follows: `</tr></table>` was read as the `</tr>` alone (the reader gate's batch 3,
    // C37f-F4's residual). A table that nests, in a cell or a caption, waits for its own `</table>` (`depth`); a
    // `<table>` inside one is taken as no deeper, erring to the end.
    const { after } = reader;
    if (!after || reader.ended) return;
    if (name === 'table') {
      if (end && after.depth) after.depth -= 1;
      else if (!end && !after.depth && after.mode !== 'table') after.depth = 1;
      else if (end || !after.depth) {
        // The tag that ends the table is the one a `<select>` after it is named past, with its remedy (`endTag`):
        // escaping the part before it leaves the table ended there all the same.
        reader.endTag = { line: line + 1, k, tag: end ? '</table>' : '<table>' };
        ends();
      }
    } else if (!after.depth) {
      if (!end && (name === 'td' || name === 'th')) after.mode = 'cell';
      else if (!end && name === 'caption') after.mode = 'caption';
      else if (end ? partEnd(name, reader.cell) || name === 'td' || name === 'th' : PART_START.has(name)) after.mode = 'table';
    }
    return;
  }
  const part = (tag, ending = false) => {
    reader.part = { line: line + 1, k, tag, ...(ending ? { ends: true } : {}) };
    if (ending) ends();
    else reader.after = { mode: !end && (name === 'td' || name === 'th') ? 'cell' : !end && name === 'caption' ? 'caption' : 'table', depth: 0 };
  };
  if (reader.nest) {
    const { levels } = reader.nest;
    const top = levels.length - 1;
    if (name === 'table' && end) levels.pop();
    else if (name === 'table') {
      if (levels[top]) levels.push(false);
      else levels[top] = false;
    } else if (name === 'caption') levels[top] = !end;
    else if (!end && (name === 'tr' || name === 'td' || name === 'th')) reader.part = { ...reader.nest, rows: true };
    else if (!end && PART_START.has(name)) levels[top] = false;
    if (!levels.length) reader.nest = null;
    return;
  }
  // The cell's own end tag is its element's: `</td>` in a row and `</th>` in the header, or that of the cell a `<td>` or
  // a `<th>` in the last cell added (`own`). A `<th>` there took its `</th>` as no end, and a `<table>` after it nested,
  // where GitHub ended the table (the fresh-eyes review of 80f74ad, F1); its `</td>` is dropped, no `td` being open.
  if (end && name === (reader.own ?? (reader.cell === 'head' ? 'th' : 'td'))) {
    reader.mode ??= 'row';
    return;
  }
  if (!end && name === 'table') {
    if (reader.mode) part('<table>', true);
    else reader.nest = { levels: [false], line: line + 1, k, tag: '<table>' };
    return;
  }
  if (end ? !partEnd(name, reader.cell) : !PART_START.has(name)) return;
  if (end && name === 'table') return part('</table>', true);
  if (reader.last && reader.cell === 'row' && (end || name !== 'tr') && !((name === 'td' || name === 'th') && reader.mode === 'table')) {
    reader.mode = name === 'td' || name === 'th' ? undefined : 'table';
    if (!end && (name === 'td' || name === 'th')) reader.own = name;
    return;
  }
  part(`<${end ? '/' : ''}${name}>`);
}

// GitHub's markdown rendering (`gh api markdown`'s mode markdown, the API's default) reads the HTML
// GitHub writes as libxml2's HTML parser did before HTML5, and parts from the browser's reading (each
// shape rendered in both modes, 2026-11-08; the re-review of 934a194, C37-F1): a `<?` that starts no
// name, and a `</` that starts no end tag's, it drops and reads what follows as HTML; an end tag it
// ends at its first `>`, quoted or not; a start tag's attribute it takes only from a letter, `_`, `:`
// or `.`, and anything else it skips up to a space or a `>`, quote marks too; a `<!DOCTYPE` it ends
// past a quoted identifier after SYSTEM or PUBLIC, `>` and all. A `<?` before a letter past ASCII
// opens a processing instruction, as one before an ASCII letter does (rendered, 2026-11-08), and which
// characters past ASCII libxml2 takes for letters is its name tables, which no check follows. A `<`
// before anything but a letter, `!`, `?` or `/` is text to it, and a comment ends as in the browser.
// `md.state` is 0 text; 1 a comment; 2 up to the next `>`; 3 a tag's name; 7 before an attribute; 8
// its name; 11 past it; 6 before its value; 4 and 5 a value quoted with `"` or `'`; 9 one unquoted; 10
// what it skips; 12 past a `<?` before a character past ASCII, up to its `>`; 30 to 36 a
// `<!DOCTYPE` - before its name, in it, before SYSTEM or PUBLIC, in the word (`word`, `at`), before an
// identifier, in one (`quote`, `lit`), past the public one - and 39 its rest, to the next `>`. `since`,
// `sinceSpan`, `sinceAt`, `raw` and `whole` are `feedHtml`'s. It reads `text` from `from`, the first
// markup the two may read apart, so `sinceAt` holds the whole line.
const MD_BLANK = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const MD_NAME = (c) => /[A-Za-z0-9._:-]/.test(c);
// The name of the tag that starts at `p`, as GitHub's markdown rendering reads one: its name characters.
const mdName = (text, p) => {
  let e = p;
  while (e < text.length && MD_NAME(text[e])) e += 1;
  return text.slice(p, e).toLowerCase();
};
// The markup both read alike, whole on its line: a start tag of names it takes, each with a value in
// quotes or of characters neither ends early at; an end tag of a name alone; a `<?` or a `</` with no
// `<` before its `>`; a comment, any other `<!` but a `<!DOCTYPE` with a quote mark before its `>`, and a
// `<` before anything but a letter, `!`, `?` or `/`. From any other markup, the line is read both ways.
const MD_TAG = /<[A-Za-z][A-Za-z0-9._:-]*(?:[ \t\n\r]+[A-Za-z_:.][A-Za-z0-9._:-]*(?:[ \t\n\r]*=[ \t\n\r]*(?:"[^"]*"|'[^']*'|[^ \t\n\r\f"'=<>`]+))?)*[ \t\n\r]*\/?>/y;
const MD_END = /<\/[A-Za-z][A-Za-z0-9._:-]*[ \t\n\r]*>/y;
const MD_DROPPED = /<[/?][^<>]*>/y;
const MD_DOCTYPE = /<![^"'>]*>/y;
function mdAlike(text, k) {
  const c = text[k + 1] ?? '';
  const d = text[k + 2] ?? '';
  if (/[A-Za-z]/.test(c)) return sticky(MD_TAG, text, k) !== null;
  if (c === '/') return /[A-Za-z]/.test(d) ? sticky(MD_END, text, k) !== null : /[_:.]/.test(d) || sticky(MD_DROPPED, text, k) !== null;
  if (c === '?') return /[A-Za-z_:]/.test(d) || sticky(MD_DROPPED, text, k) !== null;
  return c !== '!' || !/^doctype$/i.test(text.slice(k + 2, k + 9)) || sticky(MD_DOCTYPE, text, k) !== null;
}
// The states that leave it in a quoted value, which it ends at the next quote mark.
const MD_QUOTED = (state) => state === 4 || state === 5 || state === 35;
function feedMarkdown(md, text, line, filter, from = 0, whole = [text, 0]) {
  let { state } = md;
  let i = from;
  const leave = (next) => {
    if (state === 0 && next !== 0) { md.since = line + 1; md.sinceSpan = md.span; md.sinceAt = [whole[0], whole[1] + i]; }
    state = next;
  };
  const found = new Map();
  const next = (marker, start) => {
    let place = found.get(marker);
    if (place === undefined || (place >= 0 && place < start)) found.set(marker, (place = text.indexOf(marker, start)));
    return place;
  };
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (state === 1) {
      const a = next('-->', i);
      const b = next('--!>', i);
      if (a < 0 && b < 0) break;
      i = a >= 0 && (b < 0 || a < b) ? a + 2 : b + 3;
      leave(0);
    } else if (state === 2 || state === 39) {
      const k = text.indexOf('>', i);
      if (k < 0) break;
      i = k;
      leave(0);
    } else if (state === 12) {
      // Read both ways, the two agree up to a `>` before any `<` that starts markup: a `<` before it is
      // part of the instruction or HTML, so what follows may be read apart, and it is refused as raw
      // text is. A `<` the tagfilter writes out (`filter`), or one before anything but a letter, `!`,
      // `?` or `/`, is text to both (the re-review of 09fba94, C37b-F5). The next `>` and `<` are
      // remembered, so a line of many `<?` is read in linear time (C37b-F3).
      const g = next('>', i);
      let l = next('<', i);
      while (l >= 0 && (g < 0 || l < g) && ((filter && sticky(FILTERED, text, l)) || !/[A-Za-z!?/]/.test(text[l + 1] ?? ''))) l = next('<', l + 1);
      if (l >= 0 && (g < 0 || l < g)) {
        md.raw ??= { line: md.since, name: '?', start: md.sinceSpan, pi: true };
        state = 0;
        i = l - 1;
      } else if (g < 0) break;
      else { i = g; state = 0; }
    } else if (MD_QUOTED(state)) {
      const k = text.indexOf(state === 4 ? '"' : state === 5 ? "'" : md.quote, i);
      if (k < 0) break;
      i = k;
      state = state !== 35 ? 7 : md.lit === 'public' ? 36 : 39;
    } else if (state === 0) {
      const k = text.indexOf('<', i);
      if (k < 0) break;
      i = k;
      if (filter && sticky(FILTERED, text, k)) continue;
      const d = text[k + 1] ?? '';
      if (text.startsWith('<!--', k)) {
        if (text[k + 4] === '>') i = k + 4;
        else if (text.startsWith('->', k + 4)) i = k + 5;
        else { leave(1); i = k + 3; }
      } else if (d === '!') {
        const doctype = /^doctype$/i.test(text.slice(k + 2, k + 9));
        leave(doctype ? 30 : 2);
        i = doctype ? k + 8 : k + 1;
      } else if (d === '?' || d === '/') {
        // A `<?` before a name opens a processing instruction, a `</` before one an end tag, each to the
        // next `>`; before anything else either is dropped. A `<?` before a character past ASCII opens
        // one where libxml2 takes that character for a letter, which no check follows (12).
        const e = text[k + 2] ?? '';
        if ((d === '?' ? /[A-Za-z_:]/ : /[A-Za-z_:.]/).test(e)) {
          if (d === '/' && md.cell) cellTag(md, mdName(text, k + 2), true, line, k);
          leave(2);
          i = k + 2;
        } else if (d === '?' && e.charCodeAt(0) > 0x7f) { leave(12); i = k + 1; }
        else i = k + 1;
      } else if (/[A-Za-z]/.test(d)) {
        // A table's part in a cell, its name read as this rendering reads one (`feedHtml`'s `part`).
        if (md.cell) cellTag(md, mdName(text, k + 1), false, line, k);
        const raw = md.raw ? null : sticky(RAW_TEXT, text, k + 1);
        if (raw) md.raw = { line: line + 1, name: raw[0].toLowerCase(), start: md.span };
        leave(3);
        i = k + 1;
      }
    } else if (state >= 30) {
      const up = c.toUpperCase();
      if (state === 30 || state === 31) {
        if (state === 30 && MD_BLANK(c)) continue;
        if (/[A-Za-z_:]/.test(c) || (state === 31 && MD_NAME(c)) || c.charCodeAt(0) > 0x7f) state = 31;
        else { state = 32; i -= 1; }
      } else if (state === 32) {
        if (up === 'S' || up === 'P') { md.word = up === 'S' ? 'SYSTEM' : 'PUBLIC'; md.at = 1; state = 33; }
        else if (!MD_BLANK(c)) { state = 39; i -= 1; }
      } else if (state === 33) {
        if (up !== md.word[md.at]) { state = 39; i -= 1; }
        else if ((md.at += 1) === 6) { md.lit = md.word === 'PUBLIC' ? 'public' : 'system'; state = 34; }
      } else if (c === '"' || c === "'") {
        md.quote = c;
        if (state === 36) md.lit = 'system';
        state = 35;
      } else if (!MD_BLANK(c)) { state = 39; i -= 1; }
    } else if (state === 3) {
      if (!MD_NAME(c)) { state = 7; i -= 1; }
    } else if (state === 7) {
      if (c === '>') leave(0);
      else if (!MD_BLANK(c)) state = /[A-Za-z_:.]/.test(c) ? 8 : 10;
    } else if (state === 8 || state === 11) {
      if (c === '=') state = 6;
      else if (MD_BLANK(c)) state = 11;
      else if (state === 11 || !MD_NAME(c)) { state = 7; i -= 1; }
    } else if (state === 6) {
      if (c === '"') state = 4;
      else if (c === "'") state = 5;
      else if (c === '>') leave(0);
      else if (!MD_BLANK(c)) state = 9;
    } else if (c === '>') leave(0);
    else if (MD_BLANK(c)) state = 7;
  }
  md.state = state;
}

/**
 * Which lines of a document GitHub shows as code or hides, and which headers it makes a table of,
 * read in one pass. The header search and the stray-row scan ask the same answer, so a table is
 * judged by one rule wherever it stands (independent audit 2026-11-04, F01).
 *
 * It follows cmark-gfm's block parser (blocks.c, table.c) line by line, as GitHub reads the file:
 * a line ends at LF, CR LF or a carriage return alone; a byte-order mark at the start of the file
 * is not the first line's content; block quotes, list items and footnote definitions hold the
 * lines that reach their column, each measured from its parent's, and a paragraph runs on lazily
 * below them; a fence, an indented code block or an HTML block takes the lines GitHub gives it.
 * Shortcuts of its own hid every table below an indented example (review of #441, 2026-11-06),
 * then missed a block at an item's column below a lazy line, a footnote definition, a lone CR and
 * a header GitHub makes no table of (re-review, 2026-11-07, F-A to F-E and N1). What it does not
 * follow, and which way each departure errs, is named in ADR-0203, decision 6.
 *
 * An HTML block's lines are read with the browser's tokenizer (`feedHtml`), one for the body and one
 * for each footnote definition, which GitHub writes below the body in its own place: a comment or a
 * tag one leaves open where its block ends hides what that owner reads after it. GitHub writes the
 * other blocks there as HTML the kit does not read, and may close it earlier (`doubtOf`). The
 * footnote references are read once every link reference definition is known (`refmap`).
 *
 * Returns `{ at, open, heads, rowOf, wasRowOf, firstRowOf, segs, endWhy, note, tables, uncertain, doubtOf, endUnsure }`,
 * `at`, `heads`, `rowOf`, `wasRowOf`, `firstRowOf`, `segs`, `endWhy` and `note` indexed by the 0-based line:
 * - `at[i]` the record of the block that hides line i - `kind` 'fence', 'indented', 'comment',
 *   'tag', 'html' (with its `type`) or 'footnote' (a definition nothing refers to, or one that
 *   `repeats` the label of the one GitHub keeps, its 1-based line), and the 1-based `line` that
 *   opened it - or null. Lines of one block share its record. A comment reopened by a `<!--` after
 *   the `-->` that ended its HTML block carries `reopened`, the 1-based line of that `-->`. A tag
 *   carries `first`, the 0-based line of the paragraph GitHub writes first after it, or -1 for any
 *   other block or a container's end; a comment, `closer`, the 0-based line of the first line it
 *   hides with a `-->` past a `<` (`lt`, a `<` on an earlier one). A comment or a tag the body leaves
 *   open hides the footnotes too, which GitHub shows below the body; one a footnote definition
 *   leaves open - cut off or never closed - carries `footnote`, the 1-based line of that
 *   definition, and hides the rest of it and the definitions GitHub shows after it.
 * - `open` the record of a block the body ends inside, which takes in whatever is written at the
 *   end of the file: a fence, an HTML block of type 1 or 3 to 5 (`<pre>`, `<script>`, `<style>`,
 *   `<textarea>`, `<?`, `<!X`, `<![CDATA[`), a comment or a tag left open, a reopened comment, or a
 *   comment cut off where the block holding it ends (`runaway`, the 1-based line of the cut), which
 *   GitHub leaves open to the end of the file.
 * - `heads[i]` true if GitHub makes a table of the header at line i, else why not (`{ why }`, and
 *   `under`, the container a lazy line stood below).
 * - `rowOf[i]` the 0-based header line of the table line i is a row of, else -1; `wasRowOf[i]` that of the
 *   table the last part of line i that is a row is a row of, a line a carriage return alone parts included, else -1;
 *   `firstRowOf[i]` that of the table its first part is a row of, else -1 - the one table above the line a part of it
 *   can be a row of (the re-review of 287c45e, C68-F3).
 * - `segs[i]` how many lines GitHub reads in line i; `endWhy[i]` why a table ended at line i.
 * - `note[i]` the record of the innermost footnote definition holding line i that something refers
 *   to, with `order`, its place among the footnotes GitHub shows below the body - or null.
 * - `tables` every table GitHub makes, in file order: `line`, the 0-based line of its header;
 *   `gline`, the 1-based line of it as GitHub counts them, a carriage return alone ending one too;
 *   `text`, the header as GitHub read it, past the markers of the blocks holding it; `cr`,
 *   whether a carriage return alone ends a line in its header or delimiter row; `rows`, how
 *   many lines GitHub reads as its rows below the delimiter row (F01's second-table residual); and
 *   `leads`, the text of the first cell of each.
 * - `uncertain` the first footnote reference whose label holds an entity name the kit cannot decode
 *   (`ENTITY`) - its 1-based `line`, the `ref` as written and the entity's `name` - or null.
 * - `doubtOf(i)` for a line i that a tag or a comment hides, `{ record, closer }` if GitHub may show
 *   it - a tag unless line i is the paragraph GitHub writes first after it (`first`); a comment once
 *   a `-->` GitHub writes after its start and before line i may close it: its `closer`, or, for a
 *   line i in a footnote, a `-->` in a footnote (`sooner`) - else null. `closer` is the 0-based line
 *   of that `-->`, -1 for a tag. Before all that, for a line i shown, or hidden by a tag or a comment,
 *   after an HTML block that starts where GitHub may already have closed what an earlier one left open
 *   (`record`), and that the browser, reading it from text, leaves otherwise than the kit - later in
 *   its owner, or in a footnote GitHub shows after it - `{ record, closer: -1, after }`, `after` the
 *   block's 1-based line. So too after raw HTML GitHub writes as it stands in a paragraph, a heading
 *   or a cell that leaves the browser in a comment or a quoted value (`why` 'inline'), a `<select>`
 *   left open where its block ends (`why` 'select'), or a start tag GitHub writes as it stands that
 *   opens raw text, there or in an HTML block (`why` 'raw'), and in the table that cell is in:
 *   `record` is then `{ kind, line, inline }`, `{ kind: 'tag', line, select }` or `{ kind: 'tag', line,
 *   raw, inline }` (`raw` the tag's name, `inline` unless in a block), and `after` its line (G-1, G-5;
 *   the fresh-eyes review of #441 and #442, I-F1 and I-F2). So too where GitHub's markdown rendering,
 *   read beside the browser (`feedMarkdown`), opens raw text, or is left in a tag, a quoted value or a
 *   comment where the browser is in another state, in a span or where an HTML block ends (`why` 'raw'
 *   or 'inline', with `markdown` and, for a value, `quoted`; the re-review of 934a194, C37-F1, and of
 *   09fba94, C37b-F1) - but for a tag beside the browser's tag or quoted value, read on - or where an
 *   HTML block leaves the browser in one and that rendering in text (`apart`, C37b-F2), or holds a `<?`
 *   before a character past ASCII with a `<` before its `>` (`why` 'raw', with `pi`); such a block's
 *   record carries `sinceAt`, its line and where in it the markup whose `<` its remedy names starts (the
 *   re-review of 04f91ef, C37c-F3), counted only when the words are made (of c8ff62d, C37e-F2).
 *   So too past a text that a tag or a comment an HTML block left open hides, as GitHub may close it
 *   before the text: its raw HTML is read from where it may (the inline scan's `threads`), under the
 *   record that hid it where the pass read it, whatever its line's `at` names (C37c-F2), and a text
 *   holding raw HTML past a quoted value is refused (`why` 'value', the tag's own `record`; C37b-F2).
 *   And past the text of a paragraph on the next line of a list item a block ended in at its marker with
 *   a tag left open - or the first past footnote definitions or link reference definitions alone, which
 *   GitHub writes as nothing there (C37d-F1) - which GitHub writes with no tag before it where the list is
 *   tight, so the tag reads it - not a heading or a table the paragraph turns out, nor link reference
 *   definitions alone (`why` 'tight', the tag's `record`, `after` the text's first line; C37c-F1; a bogus
 *   comment's record carries `bogus` and its `sinceAt`, C37d-F6). An inline record carries
 *   `start`, the line of its span's first `<` (C37-F2), and `glued` where a bare link GitHub makes runs
 *   into a span that starts on that line (`gluedOnLine`), whose remedy is not the escape alone: 'scheme',
 *   'www' or 'both', where GitHub makes that link, which the remedy's backslash goes by (the re-review of
 *   90d6b4e, C41-F4). And in the
 *   table whose cell holds, in text either reading reads as HTML, a tag that changes the table the browser
 *   builds (`cellTag`; `why` 'part', the record `{ kind: 'tag', line, inline, part, rows?, markdown?,
 *   sinceAt }`, `part` the tag as the browser names it, `sinceAt` its place on the line; the reader gate's
 *   first batch of random pages).
 * - `endUnsure` the first of those that leaves the body in doubt, `{ record, line, why }`, so the end
 *   of the file and a table written there too - or null.
 * - `defs` the 0-based lines of the link reference definitions, which GitHub writes as nothing.
 */
export function hiddenLines(lines) {
  const n = lines.length;
  const at = new Array(n).fill(null);
  const note = new Array(n).fill(null);
  const rowOf = new Array(n).fill(-1);
  const wasRowOf = new Array(n).fill(-1);
  const firstRowOf = new Array(n).fill(-1);
  const segs = new Array(n).fill(0);
  const endWhy = new Array(n).fill(null);
  const outcome = new Array(n).fill(null);
  // The lines read after an HTML block the browser may read otherwise than the kit (`alt`): what it
  // leaves open there, no check can judge (`doubtOf`).
  const unsure = new Array(n).fill(null);
  // Containers, outermost first: { type: 'quote' }, { type: 'item', need, held } and
  // { type: 'footnote', label, record }. A line with nothing on it ends the quotes and the items
  // that hold nothing yet; past its spaces, the footnotes too. Their indexes are kept so that such
  // a line is read without walking every container (F-E).
  const stack = [];
  const stopsEmpty = [];
  const stopsZero = [];
  const definitions = [];
  // The footnote labels something refers to, in the order GitHub first meets them; the labels of the
  // link reference definitions, which GitHub knows in the whole file before it reads any text; and
  // the texts it reads then, each with the line every one of its lines stands at (`closePara`).
  const refs = new Set();
  const refmap = new Set();
  const defs = new Set();
  const pending = [];
  let tip = null;
  let open = null;
  let tail = null;
  // The footnote definitions open, outermost first; the comments and tags they leave open, cut off or
  // never closed (`{ record, owner, from }`); and the tables GitHub makes (`{ line, gline, text, cr }`).
  const footnotes = [];
  const events = [];
  const tables = [];
  // The browser's tokenizer state over the raw HTML GitHub writes out (`feedHtml`), one for the body
  // and one for each footnote definition, which GitHub writes below the body, each in its own place:
  // `state`, `since` (the 1-based line it left text at) and, once the HTML block it was left open in
  // has ended, `record`, which hides what follows. The innermost definition open owns the line. Over
  // an HTML block that starts where the browser may already be out of what an earlier one left open,
  // `alt` reads it from text as well (`left`, that record; `line`, the block's 1-based line); where
  // the two readings end it apart, `unsure` names them for every line the owner reads after it.
  // `leftOpen` holds, for each record, whose texts it hides and whether a quoted value is left open.
  const body = { state: 0, since: 0, record: null };
  const owners = new Map();
  const leftOpen = new Map();
  const innermost = () => {
    const record = footnotes[footnotes.length - 1];
    if (!record) return body;
    if (!owners.has(record)) owners.set(record, { state: 0, since: 0, record: null });
    return owners.get(record);
  };
  // The first block GitHub writes after an HTML block left a tag open, in the same owner: the 0-based
  // line of a paragraph, or -1 for any other block or a container's end. Only a table there is surely
  // in the tag; the browser ends it at the first `>` or quote mark GitHub writes (`doubtOf`).
  const wrote = (owner, value) => {
    const r = owner?.record;
    if (r?.kind === 'tag' && r.first === undefined) r.first = value;
  };
  // An HTML block ends - at its end marker, where its container or a blank line ends it, or at the end
  // of the file - and what the browser is left inside goes on: a comment or a tag it opened, or the
  // one it was opened in, kept. A comment a `<!--` reopened after the `-->` that ended a block of type
  // 2 carries `reopened`, the 1-based line of that `-->`; one opened on the block's first line of type
  // 2 is the block's own record. Where its reading from text (`alt`) or the kit's leaves the browser
  // in a comment or a tag, the two may disagree on what follows: the owner is `unsure` from here on.
  const endHtml = (how) => {
    const owner = innermost();
    // A `<select>` left open drops the tables GitHub writes after it until something closes it, which
    // no check follows (G-5).
    if (owner.select) {
      owner.unsure ??= { record: { kind: 'tag', line: owner.select, select: true }, line: owner.select, why: 'select' };
      owner.select = 0;
    }
    // So does a start tag GitHub writes as it stands that opens raw text, which takes in what GitHub
    // writes after it up to an end tag of its name written so, which no check follows (I-F2).
    if (owner.raw) {
      const { line: at, name, markdown, pi } = owner.raw;
      owner.unsure ??= { record: { kind: 'tag', line: at, raw: name, ...(markdown ? { markdown } : {}), ...(pi ? { pi } : {}) }, line: at, why: 'raw' };
      owner.raw = null;
    }
    // So does a void element an HTML block holds, once an earlier block, a paragraph or a heading left an `<svg>` or a
    // `<math>` open: GitHub writes nothing more after it, in either mode (`foreign`; the reader gate's batch 2). So does
    // one past an `<svg>` or a `<math>` this block opened and has not closed (`same`; the reader gate's batch 4); one this
    // block opens and leaves open with no void element after it waits for the next. The block read from text as well
    // (`alt`) - where what GitHub wrote since may have closed what an earlier block left open, as the `</li>` it writes past
    // a list item's `<?x` does - opens one, or reads a void element past one, as the browser then does: either reading's
    // is kept (the reader gate's batch 3), and of the elements open, the greater count of each, and the deeper stack, with a
    // `split` on it where the two stacks differ, which nothing closes past (`foreignSplit`; the re-review of c641676, C79-F5:
    // the deeper stack alone was the one that blocked less, X1). Each reading's first void element by each name is kept.
    if (owner.alt?.foreignHit) owner.foreignHit ??= owner.alt.foreignHit;
    if (owner.alt?.voidAt && !(owner.voidAt?.line <= owner.alt.voidAt.line)) owner.voidAt = owner.alt.voidAt;
    if (owner.alt?.voidMd && !(owner.voidMd?.line <= owner.alt.voidMd.line)) owner.voidMd = owner.alt.voidMd;
    owner.foreign = foreignSplit(owner.foreign, owner.alt?.foreign ?? null, tip.record.line, owner.alt?.left?.line ?? tip.record.line);
    if (owner.foreignHit) {
      owner.unsure ??= { ...owner.foreignHit, why: 'foreign' };
      owner.foreignHit = null;
    }
    if (owner.foreign) owner.foreign = { ...owner.foreign, ended: true };
    // So does an HTML block that leaves GitHub's markdown rendering and the browser in different states:
    // what GitHub writes after it - a `>`, a quote mark, a `-->`, a paragraph's raw HTML - ends what one
    // is left in and not the other's, or is read by one in text and hidden from the other, which no
    // check follows. Markdown mode left in a tag, a quoted value or a comment is named so (the re-review
    // of 934a194, C37-F1), wherever the browser is; the browser left in one where markdown mode is back
    // in text, in the browser's words (`apart`; the re-review of 09fba94, C37b-F1 and F2). The remedy
    // names the markup whose `<` left text, and which of its kind on the line (the re-review of 04f91ef,
    // C37c-F3): the record keeps where it starts (`sinceAt`), and the markup is counted over the line only
    // when the words are made - counted here, at every block end, one line of many blocks a carriage
    // return alone parts took time in the square of its length (the re-review of c8ff62d, C37e-F2). But
    // markdown mode in a tag beside the browser in a tag or a quoted value reads on
    // as the owner's record has it: the `>` of a tag GitHub writes after the block ends both tags, so
    // what GitHub writes next is read from text past a tag, and refused where it holds raw HTML past a
    // quoted value (the inline scan's `threads`), and the next HTML block is read on by both and from
    // text as well - unless GitHub writes a text first, with no tag before it (`tight` below).
    const { md, alt } = owner;
    const mdTag = md && md.state > 1 && md.state !== 12 && !MD_QUOTED(md.state);
    if (md && md.state !== owner.state && !(mdTag && owner.state > 1)) {
      owner.unsure ??= md.state
        ? { record: { kind: md.state === 1 ? 'comment' : 'tag', line: md.since, inline: false, markdown: true, quoted: MD_QUOTED(md.state), ...(md.state === 12 ? { pi: true } : {}), sinceAt: md.sinceAt }, line: md.since, why: 'inline' }
        : { record: { kind: owner.state === 1 ? 'comment' : 'tag', line: owner.since, inline: false, apart: true, quoted: owner.state === 4 || owner.state === 5, sinceAt: owner.sinceAt }, line: owner.since, why: 'inline' };
      owner.md = null;
    }
    if (alt) {
      owner.alt = null;
      if (alt.state || owner.state || alt.select || alt.raw || alt.md) owner.unsure ??= { record: alt.left, line: alt.line };
    }
    if (owner.state === 0) owner.record = null;
    else if (owner.since >= tip.record.line || !owner.record) {
      if (owner.state !== 1) owner.record = { kind: 'tag', line: owner.since };
      else if (tip.htmlType === 2 && how === 'marker') owner.record = { kind: 'comment', line: tip.record.line, reopened: line + 1 };
      else if (tip.htmlType === 2 && owner.since === tip.record.line) owner.record = tip.record;
      else owner.record = { kind: 'comment', line: owner.since };
    }
    // The texts the record hides GitHub may write after it is closed, and the inline scan reads them
    // (`threads`): whose they are, and whether the browser was left in a quoted value (C37b-F2).
    if (owner.record) {
      const left = leftOpen.get(owner.record) ?? { key: footnotes[footnotes.length - 1] ?? null, quoted: false };
      left.quoted ||= owner.state === 4 || owner.state === 5;
      leftOpen.set(owner.record, left);
    }
    // A block that ends at its marker in a list item, with the browser in a tag or a bogus comment, or
    // markdown mode in a tag: where the list is tight, cmark-gfm writes the paragraph it writes next in the
    // item with no `<p>` before it (html.c), so the tag reads that paragraph's own text, and an `a='` there
    // opens a value no later quote mark may close; a bogus comment ends at the first `>` GitHub writes after
    // it - not a `>` typed in the text, which GitHub writes as `&gt;` (the re-review of c8ff62d, C37e-F3) -
    // and the browser reads what follows as HTML (`bogus`, words of its own, and where its markup starts,
    // `sinceAt`; the re-review of 4de067e, C37d-F6). GitHub hid the tables after it in both modes, past a
    // later block that brought both readings back to text (the re-review of 04f91ef, C37c-F1). Whether the
    // list is tight depends on all of it, which no check follows, so the text of such a paragraph leaves
    // the owner `unsure` - not a heading or a table it turns out, each written after its own tag. That
    // paragraph is the item's next block, or the first after footnote definitions or link reference
    // definitions alone, which GitHub writes as nothing there (`seg`, carried past them by `popTo` and
    // `closePara`; C37d-F1). A quoted value or a comment takes the text in with or without the `<p>`.
    const top = stack[stack.length - 1];
    const tagged = owner.state > 1 && owner.state !== 4 && owner.state !== 5;
    owner.tight = how === 'marker' && top?.type === 'item' && (tagged || mdTag)
      ? { item: top, seg: gseg, record: !tagged ? { kind: 'tag', line: md.since, markdown: true }
        : owner.state === 2 ? { ...owner.record, bogus: true, sinceAt: owner.sinceAt } : owner.record }
      : null;
  };
  let line = 0;
  let prevLine = 0;
  // The part of the line a carriage return alone ends that is being read, where it starts in the line
  // (`segAt`), and its place among all the lines GitHub reads; whether it holds a text GitHub writes - a
  // paragraph's line, a heading, a table's row - whose raw HTML it writes as it stands (`textSeg`); and the
  // footnote definition whose last line it was, where the blank line was the definition's own (`blankDef`).
  // cmark-gfm marks the innermost open block a blank line reaches, and clears the mark of every block holding
  // it (blocks.c, `add_text_to_container`); a list item's block that is not its last makes the list loose
  // only where it is marked, or a list or an item it ends in is. A fence, an indented code block and an HTML
  // block of type 1 to 5 take a blank line, and so do a thematic break and a list, which match any line
  // (`check_open_blocks`) - a list whose last item is empty, which takes none - so a definition one of those
  // ends in is never marked, and the list stays tight however many blank lines follow (`taker`, set on the
  // definition while a break or a list is its last block; the re-review of c8ff62d, C37e-F1, each rendered).
  let seg = -1;
  let segAt = 0;
  let gseg = 0;
  let textSeg = false;
  let blankDef = null;
  // The line being read: cmark's offset, column, partly consumed tab, first non-space and indent.
  let s = '';
  let offset = 0;
  let column = 0;
  let pct = false;
  let fns = 0;
  let fnsc = 0;
  let indent = 0;
  let blank = false;

  const findNonspace = () => {
    let toTab = 4 - (column % 4);
    if (fns <= offset) {
      fns = offset;
      fnsc = column;
      for (;;) {
        if (s[fns] === ' ') { fns += 1; fnsc += 1; toTab -= 1; if (toTab === 0) toTab = 4; }
        else if (s[fns] === '\t') { fns += 1; fnsc += toTab; toTab = 4; }
        else break;
      }
    }
    indent = fnsc - column;
    blank = s[fns] === '\n';
  };
  const advance = (count, columns) => {
    while (count > 0 && offset < s.length) {
      if (s[offset] === '\t') {
        const toTab = 4 - (column % 4);
        if (columns) {
          pct = toTab > count;
          const step = Math.min(count, toTab);
          column += step;
          offset += pct ? 0 : 1;
          count -= step;
        } else {
          pct = false; column += toTab; offset += 1; count -= 1;
        }
      } else {
        pct = false; offset += 1; column += 1; count -= 1;
      }
    }
  };
  const hide = (record) => { at[line] ??= record; };
  // A container's child: an item that held nothing no longer ends at a line with nothing on it, and a
  // footnote definition's last block is no longer a thematic break or a list (`taker`, set by the caller).
  const hold = () => {
    const top = stack[stack.length - 1];
    if (top?.type === 'footnote') top.taker = false;
    if (top?.type === 'item' && !top.held) {
      top.held = true;
      stopsEmpty.pop();
      stopsZero.pop();
    }
  };
  const push = (container) => {
    hold();
    const parent = stack[stack.length - 1];
    if (container.type === 'item' && parent?.type === 'footnote') parent.taker = true;
    if (container.type !== 'footnote') stopsEmpty.push(stack.length);
    else footnotes.push(container.record);
    stopsZero.push(stack.length);
    stack.push(container);
  };
  let ended = 0;
  const popTo = (m) => {
    while (stack.length > m) {
      const gone = stack.pop();
      // What GitHub writes at a container's end - `</li>`, `</blockquote>`, a footnote's back link -
      // ends a tag.
      if (gone.type !== 'footnote') { wrote(innermost(), -1); continue; }
      wrote(owners.get(gone.record), -1);
      Object.assign(gone.record, { to: prevLine, ended: ended++ });
      footnotes.pop();
      // GitHub writes a footnote definition below the body, or not at all, so the paragraph after it in a list
      // item is still the first block GitHub writes there after an HTML block that left a tag open (`tight`) -
      // unless the blank line it ended at was its own, which makes the list loose (the re-review of 4de067e,
      // C37d-F1), not a thematic break's or a list's it ends in (`blankDef`; of c8ff62d, C37e-F1).
      const outer = footnotes[footnotes.length - 1];
      const tight = (outer ? owners.get(outer) : body)?.tight;
      if (tight?.seg === gone.seg - 1 && tight.item === stack[stack.length - 1] && blankDef !== gone) tight.seg = gseg - 1;
      // A comment or a tag the definition left open hides what GitHub shows after it there.
      const owner = owners.get(gone.record);
      if (owner?.state) {
        const record = owner.record ?? { kind: owner.state === 1 ? 'comment' : 'tag', line: owner.since };
        events.push({ record, owner: gone.record, from: owner.since - 1 });
      }
    }
    while (stopsEmpty.length && stopsEmpty[stopsEmpty.length - 1] >= m) stopsEmpty.pop();
    while (stopsZero.length && stopsZero[stopsZero.length - 1] >= m) stopsZero.pop();
  };
  // What hides a text GitHub writes, taken where the text is read: the record its owner is left in, or
  // null where the owner is in text (`hider`). A line's `at` names one record, and a carriage return alone
  // can put a text on the line of a block's own, which then named it: the inline scan skipped the text,
  // and a `<title>` in its raw HTML hid the tables after it (the re-review of 04f91ef, C37c-F2). And the
  // footnote definition holding it, or null in the body (`foot`): a line's `note`, and its `at` once the
  // footnotes' order is known, name the definition a line holds, and a text a carriage return alone puts
  // beside one was read as that definition's, or not at all (the re-review of 4de067e, C37d-F2).
  const heldNow = () => {
    const owner = innermost();
    return { hider: owner.state && owner.record ? owner.record : null, foot: footnotes[footnotes.length - 1] ?? null };
  };
  // A paragraph ends: the link reference definitions it opens with go to `refmap`, and the rest of its
  // text, if any is left, to `pending`, read by `footnoteRefs` once every definition is known. The scan
  // it replaces read each `[^label]` where it stood and knew no link (re-review of dde656a). What is left
  // of a paragraph GitHub may write with no tag before it (`tip.tight`) leaves its owner `unsure` from
  // there, unless it is a heading's (`heading`), which GitHub writes after its own tag (C37c-F1).
  const tightText = (at) => { innermost().unsure ??= { record: tip.tight, line: at + 1, why: 'tight' }; };
  // Where a paragraph or a heading stands (`closesForeign`): the containers GitHub writes around it, and the names of the
  // start tags its owner's raw HTML read before it (`seen`, by both readings, never cleared; the re-review of c641676,
  // C79-F1 and F3).
  const whereNow = () => {
    const around = new Set();
    let note = false;
    for (const c of stack) {
      if (c.type === 'quote') around.add('blockquote');
      else if (c.type === 'item') for (const n of ['li', 'ul', 'ol']) around.add(n);
      else if (c.type === 'footnote') note = true;
    }
    return { around, item: stack[stack.length - 1]?.type === 'item', note, seen: innermost().seen ?? NO_WHERE.seen };
  };
  const sawTags = (owner, text) => {
    for (let k = text.indexOf('<'); k >= 0; k = text.indexOf('<', k + 1)) {
      if (!/[A-Za-z]/.test(text[k + 1] ?? '')) continue;
      const seen = (owner.seen ??= new Set());
      const kept = text.slice(k + 1, k + 1 + NAME_KEPT);
      seen.add(tagName(kept, 0));
      seen.add(mdName(kept, 0));
    }
  };
  const closePara = (heading = false) => {
    const { labels, used } = parseRefDefs(tip.texts);
    for (const label of labels) refmap.add(label);
    for (const k of tip.lines.slice(0, used)) defs.add(k);
    if (used < tip.texts.length) {
      pending.push({ text: tip.texts.slice(used).join('\n'), lines: tip.lines.slice(used), ...heldNow() });
      // Its `</svg>` closes what an earlier HTML block left open, past what the paragraph opened itself, in either
      // rendering or in the markdown rendering alone, and what it opens it may leave open (`closesForeign`; a heading's
      // too, `heading` its level: the re-review of 287c45e, C68-F4).
      const owner = innermost();
      const last = pending[pending.length - 1];
      if (!owner.state && (owner.foreign || FOREIGN_START.test(last.text))) owner.foreign = closesForeign(last.text, owner.foreign, refmap, last.lines, heading || 0, whereNow());
      sawTags(owner, last.text);
      if (tip.tight && !heading) tightText(tip.lines[used]);
    } else if (tip.tight && !heading) {
      // Link reference definitions alone, which GitHub writes as nothing: the next block in the item is still
      // the first it writes after the HTML block - past a blank line here too, which cmark-gfm marks on this
      // paragraph and then drops with it (blocks.c), so the list stays tight (the re-review of 4de067e,
      // C37d-F1; rendered, 2026-11-09).
      const { tight } = innermost();
      if (tight) tight.seg = blank ? gseg : tip.lastSeg;
    }
    return used < tip.texts.length;
  };
  const closeTip = (why) => {
    if (tip?.type === 'table' && endWhy[line] === null) endWhy[line] = why;
    if (tip?.type === 'para') closePara();
    if (tip?.type === 'html') endHtml('close');
    tip = null;
  };
  // A paragraph's line: its text and, where the text starts in the line, `at` (a header's cells name it).
  const addPara = (text, at) => {
    tip.last = text;
    tip.lastAt = at;
    tip.lastLine = line;
    tip.lastSeg = gseg;
    tip.lastLazy = null;
    tip.texts.push(text);
    tip.lines.push(line);
    textSeg = true;
    if (!tip.overflow && text.length >= 65_536) tip.overflow = rowCells(text) >= 65_536;
  };
  // How many containers the line continues (check_open_blocks). Once nothing but the line end is
  // left, the rest is known without a walk: past held items, up to a quote, an item that holds
  // nothing, or - unless the line is empty - a footnote definition.
  const walk = () => {
    const empty = s === '\n';
    let m = 0;
    while (m < stack.length) {
      findNonspace();
      if (blank && indent === 0) {
        const stops = empty ? stopsEmpty : stopsZero;
        let lo = 0;
        let hi = stops.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (stops[mid] < m) lo = mid + 1;
          else hi = mid;
        }
        return lo < stops.length ? stops[lo] : stack.length;
      }
      const container = stack[m];
      if (container.type === 'quote') {
        if (indent > 3 || s[fns] !== '>') break;
        advance(indent + 1, true);
        if (s[offset] === ' ' || s[offset] === '\t') advance(1, true);
      } else if (container.type === 'item') {
        if (indent >= container.need) advance(container.need, true);
        else if (blank && container.held) advance(fns - offset, false);
        else break;
      } else if (indent >= 4) {
        advance(4, true);
      } else if (!empty) {
        break;
      }
      m += 1;
    }
    return m;
  };
  // A header over a delimiter row (try_opening_table_header): a delimiter row GitHub does not read
  // leaves the paragraph as it is; one of another width, or an earlier one in the same paragraph,
  // rules it out for good. The header is the paragraph's last line, as GitHub took it in.
  const tableHeader = () => {
    if (tip.visited) return { why: 'visited' };
    const delimiter = delimiterCells(s.slice(fns, -1));
    if (delimiter === 0 || delimiter >= 65_536) return { why: 'separator' };
    const header = tip.overflow ? 65_536 : rowCells(tip.last);
    if (header !== delimiter) {
      tip.visited = true;
      // Where the names the kit reads are as many as the delimiter row's cells, a character JavaScript's trim drops at the
      // header's edge made GitHub's count (`edgeSpace`): the words name it, and the remedy removes it - "give the delimiter
      // row one cell per column" led to a table GitHub shows one column off (the re-review of 287c45e, C68-F1: WB8, DL4).
      const edge = tip.overflow || splitRow(tip.last).length !== delimiter ? null : edgeSpace(tip.last);
      return { why: 'cells', header, delimiter, ...(edge ? { edge } : {}) };
    }
    // The lines above the header stay a paragraph, its escaped pipes unescaped and its ends trimmed,
    // in which GitHub reads no link reference definition; a row's cells are read one by one.
    if (tip.texts.length > 1) {
      const above = unescapePipes(tip.texts.slice(0, -1).join('\n'));
      let lead = 0;
      let shift = 0;
      for (; lead < above.length && HTML_SPACE(above[lead]); lead += 1) if (above[lead] === '\n') shift += 1;
      pending.push({ text: trimSpace(above), lines: tip.lines.slice(shift, -1), ...heldNow() });
      const owner = innermost();
      const para = pending[pending.length - 1];
      if (!owner.state && (owner.foreign || FOREIGN_START.test(para.text))) owner.foreign = closesForeign(para.text, owner.foreign, refmap, para.lines, 0, whereNow());
      sawTags(owner, para.text);
      // GitHub writes them with no tag before them where `tip.tight` says it may; a table alone after
      // the block is written after its own tag (C37c-F1).
      if (tip.tight) tightText(tip.lines[0]);
    }
    // Each cell knows whether it is the header's (`cell` 'head') or a row's ('row'), and where it is written.
    const heads = [];
    rowCellTexts(tip.last, delimiter, heads).forEach((text, k) => pending.push({ text, lines: [tip.lastLine], cell: 'head',
      place: [tip.lastAt + heads[k][0], tip.lastAt + heads[k][1]], ...heldNow() }));
    const crIn = crInOf(tip.lastLine, line);
    const made = { line: tip.lastLine, gline: tip.lastSeg + 1, text: tip.last, cr: Boolean(crIn), crIn, rows: 0, leads: [] };
    tables.push(made);
    tip = { type: 'table', line: tip.lastLine, cols: delimiter, rows: 1, nonEmpty: delimiter, made };
    return true;
  };
  // Which of a table's lines a carriage return alone ends or parts, as its words name them (`crIn`): 'line'
  // where it ends a line that text goes on past - the one line the header and the delimiter row both stand
  // on, or text beside either on its line, as a file whose lines end with one has - and the header's, the
  // delimiter row's, or both, where nothing else stands on that line: one carriage return too many there.
  // Only "its lines end with a carriage return alone" was said, where only the delimiter row held one (the
  // reader residual: the culprit's naming).
  const crInOf = (head, delimiter) => {
    if (head === delimiter) return 'line';
    const held = [head, delimiter].filter((k) => segs[k] > 1);
    if (!held.length) return null;
    if (held.some((k) => lines[k].split(CARRIAGE_RETURN).filter((part) => /[^ \t]/.test(part)).length > 1)) return 'line';
    return held.map((k) => (k === head ? 'header' : 'delimiter')).join(' ');
  };
  let stopped = false;
  const segment = (text, first) => {
    s = `${text}\n`;
    offset = first && s[0] === '\uFEFF' ? 1 : 0;
    column = 0;
    pct = false;
    fns = 0;
    fnsc = 0;
    let brk = null;
    const m = walk();
    let contType = m ? stack[m - 1].type : 'doc';
    let tipMatched = false;
    if (m < stack.length) {
      // A comment an HTML block opened, of any type, that the end of its container cuts off leaves
      // its `<!--` open in GitHub's page, and the browser hides the rest of the file in it (N1) - in a
      // footnote definition, what GitHub shows after it there (`events`).
      const owner = innermost();
      if (tip?.type === 'html' && owner.state === 1 && owner.since >= tip.record.line) {
        const record = tip.htmlType === 2 && owner.since === tip.record.line ? tip.record : { kind: 'comment', line: owner.since };
        if (owner === body) {
          record.runaway = line + 1;
          for (let k = line; k < n; k += 1) at[k] = record;
          open = record;
          stopped = true;
          return;
        }
        events.push({ record, owner: footnotes[footnotes.length - 1], from: owner.since - 1 });
        Object.assign(owner, { state: 0, record: null });
      }
    } else if (tip) {
      findNonspace();
      if (tip.type === 'fence') {
        if (indent <= 3 && s[fns] === tip.char && fenceCloses(s, fns, tip)) {
          hide(tip.record);
          tip = null;
          return;
        }
        tipMatched = true;
      } else if (tip.type === 'indented') {
        tipMatched = indent >= 4 || blank;
      } else if (tip.type === 'html') {
        tipMatched = tip.htmlType <= 5 || !blank;
      } else if (tip.type === 'table') {
        const cells = blank ? 0 : rowCells(s.slice(fns, -1));
        tipMatched = cells > 0 && cells < 65_536;
      } else {
        tipMatched = !blank;
      }
      if (tipMatched) contType = tip.type;
    }
    // open_new_blocks: the first block the line opens ends what the line did not continue.
    let opened = false;
    let maybeLazy = tip?.type === 'para';
    let depth = 0;
    // A block GitHub writes where it stands, after what it wrote above - except a footnote definition,
    // which it writes below the body, and an HTML block, which writes itself once it is known how the
    // browser may read it (`quiet`).
    const opens = (why, quiet) => {
      if (opened) return;
      opened = true;
      closeTip(m < stack.length ? 'outside' : why);
      popTo(m);
      if (!quiet) wrote(innermost(), -1);
    };
    while (contType !== 'fence' && contType !== 'indented' && contType !== 'html') {
      depth += 1;
      findNonspace();
      const indented = indent >= 4;
      let k;
      if (!indented && s[fns] === '>') {
        opens('block');
        advance(fns + 1 - offset, false);
        if (s[offset] === ' ' || s[offset] === '\t') advance(1, true);
        push({ type: 'quote' });
      } else if (!indented && (k = sticky(ATX, s, fns))) {
        opens('block');
        hold();
        pending.push({ text: atxContent(s, fns + k[0].length), lines: [line], ...heldNow() });
        // Its raw HTML closes and opens `<svg>` and `<math>` elements as a paragraph's does (the re-review of 287c45e,
        // C68-F4: PE2, H2E; an ATX heading's was not read).
        const owner = innermost();
        const head = pending[pending.length - 1];
        if (!owner.state && (owner.foreign || FOREIGN_START.test(head.text))) owner.foreign = closesForeign(head.text, owner.foreign, refmap, head.lines, k[0].trim().length, whereNow());
        sawTags(owner, head.text);
        textSeg = true;
        return;
      } else if (!indented && (k = fenceOpens(s, fns))) {
        opens('block');
        hold();
        tip = { type: 'fence', char: s[fns], length: Math.min(k, 255), record: { kind: 'fence', line: line + 1 } };
        hide(tip.record);
        return;
      } else if (!indented && (k = htmlStart(s, fns, contType === 'para'))) {
        // What GitHub wrote since a tag or a comment was left open may have ended it - a tag something
        // was written after, a comment past a paragraph's `-->` - and the browser then reads this block
        // from text: it is read that way too (`alt`), and where the two readings part, nothing after
        // it can be judged (`unsure`; commit G, each shape rendered by GitHub).
        opens('block', true);
        hold();
        const owner = innermost();
        owner.blockOpen = null;
        const left = owner.state ? owner.record : null;
        if (left?.kind === 'tag' ? left.first !== undefined : left?.closer !== undefined) {
          owner.alt = { state: 0, since: 0, record: null, left, line: line + 1, foreign: owner.foreign ?? null };
        }
        wrote(owner, -1);
        tip = { type: 'html', htmlType: k, record: k === 2 ? { kind: 'comment', line: line + 1 } : { kind: 'html', type: k, line: line + 1 } };
        contType = 'html';
        break;
      } else if (!indented && contType === 'para' && sticky(SETEXT, s, fns)) {
        // A heading of what the link reference definitions leave; where they leave nothing, the
        // underline is the paragraph's first line, and no thematic break or table (R12u).
        if (closePara(s[fns] === '=' ? 1 : 2)) {
          tip = null;
          return;
        }
        Object.assign(tip, { texts: [], lines: [], overflow: false });
        break;
      } else if (!indented && (brk ??= breakTest(s))(fns)) {
        opens('block');
        hold();
        // cmark-gfm leaves a thematic break open, and it takes a blank line after it (`blankDef`, C37e-F1).
        const top = stack[stack.length - 1];
        if (top?.type === 'footnote') top.taker = true;
        // Past an `<svg>` or a `<math>` an HTML block left open, GitHub's markdown rendering writes nothing after a
        // thematic break (`foreign`; the reader gate's batch 2).
        const owner = innermost();
        // One an end tag closed in that rendering alone is not open there (the reader gate's batch 4), and the words name
        // the outermost one open there (the re-review of 4b51608, C60-F1: G2), with what opened it and an end tag the stack
        // kept from closing one (`foreignRecord`; the re-review of 287c45e, C68-F2). The first thematic break is kept for a
        // footnote GitHub writes inside one the body left open (`breakAt`, K9).
        owner.breakAt ??= line + 1;
        if (owner.foreign?.ended && foreignIn(owner.foreign, 'markdown')) owner.unsure ??= { record: foreignRecord(markdownOnly(owner.foreign), null), line: line + 1, why: 'foreign' };
        return;
      } else if (!indented && depth < 100 && (k = sticky(FOOTNOTE, s, fns))) {
        // A table it ends is ended by a footnote definition (`endWhy` 'footnote'), which the reader names.
        opens('footnote', true);
        advance(fns + k[0].length - offset, false);
        const record = { kind: 'footnote', line: line + 1, from: line, to: line };
        definitions.push({ label: normalizeLabel(k[1]), record });
        push({ type: 'footnote', record, seg: gseg });
      } else if (indent < 4 && depth < 100 && (k = listMarker(s, fns, contType === 'para'))) {
        // A delimiter row led by `-` and a space is a list item's marker to GitHub, which opens the item before
        // it tries a table (blocks.c), so the header above heads no table: named as that, not as a paragraph
        // GitHub "does not read as a table", whose remedy, a blank line above the header, changes nothing.
        if (contType === 'para' && outcome[tip.lastLine] === null && delimiterCells(s.slice(fns, -1)) > 0) outcome[tip.lastLine] = { why: 'marker' };
        opens('block');
        const markerOffset = indent;
        advance(fns + k - offset, false);
        const [saveOffset, saveColumn, saveTab] = [offset, column, pct];
        while (column - saveColumn <= 5 && (s[offset] === ' ' || s[offset] === '\t')) advance(1, true);
        const spaces = column - saveColumn;
        let padding = k + spaces;
        if (spaces >= 5 || spaces < 1 || s[offset] === '\n') {
          padding = k + 1;
          [offset, column, pct] = [saveOffset, saveColumn, saveTab];
          if (spaces > 0) advance(1, true);
        }
        push({ type: 'item', need: markerOffset + padding, held: false });
      } else if (indented && !maybeLazy && !blank) {
        opens('indented');
        hold();
        tip = { type: 'indented', record: { kind: 'indented', line: line + 1 } };
        hide(tip.record);
        return;
      } else if (!indented && contType === 'para') {
        // A header taken in lazily keeps its leading space, which GitHub reads as an empty first
        // cell: a table of shifted columns where the counts then match (`shifted`), none where they do
        // not (F5). One below a block quote's paragraph is not marked so: the quote takes the delimiter
        // row only on a line that starts with `>`, which the header search never reads as one
        // (`headerAt`), and the table GitHub makes there is named as one in a block quote (`unreadShape`).
        const header = tip.lastLine;
        const lazyHead = tip.lastLazy;
        const result = tableHeader();
        if (lazyHead && lazyHead !== 'quote' && (result === true || result.why === 'cells')) {
          outcome[header] ??= { why: 'lazy-header', under: lazyHead, ...(result === true ? { shifted: true } : {}) };
        }
        outcome[header] ??= result;
        if (result !== true) break;
        return;
      } else if (!indented && contType === 'table') {
        // A table takes every line it can read a cell in, and no lazy line; past half a million
        // cells it would have to fill in, GitHub ends it (`endWhy` 'cap', which the reader names).
        if (blank) break;
        if (tip.cols * tip.rows - tip.nonEmpty > 0x80000) {
          endWhy[line] ??= 'cap';
          break;
        }
        tip.rows += 1;
        tip.made.rows += 1;
        tip.nonEmpty += Math.min(rowCells(s.slice(fns, -1)), tip.cols);
        wasRowOf[line] = tip.line;
        if (seg === 0) firstRowOf[line] = tip.line;
        if (segs[line] === 1) rowOf[line] = tip.line;
        // A cell past the header's is dropped, and what it holds with it. The header's last column is the row's last
        // cell (`last`), past which GitHub writes no cell of its own.
        const bounds = [];
        rowCellTexts(s.slice(fns, -1), tip.cols, bounds).forEach((text, k) => {
          if (k === 0) tip.made.leads.push(text);
          pending.push({ text, lines: [line], cell: 'row',
            place: [segAt + fns + bounds[k][0], segAt + fns + bounds[k][1]], ...(k === tip.cols - 1 ? { last: true } : {}), ...heldNow() });
        });
        textSeg = true;
        return;
      } else {
        break;
      }
      contType = stack[stack.length - 1].type;
      maybeLazy = false;
    }
    // add_text_to_container. A paragraph runs on below the containers a line does not reach,
    // keeping what is left of the line as it stands, and a header and delimiter row there are its text.
    if (!opened && tip?.type === 'para' && m < stack.length && !blank) {
      if (outcome[tip.lastLine] === null && delimiterCells(s.slice(fns, -1)) > 0) {
        outcome[tip.lastLine] = { why: stack[m].type === 'quote' ? 'quote' : 'lazy', under: stack[m].type };
      }
      const pad = pct ? 4 - (column % 4) : 0;
      const text = pct ? ' '.repeat(pad) + s.slice(offset + 1, -1) : s.slice(offset, -1);
      addPara(text, segAt + offset + (pct ? 1 - pad : 0));
      if (/^[ \t]/.test(text)) tip.lastLazy = stack[m].type;
      return;
    }
    if (!opened) {
      if (tip && !tipMatched) closeTip(m < stack.length ? 'outside' : blank ? 'blank' : null);
      popTo(m);
    }
    if (tip?.type === 'fence' || tip?.type === 'indented') {
      hide(tip.record);
      return;
    }
    if (tip?.type === 'html') {
      // GitHub writes an HTML block out as it stands, as it does a paragraph's raw HTML, read once the
      // pass is over (`pending`, `closer`); text and code it writes escaped, a `-->` as `--&gt;` (F3).
      // A footnote definition is written below the body, so it reads only its own. A remedy names markup of
      // the whole line, which a carriage return alone may part (`whole`, C37d-F4).
      hide(tip.record);
      const owner = innermost();
      const whole = [lines[line], segAt + fns];
      feedHtml(owner, s.slice(fns), line, true, whole);
      if (owner.alt) feedHtml(owner.alt, s.slice(fns), line, true, whole);
      sawTags(owner, s.slice(fns));
      if (htmlEnds(tip.htmlType, s, fns)) {
        endHtml('marker');
        tip = null;
      }
      return;
    }
    if (blank) return;
    if (tip?.type === 'table') closeTip(null);
    if (tip?.type === 'para') {
      if (indent >= 4 && outcome[tip.lastLine] === null && delimiterCells(s.slice(fns, -1)) > 0) {
        outcome[tip.lastLine] = { why: 'indented' };
      }
      addPara(s.slice(fns, -1), segAt + fns);
      return;
    }
    hold();
    // A paragraph on the next line of the list item a block ended in at its marker with a tag left open, or
    // the first past footnote definitions and link reference definitions alone (`tight.seg`, C37d-F1):
    // GitHub may write its text with no `<p>`, and the tag then reads it (`tight`, C37c-F1), unless the
    // paragraph turns out a heading, a table or link reference definitions alone (`closePara`).
    const owner = innermost();
    const { tight } = owner;
    wrote(owner, line);
    tip = { type: 'para', last: '', lastLine: line, lastSeg: gseg, texts: [], lines: [], overflow: false, visited: false,
      tight: tight && tight.item === stack[stack.length - 1] && tight.seg === gseg - 1 ? tight.record : null };
    addPara(s.slice(fns, -1), segAt + fns);
  };
  for (line = 0; line < n && !stopped; line += 1) {
    const parts = lines[line].split('\r');
    if (line === n - 1 && parts[parts.length - 1] === '') parts.pop();
    segs[line] = parts.length;
    segAt = 0;
    // A carriage return alone ends the line on GitHub, and the kit reads what follows it as one line (F-D).
    if (tip?.type === 'table' && parts.length > 1) endWhy[line] = 'cr';
    for (seg = 0; seg < parts.length && !stopped; seg += 1) {
      textSeg = false;
      segment(parts[seg].replace(/\0/g, '\uFFFD'), line === 0 && seg === 0);
      prevLine = line;
      segAt += parts[seg].length + 1;
      const top = stack[stack.length - 1];
      blankDef = blank && !tip && top?.type === 'footnote' && !top.taker ? top : null;
      gseg += 1;
      // What an HTML block left open, once it has ended, hides the lines its owner reads after it. A
      // `-->` past a `<` in what it hides may close a comment on GitHub: a paragraph's raw HTML is written
      // as it stands (`closer`, `doubtOf`), and the inline scan reads it (`threads`). Past an HTML block the
      // browser may read otherwise, nothing the owner reads can be judged (`unsure`).
      const owner = innermost();
      if (owner.unsure) unsure[line] ??= owner.unsure;
      if (owner.state && owner.record) {
        at[line] ??= owner.record;
        const r = owner.record;
        // In the text a segment holds, whatever the line's `at` names: after a carriage return alone, a
        // block's own record (the re-review of 04f91ef, C37c-F2).
        if (r.kind === 'comment' && r.closer === undefined && textSeg) {
          // Any `-->` past a `<`, on this line or an earlier one: one past a `-->` that is text was
          // missed, and the next HTML block was not read from text (the re-review of 09fba94, C37b-F2).
          const t = parts[seg];
          const from = r.lt ? 0 : t.indexOf('<');
          if (from >= 0 && (t.indexOf('-->', from) >= 0 || t.indexOf('--!>', from) >= 0)) r.closer = line;
          else if (from >= 0) r.lt = true;
        }
      }
    }
  }
  seg = -1;
  if (!stopped) {
    // What the file ends inside hides what is written at its end: a fence or an HTML block of a type
    // that ends only at its marker, `<pre>` to CDATA, the body ends inside (finding 5), and a comment
    // or a tag the body leaves open. One a footnote definition leaves open hides what GitHub shows
    // after it there (`popTo`).
    if (tip?.type === 'html') endHtml('eof');
    if (tip?.type === 'para') closePara();
    const html = tip?.type === 'html' ? tip.htmlType : 0;
    if (tip?.type === 'fence' && stack.length === 0) open = tip.record;
    else if (html === 2 && !footnotes.length) open = tip.record;
    else if (html !== 2 && html >= 1 && html <= 5 && stack.length === 0) open = tip.record;
    else if (body.state) open = body.record;
    // One a list item or a block quote holds is ended there: a table written at the end of the file stands outside
    // the container (ADR-0204), but what the file holds past the table read up to that end is code or HTML on GitHub,
    // the sentinel paragraph too (`tail`, the fresh-eyes review of 80f74ad, F4).
    else if (!footnotes.length && (tip?.type === 'fence' || (html !== 2 && html >= 1 && html <= 5))) tail = tip.record;
  }
  popTo(0);
  // The references GitHub reads, once it knows every link reference definition: a label of 1 to 1000
  // bytes is looked up. The first whose label holds an entity the kit cannot decode is `uncertain`.
  let uncertain = null;
  for (const entry of pending) {
    const { text, lines: where } = entry;
    entry.spans = [];
    // And the bare links, where raw HTML may stand: one that runs into a span changes its remedy (`gluedOnLine`).
    entry.links = text.includes('<') ? [] : null;
    for (const ref of footnoteRefs(text, refmap, entry.spans, entry.links)) {
      const bytes = Buffer.byteLength(ref.label, 'utf8');
      const label = bytes >= 1 && bytes <= 1000 ? normalizeLabel(ref.label) : null;
      if (label !== null) refs.add(label);
      if (uncertain || ref.unknown === null) continue;
      let row = 0;
      for (let i = text.indexOf('\n'); i >= 0 && i < ref.start; i = text.indexOf('\n', i + 1)) row += 1;
      uncertain = { line: where[row] + 1, ref: ref.raw, name: ref.unknown };
    }
  }
  // GitHub drops a footnote definition nothing refers to, and every line of it with it (F-C), and
  // of a label defined twice it keeps the definition that ends first - one nested in another ends
  // before it; it shows the others below the body, in the order of their first reference (F2). A
  // line is the innermost definition's holding it, shown in that one's place: it was the outermost
  // one's, in its place (re-review of 116a2a3, finding 4).
  const order = new Map([...refs].map((label, i) => [label, i]));
  const kept = new Map();
  for (const { label, record } of definitions) if (!(kept.get(label)?.ended < record.ended)) kept.set(label, record);
  for (const { label, record } of definitions) {
    if (!refs.has(label)) continue;
    if (kept.get(label) !== record) record.repeats = kept.get(label).line;
    else record.order = order.get(label);
  }
  const holding = [];
  for (let k = 0, d = 0; k < n; k += 1) {
    while (holding.length && holding[holding.length - 1].to < k) holding.pop();
    while (d < definitions.length && definitions[d].record.from === k) holding.push(definitions[d++].record);
    const inner = holding[holding.length - 1];
    if (inner?.order !== undefined) note[k] = inner;
    else if (inner) at[k] = inner;
  }
  // GitHub shows the footnotes below the body, so a comment the body leaves open hides them too; the
  // first one a footnote definition leaves open, in GitHub's order, hides the rest of that definition
  // and those shown after it - never the body (re-review of 116a2a3, finding 1). `below(foot, k)`: which
  // of those hides line k of the footnote `foot` shows, where its own definition left nothing open.
  let first = null;
  for (const event of events) {
    event.record.footnote = event.owner.line;
    const place = event.owner.order;
    if (place !== undefined && (!first || place < first.owner.order || (place === first.owner.order && event.from < first.from))) first = event;
  }
  const below = (foot, k) => (open?.kind === 'comment' || open?.kind === 'tag' ? open
    : first && (foot.order > first.owner.order || (foot === first.owner && k >= first.from)) ? first.record : null);
  for (let k = 0; k < n; k += 1) if (note[k]) at[k] ??= below(note[k], k);
  // GitHub writes the raw HTML of a paragraph, a heading or a cell as it stands (`spans`), and the
  // browser reads it as it reads an HTML block: what leaves it in a comment or a quoted value, in raw
  // text, or in a `<select>` outside a cell, whose end closes one, leaves the owner `unsure` from that
  // line on, and the table the cell is in (G-1, G-5, I-F1), and so does what leaves GitHub's markdown
  // rendering, read beside it, in raw text, a quoted value or a comment, or in another state than the
  // browser (C37-F1; the re-review of 09fba94, C37b-F1). A text shown is read from text. A text that a
  // tag or a comment an HTML block left open hides is read too, in its owner's order (`threads`), as
  // GitHub may close what hides it before its raw HTML, which both renderings then read (C37b-F2): past
  // a tag, which the `>` of a tag GitHub writes before the text ends, from text - a text GitHub may write
  // with no tag before it leaves the owner `unsure` already (`tight`, the re-review of 04f91ef, C37c-F1);
  // in a comment, which only a `-->` in raw HTML ends, from the comment, so a reading still in it leaves
  // nothing new; past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding
  // raw HTML is refused (`why` 'value'). What hides a text, and whose it is, are what the block pass found
  // where it read the text (`hider`, `foot`), not its line's `at` or `note`, which name one block or one
  // footnote of a line a carriage return alone may share (C37c-F2; the re-review of 4de067e, C37d-F2): a
  // text in a footnote GitHub drops, nothing referring to it or its label repeated, is not read; one in a
  // footnote GitHub shows is that footnote's, and where its definition left nothing open, what the body or
  // an earlier footnote leaves open hides it there (`below`), and a text another owner's record hides is
  // not read; and the body's are the body's.
  const earliest = new Map();
  const rowMarks = [];
  const threads = new Map();
  // Whether a bare link GitHub makes in `text` (`links`) runs up to the first `<` of a raw HTML span that starts on the
  // 1-based line `line`: GitHub's autolink extension runs a link up to a space or a `<`, so a backslash or a backtick
  // written before that `<` is taken into the link, and the `<` opens the raw HTML still - the remedy's escape and code
  // span leave the table in doubt, and GitHub hid it in both modes (the fresh-eyes re-review of ab08129, F2's remedies
  // r1 to r3, rendered 2026-11-08). And where GitHub makes that link (`UNGLUE`): 'scheme', at the `:` after an http,
  // https or ftp; 'www', at a `www.` with no scheme before it; 'both' where links of each kind do; false where none
  // does. A backslash before that `:`, or before the dot after that `www`, makes no link there, as the writers make
  // none (`unglued`); one before the dot after the `www` of a link made at its scheme, or before a port's `:`, does
  // not stop it - GitHub's domain check skips a backslash and the character after it - and the table stayed hidden
  // (the re-review of 90d6b4e, C41-F4).
  const gluedOnLine = (text, where, spans, links, line) => {
    if (!links?.length || !spans?.length) return false;
    const stops = new Map();
    for (const link of links) {
      const stop = linkStop(text, link.end);
      const kind = text[link.at] === ':' ? 'scheme' : 'www';
      stops.set(stop, stops.has(stop) && stops.get(stop) !== kind ? 'both' : kind);
    }
    let made = false;
    let row = 0;
    let nl = text.indexOf('\n');
    for (const { start } of spans) {
      while (nl >= 0 && nl < start) { row += 1; nl = text.indexOf('\n', nl + 1); }
      const kind = where[row] + 1 === line ? stops.get(start) : undefined;
      if (kind) made = made && made !== kind ? 'both' : kind;
    }
    return made;
  };
  // The tables a tag in one of their cells ended (`ends`), by their header's 0-based line, with that tag's record: the
  // browser reads the rest of their cells as no cell's, where no cell's end closes a `<select>` (the re-review of
  // b228080, C37f-F4).
  const endedTables = new Map();
  for (const { text, lines: where, spans, links, cell, place, hider: own, foot, last } of pending) {
    if (!spans?.length || (foot && foot.order === undefined)) continue;
    const holder = foot;
    const hider = own ?? (foot ? below(foot, where[0]) : null);
    let scratch = { state: 0, since: 0, record: null, select: 0, raw: null };
    let u = null;
    let row = 0;
    let nl = text.indexOf('\n');
    if (hider) {
      const left = leftOpen.get(hider);
      if (left?.key !== (holder || null)) continue;
      if (!threads.has(hider)) threads.set(hider, { ...scratch, state: hider.kind === 'comment' ? 1 : 0, done: false });
      scratch = threads.get(hider);
      if (scratch.done) continue;
      if (left.quoted) {
        while (nl >= 0 && nl < spans[0].start) { row += 1; nl = text.indexOf('\n', nl + 1); }
        u = { record: hider, line: where[row] + 1, why: 'value' };
      }
    }
    // In a shown cell, a tag GitHub writes as it stands that changes the table the browser builds - a row or
    // a cell it ends, a table it opens or ends - leaves that table in doubt (`part`; the reader gate's batch 1,
    // 2026-11-09): the first such tag, and where it is in the text. A cell of a table a tag in an earlier cell ended
    // is read as no cell's (`endedBy`).
    const tableOf = cell === 'head' ? where[0] : cell ? wasRowOf[where[0]] : -1;
    const endedBy = cell ? endedTables.get(tableOf) ?? null : null;
    // The table GitHub writes first after an HTML block left a tag open is in that tag: the browser reads its `<table>`
    // start tag as the tag's attribute, and the `>` after it ends the tag, so it builds no table, and the rest of the
    // table's markup is no table's (`eaten`): its cells are no cells, no cell's end closes a `<select>` in one, and a
    // `<template>` there takes in what GitHub writes after it. Read as a cell's, the select was closed at the cell's end,
    // and the table below was judged where gfm showed none of it (the reader gate's batch 4: `<div` above `A | |`, whose
    // row held `x <select>`). A tag left in a quoted value takes in the whole table, and is named so (`value`).
    // A table GitHub writes after something else it wrote past such a tag - a block, or the end of a list item - is
    // built (`built`): what GitHub wrote first ended the tag at its `>`, and the table's cells are cells, a part in one
    // ending the table as it does in a shown one. Read as no cell's, a `</table>` there ended nothing, and a `<template>`
    // in the cell after it was missed, while gfm showed none of the table below (the reader gate's batch 4: a list item's
    // `</a b`, then `| x </table> | <template> |`).
    const eaten = cell && hider?.kind === 'tag' && hider.first === tableOf ? hider : null;
    const built = Boolean(cell) && hider?.kind === 'tag' && hider.first !== undefined && hider.first !== tableOf;
    scratch.cell = (hider && !built) || endedBy ? null : cell ?? null;
    scratch.last = Boolean(last);
    scratch.part = null;
    scratch.nest = null;
    scratch.mode = undefined;
    scratch.own = undefined;
    scratch.after = null;
    scratch.endTag = null;
    scratch.ended = false;
    scratch.template = null;
    // Past a tag that ended its table, a `<template>` takes in what GitHub writes after it as in a cell (the fresh-eyes
    // review of 80f74ad, F2): it is read there too, where the cell is read as no cell's (`endedBy`), and in a table a tag
    // took in (`eaten`).
    scratch.past = (Boolean(endedBy) && (!hider || built)) || Boolean(eaten);
    let part = null;
    for (const { start, end } of u ? [] : spans) {
      while (nl >= 0 && nl < start) { row += 1; nl = text.indexOf('\n', nl + 1); }
      // The tagfilter weighs a span at its first `<` only and writes the rest as it stands, so a filtered
      // name further in is a tag to the browser (cmark-gfm's html.c; the fresh-eyes review of #441 and
      // #442, I-F1). A span's lines are read with their line ends, which the browser reads as white
      // space: one ends a tag's name or an unquoted value (the re-review of 50c0afd, A). The line of the
      // span's first `<` is the one a backslash before it takes the span out of raw HTML at (`span`), as
      // one further in is written as it stands (the re-review of 934a194, C37-F2).
      scratch.span = where[row] + 1;
      const from = sticky(FILTERED, text, start) ? start + 1 : start;
      const pieces = text.slice(from, end).split('\n');
      pieces.forEach((piece, j) => feedHtml(scratch, j < pieces.length - 1 ? `${piece}\n` : piece, where[row + j], false));
      if (scratch.part && !part) part = { ...scratch.part, at: scratch.part.at ?? from + scratch.part.k };
      for (const nest of [scratch.nest, scratch.md?.nest, scratch.endTag]) if (nest && nest.at === undefined) nest.at = from + nest.k;
      const { raw, md } = scratch;
      if (raw) { u = { kind: 'tag', line: raw.line, why: 'raw', raw: raw.name, start: raw.start, markdown: raw.markdown, pi: raw.pi }; break; }
      if (scratch.state === 4 || scratch.state === 5) { u = { kind: 'tag', line: scratch.since, why: 'inline', start: scratch.sinceSpan }; break; }
      // GitHub's markdown rendering left in a tag or a quoted value, where the browser is in another
      // state: in text (C37-F1), or in a comment, which no quote mark ends (C37b-F1).
      if (md?.state > 1 && md.state !== scratch.state) { u = { kind: 'tag', line: md.since, why: 'inline', start: md.sinceSpan, markdown: true, quoted: MD_QUOTED(md.state) }; break; }
    }
    // A comment this reading opened (`since`): one a hidden text is read in from its start is the
    // record's own.
    if (!u && scratch.state === 1 && scratch.since) u = { kind: 'comment', line: scratch.since, why: 'inline', start: scratch.sinceSpan };
    if (!u && scratch.md?.state === 1 && !scratch.state) u = { kind: 'comment', line: scratch.md.since, why: 'inline', start: scratch.md.sinceSpan, markdown: true };
    // A `<template>` its cell leaves open takes the cells, rows and tables GitHub writes after it into that element
    // (the re-review of b228080, C37f-F3), so what follows is read as past raw text.
    if (!u && (scratch.cell || scratch.past) && scratch.template?.depth) {
      u = { kind: 'tag', line: scratch.template.line, why: 'raw', raw: 'template', template: true, start: where[0] + 1, ...(eaten ? { eaten: eaten.line } : {}) };
    }
    // A table's part leaves its own table in doubt, and nothing after it: the browser builds the next table
    // apart. So does a `<table>` the cell leaves open. Its remedy names the tag over the line, so the cell's
    // place in it is kept (`place`).
    part ??= scratch.nest ?? (scratch.md?.nest ? { ...scratch.md.nest, markdown: true } : null);
    const head = where[0];
    const partRecord = part && scratch.cell ? { kind: 'tag', line: part.line, inline: true, part: part.tag, ...(part.rows ? { rows: true } : {}),
      ...(part.ends ? { ends: true } : {}), ...(part.markdown ? { markdown: true } : {}), sinceAt: [lines[head], cellPlace(lines[head], place, part.at)] } : null;
    // But a part that ends its table there (`ends`) leaves the rest of its cells outside any table, where a `<select>`
    // after it - in its cell, or a later one of that table - takes in what GitHub writes after it (C37f-F4). Past a part
    // that left the table open, it is the `</table>` or the `<table>` that ended it (`endTag`).
    const { endTag } = scratch;
    const endRecord = partRecord && endTag ? { kind: 'tag', line: endTag.line, inline: true, part: endTag.tag, ends: true,
      sinceAt: [lines[head], cellPlace(lines[head], place, endTag.at)] } : partRecord;
    const ender = scratch.ended && partRecord ? endRecord : endedBy;
    if (scratch.ended && partRecord) endedTables.set(tableOf, endRecord);
    if (!u && scratch.select && (!cell || ender || eaten)) {
      u = { kind: 'tag', line: scratch.select, why: 'select', ...(ender ? { ended: ender } : eaten ? { eaten: eaten.line } : {}) };
    }
    // A cell's end closes a `<select>` (G-5); a thread reads on, past a text in doubt no more.
    if (cell && !ender && !eaten) scratch.select = 0;
    if (partRecord && (!u || u.ended)) rowMarks.push([cell === 'head' ? head : wasRowOf[head], { record: partRecord, line: part.line, why: 'part' }]);
    if (!u) continue;
    if (hider) scratch.done = true;
    const { raw, start, markdown, quoted, pi } = u;
    const glued = !u.record && start !== undefined && gluedOnLine(text, where, spans, links, start);
    const mark = u.record ? { record: u.record, line: u.line, why: u.why }
      : { record: { kind: u.kind, line: u.line, inline: true, start, ...(raw ? { raw } : {}), ...(markdown ? { markdown, quoted } : {}), ...(pi ? { pi } : {}), ...(glued ? { glued } : {}) }, line: u.line, why: u.why };
    if (u.template) mark.record.template = true;
    if (u.ended) mark.record.ended = u.ended;
    if (u.eaten) mark.record.eaten = u.eaten;
    const key = holder || null;
    if (!earliest.has(key) || u.line < earliest.get(key).line) earliest.set(key, mark);
    if (wasRowOf[where[0]] >= 0) rowMarks.push([wasRowOf[where[0]], mark]);
  }
  // Each owner's lines are marked once, from the first of its texts in doubt, so the marking is linear
  // in the file however many texts are in doubt (the re-review of 50c0afd, B).
  for (let k = 0; earliest.size && k < n; k += 1) {
    const m = earliest.get(note[k] || null);
    if (m && k >= m.line - 1) unsure[k] ??= m;
  }
  for (const [k, m] of rowMarks) unsure[k] ??= m;
  // An owner's doubt is the first in the file, of the one the block pass set and its first text in doubt:
  // the pass's may stand below that text, and the end of the file was refused in the later one's words
  // (the reader residual: the end-of-file refusal's words).
  const firstOf = (held, m) => (held && held.line <= m.line ? held : m);
  for (const [holder, m] of earliest) {
    if (!holder) body.unsure = firstOf(body.unsure, m);
    else {
      if (!owners.has(holder)) owners.set(holder, { state: 0, since: 0, record: null });
      const owner = owners.get(holder);
      owner.unsure = firstOf(owner.unsure, m);
    }
  }
  // GitHub writes the footnotes it shows below the body, in their order, inside the `<svg>` or the `<math>` the body
  // leaves open, or one a footnote written before them leaves open, where a void element an HTML block holds, or in the
  // markdown rendering a thematic break, hides what follows as it does in the body (the re-review of 287c45e, C68-F2: K9,
  // a footnote's table below a `<br>` block, past the body's `<div><svg>`, judged). Each footnote is read with none open,
  // so the first such in the first footnote past one left open is a doubt from its line, and with it what GitHub shows
  // after it (`taint`) - the safe side, as a footnote may close it first.
  let carry = foreignIn(body.foreign, 'gfm') || foreignIn(body.foreign, 'markdown') ? body.foreign : null;
  for (const [record, owner] of [...owners].filter(([r]) => r.order !== undefined).sort(([a], [b]) => a.order - b.order)) {
    const hits = [];
    // The first void element by the browser's name, and the first by the markdown rendering's alone, each with what it
    // hides in (the re-review of c641676, C79-F5: K9M, a `<br"x">` the markdown rendering alone holds open, then a `<br>`).
    for (const v of [owner.voidAt, owner.voidMd]) {
      const by = carry && v ? (v.markdown ? markdownOnly(carry) : carry) : null;
      if (by) hits.push({ line: v.line, record: foreignRecord(by, v.hit) });
    }
    if (carry && owner.breakAt && foreignIn(carry, 'markdown')) hits.push({ line: owner.breakAt, record: foreignRecord(markdownOnly(carry), null) });
    const hit = hits.sort((a, b) => a.line - b.line)[0];
    if (hit) {
      const m = { record: { ...hit.record, note: record.line }, line: hit.line, why: 'foreign' };
      owner.unsure = firstOf(owner.unsure, m);
      for (let k = hit.line - 1; k < n; k += 1) if (note[k] === record) unsure[k] ??= m;
      break;
    }
    if (foreignIn(owner.foreign, 'gfm') || foreignIn(owner.foreign, 'markdown')) carry = foreignMax(carry, owner.foreign);
  }
  // GitHub writes the footnotes below the body, in their order: an owner `unsure` leaves every one shown
  // after it so too.
  let taint = body.unsure ? { order: -1, unsure: body.unsure } : null;
  for (const [record, owner] of owners) {
    if (owner.unsure && record.order !== undefined && (!taint || record.order < taint.order)) taint = { order: record.order, unsure: owner.unsure };
  }
  for (let k = 0; taint && k < n; k += 1) if (note[k] && note[k].order > taint.order) unsure[k] ??= taint.unsure;
  // What a footnote definition GitHub shows leaves open or in doubt hides, or may hide, the rest of that definition
  // and every footnote GitHub shows after it - a comment or a tag its HTML block leaves open (`first`), or raw HTML
  // in its text that leaves the browser in a comment, past `<?x > <!-- ?>` too (`unsure`): the first in GitHub's order
  // (`noteEnd`: its `record`, 1-based `line`, the definition `foot`, `maybe` for a doubt and its `why`), past which
  // the readers' end of the page is not shown as Markdown (the reader gate's batch 3).
  let noteEnd = first ? { record: first.record, line: first.from + 1, foot: first.owner, maybe: false } : null;
  for (const [record, owner] of owners) {
    const u = owner.unsure;
    if (!u || record.order === undefined) continue;
    if (!noteEnd || record.order < noteEnd.foot.order || (record === noteEnd.foot && u.line < noteEnd.line)) {
      noteEnd = { record: u.record, line: u.line, foot: record, maybe: true, why: u.why };
    }
  }
  // GitHub's page is one HTML stream, and the kit reads only the HTML blocks of each owner: what one
  // leaves open GitHub may close earlier. A tag hides surely only the table GitHub writes first after
  // it; a comment, until a `-->` - in a paragraph's raw HTML (`closer`) or anywhere in a footnote, which
  // GitHub writes below the body in its order (`sooner`) - that comes before the line in doubt. And
  // past an HTML block the browser may read otherwise (`unsure`), nothing shown or hidden is sure.
  const sooner = (a, b) => note[a].order < note[b].order || (note[a].order === note[b].order && a < b);
  let noteCloser = -1;
  let firstCloser = -1;
  for (let k = 0; k < n; k += 1) {
    if (!note[k] || at[k]?.kind === 'fence' || at[k]?.kind === 'indented' || !/--!?>/.test(lines[k])) continue;
    if (noteCloser < 0 || sooner(k, noteCloser)) noteCloser = k;
    const after = first && (note[k].order > first.owner.order || (note[k] === first.owner && k > first.from));
    if (after && (firstCloser < 0 || sooner(k, firstCloser))) firstCloser = k;
  }
  // The last line of the front matter, or -1: the lines from a `---` on the file's first to the next `---`, or, with none, the next
  // `...`. GitHub's file view takes that block out of the Markdown and shows its data, so a table in it is one no check can
  // judge (a record of kind 'front'; Fable's review, 2026-12-24, F-47). GitHub's Markdown API, which the frozen renders come
  // from, reads none, and what GitHub shows of a block that is no YAML is not on record, so a table alone is judged by this.
  let front = -1;
  if (/^\uFEFF?---[ \t]*$/.test(lines[0] ?? '')) {
    front = lines.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l));
    if (front < 0) front = lines.findIndex((l) => /^\.\.\.[ \t]*$/.test(l));
  }
  const doubtOf = (i) => {
    if (i < front) return { record: { kind: 'front', line: 1, end: front + 1 }, closer: -1 };
    const record = at[i];
    const u = unsure[i];
    if (u && (!record || record.kind === 'tag' || record.kind === 'comment')) return { record: u.record, closer: -1, after: u.line, why: u.why };
    if (record?.kind === 'tag') return record.first === i ? null : { record, closer: -1 };
    if (record?.kind !== 'comment') return null;
    const c = record.closer;
    if (c !== undefined && (c < i || (note[i] && !note[c]))) return { record, closer: c };
    const k = record === open ? noteCloser : record === first?.record ? firstCloser : -1;
    return note[i] && k >= 0 && sooner(k, i) ? { record, closer: k } : null;
  };
  // A header or a delimiter row a carriage return alone ends or parts: which of the two (`in`, `crInOf`), and
  // whether GitHub makes a table at the header's line all the same (`made`), as it does past a carriage return
  // before `| ID |` or one carriage return more after the delimiter row - then no check can judge it, where none
  // is made it heads none.
  const madeAt = new Map(tables.map((t) => [t.line, t]));
  const heads = outcome.map((result, i) => {
    if (segs[i] > 1 || segs[i + 1] > 1) {
      const made = madeAt.get(i);
      return { why: 'cr', in: made?.crIn ?? crInOf(i, i + 1), made: Boolean(made) };
    }
    if (wasRowOf[i] >= 0) return { why: 'row', table: wasRowOf[i] + 1 };
    return result ?? { why: 'paragraph' };
  });
  return { at, open, tail, heads, rowOf, wasRowOf, firstRowOf, segs, endWhy, note, tables, uncertain, doubtOf, endUnsure: body.unsure ?? null, noteEnd, defs };
}

/**
 * A row with too few cells is padded and a row with too many is folded into its last
 * cell - both are reported. Repairing silently would hide the defect; refusing outright
 * would lose the rest of a corpus over one bad line.
 */
export function repairRowArity(cells, width, free = width - 1) {
  if (cells.length === width) return { cells, repaired: false };
  if (cells.length < width) {
    return { cells: [...cells, ...Array(width - cells.length).fill('')], repaired: true };
  }
  // The extra cells fold into the table's free-text column. They were always folded into the
  // last, and in EVIDENCE the last is Raw: a Finding quoting `a || b` turned the capture path
  // into half a sentence, and preflight reported the page missing (found 2026-09-27).
  const extra = cells.length - width;
  return {
    cells: [...cells.slice(0, free), cells.slice(free, free + extra + 1).join(' | '), ...cells.slice(free + extra + 1)],
    repaired: true,
  };
}

/**
 * The column a split row's extra cells belong to: each table's prose column, where a stray |
 * lands. Folding there keeps the structured columns to its right - Raw, Status, Evidence,
 * Retrieved - where they are. When a table has two prose columns the fold may shift text
 * between them, which costs nothing a gate reads.
 */
const FREE_TEXT_COLUMNS = ['finding', 'unknown', 'why it matters', 'title'];

/** The words a Status cell of the contract's or the map's table holds. */
const STATUS_WORDS = new Set(['OPEN', 'CLOSED', 'KNOWN-UNKNOWN', 'COVERED', 'DISMISSED', 'GAP']);

/**
 * The column an over-wide row's extra cells fold into: the first, of the table's prose column and
 * then each other column but ID and Status in the header's order, that leaves its Status cell
 * holding a status word; failing that, the first that leaves it blank; failing both, or in a table
 * with no Status column, the prose column. The contract's and the map's prose column is left of
 * Status, so a | in DISCOVERY's Evidence moved an Evidence fragment into Status, and
 * discovery-contract failed naming it as the status (independent audit 2026-11-04, FP-038 (B-9));
 * folding every row into Evidence would move the Why cell into Status when the | is in Unknown, as
 * the last-column fold did on 2026-09-27 (ADR-0244). A fold that leaves the row's ID or Status cell
 * other than the one GitHub shows there is refused by the reader (`unshownCell`).
 */
function foldColumn(header, cells) {
  const names = header.map((name) => name.trim().toLowerCase());
  const prose = names.findIndex((name) => FREE_TEXT_COLUMNS.includes(name));
  const free = prose >= 0 ? prose : names.length - 1;
  const status = names.indexOf('status');
  if (status < 0 || cells.length <= names.length) return free;
  const tried = [free, ...names.keys()].filter((at) => at !== status && names[at] !== 'id');
  const statusOf = (at) => repairRowArity(cells, names.length, at).cells[status].trim().toUpperCase();
  return tried.find((at) => STATUS_WORDS.has(statusOf(at))) ?? tried.find((at) => !statusOf(at)) ?? free;
}

/**
 * The ID or the Status cell that an over-wide row's fold reads otherwise than GitHub shows it, as
 * `{ name, shown, read }`, or null. GitHub shows a row's first cells, as many as its header has, and
 * drops the rest - in both modes of its Markdown API, on every such page of the reader gate's batch 1
 * (2026-11-09) - so a fold left of a column reads into it the cell GitHub shows one place on:
 * `| U-01 | a | b | w | OPEN |  |` was judged OPEN, a Status GitHub shows as w. A row is judged by its
 * ID and its Status, so the reader refuses such a row, as a `table-split` hygiene fails, rather than
 * judge either by a cell GitHub does not show there. The fold's other cells, and the text past the
 * header's cells that it keeps, are read as before: a | in a Finding keeps its Raw cell (ADR-0244). So is one that reads into
 * the contract's Evidence or the map's Covered by what a check takes from it (`judgedIn`) and GitHub does not show there:
 * `| CLOSED | | E-01 |` passed, cited, over an Evidence cell GitHub shows empty (Fable's review, 2026-12-24, F-103).
 */
// The first code point GitHub shows otherwise than the kit reads it (`replacedChar`) in a row's ID or Status cell as the
// kit reads it, `{ char, name }`, or null.
function oddCell(header, raw) {
  for (const [at, name] of header.entries()) {
    const key = name.trim().toLowerCase();
    const char = (key === 'id' || key === 'status') && typeof raw[at] === 'string' ? replacedChar(raw[at].trim()) : null;
    if (char) return { char, name: name.trim() };
  }
  return null;
}

// What a check takes from the contract's Evidence and the map's Covered by: whether a reader sees a word in it, the ids it cites, and
// the reviewer's notes in it.
const judgedIn = (cell) => JSON.stringify([/[^\s|]/.test(seenText(cell)), citedIn(cell), cell.match(REVIEW_NOTE)]);

function unshownCell(header, raw, cells) {
  for (const [at, name] of header.entries()) {
    const key = name.trim().toLowerCase();
    const differs = key === 'id' || key === 'status' ? cells[at] !== raw[at]
      : (key === 'evidence' || key === 'covered by') && judgedIn(cells[at]) !== judgedIn(raw[at]);
    if (differs) return { name: name.trim(), shown: raw[at], read: cells[at] };
  }
  return null;
}

/**
 * The cells of line `i` when it heads a table with `header`'s columns - a row of pipes over a
 * separator - else null. The reader's header search and the writer's refusal (`tableHidden`) ask
 * it alike. A header is recognised by its COLUMN SET, not by its first cell alone. Matching on
 * the first cell missed any table whose columns had been reordered - the reader then silently
 * found no table at all, and the writer, asking the same question, inserted its row above the
 * document's title. The cells are read through JavaScript's trim, as the kit reads a row; where GitHub counts the
 * header otherwise - a character the trim drops at its edge - `readTable` names it (the re-review of 287c45e, C68-F1).
 */
function headerAt(lines, i, header) {
  if (!lines[i].trim().startsWith('|') || !isSeparator(lines[i + 1] ?? '')) return null;
  const cells = splitRow(lines[i]);
  return namesHeader(cells, header) ? cells : null;
}

/**
 * A header with `header`'s columns that GitHub reads past a carriage return alone in line `i`, which ends a line on GitHub
 * and not in the kit: `{ cells, text, k }`, `text` the line GitHub reads and `k` its place among the lines GitHub reads in
 * line `i`, over a delimiter row - the next of them, or past the last line `i + 1` whole - else null: a delimiter row a
 * carriage return alone ends on line `i + 1` is not read so, and the later table it makes is not named (the re-review of
 * 287c45e, C68-F10: K10, where GitHub showed only the table read; "or the next line" was said). `headerAt` reads the kit's
 * line from its start, so `<div x="">`, two carriage returns and the live table's header, in a `<SCRIPT` block below the
 * table read that holds the sentinel as well, was no later table to the reader, which judged the table read while GitHub
 * showed the live one as text (the reader gate's batch 5, g3-b5-1244 and 1926).
 */
function crHeaderAt(lines, i, header) {
  if (!lines[i].includes(CARRIAGE_RETURN)) return null;
  const parts = lines[i].split(CARRIAGE_RETURN);
  for (let k = 0; k < parts.length; k += 1) {
    const next = k + 1 < parts.length ? parts[k + 1] : lines[i + 1] ?? '';
    if (!parts[k].trim().startsWith('|') || !isSeparator(next)) continue;
    const cells = splitRow(parts[k]);
    if (namesHeader(cells, header)) return { cells, text: parts[k], k };
  }
  return null;
}

// Whether a header's cells name `header`'s table: its first column, or exactly its columns.
function namesHeader(cells, header) {
  const names = cells.map((name) => name.trim().toLowerCase());
  const want = new Set(header.map((name) => name.trim().toLowerCase()));
  const sameLead = names[0] === header[0].trim().toLowerCase();
  const sameSet = names.length === want.size && names.every((name) => want.has(name)) && new Set(names).size === names.length;
  return sameLead || sameSet;
}

// Why GitHub makes no table of a header over a delimiter row (`hiddenLines`'s `heads`): the reason,
// then the remedy. The reader names it, and the writer refuses beside its rows, in the same words.
const NOT_A_TABLE = {
  lazy: ["its header and delimiter row stand below a list item's paragraph with less indentation than the item's content, so GitHub reads them as more of that paragraph",
    "indent the table to the item's content, or put a blank line above it"],
  quote: ["its header and delimiter row stand below a block quote's paragraph without the quote's `>`, so GitHub reads them as more of that paragraph",
    'start each line with `>`, or put a blank line above it'],
  indented: ["its delimiter row is indented 4 or more spaces past the header, so GitHub reads it as more of the header's paragraph",
    'indent the delimiter row as the header is'],
  separator: ['GitHub does not read the delimiter row: each cell is dashes, with an optional colon at either end, between pipes',
    'write it as |---|---|'],
  visited: ['an earlier delimiter row in the same paragraph had another cell count, and GitHub then makes no table of that paragraph',
    'put a blank line above the header'],
  // A delimiter row GitHub reads as a list item's marker (the reader residual: `- | -` as a delimiter row).
  marker: ["its delimiter row starts with `-` and a space, which GitHub reads as a list item's marker, so it is no delimiter row",
    'start the delimiter row with a pipe, as |---|---|'],
  paragraph: ['GitHub does not read it as a table', 'put a blank line above the header'],
};

// The containers a lazy header can stand below and be asked about: one below a block quote's paragraph
// never is (`hiddenLines` does not mark it, as the header search does not take its delimiter row).
const HOLDER = { item: 'a list item', footnote: 'a footnote definition' };

// Which of a table's lines a carriage return alone ends or parts (`hiddenLines`: a table's `crIn`, a
// header's `in`), in words. Only the line both stand on was named before, whatever line held it.
const CR_IN = {
  line: 'its lines end with a carriage return alone',
  header: 'its header holds a carriage return alone',
  delimiter: 'its delimiter row holds a carriage return alone',
  'header delimiter': 'each of its header and its delimiter row holds a carriage return alone',
};
// A carriage return alone in a table's lines (`CR_IN`), as the reader and the writers name it: the reason,
// then the remedy - a line end where it ends the one line the header and the delimiter row stand on, and
// removed where it is one too many; `made` where GitHub makes a table there all the same.
const crWords = (crIn, made) => [`${CR_IN[crIn]}, which GitHub reads as a line end${made ? ' and the kit does not' : ''}`,
  crIn === 'line' ? 'end its lines with LF or CR LF' : crIn === 'header delimiter' ? 'remove the carriage returns' : 'remove the carriage return'];

/**
 * Why GitHub makes no table of a header over a delimiter row, as the reader read it: `[reason, remedy]`,
 * and a third, `shows`, where that is not what GitHub does - 'shifted' where it makes a table of it one
 * column off (a lazy header whose leading space, an empty first cell, makes the counts match), 'unknown'
 * where it may make one that no check can follow (a carriage return alone in either line, where GitHub
 * makes a table at that line all the same). Both were named as "heads no table" (the reader residuals:
 * a lazy header one column off; 'cr' given where only the delimiter row holds one).
 */
function notATable(why) {
  if (why.why === 'cells' && why.edge) {
    const char = spaceNamed(why.edge.code).replace(/^(?:an?|the) /, '');
    return [`its delimiter row has ${why.delimiter} cells and the header ${why.header}, as GitHub reads the ${char} `
      + `${why.edge.where === 'lead' ? 'before its first |' : 'past its last |'} as a cell of its own`, `remove the ${char}`];
  }
  if (why.why === 'cells') return [`its delimiter row has ${why.delimiter} cells and the header ${why.header}`, 'give the delimiter row one cell per column'];
  if (why.why === 'row') {
    return [`its header stands straight below the rows of another table (line ${why.table}), so GitHub reads it as one more row of that table`,
      'put a blank line above the header'];
  }
  if (why.why === 'lazy-header') {
    const holder = HOLDER[why.under] ?? HOLDER.item;
    if (why.shifted) {
      return [`its header stands below ${holder}'s paragraph with less indentation than its content, so GitHub takes it into that `
        + 'paragraph with its leading space, which it reads as an empty first cell, and the delimiter row, one cell longer than the '
        + 'header as written, makes a table of it with each column name one column right of its cells',
      "indent the header as the delimiter row is, and drop the delimiter row's extra cell", 'shifted'];
    }
    return [`its header stands below ${holder}'s paragraph with less indentation than its content, so GitHub `
      + 'reads it as more of that paragraph, and its leading space as an empty first cell', 'indent the header as the delimiter row is'];
  }
  if (why.why === 'cr') return why.made ? [...crWords(why.in, true), 'unknown'] : crWords(why.in, false);
  if (why.why === 'lazy' && why.under === 'footnote') {
    return ["its header and delimiter row stand below a footnote definition's paragraph with less indentation than its content "
      + '(4 spaces), so GitHub reads them as more of that paragraph', 'put a blank line above it, or indent it 4 spaces to keep it in the footnote'];
  }
  return NOT_A_TABLE[why.why] ?? NOT_A_TABLE.paragraph;
}

/**
 * Parse the first markdown table whose header starts with `header[0]`, or holds exactly its
 * columns, that GitHub shows as a table: outside the blocks `hiddenLines` finds hiding it, over a
 * delimiter row GitHub reads, and with the rows GitHub gives it; a header GitHub counts otherwise than the kit reads its
 * names is named at its line, as GitHub shows the table one column off them (the re-review of 287c45e, C68-F1). Where
 * no such table is found, a
 * header GitHub makes none of is named, once, with the reason; where one is, a second table with
 * its columns and rows that GitHub shows after it is named, once (F01's second-table residual). Returns `{ header, rows,
 * problems, found, line }`; `line` is the header's 1-based line, and every row carries its own.
 */
export function parseTable(text, header) {
  return readTable(text, header).out;
}

// Text the kit reads as GitHub shows it typed: ASCII letters, digits, spaces and the punctuation no inline syntax
// takes - no `<`, `&`, `\`, `*`, `_`, `` ` ``, `[`, `~`, `:` or `$` - as the gate compares a cell as text (ADR-0239).
// A line with no `|` straight under a table is a row only so (the reader gate's batch 4). GitHub shows more as typed -
// a letter past ASCII, an em dash, a `:` outside an emoji's name, a `!` - which the kit does not read so: a refusal on
// the safe side, whose words name the character (`plainBreaker`; the re-review of 4b51608, C60-F5).
const PLAIN_TEXT = /^[A-Za-z0-9 .,;'"?()+=/#@%-]*$/;
// `PLAIN_TEXT`'s punctuation, as the words list it.
const PLAIN_MARKS = ".,;'" + '"?()+=/#@%-';
// A character as the reader's words name one: in a code span where it is printable ASCII (U+0021 to U+007E), else by its
// code point, as one that prints as white space, as nothing or as a control would not show (the re-review of 4b51608,
// C60-F5 and F7).
const charNamed = (c) => (/^[!-~]$/.test(c) ? codeSpan(c) : `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
// A format character, which GitHub shows as nothing: a zero-width space, a joiner, a direction mark (`readTable`'s K12).
const FORMAT_CHAR = /\p{Cf}/u;
const FORMAT_CHARS = /\p{Cf}/gu;
// The first character of `text` that `PLAIN_TEXT` does not take, as the words name it.
const plainBreaker = (text) => charNamed([...text].find((c) => !PLAIN_TEXT.test(c)));
// The characters other than spaces and tabs of a line JavaScript's trim leaves empty - a no-break space, U+3000, U+FEFF -
// which GitHub reads as text, as the words name them: such a row was named by an empty code span (the re-review of
// 4b51608, C60-F7).
const trimmedAway = (line) => [...new Set(line)].filter((c) => c !== ' ' && c !== '\t').map(charNamed).join(' and ');

// The characters JavaScript's trim drops that GitHub neither skips before a row (it skips spaces and tabs there) nor trims
// off a cell's text (spaces and tabs alone): a vertical tab, a form feed, and the Unicode spaces, a no-break space first.
const JS_SPACE = new Set([11, 12, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009,
  0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]);
const SPACE_OR_TAB = (code) => code === 32 || code === 9;
const spaceNamed = (code) => (code === 11 ? 'a vertical tab' : code === 12 ? 'a form feed' : code === 0xa0 ? 'a no-break space'
  : `the space U+${code.toString(16).toUpperCase().padStart(4, '0')}`);

// The first code point of `text` GitHub shows otherwise than as it stands, or null: a C0 control but a tab, a line feed, a
// form feed or a carriage return, U+007F to U+009F, and the noncharacters (U+FDD0 to U+FDEF, and the last two of each plane).
// GitHub's gfm rendering showed a vertical tab and U+0001 as U+FFFD and its markdown rendering dropped them, and showed U+0092
// as U+FFFD in both (the re-review of c641676, C79-F8, rendered on 2026-11-26).
function replacedChar(text) {
  for (const c of text) {
    const p = c.codePointAt(0);
    if ((p < 32 && p !== 9 && p !== 10 && p !== 12 && p !== 13) || (p >= 0x7f && p <= 0x9f) || (p >= 0xfdd0 && p <= 0xfdef) || (p & 0xfffe) === 0xfffe) return c;
  }
  return null;
}

// Whether JavaScript's trim drops the character of code `code`: a space, a tab, or one of `JS_SPACE`.
const TRIMS = (code) => SPACE_OR_TAB(code) || JS_SPACE.has(code);

/**
 * A character the kit's trim drops at a row's edge where GitHub keeps it, `{ code, where }`, or null (the reader gate's
 * batch 5, and pages rendered in both modes on 2026-11-13). GitHub skips spaces and tabs before a row, and spaces, tabs,
 * vertical tabs and form feeds after a cell's `|`; it trims spaces and tabs alone off a cell's text. So before a row's
 * first `|`, a run of what JavaScript's trim drops, led by a vertical tab, a form feed or a no-break space (`JS_SPACE`), is
 * a cell of its own on GitHub, which shows the row's cells one column right of where the kit reads them (`where` 'lead');
 * and a vertical tab anywhere in such a run at the edge of a cell's text - at its end, at its start past what GitHub skips
 * after a `|`, or at the start of a line with no `|` before it - GitHub's gfm rendering shows as a replacement character
 * (U+FFFD) and its markdown rendering drops (`where` 'text'), where the kit reads the text without it. The whole run is
 * read: one character was, and a vertical tab beside a form feed or a no-break space was missed (the re-review of 287c45e,
 * C68-F8: K3, K3a, K3b and K3c, the ID shown with a U+FFFD in gfm). A `|` a backslash escapes divides no cells, as
 * `rowCells` reads it.
 */
function keptSpace(line) {
  let a = 0;
  while (a < line.length && SPACE_OR_TAB(line.charCodeAt(a))) a += 1;
  let b = a;
  while (b < line.length && TRIMS(line.charCodeAt(b))) b += 1;
  if (b > a && line[b] === '|') return { code: line.charCodeAt(a), where: 'lead' };
  // Each cell's text, from a `|` no backslash escapes past what GitHub skips there - or from the row's start - to the next
  // such `|` or the line's end, and the run of what JavaScript's trim drops at each of its two edges.
  let from = a;
  let afterPipe = false;
  for (let j = a; j <= line.length; j += 1) {
    if (j < line.length && !(line[j] === '|' && line[j - 1] !== BACKSLASH)) continue;
    let s = from;
    while (afterPipe && s < j && SPACECHAR(line[s])) s += 1;
    for (; s < j && TRIMS(line.charCodeAt(s)); s += 1) if (line.charCodeAt(s) === 11) return { code: 11, where: 'text' };
    for (let e = j; e > s && TRIMS(line.charCodeAt(e - 1)); e -= 1) if (line.charCodeAt(e - 1) === 11) return { code: 11, where: 'text' };
    from = j + 1;
    afterPipe = true;
  }
  return null;
}

// The character JavaScript's trim drops at the edge of a header's `text` as GitHub read it (past the markers of the blocks
// holding it and the spaces and tabs before it) that GitHub reads as a cell of its own, as `rowCells` counts them,
// `{ code, where }`, or null: a run of such characters before its first `|` ('lead', `keptSpace`), or past its last `|`,
// past the spaces, tabs, vertical tabs and form feeds GitHub skips there ('trail'). The kit's names hold neither (the
// re-review of 287c45e, C68-F1: WB8R, a no-break space before the first `|`; WB8T, one past the last).
function edgeSpace(text) {
  const kept = keptSpace(text);
  if (kept?.where === 'lead') return kept;
  let i = cellEnd(text, 0);
  while (i < text.length) {
    let j = i;
    while (j < text.length && (text[j] !== '|' || (j > i && text[j - 1] === BACKSLASH))) j += 1;
    const pipe = cellEnd(text, j);
    if (pipe) {
      i = j + pipe;
      continue;
    }
    for (let k = i; k < text.length; k += 1) if (!TRIMS(text.charCodeAt(k))) return null;
    return JS_SPACE.has(text.charCodeAt(i)) ? { code: text.charCodeAt(i), where: 'trail' } : null;
  }
  return null;
}

// `parseTable`, with the lines it read and what `hiddenLines` said of them, for the writers.
// Whether the line `line` of the closed block `by` (`first`, its first line) is a line of text the block holds, which GitHub
// shows as no Markdown (the reader gate's batch 6, form (a)): a line past its first - the line a block opens on is its own,
// `<!-- prettier-ignore-end -->` or a fence's info string - with something left before its end marker, and not led by a
// `|` (a table's line, a copy kept for the record). A fence's line of its marker alone is its end.
const BLOCK_END = { 2: '-->', 3: '?>', 4: '>', 5: ']]>' };
const RAW_END = new RegExp('</(?:script|pre|style|textarea)>', 'i');
function blockText(by, line, first) {
  if (first) return false;
  const s = line.trim();
  if (by.kind === 'fence') return s !== '' && !s.startsWith('|') && !/^(?:`{3,}|~{3,})$/.test(s);
  const type = by.kind === 'comment' ? 2 : by.type;
  const end = type === 1 ? s.search(RAW_END) : s.indexOf(BLOCK_END[type]);
  const left = (end >= 0 ? s.slice(0, end) : s).trim();
  return left !== '' && !left.startsWith('|');
}

// The step for the second line of a row an editor wrapped: the two for a row and for prose each led to a finding that sent the reader back
// (the phase-2 review of the reader, 2026-12-26, F11).
const OR_JOIN = ', or join it to the row above if that row runs on in it';

// A cell's text as a person reads it, to compare a name or an id by: its emphasis, code and link syntax and what GitHub shows
// as nothing dropped, any dash a hyphen.
const plainCell = (text) => shownText(unlink(text)).replace(/[*_`~\p{Cf}]/gu, '').replace(/\p{Pd}/gu, '-').replace(/\s+/g, ' ').trim();

// The letters of a table's ids: `U` in a contract, `E` in an evidence file, and in a map those its rows (`ids`) use, as a map's
// may be any: a table of `RFC-9110` beside a map of `D-1` holds none of the map's.
function idLetters(header, ids) {
  if (header[1] === 'Unknown') return ['U'];
  if (header[1] === 'Retrieved') return ['E'];
  return [...new Set(ids.flatMap((id) => /^([A-Z]+)-\d+$/.exec(id)?.[1] ?? []))];
}

function readTable(text, header) {
  const out = { header: [...header], rows: [], problems: [], found: false, line: 0 };
  if (!text) return { out, lines: null, read: null };
  const lines = String(text).split(/\r?\n/);
  // A table in a code block or an HTML comment is shown as code or hidden, so it is not the table.
  // An archived CLOSED copy of the unknowns table commented out above the live one was read in its
  // place, and the live table's OPEN unknown passed the gate (independent audit 2026-11-04, F01).
  // Nor is a header GitHub makes no table of: it was read with its rows wherever it stood
  // (re-review of #441, 2026-11-07).
  const read = hiddenLines(lines);
  const hidden = read.at;
  const done = { out, lines, read };
  let start = -1;
  let refused = -1;
  let cut = -1;
  let noted = -1;
  // A header a block never closed hides is named (F3): one in the body before one in a footnote
  // definition, which GitHub shows below it, and below a cut-off comment the first below the cut,
  // which GitHub would show once the comment is closed, before one the comment was written to hide.
  const rank = (j) => (read.note[j] ? 0 : read.open.runaway && j + 1 >= read.open.runaway ? 2 : 1);
  // Where GitHub shows a line: the body by line, then the footnotes in their order.
  const place = (j) => (read.note[j] ? [1, read.note[j].order, j] : [0, j, 0]);
  const earlier = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  for (let i = 0; i < lines.length; i += 1) {
    if (!headerAt(lines, i, header)) continue;
    if (hidden[i]) {
      if (read.open && hidden[i] === read.open && (cut < 0 || rank(i) > rank(cut))) cut = i;
      continue;
    }
    if (read.heads[i] !== true) {
      if (refused < 0) refused = i;
      continue;
    }
    // GitHub shows the footnotes below the body, in the order of their first reference: a table in
    // one is the first GitHub shows only when the body holds none (F2).
    if (read.note[i]) {
      if (noted < 0 || read.note[i].order < read.note[noted].order) noted = i;
      continue;
    }
    start = i;
    break;
  }
  if (start < 0) start = noted;
  // The first table GitHub makes with this header, read or passed over, that no check can tell it
  // shows or hides: a tag or a comment hiding it GitHub may close earlier, or one an HTML block above
  // it may leave open on GitHub alone (`doubtOf`). A pipeless one a tag hid was not judged at all, and
  // the table read after it passed (commit G).
  let doubt = -1;
  for (const t of read.tables) {
    if (t.cr || !read.doubtOf(t.line)) continue;
    if (!headerAt(lines, t.line, header) && !namesHeader(splitRow(t.text.trim()), header)) continue;
    if (doubt < 0 || earlier(place(t.line), place(doubt)) < 0) doubt = t.line;
  }
  // A reference whose label holds an entity name the kit does not know may name a definition GitHub
  // shows, or none, and so moves the footnotes it shows: where the table is looked for among them, no
  // check can tell which one GitHub shows it in (re-review of dde656a).
  const u = read.uncertain;
  if (u && (start < 0 || read.note[start]) && lines.some((_, i) => (read.note[i] || hidden[i]?.kind === 'footnote') && headerAt(lines, i, header))) {
    done.uncertain = u;
    out.problems.push({
      kind: 'table-split',
      line: u.line,
      detail: `\`${u.ref}\` refers to a footnote by a label holding \`${u.name}\`, which GitHub reads as a character if it names `
        + 'an HTML entity, and the kit knows too few entities to tell, so no check can tell which footnote GitHub shows the '
        + 'table in - write the character itself or a numeric reference',
      text: lines[u.line - 1].trim(),
    });
    if (start < 0) return done;
  }
  // Such a table before the one the checks read, or that one itself, or one where none is read: no
  // check can tell which one GitHub shows first (commit G).
  if (doubt >= 0 && (start < 0 || earlier(place(doubt), place(start)) <= 0)) {
    const [reason, remedy] = doubtWords(read.doubtOf(doubt));
    const same = doubt === start;
    const before = start >= 0 && !same ? start + 1 : 0;
    out.problems.push({
      kind: 'table-split',
      line: doubt + 1,
      detail: `\`${lines[doubt].trim().slice(0, 40)}\` cannot be judged: ${reason}, so no check can tell whether GitHub shows it`
        + `${before ? ` before the table at line ${before} that the checks read` : ''} - ${remedy}`,
      text: lines[doubt].trim(),
    });
    done.doubt = { line: doubt + 1, reason, remedy, before, same };
    if (start < 0) return done;
  }
  // The character before the header's first `|` that GitHub reads as a column of its own, as the rows' words name it.
  let headLead = null;
  let ownNames = [];
  if (start >= 0) {
    out.header = headerAt(lines, start, header);
    // Each cell is kept by its column's own name, in whatever letter case the header spells it: under `| id | retrieved |` the table was
    // found and no row of it read, and a run wrote every row again (the phase-2 review of the reader, 2026-12-26, F3).
    ownNames = out.header.map((name) => header.find((own) => own.toLowerCase() === name.trim().toLowerCase()) ?? name);
    out.found = true;
    out.line = start + 1;
    // GitHub's table at the header's line, its header as GitHub read it - past the markers of the blocks holding it, the
    // spaces and tabs before it and a first line's byte-order mark (`read.tables`): where GitHub counts its cells otherwise
    // than the names the kit reads, for a character JavaScript's trim drops at its edge, which GitHub reads as a column of
    // its own (`edgeSpace`), or keeps a vertical tab at the edge of a name (`keptSpace`), GitHub shows the table otherwise
    // than the kit reads it, rows or none (the re-review of 287c45e, C68-F1: WB8R, WB8V and WB8F, every row one column left
    // of its names in both modes; WB8E, with no row; WB8T, a column past the names; HV1, `ID` and a replacement character
    // in gfm). It is refused at the header, the character named (`off`, words of its own in `tableHiddenError`); a header
    // on a file's first line past a byte-order mark is read, as GitHub skips the mark (BOM1, shown so).
    const made = read.tables.find((t) => t.line === start && !t.cr);
    const k = made ? rowCells(made.text) : out.header.length;
    const edge = !made ? null : k !== out.header.length ? edgeSpace(made.text) ?? { where: 'count' } : keptSpace(made.text);
    if (edge) {
      const head = `\`${crFree(lines[start].trim()).slice(0, 40)}\``;
      const named = edge.code === undefined ? '' : spaceNamed(edge.code);
      const char = named.replace(/^(?:an?|the) /, '');
      if (edge.where === 'lead') headLead = char;
      out.problems.push({
        kind: 'table-split',
        line: start + 1,
        off: true,
        detail: edge.where === 'lead'
          ? `${head} starts with ${named} before its first |, which GitHub reads as a column of its own before the names the kit `
            + `reads, so it shows a row that starts with | one column left of its names - remove the ${char} and the delimiter row's extra cell`
          : edge.where === 'trail'
            ? `${head} ends with ${named} past its last |, which GitHub reads as a column of its own past the names the kit reads `
              + `- remove the ${char} and the delimiter row's extra cell`
            : edge.where === 'text'
              ? `${head} holds ${named} at the edge of a column's name, which GitHub's gfm rendering shows as a replacement `
                + `character (U+FFFD) and its markdown rendering drops, so GitHub does not show that name as the kit reads it - remove the ${char}`
              : `${head} holds ${k} cells as GitHub reads it, and the kit reads ${out.header.length} names in it, so GitHub shows the `
                + 'table otherwise than the kit reads it - write it with one | before each name and one after the last',
        text: lines[start].trim(),
      });
    }
    // A column of this table's named twice: GitHub shows both, and a row's cells are kept by name, so the last was read alone,
    // CLOSED beside an OPEN the first shows (Fable's review, 2026-12-24, F-46). A name no check reads may repeat.
    const twice = header.find((name) => out.header.filter((held) => plainCell(held).toLowerCase() === name.toLowerCase()).length > 1);
    if (twice) {
      out.problems.push({
        kind: 'table-split',
        line: start + 1,
        off: true,
        detail: `\`${crFree(lines[start].trim()).slice(0, 40)}\` names the column ${twice} twice, and GitHub shows both while a check reads one - keep one`,
        text: lines[start].trim(),
      });
    }
    // A table with this header that GitHub shows before this one - the body by line, then the
    // footnotes in their order - and that the header search passes over holds rows no check reads,
    // and a row written to this one could repeat an id it holds; one whose lines a carriage return
    // alone ends could stand anywhere (re-review of dde656a, F-1).
    let unread = null;
    for (const t of read.tables) {
      if (!t.cr && (hidden[t.line] || headerAt(lines, t.line, header) || read.doubtOf(t.line))) continue;
      if (!namesHeader(splitRow(t.text.trim()), header)) continue;
      if (!t.cr && earlier(place(t.line), place(start)) >= 0) continue;
      if (!unread || earlier(place(t.line), place(unread.line)) < 0) unread = t;
    }
    if (unread) {
      const shape = unreadShape(unread, lines);
      const line = unread.line + 1;
      const [reason, remedy] = unreadWords(unread, shape);
      const head = `\`${crFree(lines[unread.line].trim()).slice(0, 40)}\`${onGitHub(unread)}`;
      out.problems.push({
        kind: 'table-split',
        line,
        detail: unread.cr
          ? `${head} cannot be judged: ${reason}, so no check can tell whether GitHub shows it before the table at line ${start + 1} `
            + `that the checks read - ${remedy}`
          : `${head} is shown on GitHub before the table at line ${start + 1} that the checks read, but no check reads it: `
            + `${reason} - ${remedy}`,
        text: lines[unread.line].trim(),
      });
      done.unread = { line, ...(onGitHub(unread) ? { gline: unread.gline } : {}), shape, before: start + 1, ...(unread.crIn ? { crIn: unread.crIn } : {}) };
    }
    // A second table with this one's columns that GitHub shows after it - the body by line, then the
    // footnotes in their order - holds rows no check reads: the gate judged the first only, and a row
    // written to it could repeat an id the second holds (F01's second-table residual). So may one with a column renamed or
    // added (`whyNamed`): led by `ID` as this one is, or, before it or after it, with an id in its first column that this one
    // lacks, a row no check reads, or with one it holds and a Status of its own, a second state of that row. Only the same
    // columns were asked for, and a second table of OPEN unknowns with one more column passed (Fable's review, 2026-12-24,
    // F-21; ADR-0206, amended). Decisions keyed by this one's ids are another table, and so is one that cites them later on.
    // One with no row holds nothing unread; one a tag or a comment hides
    // that GitHub may show cannot be judged, unless a table before it is named so already: decision 8
    // names the first in doubt, and its remedy settles the rest (ADR-0203; ADR-0206).
    const columns = new Set(out.header.map((name) => name.trim().toLowerCase()));
    const sameColumns = (cells) => {
      const names = cells.map((name) => name.trim().toLowerCase());
      return names.length === out.header.length && new Set(names).size === names.length && names.every((name) => columns.has(name));
    };
    const byId = header[0] === 'ID';
    // The id a cell begins with, past tags and marks: `U-02 (new)` and `<b>U-02</b>` are the row U-02 to a reader, and hid it from
    // every check. The table read holds the ids of its ID column, wherever that stands: read from its first, notes on its own rows
    // were refused, and a second GAP row passed (the phase-2 review of the reader, 2026-12-26, F21 and F5).
    const idOf = (cell) => /^[^\p{L}\p{N}]*([A-Z]+-\d+)(?![\p{L}\p{N}-])/u.exec(plainCell(untagged(cell)).toUpperCase())?.[1] ?? '';
    const idAt = out.header.findIndex((name) => plainCell(name).toUpperCase() === 'ID');
    const rowIds = new Set(byId ? lines.filter((_, k) => read.rowOf[k] === start).map((line) => idOf(splitRow(line)[idAt] ?? '')) : []);
    const letters = byId ? idLetters(header, [...rowIds]) : [];
    const states = header.includes('Status');
    // Why a table of other columns is named beside this one, or '' for one about something else.
    const whyNamed = (names, leads) => {
      const ids = leads.map(idOf).filter((id) => letters.includes(/^(.+)-\d+$/.exec(id)?.[1]));
      const lacked = ids.find((id) => !rowIds.has(id));
      if (lacked) return `with the id ${lacked} in its first column, which that table lacks`;
      if (ids.length && states && names.includes('status')) return `with the id ${ids[0]} in its first column and a Status of its own`;
      return byId && names[0] === 'id' ? 'its first column named ID as well' : '';
    };
    let second = null;
    for (const t of read.tables) {
      if (t.cr || !t.rows || t.line === start) continue;
      if (second && earlier(place(t.line), place(second.line)) > 0) continue;
      const maybe = read.doubtOf(t.line);
      if (maybe ? done.doubt : hidden[t.line]) continue;
      const names = splitRow(t.text.trim());
      const after = earlier(place(t.line), place(start)) > 0;
      // One led by `ID` before the table read is `unread` or `doubt`, above.
      if (after ? sameColumns(names) : namesHeader(names, header)) { if (after) second = { line: t.line, maybe }; continue; }
      const why = whyNamed(names.map((name) => plainCell(name).toLowerCase()), t.leads);
      if (why) second = { line: t.line, maybe, why };
    }
    if (second) {
      const at = second.line + 1;
      const { why } = second;
      const head = `\`${lines[second.line].trim().slice(0, 40)}\` heads ${why ? 'another table beside' : 'a second table with the columns of'} the table at line `
        + `${start + 1} that the checks read${why ? `, ${why}` : ''}`;
      const other = why ? { why } : {};
      const forms = letters.map((l) => `${l}-<number>`).join(' or ');
      const move = why ? `move the rows meant for the table at line ${start + 1} into it; a table of something else needs a first column that is not named ID`
        + `${forms && ` and holds no ${forms} that table lacks`}${forms && states ? ', and no Status column beside one it holds' : ''}; a copy kept for the `
        + 'record goes in an HTML comment' : '';
      let detail;
      if (second.maybe) {
        const [reason, remedy] = doubtWords(second.maybe);
        detail = `${head}, and cannot be judged: ${reason}, so no check can tell whether GitHub shows it - ${remedy}`;
        done.second = { line: at, table: start + 1, reason, remedy, ...other };
      } else {
        detail = `${head}, and GitHub shows both, but no check reads this one - ${move || `move its rows into the table at line `
          + `${start + 1} and remove this header, or put the table in an HTML comment if it is a copy kept for the record`}`;
        done.second = { line: at, table: start + 1, ...other, ...(why ? { move } : {}) };
      }
      out.problems.push({ kind: 'table-split', line: at, detail, text: lines[second.line].trim() });
    }
    // A later table the header search would take as well - led by `ID`, or with the header's columns - that GitHub does
    // not show as a table - with the rest of the file, a block that is never closed holding it, or inside an HTML block -
    // or may hide (`doubtOf`): the checks read the table above it, while the file may mean the later one, which no check
    // reads (the reader gate's batch 2: an archived copy or another table led by `ID` above the live one; ADR-0203,
    // amended 2026-11-10). One a comment that is closed holds, or a closed fence, is a copy kept for the record or an
    // example, and shown so. One GitHub may show is named only where no table before it is in doubt already: decision 8
    // names the first in doubt, and its remedy settles the rest (as a second table's, ADR-0206).
    // A block of type 1 or 3 to 5 that ends at its end tag or marker - `<pre>`, `<script>`, a `<?` - holds a copy or an
    // example GitHub shows as text, as a closed fence does: a blank line, the remedy below, does not end it (the fresh-eyes
    // review of 80f74ad, F6). One a list item or a block quote leaves open at the end of the file hides it (`tail`, F4).
    // But a closed block holds a copy so only where it holds nothing else past its first line, which is not read - the
    // `<!--`, the fence and its info string, or the start tag, and what follows them there - but the table, blank lines,
    // and on its last line its end marker alone (`holdsMore`): a caption on the first line is not read, one on a line of
    // its own is, and two tables in one block refuse each other (the re-review of 4b51608, C60-F3). One that holds other
    // text as well - the sentinel GitHub hid in a `<script>` closed only below it, or
    // showed in a `<pre>` - took in what the file wrote around the table, as one never closed does, and may hold the
    // table the file means (the reader gate's batch 4: a `<SCRIPT` below the table read, closed by a `</script>` past the
    // live table and the sentinel; GitHub showed the table read and hid the rest, in both modes).
    const ENDS = { comment: /^--!?>$/, 1: /^<\/(?:pre|script|style|textarea)>$/i, 3: /^\?>$/, 4: /^>$/, 5: /^\]\]>$/ };
    // The lines of each such block past its first that are not blank and not, on its last line, its end marker alone,
    // read once a block.
    // A header with one of those lines above it gets the first of them at once, as the scan of its rows would give it;
    // every header past the first such line has one, so the rows are read for two headers of a block at most, and many
    // tables in one block are read in linear time - each header's rows were read to the block's end where no blank line
    // parted them (the re-review of 4b51608, C60-F4).
    const held = new Map();
    const holdsMore = (i) => {
      const by = hidden[i];
      const kind = by?.kind;
      if (!(kind === 'comment' || kind === 'fence' || kind === 'indented' || (kind === 'html' && by.type <= 5))) return -1;
      if (!held.has(by)) {
        // From its start - a comment may start on a line of the HTML block before it - to its last line.
        const first = by.line - 1;
        let last = i;
        while (last + 1 < lines.length && hidden[last + 1] === by) last += 1;
        const text = [];
        for (let k = kind === 'indented' ? first : first + 1; k <= last; k += 1) {
          const t = lines[k].trim();
          if (t === '') continue;
          if (k === last && (kind === 'fence' ? /^(`{3,}|~{3,})$/.test(t) : kind !== 'indented' && ENDS[kind === 'html' ? by.type : kind].test(t))) continue;
          text.push(k);
        }
        held.set(by, text);
      }
      const text = held.get(by);
      if (text.length && text[0] < i) return text[0];
      let rows = i + 2;
      while (rows < lines.length && hidden[rows] === by && lines[rows].trim() !== '' && lines[rows].includes('|')) rows += 1;
      for (const k of text) if (k < i || k >= rows) return k;
      return -1;
    };
    let later = -1;
    const hides = (i) => {
      const by = hidden[i];
      if (by && (by === read.open || by === read.tail || (by.kind === 'html' && by.type >= 6))) return true;
      if (by && holdsMore(i) >= 0) return true;
      if (done.doubt) return false;
      if (!by) return read.heads[i] === true && Boolean(read.doubtOf(i));
      return by.kind === 'tag' || (by.kind === 'comment' && Boolean(read.doubtOf(i)));
    };
    // A header GitHub reads past a carriage return alone in a line of such a block is one too (`crHeaderAt`).
    for (let i = 0; !second && i < lines.length; i += 1) {
      if (i === start || !(headerAt(lines, i, header) || crHeaderAt(lines, i, header)) || earlier(place(i), place(start)) <= 0 || !hides(i)) continue;
      if (later < 0 || earlier(place(i), place(later)) < 0) later = i;
    }
    if (later >= 0) {
      const by = hidden[later];
      const maybe = !by || by.kind === 'comment' ? read.doubtOf(later) : by.kind === 'tag' && by !== read.open ? read.doubtOf(later) ?? { record: by, closer: -1 } : null;
      const more = maybe || by === read.open || by === read.tail ? -1 : holdsMore(later);
      const [reason, remedy] = maybe ? doubtWords(maybe)
        : by === read.open && by.runaway ? [`an HTML comment that starts at line ${by.line} is cut off at line ${by.runaway}, where the block `
          + 'holding it ends, and GitHub leaves it open to the end of the file', 'close the comment inside its block']
          : by === read.open || by === read.tail ? [`${blockNamed(by)} is never closed, and the rest of the file is in it on GitHub`, 'close it where it should end']
            : more >= 0 ? [`it stands inside ${blockNamed(by)}, which holds the text at line ${more + 1} as well, and GitHub shows nothing the block `
              + 'holds as Markdown, so the block may hold the table the file means and the text written with it',
            'leave nothing but the table in the block if it is a copy kept for the record, or take the table out of the block if it is the one the file means']
              : [`it stands inside ${blockNamed(by)}, which GitHub writes out as it stands and not as a table`,
                'end the HTML block with a blank line above the table'];
      // One GitHub reads past a carriage return alone is named by that line, at the line GitHub counts it at too.
      const cr = headerAt(lines, later, header) ? null : crHeaderAt(lines, later, header);
      let gline = 1 + (cr ? cr.k : 0);
      for (let j = 0; cr && j < later; j += 1) gline += read.segs[j];
      const head = cr ? `\`${cr.text.trim().slice(0, 40)}\`${GITHUB_LINE(gline)}` : `\`${lines[later].trim().slice(0, 40)}\``;
      out.problems.push({
        kind: 'table-split',
        line: later + 1,
        detail: `${head} heads a table after the table at line ${start + 1} that the checks read, and `
          + `${maybe ? 'cannot be judged' : 'GitHub does not show it as a table'}: ${reason}, so no check can tell which of the two the file means - ${remedy}`,
        text: lines[later].trim(),
      });
      done.later = { line: later + 1, table: start + 1, reason, remedy, maybe: Boolean(maybe) };
    }
    // The end of the file past the table read, which GitHub does not show as Markdown: a block the body never
    // closes that starts below the table and takes in the rest - a comment, a tag, a fence, an HTML block of type 1,
    // 3, 4 or 5, a comment cut off where its block ends - or decision 8's doubt there (`endUnsure`: raw HTML that
    // leaves the browser in a comment or a quoted value, an `<svg>` or a `<math>` left open past a break or a void
    // element, ...). The checks read the table, and no check can tell what the file means past it (the lead's
    // decision 10; ADR-0203, amended 2026-11-10). A fence or a `<pre>` shows the rest as code or as text, but no
    // paragraph, heading or table in it.
    // A block a list item or a block quote leaves open at the end of the file is read so too (`tail`; the fresh-eyes
    // review of 80f74ad, F4). Past the body, GitHub shows the footnotes, in the order of their first reference: what one
    // leaves open or in doubt hides the rest of it and the footnotes after it (`noteEnd`), wherever the definitions
    // stand in the file - past the table read in GitHub's order, the table in the body or in a footnote before it. And
    // a footnote definition GitHub drops - nothing refers to it, a reference in raw HTML being none, or it repeats a
    // label - is text of the file past the table that GitHub never shows (the reader gate's batch 3; ADR-0203, amended
    // 2026-11-10).
    if (!second && later < 0 && !done.doubt) {
      let last = start + 1;
      while (last + 1 < lines.length && read.rowOf[last + 1] === start) last += 1;
      const { open, tail, endUnsure: u, noteEnd } = read;
      const block = open ?? tail;
      const hiding = block && block.line - 1 > last ? block : null;
      const maybe = u && u.line - 1 > last && (!hiding || u.line < hiding.line) ? u : null;
      // A footnote's construct hides what GitHub would show after it there: one with nothing but blank lines after it hides
      // nothing (`shownAfter`).
      const foot = read.note[start];
      const shownAfter = (end) => lines.some((l, k) => read.note[k] && l.trim() !== ''
        && (read.note[k].order > end.foot.order || (read.note[k] === end.foot && k > end.line - 1)));
      const noted = !hiding && !maybe && noteEnd && (!foot || noteEnd.foot.order > foot.order || (noteEnd.foot === foot && noteEnd.line - 1 > last))
        && shownAfter(noteEnd) ? noteEnd : null;
      let dropped = null;
      for (let k = last + 1; !hiding && !maybe && !noted && !dropped && k < lines.length; k += 1) if (hidden[k]?.kind === 'footnote') dropped = hidden[k];
      if (noted) {
        const shows = 'GitHub shows the footnotes below the body, in the order of their first reference, and';
        const [said, remedy] = noted.maybe ? doubtWords({ record: noted.record, closer: -1, after: noted.line, why: noted.why })
          : [`${blockNamed(noted.record)} is left open, which hides what GitHub shows after it there`, 'close it inside its footnote definition'];
        const reason = noted.maybe && noted.record.note ? `${shows} ${said}` : `${shows} in the footnote definition at line ${noted.foot.line} ${said}`;
        out.problems.push({
          kind: 'table-split',
          line: noted.line,
          detail: `the footnotes past the table at line ${start + 1} that the checks read ${noted.maybe ? 'cannot be judged' : 'are not shown as Markdown on GitHub'}: `
            + `${reason}${noted.maybe ? ', so no check can tell whether GitHub shows them' : ''} - ${remedy}`,
          text: lines[noted.line - 1].trim(),
        });
        done.end = { line: noted.line, table: start + 1, reason, remedy, maybe: noted.maybe, foot: noted.foot.line };
      } else if (dropped) {
        const reason = `${blockNamed(dropped)}, which GitHub drops`;
        const remedy = dropped.repeats ? 'give it a label of its own, or remove it' : 'refer to it from the text, or remove it';
        out.problems.push({
          kind: 'table-split',
          line: dropped.line,
          detail: `the end of the file past the table at line ${start + 1} that the checks read is not all shown on GitHub: ${reason} - ${remedy}`,
          text: lines[dropped.line - 1].trim(),
        });
        done.end = { line: dropped.line, table: start + 1, reason, remedy, maybe: false, dropped: true };
      }
      // A block GitHub closes that opens next below the table read, glued under its last row or past blank lines only, and
      // holds a line of text: a fence, or an HTML block of type 1 to 5 - a `<pre>`, a `<script>`, a comment (the reader
      // gate's batch 6: g3-b6-1603, a fence glued under the last row that the line after the table stands inside, hidden in
      // both modes, was judged; g3-b6-1715, a `<script>`). The reader cannot tell which line the file means to follow the
      // table, and GitHub shows nothing the block holds as Markdown, so the end of the file is refused (the owner's decision
      // of 2026-11-26: fail closed). A block that holds no line but a table's - a copy kept for the record - is not; nor is one
      // past a line of text or a heading, which the file shows after the table.
      let closed = null;
      if (!hiding && !maybe) {
        let k = last + 1;
        while (k < lines.length && lines[k].trim() === '') k += 1;
        const by = k < lines.length ? hidden[k] : null;
        if (by && by.line === k + 1 && (by.kind === 'fence' || by.kind === 'comment' || (by.kind === 'html' && by.type <= 5))) {
          for (let j = k; !closed && j < lines.length && hidden[j] === by; j += 1) if (blockText(by, lines[j], j === k)) closed = { by, at: j + 1 };
        }
      }
      if (closed) {
        const reason = `${blockNamed(closed.by)} opens below the table and holds the text at line ${closed.at}, and GitHub shows nothing the block holds as Markdown`;
        const remedy = 'take the text out of the block, or write a line of text between the table and the block';
        out.problems.push({
          kind: 'table-split',
          line: closed.by.line,
          detail: `the text below the table at line ${start + 1} that the checks read is not shown as Markdown on GitHub: ${reason}, so no check can `
            + `tell whether the file means that text to follow the table - ${remedy}`,
          text: lines[closed.by.line - 1].trim(),
        });
        done.end = { line: closed.by.line, table: start + 1, reason, remedy, maybe: false, closed: closed.at };
      }
      if (hiding || maybe) {
        const at = maybe ? maybe.line : hiding.line;
        const [reason, remedy] = maybe ? doubtWords({ record: maybe.record, closer: -1, after: maybe.line, why: maybe.why })
          : hiding.runaway ? [`an HTML comment that starts at line ${hiding.line} is cut off at line ${hiding.runaway}, where the `
            + 'block holding it ends, and GitHub leaves it open to the end of the file', 'close the comment inside its block']
            : [`${blockNamed(hiding)} is never closed, and the rest of the file is in it on GitHub`, 'close it where it should end'];
        out.problems.push({
          kind: 'table-split',
          line: at,
          detail: `the end of the file past the table at line ${start + 1} that the checks read ${maybe ? 'cannot be judged' : 'is not shown as Markdown on GitHub'}: `
            + `${reason}${maybe ? ', so no check can tell whether GitHub shows it' : ''} - ${remedy}`,
          text: lines[at - 1].trim(),
        });
        done.end = { line: at, table: start + 1, reason, remedy, maybe: Boolean(maybe) };
      }
    }
  } else {
    // No table is read, so no check reads a row: the header that is not one is named, with why.
    const named = refused >= 0 ? refused : cut;
    if (named < 0) {
      // A table GitHub makes whose header holds this table's names but for a character GitHub shows as nothing - a format
      // character, a zero-width space first - is shown as this table, and no check reads it: a writer started a second
      // table below it (the re-review of 287c45e, C68-F9: K12, a U+200B before `ID`). It is named, with the character
      // (`invisible`, words of its own in `tableHiddenError`).
      // The characters are taken out of the whole line, so one before its first `|` - a cell of its own on GitHub, which
      // shows the names one column right - is read too (the re-review of c641676, C79-F7: H1, a U+200B there).
      const look = read.tables.find((t) => !t.cr && !hidden[t.line] && FORMAT_CHAR.test(t.text)
        && namesHeader(splitRow(t.text.replace(FORMAT_CHARS, '').trim()).map((cell) => cell.trim()), header));
      if (look) {
        const pipe = look.text.indexOf('|');
        const lead = pipe > 0 && FORMAT_CHAR.test(look.text.slice(0, pipe));
        const said = charNamed((lead ? look.text.slice(0, pipe) : look.text).match(FORMAT_CHAR)[0]);
        out.problems.push({
          kind: 'table-split',
          line: look.line + 1,
          detail: `\`${crFree(lines[look.line].trim()).slice(0, 40)}\` heads a table GitHub shows with the names of this table, and no check `
            + `reads it: its header ${lead ? `starts with ${said} before its first |, which GitHub reads as a cell of its own and shows as `
              + 'nothing, so it shows the names one column right of where the kit reads them' : `holds ${said}, which GitHub shows as nothing`} - remove the ${said}`,
          text: lines[look.line].trim(),
        });
        done.invisible = { line: look.line + 1, char: said, ...(lead ? { lead: true } : {}) };
      }
      return done;
    }
    const head = lines[named].trim();
    const head40 = crFree(head).slice(0, 40);
    let detail;
    if (refused >= 0) {
      // GitHub may make a table of it all the same, one column off or past a carriage return alone, which
      // "heads no table" said it did not (`notATable`'s `shows`).
      const [reason, remedy, shows] = notATable(read.heads[named]);
      const lead = `\`${head40}\`${onGitHub(read.tables.find((t) => t.line === named))}`;
      detail = shows === 'shifted' ? `${lead} heads a table GitHub shows one column off: ${reason} - ${remedy}`
        : shows === 'unknown' ? `${lead} cannot be judged: ${reason}, so no check can tell whether GitHub shows it - ${remedy}`
          : `${lead} heads no table on GitHub: ${reason} - ${remedy}`;
    } else if (read.note[named]) {
      // A comment the body leaves open hides the footnotes, which GitHub shows below the body.
      const cause = read.open.runaway
        ? `an HTML comment that starts at line ${read.open.line} is cut off at line ${read.open.runaway}, where the block `
          + 'holding it ends, and left open to the end of the page, so no check reads the table - close the comment inside its block'
        : `${blockNamed(read.open)} is never closed, so the rest of the page is in it and no check reads the table - `
          + 'close it where it should end';
      detail = `\`${head40}\` is hidden on GitHub: it stands in a footnote definition, which GitHub shows below `
        + `the body, and ${cause}`;
    } else if (read.open.runaway) {
      detail = `\`${head40}\` is hidden on GitHub: an HTML comment that starts at line ${read.open.line} is cut off `
        + `at line ${read.open.runaway}, where the block holding it ends, and GitHub leaves it open to the end of the file, `
        + 'so no check reads the table - close the comment inside its block';
    } else {
      const shown = { fence: 'is shown as code', html: 'is not shown as a table' }[read.open.kind] ?? 'is hidden';
      detail = `\`${head40}\` ${shown} on GitHub: `
        + `${blockNamed(read.open)} is never closed, so the rest of the file is in it on GitHub and no check reads the table - `
        + 'close it where it should end';
    }
    // What hides it, kept for a check that names the table lost: the block, from the line it starts at, and
    // how to close it - "restore the file" was the evidence table's remedy (the review of #441, finding 3).
    const note = Boolean(read.note[named]);
    const hiddenBy = refused >= 0 ? null : read.open.runaway
      ? { block: `${note ? 'in a footnote definition, which GitHub shows below the body, past' : 'below'} an HTML comment that starts at `
          + `line ${read.open.line} and is cut off at line ${read.open.runaway}, where the block holding it ends, which GitHub leaves `
          + `open to the end of the ${note ? 'page' : 'file'}`, close: 'close the comment inside its block' }
      : { block: `${note ? 'in a footnote definition, which GitHub shows below the body, inside' : 'in'} ${blockNamed(read.open)}, `
          + 'which is never closed', close: 'close it where it should end' };
    out.problems.push({ kind: 'table-split', line: named + 1, detail, text: head, ...(hiddenBy ? { hiddenBy } : {}) });
    return done;
  }

  // GFM makes a row's outer pipes optional, so `E-03 | ... |` straight below a row renders as
  // the next row on GitHub. It ended the table here, and every later row was named as standing
  // after a blank line that was not there (#331). A line GitHub reads as a row of this table
  // (`rowOf`) that holds a `|` and splits to the header's cells is a row; one that starts a block
  // of its own is not, below the table either; the header and separator are still found by their
  // pipes, since the scaffold writes them that way.
  const startsBlock = (text) => /^(#{1,6}\s|>|`{3}|~{3}|<|[-*+]\s|\d{1,9}[.)]\s)/.test(text);
  const pipeBearing = (text) => text !== '' && !startsBlock(text) && !isSeparator(text) && /(^|[^\\])\|/.test(text);
  const rowShaped = (text) => text.startsWith('|') || (pipeBearing(text) && splitRow(text).length === out.header.length);
  const noPipe = (text) => !/(^|[^\\])\|/.test(text);
  let end = lines.length;
  for (let i = start + 2; i < lines.length; i += 1) {
    const line = lines[i];
    // A line shaped like a delimiter row, below the delimiter row, is a row of GitHub's: of dashes, as written. It was
    // skipped, and GitHub showed a row the checks did not read (the reader gate's batch 3). So is any other line GitHub
    // reads as a row (`rowOf`): one with no `|` - prose written straight under the table, which GFM continues with any
    // line that starts no block of its own - its text in the first cell, or one that starts with a `<` no HTML block
    // starts at. The table ended there, and GitHub showed a row no check read, an ID with it (the reader gate's batch
    // 4). A pipe-bearing line that splits to another number of cells and does not start with | still ends it, named
    // below (`culprit`); so does a line with no | that holds a character the kit does not read as text GitHub shows as
    // typed (`PLAIN_TEXT`), where Markdown, raw HTML, an entity or an emoji's name may stand, which GitHub would show
    // otherwise than the checks read the cell (`prose`).
    const t = line.trim();
    if (read.rowOf[i] !== start || (pipeBearing(t) && !rowShaped(t)) || (noPipe(t) && !PLAIN_TEXT.test(t))) { end = i; break; }
    const raw = splitRow(line);
    const pipeless = noPipe(t);
    const free = foldColumn(out.header, raw);
    const { cells, repaired } = repairRowArity(raw, out.header.length, free);
    // A row whose fold reads its ID or Status otherwise than GitHub shows it is refused, not warned:
    // the gate would judge it by a cell GitHub does not show there (the reader gate's batch 1; ADR-0244).
    const unshown = raw.length > out.header.length ? unshownCell(out.header, raw, cells) : null;
    // A character at the row's edge that the kit drops and GitHub keeps (`keptSpace`): a VT-led line with no | under the
    // last row was judged as the row `then x`, which GitHub's gfm rendering showed as a replacement character and `then x`
    // (the reader gate's batch 5, g3-b5-14). The row is refused, as one whose ID GitHub shows otherwise is (ADR-0244).
    // Where the header holds one too (`headLead`), GitHub reads both as cells, and shows the row's cells where the kit reads
    // them: removed from the row alone, it showed them one column left (the re-review of 287c45e, C68-F1: CH3).
    const kept = keptSpace(line);
    const odd = kept ? null : oddCell(out.header, raw);
    if (odd) {
      // A code point GitHub shows otherwise than the kit reads it, in the ID or the Status the checks judge the row by (the
      // re-review of c641676, C79-F8: E1, a vertical tab inside an ID, and E2, U+0001 in one, each a U+FFFD in gfm and
      // dropped in markdown; U+0092 a U+FFFD in both): the row is refused, as one whose ID GitHub shows otherwise is
      // (ADR-0244). One in another cell, or past a `|` where GitHub skips it, is not: no check reads it.
      const said = charNamed(odd.char);
      out.problems.push({
        kind: 'table-split',
        line: i + 1,
        detail: `row ${codeSpan([...(raw[0] || t).slice(0, 40)].filter((c) => !replacedChar(c)).join(''))} holds ${said} in its ${odd.name}, a control character or a `
          + `noncharacter, which GitHub shows as a replacement character (U+FFFD) or drops, so GitHub does not show the ${odd.name} the kit reads - remove the ${said}`,
        text: t,
      });
    } else if (kept) {
      const named = spaceNamed(kept.code);
      const both = kept.where === 'lead' && headLead;
      out.problems.push({
        kind: 'table-split',
        line: i + 1,
        detail: `row ${codeSpan((raw[0] || t).slice(0, 40))} ${kept.where === 'lead'
          ? `starts with ${named} before its first |, which GitHub reads as a cell of its own, ${both ? "as it reads the header's"
            : "so it shows the row's cells one column right of where the kit reads them"}`
          : `holds ${named} at the edge of a cell's text, which GitHub's gfm rendering shows as a replacement character (U+FFFD) `
            + 'and its markdown rendering drops, so GitHub does not show the cell as the text the kit reads'} - remove the `
          + `${named.replace(/^(?:an?|the) /, '')}${both ? `, the ${headLead} before the header's first | and the delimiter row's extra cell` : ''}`,
        text: t,
      });
    } else if (unshown) {
      const said = (cell) => (cell ? codeSpan(cell.slice(0, 40)) : 'empty');
      out.problems.push({
        kind: 'table-split',
        line: i + 1,
        unshown: unshown.name,
        detail: `row ${codeSpan((raw[0] || line.trim()).slice(0, 40))} has ${raw.length} cells and its header ${out.header.length}: a | `
          + `inside a cell splits it, and GitHub shows the first ${out.header.length} and drops the rest, so its ${unshown.name} is `
          + `${said(unshown.shown)} on GitHub and ${said(unshown.read)} as the kit reads it - write the | as \\|`
          + (/^(id|status)$/i.test(unshown.name) ? '' : ', or remove it if it is one too many'),
        text: line.trim(),
      });
    } else if (repaired) {
      out.problems.push({
        kind: 'table-arity',
        line: i + 1,
        detail: pipeless
          ? t
            ? `${codeSpan(t.slice(0, 40))} holds no |, and no blank line ends the table above it, so GitHub shows it as a row of `
              + `the table, its text in the first cell and the other ${out.header.length - 1} empty - put a blank line above it if it is prose${OR_JOIN}`
            : `the line, which holds no text but ${trimmedAway(line)}, holds no |, and no blank line ends the table above it, so GitHub `
              + `shows it as a row of the table, its text in the first cell and the other ${out.header.length - 1} empty - remove `
              + `${trimmedAway(line)} if the line is meant to be blank`
          : raw.length > out.header.length
            ? `row has ${raw.length} cells, header has ${out.header.length} - a | inside a cell splits it, and GitHub shows only the first `
              + `${out.header.length}; write it as \\| (the extra cells were read as part of ${out.header[free]})`
            : `row has ${raw.length} cells, header has ${out.header.length}`,
        text: line.trim(),
      });
    }
    const row = { line: i + 1, cells };
    ownNames.forEach((name, idx) => { row[name] = cells[idx] ?? ''; });
    out.rows.push(row);
  }
  // The line the table ended at is named once when it is what GitHub still shows in the table and
  // the reader stopped at - a pipe-bearing line that splits to the wrong number of cells - or a
  // row GitHub shows apart from it, with why; the rows run on below it are its consequence, not
  // each a finding of their own. What ended the table is named before the cell count, a pipe-bearing
  // line's too: past a carriage return alone, outside the item, indented 4 or at a footnote definition,
  // "add the leading pipe" changed nothing. A footnote definition, or the cap on the cells GitHub fills
  // in, a row-shaped line ends is named where a row the stray scan names stands right below it, so that
  // naming it adds no refusal; the rows below were named after a line "which is not a row" (the reader
  // residual: the culprit's naming).
  const endedBy = lines[end]?.trim() ?? '';
  const why = read.endWhy[end] ?? null;
  const endId = crFree((splitRow(endedBy)[0] || endedBy).slice(0, 40));
  const culprit = pipeBearing(endedBy) && !rowShaped(endedBy);
  const rowLike = culprit || rowShaped(endedBy);
  const apart = !isSeparator(lines[end + 1] ?? '');
  const strayNext = (k) => k < lines.length && !(hidden[k] && !(hidden[k].kind === 'html' && hidden[k].type >= 6))
    && rowShaped(lines[k].trim()) && !isSeparator(lines[k]) && !isSeparator(lines[k + 1] ?? '');
  const stops = culprit || (rowShaped(endedBy) && strayNext(end + 1));
  let named = '';
  if (rowLike && why === 'cr') {
    named = `row \`${endId}\` holds a carriage return alone, which GitHub reads as a line end, so no check reads it or the `
      + 'rows below it - remove the carriage return';
  } else if (rowShaped(endedBy) && why === 'outside' && apart) {
    named = `row \`${endId}\` stands at a column where the list item or footnote holding the table ends, so GitHub shows it `
      + 'outside the table and no check reads it - indent it as the rows above it are';
  } else if (rowShaped(endedBy) && why === 'indented') {
    named = `row \`${endId}\` is indented 4 or more spaces past the table, so GitHub shows it as code and no check reads it - `
      + 'indent it as the rows above it are';
  } else if (culprit && (why === 'outside' || why === 'indented') && apart) {
    named = `\`${crFree(endedBy.slice(0, 40))}\` ${why === 'outside' ? 'stands at a column where the list item or footnote holding the table ends'
      : 'is indented 4 or more spaces past the table'}, so GitHub ends the table there and no check reads the rows below it - `
      + `indent it as the rows above it are if it is a row, or put a blank line above it if it is prose${OR_JOIN}`;
  } else if (why === 'footnote' && stops) {
    named = `\`${crFree(endedBy.slice(0, 40))}\` starts a footnote definition, which GitHub shows below the body or not at all, so the `
      + 'table ends there and no check reads it or the rows below it - lead it with | if it is a row, or move the footnote '
      + 'definition below the table';
  } else if (why === 'cap' && stops) {
    named = `row \`${endId}\` comes after the rows above it leave more than 524,288 cells for GitHub to fill in, past which GitHub `
      + 'ends a table, so no check reads it or the rows below it - write out the cells the rows leave out, or split the table';
  } else if (culprit) {
    named = `\`${crFree(endedBy.slice(0, 40))}\` does not start with |, and splits to ${splitRow(endedBy).length} cells, not the header's `
      + `${out.header.length}, so the table ended there and no check reads the rows below it - `
      + `add the leading pipe if it is a row, or a blank line above it if it is prose${OR_JOIN}`;
  } else if (why === 'cr' && end < lines.length && read.firstRowOf[end] === start) {
    // A line that a carriage return alone parts, straight under the table, its first part a row of it: GitHub reads each
    // part as a line, the first a row of the table (`firstRowOf`), while the kit reads one line, where the table ended
    // unnamed. A row below it GitHub showed in the table, which no check read (the re-review of 4b51608, C60-F6: S2 and P2,
    // rendered in both modes on 2026-11-13). Only the first part can be a row of the table above: a later one that is a row
    // is one of a table a part of the line starts, which keyed the line to that table and left it judged (the re-review of
    // 287c45e, C68-F3: CW1, CW1L) - and a line that holds a | the kit reads as no row, past a `<b>x</b>`, was not named
    // either (CRP, an OPEN row GitHub showed in the table).
    const pipeless = noPipe(endedBy);
    named = `${codeSpan(crFree(endedBy).slice(0, 40))} holds ${pipeless ? 'no | and ' : ''}a carriage return alone, which GitHub reads as a line `
      + 'end, and no blank line ends the table above it, so GitHub shows it as one or more rows of the table, and no check reads '
      + `them or the rows below it - ${pipeless ? '' : 'remove the carriage return, or '}put a blank line above it if it is prose`;
  } else if (end < lines.length && read.rowOf[end] === start && noPipe(endedBy)) {
    // A line with no | that GitHub shows as a row, holding a character the kit does not read as text GitHub shows as typed
    // (`prose`, the reader gate's batch 4), named by that character: the words called the line Markdown or HTML, which
    // `Note: x` or a line of Cyrillic is not (the re-review of 4b51608, C60-F5).
    named = `${codeSpan(endedBy.slice(0, 40))} holds no |, and no blank line ends the table above it, so GitHub shows it as a row of the `
      + `table, its text in the first cell, and it holds ${plainBreaker(endedBy)}, which is not among the ASCII letters, digits, spaces `
      + `and ${codeSpan(PLAIN_MARKS)} the kit reads as text GitHub shows as typed, so no check reads it or the rows below it - put a `
      + `blank line above it if it is prose${OR_JOIN}`;
  } else if (endedBy.startsWith('|') && why === null && rowCells(endedBy) === 0) {
    named = `row \`${endId}\` holds no cell, so GitHub ends the table there and no check reads the rows below it - `
      + 'remove the line, or put a cell in it';
  }
  if (named) out.problems.push({ kind: 'table-split', line: end + 1, detail: named, text: endedBy });
  // The table ends at the first line that is not a row - a blank line, as GFM renders it. A
  // row-shaped line AFTER that end, in the same section, is a row somebody wrote into the table
  // that no reader of the table will see: GitHub shows it as prose, and until 2026-10-03 this
  // parser dropped it in silence - a blocking unknown written below a blank line left the gate,
  // which printed PASS (gap audit, rank 1). The row stays out of the table, as it is rendered,
  // and is RECORDED. The scan runs to the end of the table's section: a heading of the same or
  // a higher level than the one above the table (a deeper `###` note does not end the section,
  // and `#tag` prose is not a heading). A code block or an HTML comment is skipped, as GitHub
  // renders a row there as code or hides it (`hiddenLines`); a lone separator is not a row; a header
  // followed by its separator starts another table and is not a stray row - one with this table's
  // columns and rows is named above, as a second table (F01's second-table residual) - and a header whose separator is
  // malformed is named as that, once (breaker review, 2026-10-04).
  // A heading in a code block or a comment heads no section: taken as one, `# example` in a fence
  // above the table ran the scan past the table's own section (2026-11-06); nor does a line of an
  // HTML block, which GitHub writes out as text (the reader residual).
  let level = 7;
  for (let k = start - 1; k >= 0; k -= 1) {
    if (hidden[k]) continue;
    const heading = /^(#{1,6})\s/.exec(lines[k]);
    if (heading) { level = heading[1].length; break; }
  }
  // A stray row is named with the line that ENDED the table: only a blank one is a blank line.
  // The rows run on straight below a line named above (nothing but rows between) are not named
  // again; where they end is found once, as each walking back to it took time in the square of
  // their number (F-E).
  let runEnd = end;
  while (named && runEnd + 1 < lines.length && rowShaped(lines[runEnd + 1].trim())) runEnd += 1;
  const runsOn = (k) => named !== '' && end <= k && k <= runEnd;
  let i = out.rows.length ? out.rows[out.rows.length - 1].line : start + 2;
  for (; i < lines.length; i += 1) {
    const line = lines[i];
    const text = line.trim();
    // An HTML block of type 6 or 7 hides nothing: the browser shows its text, a row's with it. Nor is
    // a line of it a heading: GitHub writes the block out as it stands, so `# x` there is text, and
    // taken as a heading it ended the scan above a stray OPEN row, which no check read (the reader residual).
    const html = hidden[i]?.kind === 'html';
    if (hidden[i] && !(html && hidden[i].type >= 6)) continue;
    const heading = !html && /^(#{1,6})\s/.exec(line);
    if (heading && heading[1].length <= level) break;
    // A row without its leading pipe is row-shaped here too: below a blank line it was dropped
    // in silence, and a blocking unknown with it (review of #331).
    if (!rowShaped(text) || isSeparator(line)) continue;
    const next = lines[i + 1] ?? '';
    // Another table's header, where GitHub makes a table of it, and one in an HTML block, which the search for a later table
    // names. One a paragraph holds that GitHub makes no table of is no table, with its delimiter row and the rows straight
    // below it, which no check reads: it is named, once, with why, and the scan runs on past them. It ended the scan, and an
    // OPEN row below it was read by nothing (the re-review of 287c45e, C68-F9: K11, a header led by a no-break space; K11b,
    // over a delimiter row of four cells; GitHub showed its rows as text in both modes).
    if (isSeparator(next)) {
      const head = read.heads[i];
      if (head === true || head?.made || hidden[i]) break;          // another table's header, or a block's line
      let k = i + 2;
      while (k < lines.length && !hidden[k] && rowShaped(lines[k].trim()) && !isSeparator(lines[k])) k += 1;
      if (k > i + 2) {
        const [reason, remedy, shows] = notATable(head ?? { why: 'paragraph' });
        const lead = `\`${crFree(text).slice(0, 40)}\``;
        out.problems.push({
          kind: 'table-split',
          line: i + 1,
          detail: shows === 'shifted' ? `${lead} heads a table GitHub shows one column off: ${reason}, and no check reads its rows - ${remedy}`
            : `${lead} heads no table on GitHub: ${reason}, and no check reads the rows below it - ${remedy}`,
          text,
        });
      }
      i = k - 1;
      continue;
    }
    if (i === end && !named) continue;                              // it ended the table, as a block of its own
    const below = next.trim();
    const separatorLike = below.length > 1 && /^[\s:|=_~.-]*$/.test(below)
      && (text.startsWith('|') || next.includes('|'));              // `---` under prose is a heading rule
    if (!separatorLike && runsOn(i)) continue;                      // named once, at the line that ended the table
    const id = splitRow(line)[0] || text.slice(0, 40);
    out.problems.push({
      kind: 'table-split',
      line: i + 1,
      detail: separatorLike
        ? `row \`${id}\` starts a table whose separator row \`${below}\` is malformed (a separator is written |---|---|), so the table is not recognised - fix the separator`
        : endedBy === ''
          ? `row \`${id}\` stands after a blank line ended the table above it, so no check reads it - `
            + 'remove the blank line (or the row), because the table ends where the blank line is'
          : `row \`${id}\` stands after line ${end + 1} (\`${crFree(endedBy.slice(0, 40))}\`), which is not a row and ended the table above it, `
            + 'so no check reads it - move that line out of the table (or the row)',
      text,
    });
    if (separatorLike) {                                            // one finding for that table
      i += 1;
      while ((lines[i + 1] ?? '').trim().startsWith('|')) i += 1;
    }
  }
  return done;
}

// ---------------------------------------------------------------- captures

/** Parse a raw capture: `---` front-matter followed by the page body. */
export function parseCapture(text) {
  const front = {};
  let body = String(text ?? '');
  const match = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (match) {
    for (const line of match[1].split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at < 0) continue;
      front[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    body = body.slice(match[0].length);
  }
  return { front, body };
}

/**
 * The one constructor for a capture-index entry. The reader builds through it and so
 * does the collector when it has just written a page, so an entry held in memory and
 * an entry read back from disk are the same shape, field for field.
 */
export function captureEntry({ file, url, retrieved, command, statusCode, transport, completeness, omitted, bytes }) {
  return {
    file: file ?? '',
    url: url ?? '',
    retrieved: retrieved ?? '',
    command: command ?? '',
    statusCode: statusCode ?? '',
    transport: transport ?? '',
    completeness: completeness || 'unspecified',
    omitted: omitted ?? '',
    bytes: bytes ?? 0,
  };
}

/**
 * Notices a page prints when its own content failed to load.
 *
 * Deliberately a list of things pages SAY, not a guess about what they contain. Each of
 * these is a sentence a site renders in place of content it could not build - so a match
 * is the page reporting its own failure, which is a fact, rather than this module judging
 * whether the text looks substantial, which would be ADR-0013's forbidden territory.
 */
export const RENDER_FAILURE_MARKERS = Object.freeze([
  /there was an error while loading/gi,
  /please (?:reload|refresh) this page/gi,
  /(?:you need to )?enable javascript to (?:run|use|view)/gi,
  /javascript is (?:required|disabled)/gi,
  /this (?:page|content) requires javascript/gi,
]);

/** How many render-failure notices a page printed. 0 means none, never "it is fine". */
export function countRenderFailures(body) {
  let n = 0;
  for (const marker of RENDER_FAILURE_MARKERS) {
    n += (String(body ?? '').match(new RegExp(marker.source, 'gi')) ?? []).length;
  }
  return n;
}

/**
 * The URL a capture was asked for, read out of its command line: `http-keyless scrape <url>`,
 * `firecrawl scrape <url> ...`, `browser <url>` - the first argument that is an http(s) URL,
 * returned verbatim. '' when the command names none. A fetch that redirected records where the
 * bytes came from as its `url`; this is the other half of that pair, the one the plan keeps naming.
 *
 * Read as the transports' `command()` writes it: an argument holding whitespace is JSON-quoted,
 * so a quoted token is read whole and unescaped. An http(s) URL is what `new URL` parses as one,
 * the plan check's test (`planProblems`), so a spelling the URL parser strips - leading whitespace or
 * a C0 control - is read as the plan wrote it. Until 2026-11-01 the command was split on
 * whitespace first and the scheme tested on the raw text, so an asked URL holding whitespace
 * was read as no URL, or as a corrupt one, and the gate took the fetch as asking for where it
 * landed (PR #440 review r5, BR5-1 and its fix review). A token that opens a quote and is
 * not a JSON string - unterminated, or an escape JSON does not have - is no URL, whole or in
 * part, and the next token is read: no transport writes one, and the ledger hashes its entry's
 * `cmd` and the capture file whole, so one reaches a reader only through an edit the gate
 * already fails.
 */
export function requestedUrl(command) {
  for (const [token] of String(command ?? '').matchAll(/"(?:[^"\\]|\\.)*"|\S+/g)) {
    let bare = token;
    if (token.startsWith('"')) {
      try { bare = JSON.parse(token); } catch { continue; }   // not a quote command() writes: no URL
    }
    // The URL parser drops leading C0 controls and spaces and every tab and newline before it reads
    // the scheme, so this is only a fast path past the many tokens that cannot open an http(s) URL.
    if (!/^[\x00-\x20]*https?:/i.test(bare.replace(/[\t\n\r]/g, ''))) continue;
    try { if (/^https?:$/.test(new URL(bare).protocol)) return bare; } catch { /* not a URL: the next token */ }
  }
  return '';
}

/**
 * The capture index: every file under `research/raw/`, plus `byUrl` where the newest
 * retrieval wins. Dotfiles are the kit's own logs and are not captures.
 */
/**
 * The largest capture the corpus will read. The biggest real one in this repository is
 * 465 KB; a 100 MB file crashed every reader in the similarity sketch, and a 600 MB one
 * could not be read as a string and was skipped in silence (found 2026-09-28).
 */
export const CAPTURE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * A duplicate object key in a hand-edited JSON file, or '' (2026-09-28). JSON.parse keeps
 * the LAST of two equal keys, so a merge or a paste loses the first value in silence. Only
 * a DUPLICATE is reported here: the strict reader may differ from JSON.parse in other ways,
 * and parse errors are already JSON.parse's to name.
 *
 * Exported 2026-09-30 (break-test): the gate named the duplicate in plan.json while the
 * command that SPENDS - research.mjs - read the same file through JSON.parse and collected
 * the second value in silence. The finding was caught only after the credits were gone,
 * because preflight runs after collection. One reader, so the spend and the verdict agree.
 */
export function duplicateKey(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  try {
    parseJsonNoDuplicates(source);
    return '';
  } catch (err) {
    return /duplicate object key/.test(err.message)
      ? `${err.message} - JSON keeps only the last value, so the first is silently lost`
      : '';
  }
}

export function readCaptures(root, { known = null, sketches: wantSketches = true, rank = null } = {}) {
  const dir = resolve(root, PATHS.raw);
  const entries = [];
  const problems = [];
  const sketches = new Map();
  const renderFailures = new Map();
  for (const name of listFiles(dir).sort()) {
    if (name.startsWith('.')) continue;
    // A capture's source sibling (ADR-0140) is the text it was converted from: the ledger
    // names and verifies it, and nothing cites, grades or exports it.
    if (name.endsWith('.source.html')) continue;
    const abs = path.join(dir, name);
    const rel = `${PATHS.raw}/${name}`;
    // A caller that already holds a capture does not read it again: a capture is never
    // rewritten (writeRaw), so what it holds is still true. The collector refreshes its
    // snapshot inside the lock before every fetch, and until 2026-10-02 that re-read, parsed
    // and sketched every capture on disk each time - 41% of a 2000-page run was sketching
    // pages the run had indexed already (break-test pass 3, F6). Sketches serve one gate
    // check (`corroboration`), so the collector leaves them to the gate.
    if (known?.has(rel)) continue;
    // A link that lands outside the project is not read (ADR-0076): git stores symlinks,
    // and research/raw/x.md -> ~/.ssh/id_rsa would otherwise be read as a capture.
    const named = projectFile(root, rel);
    const raw = projectFile(dir, name);
    if (named.problem === 'outside' || raw.problem === 'outside') {
      problems.push({ kind: 'capture-outside', file: rel, detail: `${rel} is a link outside the project or its capture folder - not read` });
      continue;
    }
    if (isDirectory(abs)) continue;
    if (named.problem || raw.problem) {
      problems.push({ kind: 'capture-unreadable', file: rel, detail: `${rel} is missing or not a regular file - not read` });
      continue;
    }
    // Checked BEFORE reading: every file here is either read or named, never dropped.
    let size = 0;
    try { size = fs.statSync(abs).size; } catch { /* unreadable - named below */ }
    if (size > CAPTURE_MAX_BYTES) {
      problems.push({ kind: 'capture-too-large', file: rel,
        detail: `${rel} is ${(size / 1024 / 1024).toFixed(0)} MB, over the ${CAPTURE_MAX_BYTES / 1024 / 1024} MB a capture may be - not read. A page the collector fetched is never this size; remove it` });
      continue;
    }
    const text = readText(abs);
    if (text === null) {
      problems.push({ kind: 'capture-unreadable', file: rel, detail: `${rel} could not be read - check its permissions` });
      continue;
    }
    const { front, body } = parseCapture(text);
    if (!front.url) {
      // Named by its file, as every other capture problem is: corpus-shape prints the detail, and "capture
      // has no url" left the agent to open every capture (independent audit 2026-11-04, FP-034 (B-4)).
      problems.push({ kind: 'capture-no-url', file: rel, detail: `${rel} has no url in its front-matter` });
    }
    if (wantSketches) sketches.set(rel, sketch(body));
    renderFailures.set(rel, countRenderFailures(body));
    entries.push(captureEntry({
      file: rel,
      url: front.url,
      retrieved: front.retrieved,
      command: front.command,
      statusCode: front.statusCode,
      transport: front.transport,
      completeness: front.completeness,
      omitted: front.omitted,
      bytes: Buffer.byteLength(body, 'utf8'),
    }));
  }

  const byUrl = new Map();
  const byFile = new Map();
  const day = today();                           // one day for the whole read (`newer`)
  for (const entry of entries) {
    byFile.set(entry.file, entry);
    if (!entry.url) continue;
    if (newer(entry, byUrl.get(entry.url), rank, day)) byUrl.set(entry.url, entry);
  }
  // A fetch that redirected is also indexed under the URL it was asked for - the one the
  // plan keeps naming. Aliases come second, so a capture of the asked-for URL itself is
  // never displaced; among aliases the newest wins. Without this a redirected page missed
  // the cache on every later run and was fetched, paid for, and appended to the ledger and
  // the table again as a "first capture" (found 2026-10-02, running the kit on MoonAliza).
  const byAsked = new Map();
  for (const entry of entries) {
    if (!entry.url) continue;                    // a capture with no url of its own stays unreachable
    const asked = requestedUrl(entry.command);
    if (!asked || asked === entry.url) continue;
    if (newer(entry, byAsked.get(asked), rank, day)) byAsked.set(asked, entry);
  }
  for (const [asked, entry] of byAsked) if (!byUrl.has(asked)) byUrl.set(asked, entry);
  // And by `urlKey`, so a page is found under any spelling of its URL - `www.`, a trailing
  // slash, a fragment, http for https. `byUrl` was exact, so a plan that spelled a page
  // differently from its capture paid for it again (found 2026-10-02, break-test pass 3).
  // Newest wins among the spellings; a spelling's own entry still wins in `byUrl`.
  const byKey = new Map();
  for (const [url, entry] of byUrl) indexByKey(byKey, url, entry, rank, { day });
  // Sketches ride alongside the index rather than inside `captureEntry`, because an entry
  // is serialised into artifact manifests and a 128-value fingerprint per capture would
  // bloat every package to answer a question only one check asks (ADR-0036 amendment).
  return { entries, byUrl, byKey, byFile, sketches, renderFailures, problems };
}

function indexByKey(byKey, url, entry, rank = null, { force = false, day = today() } = {}) {
  const key = urlKey(url);
  if (force || newer(entry, byKey.get(key), rank, day)) byKey.set(key, entry);
}

/** The revision a capture name carries: `name.r3.md` is 3, `name.md` is 1 (writeRaw). */
const revisionOf = (file) => { const m = /\.r(\d+)\.md$/.exec(String(file ?? '')); return m ? Number(m[1]) : 1; };
const baseOf = (file) => String(file ?? '').replace(/\.r\d+\.md$/, '.md');

/**
 * Should `entry` displace `held` as the newest capture of its URL? By retrieval date first.
 * On the SAME date: the ledger's order when the reader knows it (`rank`, capture file -> the
 * position of the fetch that wrote it, from `readCorpus`), then a higher revision of the same
 * name, then the later name in `listFiles().sort()` order - which was the whole rule until
 * 2026-10-03, so twelve same-day revisions reopened with `.r9.md` current (it sorts after
 * `.r12.md`) and a page re-titled "API v10" reopened under its "API v9" capture (outside
 * audit). The collector's own run was right - `rememberCapture` makes the new capture
 * current - and the disk disagreed with it as soon as the corpus was reopened.
 *
 * A capture no fetch recorded that is dated after `day` (today, UTC, as the collector dates a
 * capture) ranks as undated: its date is its own word, only a hand or a wrong clock writes one, and
 * no fetch of its page could ever be later. A stray dated in the future stayed its page's current
 * capture after the page was fetched again and recorded, so the cache found the stray and fetched
 * the page once more on every run (ADR-0240, amended 2026-11-10). Ranked as today it would tie with
 * today's capture and outrank it from the next day on. A capture a fetch recorded keeps its date, as
 * the gate's supersession reads it (`supersededRows`).
 */
function newer(entry, held, rank = null, day = today()) {
  if (!held) return true;
  const a = rankedDate(entry, rank, day);
  const b = rankedDate(held, rank, day);
  if (a !== b) return a > b;
  const ranked = Boolean(rank?.has(entry.file));
  const heldRanked = Boolean(rank?.has(held.file));
  if (ranked && heldRanked) return rank.get(entry.file) > rank.get(held.file);
  if (ranked !== heldRanked) return ranked;      // a fetch on record beats a file no fetch produced
  if (baseOf(entry.file) === baseOf(held.file)) return revisionOf(entry.file) >= revisionOf(held.file);
  return true;
}

/** A capture's date as `newer` ranks it: as written, but none for one no fetch recorded dated after `day`. */
function rankedDate(capture, rank, day) {
  const text = String(capture.retrieved ?? '');
  if (rank?.has(capture.file)) return text;
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(text) && text.slice(0, 10) > day ? '' : text;
}

/** The one writer of the in-memory index, for a URL collected mid-run. */
/**
 * The ledger's order as a rank: capture file -> position of the fetch that wrote it. The
 * tie-break `newer` uses on one date, built the same way for a reopen (`readCorpus`) and for
 * the collector's refresh under the lock (`refreshCaptures`) - the two had different rules
 * until 2026-10-03, and a collector with a stale snapshot took `.r9.md` as current where the
 * reopened corpus said `.r12.md` (outside audit). Keyed by `rawPath`, the name a capture is
 * joined by (ADR-0248).
 */
export function ledgerRank(entries) {
  const rank = new Map();
  (entries ?? []).forEach((e, i) => { if (e?.op === 'scrape' && e.raw) rank.set(rawPath(e.raw), i); });
  return rank;
}

export function rememberCapture(captures, entry, { rank = null, latest = false } = {}) {
  if (!captures || !entry) return entry;
  // A capture is LISTED once: the refresh before every fetch used to push every entry on disk
  // again, and the index held n(n+1)/2 copies after n fetches (2026-10-02). But a known file
  // can become current again without changing - a refetch whose bytes match an earlier
  // capture reuses that file and records it last (A -> B -> A, outside audit, 2026-10-03) - so
  // the slots are decided every time, for the listed entry.
  const known = entry.file ? captures.byFile?.get(entry.file) : null;
  const current = known ?? entry;
  if (!known) {
    captures.entries.push(entry);
    captures.byFile.set(entry.file, entry);
  }
  // ONE rule for the current slot of a URL, the same on every path (readCaptures, this
  // refresh, the collector's own fetch): a direct capture over any redirect alias holding
  // its slot; the fetch that just happened (`latest`) over whatever was there; otherwise
  // `newer` - date, the ledger's rank, revision. Rank alone let an alias that happened to be
  // the later fetch keep the slot from a direct capture, where the reopen gives it to the
  // direct one (outside audit, 2026-10-03).
  const day = today();
  if (current.url) {
    const held = captures.byUrl.get(current.url);
    if (!held || held.url !== current.url || latest || newer(current, held, rank, day)) captures.byUrl.set(current.url, current);
  }
  // The same alias rule as readCaptures: never displace a direct capture, newest alias wins.
  const asked = current.url ? requestedUrl(current.command) : '';
  if (asked && asked !== current.url) {
    const held = captures.byUrl.get(asked);
    if (!held || (held.url !== asked && (latest || newer(current, held, rank, day)))) captures.byUrl.set(asked, current);
  }
  if (captures.byKey) {
    for (const url of [current.url, asked]) {
      const indexed = url ? captures.byUrl.get(url) : null;
      if (indexed) indexByKey(captures.byKey, url, indexed, rank, { force: latest, day });
    }
  }
  return current;
}

/**
 * The one freshness predicate. A cache hit never spends scrape budget, so the collector,
 * the run coordinator, and phase 0 all ask here rather than each keeping a rule.
 *
 * Asked with the record - `ledger`, the ledger's entries, and `rows`, the evidence rows - a
 * fresh capture is a hit only when it is on record: a `scrape` entry names it, or a row cites
 * it. A capture with neither is a stray (hygiene's `uncited-capture`: no ledger entry records a
 * fetch of it and no evidence row cites it) - a collector stopped between writing the page and
 * recording its fetch (killed, out of disk, or refused by a ledger the append found damaged),
 * or a file put there by hand. A stray was a hit for `refreshDays`, so its page was not fetched
 * again and could never be cited (independent audit 2026-11-04, FP-019 (E-5)). Now the page is
 * fetched again, and the same bytes on the same day land on the stray's own name (`writeRaw`
 * reuses an identical file), which the new entry then records. A capture a row cites stays a
 * hit though no entry names it: that ledger lost entries, handoff names the loss with its
 * remedy (restore the ledger, or re-collect with --force), and the cache neither spends to
 * second-guess that remedy nor fetches a lost ledger's pages again once one new fetch starts a
 * ledger (ADR-0240). Without both arrays nothing is known of the record: the date decides.
 *
 * `uncited` on a hit is the other half: a fetch on record whose capture no row cites - a collector stopped between the two -
 * for `collectOne` to write the row from the capture (ADR-0240, amended 2026-12-25).
 */
export function cacheDecision(captures, url, { refreshDays = 30, force = false, now = new Date(), ledger = null, rows = null } = {}) {
  // The exact spelling first; failing that, the page under any spelling (`urlKey`).
  const entry = captures?.byUrl?.get(url) ?? captures?.byKey?.get(urlKey(url)) ?? null;
  if (!entry) return { hit: false, reason: 'not-collected', entry: null, age: null };
  if (force) return { hit: false, reason: 'forced', entry, age: ageInDays(entry.retrieved, now) };
  const age = ageInDays(entry.retrieved, now);
  if (age === null) return { hit: false, reason: 'undated', entry, age: null };
  if (refreshDays >= 0 && age > refreshDays) return { hit: false, reason: 'stale', entry, age };
  if (Array.isArray(ledger) && Array.isArray(rows) && !citedCapture(captures, entry.file, rows)) {
    const fetched = ledger.filter((e) => e?.op === 'scrape').map((e) => e.raw);
    return namesCapture(captures, entry.file, fetched) ? { hit: true, reason: 'fresh', entry, age, uncited: true }
      : { hit: false, reason: 'unrecorded', entry, age };
  }
  return { hit: true, reason: 'fresh', entry, age };
}

/** Whether an evidence row cites the capture `file`: by its Raw cell, or an empty one by URL, as hygiene reads a row. */
export function citedCapture(captures, file, rows) {
  return namesCapture(captures, file, rows.map((row) => row?.raw || captures?.byUrl?.get(row?.url)?.file));
}

/**
 * Whether one of the paths `names` is the capture `file`, in any spelling of it (ADR-0248). A name one `pathKey` apart is the file's
 * on a machine that folds case, and preflight names the two spellings (`raw-spelling`); taken for a
 * stray, the capture's page was fetched again (ADR-0240's Consequences) for a record that was there.
 * As written first: that is how the collector names every capture, and it costs no key.
 */
function namesCapture(captures, file, names) {
  if (names.includes(file)) return true;
  const key = spellingKey(file);
  // A name that is another capture as written names that one: a filesystem that keeps case apart
  // can hold both.
  const other = (name) => rawPath(name) !== file && Boolean(captures?.byFile?.has(rawPath(name)));
  return names.some((name) => Boolean(name) && spellingKey(name) === key && !other(name));
}

// ---------------------------------------------------------------- ledger and logs

/**
 * The ledger's entries, `{ present, entries, problems, lines }`. `strict` is for a reader that acts on
 * what the ledger holds - the collector chaining an entry onto it, deciding what a page's last fetch was
 * or what a run's fetches came to: a ledger that is there and cannot be read is refused,
 * `FILE_UNREADABLE` (`readTextOrAbsent`, ADR-0252), where it read as no ledger at all - every capture
 * a stray, every failure of the run's none (round 4 of the phase-2 review of the locks, 2026-11-10, F3).
 * Otherwise such a ledger reads as one that is not there, as the gate has always read it.
 *
 * A ledger that leads out of the project - a link at its name or on its path, one that names nothing, a loop (`leadsOut`,
 * ADR-0270) - is never read: `strict` refuses it, `LINK_OUT`, and otherwise it is a ledger that is not there whose
 * `outside` says why, `{ what, fix }`. Read through a clone's link, a file outside the project was the ledger: every line
 * of it that did not parse was a problem quoting JSON.parse's words - its first characters - which preflight, handoff,
 * doctor, the commit gate and the edit hook printed, and the remedy offered for its last line emptied it (the phase-2
 * review of the locks, round 7, 2026-11-13, F1 and F3).
 */
export function readLedger(root, { strict = false, realRoot = null } = {}) {
  const file = resolve(root, PATHS.ledger);
  const judged = leadsOut(root, file, { realRoot });
  if (judged) {
    if (strict) throw leadsOutRefusal(root, file, judged);
    return { ...ledgerOf(null), outside: leadsOutWords(root, file, judged) };
  }
  return ledgerOf(strict ? readTextOrAbsent(file, null) : readText(file));
}

/** The ledger as `readLedger` gives it, from its text as read: null is a ledger that is not there. */
export function ledgerOf(text) {
  if (text === null) return { present: false, entries: [], problems: [], lines: [] };
  // An editor's leading BOM is outside the entries the chain hashes. Ignore it while
  // reading, as the JSON and Markdown readers do; never rewrite the evidence file.
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const entries = [];
  const problems = [];
  lines.forEach((line, idx) => {
    if (!line.trim()) return;
    try {
      entries.push({ ...JSON.parse(line), line: idx + 1 });
    } catch (err) {
      problems.push({ kind: 'ledger-unparsed', line: idx + 1, detail: err.message });
    }
  });
  return { present: true, entries, problems, lines };
}

// An ISO 8601 UTC time as `nowIso` writes it - a date, `T`, hours, minutes and seconds, a fraction or
// none, `Z` - on a day that exists: Date.parse reads 2026-02-30 as 2 March.
const ISO_UTC_TIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
export function isIsoTime(text) {
  const day = ISO_UTC_TIME.exec(text)?.[1];
  const time = day ? Date.parse(text) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === day;
}

/**
 * research/overrides.log, read as `{ entries, malformed }`. A line is an override record when it
 * holds three tab-separated fields as `recordOverride` writes them: `at`, an ISO 8601 UTC time;
 * `kind`, not empty; and `detail`, the rest of the line, tabs included, empty or not. Every other line
 * that is not blank is malformed, `{ line, text }`, and no override: a line with no tab was read as an
 * override of kind `undefined`, so preflight counted it and doctor printed "undefined x1"
 * (independent audit 2026-11-04, FP-050 (E-7); ADR-0236). Malformation is reported, never absorbed,
 * and the log is the operator's record (ADR-0081): nothing here rewrites or drops a line. A leading
 * byte-order mark is read past, as the ledger's is. A log that leads out of the project (`leadsOut`, ADR-0270) is not
 * read, and holds none. `text` is the log as a caller has read it already - `readCorpus`, which reads it as it reads the
 * rest of the corpus, strictly for the render (the peer's re-review of 5e8af0b, 2026-11-13, C64-F1).
 */
function overrideLog(root, { text: given } = {}) {
  const entries = [];
  const malformed = [];
  const file = resolve(root, PATHS.overrides);
  const text = given !== undefined ? given : (leadsOut(root, file) ? null : readText(file));
  if (text === null) return { entries, malformed };
  const bom = String.fromCharCode(0xfeff);
  (text.startsWith(bom) ? text.slice(1) : text).split(/\r?\n/).forEach((line, idx) => {
    if (!line.trim()) return;
    const [at, kind, ...rest] = line.split('\t');
    if (rest.length && kind?.trim() && isIsoTime(at)) {
      entries.push({ at, kind, detail: rest.join('\t'), text: line, line: idx + 1 });
    } else {
      malformed.push({ line: idx + 1, text: line });
    }
  });
  return { entries, malformed };
}

/** The override records of research/overrides.log, in the order written; a malformed line is none. */
export function readOverrides(root) {
  return overrideLog(root).entries;
}

/**
 * The lines of research/overrides.log that are no override record, in words for preflight's and
 * doctor's warning: how many, what a record is, and the first five by line number. Their text is not
 * quoted: the log stays on its machine (ADR-0081), and a gate warning is copied into briefs, audits and
 * a package's reading guide (ADR-0143).
 */
export function malformedOverridesDetail(malformed) {
  const count = malformed.length;
  const shown = malformed.slice(0, 5).map((m) => m.line);
  const lines = count > shown.length ? `${shown.join(', ')} and ${count - shown.length} more`
    : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : `${shown[0]}`;
  const are = count === 1 ? 'is' : 'are';
  return `${count} line${count === 1 ? '' : 's'} of ${PATHS.overrides} ${are} not an override record - an ISO 8601 UTC time, `
    + `a kind and a detail, separated by tabs - and ${are} not counted as one: line${count === 1 ? '' : 's'} ${lines}. `
    + 'The log is the operator\'s record, and the kit never rewrites it';
}

/**
 * Append one JSON line to the project's log `rel` - the usage, failure and witness logs - once it is the project's own
 * file (`ownPath`, ADR-0270): a clone's link at research/raw/.usage.jsonl appended each run's row to the file it named,
 * a dangling one created that file, wherever it was (the phase-2 review of the locks, round 7, 2026-11-13, F1's class).
 */
export function appendJsonLine(root, rel, value) {
  return appendLine(ownPath(root, resolve(root, rel)), JSON.stringify(value));
}

// ---------------------------------------------------------------- the snapshot

// What a parsed JSON value is when it is not an object, in words ('a JSON array'), or '' for an object.
function jsonKind(value) {
  if (Array.isArray(value)) return 'a JSON array';
  if (value === null) return 'JSON null';
  return typeof value === 'object' ? '' : `a JSON ${typeof value}`;
}

/**
 * What `new-project` writes under "Build intent" for somebody to write over, in the words of every scaffold since 0.9.5. An
 * intent with no word beside them is none, as with a judged section of the brief (ADR-0208, amended 2026-12-25). When the
 * template's words change, the new ones are added and these stay.
 */
const INTENT_PROMPTS = [`What is being built, for whom, and what "done" means. One paragraph, concrete enough
that a builder who has never seen this project can tell whether the thing works.`];

/**
 * Whether what stands under Build intent ends at line `i`, for whoever asks if anybody wrote one: at a heading set in by up to three
 * spaces, at another of the contract's own headings in any style - underlined, bold - and at the contract's table, whose rows were
 * the intent where the heading over them was gone. Not at every `---`: an intent with a rule under it is a heading to GitHub.
 */
const CONTRACT_HEADINGS = new Set(['Unknowns', 'Questions for the human (maximum 3)', 'Already decided'].map(letters));
const intentEnds = (lines, i, depth) => (/^ {1,3}(#{1,6})\s/.exec(lines[i])?.[1].length ?? 7) <= depth
  || CONTRACT_HEADINGS.has(letters(seenText(lines[i]))) || headerAt(lines, i, HEADERS.unknowns) !== null;

/**
 * Read the whole corpus as one value. Pure of judgement: it reports, never decides.
 * `sketches: false` leaves the captures unsketched (`readCaptures`): a sketch serves the gate's
 * `corroboration` alone, and a reader that runs no check need not pay for one per capture -
 * handoff sketched every capture of the corpus for nothing (ADR-0220's Consequences).
 * `strict` is for a writer that renders the corpus into a file of its own - the audit: the contract, the tables, the map,
 * the brief, the plan, kit.json and the ledger are read as a writer reads them (ADR-0252), and one that is there and
 * cannot be read refuses, FILE_UNREADABLE, where a reading another program refused was an empty table, judged and
 * written into an immutable audit (round 6 of the phase-2 review of the locks, 2026-11-13, F3). The captures are read as
 * `readCaptures` reads them, strict or not.
 *
 * Under `strict` only a reading the system refused refuses (a `code`: another program holding the file, a permission):
 * something other than a file at a name - a folder, a fifo - reads as no file, as the gate reads it. It was refused as
 * FILE_UNREADABLE, "move it out of the way", a folder at research/SOURCES.md, BRIEF.md or kit.json whose corpus the gate
 * passes; and the override log is read as the rest is, where it was read as a reader reads, so a log another program held
 * was no record and a new immutable version left the overrides on record out (the peer's re-review of 5e8af0b,
 * 2026-11-13, C64-F2 and C64-F1).
 *
 * And every file is judged before it is read (`leadsOut`, ADR-0270): one that leads out of the project through a link,
 * or whose link names nothing or loops, is never read - `strict` refuses it, `LINK_OUT`, and otherwise it reads as no
 * file and is one problem, `file-outside`, naming it and the link, which corpus-shape blocks on as it blocks on a capture
 * outside (ADR-0076). Read through a clone's link, a file outside the project was the plan, the ledger or kit.json, and
 * the problems quoting JSON.parse's words printed its first characters (the phase-2 review of the locks, round 7,
 * 2026-11-13, F3); a loop at research/BRIEF.md was told to wait (C64-F2).
 *
 * And each but the two logs is a document (`readDocumentState`, ADR-0302): one that is not UTF-8 text is not read either,
 * one problem, `file-encoding`, which corpus-shape blocks on, and `strict` refuses it.
 */
export function readCorpus(root, { sketches = true, strict = false } = {}) {
  const at = (rel) => resolve(root, rel);
  const problems = [];
  let realRoot = null;
  try { realRoot = realPath(root); } catch { /* left to each judgement */ }
  const outside = new Map();   // rel -> leadsOut's words, for a file never read, or a document's that is not UTF-8
  // For the snapshot's flags: the words of a file never read for leading out, and whether one that was not read is
  // something there that could not be read - which a file never read for leading out is not (round 8, F10).
  const outsideAt = (rel) => outside.get(rel) ?? null;
  const unreadableAt = (rel, text) => text === null && !outside.has(rel) && exists(at(rel));
  const read = (rel) => {
    const judged = leadsOut(root, at(rel), { realRoot });
    if (judged) {
      if (strict) throw leadsOutRefusal(root, at(rel), judged);
      const { what, fix } = leadsOutWords(root, at(rel), judged);
      outside.set(rel, { what, fix });
      problems.push({ kind: 'file-outside', artifact: rel, file: rel,
        detail: `${what} - the kit reads only the project's own files, so it was not read; ${fix}` });
      return null;
    }
    const state = (rel === PATHS.ledger || rel === PATHS.overrides ? readFileState : readDocumentState)(at(rel), { retry: strict });
    if (state.text !== undefined) return state.text;
    if (strict && !state.absent && !state.notFile) throw fileUnreadable(at(rel), state);
    if (state.encoding) {
      const { why, step: fix } = notText(state);
      const what = `${state.unreadable}, ${why}`;
      outside.set(rel, { what, fix, encoding: true });
      problems.push({ kind: 'file-encoding', artifact: rel, file: rel, ...(state.line ? { line: state.line } : {}), detail: `${what}, so it was not read; ${fix}` });
    }
    return null;
  };

  const discoveryText = read(PATHS.discovery);
  const evidenceText = read(PATHS.evidence);
  const sourcesText = read(PATHS.sources);
  const mapText = read(PATHS.map);
  const briefText = read(PATHS.brief);

  const unknownsTable = parseTable(discoveryText, HEADERS.unknowns);
  const evidenceTable = parseTable(evidenceText, HEADERS.evidence);
  const sourcesTable = parseTable(sourcesText, HEADERS.sources);
  const subtopicTable = parseTable(mapText, HEADERS.subtopics);

  for (const [artifact, table] of [
    [PATHS.discovery, unknownsTable], [PATHS.evidence, evidenceTable],
    [PATHS.sources, sourcesTable], [PATHS.map, subtopicTable],
  ]) {
    for (const p of table.problems) problems.push({ ...p, artifact });
  }

  const planText = read(PATHS.plan);
  let plan = null;
  if (planText !== null) {
    try {
      plan = parseJson(planText);
      const duplicate = duplicateKey(planText);
      if (duplicate) problems.push({ kind: 'plan-unparsed', artifact: PATHS.plan, detail: duplicate });
      // A plan that parses to an array, a string, a number or null holds no topic, query or url, and
      // research.mjs refuses it; the gate passed it while it failed a truncated one (independent audit
      // 2026-11-04, its harness case S03 and open question 9; ADR-0233). Named as a parse error is.
      const held = jsonKind(plan);
      if (held) {
        problems.push({ kind: 'plan-unparsed', artifact: PATHS.plan,
          detail: `holds ${held}, not an object - the topic, queries and urls a run reads are keys of an object, and research.mjs refuses to run on anything else` });
      }
    } catch (err) {
      problems.push({ kind: 'plan-unparsed', artifact: PATHS.plan, detail: err.message });
    }
  }

  // The gate's configuration (the declared code paths). The gate reads an unparseable one as
  // absent and falls back to its defaults, so the operator's declared paths stopped being
  // guarded and nothing said so (found 2026-09-27).
  const kitText = read(PATHS.kit);
  if (kitText !== null) {
    try {
      parseJson(kitText);
      const duplicate = duplicateKey(kitText);
      if (duplicate) problems.push({ kind: 'kit-unparsed', artifact: PATHS.kit, detail: `${duplicate} - until it is fixed, the gate reads only the last value` });
    } catch (err) {
      problems.push({ kind: 'kit-unparsed', artifact: PATHS.kit, detail: `${err.message} - until it parses, the gate guards only the default code paths` });
    }
  }

  // The ledger first: its order is what says which of two same-day captures of a URL is the
  // later one (`newer`), and a capture no fetch recorded ranks below every one a fetch did.
  // Read as the rest of the corpus is (`read`): judged first, and under `strict` a folder in its place is no ledger.
  const ledger = ledgerOf(read(PATHS.ledger));
  if (outside.has(PATHS.ledger)) ledger.outside = outside.get(PATHS.ledger);
  const captures = readCaptures(root, { rank: ledgerRank(ledger.entries), sketches });
  for (const p of captures.problems) problems.push({ ...p, artifact: PATHS.raw });
  for (const p of ledger.problems) problems.push({ ...p, artifact: PATHS.ledger });
  // A source sibling (ADR-0140) that no fetch names is a planted file, not a source: readCaptures
  // never indexes a sibling, so nothing else would see it (breaker review, 2026-10-04). The sibling an
  // entry names is the file of its name or, where the file is on disk only in another spelling, that
  // file - verifyLedger's `raw-spelling`, which says to rename it, where this said to remove it
  // (ADR-0248, decision 3): `spelledOnDisk`, which verifyLedger asks too. Any other sibling one key from
  // a named source was taken for it all the same, so a planted `.source.html` beside the source the
  // ledger names, one letter case, default-ignorable code point or compatibility form from it, was named
  // by nothing, and under `preflight --strict` a project whose only finding this was went from FAIL to
  // PASS (the phase-2 review of the remote route, round 3, 2026-11-13, reading round 2's verdicts;
  // ADR-0215, amended). The folder is still compared by its key, as before; the file by its name.
  const rawKey = spellingKey(PATHS.raw);
  const listings = new Map();
  const namedSources = new Set();
  for (const source of ledger.entries.map((e) => e.source).filter(Boolean)) {
    const onDisk = spelledOnDisk(root, source, listings) ?? rawPath(source);
    const slash = onDisk.lastIndexOf('/');
    if (slash !== -1 && spellingKey(onDisk.slice(0, slash)) === rawKey) namedSources.add(onDisk.slice(slash + 1));
  }
  for (const name of listFiles(at(PATHS.raw)).sort()) {
    if (!name.endsWith('.source.html')) continue;
    const rel = `${PATHS.raw}/${name}`;
    if (namedSources.has(name)) continue;
    problems.push({ kind: 'source-unnamed', artifact: PATHS.raw, file: rel,
      detail: `${rel} is a source sibling that no fetch in the ledger names - the collector writes a source beside its capture and records it; remove the file` });
  }

  // A data row whose ID is not in its table's form is RECORDED, never silently dropped.
  //
  // Found 2026-10-03 (output-reliability audit, G2): the three filters below kept only the
  // rows whose ID matched - `U_99`, a typo for `U-99`, was neither an unknown nor a problem.
  // The parser held 12 rows, the corpus 11 unknowns, `problems` was empty, and the gate had
  // nothing to say: a blocking question had vanished on a typo, which is the failure the gate
  // exists to prevent. A row that is empty in every cell stays silent - a blank line somebody
  // left in a table is not a requirement. An empty ID cell on a row that HOLDS something is
  // the typo's twin: the row says its piece and no check can find it (the first version kept
  // every empty ID silent on the premise that the templates ship empty rows; they ship empty
  // tables - found 2026-10-03, review of the G2 fix).
  const malformedIds = (table, artifact, pattern, form) => {
    for (const r of table.rows) {
      const id = (r.ID ?? '').trim();
      if (pattern.test(id)) continue;
      if (!id && !(r.cells ?? []).some((cell) => String(cell ?? '').trim())) continue;
      problems.push({
        kind: 'malformed-id', artifact, row: id || '(empty)', line: r.line,
        detail: id
          ? `row ID "${id}" is not of the form ${form}, so no check reads the row - rename it (the table's IDs are ${form}) or delete the row`
          : `a row with an empty ID cell holds content, and no check reads a row without an ID - give it one (the table's IDs are ${form}) or delete the row`,
      });
    }
  };
  malformedIds(unknownsTable, PATHS.discovery, /^U-\d+$/i, 'U-<number>');
  malformedIds(evidenceTable, PATHS.evidence, /^E-\d+$/i, 'E-<number>');
  malformedIds(subtopicTable, PATHS.map, /^[A-Z]+-\d+$/i, '<LETTERS>-<number>');

  const unknowns = unknownsTable.rows
    .filter((r) => /^U-\d+$/i.test(r.ID ?? ''))
    .map((r) => ({
      id: r.ID, text: r.Unknown ?? '', why: r[HEADERS.unknowns[2]] ?? '',
      status: (r.Status ?? '').trim().toUpperCase(), evidence: r.Evidence ?? '', line: r.line,
      cites: citedIn(r.Evidence),
    }));

  const evidence = evidenceTable.rows
    .filter((r) => /^E-\d+$/i.test(r.ID ?? ''))
    .map(evidenceRow);

  const subtopics = subtopicTable.rows
    .filter((r) => /^[A-Z]+-\d+$/i.test(r.ID ?? ''))
    .map((r) => ({
      id: r.ID, text: r.Subtopic ?? '', why: r[HEADERS.subtopics[2]] ?? '',
      status: (r.Status ?? '').trim().toUpperCase(), coveredBy: r['Covered by'] ?? '', line: r.line,
      cites: citedIn(r['Covered by']),
    }));

  const sources = sourcesTable.rows.map((r) => ({
    url: r.URL ?? '', type: (r.Type ?? '').trim().toUpperCase(), title: r.Title ?? '',
    retrieved: r.Retrieved ?? '', usedFor: r['Used for'] ?? '', line: r.line,
  }));

  // A cited capture that is not on disk is a corpus problem, not a check's discovery.
  for (const row of evidence) {
    if (!row.raw) continue;
    const named = projectFile(root, row.raw);
    if (named.problem === 'outside') {
      // A Raw cell that lands outside the project (a "../" spelling, or a link) is never
      // read: evidence-context printed such a file into an agent's context (2026-09-28).
      problems.push({ kind: 'raw-outside', artifact: PATHS.evidence, row: row.id, file: row.raw, line: row.line,
        detail: `${row.raw} (row ${row.id}) is outside the project - a Raw cell names a capture in ${PATHS.raw}/` });
      continue;
    }
    // A Raw cell naming a capture in another spelling is not on disk where case is not folded and
    // is where it is: `citations/raw-spelling` names it the same on both (ADR-0248).
    if (named.problem === 'missing' && !misspelledCapture(captures, row.raw)) {
      problems.push({ kind: 'raw-dangling', artifact: PATHS.evidence, row: row.id, file: row.raw, line: row.line });
    }
  }

  // The override log, read once, as the rest of the corpus is (`read`): its records, and the lines that are none
  // (ADR-0236).
  const overrideLines = overrideLog(root, { text: read(PATHS.overrides) });
  const underIntent = sectionOf(discoveryText, 'Build intent');
  const intentSeen = seenText(sectionOf(discoveryText, 'Build intent', { ends: intentEnds }));
  return {
    root,
    // Nothing where a reader sees no word in the section beside the scaffold's (`INTENT_PROMPTS`), or a TODO first.
    intent: ownLetters(intentSeen, INTENT_PROMPTS) && !STILL_TO_DO.test(intentSeen) ? underIntent : '',
    intentHeading: /^#{1,6}\s+Build intent\s*$/mi.test(discoveryText ?? ''),
    // The line of a Build intent the text holds and GitHub does not show (`sectionOf`), or 0.
    intentHidden: !letters(intentSeen) && letters(sectionOf(discoveryText, 'Build intent', { shown: false, ends: intentEnds }))
      ? discoveryText.split(/\r?\n/).findIndex((line) => /^#{1,6}\s+[*_`\s]*Build intent[*_`\s]*$/i.test(line)) + 1 : 0,
    discovery: { present: discoveryText !== null, text: discoveryText ?? '', table: unknownsTable },
    // Whether the evidence table travelled at all: the file, and a header row naming its columns.
    // `unreadable`: something stands at the path that could not be read as a file - a directory
    // in its place read as an absent file (independent audit 2026-11-04, FP-011; ADR-0199).
    // `outside`: the rule's words, `{ what, fix }`, for a file not read because it is no file of the project (`leadsOut`,
    // `file-outside` above) - not `unreadable`, which `exists` said through the link, so the checks named the link a file
    // that could not be read and sent the operator to git, which holds the link (the phase-2 review of the locks, round 8,
    // 2026-11-15, F10). The map, the source list and the plan carry the same.
    evidenceFile: { present: evidenceText !== null, text: evidenceText ?? '', found: evidenceTable.found, unreadable: unreadableAt(PATHS.evidence, evidenceText), outside: outsideAt(PATHS.evidence) },
    // The map, the source list and the plan, as the evidence table: whether each is there, and for
    // the two tables whether the file holds one the reader reads. Each was read as an empty table or
    // an absent file, and its loss was not named (independent audit 2026-11-04, FP-011's residual;
    // ADR-0233).
    map: {
      present: mapText !== null, unreadable: unreadableAt(PATHS.map, mapText), outside: outsideAt(PATHS.map), text: mapText ?? '', table: subtopicTable,
      topic: sectionOf(mapText, 'Topic').split(/\r?\n/).filter(Boolean).join(' ').trim(),
    },
    sourcesFile: { present: sourcesText !== null, found: sourcesTable.found, unreadable: unreadableAt(PATHS.sources, sourcesText), outside: outsideAt(PATHS.sources) },
    brief: { present: briefText !== null, text: briefText ?? '' },
    plan, planPresent: planText !== null, planUnreadable: unreadableAt(PATHS.plan, planText), planOutside: outsideAt(PATHS.plan),
    unknowns, evidence, sources, subtopics,
    captures, ledger,
    overrides: overrideLines.entries, overridesMalformed: overrideLines.malformed,
    gateOff: exists(at(PATHS.gateOff)),
    rawPresent: isDirectory(at(PATHS.raw)),
    problems,
  };
}

/**
 * What an output path would write over of the corpus, as a refusal in words, or null (#330).
 *
 * `export-warc --out` and `artifact create --output` wrote wherever they were pointed - over
 * the ledger, over a cited capture, into research/raw/ - and said "wrote", exit 0; the first
 * anyone heard of it was the commit gate refusing the altered evidence. research/raw/ is the
 * collector's alone (AGENTS.md; the edit gate denies it whatever the verdict), a capture an
 * evidence row cites is evidence wherever it sits, and the corpus's own files (PATHS) are not
 * an output either: a typo had replaced the evidence table with a WARC.
 *
 * Judged for EVERY project the path touches, not only `root`: the path resolves against the
 * working folder, so `create --root nested --output research/raw/.fetches.jsonl` landed on the
 * outer project's ledger (review of #330). The candidates are `root`, the working folder when
 * it holds research/, and the folder above every `research` folder on the target's real path.
 * By real location, as `writeBytes` follows a link, and case-folded where the filesystem
 * usually folds case.
 *
 * The refusal names the path - the operator's own, as typed, which ADR-0218's decision 5 prints
 * as given - and the IDs of the evidence rows that cite it, which the project's EVIDENCE.md
 * wrote. Each ID passes through `quote`, the printer's escaper (render.mjs, which this module
 * cannot load: it loads this one), and the printer writes the rest as it stands. Both printers
 * had escaped the whole refusal, so a path typed with a zero-width space was named as one that is
 * not there (the phase-2 review of the CLI output and escaping, 2026-11-10, F4's neighbours;
 * ADR-0218, amended 2026-11-13).
 *
 * The path is the one typed, relative to the working folder when it lies there, and never its real
 * spelling, which a link chose: `exports` linked into a folder under research/raw/ named with U+2028
 * and a line beginning PASS, or a default output name linked to a target holding ESC and BEL, put
 * the target's name raw into the refusal, where the operator had typed neither (the phase-2 review
 * of the CLI output and escaping, round 2, 2026-11-13, finding 2). Where the real path is another
 * than the one typed, it follows, through `quote` - a name the disk holds, not the operator's text.
 */
const CORPUS_FILES = Object.freeze({
  discovery: 'the Discovery Contract', map: 'the subtopic map', evidence: 'the evidence table',
  sources: 'the source list', timeline: 'the timeline', brief: 'the brief', plan: 'the collection plan',
  witnesses: 'the witness log', kit: 'the kit config', overrides: 'the override log',
  gateOff: 'the gate override', audits: 'the audit folder', agents: 'the standing protocol',
  architecture: 'the architecture map', gitattributes: 'the line-ending pins',
});

export function evidenceAt(root, target, { cwd = process.cwd(), quote = (text) => text } = {}) {
  const fold = process.platform === 'win32' || process.platform === 'darwin' ? (p) => p.toLowerCase() : (p) => p;
  const real = (p) => {
    let head = path.resolve(p);
    try { if (fs.lstatSync(head).isSymbolicLink()) head = path.resolve(path.dirname(head), fs.readlinkSync(head)); } catch { /* a new file */ }
    const tail = [];
    for (;;) {
      try { return path.join(fs.realpathSync.native(head), ...tail); } catch { /* not there yet: its folder */ }
      const up = path.dirname(head);
      if (up === head) return path.resolve(p);
      tail.unshift(path.basename(head));
      head = up;
    }
  };
  const same = (a, b) => fold(a) === fold(b);
  const within = (dir, abs) => same(dir, abs) || isInside(fold(dir), fold(abs));
  const at = real(target);
  const here = real(cwd);
  // Each relative to its own working folder, so that a working folder reached through a link adds nothing.
  const typed = path.resolve(target);
  const typedHere = path.resolve(cwd);
  const asTyped = within(typedHere, typed) && !same(typed, typedHere) ? relative(typedHere, typed) : typed;
  const asOnDisk = within(here, at) && !same(at, here) ? relative(here, at) : at;
  const shown = `${asTyped}${same(asOnDisk, asTyped) ? '' : ` (on disk ${quote(asOnDisk)})`}`;

  const projects = [real(root)];
  if (isDirectory(path.join(here, 'research'))) projects.push(here);
  for (let dir = path.dirname(at); path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    if (fold(path.basename(dir)) === 'research') projects.push(path.dirname(dir));
  }
  const unique = projects.filter((dir, i) => projects.findIndex((other) => same(other, dir)) === i);
  const citing = (project) => parseTable(readText(path.join(project, ...PATHS.evidence.split('/')), ''), HEADERS.evidence).rows
    .filter((r) => { const raw = normalizeRawCell(r.Raw ?? ''); return raw && same(real(resolve(project, raw)), at); })
    .map((r) => r.ID);
  const cited = (ids) => `the capture ${ids.map(quote).join(', ')} ${ids.length === 1 ? 'cites' : 'cite'}`;

  for (const project of unique) {
    const rawDir = real(resolve(project, PATHS.raw));
    if (!within(rawDir, at)) continue;
    const ids = citing(project);
    const what = same(at, real(resolve(project, PATHS.ledger))) ? 'the fetch ledger'
      : ids.length ? cited(ids)
        : same(at, rawDir) ? 'the capture folder' : `inside ${PATHS.raw}/`;
    return `${shown} is ${what}; ${PATHS.raw}/ holds fetched evidence and is written only by research.mjs. `
      + `Name a path outside ${PATHS.raw}/.`;
  }
  for (const project of unique) {
    const ids = citing(project);
    if (ids.length) return `${shown} is ${cited(ids)}; a cited capture is evidence and is written only by research.mjs. Name a path no evidence row cites.`;
  }
  for (const project of unique) {
    for (const [key, name] of Object.entries(CORPUS_FILES)) {
      const own = real(resolve(project, PATHS[key]));
      if (!within(own, at)) continue;
      return `${shown} is ${same(at, own) ? '' : 'inside '}${name} (${PATHS[key]}), one of the corpus's own files, `
        + 'which an export or a package never writes over. Name a path that is not one of the project\'s files.';
    }
  }
  return null;
}

// ---------------------------------------------------------------- joins (ADR-0015)

/**
 * A path the corpus records - a Raw cell, a ledger entry's `raw` or `source`, a capture's own name -
 * as the kit joins it: every backslash a `/`, and the `.`, `..` and empty segments resolved, which is
 * the path `resolve` opens on every machine (ADR-0248). Two names with one `rawPath` are one name to
 * every join - the capture behind a row, the fetch behind it, the rank, the cache's record. A Raw
 * cell's backslashes were read so since 2026-09-27 and the ledger's `raw` as written, so an entry
 * written with backslashes (a hand or another tool; the collector writes `/`) was "no entry in the
 * ledger - a hand-written capture is not evidence" beside an intact chain (independent audit
 * 2026-11-04, FP-035 (B-5)). Letter case and Unicode form are kept: whether two such spellings are
 * one file is the filesystem's answer, and machines answer it differently (`spellingKey`). A value
 * with a scheme or a drive (`https:`, `C:`) names no project path and is left as it is.
 */
export function rawPath(text) {
  const value = String(text ?? '').split(BACKSLASH).join('/');
  if (!value || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return value;
  const resolved = path.posix.normalize(value);
  return resolved === '.' || resolved === './' ? '' : resolved;
}

/**
 * The key under which some filesystem takes two recorded paths for one file: `pathKey` of the
 * `rawPath` (ADR-0197, ADR-0215). NTFS and APFS fold letter case, APFS Unicode form as well, Mac OS
 * Extended ignores some code points, a Linux folder that folds case every default-ignorable one (the key
 * drops them all: ADR-0215, amended 2026-11-10 and 2026-11-13), a ZFS dataset that normalizes by NFKC
 * folds compatibility forms (the key folds them too: amended again 2026-11-13, round 3), Linux otherwise
 * none of these - so two paths one key apart are one capture on the collector and none on a Linux builder.
 * Nothing joins by it: it finds the near miss, so that a finding names both spellings, on every
 * machine, where it said a capture or a ledger entry was missing (ADR-0248).
 */
export function spellingKey(text) {
  return pathKey(rawPath(text));
}

/** A row of the evidence table as every reader takes it, from the table `parseTable` read. */
export const evidenceRow = (r) => ({
  id: r.ID, retrieved: r.Retrieved ?? '', type: (r.Type ?? '').trim().toUpperCase(),
  url: r.URL ?? '', finding: r.Finding ?? '', raw: normalizeRawCell(r.Raw ?? ''), line: r.line,
});

function normalizeRawCell(cell) {
  const text = String(cell ?? '').trim();
  if (!text || text === '-') return '';
  const link = text.match(/\]\(([^)]+)\)/);
  const value = (link ? link[1] : text).trim().replace(/^`|`$/g, '');
  // Every backslash is a separator. Splitting on path.sep converted them only on Windows, so a
  // row written there passed on Windows and failed on a Linux builder (found 2026-09-27). The
  // ledger's side is read the same way since 2026-11-10 (`rawPath`, ADR-0248).
  return rawPath(value);
}

/**
 * A reviewer's recorded judgement, removed before citations are counted.
 *
 * WHY. `citedIds` returns every `E-##` mention in a cell, and a `[single-witness: ...]`
 * reason is prose a reviewer writes INSIDE that cell. So explaining why no second witness
 * exists - by referring to a row that demonstrates it - silently turned that row into a
 * citation. The unknown then read as corroborated while its own note denied it, and
 * `single-witness-stale` fired on a corpus that was correct.
 *
 * It caught its author three times in two days, across three different projects. The guard
 * was right every time and the MECHANISM was the problem: a note about evidence is not a
 * citation of it.
 *
 * The raw cell is untouched - `unknown.evidence` still carries the note, because the check
 * that reads the reason needs it. Only the citation extraction sees the stripped text.
 */
const REVIEW_NOTE = /\[(?:single-witness|render-reviewed):[^\]]*\]/gi;

export function stripReviewNotes(text) {
  return String(text ?? '').replace(REVIEW_NOTE, ' ');
}

/** The ids a cell cites: those a reader sees in it (`seenText`), a reviewer's notes aside. */
const citedIn = (cell) => citedIds(seenText(stripReviewNotes(cell)));

/** Every `E-##` / `U-##` / `D-##` id mentioned in a free-text cell. */
export function citedIds(text) {
  return [...String(text ?? '').matchAll(/\b([A-Z]+-\d+)\b/g)].map((m) => m[1]);
}

/**
 * The words of a cell written like an ID that `citedIds` does not read, each as `{ text, id }`:
 * letters in any case, any dash Unicode has (a hyphen, a non-breaking hyphen, an en or em dash),
 * digits - `e-19` and `E–22` read as `E-19` and `E-22`. A check names them; none is a citation
 * (independent audit 2026-11-04, FP-037 (B-7); ADR-0244).
 */
export function nearMissIds(text) {
  return [...String(text ?? '').matchAll(/(?<!\w)([A-Za-z]+)\p{Pd}(\d+)(?!\w)/gu)]
    .map((m) => ({ text: m[0], id: `${m[1].toUpperCase()}-${m[2]}` }))
    .filter((m) => m.text !== m.id);
}

/** The heading that `line` is, read as text: `{ level, title }`, the title in lower case and without its marks; or null. */
const headingAt = (line) => {
  const head = line.match(/^(#{1,6})\s+(.*)$/);
  return head && { level: head[1].length, title: head[2].replace(/[*_`]/g, '').trim().toLowerCase() };
};

/**
 * The body of the section `heading` heads: the lines below it to the next heading of its level or above, trimmed. Read as
 * GitHub shows the text: a line in a code block, a comment, a tag left open or a dropped footnote heads and
 * ends no section, and one with no line GitHub shows is empty - a Build intent inside a comment passed the gate (Fable's
 * review, 2026-12-24, F-102). `shown: false` reads every line as text, for a caller that asks what a write would lose. With
 * `ends`, which says whether the section ends at a line GitHub shows as text, a line it drops is left out too.
 */
export function sectionOf(text, heading, { shown = true, ends = null } = {}) {
  if (!text) return '';
  const lines = String(text).split(/\r?\n/);
  const want = heading.trim().toLowerCase();
  const { at, defs } = shown ? hiddenLines(lines) : { at: [], defs: new Set() };
  // Whether GitHub shows anything of a line. What follows a comment's `-->` on its line is shown.
  const shows = (line, i) => !defs.has(i) && Boolean(line.trim()) && !['tag', 'footnote'].includes(at[i]?.kind)
    && (at[i]?.kind !== 'comment' || line.split('-->').slice(1).some((part) => part.split('<!--')[0].trim()));
  let depth = 0;
  let some = false;
  const out = [];
  for (const [i, line] of lines.entries()) {
    const head = at[i] ? null : headingAt(line);
    if (head) {
      if (!depth && head.title === want) { depth = head.level; continue; }
      if (depth && head.level <= depth) break;
    }
    if (!depth) continue;
    if (ends && (at[i]?.kind ?? 'html') === 'html' && ends(lines, i, depth)) break;
    if (ends && (defs.has(i) || ['tag', 'footnote'].includes(at[i]?.kind))) continue;
    out.push(line);
    some ||= shows(line, i);
  }
  return some ? out.join('\n').trim() : '';
}

/**
 * The 1-based line that opens what keeps GitHub from showing the section `heading` heads - a code block or a comment left open above
 * it, or one that holds all it says - or 0, where the text holds no such section or GitHub shows it (`sectionOf`).
 */
export function sectionHiddenFrom(text, heading) {
  if (sectionOf(text, heading) || !sectionOf(text, heading, { shown: false })) return 0;
  const lines = String(text).split(/\r?\n/);
  const head = lines.findIndex((line) => headingAt(line)?.title === heading.trim().toLowerCase());
  return hiddenLines(lines).at.slice(head).find(Boolean)?.line ?? 0;
}

/** The capture behind an evidence row. An empty Raw cell matches on the URL alone. */
export function captureOf(corpus, row) {
  if (!row) return null;
  if (row.raw) return corpus.captures.byFile.get(row.raw) ?? null;
  if (row.url) return corpus.captures.byUrl.get(row.url) ?? null;
  return null;
}

/**
 * The fetch that produced an evidence row: its ledger entry plus its capture. An entry's `raw` is
 * read as `rawPath` reads it, as the Raw cell is (ADR-0248).
 */
export function traceOf(corpus, row) {
  const capture = captureOf(corpus, row);
  const wanted = row?.raw || capture?.file || '';
  const named = recordedPaths(corpus.ledger.entries).paths;
  const entries = corpus.ledger.entries.filter((e, i) => {
    if (e.op === 'fail') return false;
    if (wanted && named[i] === wanted) return true;
    if (!wanted && row?.url && e.url === row.url) return true;
    return false;
  });
  const fetch = entries.length ? entries[entries.length - 1] : null;
  return { row, capture, fetch, attempts: corpus.ledger.entries.filter((e) => e.url && e.url === row?.url) };
}

const RECORDED_PATHS = new WeakMap();

/**
 * Each ledger entry's `raw` as `rawPath` reads it, by position (`paths`), and the position of the last fetch recorded under
 * each name, a failure's left out (`last`): worked out once for a ledger read, not once a row.
 */
function recordedPaths(entries) {
  const held = RECORDED_PATHS.get(entries);
  if (held?.paths.length === entries.length) return held;
  const paths = entries.map((e) => rawPath(e?.raw));
  const made = { paths, last: new Map(entries.flatMap((e, i) => (e?.op !== 'fail' && paths[i] ? [[paths[i], i]] : []))) };
  RECORDED_PATHS.set(entries, made);
  return made;
}

/** Why two paths one `spellingKey` apart are not one name, in the words every finding about them uses (ADR-0248). */
// Each fold `pathKey` makes is named, with the filesystems that make it: it drops the code points HFS+ ignores too (ADR-0215,
// amended 2026-11-10), and a pair one of them apart was worded as letter case or Unicode form, which it is not (found
// fixing the phase-2 review of the remote route, F1, 2026-11-10). It drops every default-ignorable code point since, and a
// Linux folder that folds case drops each, so the words name them all (the phase-2 review of the remote route, round 2,
// 2026-11-13, R2-F1; ADR-0215, amended 2026-11-13). And it folds compatibility forms since, which a ZFS dataset that
// normalizes by NFKC folds and macOS does not (round 3, 2026-11-13, R3-F1).
export const TWO_SPELLINGS = 'a filesystem that folds letter case (Windows, macOS), Unicode form (macOS), a compatibility form such as a '
  + 'fullwidth letter (a ZFS dataset that normalizes by NFKC) or a default-ignorable code point, such as a zero-width non-joiner (Mac OS '
  + 'Extended drops sixteen of them, a Linux folder that folds case every one), reads the two as one file, and one that does not (Linux) as two';

/**
 * The capture a Raw cell names in another spelling - letter case, Unicode form, a compatibility form, a default-ignorable code point - when it names none
 * as written: the capture's own name, or null. The first in the capture folder's order where a
 * filesystem that keeps case apart holds two (ADR-0248).
 */
export function misspelledCapture(captures, raw) {
  if (!raw || !captures?.byFile || captures.byFile.has(raw)) return null;
  return bySpelling(captures.byFile, captures.byFile.size, () => [...captures.byFile.keys()].reverse()).get(spellingKey(raw)) ?? null;
}

const SPELLINGS = new WeakMap();

/**
 * Names by their `spellingKey`, the last of a key's winning, worked out once for what holds them (`owner`, while it holds
 * `size`): worked out again for every row that names a capture that is not there, 3,000 rows over 3,000 captures took 22 s,
 * and a few times as many the gate's whole time (Fable's review, 2026-12-24, F-48).
 */
function bySpelling(owner, size, names) {
  const held = SPELLINGS.get(owner);
  if (held?.size === size) return held.map;
  const map = new Map(names().map((name) => [spellingKey(name), name]));
  SPELLINGS.set(owner, { size, map });
  return map;
}

/**
 * A row whose Raw cell names its capture in another spelling than the file's: `{ cited, file, named,
 * seq }` - the Raw cell, the capture's name on disk, and the name the ledger records for that capture
 * with its entry's seq (the file's own name, and null, when no entry names it in any spelling) - or
 * null. The ledger's name is the one to keep: the ledger is evidence and is not rewritten. Its entry
 * naming the file as it is wins, then one naming the Raw cell's spelling, then the last naming either
 * in another spelling, as `traceOf` takes the last fetch (ADR-0248).
 */
export function misspelledCitation(corpus, row) {
  if (!row?.raw || captureOf(corpus, row)) return null;
  const file = misspelledCapture(corpus.captures, row.raw);
  if (!file) return null;
  const entries = corpus.ledger?.entries ?? [];
  const { paths, last } = recordedPaths(entries);
  const byPlace = () => [...last].sort(([, a], [, b]) => a - b).map(([name]) => name);
  const at = last.get(file) ?? last.get(row.raw) ?? last.get(bySpelling(last, last.size, byPlace).get(spellingKey(file)));
  return { cited: row.raw, file, named: at === undefined ? file : paths[at], seq: at === undefined ? null : (entries[at].seq ?? null) };
}

/**
 * What to change so that the Raw cell and the file both spell the name the ledger records, in words:
 * the Raw cell rewritten, the file renamed, or both (ADR-0248). The rename with git mv, because where the
 * filesystem reads the two names as one file a rename done otherwise leaves git the old name: git finds
 * it still there. And in two steps, through a name of its own, because there a direct git mv refuses -
 * it finds the new name taken, by the file itself ("destination exists"). Seen 2026-11-13 with git 2.55
 * on NTFS, which reads an accented letter and its capital as one name where git's core.ignorecase, an
 * ASCII comparison, does not: the direct git mv exited 128, the two steps recorded the rename, and a
 * rename outside git left the old name in git's index beside the new. The words said "with git mv, so that
 * git records the new name where the filesystem reads the two as one file", the command that fails there
 * (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F3), and before that "so that git
 * records a change of case alone" (round 2, its open question 1).
 *
 * Round 4 of that review (2026-11-13, R4-F2, R4-F11 and R4-F12; ADR-0215, amended):
 * - The two commands are printed only where every shell the kit names reads each name in plain double quotes as
 *   written (`printsInCommand`) and the name prints as itself (`printable`). They printed the names bare, so a capture
 *   named `A$(cmd).md` ran `cmd` in bash and in PowerShell when the line was pasted, and one holding a zero-width space
 *   printed escaped and named no file. Otherwise the names are given in words and no command is printed; `git mv` reads
 *   no names from a file.
 * - What is renamed is the first segment the two spellings part at: a capture folder spelled `Research/` is renamed once,
 *   where renaming each capture into it left the folder's spelling, and the finding, as they were.
 * - The direct git mv refuses where git takes the two names for two and the filesystem for one - a letter outside ASCII,
 *   a Unicode form, a compatibility form, a default-ignorable code point; for two ASCII letter cases git, with
 *   core.ignorecase, renames directly too (round 3's run). And where git records the ledger's name already - the file was
 *   renamed outside git - git mv has no file of the on-disk name to move, and the rename on disk alone is the fix.
 * - Outside a repository (`repository: false`) no git command is named: the rename is done on disk. Only handoff's
 *   remedy asks git whether there is one (`repository: true` or false); a finding's words, which run no git
 *   (`repository: null`, the default), name the rename on disk for a project outside one as well.
 */
export function misspellingFix({ cited, file, named }, { repository = null } = {}) {
  const alike = [cited, file].map((spelling) => alikeWords(String(spelling ?? ''), String(named ?? ''))).find(Boolean);
  return [
    cited !== named ? `write the Raw cell as ${named}` : '',
    file !== named ? renameWords(file, named, repository) : '',
  ].filter(Boolean).join(', and ') + (alike ? ` (${alike})` : '');
}

// The joiners U+200C and U+200D (`Join_Control`), which a finding prints as typed (`printableLine`).
const JOINERS = /\p{Join_Control}/gu;

/**
 * Why two spellings of one name are two, in words, or '': they are one string once each has its joiners dropped and is
 * put in NFKC. A finding prints a joiner as typed, and a composed letter and its decomposed spelling look the same in
 * every printer, so the fix read "rename X to X" in preflight's table, the commit gate's lines, the edit hook's reason
 * and handoff's findings, and a decomposed pair so in handoff's remedy as well (the phase-2 review of the CLI output and
 * escaping, round 3, 2026-11-14, finding 5; ADR-0218, amended 2026-11-14). The words compared NFC forms, so two
 * spellings one compatibility form apart - a no-break space and a space, a micro sign and a Greek mu - still read so with
 * no words, and they called a canonical singleton and its letter (the Kelvin sign and K) "a letter composed in one and
 * decomposed in the other", which neither is (round 4, 2026-11-15, finding 8; ADR-0218, amended 2026-11-15). They name
 * a compatibility form where NFC leaves the two apart, without "a line can show them as one name" (a superscript two
 * and a two print apart, and the Hangul fillers U+3164 and U+1160 as two escapes); a letter composed in one and
 * decomposed in the other only where one spelling is in NFC and the other in NFD; and canonically equivalent characters
 * otherwise. No character `printable` escapes has a canonical decomposition or a combining class but 0, or is part of
 * another's NFC (checked over every code point, Node 24.20.0, Unicode 17.0), so two canonically equivalent spellings
 * hold the same escapes in the same places. The names stay as they are.
 */
function alikeWords(a, b) {
  const drop = (text) => text.replace(JOINERS, '');
  const [x, y] = [drop(a), drop(b)];
  if (a === b || x.normalize('NFKC') !== y.normalize('NFKC')) return '';
  const nfc = (text) => text.normalize('NFC');
  const nfd = (text) => text.normalize('NFD');
  const compatible = nfc(x) !== nfc(y);
  const ways = [];
  if (compatible) ways.push('by a compatibility form, such as a no-break space for a space or a micro sign for a Greek mu');
  else if (x !== y) {
    ways.push((nfc(x) === x && nfd(y) === y) || (nfd(x) === x && nfc(y) === y)
      ? 'in Unicode form, a letter composed in one and decomposed in the other'
      : 'in Unicode form, by canonically equivalent characters, such as the Kelvin sign for a K');
  }
  if (a.normalize('NFKC') !== b.normalize('NFKC')) ways.push('by a zero-width joiner or non-joiner, U+200D or U+200C');
  return `the two spellings differ only ${ways.join(', and ')}${compatible ? '' : ', so a line can show them as one name'}; `
    + 'handoff --json lists both as they are, in misspelled';
}

/** The rename of `misspellingFix`: the first segment `file` and `named` part at, in two steps, with or without git. */
function renameWords(file, named, repository) {
  const [have, want] = [String(file).split('/'), String(named).split('/')];
  let at = 0;
  while (at < have.length - 1 && at < want.length - 1 && have[at] === want[at]) at += 1;
  const folder = at < have.length - 1 && at < want.length - 1;
  const [from, to] = [have.slice(0, at + 1).join('/'), want.slice(0, at + 1).join('/')];
  const what = folder ? `the folder ${from}` : from;
  const head = `rename ${what} to ${to}, the ${folder ? 'spelling' : 'name'} the ledger records,`;
  if (repository === false) {
    return `${head} on disk, in two steps through a name of its own - ${from} to ${from}.renaming, then to ${to} - `
      + 'since where the filesystem reads the two as one file a direct rename may find the new name taken, by the file '
      + 'itself (this project is in no repository, so no git command is named)';
  }
  const why = 'a direct git mv refuses where git takes the two names for two and the filesystem for one (a letter outside ASCII, '
    + 'a Unicode form, a compatibility form, a default-ignorable code point)';
  const already = `if git records ${to} already (git ls-files lists it) - renamed outside git - rename it on disk alone`
    + `${repository === null ? ', and outside a repository rename it on disk in the same two steps' : ''}`;
  // Printed as a command only where each name is read as written by every shell the kit names (`printsInCommand`) and
  // prints as itself: every printer of these words escapes as `printable` does, so a name holding a zero-width space, which
  // a shell reads as written, was named escaped in the command, and the command named no file (R4-F2).
  if ([from, `${from}.renaming`, to].every((name) => printsInCommand(name) && printable(name) === name)) {
    return `${head} with git mv in two steps through a name of its own - git mv "${from}" "${from}.renaming", then `
      + `git mv "${from}.renaming" "${to}" - since ${why}; ${already}`;
  }
  return `${head} with git mv in two steps through a name of its own - ${from} to a name of its own, then that name to ${to} - `
    + `typing each name for your shell: no command is printed for a name a shell would read in part, or one that prints `
    + `escaped; ${why}; ${already}`;
}

/**
 * The name a recorded path has on disk under `root` when it is there only in another spelling - each
 * folder and the file looked up in its folder's listing, by name and then by `pathKey` - or null:
 * on disk as written (`rawPath`), or not at all, or not a path below `root`. Asked of the listings,
 * never of a lookup by name: Windows and macOS answer that one for any spelling of the name, Linux
 * for the one written, so a ledger naming a capture in another case verified on one machine and
 * missed a capture on the next (ADR-0248). `listings` keeps each folder's listing for a caller that
 * asks about many paths.
 */
export function spelledOnDisk(root, rel, listings = new Map()) {
  const segments = rawPath(rel).split('/');
  if (!segments[0] || segments[0] === '..') return null;
  let dir = root;
  let spelled = false;
  const found = [];
  for (const segment of segments) {
    if (!listings.has(dir)) {
      let names = null;
      try { names = fs.readdirSync(dir); } catch { /* not a folder, or not readable: left to the lookup by name */ }
      const byKey = new Map();
      for (const name of names ?? []) if (!byKey.has(pathKey(name))) byKey.set(pathKey(name), name);
      listings.set(dir, names && { names: new Set(names), byKey });
    }
    const listing = listings.get(dir);
    const name = !listing ? undefined : listing.names.has(segment) ? segment : listing.byKey.get(pathKey(segment));
    if (name === undefined) return null;
    if (name !== segment) spelled = true;
    found.push(name);
    dir = path.join(dir, name);
  }
  return spelled ? found.join('/') : null;
}

/** The claim an unknown rests on: the first cited row's finding, else its own text. */
export function claimOf(corpus, unknown) {
  for (const id of unknown?.cites ?? []) {
    const row = corpus.evidence.find((e) => e.id.toUpperCase() === id.toUpperCase());
    if (row?.finding) return row.finding;
  }
  return unknown?.text ?? '';
}

// ---------------------------------------------------------------- writers

/**
 * Map values given in the CANONICAL header's order onto the header actually on disk.
 *
 * The reader accepts a reordered header, so a writer that inserted values positionally
 * wrote them into whatever columns happened to be there: with `URL` and `Retrieved`
 * swapped, a collected row put the date in the URL cell and `P` in the retrieval cell,
 * and nothing complained. A header the canonical set does not cover is refused rather
 * than guessed at - the alternative is silent evidence corruption.
 *
 * So is a header that lacks a canonical column (ADR-0233): its cell was dropped with no word, so
 * an evidence table without `Raw` took a row with no capture link, and a source list without
 * `Used for` a row without what it was for (found while fixing a residual of #442, 2026-11-09).
 * The checks before a collection ask this function (`assertHeadersWritable`), so they refuse it
 * too, before anything is spent.
 */
export function alignToHeader(canonical, cells, actual) {
  if (!actual || actual.length === 0) return cells;
  const byName = new Map(canonical.map((name, i) => [name.trim().toLowerCase(), cells[i] ?? '']));
  const unknown = actual.filter((name) => !byName.has(name.trim().toLowerCase()));
  const onDisk = new Set(actual.map((name) => name.trim().toLowerCase()));
  const missing = canonical.filter((name) => !onDisk.has(name.trim().toLowerCase()));
  if (unknown.length || missing.length) {
    const quoted = (names) => names.map((n) => `"${n}"`).join(', ');
    const lacks = missing.length ? `lacks ${quoted(missing)}, which the writer writes` : '';
    const err = new Error(unknown.length
      ? `refusing to write: the table's header holds ${quoted(unknown)}, `
        + `which is not in the expected set (${canonical.join(', ')})${lacks ? `, and ${lacks}` : ''}. `
        + 'Restore the header or migrate the table; a positional write here corrupts evidence silently.'
      : `refusing to write: the table's header ${lacks} (the expected set is ${canonical.join(', ')}). `
        + `Restore the column${missing.length === 1 ? '' : 's'} or migrate the table; a row written here would lose its `
        + `${quoted(missing)} cell${missing.length === 1 ? '' : 's'} silently.`);
    err.code = 'UNSUPPORTED_HEADER';
    throw err;
  }
  return actual.map((name) => byName.get(name.trim().toLowerCase()) ?? '');
}

const HIDDEN_BY = {
  fence: 'a fenced code block', comment: 'an HTML comment', indented: 'an indented code block', html: 'an HTML block',
  tag: 'an HTML tag',
};

// The block a `hiddenLines` record names, in the words the reader and the writer share.
function blockNamed(record) {
  if (record.reopened) return `an HTML comment reopened at line ${record.reopened} by a \`<!--\` after its \`-->\``;
  if (record.repeats) return `a footnote definition that starts at line ${record.line} and repeats the label of the one at line ${record.repeats}`;
  if (record.kind === 'footnote') return `a footnote definition that starts at line ${record.line} and that nothing refers to`;
  return `${HIDDEN_BY[record.kind]} that starts at line ${record.line}`;
}

// Why GitHub may show a table that a tag or a comment an HTML block left open hides in the kit, or
// hide one the kit shows (`doubtOf`): the reason, then the remedy. Past raw HTML in a paragraph, a
// heading or a cell (`why` 'inline'), a `<select>` left open (`why` 'select'), or a start tag that
// opens raw text (`why` 'raw', inline or in an HTML block), its own (G-1, G-5, I-F1, I-F2) - and in
// the words of GitHub's markdown rendering where only its reading is in doubt (`markdown`, and `pi`
// for a `<?` it may read two ways; the re-review of 934a194, C37-F1). Inside a raw HTML span a
// backslash is written as it stands, and an inner tag a backslash before the span's first `<` leaves
// whole may be a span of its own the tagfilter does not weigh (`<title` before a vertical tab), so the
// remedy names the line the span starts at and asks for each of its `<` escaped (`start`; C37-F2, the
// re-review of 09fba94, C37b-F4). Past an HTML block that leaves the two renderings in different
// states, the browser out of text and markdown mode in it (`apart`), or a quoted value a quote mark
// GitHub writes may end before a text's raw HTML (`why` 'value'), in words of their own (C37b-F1, F2);
// the block's remedy names the markup whose `<` to escape, counted over its line from where it starts
// (`sinceAt`) once, here, where the words are made (the re-review of 04f91ef, C37c-F3; of c8ff62d, C37e-F2).
// Past a tag a block left open in a list item, with a paragraph on the item's next line, which GitHub
// writes with no tag before it where the list is tight (`why` 'tight', C37c-F1), in words of its own; past
// a bogus comment left so, which the first `>` GitHub writes after it ends, in its own (`bogus`, C37d-F6;
// a `>` typed in the paragraph GitHub writes as `&gt;`, which ends nothing, the re-review of c8ff62d, C37e-F3).
// A tag of a table's part in a cell (`why` 'part'), in words that say what the browser does with it, and the
// remedy naming which of its spelling on the line to write as `&lt;` (the reader gate's first batch).
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (n) => ORDINAL[n - 1] ?? `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const openerNamed = ({ label, nth, of }) => `${of > 1 ? `the ${ordinal(nth)} ` : ''}\`${label}\``;
// Where the remedy puts the backslash that undoes a bare link running into the raw HTML, by where GitHub makes that
// link (`gluedOnLine`): before the `:` after its scheme, or, for a `www.` with no scheme, before the dot after its
// `www`. The remedy offered either, and followed at the dot of an `https://www.` address or at a port's `:`, GitHub
// still made the link, hid the table, and the reader refused again in the same words (the re-review of 90d6b4e,
// C41-F4; its seed pages, rendered in both modes on 2026-11-09).
const UNGLUE = {
  scheme: "write a backslash before the `:` after that address's `http`, `https` or `ftp`",
  www: "write a backslash before the dot after that address's `www`",
  both: "write a backslash before the `:` after the `http`, `https` or `ftp` of each such address, or before the dot after its `www` where it has none",
};
function doubtWords({ record, closer, after, why }) {
  if (record.kind === 'front') {
    return [`it stands between the \`---\` at line 1 and line ${record.end}, which GitHub's file view reads as front matter and shows as data, not as Markdown`,
      'write a line above that first `---`, or take the table out of the block'];
  }
  const reader = record.markdown ? "GitHub's markdown rendering" : 'the browser';
  // Where a bare link runs into the raw HTML (`glued`), a backslash or a backtick written before its `<` is the link's,
  // and the escape or the code span left the table in doubt, and hidden on GitHub: the link is undone first, as the
  // writers undo it (`unglued`; found while fixing the fresh-eyes re-review of ab08129, F2), where GitHub makes it.
  const unglue = record.inline ? UNGLUE[record.glued] : undefined;
  const glued = Boolean(unglue);
  const runsIn = glued ? '; a bare web address runs into that raw HTML, and its link takes in a backslash or a backtick written before its `<`' : '';
  const escape = glued
    ? `${unglue}, and escape each \`<\` of the raw HTML that starts at line ${record.start ?? record.line}`
    : `write the raw HTML that starts at line ${record.start ?? record.line} in a code span, or escape each \`<\` in it`;
  const opener = record.sinceAt ? openerAt(...record.sinceAt) : null;
  if (why === 'raw') {
    const where = record.inline ? `the raw HTML at line ${record.line} holds` : `an HTML block holds, at line ${record.line},`;
    if (record.pi) {
      return [`${where} a \`<?\` before a character past ASCII, and a \`<\` before its \`>\` that ${reader} reads as part of a `
        + `processing instruction if it takes that character for a letter, and as HTML if not${runsIn}`, record.inline ? escape : 'write each `<` between that `<?` and the next `>` as `&lt;`'];
    }
    // A `<template>` its cell leaves open (the re-review of b228080, C37f-F3), or one in a table a tag left open took in,
    // which is no cell (`eaten`; the reader gate's batch 4).
    if (record.template && record.eaten) {
      return [`an HTML tag that starts at line ${record.eaten} is left open where its HTML block ends, and takes in the \`<table>\` start `
        + `tag of the table GitHub writes after it, so the browser builds no table there, and the \`<template>\` start tag at line `
        + `${record.line} in that table is no cell's: the browser takes what GitHub writes after it into that element`, 'close the tag inside its block'];
    }
    if (record.template) {
      return [`${where} a \`<template>\` start tag in a cell, which GitHub writes as it stands and the cell does not close, and the `
        + `browser takes the cells, rows and tables GitHub writes after it into that element${runsIn}`, escape];
    }
    return [`${where} a \`<${record.raw}>\` start tag that GitHub writes as it stands, and ${reader} reads what GitHub writes `
      + `after it as that element's text${runsIn}`, record.inline ? escape : 'write its `<` as `&lt;`'];
  }
  if (why === 'select') {
    // In a table a tag left open took in, no cell's end closes it either (`eaten`; the reader gate's batch 4).
    if (record.eaten) {
      return [`an HTML tag that starts at line ${record.eaten} is left open where its HTML block ends, and takes in the \`<table>\` start `
        + `tag of the table GitHub writes after it, so the browser builds no table there, and no cell's end closes the \`<select>\` at `
        + `line ${record.line} in that table: the browser drops the tables GitHub writes after it until the select is closed`, 'close the tag inside its block'];
    }
    // Past the tag of a table's part that ended its table, no cell's end closes it (the re-review of b228080, C37f-F4).
    if (record.ended) {
      const ender = openerAt(...record.ended.sinceAt);
      return [`a \`<select>\` at line ${record.line} stands in a cell past the \`${record.ended.part}\` at line ${record.ended.line}, which ends `
        + 'its table there, so no cell\'s end closes it, and the browser drops the tables GitHub writes after it until the select is closed',
      `write ${openerNamed(ender)} at line ${record.ended.line} as \`&lt;${ender.label.slice(1)}\``];
    }
    return [`a \`<select>\` at line ${record.line} is left open where its block ends, and the browser drops the tables GitHub `
      + 'writes after it until the select is closed', 'close the select inside its block'];
  }
  // An `<svg>` or a `<math>` an HTML block left open, and after it a void element an HTML block holds, or a thematic
  // break (`foreign`; the reader gate's batch 2) - or a void element the block that opened it holds before closing it
  // (`same`), whose remedy closes it before that element, as the batch's control did (the reader gate's batch 4). An end
  // tag may close the element past the void element all the same, and GitHub then shows what follows (the re-review of
  // 287c45e, C68-F5: D1, D2, D3 and D6 shown in both modes), and the elements are read on the safe side (C68-F2), so the
  // words say GitHub may write nothing it shows, and the remedy offers to leave the drawing out. One a paragraph or a
  // heading leaves open past its end is named by it (`by`, C68-F4); an end tag a stack kept from closing one (`stuck`), by
  // the element that kept it, which the remedy closes first: closing the svg again changed nothing (C68-F2: LP1). One the
  // gfm rendering alone holds open, where no end tag of its name is to blame (`only`), may be open in the markdown
  // rendering too (C68-F6: GO1x hid in both modes). A footnote GitHub writes inside one is named (`note`, C68-F2: K9).
  if (why === 'foreign') {
    const tag = `\`<${record.foreign}>\``;
    const an = record.foreign === 'svg' ? 'an' : 'a';
    const st = record.stuck;
    // An end tag kept from closing one past an HTML block the reader reads two ways (`split`) names that block and the
    // markup left open before it (the re-review of c641676, C79-F5: X1).
    const stuck = !st ? '' : st.split !== undefined
      ? `, and ${st.who} may close nothing at the \`</${st.end}>\` at line ${st.line}, past the HTML block at line ${st.at}, which GitHub may read as the markup left open at line ${st.split} goes on or from text`
      : `, and ${st.who} may close nothing at the \`</${st.end}>\` at line ${st.line}, past the \`<${st.name}>\` at line ${st.at}`;
    const kp = record.by && record.kept;
    const kept = kp ? `, where the \`<${kp.name}>\` at line ${kp.at} inside it keeps the ${record.by}'s end from closing it` : '';
    const remedy = (close) => `${st?.split !== undefined ? `close the markup at line ${st.split} inside its block`
      : st ? `close the \`<${st.name}>\` at line ${st.at} before the \`</${st.end}>\` at line ${st.line}`
        : kp ? `close the \`<${kp.name}>\` at line ${kp.at} in that ${record.by}` : close}, or leave the drawing out of this file`;
    const past = record.hit ? `the \`<${record.hit}>\` in the HTML block at line ${after}` : `the thematic break at line ${after}`;
    // A footnote the body's element is carried into (`note`) is one GitHub may write inside it: an end tag of an element
    // around it may have closed it (the re-review of c641676, C79-F4: the words said GitHub writes it there, and named the
    // body's block as the footnote's).
    const opened = record.note ? `GitHub may write the footnote definition at line ${record.note} inside the ${tag} element ${record.by ? `the ${record.by}` : 'the HTML block'} at line ${record.line} opens`
      : record.by ? `the ${record.by} at line ${record.line} leaves ${an} ${tag} element open past its end`
        : `an HTML block leaves ${an} ${tag} element open at line ${record.line}`;
    // An end tag GitHub's gfm rendering does not close it at (`gfm`): its remedy writes that end tag as GitHub closes the
    // element at (the reader gate's batch 4). Only a void element is past it then: the markdown rendering closed it.
    if (record.gfm) {
      return [`${opened}${kept}, which GitHub's gfm rendering does not close at the end tag at line ${record.gfm}, whose \`>\` does not follow its name${stuck}, `
        + `and GitHub's gfm rendering may write nothing it shows after ${past}`, remedy(`write the end tag at line ${record.gfm} as \`</${record.foreign}>\``)];
    }
    if (record.same) {
      return [`an HTML block opens ${an} ${tag} element at line ${record.line} and holds the \`<${record.hit}>\` at line ${after} before closing it${stuck}, `
        + `and GitHub may write nothing it shows after that \`<${record.hit}>\``, remedy(`close the ${tag} element with \`</${record.foreign}>\` before the \`<${record.hit}>\``)];
    }
    // Past a void element, one rendering alone holds one open where no end tag of its name is to blame (`only` 'gfm', or
    // `markdown` past a paragraph that closed one and opened another; the re-review of 4b51608, C60-F1).
    const who = !record.hit || record.markdown ? "GitHub's markdown rendering" : record.only === 'gfm' ? "GitHub's gfm rendering, and perhaps its markdown rendering," : 'GitHub';
    return [`${opened}${kept}${stuck}, and ${who} may write nothing it shows after ${past}`,
      remedy(`close the ${tag} element with \`</${record.foreign}>\` ${record.by ? `in that ${record.by}` : 'inside its block'}`)];
  }
  if (why === 'value') {
    return [`${blockNamed(record)} is left open in a quoted value where its HTML block ends, and a quote mark GitHub writes may `
      + `end the value before the raw HTML at line ${after}, which is then read as HTML`, 'close the tag inside its block'];
  }
  if (why === 'tight' && record.bogus) {
    const named = `${opener.of > 1 ? '' : 'the '}${openerNamed(opener)} at line ${record.line}`;
    return [`${named} is left open as a bogus comment where its HTML block ends in a list item, and where the list is tight GitHub `
      + `writes the paragraph at line ${after} with no tag before it, so the browser ends the comment at the first \`>\` GitHub writes `
      + 'after it and reads what follows as HTML', `close ${named} with a \`>\` inside its block`];
  }
  if (why === 'part') {
    const name = record.part.replace(/[</>]/g, '');
    const effect = record.part === '</table>' ? 'ends the table there, and the rows after it are not in it'
      : record.ends ? 'ends the table there, past the end of its cell or its row before it, and the rows after it are not in it'
        : record.part === '<table>' && record.rows ? 'builds a table inside the cell, with rows of its own'
          : record.part === '<table>' ? 'opens a table inside the cell, which takes in the cells and rows after it'
            : name === 'td' || name === 'th' ? 'ends the cell there and opens another, which moves the cells after it one place on'
              : 'ends the cell and its row there, and reads what follows as another row';
    return [`the raw HTML at line ${record.line} holds a \`${record.part}\` in a cell, which GitHub writes as it stands, and ${reader} `
      + `reads it as part of the table: it ${effect}`, `write ${openerNamed(opener)} at line ${record.line} as \`&lt;${opener.label.slice(1)}\``];
  }
  if (why === 'tight') {
    return [`${blockNamed(record)} is left open${record.markdown ? ` in ${reader}` : ''} where its HTML block ends in a list item, and where `
      + `the list is tight GitHub writes the paragraph at line ${after} with no tag before it, so ${record.markdown ? 'that rendering' : 'the browser'} `
      + 'reads its text as the tag\'s attributes, where a quote mark can keep the tag open past the table', 'close the tag inside its block'];
  }
  if (why === 'inline') {
    const left = record.kind === 'comment' ? 'an HTML comment' : record.quoted ? 'a quoted attribute value' : 'a tag';
    const reason = record.apart ? `leaves ${left} open in the browser, where GitHub's markdown rendering is back in text and reads the raw HTML GitHub writes after it`
      : record.kind === 'comment' ? `leaves an HTML comment open in ${reader}, which hides what GitHub writes after it up to the next \`-->\``
        : !record.markdown ? 'leaves a quoted attribute value open, and the browser ends it at the next quote mark GitHub writes, which can come before the table'
          : record.pi ? `leaves a \`<?\` open in ${reader}, which reads what GitHub writes after it as part of a processing instruction or as HTML`
            : record.quoted ? `leaves a quoted value open in ${reader}, which ends it at the next quote mark GitHub writes, which can come before the table`
              : `leaves a tag open in ${reader}, which ends it at the next \`>\` GitHub writes, which can come before the table`;
    return [`the raw HTML at line ${record.line} ${reason}${runsIn}`, record.inline ? escape : `write ${openerNamed(opener)} at line ${record.line} as \`&lt;${opener.label.slice(1)}\``];
  }
  if (after) {
    return [`${blockNamed(record)} is left open where its HTML block ends, and GitHub may close it before the HTML block at `
      + `line ${after}, which the browser would then read otherwise`, `close the ${record.kind === 'tag' ? 'tag' : 'comment'} inside its block`];
  }
  if (record.kind === 'tag') {
    return [`${blockNamed(record)} is left open where its HTML block ends, and the browser ends it at the next \`>\` or quote `
      + 'mark GitHub writes, which can come before the table', 'close the tag inside its block'];
  }
  return [`${blockNamed(record)} is left open where its HTML block ends, and the \`-->\` at line ${closer + 1} may close it `
    + 'on GitHub before the table', 'close the comment inside its block'];
}

/**
 * Why a row for a table with `header` cannot be written where the reader would read it, or null
 * when it can (review of #441, 2026-11-06, finding 1; ADR-0204). With a table the reader reads,
 * the row goes below its last row. With none, the writer starts a table at the end of the file,
 * which is in a block as well when the body ends inside one never closed (`open` true): a fence, an
 * HTML block of type 1 or 3 to 5, a comment or a tag left open, or a comment cut off where the
 * block holding it ends (`runaway`); and no check can judge it past what leaves the body in doubt -
 * raw HTML in a paragraph, a heading or a cell that leaves a comment or a quoted value open, a
 * `<select>` left open, an HTML block the browser may read otherwise (`kind` 'doubt', with `end`, the
 * `line` of what does, and the `reason` and `remedy` of `doubtWords`; G-1, G-5). And a table with this header that GitHub does not show as one -
 * in a block that hides it, a comment or a tag a footnote leaves open among them (`footnote`), or
 * over a delimiter row it makes no table of (`kind` 'not-a-table', with `why`) - with rows below it
 * would be left behind by the new one, which numbers its own from the first id again. A header with
 * no rows - an example, commented out - holds nothing a new table would leave behind.
 *
 * Refused as well, whether or not the reader reads a table (re-review of dde656a, 2026-11-08):
 * - a footnote reference whose label holds an entity name the kit cannot decode, where the table is
 *   looked for among the footnotes (`kind` 'uncertain', with its `line`, `ref` and `name`);
 * - a table GitHub shows with this header that the header search passes over, before the one read
 *   (`before`, its 1-based line) or anywhere when none is read, as the row could go to the wrong
 *   table or the new table stand beside it; and, wherever it stands, one whose lines a carriage
 *   return alone ends, which no check can place (`kind` 'unread', with the `line` of its header -
 *   the file's, and `gline`, GitHub's, where a carriage return alone makes them differ - and its
 *   `shape`, a key of `UNREAD`);
 * - a table with this header that no check can tell GitHub shows or hides - a tag or a comment hiding
 *   it GitHub may close earlier, or one an HTML block above it may leave open on GitHub alone - before
 *   the one read, that one itself (`same`), or with none read (`kind` 'doubt', with its `line`, the
 *   `reason` and `remedy` of `doubtWords`, and `before`).
 * - a second table with rows and with the columns of the one read, which GitHub shows after it, or
 *   may - one a tag or a comment hides that GitHub may close earlier, with the `reason` and `remedy`
 *   of `doubtWords` - as no check reads its rows and a row written to the first could repeat an id it
 *   holds (`kind` 'second', with its `line` and the `table` read; F01's second-table residual, ADR-0206).
 *   Also one of other columns, before the one read or after it, that `readTable` names (`why` and
 *   `move`; ADR-0206, amended 2026-12-24).
 * - a later table the header search would take, which GitHub hides with a block never closed or inside
 *   an HTML block, or may hide, as the file may mean that one (`kind` 'later', with its `line`, the
 *   `table` read, the `reason` and `remedy`, and `maybe`; the reader gate's batch 2, ADR-0203);
 * - the end of the file past the table read, in a block the body never closes or past decision 8's
 *   doubt, which GitHub does not show as Markdown, or may hide (`kind` 'end', with the `line` it
 *   starts at, the `table` read, the `reason` and `remedy`, and `maybe`; ADR-0203, amended 2026-11-10).
 *
 * Nor is a row written to a table the reader stops in above rows GitHub still shows (`kind` 'split',
 * the `line` it names, the `table` header's line and the reader's `detail`): it was numbered from the
 * rows above the stop and placed among them, a second U-2 beside the one no check read (re-review of
 * 88fe19a, 2026-11-07, F1). Nor to a table holding a row whose ID or Status GitHub shows otherwise
 * than the reader reads it (`kind` 'split' with `unshown`, the column's name; ADR-0244): a builder
 * request reads an unknown's Status there. Returns the record from `hiddenLines` (`kind`, the `line`
 * that opened it) with `open`.
 */
export function tableHidden(text, header) {
  return writeCheck(text, header).hidden;
}

// `tableHidden` with the table the reader found, which the writers then write into. The file is
// read once: the reader's lines and blocks are judged here too.
function writeCheck(text, header) {
  const { out: table, lines, read, uncertain, unread, doubt, second, later, end, invisible } = readTable(text, header);
  if (uncertain) return { table, hidden: { kind: 'uncertain', line: uncertain.line, ref: uncertain.ref, name: uncertain.name, open: false } };
  if (unread) return { table, hidden: { kind: 'unread', ...unread, open: false } };
  if (doubt) return { table, hidden: { kind: 'doubt', ...doubt, open: false } };
  if (second) return { table, hidden: { kind: 'second', ...second, open: false } };
  if (later) return { table, hidden: { kind: 'later', ...later, open: false } };
  if (end) return { table, hidden: { kind: 'end', ...end, open: false } };
  if (invisible) return { table, hidden: { kind: 'invisible', ...invisible, open: false } };
  if (table.found) {
    const split = table.problems.find((problem) => problem.kind === 'table-split');
    const unshown = split?.unshown ? { unshown: split.unshown } : {};
    const off = split?.off ? { off: true } : {};
    return { table, hidden: split ? { kind: 'split', line: split.line, table: table.line, detail: split.detail, ...unshown, ...off, open: false } : null };
  }
  if (!text) return { table, hidden: null };
  const { at, open, heads, tables } = read;
  let held = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (!headerAt(lines, i, header)) continue;
    if (!at[i] && heads[i] === true) return { table, hidden: null };
    const record = at[i] ?? { kind: 'not-a-table', line: i + 1, why: heads[i] };
    // Its first row: the line below the separator, in the same block, holding a cell divider.
    const row = lines[i + 2] ?? '';
    if (!held && (at[i] ? at[i + 2] === at[i] : !at[i + 2]) && !isSeparator(row) && /(^|[^\\])\|/.test(row)) held = record;
  }
  if (open) return { table, hidden: { ...open, open: true } };
  // A table GitHub shows with this header that the header search passes over: a new table would
  // stand beside it, its rows unread (re-review of 116a2a3, 2026-11-07, finding 2).
  for (const t of tables) {
    if (!t.cr && (at[t.line] || headerAt(lines, t.line, header))) continue;
    if (!namesHeader(splitRow(t.text.trim()), header)) continue;
    return { table, hidden: { kind: 'unread', line: t.line + 1, ...(onGitHub(t) ? { gline: t.gline } : {}), shape: unreadShape(t, lines), ...(t.crIn ? { crIn: t.crIn } : {}), open: false } };
  }
  if (held) return { table, hidden: { ...held, open: false } };
  // What leaves the body in doubt leaves its end so too, and the table the writer would start there
  // (`endUnsure`, G-1, G-5).
  const u = read.endUnsure;
  if (!u) return { table, hidden: null };
  const [reason, remedy] = doubtWords({ record: u.record, closer: -1, after: u.line, why: u.why });
  return { table, hidden: { kind: 'doubt', end: true, line: u.line, reason, remedy, before: 0, same: false, open: false } };
}

// Why a table GitHub shows is passed over by the header search, and the remedy.
const UNREAD = {
  pipes: ['its header has no outer pipes', 'write the header between pipes'],
  quote: ['it stands in a block quote', 'move it out of the quote'],
  cr: ['its lines end with a carriage return alone, which GitHub reads as a line end and the kit does not',
    'end its lines with LF or CR LF'],
  marker: ["its header starts on the line of a list item's marker or a footnote definition's label",
    'start the header on a line of its own'],
};
// A table whose header or delimiter row stands on a line led by `>` is in a block quote: a header GitHub took in
// lazily below a quote's paragraph has no `>`, and was named as one on a list item's marker line (the reader
// residual: a lazy header in a block quote).
const unreadShape = (t, lines) => (t.cr ? 'cr' : [lines[t.line], lines[t.line + 1] ?? ''].some((l) => /^\s*>/.test(l)) ? 'quote'
  : t.text.trim().startsWith('|') ? 'marker' : 'pipes');
// `UNREAD`'s words for a table, a carriage return's naming the line that holds it (`crIn`): "its lines end with
// a carriage return alone" was said where only its delimiter row held one (the reader residual).
const unreadWords = (t, shape) => (shape === 'cr' && t.crIn ? crWords(t.crIn, true) : UNREAD[shape]);

function tableHiddenError(rel, hidden) {
  let detail;
  if (hidden.kind === 'uncertain') {
    detail = `\`${hidden.ref}\` at line ${hidden.line} refers to a footnote by a label holding \`${hidden.name}\`, which GitHub `
      + 'reads as a character if it names an HTML entity, and the kit knows too few entities to tell, so no check can tell '
      + 'which footnote definitions GitHub shows, or in what order. Write the character itself or a numeric reference, '
      + 'then run again.';
  } else if (hidden.kind === 'doubt' && hidden.end) {
    detail = `the end of the file cannot be judged: ${hidden.reason}, so no check can tell whether GitHub shows a table `
      + `written there. ${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'doubt') {
    const before = hidden.before ? ` before the table at line ${hidden.before} that the checks read` : '';
    detail = `the table at line ${hidden.line} cannot be judged: ${hidden.reason}, so no check can tell whether GitHub shows it${before}. `
      + (hidden.before ? 'A row written now could go to the wrong table and repeat an id it holds. '
        : hidden.same ? 'A row written now could go to a table GitHub hides. '
          : 'A new table could stand beside it and number its own rows from the first id again. ')
      + `${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'second') {
    // A second table with the columns of the one read, which GitHub shows after it, or may (F01's second-table residual).
    const then = `A row written now would go to the table at line ${hidden.table}, and could repeat an id the second one holds. `;
    const kind = hidden.why ? 'another table beside' : 'a second table with the columns of';
    const why = hidden.why ? `, ${hidden.why},` : '';
    detail = hidden.reason
      ? `the table at line ${hidden.line}, ${kind} the table at line ${hidden.table} that the checks `
        + `read${why || ','} cannot be judged: ${hidden.reason}, so no check can tell whether GitHub shows it. ${then}`
        + `${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`
      : hidden.why
        ? `the table at line ${hidden.line} is ${kind} the table at line ${hidden.table} that the checks read${why} and GitHub shows both, but no `
          + `check reads it. ${then}${hidden.move[0].toUpperCase()}${hidden.move.slice(1)}. Then run again.`
      : `the table at line ${hidden.line} is a second table with the columns of the table at line ${hidden.table} that the `
        + `checks read, and GitHub shows both, but no check reads the second one. ${then}Move its rows into the table at `
        + `line ${hidden.table} and remove its header, or put it in an HTML comment if it is a copy kept for the record, then `
        + 'run again.';
  } else if (hidden.kind === 'later') {
    // A later table the header search would take that GitHub does not show as a table, or may hide (the reader gate's
    // batch 2). "Hidden" was said of a copy in a fence or a `<pre>`, which GitHub shows as code or text (the re-review of
    // 4b51608, C60-F3).
    detail = `the table at line ${hidden.line}, after the table at line ${hidden.table} that the checks read, `
      + `${hidden.maybe ? 'cannot be judged' : 'is not shown as a table on GitHub'}: ${hidden.reason}${hidden.maybe ? ', so no check can tell whether GitHub shows it' : ''}. `
      + `The checks read the table at line ${hidden.table}, and a row written now would go there, while the file may mean the table `
      + `at line ${hidden.line}. ${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'end' && hidden.foot) {
    // The footnotes GitHub shows past the table read, which one of them leaves open or in doubt (the reader gate's batch 3).
    detail = `the footnotes past the table at line ${hidden.table} that the checks read ${hidden.maybe ? 'cannot be judged' : 'are not shown as Markdown on GitHub'}: `
      + `${hidden.reason}, so no check can tell ${hidden.maybe ? 'whether GitHub shows them' : 'what they mean'}. `
      + `${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'end' && hidden.closed) {
    // A closed block next below the table read that holds text (the reader gate's batch 6, form (a)).
    detail = `the text below the table at line ${hidden.table} that the checks read is not shown as Markdown on GitHub: ${hidden.reason}, `
      + `so no check can tell whether the file means it to follow the table. ${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'end' && hidden.dropped) {
    // A footnote definition GitHub drops, past the table read (the reader gate's batch 3).
    detail = `the end of the file, past the table at line ${hidden.table} that the checks read, is not all shown on GitHub: `
      + `${hidden.reason}, so no check can tell what the file means there. ${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'end') {
    // The end of the file past the table read, which GitHub does not show as Markdown, or may hide (decision 10).
    detail = (hidden.maybe
      ? `the end of the file, past the table at line ${hidden.table} that the checks read, cannot be judged: ${hidden.reason}, so no `
        + `check can tell whether GitHub shows what the file holds from line ${hidden.line} on. `
      : `the end of the file, past the table at line ${hidden.table} that the checks read, is not shown as Markdown on GitHub: `
        + `${hidden.reason}, so no check can tell what the file means from line ${hidden.line} on. `)
      + `${hidden.remedy[0].toUpperCase()}${hidden.remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'invisible') {
    // A table GitHub shows with this table's names but for a character it shows as nothing (the re-review of 287c45e,
    // C68-F9: K12, where a writer started a second table below it).
    detail = `the table at line ${hidden.line} is shown on GitHub with the names of this table, but its header holds ${hidden.char}, `
      + 'which GitHub shows as nothing, so no check reads it, and a new table would stand beside it and number its own rows from '
      + `the first id again. Remove the ${hidden.char}, then run again.`;
  } else if (hidden.kind === 'split' && hidden.off) {
    // A header GitHub reads otherwise than the kit: a column of its own at its edge, or a name it shows otherwise (the
    // re-review of 287c45e, C68-F1: "not read whole" was said, and a row written there stood one column off its names).
    detail = `the table at line ${hidden.table} is shown on GitHub with a header other than the one the kit reads - at line `
      + `${hidden.line}, ${hidden.detail}. A row written now would be shown otherwise than the checks read it. Fix that line, `
      + 'then run again.';
  } else if (hidden.kind === 'split' && hidden.unshown) {
    // A row whose ID or Status GitHub shows otherwise than the reader reads it (ADR-0244).
    detail = `the table at line ${hidden.table} holds a row GitHub shows otherwise than the kit reads it - at line ${hidden.line}, `
      + `${hidden.detail}. Fix that line, then run again.`;
  } else if (hidden.kind === 'split') {
    detail = `the table at line ${hidden.table} is not read whole - at line ${hidden.line}, ${hidden.detail}. A row written `
      + 'now would be numbered and placed as if the rows no check reads were not there. Fix that line, then run again.';
  } else if (hidden.runaway) {
    detail = `an HTML comment that starts at line ${hidden.line} is cut off at line ${hidden.runaway}, where the block `
      + 'holding it ends, and GitHub leaves it open to the end of the file, so a table below it is not read, and a row '
      + 'written at its end would be hidden too. Close the comment inside its block, then run again.';
  } else if (hidden.kind === 'not-a-table') {
    const [reason, remedy, shows] = notATable(hidden.why);
    const is = shows === 'shifted' ? `is shown on GitHub one column off: ${reason}`
      : shows === 'unknown' ? `cannot be judged: ${reason}, so no check can tell whether GitHub shows it`
        : `is not a table on GitHub: ${reason}`;
    detail = `the table at line ${hidden.line} ${is}. No check reads its rows, and a new `
      + 'table would leave them behind and number its own from the first id again. '
      + `${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`;
  } else if (hidden.kind === 'unread') {
    // Of a file whose lines a carriage return alone ends the kit cannot tell what GitHub shows (F-5);
    // a table before the one the checks read is named with it (F-1).
    const [reason, remedy] = unreadWords(hidden, hidden.shape);
    const Remedy = `${remedy[0].toUpperCase()}${remedy.slice(1)}`;
    const cr = hidden.shape === 'cr';
    const before = hidden.before ? ` before the table at line ${hidden.before} that the checks read` : '';
    detail = cr
      ? `the table at line ${hidden.line}${hidden.gline ? GITHUB_LINE(hidden.gline) : ''} cannot be judged: ${reason}, so no check can tell whether GitHub shows it${before}. `
      : `the table at line ${hidden.line} is shown on GitHub${before}, but no check reads it: ${reason}. `;
    if (hidden.before) {
      detail += cr
        ? 'A row written now could go to the wrong table and repeat an id it holds. '
        : `A row written now would go to the table at line ${hidden.before}, which GitHub shows after it, and could repeat an id `
          + 'the first one holds. ';
    } else {
      detail += `A new table ${cr ? 'could' : 'would'} stand beside it and number its own rows from the first id again. `;
    }
    detail += `${Remedy}, then run again.`;
  } else if (hidden.footnote && !hidden.open) {
    detail = 'its table stands in a footnote definition, and GitHub shows the footnotes below the body, where '
      + `${blockNamed(hidden)} in the footnote definition at line ${hidden.footnote} is left open and hides what follows `
      + 'it, so no check reads its rows, and a new table would leave them behind and number its own from the first id '
      + 'again. Close the comment inside its footnote definition, then run again.';
  } else {
    const block = blockNamed(hidden);
    detail = hidden.open
      ? `the file ends inside ${block} and is never closed, so a table in it is not read, and a row written at its end `
        + 'would be in it too. Close the block where it should end, then run again.'
      : `its table stands inside ${block}, which GitHub does not show as a table, so no check reads its rows, and a `
        + 'new table would leave them behind and number its own from the first id again. Move the table out of the '
        + 'block, then run again.';
  }
  const err = new Error(`refusing to write to ${rel}: ${detail}`);
  err.code = 'TABLE_HIDDEN';
  return err;
}

/**
 * Refuses, before a collection spends anything, when a row it records would be written where no
 * reader reads it (`tableHidden`, ADR-0204): by default its evidence and sources tables, else the
 * `[path, header]` pairs given. The writer refuses too, but only after the fetch, and leaves the
 * page with no row until a later run writes it from the capture.
 */
export function assertTablesWritable(root, tables = [[PATHS.evidence, HEADERS.evidence], [PATHS.sources, HEADERS.sources]]) {
  // A table another program will not let this check read is refused too (`readDocument`, ADR-0252):
  // read as the empty text it passed, and the writer then wrote the file over with its one row. A caller
  // that has read the file already gives its text as a third element, so the check judges what it writes.
  // And a table that is not the project's own file is refused before it is read, `LINK_OUT` (`ownPath`, ADR-0270): read
  // through a clone's link, it passed, and the row was written to the file the link named once the page was paid for
  // (the phase-2 review of the locks, round 7, 2026-11-13, F1).
  for (const [rel, header, text = readDocument(ownPath(root, resolve(root, rel)), '')] of tables) {
    const hidden = tableHidden(text, header);
    if (hidden) throw tableHiddenError(rel, hidden);
  }
}

/**
 * The cells a writer writes for `header`'s columns, given in its order: each but a URL with its
 * `<` escaped (`escapeRawHtml`). Raw HTML in a cell that leaves the browser in a comment or a
 * quoted value puts the cell's own table in doubt (ADR-0203, decision 8), and the collector wrote a
 * page's prose and title there as the page had them: `<?php if ($a > 1) echo "<!--"; ?>` in a
 * Finding refused every later write and failed the gate (the fresh-eyes review of #441 and #442,
 * M-H1; ADR-0207). A URL is written with its `<` as `%3C` (`escapeUrl`): the checks compare it as a
 * URL, which reads the same, and the collector and `upsertRow` compare it as written (the fresh-eyes
 * re-review of ab08129, F3; ADR-0207, amended 2026-11-08).
 */
function escapedCells(header, cells) {
  return cells.map((cell, i) => (String(header[i] ?? '').trim().toLowerCase() === 'url' ? escapeUrl(cell) : escapeRawHtml(cell)));
}

/**
 * Append one row to an artifact's table, creating the table when it is absent - and refusing,
 * with nothing written, where the row would be hidden from every reader or numbered past rows
 * no reader reads (`tableHidden`). Its cells carry no raw HTML (`escapedCells`).
 *
 * A file that is there and cannot be read - another program holding it for longer than a held rename
 * is waited on, a permission, a directory in its place - is refused, `FILE_UNREADABLE`, and nothing is
 * written (ADR-0252): read as the empty text, it held no table, and the file was written over with the
 * header and the one new row, the contract's build intent and every other row gone, then committed and
 * pushed by the collector (round 4 of the phase-2 review of the locks, 2026-11-10, F1). So is one that is not UTF-8 text
 * (`readDocument`, ADR-0302). `text` is the
 * file as the caller read it, so that the ids it numbered from and the row written come from one reading.
 * A table that is not the project's own file is refused, `LINK_OUT`, and nothing is written (`ownPath`, ADR-0270):
 * `writeText` writes through a link, and a clone's link at research/EVIDENCE.md had the row written to a file outside
 * the project - a Markdown table appended to a .gitconfig (the phase-2 review of the locks, round 7, 2026-11-13, F1).
 */
export function appendRow(root, rel, header, cells, { text: given = null } = {}) {
  const file = ownPath(root, resolve(root, rel));
  const text = given ?? readDocument(file, '');
  // Started below a fence or a comment never closed, the table was written inside it, read by
  // nothing, and its row numbered from the first id again on every run - E-01 cited by the
  // builder, then resolved to another page once the block was closed (review of #441).
  const { table, hidden } = writeCheck(text, header);
  if (hidden) throw tableHiddenError(rel, hidden);
  return appendChecked(file, text, header, cells, table);
}

/**
 * Writes `cells` as a new row of `table`, the table `writeCheck` found in `text` - the file as the
 * writer read it - creating the table when it is absent. The writers share it so that a write
 * reads and judges its file once: `upsertRow` once handed a new key to `appendRow`, which read the
 * file again and ran the reader again (re-review of #441, F-6).
 */
function appendChecked(file, text, header, cells, table) {
  const onDisk = table.found ? table.header : null;
  const line = tableRow(alignToHeader(header, escapedCells(header, cells), onDisk));
  if (!onDisk) {
    const head = `${tableRow(header)}\n|${header.map(() => '---').join('|')}|\n`;
    writeText(file, `${text.trimEnd()}\n\n${head}${line}\n`.replace(/^\n+/, ''));
    return line;
  }
  const lines = text.split(/\r?\n/);
  // An empty table takes the row below its separator: the separator of the header the reader
  // found, so the row goes where it is read. A search of its own once looked for the canonical
  // first column, missed a reordered table and spliced the row in above the document's title;
  // then for the column the table leads with, and found an archived copy of the header in a
  // comment above the live table just as readily (independent audit 2026-11-04, F01).
  const last = table.rows.length ? table.rows[table.rows.length - 1].line - 1 : table.line;
  // The row keeps the indentation of the one it follows: a table in a list item holds only the
  // lines at its content column, and a row written at column 0 would stand outside it (ADR-0204).
  lines.splice(last + 1, 0, /^[ \t]*/.exec(lines[last])[0] + line);
  writeText(file, lines.join('\n'));
  return line;
}

/**
 * Replace the row whose first cell matches, or append it when there is none. Its cells carry no
 * raw HTML (`escapedCells`); the key, a URL or an id, is matched as the writers write it, or as
 * given, as a row written before they escaped it holds it, and in its own letter case: `/Docs/Page-A` and
 * `/docs/page-a` are two pages, and one took the other's row (Fable's review, 2026-12-24, F-104). A file that is there and cannot be read
 * is refused, and nothing written, as `appendRow` refuses it (ADR-0252), and so is one that is not the project's own
 * file (`ownPath`, ADR-0270).
 */
export function upsertRow(root, rel, header, cells) {
  const file = ownPath(root, resolve(root, rel));
  const text = readDocument(file, '');
  const { table, hidden } = writeCheck(text, header);
  if (hidden) throw tableHiddenError(rel, hidden);
  const onDisk = table.found ? table.header : null;
  const escaped = escapedCells(header, cells);
  const aligned = alignToHeader(header, escaped, onDisk);
  // The key is the canonical first column's value, matched in whichever position that
  // column occupies on disk.
  const keyAt = onDisk ? onDisk.findIndex((name) => name.trim().toLowerCase() === header[0].trim().toLowerCase()) : 0;
  const keys = new Set([escaped[0], cells[0]].map((key) => String(key).trim()));
  const found = table.rows.find((r) => keys.has(String(r.cells[keyAt < 0 ? 0 : keyAt]).trim()));
  if (!found) return appendChecked(file, text, header, cells, table);
  const lines = text.split(/\r?\n/);
  const row = tableRow(aligned);
  lines[found.line - 1] = /^[ \t]*/.exec(lines[found.line - 1])[0] + row;
  writeText(file, lines.join('\n'));
  return row;
}

/** The next free `E-##` / `U-##` / `D-##` style id for a list of rows. */
export function nextId(prefix, rows) {
  let max = 0;
  for (const row of rows) {
    const m = String(row.id ?? row.ID ?? '').match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

export { relative, sha256File, hostOf, fs };
