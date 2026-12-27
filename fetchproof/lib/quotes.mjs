// lib/quotes.mjs - quote anchors (ADR-0087).
//
// A claim in an EVIDENCE Finding cell may carry `[quote: ...]`, a verbatim passage of the
// row's capture. The gate checks the passage is really there - a question about a string,
// never about prose, which is the only kind of question a gate here may ask. Whether the
// passage SUPPORTS the claim stays the reviewer's judgement.
//
// Research: docs/decisions/2026-09-28-quote-anchors. A real deep-research report carried six
// quotations attached to real citations, and none of the six occurred in the corpus (E-01).

import { UNSPACED_CHARACTER, CHARS_PER_WORD } from './similarity.mjs';
import { unescapePrinted } from './render.mjs';
import { mapStruck, unlink } from './finding.mjs';

/** A quote shorter than this proves almost nothing: "free plan" occurs on every pricing page. */
export const MIN_QUOTE_WORDS = 3;

/**
 * Unless it is long. A quote under MIN_QUOTE_WORDS words that holds at least this many
 * characters - a dependency map, a URL, an identifier - is as specific as a sentence. Words
 * were a proxy for length, and the warning's reason ("anchors almost nothing") was false for
 * a 130-character token quoted from a package manifest (found 2026-10-02, ADR-0126).
 */
export const MIN_QUOTE_CHARS = 40;

/**
 * The `[quote: ...]` markers in a cell, each `{ start, end, content }`. A marker opens at
 * `[quote:` and closes at the `]` that brings the bracket depth back to zero.
 *
 * It ended at the first `]` until 2026-09-29, which cut a code subscript (`calls[i].id`) or a
 * Markdown link (`[v0.4.7](url)`) to a stub and then checked only the stub. A regex bounded to
 * ONE level of brackets did not even read a passage two levels deep - a link whose own text
 * held brackets - so such a marker was not a marker at all, and a quote the gate cannot read is
 * a quote it does not check (rank 4, 2026-10-03 gap audit). Counting brackets has no limit.
 */
function markersOf(s, closes = bracketCloses(s)) {
  const out = [];
  for (const { index: start } of s.matchAll(/\[quote:/gi)) {
    if (out.length && start < out[out.length - 1].end) continue; // inside a marker already taken
    const end = closes.get(start) ?? -1;
    if (end >= 0) out.push({ start, end, content: s.slice(start + '[quote:'.length, end) });
  }
  return out;
}

/**
 * Where each `[` of a cell closes: a map from its index to the index of the `]` that brings the
 * bracket depth opened there back to zero, for each `[` that closes - what reading on from it to
 * that `]` finds, taken for every `[` at once, in one pass with a stack. It was read on from each
 * opener in turn, to the end of the cell when none closed, so a cell of unclosed `[quote:` openers
 * cost time quadratic in their number: 8000 of them in an 80 KB cell took 3.0 s in `quoteAnchors`
 * and 7.5 s in `unreadableQuoteMarkers`, and both run in `citations` and in measure (found
 * 2026-11-08 while capping a quote's fragments, ADR-0217). `work`, when a test passes one, counts
 * the characters read.
 */
function bracketCloses(s, work) {
  const closes = new Map();
  const open = [];
  for (let j = 0; j < s.length; j += 1) {
    const ch = s.charCodeAt(j);
    if (ch === 0x5b) open.push(j); // [
    else if (ch === 0x5d && open.length) closes.set(open.pop(), j); // ]
  }
  if (work) work.characters += s.length;
  return closes;
}

/**
 * The attempts at a quote marker that `quoteAnchors` cannot read, each `{ start, text }` with the
 * attempt's first 40 characters: a `[quote` (any case) that opens no marker - no closing bracket,
 * a space before the colon (`[Quote :`), no colon at all (`[quote the sentence]`). Each read as a
 * Finding with no quote, so an invented sentence in one of these shapes passed where the same
 * sentence written `[quote: ...]` failed - ADR-0087's six unchecked quotations again (#319).
 * Not attempts: a `[quote` inside a marker already read, inside a code span or a URL, and a
 * Markdown link whose text starts with the word (`[Quote of the day](https://...)`). One pass over
 * the cell finds the brackets (`bracketCloses`), and the spans are walked once beside the attempts,
 * which come in order: each attempt was tested against every span, quadratic too in a cell of many
 * of both (ADR-0217). `work`, when a test passes one, counts the characters the bracket pass reads
 * and the spans walked.
 */
export function unreadableQuoteMarkers(text, { work } = {}) {
  const s = String(text ?? '');
  const closes = bracketCloses(s, work);
  const spans = [
    ...markersOf(s, closes).map((m) => [m.start, m.end + 1]),
    ...[...s.matchAll(/(`{1,80})[\s\S]*?\1/g), ...s.matchAll(/https?:\/\/\S+/gi)].map((m) => [m.index, m.index + m[0].length]),
  ].sort((a, b) => a[0] - b[0]);
  const out = [];
  let next = 0;
  let covered = -1; // the furthest end of the spans that start at or before this attempt
  for (const m of s.matchAll(/\[\s*quote\b/gi)) {
    for (; next < spans.length && spans[next][0] <= m.index; next += 1) covered = Math.max(covered, spans[next][1]);
    if (m.index < covered) continue;
    const end = closes.get(m.index) ?? -1;
    if (end >= 0 && s[end + 1] === '(') continue;
    out.push({ start: m.index, text: s.slice(m.index, m.index + 40) });
  }
  if (work) work.spans += next;
  return out;
}

/**
 * The quote markers in a Finding cell, each split into fragments on an ellipsis (`...` or
 * `…`), which stands for text the quoter left out. Prose in quotation marks is NOT a marker:
 * over this repository's 17 corpora a naive pairing of quotation marks read the text BETWEEN
 * two quotes as a quote, again and again. `work`, when a test passes one, counts the characters
 * the bracket pass reads (`bracketCloses`).
 */
export function quoteAnchors(text, { work } = {}) {
  const s = String(text ?? '');
  const out = [];
  for (const marker of markersOf(s, bracketCloses(s, work))) {
    const quote = unwrap(marker.content.trim());
    const fragments = quote.split(/\s*(?:\.\.\.|…)\s*/).map((f) => f.trim()).filter(Boolean);
    if (fragments.length) out.push({ quote, fragments });
  }
  return out;
}

/** Quotation-mark pairs a writer puts around a whole passage: straight, curly and guillemets. */
const WRAPPERS = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’'], ['«', '»'], ['„', '“']];

/**
 * A quote with one pair of quotation marks around the whole of it taken off: they are how the
 * passage was written down, not part of it. `[quote: "the sentence"]` was quote-not-found for a
 * sentence the capture held word for word, and the agent who wrote it removed every quote rather
 * than learn why (found 2026-10-01 by a cold end-to-end trial). Taking marks off can only shorten
 * what is searched for, so it cannot make an invented passage match.
 */
function unwrap(quote) {
  const pair = WRAPPERS.find(([open, close]) => quote.length > 2 && quote.startsWith(open) && quote.endsWith(close));
  return pair ? quote.slice(pair[0].length, -pair[1].length).trim() : quote;
}

/**
 * Text as it is compared, and only compared - never stored (UAX #15: NFKC removes formatting
 * distinctions). It undoes what a capture, or the kit's printing of it, does to a sentence and
 * nothing more: the escapes the kit prints a hidden character as, compatibility forms (the "fi"
 * ligature), the invisible formatting characters a page's own tooling inserts, curly quotes and long
 * dashes, Markdown link syntax, emphasis, backticks and backslash escapes, runs of whitespace, case,
 * and the space a transport writes beside punctuation (ADR-0192).
 */
export function normalizeForMatch(text) {
  return seamed(text).replaceAll(SEAM, '');
}

// Where a word may end and the next begin with nothing between them in the compared text (`ComparedText`): at a zero-width
// space of the page's, a mark the comparison drops - a link's or an image's syntax, emphasis, a backtick, a backslash - a long
// dash it folds to a hyphen, a symbol it spells out, a footnote's superscript or a trademark sign, and before a capital that a small
// letter stands against: a converter writes a term and its definition so, and JSON a line end, the n of its `\n` against the next
// sentence, whose copy was refused as inside a longer word (the phase-2 review of the reader, 2026-12-26, F6). Beside a letter, not where
// another capital or a digit follows that one: "SQL databases" was found in "NoSQL databases" (the last review before the push, 2026-12-27,
// finding 11). Each holds a U+200B until every step is done; a format character changes none of them, the lower case of a final sigma included.
const SEAM = String.fromCharCode(0x200b);

/** `normalizeForMatch`'s text, its seams in it. */
function seamed(text) {
  // First, each escape the kit writes for a character `printable` escapes, read as the character it
  // names (`unescapePrinted`), so that what follows treats it as the character. evidence-context
  // prints a page's hidden characters as escapes in its excerpt, its Finding and the extractor's
  // pick, and a sentence copied from them, as the kit's guidance has a quote copied, held the escape
  // where the capture holds the character: a zero-width space, a soft hyphen, a TAB, an emoji's
  // variation selector or a Persian joiner made it quote-not-found, a FAIL under every policy, which
  // it had not been while the excerpt printed them raw (the re-review of 545851b, C15b-F4; ADR-0238).
  // No other escape is read: two surrogate escapes of a character the kit prints as it is had joined
  // into it, so a quote spelled wholly in escapes was found (the re-review of 74647cc, C15c-F1). Read
  // on both sides, so a capture's own text of that shape, and a quote copied from it, compare as one;
  // a quote that leaves such a text out is found, and one that drops its backslash is not (C15c-F2,
  // decided in ADR-0238's amendment: read on the quote's side alone, a word-for-word copy would fail).
  return unlink(unescapePrinted(String(text ?? ''))
    // Then every lone surrogate - a surrogate escape with no partner beside it, which `unescapePrinted`
    // reads as the code unit, as `printable` writes a half an excerpt's cut left alone - dropped, before
    // NFKC and every other drop. Kept, two of them with a character between that a later step drops - a
    // zero-width space, `_`, `*`, a backtick, a backslash, a link's syntax - stood together after it and
    // formed the character they name, so a quote in an astral script or of emoji, written wholly in such
    // escapes and showing none of its letters, was found (the re-review of 90d6b4e, C41-F1; ADR-0238,
    // amended). Dropped, a lone half compares as nothing on either side: a quote copied to the end of an
    // excerpt cut inside a pair is found as before (the re-review of 74647cc's A3), and no half meets
    // another. A well-formed pair is one character here (the `u` flag), so none is cut.
    .replace(/\p{Cs}/gu, '')
    // A symbol's digit is no digit of the number beside it: "$101" was found in `$10¹` (that review, F23).
    .replace(/(?=\p{No})(?<=\p{Nd}\p{Cf}*)|(?<=\p{No})(?=\p{Cf}*\p{Nd})/gu, ' ')
    .replace(/[\p{No}\p{So}](?!\p{M})/gu, (c) => SEAM + c + SEAM)
    .normalize('NFKC')
    // Unicode's format characters (General_Category=Cf): the soft hyphen a PDF extractor
    // leaves at a line break, the zero-width space a docs site puts inside a heading's
    // anchor link, the word joiner, the directional marks, the joiners. None of them is
    // visible, NFKC does not remove them, and `\s` matches only U+FEFF of them - so a
    // passage quoted without one was quote-not-found against a capture holding it, which
    // is the same failure the unwrap below exists for, one character class wider.
    //
    // Not a hypothesis about vendor pages: of the 188 captures in this repository's own
    // corpora, 32 hold 558 zero-width spaces between them, and `## [\u200B](…#bundled-skills)
    // Bundled skills` in research/raw/2026-09-13-extend-claude-with-skills-claude-code-docs-*.md
    // made `[quote: ## Bundled skills]` unfound (found 2026-10-01, break-test).
    //
    // Dropping them can only shorten what is searched for, on BOTH sides, so it cannot make
    // an invented passage match: an invention differs in characters somebody can see.
    .replace(/\p{Cf}/gu, (c) => (c === SEAM ? c : '')), (label) => SEAM + label + SEAM)
    .replace(/(?<=\p{Ll})(?=\p{Lu}(?![\p{Lu}\p{Nd}]))|(?<=\\[nrt])(?=\p{Lu})/gu, SEAM)
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑]/g, '-')
    .replace(/[‒-―−]/g, `${SEAM}-${SEAM}`)
    .replace(/(?<=\d)\\?_(?=\d)/g, '')   // `1_000` is one number
    .replace(/[*_`\\\u200b]+/g, SEAM)
    .replace(/\u200b?\s[\s\u200b]*/g, ' ')
    .toLowerCase()
    .trim()
    // The two transports space punctuation beside an inline tag differently (ADR-0192; research
    // docs/decisions/2026-10-25-punctuation-spacing, E-01/E-02 keyless against E-08/E-09
    // Firecrawl, measured 2026-10-25). The keyless converter writes a space on both sides of
    // every tag it strips, so `<span>2019</span>.` reads `2019 .`; Firecrawl writes `2019.`, and
    // writes `( [Mexico](...)` where the keyless converter writes `([Mexico](...)`. A quote copied
    // from one capture was quote-not-found in the other transport's capture of the same page.
    // So whitespace goes BEFORE a closing mark and AFTER an opening one, and never after a
    // closing mark: `1.5` and `1. 5`, `15` and `1,5`, `1000` and `1,000` stay distinct (the
    // plan's pins, tested). The merges it accepts - `1 .5` = `1.5`, `at .claude` = `at.claude` -
    // are pinned as KNOWN MERGE; no number had that shape in the repository's 430 captures. Not
    // covered, each a decision of its own: quote marks, the space after `.` in tokenized code
    // (`re . escape`), the space before `(`, and whitespace Firecrawl drops beside no mark.
    // Applied last, to both sides, so the floor (ADR-0191) and `anchorFound` read the same text.
    .replace(/\s+([.,;:!?%)\]}])/g, '$1')
    .replace(/([([{])\s+/g, '$1');
}

/**
 * How far apart an ellipsis may leave two fragments, in the compared (normalized) text, which
 * has its runs of whitespace collapsed: an ellipsis stands for text left out of ONE passage, not
 * for a jump across the page. `[quote: free ... requests ... credits]` anchored three words
 * scattered over a pricing page and passed as a verified quote (rank 4, 2026-10-03 gap audit).
 * The bound is about a paragraph; a page's length is what made the scatter look plausible.
 */
export const MAX_QUOTE_GAP = 300;

/**
 * How many fragments one quote may hold: 32, so at most 31 ellipses. The search below can cost one
 * read of every occurrence per fragment, so a crafted quote of a thousand one-word fragments over a
 * 200 KB capture took about 2 s in each of the citations check, the quote recheck and measure, and
 * the cost grows as fragments times occurrences, toward the commit hook's 120 s watchdog, whose kill
 * the default posture allows (review of #442, finding 2; ADR-0217). Capped, a quote costs at most 32
 * such reads. Over the repository's 44 corpora (the root and the 43 under docs/decisions) on
 * 2026-11-08, 554 of the 557 quotes held one fragment, two held two and one held three: the cap is
 * more than ten times the most any of them uses.
 */
export const MAX_QUOTE_FRAGMENTS = 32;

/**
 * Whether a quote holds more fragments than `MAX_QUOTE_FRAGMENTS`, counted as written - split on its
 * ellipses, as `quoteAnchors` splits it - so a fragment that compares as nothing counts too. Every
 * caller of `anchorFound` in lib/ asks this first and names such a quote
 * (`citations/quote-too-many-fragments`, the recheck's reopen, measure's quote not found), so it is
 * never reported as missing from a capture it was not compared with.
 */
export function quoteTooManyFragments(anchor) {
  return anchor.fragments.length > MAX_QUOTE_FRAGMENTS;
}

/**
 * A capture's text as `anchorFound` compares it, normalized once, with the places a quote cannot begin or end at:
 * `inside[p]` is 1 where a cut before the character at `p` parts a word or a number. A plain search of the text found
 * "supported on Windows 11" in "unsupported on Windows 11" and "$10" in "$100", so a quote could say the opposite of its page
 * and pass as checked (Fable's review, 2026-12-24, F-33). A word is a run of letters, marks and digits, with a hyphen between a
 * letter and what follows it - "commercial use" is not in "non-commercial use", nor "2xx" in "Non-2xx" (the phase-2 review of the
 * reader, 2026-12-26, F22), while "10 requests" is in "5-10 requests" - and its apostrophe, but not for a quote that begins after one
 * (`l'offre`); a number holds the points and commas between its digits. Nothing is inside a word at a seam (`SEAM`), nor
 * beside a character of a script that puts no space between its words. `unstruck` is the same for the text with a space for each
 * span it strikes through (`mapStruck`), or null where it strikes nothing.
 */
class ComparedText {
  constructor(body, left = mapStruck(body, () => ' ')) {
    const cut = seamed(body);
    const text = cut.replaceAll(SEAM, '');
    const inside = new Uint8Array(text.length + 1);
    for (const { 0: run, index: at } of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) inside.fill(1, at + 1, at + run.length);
    for (const { 0: joint, index: at } of text.matchAll(/(?<=[\p{L}\p{M}])(?:-(?=[\p{L}\p{N}])|'(?=\p{L}))|(?<=\p{Nd})[.,](?=\p{Nd})/gu)) {
      inside.fill(1, at, at + (joint === "'" ? 1 : 2));
    }
    for (const { 0: sign, index: at } of text.matchAll(UNSPACED_CHARACTER)) inside[at] = inside[at + sign.length] = 0;
    for (let at = cut.indexOf(SEAM), n = 0; at >= 0; at = cut.indexOf(SEAM, at + 1), n += 1) inside[at - n] = 0;
    this.text = text;
    this.inside = inside;
    this.unstruck = left === null ? null : new ComparedText(left, null);
  }
}

/**
 * The captures one check call compares quotes with, each read once through `read(file)` - its body,
 * or null when it cannot be read - and normalized once, when a quote is first compared with it, then
 * kept until the call that made this drops it. Keyed on the file's name exactly as the corpus spells
 * it. `of(file)` is what `anchorFound` takes in place of the body, and `readable(file)` says whether
 * the read gave one. `anchorFound` normalized the body it was given on every call, so each quote
 * normalized its capture again - 0.1 to 0.5 s for a 2 MB capture on the operator's PC, by what the
 * capture holds; a hundred quotes over one took 9.1 s in `citations` - and a Finding of some hundreds
 * could hold the gate past the commit hook's 120 s watchdog, whose kill a default machine allows
 * (found 2026-11-08 while capping a quote's fragments, ADR-0217).
 */
export function comparedCaptures(read) {
  const files = new Map();
  const entry = (file) => {
    let got = files.get(file);
    if (!got) {
      const body = read(file);
      got = { readable: body !== null && body !== undefined, body, compared: null };
      files.set(file, got);
    }
    return got;
  };
  return {
    readable: (file) => entry(file).readable,
    of(file) {
      const got = entry(file);
      if (!got.compared) {
        got.compared = new ComparedText(got.body ?? '');
        got.body = null; // the compared text is all a later quote needs
      }
      return got.compared;
    },
  };
}

/** Whether two captures (`comparedCaptures`) hold the same text as quotes are compared with it, whatever day each was fetched. */
export const sameText = (compared, a, b) => compared.readable(a) && compared.readable(b) && compared.of(a).text === compared.of(b).text;

/**
 * How a quote stands in a capture (`comparedCaptures(...).of(file)`): `found`; `struck`, found in text the page strikes
 * through and nowhere else, so in words the page took back (Fable's review, 2026-12-24, F-60); `cut`, its words there only
 * inside longer words or numbers; or `missing`. A quote that copies a `~~` mark shows what it quotes, and is `found`.
 */
export function quotePlace({ fragments }, capture) {
  if (!anchorFound(fragments, capture)) return anchorFound(fragments, capture, { whole: false }) ? 'cut' : 'missing';
  if (!capture.unstruck || fragments.some((f) => f.includes('~~'))) return 'found';
  return anchorFound(fragments, capture.unstruck) ? 'found' : 'struck';
}

/** How long a text V8 looks for in time in proportion to the other: it skips ahead by the last 250 characters of what it looks for. */
const SKIPS_BY = 250;

/**
 * Every place `part` stands in `text`, in order, in time in proportion to the two whatever repeats itself (Knuth, Morris and
 * Pratt's). `indexOf` takes the product of the two lengths over such text where `part` is longer than `SKIPS_BY`: 18 s for a
 * quote of 32 KB over a capture of 512, so a package of a few KB held the gate and the validator (found beside the phase-2 review
 * of the collection, 2026-12-26, F5; ADR-0217, amended). Shorter, it is far faster than this.
 */
export function* placesOf(text, part) {
  const back = new Int32Array(part.length + 1);
  back[0] = -1;
  for (let i = 0, k = -1; i < part.length;) {
    while (k >= 0 && part.charCodeAt(i) !== part.charCodeAt(k)) k = back[k];
    i += 1;
    k += 1;
    back[i] = k;
  }
  for (let i = 0, k = 0; i < text.length; i += 1) {
    while (k >= 0 && (k === part.length || text.charCodeAt(i) !== part.charCodeAt(k))) k = back[k];
    k += 1;
    if (k === part.length) yield i + 1 - k;
  }
}

/** The first index of `list`, in ascending order, whose number is not below `from`; its length where every one is. */
function firstNotBelow(list, from) {
  let lo = 0;
  for (let hi = list.length; lo < hi;) {
    const mid = (lo + hi) >>> 1;
    if (list[mid] < from) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * Whether every fragment occurs in the body, in order, each starting no more than `maxGap`
 * characters after the previous one ends, and each in whole words and numbers (`ComparedText`; `whole: false` takes one
 * inside a word too). The body is a capture's text, or what
 * `comparedCaptures(...).of(file)` gave for it, already normalized. Exact after normalization,
 * with no fuzzy fallback: a 0.92 similarity accepts an invented word inside a real sentence, which
 * is the very failure this exists to catch (the brief's contradiction section). A fragment that
 * normalizes to nothing is skipped, and an anchor with no fragment left is not found (2026-10-08).
 * A placement is TRIED at each occurrence, not only at the first: a word that appears earlier out
 * of context must not hide the passage the quote meant, which a bounded first-occurrence match would.
 *
 * The leftmost chain is tried first: each fragment at its first occurrence after the one before
 * it ends, one `indexOf` per fragment. A chain within the bound is a placement. Each end it reaches
 * is the earliest any placement of those fragments can reach, so a fragment that does not occur
 * after it occurs after no placement, and the quote is not found - the audit's case, a final
 * fragment the page lacks, ends there. Only a chain that is complete but past the bound somewhere
 * sends the search on.
 *
 * Then the placements are carried as a set, fragment by fragment, not tried one chain at a time:
 * `ends` holds where each placement of the fragments so far ends, and an occurrence of the next
 * fragment extends one when it starts no more than `maxGap` after the nearest end before it. Only
 * the occurrences between the first end and the last end plus `maxGap` are read: none outside
 * them is reached. A fragment's occurrences are listed when the pass first needs them, once per
 * distinct text, as 32-bit positions; listed for every fragment before any was needed, 101
 * distinct fragments over 200 KB held 201 MiB (review of #442). The recursion this replaces tried every chain of occurrences, so a quote
 * repeating one phrase over a page that repeats it, ending in a fragment the page lacks, took time
 * exponential in the fragment count (independent audit 2026-11-04, F04: twenty copies of
 * `alpha beta gamma` did not finish in 3 s). The set pass is polynomial, not small: up to one read
 * of every occurrence per fragment, O(fragments x occurrences), which a crafted quote whose
 * leftmost chain fails at the bound still reaches. So the fragments are capped (ADR-0217): a quote
 * of more than `maxFragments` - `MAX_QUOTE_FRAGMENTS`, unless a test lifts it to drive the pass
 * itself - is placed nowhere, before the body is even read, and a quote the gate compares costs at
 * most O(MAX_QUOTE_FRAGMENTS x occurrences). Its callers name such a quote before they get here
 * (`quoteTooManyFragments`), so this `false` never reaches anyone as "not in the capture".
 */
export function anchorFound(fragments, body, { maxGap = MAX_QUOTE_GAP, maxFragments = MAX_QUOTE_FRAGMENTS, whole = true } = {}) {
  // Written as a negated `<=`, so a cap that compares as NaN places nothing rather than everything.
  if (!(fragments.length <= maxFragments)) return false;
  // A capture the call has compared already (`comparedCaptures`) is not normalized again.
  const { text: haystack, inside } = body instanceof ComparedText ? body : new ComparedText(body);
  const cuts = (at, needle) => whole && (inside[at] || inside[at + needle.length]);
  // Each fragment's occurrences, as the set pass needs them, and as one longer than `SKIPS_BY` is found at all.
  const listed = new Map();
  // The next occurrence that begins and ends at a word's edge. From one that begins inside a word the search goes on at that
  // word's end, so a long run is passed over once and not searched from each of its characters.
  const next = (needle, from) => {
    if (needle.length > SKIPS_BY) {
      const at = occurrences(needle);
      return at[firstNotBelow(at, from)] ?? -1;
    }
    let at = haystack.indexOf(needle, from);
    while (at >= 0 && cuts(at, needle)) {
      at += 1;
      while (inside[at]) at += 1;
      at = haystack.indexOf(needle, at);
    }
    return at;
  };
  const occurrences = (needle) => {
    let at = listed.get(needle);
    if (!at) {
      const found = [];
      if (needle.length > SKIPS_BY) for (const k of placesOf(haystack, needle)) { if (!cuts(k, needle)) found.push(k); }
      else for (let k = next(needle, 0); k >= 0; k = next(needle, k + 1)) found.push(k);
      at = Int32Array.from(found);
      listed.set(needle, at);
    }
    return at;
  };
  const parts = fragments.map((f) => normalizeForMatch(f)).filter(Boolean);
  if (!parts.length) return false;
  let end = 0;
  let leftmost = true;
  for (let i = 0; i < parts.length; i += 1) {
    const at = next(parts[i], end);
    if (at < 0) return false;
    // Written as the set pass tests it, so a bound that compares as NaN places nothing here either.
    // Past a gap over the bound the chain goes on, as the earliest ends, for the test above.
    if (i > 0 && !(at - end <= maxGap)) leftmost = false;
    end = at + parts[i].length;
  }
  if (leftmost) return true;
  // Ascending, because occurrences are: the nearest end before an occurrence only moves forward.
  let ends = occurrences(parts[0]).map((at) => at + parts[0].length);
  for (let i = 1; i < parts.length && ends.length; i += 1) {
    const at = occurrences(parts[i]);
    const length = parts[i].length;
    const reach = ends[ends.length - 1] + maxGap;
    // From the first occurrence at or after the first end: none before it follows an end.
    let k = firstNotBelow(at, ends[0]);
    const reached = new Int32Array(at.length - k);
    let n = 0;
    let e = 0;
    for (; k < at.length && at[k] <= reach; k += 1) {
      while (e + 1 < ends.length && ends[e + 1] <= at[k]) e += 1;
      if (ends[e] <= at[k] && at[k] - ends[e] <= maxGap) { reached[n] = at[k] + length; n += 1; }
    }
    ends = reached.subarray(0, n);
  }
  return ends.length > 0;
}

/**
 * Whether a quote anchors almost nothing, measured over EACH fragment rather than the joined
 * text. An ellipsis joining three one-word fragments (`free ... requests ... credits`) has three
 * "words" between them and cleared a floor none of the fragments reaches alone (rank 4,
 * 2026-10-03 gap audit). A single long or multi-word fragment is enough for the quote to be
 * specific; only when EVERY fragment is under both floors is the whole quote too short.
 *
 * A word is counted as similarity.mjs counts it (ADR-0176): in a script that puts no space
 * between its words (Japanese, Chinese, Thai...) one character, with its marks, weighs
 * 1/CHARS_PER_WORD of a word. Counted on spaces alone, a Japanese sentence was ONE word, so two
 * full sentences joined by an ellipsis - each under MIN_QUOTE_CHARS - warned quote-too-short
 * and were never compared with the capture, and an invented figure in them passed (review of
 * the 2026-10-19 sweep). A fragment in no such script weighs exactly what it did before.
 *
 * The weight only ever adds checking: a fragment is short when it is short by BOTH counts, on
 * spaces and by weight. Weighed alone, a spaced fragment such as `每月 20 美元` - three words on
 * spaces, checked before - was one word and four characters, so it warned and an altered figure
 * in it passed (second review of the 2026-10-19 sweep, F1).
 *
 * Every count is taken on the COMPARED text, `normalizeForMatch(f)`, the text `anchorFound`
 * looks for (ADR-0191). Counted on the raw marker, `[Free plan](https://vendor.example.com/
 * pricing#free-plan-details)` was 65 characters and not short, yet it anchored `free plan`;
 * zero-width spaces padded `**Free** plan` past the floor the same way, and a formatting-only
 * fragment beside `free plan` made the whole quote specific (plan section 5.1, 2026-10-25). A
 * fragment that compares as nothing anchors nothing, so it is short.
 *
 * One branch: an anchor with NO compared text at all is measured on its raw fragments, as it
 * was before ADR-0191, so the long formatting-only quotes that fail `quote-not-found` (forty
 * `*`, 2026-10-08) keep exactly that result, with no warning beside it, and `***` keeps its
 * short warning.
 *
 * The verdict this feeds does NOT stop at the warning alone (review of ADR-0191, 2026-10-25,
 * F1): `checks.mjs` skips the comparison only when `quoteTooShortOnRaw` agrees. Skipped on this
 * measure alone, `[Enterprise plan](https://...)` - long raw, short compared, invented - went
 * from failing `quote-not-found` to a warning and a passing gate. So B1 removes no failure:
 * every quote compared before it is still compared. It is not warnings only, either: NFKC and
 * case folding can LENGTHEN a fragment (`㍿` folds to `株式会社`), so a few quotes short on raw
 * text are long on compared text; they lose the warning and are compared now - the strict
 * direction.
 */
export function quoteTooShort(anchor) {
  const compared = anchor.fragments.map((f) => normalizeForMatch(f));
  return fragmentsShort(compared.some(Boolean) ? compared : anchor.fragments);
}

/**
 * Whether the quote is short on its RAW fragments, as written in the Finding cell: the measure
 * before ADR-0191. The check leaves a short quote uncompared only when this is true too, so a
 * quote that was compared before ADR-0191 is still compared after it (review F1, 2026-10-25).
 */
export function quoteTooShortOnRaw(anchor) {
  return fragmentsShort(anchor.fragments);
}

/** Every fragment under all three floors: words on spaces, ADR-0176's weight, and characters. */
function fragmentsShort(fragments) {
  return fragments.every((f) => f.split(/\s+/).filter(Boolean).length < MIN_QUOTE_WORDS
    && fragmentWeight(f) < MIN_QUOTE_WORDS * CHARS_PER_WORD
    && f.length < MIN_QUOTE_CHARS);
}

/** A fragment's length in characters of an unspaced script: CHARS_PER_WORD per spaced word. */
function fragmentWeight(fragment) {
  const unspaced = fragment.match(UNSPACED_CHARACTER)?.length ?? 0;
  const words = fragment.replace(UNSPACED_CHARACTER, ' ').split(/\s+/).filter(Boolean).length;
  return words * CHARS_PER_WORD + unspaced;
}
