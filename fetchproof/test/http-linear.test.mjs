// The keyless extractor finds tag pairs in linear time, and finds exactly what the regex form of
// its rules finds.
//
// Found 2026-09-30 (break-test, PR #176): the lazy pair regexes - `<div\b[^>]*>([\s\S]*?)</div>`
// and a dozen like it - were quadratic on unclosed tags. Each opening tag with no closing tag
// after it scanned to the end of the page and failed, and the next one scanned again: 9.4 s for
// 391 KB of `<div>word`, 13 s for 156 KB of `<script`, in the collecting process, after the
// fetch's own timeout had passed. The scanner that replaced them (tagPairs) changed the COST and
// nothing else, so the old regex extractor was kept as an oracle. The rules have changed since -
// entities decoded once (G3, 2026-10-03), tags that end outside quoted attribute values (B3 and
// its review, 2026-10-25) - each time in both, written independently, so the oracle is now the
// regex form of the current rules, not the extractor as it was. Both are run over thousands of
// generated pages that lean on the edges: unclosed and stray tags, upper case, a '>' inside a
// quoted attribute, several hrefs in one tag, a '<' that starts no tag, comments, entities.

import { test, describe, assert } from './harness.mjs';
// As a namespace: on code without `holdsWithin` the file still loads, and its test fails for its reason.
import * as core from '../lib/core.mjs';
import * as linear from '../lib/http-transport.mjs';
import * as regex from './fixtures/regex-extract.mjs';

describe('http-linear');

/** A small seeded PRNG: the same pages on every run, on every host. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const TAGS = ['div', 'DIV', 'main', 'article', 'section', 'p', 'a', 'A', 'b', 'strong', 'em', 'i', 'code', 'li', 'tr', 'td', 'th',
  'h1', 'h2', 'H3', 'h6', 'title', 'script', 'style', 'svg', 'form', 'template', 'span', 'br', 'table', 'ul'];
const WORDS = ['limit', 'quota', 'requests', 'per', 'minute', 'the', 'free', 'plan', '1,000', '&amp;', '&#x41;', '&lt;', 'caveat', 'x>y', "it's", '"q"',
  // A '<' that starts no tag, before a quoted '>' (B3 review, F2, 2026-10-25).
  '<= "x > y"', '< 3'];
const ATTRS = ['', ' class="x"', ' href="/docs"', " href='https://a.example/p'", ' href="https://b.example/q" class="result-link"',
  ' class="result-link" href="https://c.example"', ' href="x>y"', ' data-v="a>b" href="/z"', ' href="/1" href="/2"', ' HREF="https://d.example"', ' id=main',
  // Quoted values that hide a '>' and tags, an apostrophe in an unquoted value, and a quote that
  // never closes (B3, 2026-10-25); a quoted '>' after the href, and before it (its review, F1).
  " title=O'Brien", ' alt="x > <b>y</b>"', " data-x = 'a > b'", ' title="unclosed', ' href="/q" title="p > q"',
  ' title="r > s" href="/t"'];

function page(next) {
  const pick = (list) => list[Math.floor(next() * list.length)];
  const parts = [];
  const n = 5 + Math.floor(next() * 60);
  for (let i = 0; i < n; i += 1) {
    const r = next();
    if (r < 0.30) parts.push(`<${pick(TAGS)}${pick(ATTRS)}>`);
    else if (r < 0.50) parts.push(`</${pick(TAGS)}>`);
    else if (r < 0.53) parts.push('<!--');
    else if (r < 0.56) parts.push('-->');
    else if (r < 0.58) parts.push(`<${pick(TAGS)}`);            // a tag that never reaches its '>'
    else parts.push(` ${Array.from({ length: 1 + Math.floor(next() * 12) }, () => pick(WORDS)).join(' ')} `);
  }
  return parts.join('');
}

test('the linear extractor gives the same capture as the regex one on 3,000 edge-heavy pages', () => {
  const next = rng(20260930);
  const differ = [];
  for (let i = 0; i < 3000 && differ.length < 3; i += 1) {
    const html = page(next);
    const got = linear.mainContent(html);
    const want = regex.mainContent(html);
    const same = JSON.stringify(got) === JSON.stringify(want)
      && linear.htmlToMarkdown(got.html) === regex.htmlToMarkdown(want.html)
      && linear.htmlToMarkdown(html) === regex.htmlToMarkdown(html)
      && linear.titleOf(html) === regex.titleOf(html)
      && JSON.stringify(linear.resultLinks(html).map(({ href, title }) => ({ href, title }))) === JSON.stringify(regex.searchLinks(html));
    if (!same) differ.push(html);
  }
  assert.deepEqual(differ, [], 'the linear extractor captured a page differently from the regexes it replaced');
});

/** The whole extraction of one page. */
function extractAll(html) {
  const main = linear.mainContent(html);
  linear.htmlToMarkdown(main.html);
  linear.htmlToMarkdown(html);
  linear.titleOf(html);
  linear.resultLinks(html);
}

/**
 * Eight small pages against one page holding the text of all eight: EQUAL WORK, timed in
 * alternating rounds, the fastest of each kept (noise only ever adds time). Returns ms for both.
 * `extract` and `now` are the extraction and the clock; the check of this sampling replaces them.
 */
function equalWorkMs(small, large, { bound, extract, now }) {
  let eight = Infinity;
  let one = Infinity;
  for (let round = 0; round < 3; round += 1) {
    let t = now();
    for (let i = 0; i < 8; i += 1) extract(small);
    eight = Math.min(eight, now() - t);
    t = now();
    extract(large);
    one = Math.min(one, now() - t);
    // A large page over the bound in two rounds ends this measurement: a quadratic regression
    // would otherwise spend minutes repeating it, where no watchdog reaches synchronous code. A
    // single run preempted under load read 7.4x and 15.6x on linear code (2026-10-27, review of
    // PR #440), so the fastest of two rounds, an eight-page run apart, must be over the bound. That
    // is still one stretch of time, and does not answer alone (superlinearShapes).
    if (round >= 1 && one > bound * Math.max(eight, 1)) break;
  }
  return { eight: Math.max(eight, 1), one };
}

/** One measurement of a shape, from scratch: null when it reads linear, else what it read. */
function measureShape(make, { bound, extract, now }) {
  const small = `<title>t</title>${make(10_000)}`;
  // Extraction is synchronous, so the watchdog cannot stop it: a quadratic regression would
  // spend minutes on the large page. A small page this slow twice ends the measurement (once
  // could be a preempted run: the first passes take 0.1-0.6 s under load).
  const timed = () => { const t = now(); extract(small); return now() - t; };
  let first = timed();
  if (first > 1500) first = Math.min(first, timed());
  if (first > 1500) return `${first.toFixed(0)} ms for ~100 KB - superlinear, the large page was not tried`;
  const { eight, one } = equalWorkMs(small, `<title>t</title>${make(80_000)}`, { bound, extract, now });
  const ratio = one / eight;
  if (ratio > bound) return `one page with the text of eight took ${ratio.toFixed(1)}x as long as the eight (${eight.toFixed(0)} ms -> ${one.toFixed(0)} ms)`;
  return null;
}

/** Blocks the thread for `ms`: the test is synchronous, and so is the wait between measurements. */
const sleepSync = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/**
 * The shapes that read superlinear, each in two measurements made at least `apartMs` apart. A
 * shape over the bound is measured again from scratch, after every other shape, and reported only
 * when that reads over the bound too: one slow stretch of the host made both rounds of a large page
 * slow (2026-10-27, review of PR #440 round 2, BT2-1: 4.3x, 164 ms -> 706 ms, on linear code that
 * read 0.8-1.3x outside the harness), and a third round right after them would have shared it. A
 * shape is measured again only when it read over the bound, so a run with no shape over it costs
 * nothing more.
 * Once one shape has read over the bound twice the test has failed, and the others over it once
 * are listed as they read, not measured again: with every closing tag searched for again (the class
 * of the regex extractor, PR #176), 15 shapes read over the bound, and measuring each of them again
 * made the test take 26 minutes under load (2026-10-31). So a red costs one more measurement of
 * each shape over the bound, in order, until one reads over it again (one measurement when the
 * regression is real), and at most `apartMs` of waiting in all: a quadratic regression still
 * answers in bounded time.
 */
function superlinearShapes(shapes, { bound, apartMs = 5_000, extract = extractAll, now = () => performance.now(), sleep = sleepSync }) {
  const once = [];
  for (const [name, make] of Object.entries(shapes)) {
    const read = measureShape(make, { bound, extract, now });
    if (read) once.push({ name, make, read, at: now() });
  }
  const slow = [];
  for (const { name, make, read, at } of once) {
    if (slow.length) { slow.push(`${name}: ${read} (not measured again)`); continue; }
    const wait = at + apartMs - now();
    if (wait > 0) sleep(wait);
    const again = measureShape(make, { bound, extract, now });
    if (again) slow.push(`${name}: ${again}; measured first: ${read}`);
  }
  return { slow };
}

// The check of that sampling, on a clock each extraction moves on: `cost(shape, kind, at)` is how
// long a small or a large page takes when its extraction starts at `at`, so a slow stretch of the
// host is a span of the clock. Shape 'b' is the one watched; shape 'a' is linear and comes after it.
function sampled(cost) {
  let clock = 0;
  const runs = [];
  const extract = (html) => {
    const kind = html.length > 50_000 ? 'large' : 'small';
    const start = clock;
    clock += cost(html[16], kind, start);
    runs.push({ shape: html[16], kind, start, end: clock });
  };
  const sleep = (ms) => { clock += ms; };
  const shapes = { b: (n) => 'b'.repeat(n), a: (n) => 'a'.repeat(n) };
  const { slow } = superlinearShapes(shapes, { bound: 4, extract, now: () => clock, sleep });
  return { slow, runs: runs.filter((r) => r.shape === 'b'), others: runs.filter((r) => r.shape !== 'b') };
}

test('the timing check reports a shape only when a measurement taken again, seconds later, reads over the bound too', () => {
  const linear = (kind) => (kind === 'large' ? 140 : 20);
  // BT2-1 (2026-10-27, review of PR #440 round 2): eight small pages in 164 ms, then the large page
  // in 706 ms in two rounds in a row, about 5x its usual 122-144 ms - a slow stretch of the host,
  // starting after the first eight-page run and lasting longer than the two rounds after it.
  const stretch = sampled((shape, kind, at) => linear(kind) * (shape === 'b' && at >= 180 && at < 3_500 ? 5 : 1));
  assert.deepEqual(stretch.slow, [], 'a slow stretch of the host was reported as superlinear extraction');
  const apart = Math.max(...stretch.runs.slice(1).map((r, i) => r.start - stretch.runs[i].end));
  assert.ok(apart >= 5_000, `the second measurement began ${apart} ms after the first, not 5 s`);
  assert.equal(stretch.others.filter((r) => r.kind === 'large').length, 3, 'a shape that reads linear is measured once');
  // So does one in the first pass of the small page, twice.
  const firstPass = sampled((shape, kind, at) => (shape === 'b' && kind === 'small' && at < 3_200 ? 1_600 : linear(kind)));
  assert.deepEqual(firstPass.slow, [], 'a slow first pass was reported as superlinear extraction');
  // Extraction that IS superlinear reads so every time, and still answers in bounded time.
  const quadratic = sampled((shape, kind) => (shape === 'b' && kind === 'large' ? 1_360 : linear(kind)));
  assert.equal(quadratic.slow.length, 1);
  assert.match(quadratic.slow[0], /^b: one page with the text of eight took 8\.5x as long as the eight/);
  assert.equal(quadratic.runs.filter((r) => r.kind === 'large').length, 4, 'two large pages in each measurement');
  const slowSmall = sampled((shape, kind) => (shape === 'b' && kind === 'small' ? 1_600 : linear(kind)));
  assert.equal(slowSmall.slow.length, 1);
  assert.match(slowSmall.slow[0], /^b: 1600 ms for ~100 KB - superlinear, the large page was not tried/);
  assert.equal(slowSmall.runs.filter((r) => r.kind === 'large').length, 0, 'the large page is not tried');
  // Once one shape has answered twice, a second shape over the bound is not measured again.
  const both = sampled((shape, kind) => (kind === 'large' ? 1_360 : 20));
  assert.equal(both.slow.length, 2);
  assert.match(both.slow[1], /^a: one page with the text of eight took 8\.5x .*\(not measured again\)$/);
  assert.equal(both.others.filter((r) => r.kind === 'large').length, 2, 'shape a was measured once');
});

// EQUAL WORK, so the ratio does not depend on how busy the machine is. Linear extraction takes
// about as long for one page as for eight pages an eighth its size; quadratic extraction takes
// about eight times as long. Both sides last about as long, and the rounds alternate, so a loaded
// machine slows them alike. Measured 2026-10-01 on two cores: linear code reads 1.0-1.5x idle and
// at most 3.2x under six busy loops, and the regex extractor kept as the oracle reads 7.5-8.7x, so
// the bound of 4 sits between them (0 red in 30 loaded runs; at a bound of 3, 1 in 15).
//
// The two designs before this timed one small page against one page eight (earlier, four) times
// its size, against bounds of 9 and then 24. A ~10 ms run slips through a scheduler slice while a
// ~200 ms run is preempted all the way through, so CPU contention inflated exactly the ratio under
// test: 8.2x of 9 in CI (2026-10-01), then 24-40x of 24 on correct code with six busy loops on two
// cores (break-test PR #182, 1 to 3 runs in 10-12 red).
// Fable's review, 2026-12-24, F-63: what the bounded search answers, past its bound too. A block that lies in the kept part is never searched
// for; one outside it is left out by a word the kept part has not; and one the kept part holds as text, a notice said twice, is kept as long
// as searches are left, and counts as left out after them.
test('a page of many small blocks loses none it keeps, and each that is not shown to be kept counts as left out', () => {
  const blocks = (n, text) => Array.from({ length: n }, (_, i) => `<div>${text(i)}</div>`).join('');
  const inside = linear.mainContent(`${'w '.repeat(500)}${blocks(500, (i) => `one two three four w${i}`)}`);
  assert.deepEqual([inside.basis, inside.dropped.length], ['densest', 0]);
  const kept = `<div>${'a rule of the kept part that is said here, '.repeat(200)}</div>`;
  const beside = (n, text) => linear.mainContent(`${kept}${blocks(n, text)}`).dropped.length;
  assert.equal(beside(500, (i) => `a rule of the page about w${i}`), 500);
  assert.equal(beside(20, () => 'rule of the kept part that is said here, a rule'), 0);
  assert.equal(beside(20, () => 'ule of the kept part that is said here, a rul'), 0, 'its text is in the kept part, cut inside a word');
  assert.equal(beside(20, () => 'said is that part kept the of rule a'), 20, 'the words are there, the text is not');
  const many = beside(500, () => 'rule of the kept part that is said here, a rule');
  assert.ok(many > 0 && many < 500, `${many} of 500 counted as left out`);
});

// The phase-2 review of the collection, 2026-12-26, F5 and F6: the answers of `includes`, by steps of 64 characters, and what each costs.
test('a part is found where includes finds it, for a purse that every look is paid from, and not once that is empty', () => {
  const next = rng(20261226);
  const some = (n, letters) => Array.from({ length: n }, () => letters[Math.floor(next() * letters.length)]).join('');
  let held = 0;
  for (let i = 0; i < 4000; i += 1) {
    const unit = some(1 + Math.floor(next() * 5), 'ab');
    const text = `${some(Math.floor(next() * 40), 'ab')}${unit.repeat(1 + Math.floor(next() * 120))}${some(Math.floor(next() * 40), 'abc')}`;
    const at = Math.floor(next() * text.length);
    const cut = text.slice(at, at + 1 + Math.floor(next() * 300));
    const part = i % 3 ? cut : `${cut.slice(0, -1)}${some(1, 'abc')}`;
    const purse = { left: 1e9 };
    assert.equal(core.holdsWithin(purse, text, part), text.includes(part), JSON.stringify([text, part]));
    assert.ok(purse.left <= 1e9, 'a look was not paid');
    if (part.length > 64 && text.includes(part)) held += 1;
  }
  assert.ok(held > 500, `only ${held} of 4000 texts held a part of more than one step`);
  const purse = { left: 1000 };
  assert.deepEqual([core.holdsWithin(purse, 'a'.repeat(900), 'a'.repeat(900)), purse.left <= 0, core.holdsWithin(purse, 'a', 'a')], [false, true, false]);
});

test('extraction time grows linearly with a page of unclosed tags, not quadratically', () => {
  const shapes = {
    // A block that repeats itself was searched for by its text (the phase-2 review of the collection, 2026-12-26, F6): the declared one, to
    // cut it out of the page; one that holds no word the kept part lacks; and the kept part, in a longer block of fewer words, whose first
    // words use up V8's simple search. Before their fix each read 7.5x or more.
    'a declared block that repeats itself': (n) => `<p>${'a '.repeat(n / 2)}</p><main>${'a '.repeat(n / 8)}zz ${'a '.repeat(n / 8)}</main>`,
    'a block that repeats the kept one': (n) => `<div>zz ${'a '.repeat(n / 2)}</div><div>${'a '.repeat(n / 8)}zz ${'a '.repeat(n / 8)}</div>`,
    'a longer block of fewer words than the kept one': (n) => `<div>${'a '.repeat(2000)}${'b'.repeat(n / 2)} ${'a '.repeat(n / 4 - 10)}</div><div>${'a '.repeat(2000)}zz ${'a '.repeat(n / 4)}</div>`,
    'unclosed <div>': (n) => '<div>word '.repeat(n),
    'unclosed <script': (n) => '<script>x '.repeat(n),
    'unclosed <p><b>': (n) => '<p><b>word '.repeat(n),
    'unclosed <!--': (n) => '<!-- x '.repeat(n),
    'unclosed <li>': (n) => '<li>item '.repeat(n),
    'unclosed <a href>': (n) => '<a href="/x">link '.repeat(n),
    'tags with no >': (n) => '<li <a <div '.repeat(n),
    // The six shapes below run on a fraction of n (2026-10-26, Phase 4b breaker F4). At full n
    // they nearly doubled this test, 44-48 s under load against 24-25 s for the seven above, and
    // the test is synchronous, so the 60 s watchdog cannot stop it. With its guard removed, each
    // shape still reads 5.5-11.6x against the bound of 4 (the 4b-fix report lists the mutations).
    // 'unterminated quote' keeps half: at a quarter its guards read only 4.0-4.5x. 'quoted > in
    // attributes' fails under none of the mutations tried, and stays, at a quarter, for the
    // common case.
    //
    // The tag stripper skips quoted attribute values (2026-10-25, B3). A quote that never closes
    // ends nothing: the tag falls back to its first '>'. Failing the tag there instead, and
    // trying the next '<', would look for the quote's partner again from every '<' before it,
    // each time through the rest of the page.
    'quoted > in attributes': (n) => '<span title="a > b">word '.repeat(n / 4),
    'unterminated quote after a run of <': (n) => `${'<i word '.repeat(n / 2)}title="x> ${'<b>tail</b> '.repeat(n / 2)}`,
    'a quote in every tag, closed by the next tag': (n) => '<b title="x> word '.repeat(n / 4),
    // The passes that read a tag by name end it as the stripper does (2026-10-25, review of the B3
    // fix, F1). A pair with no closing tag is tried again from the next character, so tags start
    // inside one another: along one long tag, and inside a quoted value of the tag before.
    // Without the tag ends remembered by '=', each of these list items scans every attribute after
    // it - 30 s for 10,000, so an eighth as many here.
    'attributes of one long tag, each the start of a list item': (n) => `${"<li y='a' ".repeat(n / 8)}>`,
    // Without the href hits listed once, each link after one inside a value lists the long tag's
    // hits again.
    'links inside quoted values of one long link': (n) => `${"<a href='/x' t='<a href=/y>' ".repeat(n / 32)}>`,
    // Without the closing tags listed once, a closing tag for the long tag is searched for again,
    // from its end to the end of the page, after each list item inside it. The text after is one
    // long word, which the other passes read quickly, so that search is most of the work.
    'closed list items inside quoted values, text after': (n) => `${"<li t='<li></li>' ".repeat(n / 32)}>${'x'.repeat(10 * n)}`,
    // A comment ends at its '-->' (2026-10-27, review of PR #440, BR-2). One with none after it
    // ends at its first '>', and that no '-->' follows is remembered: searched for again from each
    // such comment, it took 8.7 s for 10,000 of these.
    //
    // These two are cheap per character, so they take more of n than the shapes above, for the
    // eight pages to last about as long as those do. At an eighth of n they lasted 20-40 ms, and
    // one preempted round of the large page read 4.6x and 15.6x on correct code under load (2 runs
    // in 11), when one round over the bound still answered (equalWorkMs).
    'unterminated <!-- with a ">" after each': (n) => '<!-- x> '.repeat(n),
    // A tag inside a comment reads no quoted value (R-1 of that fix), so every tag asks where the
    // last `<!--` before it is. The `<!--` are listed once: looked for backwards from each tag, it
    // took 5.6 s for 10,000 of these tags after one comment.
    'one comment, then tags with quoted values': (n) => `<!-- x -->${'<div class="a">w '.repeat(n / 4)}`,
    // Every tag after a `<!--` of its own, with no `-->` anywhere and the page's one '>' at its end:
    // each tag asks where that comment ends. The `-->` and the '>' are remembered, and so is the
    // span of the last `<!--` asked about: with any of the three searched for again, it read
    // 6.0-8.0x (2026-10-27, review of PR #440, FRA-1 of the BR-2 fix).
    'unterminated <!-- before each tag, one > at the end': (n) => `${'<!-- <div class="a" w '.repeat(n / 2)}>`,
    // A tag inside an <xmp>, a <textarea> or a <title> reads no quoted value (FRA-2), so every tag
    // asks whether it lies in such an element. Here an <xmp> comes before each tag and no `</xmp>`
    // follows any: the first runs to the end of the page, and the elements found are remembered.
    'unclosed <xmp> before each tag': (n) => '<xmp><b class="a">w '.repeat(n / 4),
    // Inside one, nothing opens another (FRA3-1): the elements are found forward, each after the
    // last one's closing tag, and listed once, and each tag finds the one before it by binary
    // search. Here a closed <xmp> comes before each tag: looked up along the list instead, it read
    // 6.2-6.4x. It runs on half of n: at a quarter, that read only 5.0-5.2x.
    'a closed <xmp> before each tag': (n) => '<xmp>x</xmp><b class="a">w '.repeat(n / 2),
    // Nor does one open inside a comment (FRA4-1): looking for them, each comment is stepped over to
    // where it ends. Here each tag follows a `<!--` that ends at its '>', with no `-->` anywhere:
    // that none follows is remembered, and searched for again from each comment, it read 7.7-8.0x.
    'an unterminated <!-- with a ">" before each tag': (n) => '<!-- x> <b class="a">w '.repeat(n / 4),
    // Fable's review, 2026-12-24, F-63: each block was searched for in the kept part from its start, and the words of the longest
    // <main> were counted again for each other one. The third is what those searches cost now: blocks outside the kept part that
    // hold none but its words, which its place and its words do not answer. Without the bound on them it reads as the first did.
    // On a fraction of n, for a red to answer in a minute.
    'short blocks, each a word of its own, after a long text': (n) => `${'w '.repeat(2.5 * n)}${Array.from({ length: n / 32 }, (_, i) => `<div>w${i}</div>`).join('')}`,
    'one long <main>, then short ones': (n) => `<main>${'word '.repeat(n / 2)}</main>${`<main>${'word '.repeat(100)}</main>`.repeat(n / 200)}`,
    'short blocks of the kept part\'s words, outside it': (n) => `<div>${'one two three four five six '.repeat(n / 4)}</div>${'<div>six five four three two one</div>'.repeat(n / 16)}`,
  };
  const { slow } = superlinearShapes(shapes, { bound: 4 });
  assert.deepEqual(slow, [], `extraction is superlinear:\n  ${slow.join('\n  ')}`);
});
