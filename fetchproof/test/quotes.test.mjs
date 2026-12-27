// ADR-0087: a claim may carry `[quote: ...]`, and the gate checks the quote is really in the
// row's capture. Research: docs/decisions/2026-09-28-quote-anchors.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, makePassingProject, corrupt, CHILD_TIMEOUT } from './harness.mjs';
import { PATHS, readText, resolve } from '../lib/core.mjs';
import { readCorpus, parseCapture } from '../lib/corpus.mjs';
import { runCheck } from '../lib/checks.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import * as quotes from '../lib/quotes.mjs';
import { quoteAnchors, normalizeForMatch, anchorFound, quoteTooShort, unreadableQuoteMarkers, MIN_QUOTE_CHARS } from '../lib/quotes.mjs';
// As a namespace: on code without `unescapePrinted` the file still loads, and its test fails for its reason.
import * as render from '../lib/render.mjs';

describe('quotes');

test('quote markers are read from a Finding cell, fragments split on an ellipsis', () => {
  assert.deepEqual(quoteAnchors('No marker here, "just prose" in quotes.'), []);
  assert.deepEqual(quoteAnchors('Claim. [quote: the free plan allows 10 requests] and [quote: a ... b c]').map((q) => q.fragments),
    [['the free plan allows 10 requests'], ['a', 'b c']]);
  assert.deepEqual(quoteAnchors('[quote: one … two]')[0].fragments, ['one', 'two']);
});

// Found 2026-09-29, real use on MoonAliza: the marker ended at the first `]`, so a quote of
// code (`toolCalls[i].Index = ...`) was cut to "toolCalls[i" - which the capture did contain,
// so a quote nobody had checked in full passed - and a quoted Markdown link failed on its `[`.
test('a quote may contain balanced brackets: code subscripts and Markdown links', () => {
  assert.deepEqual(quoteAnchors('Claim. [quote: toolCalls[i].Index = tc.Function.Index] rest').map((q) => q.quote),
    ['toolCalls[i].Index = tc.Function.Index']);
  assert.deepEqual(quoteAnchors('[quote: just released - [v0.4.7](https://x.invalid/v0.4.7)] and [quote: a b c]').map((q) => q.quote),
    ['just released - [v0.4.7](https://x.invalid/v0.4.7)', 'a b c']);
  assert.equal(anchorFound(quoteAnchors('[quote: just released - [v0.4.7](https://x.invalid/v0.4.7)]')[0].fragments,
    'we just released - [v0.4.7](https://x.invalid/v0.4.7) today'), true);
});

test('matching survives what a capture does to text, and nothing looser', () => {
  const body = 'The **ﬁrst** plan — see [the docs](https://x.invalid/a) — says \\*“don’t   stop”\\*.';
  assert.equal(normalizeForMatch('The FIRST plan - see the docs - says "don\'t stop".'), normalizeForMatch(body));
  assert.equal(anchorFound(['first plan - see the docs'], body), true, 'ligature, emphasis, dash and link text');
  assert.equal(anchorFound(['says "don\'t stop"'], body), true, 'curly quotes, escapes, runs of spaces');
  assert.equal(anchorFound(['first plan', 'says'], body), true, 'fragments in order');
  assert.equal(anchorFound(['says', 'first plan'], body), false, 'fragments out of order');
  assert.equal(anchorFound(['the second plan'], body), false, 'an invented word is not drift');
});

// Fable's review, 2026-12-24, F-33: the search was of characters, so a quote that dropped a prefix or a digit was found, and the
// gate counted as checked a passage that says the opposite of its page.
test('a quote is found in whole words and numbers only, and beside whatever ends a word on the page', () => {
  const found = (quote, body) => anchorFound(quoteAnchors(`[quote: ${quote}]`)[0].fragments, body);
  const page = 'Streaming is unsupported on Windows 11 and macOS at this time. The Pro plan costs $100 per month and the limit is 1000. '
    + 'Refunds are unavailable in all regions after thirty days. It takes 1,000 credits and 3.14 seconds, or 2_500 in a batch. '
    + 'Keep to non-commercial use only: customers can’t share accounts, and uploads of 10GB are read-only.';
  for (const quote of ['supported on Windows 11 and macOS at this time', 'The Pro plan costs $10', 'the limit is 100', 'available in all regions after thirty days',
    'Streaming is ... supported on Windows 11', 'Streaming is unsupp ... on Windows 11', 'It takes 1', 'It takes 1,', '000 credits and 3.14 seconds',
    '1,000 credits and 3', '500 in a batch', 'commercial use only', 'customers can', 'customers can ... share accounts', 'uploads of 10', 'uploads of 10GB are read']) {
    assert.equal(found(quote, page), false, `"${quote}" was found in a page that says otherwise`);
  }
  for (const quote of ['Streaming is unsupported on Windows 11 and macOS', 'Streaming is ... on Windows 11', 'The Pro plan costs $100', 'the limit is 1000',
    '1,000 credits and 3.14 seconds', 'non-commercial use only', 'uploads of 10GB', 'per month and the limit is 1000. Refunds are unavailable']) {
    assert.equal(found(quote, page), true, `"${quote}", which the page holds, was not found`);
  }
  // Nothing stands between the two words in the compared text, and a word ends there on the page.
  for (const [name, body, quote] of [
    ['bold', '**Free**10 requests per minute', '10 requests per minute'], ['italics', '_Free_10 requests per minute', '10 requests per minute'],
    ['code', 'Set `max`10 requests per minute', '10 requests per minute'], ['a footnote link', '[1](#n)a source directly supports it', 'a source directly supports it'],
    ['an image', '![icon](i.svg)CC BY 4.0 applies', 'CC BY 4.0 applies'], ['a link after', 'one or more software artifacts[1](#n)', 'more software artifacts'],
    ['a zero-width space', `Limits${String.fromCharCode(0x200b)}The free plan`, 'The free plan'], ['a superscript', 'It includes 1,000 credits¹ a month', 'It includes 1,000 credits'],
    ['a circled number', '①Open the settings page', 'Open the settings page'], ['a trademark', 'It runs on Windows™ and macOS', 'It runs on Windows'],
    ['a long dash', 'The Pro plan—supported on Windows 11', 'supported on Windows 11'], ['an elision', 'L’offre gratuite est limitée', 'offre gratuite est limitée'],
    ['Japanese', '無料プランは毎分10リクエストまで利用できます', '10リクエストまで利用'], ['Thai', 'แผนฟรีอนุญาต10คำขอต่อนาที', '10คำขอต่อนาที'],
    ['a name in code', 'Set max_tokens to 100 at most', 'tokens to 100 at most'], ['a whole word further on', 'unsupported on Windows 11, then supported on Windows 11', 'then supported on Windows'],
  ]) assert.equal(found(quote, body), true, `${name}: "${quote}" was not found in "${body}"`);
  assert.equal(found('supported on Windows 11', 'unsupported on Windows 10, and supported on Windows 11'), true, 'the occurrence in a whole word was not tried');
  // The second search, for a chain the first one leaves past the bound, takes no part of a word either.
  assert.equal(anchorFound(['free plan', 'ten requests'], `free plan ${'x '.repeat(200)} unfree plan ten requests`), false);
});

// The phase-2 review of the reader, 2026-12-26, F6, F22 and F23: a sentence copied word for word was refused where a converter, or JSON,
// left nothing before it; one a page had reversed with "Non-2xx" was found; and so was a number made of a page's and its footnote's. Then one
// was found where the page had reversed it with "NoSQL" (the last review before the push, 2026-12-27, finding 11).
test('a quote copied from where the page has no space is found, and what stands after a letter and a hyphen, or at a symbol, is no word or number of its own', () => {
  const found = (quote, body) => anchorFound(quoteAnchors(`[quote: ${quote}]`)[0].fragments, body);
  const n = String.raw`\n`;
  const [one, two, circled, joiner, below] = [0xb9, 0xb2, 0x2460, 0x2060, 0x2082].map((code) => String.fromCodePoint(code));
  for (const [body, quote] of [
    [`{"readme":"# SDK${n}${n}The Protocol allows applications to provide context.${n}It is free for all."}`, 'The Protocol allows applications to provide context.'],
    [`{"readme":"# SDK${n}${n}The Protocol allows applications to provide context.${n}It is free for all."}`, 'It is free for all.'],
    [`{"readme":"# SDK${n}${n}TLS 1.3 is required for all calls."}`, 'TLS 1.3 is required for all calls.'],
    ['/searchYour team gets this many requests a minute for each endpoint.', 'Your team gets this many requests a minute for each endpoint.'],
    ['resultThis member is REQUIRED on success.', 'This member is REQUIRED on success.'],
    ['The limit is 5-10 requests per minute.', '10 requests per minute'], ['A 30-day money back period applies.', 'day money back period applies'],
    ['Use GPT-4 for the long pages.', 'GPT-4 for the long pages'],
    [`The Pro plan costs $10${one} per user a month.`, `The Pro plan costs $10${one} per user`], [`The Pro plan costs $10${one} per user a month.`, 'The Pro plan costs $10'],
    [`A flat of 500 m${two} and its CO${below} meter.`, 'A flat of 500 m2 and its CO2 meter'], [`The grid is x${one}${two} wide at most.`, 'The grid is x12 wide'],
    ['Since 20**24** the price is the same.', 'Since 2024 the price is the same'], [`It takes 1${joiner}000 credits a call.`, 'It takes 1000 credits a call'],
  ]) assert.equal(found(quote, body), true, `"${quote}", which the page holds, was not found in "${body}"`);
  for (const [body, quote] of [
    ['Non-2xx responses are not billed on any plan.', '2xx responses are not billed on any plan'], ['Pre-2024 accounts keep the old price.', '2024 accounts keep the old price'],
    ['NoSQL databases are supported on the free plan.', 'SQL databases are supported on the free plan'], ['The app needs iOS 17 or later.', 'OS 17 or later'], ['A nonV2 account keeps the old price.', 'V2 account keeps the old price'],
    ['It runs on GPT-4 at present.', 'It runs on GPT'], ['The isUnsupported on Windows flag is set.', 'supported on Windows flag'],
    [`The Pro plan costs $10${one} per user a month.`, 'The Pro plan costs $101 per user'], [`Up to 10${two} requests a day.`, 'Up to 102 requests a day'],
    [`Up to 10${joiner}${two} requests a day.`, 'Up to 102 requests a day'], [`${circled}5 requests a day at most.`, '15 requests a day at most'],
  ]) assert.equal(found(quote, body), false, `"${quote}" was found in "${body}", which says otherwise`);
});

function quoted(finding) {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (t) => t.replace(
    '| The free plan allows 10 requests per minute and includes 1,000 credits. |', `| ${finding} |`));
  return runCheck('citations', readCorpus(dir));
}

test('a quote found in its capture passes; a fabricated one blocks; a short one warns', () => {
  const real = quoted('Free tier limits. [quote: The free plan allows 10 requests per minute]');
  assert.ok(!real.some((f) => f.severity !== 'pass'), JSON.stringify(real));
  assert.ok(real.some((f) => /1 quote/.test(f.detail)), 'the pass message counts the anchored quotes');

  const fake = quoted('Free tier limits. [quote: The free plan allows 100 requests per minute]');
  const blocked = fake.find((f) => f.rule === 'quote-not-found');
  assert.equal(blocked?.severity, 'fail', JSON.stringify(fake));
  assert.match(blocked.detail, /E-01.*100 requests per minute/);

  const short = quoted('Free tier limits. [quote: free plan]');
  assert.equal(short.find((f) => f.rule === 'quote-too-short')?.severity, 'warn', JSON.stringify(short));
});

// #319: a `[quote` the parser could not read was not a marker at all - no closing bracket, a
// space before the colon, no colon - so the cell read as one with no quote and nothing checked it.
test('the attempts at a marker the parser cannot read are found, and a readable one is still read', () => {
  const at = (s) => unreadableQuoteMarkers(s).map((a) => a.text);
  assert.deepEqual(at('[quote: no closing bracket'), ['[quote: no closing bracket']);
  assert.deepEqual(at('Claim [Quote : a space before the colon]'), ['[Quote : a space before the colon]']);
  assert.deepEqual(at('Claim [quote no colon at all]'), ['[quote no colon at all]']);
  assert.deepEqual(at('[quote: read] and [QUOTE: read too] and [quote: a [b [c]] d]'), []);
  assert.deepEqual(at('Write it as [quote: ...] or [quote: …] in the cell'), []);
  assert.deepEqual(at('Not attempts: `[quote x`, https://x.invalid/?q=[quote and [Quote of the day](https://x.invalid/q), [quotes] and [quoted]'), []);
  const cell = 'Two. [quote: the free plan allows ten] then [quote the paid plan allows more]';
  assert.deepEqual(quoteAnchors(cell).map((x) => x.quote), ['the free plan allows ten']);
  assert.deepEqual(at(cell), ['[quote the paid plan allows more]']);
});

test('a quote marker the gate cannot read blocks, naming the row; a readable one does not', () => {
  const invented = 'The free plan allows 100 requests per minute';
  for (const marker of [`[quote: ${invented}`, `[Quote : ${invented}]`, `[quote ${invented}]`]) {
    const judged = quoted(`Free tier limits. ${marker}`);
    const blocked = judged.find((f) => f.rule === 'quote-unreadable');
    assert.equal(blocked?.severity, 'fail', `${marker}: ${JSON.stringify(judged)}`);
    assert.match(blocked.detail, /^E-01 holds a quote marker the gate cannot read/);
  }
  const real = quoted('Free tier limits. [quote: The free plan allows 10 requests per minute]');
  assert.equal(real.find((f) => f.rule === 'quote-unreadable'), undefined, JSON.stringify(real));
  // Two levels of brackets are read since ADR-0162, so this one is checked, and not found.
  const nested = quoted('Free tier limits. [quote: calls[a[0]].id is read on billing]');
  assert.equal(nested.find((f) => f.rule === 'quote-unreadable'), undefined, JSON.stringify(nested));
  assert.equal(nested.find((f) => f.rule === 'quote-not-found')?.severity, 'fail', JSON.stringify(nested));
});

// Found 2026-10-02 (C1, the firecrawl-cli-1-25 decision project): a quote of a package
// manifest's dependency map - 130 characters, one whitespace-separated "word" - was warned
// "under 3 words anchors almost nothing". It anchors one exact line of one file. Words were
// a proxy for length, and the warning's reason was false for a long token (ADR-0126).
function quotedToken(token, finding) {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0].file;
  corrupt(dir, capture, (t) => `${t}\n${token}\n`);
  corrupt(dir, PATHS.evidence, (t) => t.replace(
    '| The free plan allows 10 requests per minute and includes 1,000 credits. |', `| ${finding} |`));
  return runCheck('citations', readCorpus(dir));
}

test('a long quote of few words is specific: the short-quote warning is about length, words were its proxy', () => {
  const manifest = '"dependencies":{"yaml":"^2.9.0","commander":"^14.0.2","firecrawl":"4.40.0"}';
  const judged = quotedToken(manifest, `Pinned deps. [quote: ${manifest}]`);
  assert.deepEqual(judged.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found').map((f) => f.detail), [],
    'a quote of one 75-character token, found word for word, was warned as anchoring almost nothing');
  assert.ok(judged.some((f) => /1 quote/.test(f.detail)), 'it is counted as an anchored quote');

  // The floor is on short AND few, and a token one character under it still warns. The length
  // is the compared text's (ADR-0191), so the pin is on the predicate, not on a raw count.
  const under = 'x'.repeat(MIN_QUOTE_CHARS - 1);
  assert.equal(quoteTooShort(quoteAnchors(`[quote: ${under}]`)[0]), true);
  assert.equal(quoteTooShort(quoteAnchors(`[quote: ${'x'.repeat(MIN_QUOTE_CHARS)}]`)[0]), false);
  assert.equal(quotedToken(under, `Short. [quote: ${under}]`).find((f) => f.rule === 'quote-too-short')?.severity, 'warn',
    'one character under the floor, one word: still almost nothing');
  const at = 'y'.repeat(MIN_QUOTE_CHARS);
  assert.equal(quotedToken(at, `Long. [quote: ${at}]`).find((f) => f.rule === 'quote-too-short'), undefined,
    'at the floor, one word: specific enough');
});

// The same finding, for a corpus collected before error pages were refused: a row that
// cites one is flagged, not blocked - some corpora cite a 404 on purpose, as the record of
// an attempted lookup.
test('a row citing an error-status capture is flagged', async () => {
  const dir = makePassingProject();
  corrupt(dir, (await import('../lib/corpus.mjs')).readCorpus(dir).captures.entries[0].file, (t) => t.replace('statusCode: 200', 'statusCode: 404'));
  const findings = runCheck('citations', readCorpus(dir));
  assert.equal(findings.find((f) => f.rule === 'raw-error-status')?.severity, 'warn', JSON.stringify(findings));

  // A row that says the page failed, naming the status, has acknowledged it: this
  // repository's E-15 keeps a 404 on purpose as the record of a failed guess.
  corrupt(dir, PATHS.evidence, (t) => t.replace('| The free plan allows', '| The guessed URL answered HTTP 404; kept as the record of a failed lookup. The free plan allows'));
  assert.equal(runCheck('citations', readCorpus(dir)).find((f) => f.rule === 'raw-error-status'), undefined);
});

// Found 2026-10-01 by a cold end-to-end trial: an agent wrote
// `[quote: "The primary rate limit for unauthenticated requests is 60 requests per hour."]` -
// the sentence word for word, in quotation marks, as one writes a quotation - and the gate said
// quote-not-found. The agent concluded quotes were too strict and removed every one, leaving
// claims the gate could no longer check. Quotation marks around the whole passage are how it
// was written down, not part of it.
test('quotation marks around the whole passage are not part of the quote', () => {
  const body = 'The primary rate limit for unauthenticated requests is 60 requests per hour. Authenticated: 5,000.';
  for (const marker of [
    '[quote: "The primary rate limit for unauthenticated requests is 60 requests per hour."]',
    '[quote: “The primary rate limit for unauthenticated requests is 60 requests per hour.”]',
    "[quote: 'The primary rate limit for unauthenticated requests is 60 requests per hour.']",
    '[quote: «The primary rate limit for unauthenticated requests is 60 requests per hour.»]',
  ]) {
    const [anchor] = quoteAnchors(marker);
    assert.ok(anchorFound(anchor.fragments, body), `not found once wrapped: ${marker}`);
  }
  // Only a wrapping pair: quotation marks inside the passage are the capture's, and still checked.
  const [inner] = quoteAnchors('[quote: the "primary" rate limit for unauthenticated requests]');
  assert.equal(anchorFound(inner.fragments, body), false, 'quotation marks the capture does not have were ignored');
  // And a passage the capture does not hold is still refused, quoted or not.
  const [invented] = quoteAnchors('[quote: "The primary rate limit for unauthenticated requests is 600 requests per hour."]');
  assert.equal(anchorFound(invented.fragments, body), false, 'an invented quote was accepted');
});

// Found 2026-10-01 (break-test), on this repository's own corpus rather than on a hypothesis:
// 32 of its 188 captures hold 558 zero-width spaces between them, and one heading in
// research/raw/2026-09-13-extend-claude-with-skills-claude-code-docs-*.md reads
// `## [<U+200B>](https://code.claude.com/docs/en/skills#bundled-skills)  Bundled skills`, so
// `[quote: ## Bundled skills]` - the heading the page displays - was quote-not-found. A soft
// hyphen left by a PDF extractor and a word joiner do the same. This is the unwrap above one
// character class wider: what a page's own tooling inserts, and nobody can see.
test('invisible formatting characters are not part of the passage either', async () => {
  const heading = '## [\u200B](https://x.invalid/docs#bundled-skills)  Bundled skills';
  assert.equal(anchorFound(['## Bundled skills'], heading), true, 'the zero-width space inside a heading anchor');

  const sentence = 'The free plan allows 10 requests per minute.';
  for (const [name, mark] of [['a soft hyphen', '\u00AD'], ['a zero-width space', '\u200B'],
    ['a word joiner', '\u2060'], ['a zero-width non-joiner', '\u200C']]) {
    // Both directions: a converter leaves them in the CAPTURE, a copy-paste puts them in the QUOTE.
    assert.equal(anchorFound(['The free plan allows 10 requests'], sentence.replace('free', `free${mark}`)), true, `${name} in the capture`);
    assert.equal(anchorFound([`The free${mark} plan allows 10 requests`], sentence), true, `${name} in the quote`);
  }

  // Nothing looser. Dropping what nobody can see shortens both sides alike, so an invented
  // passage is still invented - the property the unwrap fix is argued on.
  assert.equal(anchorFound(['the second plan allows 10 requests'], sentence), false, 'an invented word is not drift');
  assert.equal(anchorFound(['The free plan allows 100 requests'], sentence), false, 'an invented number is not drift');
  assert.equal(normalizeForMatch('a\u200Bb'), normalizeForMatch('ab'), 'the class is dropped, not merely matched');

  // And end to end, through the check the gate runs: the capture holds the character, the
  // Finding cell quotes the sentence the way a person would type it.
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0].file;
  corrupt(dir, capture, (t) => t.replace('The free plan allows', 'The free\u200B plan allows'));
  const judged = quoted('Free tier limits. [quote: The free plan allows 10 requests per minute]');
  assert.deepEqual(judged.filter((f) => f.rule === 'quote-not-found').map((f) => f.detail), [],
    'a passage the capture holds word for word was refused over a character nobody can see');
});

test('a quote with no normalized text cannot be found', () => {
  const sentence = 'The free plan allows 10 requests per minute.';
  for (const [name, raw] of [
    ['emphasis only', '*'.repeat(40)],
    ['invisible format only', '\u200B'.repeat(40)],
    ['three raw formatting words', '**** **** ****'],
    ['empty Markdown label', `[](https://x.invalid/${'q'.repeat(40)})`],
  ]) {
    const [anchor] = quoteAnchors(`[quote: ${raw}]`);
    assert.ok(anchor, name);
    assert.equal(normalizeForMatch(anchor.quote), '', name);
    assert.equal(anchorFound(anchor.fragments, sentence), false, `${name} was reported as found without matching text`);
    assert.equal(anchorFound(anchor.fragments, ''), false, `${name} was found in an empty body`);
  }
  assert.equal(anchorFound([], sentence), false, 'an empty fragment list proves no occurrence');
  assert.equal(anchorFound(['***', 'The free plan', '\u200B', 'allows 10 requests'], sentence), true,
    'formatting-only fragments alongside actual quoted text are still ignored');
  assert.equal(anchorFound(['allows 10 requests', '***', 'The free plan'], sentence), false,
    'the remaining nonempty fragments must occur in order');
  assert.equal(anchorFound(['***', 'The free plan allows 100 requests'], sentence), false,
    'an invented visible number remains unfound');
});

test('citations refuse a formatting-only quote that clears a raw length or word floor', () => {
  for (const [name, raw] of [
    ['forty emphasis characters', '*'.repeat(40)],
    ['forty invisible format characters', '\u200B'.repeat(40)],
    ['three raw formatting words', '**** **** ****'],
    ['long empty Markdown label', `[](https://x.invalid/${'q'.repeat(40)})`],
  ]) {
    const judged = quoted(`No literal passage. [quote: ${raw}]`);
    assert.equal(judged.find((f) => f.rule === 'quote-not-found')?.severity, 'fail', `${name}: ${JSON.stringify(judged)}`);
    assert.equal(judged.find((f) => f.rule === 'quote-too-short'), undefined,
      `${name}: the raw floors are unchanged`);
    assert.ok(!judged.some((f) => f.severity === 'pass' && /quote.*found/.test(f.detail)),
      `${name}: the PASS message must not claim a quote was found`);
  }
  const short = quoted('Below both raw floors. [quote: ***]');
  assert.equal(short.find((f) => f.rule === 'quote-too-short')?.severity, 'warn');
  assert.equal(short.find((f) => f.rule === 'quote-not-found'), undefined,
    'the existing short-quote warning still stops the matching path');
  const token = 'x'.repeat(40);
  assert.deepEqual(quotedToken(token, `Real token at the raw floor. [quote: ${token}]`)
    .filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found'), [],
    'a found forty-character token keeps its existing exemption');
});

// Rank 4 of the 2026-10-03 gap audit (restated as rank 4 of the 2026-10-04 gap audit): the
// marker regex read ONE level of brackets, so a passage holding a Markdown link whose own text
// held brackets was not read as a marker at all - and a quote the gate cannot read is a quote it
// does not check. A scanner that counts brackets has no depth limit.
test('a quote may hold brackets more than one level deep, and is actually checked', () => {
  const deep = 'see [the docs](https://x.invalid/a) and [the list [1]] here';
  assert.deepEqual(quoteAnchors(`[quote: ${deep}]`).map((q) => q.quote), [deep]);
  assert.equal(anchorFound(quoteAnchors(`[quote: ${deep}]`)[0].fragments, `We ${deep} today.`), true);
  assert.deepEqual(quoteAnchors('[quote: a [b [c] d] e] and [quote: x]').map((q) => q.quote), ['a [b [c] d] e', 'x']);
});

// Rank 4: a quote's "fragments may be arbitrarily far apart", so `[quote: free ... requests ...
// credits]` anchored three scattered words and passed as verified. An ellipsis stands for text
// left out of ONE passage, not for a jump across the page.
test('an ellipsis does not bridge a page: the fragments must lie in one passage', () => {
  const page = `The free plan allows 10 requests. ${'x'.repeat(4000)} A note about credits.`;
  assert.equal(anchorFound(quoteAnchors('[quote: The free plan ... A note about credits]')[0].fragments, page), false,
    'an ellipsis bridged 4000 characters');
  const passage = 'The free plan allows 10 requests per minute, and the paid plan grants credits.';
  assert.equal(anchorFound(quoteAnchors('[quote: The free plan allows ... grants credits]')[0].fragments, passage), true,
    'fragments within one passage still anchor');
  // A word earlier in the page, out of context, must not hide the passage the quote meant.
  const twice = `The free plan starts at $0. ${'y'.repeat(1000)} The free plan grants credits.`;
  assert.equal(anchorFound(quoteAnchors('[quote: The free plan ... grants credits]')[0].fragments, twice), true,
    'the placement is searched, not the first occurrence only');
});

// F04 (independent audit 2026-11-04): the placement was searched by recursion over every chain of
// occurrences, so a quote repeating one phrase over a page that repeats it, ending in a fragment
// the page lacks, tried every chain before failing - time exponential in the fragment count:
// twenty copies of `alpha beta gamma` over 680 characters did not finish in 3 s. Run in a child
// process with a timeout, so a regression fails here instead of holding the suite: half the test's
// own watchdog (CHILD_TIMEOUT), so the one setting that bounds a hang (FETCHPROOF_TEST_TIMEOUT) bounds
// this one, where a fixed 10 s was an absolute bound of its own (independent audit 2026-11-04, FP-042
// (C-6)). The search is driven past the fragment cap on purpose (`maxFragments: Infinity`, ADR-0217):
// this pins the search itself, which the cap bounds but does not replace.
test('a quote of repeated fragments is judged in bounded time, whether it is found or not', () => {
  const script = [
    `const { anchorFound, quoteAnchors } = await import(${JSON.stringify(new URL('../lib/quotes.mjs', import.meta.url).href)});`,
    "const verdict = (n, tail) => anchorFound(quoteAnchors('[quote: ' + Array(n).fill('alpha beta gamma').concat(tail).join(' ... ') + ']')[0].fragments, 'alpha beta gamma '.repeat(2 * n), { maxFragments: Infinity });",
    "console.log(JSON.stringify([verdict(20, ['absent final fragment']), verdict(20, []), verdict(400, ['absent final fragment']), verdict(400, [])]));",
  ].join(' ');
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: CHILD_TIMEOUT, windowsHide: true });
  assert.equal(run.error?.code, undefined, `the search did not finish within ${CHILD_TIMEOUT / 1000} s`);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [false, true, false, true], 'twenty and four hundred fragments, without and with the page holding them all');
});

// Found 2026-11-06 (review of #442): the set pass read every occurrence of every fragment, so a
// found quote of a thousand one-word fragments over 200 KB took 3.6 s where the recursion took
// 40 ms, and with a final fragment the page lacks, 3.1 s. The leftmost chain decides both; the
// set pass still decides a chain that goes past the bound, reached or not. Past the fragment cap
// on purpose, as above (ADR-0217).
//
// Its bounds were absolute - each search under 2 s, the child killed at 10 s - the flake class of
// independent audit 2026-11-04, FP-042 (C-6), found while fixing the review's finding 2. The search
// is timed against itself now (equalWork): a thousand fragments over 200 KB against eight searches
// of 125 over 25 KB, which take about as long when the search is linear in the page and an eighth
// as long when it reads every occurrence of every fragment. In a child still, given half the test's
// watchdog (CHILD_TIMEOUT), because a search gone superlinear is synchronous and no watchdog reaches
// it. A reading over the bound is measured again `apartMs` later, and the child times two searches:
// each wait is at most a sixth of the child's bound - the default 5 s under the default watchdog - so
// linear code that read over the bound once still answers in time under a short watchdog, where one
// wait of 5 s filled the 5 s a watchdog of 10 s leaves the child (the fresh-eyes review of the
// test-runner fixes, 2026-11-09, finding 2).
test('a quote of a thousand fragments over a 200 KB page is judged in time in proportion to the page, found or not', () => {
  const apartMs = Math.min(5_000, Math.floor(CHILD_TIMEOUT / 6));
  const script = [
    `const { anchorFound } = await import(${JSON.stringify(new URL('../lib/quotes.mjs', import.meta.url).href)});`,
    `const { equalWork } = await import(${JSON.stringify(new URL('./harness.mjs', import.meta.url).href)});`,
    "const head = (k) => ['alpha beta gamma delta', ...Array(k).fill('a')];",
    "const page = (k) => 'alpha beta gamma delta ' + 'a '.repeat(100 * k);",
    `const timed = (tail) => equalWork((k) => [[...head(k), ...tail], page(k)], ([fragments, body]) => anchorFound(fragments, body, { maxFragments: Infinity }), { size: 1000, apartMs: ${apartMs} });`,
    "const far = (z) => 'alpha beta gamma delta ' + 'a '.repeat(2000) + 'z'.repeat(z) + ' omega';",
    "const slid = (z) => anchorFound([...head(400), 'omega'], far(z), { maxFragments: Infinity });",
    "console.log(JSON.stringify([timed([]), timed(['zzz']), slid(250), slid(400)]));",
  ].join(' ');
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: CHILD_TIMEOUT, windowsHide: true });
  assert.equal(run.error?.code, undefined, `the search did not finish within ${CHILD_TIMEOUT / 1000} s`);
  assert.equal(run.status, 0, run.stderr);
  const [found, missing, reached, unreached] = JSON.parse(run.stdout.trim().split(/\r?\n/).pop());
  assert.deepEqual([found.result, missing.result], [true, false], 'the page holds the quote; then it lacks the final fragment');
  assert.deepEqual([reached, unreached], [true, false], 'the last fragment 252 compared characters on, then 402: the chain must slide');
  assert.equal(found.superlinear, null, `found: ${found.superlinear}`);
  assert.equal(missing.superlinear, null, `not found: ${missing.superlinear}`);
});

// `indexOf` takes a fragment of more than 250 characters over a page that repeats itself the product of their lengths, so such a one is
// placed by a search of the kit's own (ADR-0217, amended 2026-12-26). finding.test holds the time it takes.
test('a fragment of any length is placed wherever a plain search finds it, in whole words, and nowhere else', () => {
  let many = 0;
  for (const unit of ['a', 'ab', 'aab', 'aba', 'abaab', 'aabaaab']) {
    for (const text of [unit.repeat(60), `b${unit.repeat(9)}c${unit.repeat(30)}`, `${unit.repeat(20)}${unit.slice(1)}${unit.repeat(20)}`]) {
      for (const from of [0, 1, 2, 5, unit.length * 9]) {
        for (const length of [1, 2, 3, 7, 20, 41, 100]) {
          const part = text.slice(from, from + length);
          const want = [];
          for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) want.push(at);
          assert.deepEqual([...quotes.placesOf(text, part)], want, JSON.stringify([text, part]));
          if (want.length > 1) many += 1;
        }
      }
    }
  }
  assert.ok(many > 300, `only ${many} parts stood in a text more than once`);

  const row = 'ten requests a minute for each key ';
  const long = row.repeat(9).trim();
  const page = `${row.repeat(30)}and then no more, ${long}s`;
  const placed = (fragments, body, options) => anchorFound(fragments, body, options);
  assert.ok(long.length > 250, 'the premise: a fragment V8 would search for by its last 250 characters alone');
  assert.equal(placed([long], page), true);
  assert.equal(placed([long.replace('ten', 'six')], page), false, 'a first word the page lacks');
  assert.equal(placed([`${long} and then`, 'no more', long], page), false, 'its last place there ends inside a word');
  assert.equal(placed([`${long} and then`, 'no more', long], page, { whole: false }), true);
  assert.equal(placed([`${long} and then`, long], `${page} ${'x '.repeat(200)}${long}`), false, 'the next place in whole words is a page away');
  assert.equal(placed([long, 'and then no more'], page), true, 'the first place is too far off, and a later one is not');
});

// Review of #442, finding 2 - ADR-0202's trigger, taken by ADR-0217: the search can cost one read of
// every occurrence per fragment, so a crafted quote of a thousand fragments whose leftmost chain
// goes past the bound took about 2 s over a 200 KB capture, and the cost grows as fragments times
// occurrences. A quote may hold 32 fragments. With more, the matcher does no work at all - proven
// by counting what it reads, not by a clock: the fragment list counts each fragment taken from it,
// and the body each time it is read.
test('a quote of more than 32 fragments is placed nowhere, and the matcher reads none of it and not the body', async () => {
  const words = Array.from({ length: 33 }, (_, i) => `word${String(i).padStart(2, '0')}`);
  const page = `On this page: ${words.join(' ')}, and nothing more.`;
  const counted = (fragments) => {
    const seen = { fragments: 0, body: 0 };
    const list = new Proxy(fragments, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) seen.fragments += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    return { seen, fragments: list, body: { toString() { seen.body += 1; return page; } } };
  };
  const at = counted(words.slice(0, 32));
  assert.equal(anchorFound(at.fragments, at.body), true, 'thirty-two fragments are compared, and found');
  assert.ok(at.seen.fragments >= 32 && at.seen.body >= 1, `at the cap the matcher reads the quote and the page: ${JSON.stringify(at.seen)}`);
  const over = counted(words);
  assert.equal(anchorFound(over.fragments, over.body), false, 'thirty-three are placed nowhere, though the page holds them all');
  assert.deepEqual(over.seen, { fragments: 0, body: 0 }, 'past the cap the matcher examines no fragment and never reads the page');
  assert.equal(anchorFound(words, page, { maxFragments: Infinity }), true, 'lifted, the same quote is found: the cap alone refuses it');

  // Counted as written: a fragment that compares as nothing is still a fragment of the quote.
  const { MAX_QUOTE_FRAGMENTS, quoteTooManyFragments } = await import('../lib/quotes.mjs');
  assert.equal(MAX_QUOTE_FRAGMENTS, 32, 'a quote may hold 32 fragments (ADR-0217)');
  assert.equal(quoteTooManyFragments(quoteAnchors(`[quote: ${words.slice(0, 32).join(' ... ')}]`)[0]), false);
  assert.equal(quoteTooManyFragments(quoteAnchors(`[quote: ${words.join(' ... ')}]`)[0]), true);
  assert.equal(quoteTooManyFragments(quoteAnchors(`[quote: ${[...words.slice(0, 32), '***'].join(' ... ')}]`)[0]), true,
    'thirty-two words and a formatting-only fragment are thirty-three');
});

/**
 * A quote of `n` fragments the passing project's capture holds in order, close together: its
 * sentence's opening, then its credits and its plan in turn.
 */
function fragmentedQuote(n) {
  return ['The free plan allows 10 requests per minute',
    ...Array.from({ length: n - 1 }, (_, i) => (i % 2 ? 'The free plan' : '1,000 credits'))].join(' ... ');
}

// The same finding at the gate (ADR-0217): `citations` refuses a quote of more than 32 fragments by
// name before anything else is asked of it, the short-quote floor included, and never compares it,
// so it blocks under every policy, as a marker the gate cannot read does. One of 32 is compared.
test('a quote of more than 32 fragments is refused by name and blocks the gate; one of 32 is compared', () => {
  const at = quoted(`Free tier limits. [quote: ${fragmentedQuote(32)}]`);
  assert.ok(!at.some((f) => f.severity !== 'pass'), `32 fragments, every one in the capture: ${JSON.stringify(at)}`);
  assert.ok(at.some((f) => /1 quote found/.test(f.detail)), 'compared, and found');

  const over = quoted(`Free tier limits. [quote: ${fragmentedQuote(33)}]`);
  assert.deepEqual(over.filter((f) => f.severity !== 'pass').map((f) => `${f.severity} ${f.rule}`), ['fail quote-too-many-fragments'],
    `refused, and not reported as not found, for it was never compared: ${JSON.stringify(over)}`);
  assert.equal(over.find((f) => f.rule === 'quote-too-many-fragments').detail,
    'E-01 quotes "The free plan allows 10 requests per min..." in 33 fragments, split on its ellipses - a quote may hold at most 32, '
    + 'and one with more is not compared with its capture; quote fewer pieces of the passage, or split it into several [quote: ...] '
    + 'markers of at most 32 fragments each');

  const short = quoted(`Free tier limits. [quote: ${Array(33).fill('free').join(' ... ')}]`);
  assert.deepEqual(short.filter((f) => f.severity !== 'pass').map((f) => `${f.severity} ${f.rule}`), ['fail quote-too-many-fragments'],
    'asked before the short-quote floor: thirty-three one-word fragments are refused, not warned and skipped');

  const gate = gated(`Free tier limits. [quote: ${fragmentedQuote(33)}]`);
  assert.equal(gate.pass, false, 'the gate blocks on it');
  assert.deepEqual(gate.failures, ['quote-too-many-fragments'], 'and on nothing else');
});

// Found 2026-11-08 while capping a quote's fragments (ADR-0217): the marker scan looked for each
// opener's closing bracket from that opener on, to the end of the cell when none came, and tested
// each attempt against every span, so a cell of unclosed `[quote:` openers cost time quadratic in
// their number - 8000 in an 80 KB cell took 3.0 s in quoteAnchors and 7.5 s in
// unreadableQuoteMarkers, which citations and measure both run on every row. One pass with a stack
// finds every closing bracket now, and the spans are walked once. Counted, not timed: `work` counts
// the characters the bracket pass reads and the spans walked. The scan before had no count to give.
test('a cell of unclosed quote openers is read in one pass, however many it holds', () => {
  for (const n of [10, 4000]) {
    const cell = `Claim. ${'[quote: x '.repeat(n)}`;
    const work = { characters: 0, spans: 0 };
    assert.deepEqual(quoteAnchors(cell, { work }), [], `${n} openers, none closed`);
    assert.equal(unreadableQuoteMarkers(cell, { work }).length, n, `${n} openers the gate cannot read`);
    assert.deepEqual(work, { characters: 2 * cell.length, spans: 0 }, `${n} openers: each scan reads the cell once`);
  }
  const mixed = `${'[quote: the free plan] '.repeat(500)}${'[quote the paid plan] '.repeat(500)}`;
  const work = { characters: 0, spans: 0 };
  assert.equal(quoteAnchors(mixed, { work }).length, 500);
  assert.equal(unreadableQuoteMarkers(mixed, { work }).length, 500);
  assert.deepEqual(work, { characters: 2 * mixed.length, spans: 500 }, 'five hundred markers, each walked past once, not once an attempt');
  // What reading on from each opener found, the one pass finds: these are adc6421's answers.
  for (const [cell, quotes, attempts] of [
    ['x [quote: a [quote: b] c', ['b'], ['[quote: a [quote: b] c']],
    ['] [quote: one] [ [quote: two', ['one'], ['[quote: two']],
    ['[x [quote: inside] y] [quote: after]', ['inside', 'after'], []],
    ['[Quote of the day](https://x.invalid/q) `[quote x` https://x.invalid/?q=[quote [quote: real [nested] one] [quote', ['real [nested] one'], ['[quote']],
  ]) {
    assert.deepEqual(quoteAnchors(cell).map((a) => a.quote), quotes, cell);
    assert.deepEqual(unreadableQuoteMarkers(cell).map((a) => a.text), attempts, cell);
  }
});

/** How many times `run` normalizes each of `texts` with NFKC, as the quote comparison does: counted, not timed. */
function normalizationsOf(texts, run) {
  const seen = texts.map(() => 0);
  const normalize = String.prototype.normalize;
  String.prototype.normalize = function counted(form) {
    if (form === 'NFKC') {
      const at = texts.indexOf(String(this));
      if (at >= 0) seen[at] += 1;
    }
    return normalize.call(this, form);
  };
  try { run(); } finally { String.prototype.normalize = normalize; }
  return seen;
}

/** The passing project, E-01's Finding carrying `quotes`, and E-02 a copy of E-01 naming the same capture. */
function twoRowsOneCapture(quotes) {
  const dir = makePassingProject();
  const cell = `Free tier limits. ${quotes.map((q) => `[quote: ${q}]`).join(' ')}`;
  corrupt(dir, PATHS.evidence, (t) => {
    const lines = t.split('\n');
    const at = lines.findIndex((l) => l.startsWith('| E-01 |'));
    lines[at] = lines[at].replace('| The free plan allows 10 requests per minute and includes 1,000 credits. |', `| ${cell} |`);
    lines.splice(at + 1, 0, lines[at].replace('| E-01 |', '| E-02 |'));
    return lines.join('\n');
  });
  return dir;
}

// Found 2026-11-08 while capping a quote's fragments (ADR-0217): anchorFound normalized the capture
// it was given for every quote - 0.1 to 0.5 s a quote for a 2 MB capture on the operator's PC, 9.1 s
// for a row of a hundred - so a Finding of some hundreds over one large capture could hold the gate
// past the hook's watchdog, with no ellipsis at all. citations now reads and normalizes each
// capture once, however many quotes and rows compare with it. Counted, not timed: the capture's
// normalizations, as String.prototype.normalize sees them.
test('the citations check normalizes each capture once, however many quotes and rows compare with it', () => {
  const dir = twoRowsOneCapture(['The free plan allows 10 requests', 'allows 10 requests per minute', 'includes 1,000 credits']);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.evidence.map((r) => r.raw), [corpus.evidence[0].raw, corpus.evidence[0].raw], 'two rows naming one capture');
  const body = parseCapture(readText(resolve(dir, corpus.evidence[0].raw))).body;
  let judged;
  const [count] = normalizationsOf([body], () => { judged = runCheck('citations', corpus); });
  assert.ok(judged.some((f) => f.severity === 'pass' && /6 quotes found/.test(f.detail)), JSON.stringify(judged));
  assert.equal(count, 1, 'six quotes in two rows over one capture: it is normalized once, not once a quote');
});

// Kept from the search it replaces: a middle fragment's first occurrence may leave the next out of
// reach while a later one, still within the bound, reaches it - a placement is tried at each
// occurrence of every fragment, not only of the first (ADR-0162).
test('a middle fragment is placed at whichever occurrence lets the next one follow', () => {
  const body = `alpha beta ${'x'.repeat(250)} beta ${'y'.repeat(100)} gamma`;
  assert.equal(anchorFound(['alpha', 'beta', 'gamma'], body), true, 'the second beta, 257 characters on, reaches gamma');
  const far = `alpha beta ${'x'.repeat(350)} beta ${'y'.repeat(100)} gamma`;
  assert.equal(anchorFound(['alpha', 'beta', 'gamma'], far), false, 'a second beta past the bound is no placement');
});

// Rank 4: the length floor was measured over the JOINED fragments, so three one-word fragments
// read as three "words" and cleared a floor none of them reaches alone. Measured per fragment,
// only a quote whose every fragment is weak is short.
test('the short-quote floor is measured over each fragment, not the joined text', () => {
  const scattered = quoted('Pricing tiers. [quote: free ... requests ... credits]');
  assert.equal(scattered.find((f) => f.rule === 'quote-too-short')?.severity, 'warn', JSON.stringify(scattered));
  const mixed = quoted('Pricing tiers. [quote: free ... includes 1,000 credits]');
  assert.equal(mixed.find((f) => f.rule === 'quote-too-short'), undefined, JSON.stringify(mixed));
  assert.equal(mixed.find((f) => f.rule === 'quote-not-found'), undefined, JSON.stringify(mixed));
});

// Review of the 2026-10-19 sweep: Japanese and Chinese put no space between their words, so
// under the per-fragment floor each fragment of an elided quote was one "word" under 40
// characters. Two full sentences joined by an ellipsis warned quote-too-short and were never
// compared with the capture, so an invented figure in them passed. A character of such a
// script weighs a third of a word, as in similarity.mjs (ADR-0176).
test('an elided quote in a script without word spaces is checked, and a short one still warns', () => {
  const page = '無料プランでは一分あたり六十回までリクエストできます。上限を超えるとサービスはエラー429を返します。';
  const real = '[quote: 無料プランでは一分あたり六十回までリクエストできます ... 上限を超えるとサービスはエラー429を返します]';
  const rules = (judged) => judged.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found');
  assert.deepEqual(rules(quotedToken(page, `Rate limit. ${real}`)), [], 'two real sentences, elided, are a quote found');
  const invented = quotedToken(page, `Rate limit. ${real.replace('六十', '六百')}`);
  assert.equal(invented.find((f) => f.rule === 'quote-too-short'), undefined, JSON.stringify(invented));
  assert.equal(invented.find((f) => f.rule === 'quote-not-found')?.severity, 'fail', JSON.stringify(invented));

  const short = quotedToken(page, 'Rate limit. [quote: 無料プラン ... エラー429]');
  assert.equal(short.find((f) => f.rule === 'quote-too-short')?.severity, 'warn', JSON.stringify(short));
  // Nine characters are three words; eight are not. A Thai consonant keeps its marks.
  assert.equal(quoteTooShort(quoteAnchors('[quote: 一分あたり六十回ま ... 上限]')[0]), false);
  assert.equal(quoteTooShort(quoteAnchors('[quote: 一分あたり六十回 ... 上限]')[0]), true);
  assert.equal(quoteTooShort(quoteAnchors('[quote: Vim は、このチュー]')[0]), false, 'one word and seven characters are a mix');
  assert.equal(quoteTooShort(quoteAnchors('[quote: ที่นี่ที่นี่]')[0]), true, 'four letters with their marks are four characters, not twelve code points');
  // A quote in no such script weighs what it did: two words stay short, three do not.
  assert.equal(quoteTooShort(quoteAnchors('[quote: free plan]')[0]), true);
  assert.equal(quoteTooShort(quoteAnchors('[quote: the free plan]')[0]), false);
});

// Second review of the 2026-10-19 sweep, F1: the weight above made a spaced Chinese or Japanese
// fragment lighter than its spaces said. `每月 20 美元` is three whitespace words, so it was
// checked; weighed, it is one word and four characters, under the floor, so it warned
// quote-too-short and was never compared with the capture - an altered figure passed with a
// warning. A fragment is short only when it is short by both counts.
test('a spaced fragment of three words in a script without word spaces is still checked', () => {
  for (const quote of ['每月 20 美元', '月額 1,980 円', 'API 料金 limits']) {
    assert.equal(quoteTooShort(quoteAnchors(`[quote: ${quote}]`)[0]), false, `${quote}: three words on spaces are not short`);
  }
  assert.equal(quoteTooShort(quoteAnchors('[quote: 每月 美元]')[0]), true, 'short by both counts stays short');

  const page = '专业版每月 20 美元，包含 10,000 次请求。';
  const rules = (judged) => judged.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found');
  assert.deepEqual(rules(quotedToken(page, 'Pro price. [quote: 每月 20 美元]')), [], 'the real figure is a quote found');
  const altered = quotedToken(page, 'Pro price. [quote: 每月 25 美元]');
  assert.equal(altered.find((f) => f.rule === 'quote-too-short'), undefined, JSON.stringify(altered));
  assert.equal(altered.find((f) => f.rule === 'quote-not-found')?.severity, 'fail', JSON.stringify(altered));
});

// ADR-0191 (2026-10-25, plan section 5.1): the floor was measured on the RAW fragment, while
// anchorFound compares the normalized one. `[Free plan](https://...#free-plan-details)` is 65 raw
// characters, so it was not short, and it anchored `free plan`, which occurs on every pricing
// page; zero-width spaces padded `**Free** plan` past the floor the same way, and so did a
// formatting-only fragment beside a two-word one. The floor now reads the text the matcher reads.
test('the short-quote floor is measured on the compared text, not the raw marker', () => {
  const link = '[Free plan](https://vendor.example.com/pricing#free-plan-details)';
  const padded = `**Free**${'\u200B'.repeat(35)} plan`;
  for (const [name, quote] of [
    ['a Markdown link whose URL is long', link],
    ['emphasis padded with zero-width spaces', padded],
    ['a formatting-only fragment beside two words', `${'*'.repeat(40)} ... free plan`],
    ['an invisible fragment beside two words', `${'\u200B'.repeat(40)} ... free plan`],
    ['plain two words', 'Free plan'],
  ]) {
    assert.ok(quote.length >= MIN_QUOTE_CHARS || name === 'plain two words', `${name}: the case clears the raw floor`);
    assert.equal(quoteTooShort(quoteAnchors(`[quote: ${quote}]`)[0]), true, `${name}: anchors only "free plan"`);
    const judged = quoted(`Free tier. [quote: ${quote}]`);
    assert.equal(judged.find((f) => f.rule === 'quote-too-short')?.severity, 'warn', `${name}: ${JSON.stringify(judged)}`);
    assert.equal(judged.find((f) => f.rule === 'quote-not-found'), undefined, `${name}: found in the capture, so a warning only`);
  }
  // A raw length made of characters the comparison drops does not count either.
  assert.equal(quoteTooShort(quoteAnchors(`[quote: ${'x'.repeat(MIN_QUOTE_CHARS - 1)}__]`)[0]), true);

  // ADR-0126's case keeps its exemption: a long token of one word is as specific as a sentence.
  const manifest = `"dependencies":{"yaml":"^2.9.0","commander":"^14.0.20","firecrawl":"^4.40.0","undici":"^7.16.0","semver":"^7.7.3","zod":"^4.1.12"}`;
  assert.equal(manifest.length, 130);
  assert.equal(quoteTooShort(quoteAnchors(`[quote: ${manifest}]`)[0]), false);
  assert.deepEqual(quotedToken(manifest, `Pinned deps. [quote: ${manifest}]`)
    .filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found'), [], 'the 130-character token is checked and found');
});

// ADR-0191's one branch: an anchor with NO compared text is measured raw, exactly as before it,
// so the four long formatting-only quotes (2026-10-08) keep their quote-not-found failure with no
// warning beside it, and `***` keeps its warning: their result does not move at all (D-d).
test('a quote with no compared text keeps the raw measure, so its result does not move', () => {
  for (const [raw, short] of [
    ['*'.repeat(40), false],
    ['\u200B'.repeat(40), false],
    ['**** **** ****', false],
    [`[](https://x.invalid/${'q'.repeat(40)})`, false],
    ['***', true],
    ['\u200B\u200B', true],
    ['** ... __', true],
  ]) {
    const [anchor] = quoteAnchors(`[quote: ${raw}]`);
    assert.equal(anchor.fragments.map(normalizeForMatch).join(''), '', `${JSON.stringify(raw)} has no compared text`);
    assert.equal(quoteTooShort(anchor), short, `${JSON.stringify(raw)}: short only as it was on raw text`);
  }
});

/** The whole gate (every check, through runPreflight) on the passing project with one Finding replaced. */
function gated(finding) {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (t) => t.replace(
    '| The free plan allows 10 requests per minute and includes 1,000 credits. |', `| ${finding} |`));
  const verdict = runPreflight(dir, { env: {} });
  const quoteRules = verdict.findings.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found')
    .map((f) => `${f.severity} ${f.rule}`).sort();
  return { pass: verdict.pass, quoteRules, failures: verdict.failures.map((f) => f.rule) };
}

// Review of ADR-0191 (2026-10-25, U1 review F1; run decision D-l): the floor moved to the compared
// text, but the check still stopped at the short warning, so a quote long on its raw fragments
// and short on the compared ones was no longer compared at all. `[Enterprise plan](https://...)`
// with no "enterprise plan" in the capture failed quote-not-found before ADR-0191 and passed the
// gate with a warning after it: a gate failure removed by a change classed as a bug fix in the
// strict direction. Such a quote now warns AND is compared. Only a quote that was short on its
// raw fragments too - short before ADR-0191 - is left uncompared, as ADR-0087 always did.
test('a quote short only on its compared text still warns and is still compared: an invented one fails the gate', () => {
  for (const [name, quote] of [
    ['a Markdown link whose URL is long', '[Enterprise plan](https://vendor.example.com/pricing#enterprise-plan-details)'],
    ['emphasis padded with zero-width spaces', `**Enterprise**${'\u200b'.repeat(35)} plan`],
    ['a formatting-only fragment beside two words', `${'*'.repeat(40)} ... enterprise plan`],
  ]) {
    assert.ok(quote.length >= MIN_QUOTE_CHARS, `${name}: the case clears the raw floor, so it was compared before ADR-0191`);
    assert.equal(quoteTooShort(quoteAnchors(`[quote: ${quote}]`)[0]), true, `${name}: short on the compared text`);
    const invented = gated(`Enterprise tier exists. [quote: ${quote}]`);
    assert.deepEqual(invented.quoteRules, ['fail quote-not-found', 'warn quote-too-short'], `${name}: ${JSON.stringify(invented)}`);
    assert.equal(invented.pass, false, `${name}: the invented quote blocks the gate, as it did before ADR-0191`);
    assert.deepEqual(invented.failures, ['quote-not-found'], `${name}: and nothing else does`);

    const real = gated(`Free tier exists. [quote: ${quote.replace('Enterprise', 'Free').replace('enterprise', 'free')}]`);
    assert.deepEqual(real.quoteRules, ['warn quote-too-short'], `${name}, found in the capture: ${JSON.stringify(real)}`);
    assert.equal(real.pass, true, `${name}, found in the capture: a warning only`);
  }
  // Short on the raw text as well: ADR-0087's behaviour, unchanged - warned, never compared.
  const plain = gated('Enterprise tier exists. [quote: enterprise plan]');
  assert.deepEqual(plain.quoteRules, ['warn quote-too-short'], JSON.stringify(plain));
  assert.equal(plain.pass, true, 'a quote short on its raw text is still not compared');
});

// U1 review F3 (2026-10-25): the compared text is not always the shorter one. NFKC and case
// folding can lengthen a fragment - `㍿` is one character and folds to `株式会社` - so a quote
// that was short on its raw text (and so warned and was never compared) is not short on the
// compared text, and is now compared: an invented one fails. The strict direction, on contrived
// input; no quote in the 44 committed corpora moves this way.
test('a quote short on its raw text but long once folded is compared, and fails when invented', () => {
  const quote = '㍿㍿㍿';
  assert.ok(quote.length < MIN_QUOTE_CHARS && !/\s/.test(quote), 'one raw word of three characters: short before ADR-0191');
  assert.equal(normalizeForMatch(quote), '株式会社株式会社株式会社');
  assert.equal(quoteTooShort(quoteAnchors(`[quote: ${quote}]`)[0]), false, 'twelve Han characters are four words by weight');
  const invented = gated(`Company form. [quote: ${quote}]`);
  assert.deepEqual(invented.quoteRules, ['fail quote-not-found'], JSON.stringify(invented));
  assert.equal(invented.pass, false);
});

// The pre-mortem of ADR-0191: NFKC folds full-width forms and the half-width katakana before the
// weight is taken. A full-width figure is not a character of an unspaced script on either side,
// so the CJK verdicts of ADR-0176 and F1 hold when the figure is written full-width.
test('full-width forms fold without moving a script-without-spaces verdict', () => {
  assert.equal(quoteTooShort(quoteAnchors('[quote: 月額 １，９８０ 円]')[0]), false, 'three words on spaces, as `月額 1,980 円`');
  assert.equal(quoteTooShort(quoteAnchors('[quote: 月額１，９８０円]')[0]), true, 'one figure and three characters, as `月額1,980円`');
  assert.equal(quoteTooShort(quoteAnchors('[quote: 一分あたり六十回ま ... 上限]')[0]), false);
  assert.equal(quoteTooShort(quoteAnchors('[quote: 一分あたり六十回 ... 上限]')[0]), true);
});

// ADR-0192 (2026-10-25, plan section 5.3): the two transports space punctuation beside an inline
// tag differently. The keyless converter writes a space on both sides of every tag it strips
// (`<span>`, `<sup>`, a Sphinx code token), so a mark right after one is spaced; Firecrawl writes
// none before a closing mark, and one after `(` or `[` when a link or emphasis follows. A quote
// copied from one transport's capture was quote-not-found against the other's capture of the
// same page. Each case below is a short synthetic string in the shape the research measured
// (docs/decisions/2026-10-25-punctuation-spacing, E-01/E-02 keyless against E-08/E-09
// Firecrawl), with only the one mark's spacing differing. Guard: the mark is in the rule's set
// in `normalizeForMatch`; take it out of the set and its case is not found.
const SPACED_MARKS = [
  // [mark, keyless shape, Firecrawl shape, where the shape was measured]
  ['.', 'archived on 3 May 2024 . Retrieved 9 June 2024 .', 'archived on 3 May 2024. Retrieved 9 June 2024.', 'E-02/E-09 citation dates'],
  [',', 'as in *alpha* , *beta* and gamma', 'as in _alpha_, _beta_ and gamma', 'E-02/E-09 primo, secondo'],
  [';', 'as in *alpha* ; it is similar', 'as in _alpha_; it is similar', 'E-02/E-09 primo, secondo'],
  [':', "if key == 'x' : return none", "if key == 'x': return none", "E-01/E-08 == '-' :"],
  ['!', 'the field {value !r} is shown', 'the field {value!r} is shown', 'E-01/E-08 value !r'],
  ['?', 'the lazy form ` a+ ? ` matches less', 'the lazy form `a+?` matches less', 'E-01/E-08 a Sphinx code span keeps its spaces'],
  ['%', 'a rise of 50 % in one year', 'a rise of 50% in one year', 'E-02/E-09 a no-break-space span Firecrawl drops'],
  [')', '(for example *a rise* ), but often', '(for example _a rise_), but often', 'E-02/E-09 50 %* ),'],
  [']', 'the [optional *pos* ] argument', 'the [optional _pos_] argument', 'E-01/E-08 a signature built of em and span'],
  ['}', 'on line {lineno } of the file', 'on line {lineno} of the file', 'E-01/E-08 { line_num }'],
  ['(', 'spoken in the north ([Sonora](../s) and the coast)', 'spoken in the north ( [Sonora](https://x.invalid/s) and the coast)', 'E-01/E-09 Firecrawl spaces ( before a link'],
  ['[', 'the optional [ *pos*] argument', 'the optional [_pos_] argument', 'E-01 [ , * pos'],
  ['{', 'formatted as { value} in the log', 'formatted as {value} in the log', 'E-01/E-08 { value !r}'],
];

for (const [mark, keyless, firecrawl, measured] of SPACED_MARKS) {
  test(`ADR-0192: a quote matches across the transports' spacing at \`${mark}\` (${measured})`, () => {
    assert.notEqual(keyless, firecrawl, 'the two shapes differ in the raw text');
    assert.equal(anchorFound([keyless], `Before it. ${firecrawl} After it.`), true,
      `keyless spacing in the quote, Firecrawl spacing in the capture, at ${mark}`);
    assert.equal(anchorFound([firecrawl], `Before it. ${keyless} After it.`), true,
      `Firecrawl spacing in the quote, keyless spacing in the capture, at ${mark}`);
    assert.equal(normalizeForMatch(keyless), normalizeForMatch(firecrawl), `one compared text at ${mark}`);
  });
}

// The plan's own pins (section 5.3): the rule removes whitespace only BEFORE a closing mark and
// only AFTER an opening one, never after a closing mark, so a space after a point or a comma
// still separates two numbers. Guard: no space after a closing mark is removed; add that
// removal to the rule and the two pairs with a space after the mark merge (`1.5` with `1. 5`,
// `1,5` with `1, 5`). The other two (`15` with `1,5`, `1000` with `1,000`) hold no space at all:
// they pin that the rule removes no character but whitespace - the comma deletion of ADR-0192's
// rejected alternatives would merge both (U9 review F6, 2026-10-25).
test("ADR-0192: the spacing rule never joins two numbers - the plan's four pins stay distinct", () => {
  for (const [a, b] of [
    ['the disk holds 1.5 GB of logs', 'the disk holds 1. 5 GB of logs'],
    ['a fee of 15 units per call', 'a fee of 1,5 units per call'],
    ['up to 1000 requests per day', 'up to 1,000 requests per day'],
    ['a fee of 1,5 units per call', 'a fee of 1, 5 units per call'],
  ]) {
    assert.notEqual(normalizeForMatch(a), normalizeForMatch(b), `${a} | ${b}`);
    assert.equal(anchorFound([a], `x ${b} y`), false, `${a} is not found in ${b}`);
    assert.equal(anchorFound([b], `x ${a} y`), false, `${b} is not found in ${a}`);
  }
  // The plan's case: the Firecrawl-shaped and the keyless-shaped capture of one page both
  // match the one quote, and its figure keeps its comma.
  const quote = 'The free tier allows 1,000 requests. Paid plans start at $5 a month.';
  assert.equal(anchorFound([quote], 'Pricing. The free tier allows **1,000** requests. Paid plans start at $5 a month. More.'), true, 'Firecrawl shape');
  assert.equal(anchorFound([quote], 'Pricing. The free tier allows 1,000 requests . Paid plans start at $5 a month . More.'), true, 'keyless shape');
  assert.equal(anchorFound([quote], 'Pricing. The free tier allows 1000 requests . Paid plans start at $5 a month . More.'), false, 'not 1000');
});

// The merges the rule accepts. A space BEFORE a closing mark goes, so a mark that starts a token
// joins the word before it. Across the repository's 430 captures no number is written
// `<digit> .<digit>` or `<digit> ,<digit>`; `.claude` paths are the common case (ADR-0192;
// research Decision, "Where the rule would merge text it should not"). Pinned so that narrowing
// the rule is a decision, not an accident. Guard: the removal of whitespace before a closing mark.
test('ADR-0192 KNOWN MERGE: 1 .5 = 1.5, 1 ,5 = 1,5 and at .claude = at.claude', () => {
  for (const [a, b] of [
    ['a ratio of 1 .5 units', 'a ratio of 1.5 units'],
    ['a ratio of 1 ,5 units', 'a ratio of 1,5 units'],
    ['the skills live at .claude/skills now', 'the skills live at.claude/skills now'],
  ]) {
    assert.equal(normalizeForMatch(a), normalizeForMatch(b), `KNOWN MERGE: ${a} | ${b}`);
    assert.equal(anchorFound([b], `x ${a} y`), true, `KNOWN MERGE: ${b} is found in ${a}`);
  }
});

// What the rule must NOT rescue (ADR-0192; research Decision, "What the rule does NOT cover"):
// quote marks are outside the set; the keyless converter's space AFTER `.` in tokenized code
// stays; the space BEFORE `(` stays; whitespace Firecrawl drops where there is no mark stays.
// Each would be a separate, deliberate widening. Guards, one per pair: `'` is in neither set (the
// two gloss pairs each differ on one side of a quote mark only, so each fails if `'` joins the
// closing or the opening set; the measured f-string shape also differs where no rule reaches);
// no space after a closing mark is removed; `(` is only an opening mark; only whitespace beside
// a mark of the set is removed.
test('ADR-0192: the spacing rule does not rescue quote marks, `re . escape`, `search (` or dropped whitespace', () => {
  for (const [keyless, firecrawl, why] of [
    ["a gloss ('an increase ') here", "a gloss ('an increase') here", 'a space before a closing straight quote'],
    ["a gloss (' an increase') here", "a gloss ('an increase') here", 'a space after an opening straight quote'],
    ["raise error ( f ' {value} ' ) here", "raise error(f'{value}') here", 'straight quotes in a tokenized f-string'],
    ['then calls re . escape on the chars', 'then calls re.escape on the chars', 'the space after . in tokenized code'],
    ['returns pattern.search (string) first', 'returns pattern.search(string) first', 'the space before ('],
    ['U+00B6 ¶ PILCROW SIGN is', 'U+00B6¶PILCROW SIGN is', 'whitespace Firecrawl drops beside no mark'],
  ]) {
    assert.equal(anchorFound([keyless], `x ${firecrawl} y`), false, `${why}: not found`);
    assert.equal(anchorFound([firecrawl], `x ${keyless} y`), false, `${why}: not found, reverse`);
  }
});

// The gate's view of plan section 7.5 case 12 ("Firecrawl to keyless, the quote lost only to
// spacing"): a quote copied from a Firecrawl capture is checked against a keyless capture of
// the same page, and the reverse. Before ADR-0192 it was quote-not-found, a failure under every
// policy; now it is found. Guard: the spacing rule in `normalizeForMatch`.
test('ADR-0192: the citations check finds a quote whose capture came through the other transport', () => {
  const firecrawl = 'Retrieved 16 May 2024. The limit is 50% of the quota (per key), as in _alpha_, _beta_; see {value!r}.';
  const keyless = 'Retrieved 16 May 2024 . The limit is 50 % of the quota ( per key ) , as in *alpha* , *beta* ; see {value !r} .';
  for (const [capture, quote, name] of [
    [keyless, firecrawl, 'Firecrawl quote, keyless capture'],
    [firecrawl, keyless, 'keyless quote, Firecrawl capture'],
  ]) {
    const judged = quotedToken(capture, `Quota rule. [quote: ${quote}]`);
    assert.equal(judged.find((f) => f.rule === 'quote-not-found'), undefined, `${name}: ${JSON.stringify(judged)}`);
    assert.ok(judged.some((f) => f.severity === 'pass' && /1 quote/.test(f.detail)), `${name}: counted as found`);
  }
});

// Fable's review, 2026-12-24, F-33 and F-60: what a quote that is not in its page's words is told.
test('citations say of a quote inside a longer word that it is there, and fail one the page strikes through by a rule of its own', () => {
  const said = 'Large operators must comply from 30 December 2025.';
  const page = `## Application\n\n~~${said}~~ (postponed)\n\nLarge operators must comply from 30 December 2026, which is unavoidable.\n`;
  const rules = (body, quote) => quotedToken(body, `A date. [quote: ${quote}]`).filter((f) => f.severity === 'fail');
  const [cut] = rules(page, 'which is un ... avoidable');
  assert.equal(cut?.rule, 'quote-not-found');
  assert.match(cut.detail, /which is only inside a longer word or number in research\/raw\/.* - copy the passage from the capture/);
  for (const quote of [said, 'operators must comply ... December 2025.', 'comply from 30 December 2025']) {
    const [struck, ...more] = rules(page, quote);
    assert.deepEqual([struck?.rule, more.length], ['quote-struck-through', 0], quote);
    assert.match(struck.detail, /which is only in struck-through text in research\/raw\/.* - the page took those words back/);
  }
  for (const [name, body, quote] of [
    ['the mark copied', page, `~~${said}~~ (postponed)`], ['the words stand elsewhere too', `${page}\n${said}\n`, said], ['what the page says now', page, 'comply from 30 December 2026'],
    ['words between two struck spans', `~~Old.~~ ${said} ~~Older.~~\n`, said], ['a mark left open in another paragraph', `about ~~5 of them\n\n${said}\n\nand 6~~ more\n`, said],
    ['ranges and an about', `10~20 of them, ~5 in all. ${said} And 30~40.\n`, said], ['a fence of tildes', `~~~\n${said}\n~~~\n`, said],
  ]) assert.deepEqual(rules(body, quote), [], name);
});

// The floor reads the ruled text (ADR-0192 decision 1, ADR-0191). `quoteTooShort` measures
// `normalizeForMatch(f)`, the text `anchorFound` looks for, so the spacing rule moves the floor:
// `free ( plan )` is four words on spaces before the rule and `free (plan)`, two words and 11
// characters, after it. A real quote of that shape newly warns quote-too-short, and ADR-0195's
// quote coverage stops counting it as usable; it is still compared, because its raw text clears
// the floor. One word more, `free (plan) tier`, is three words and not short. Found by the U9
// review (2026-10-25, F7): with the floor counted on the pre-rule text, every quotes test still
// passed. Guard: `quoteTooShort` counts on the same normalized text as `anchorFound`; count it on
// the text before the spacing rule and `free ( plan )` is not short, so this test fails.
test('ADR-0192: the short-quote floor counts the text after the spacing rule', () => {
  assert.equal(normalizeForMatch('free ( plan )'), 'free (plan)');
  assert.equal(quoteTooShort(quoteAnchors('[quote: free ( plan )]')[0]), true, 'two words of the compared text');
  assert.equal(quoteTooShort(quoteAnchors('[quote: free ( plan ) tier]')[0]), false, 'three words of the compared text');

  const short = quotedToken('The free ( plan ) includes support.', 'Plan name. [quote: free ( plan )]');
  assert.deepEqual(short.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found').map((f) => `${f.severity} ${f.rule}`),
    ['warn quote-too-short'], `short on the compared text, long on the raw text: warned, and found: ${JSON.stringify(short)}`);
  const invented = quotedToken('The free ( plan ) includes support.', 'Plan name. [quote: paid ( plan )]');
  assert.deepEqual(invented.filter((f) => f.rule === 'quote-too-short' || f.rule === 'quote-not-found').map((f) => `${f.severity} ${f.rule}`).sort(),
    ['fail quote-not-found', 'warn quote-too-short'], `still compared, so an invented one fails: ${JSON.stringify(invented)}`);
  const long = quotedToken('The free ( plan ) tier includes support.', 'Plan name. [quote: free ( plan ) tier]');
  assert.ok(!long.some((f) => f.severity !== 'pass'), JSON.stringify(long));
});

// The fresh-eyes review of #441 and #442 (2026-11-08), M-H1: the writers put a backslash before a
// cell's `<` (ADR-0207), and the refusal of a table in doubt tells an agent to escape its `<` as
// well. A quote holding one escaped so still matches the capture that holds it raw, and the other
// way round, as the comparison drops backslashes on both sides. A guard: it held before the fix.
test('a quote whose `<` is escaped still matches a capture that holds it raw, and the other way round', () => {
  const BS = String.fromCharCode(92);
  const raw = 'To open a comment in the output, write <?php if ($a > 1) echo "<!--"; ?> before the block.';
  const escaped = raw.replaceAll('<', `${BS}<`);
  for (const [capture, quote] of [[raw, escaped], [escaped, raw], [raw, raw]]) {
    const judged = quotedToken(capture, `The syntax. [quote: ${quote}]`);
    assert.equal(judged.find((f) => f.rule === 'quote-not-found'), undefined, `${quote}: ${JSON.stringify(judged)}`);
    assert.ok(judged.some((f) => f.severity === 'pass' && /1 quote/.test(f.detail)), `${quote}: counted as found`);
  }
});

// The re-review of 545851b, C15b-F4 (ADR-0238). evidence-context prints a page's hidden characters as escapes
// (`printable`), and a sentence copied from its excerpt held the escape - six or ten characters - where the
// capture holds one character the comparison drops or folds: quote-not-found, a FAIL under every policy. Each
// escape the kit prints such a character as now compares as that character, on both sides; that no other does is
// the next test's (a pair of surrogate escapes of any character was read: the re-review of 74647cc, C15c-F1).
test("a hidden character's escape, as the kit prints it, compares as that character (the re-review of 545851b, C15b-F4)", () => {
  const { printable, unescapePrinted } = render;
  const sentence = (mark) => `The free plan allows${mark} 10 requests per minute per team.`;
  const marks = [0x9, 0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x200e, 0xfe0f, 0xe0041, 0x85, 0x2028, 0x1b, 0x7f];
  for (const code of marks) {
    const mark = String.fromCodePoint(code);
    const copied = printable(sentence(mark));
    const name = `U+${code.toString(16).toUpperCase()}`;
    assert.notEqual(copied, sentence(mark), `${name} is escaped where it prints`);
    assert.equal(anchorFound([copied], `Pricing. ${sentence(mark)} More.`), true, `${name}: copied as printed, found`);
    assert.equal(normalizeForMatch(copied), normalizeForMatch(sentence(mark)), `${name} compares as the character`);
    assert.equal(unescapePrinted(copied), sentence(mark), `${name} reads back as the character`);
  }
  // A pair of escapes, as `printableJson` writes a character past U+FFFF, reads as that character.
  assert.equal(unescapePrinted('\\udb40\\udc41'), '\u{e0041}');
  // An escape of a character `printable` prints as it is stays text, and an invented word stays invented.
  assert.equal(unescapePrinted('\\x41 \\u00e9 \\u{1f600} \\u{110000}'), '\\x41 \\u00e9 \\u{1f600} \\u{110000}');
  assert.equal(anchorFound(['The free plan allows 10 \\x41PI requests'], 'The free plan allows 10 API requests.'), false);
  assert.equal(anchorFound([printable(sentence('\u{200b}')).replace('free', 'paid')], `Pricing. ${sentence('\u{200b}')} More.`), false);
  // A page's own text of that shape, and a quote copied from it, compare as one.
  const docs = 'Write \\u2028 in a JSON string where a line separator is meant.';
  assert.equal(anchorFound([docs], `Escapes. ${docs} Done.`), true);
});

// The re-review of 74647cc, C15c-F1: each surrogate escape was read alone, a lone surrogate being a character
// `printable` escapes, so two of them joined into any character past U+FFFF - an emoji, or a mathematical bold
// letter NFKC folds to ASCII - and a quote whose shown text was escapes alone was found, where the code before
// that commit said quote-not-found. Only an escape the kit writes for a character it escapes reads back: two
// surrogate escapes as `printableJson` writes a character it escapes; one with no partner beside it as the unit,
// which the comparison drops (the next test's); the braced form past U+FFFF alone, without a leading zero; lower-case hex; no `\u` form of a
// control JSON writes short. On the code before, the pairs, the braced forms and the upper-case hex were read.
test('only an escape the kit writes for a hidden character reads back, and two surrogate escapes of a character it prints as it is stay text (the re-review of 74647cc, C15c-F1)', () => {
  const { unescapePrinted } = render;
  const BS = String.fromCharCode(92);
  const unit = (code) => String.fromCharCode(code);
  const esc4 = (code) => `${BS}u${code.toString(16).padStart(4, '0')}`;
  const pair = (code) => { const s = String.fromCodePoint(code); return esc4(s.charCodeAt(0)) + esc4(s.charCodeAt(1)); };
  // Text the kit never writes for a hidden character stays text: two surrogate escapes of an emoji or of a bold
  // digit, a braced escape below U+10000 or with a leading zero, upper-case hex, LF and TAB in JSON's `\u` form.
  for (const text of [pair(0x1f600), pair(0x1d7d7), `${BS}u{a}`, `${BS}u{200b}`, `${BS}u{0e0041}`, `${BS}u200B`, esc4(0xa), esc4(0x9)]) {
    assert.equal(unescapePrinted(text), text, JSON.stringify(text));
  }
  // What the kit writes reads back: two escapes of a tag character, JSON's escape of ESC, a lone surrogate.
  assert.equal(unescapePrinted(pair(0xe0041)), String.fromCodePoint(0xe0041));
  assert.equal(unescapePrinted(`${esc4(0x1b)}[2J`), `${unit(0x1b)}[2J`);
  assert.equal(unescapePrinted(`a${esc4(0xd83d)}b`), `a${unit(0xd83d)}b`);
  // A lone surrogate escape pairs with nothing here: not with the escapes after it, not with a raw partner on either side.
  assert.equal(unescapePrinted(`${esc4(0xd83d)}${pair(0x1f600)}`), `${unit(0xd83d)}${pair(0x1f600)}`);
  assert.equal(unescapePrinted(`${esc4(0xd83d)}${unit(0xde00)}`), `${esc4(0xd83d)}${unit(0xde00)}`);
  assert.equal(unescapePrinted(`${unit(0xd83d)}${esc4(0xde00)}`), `${unit(0xd83d)}${esc4(0xde00)}`);
  // The re-review's quote: each letter and digit of the sentence as the two escapes of its bold form, which shows
  // none of them - not found, in `anchorFound` and through the citations check; nor is the figure alone so written.
  const sentence = 'The free plan allows 10 requests per minute per team.';
  const bold = Array.from(sentence, (ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return pair(0x1d400 + c - 65);
    if (c >= 97 && c <= 122) return pair(0x1d41a + c - 97);
    if (c >= 48 && c <= 57) return pair(0x1d7ce + c - 48);
    return ch;
  }).join('');
  assert.equal(anchorFound([bold], `Pricing. ${sentence} More.`), false, 'a quote spelled in escapes was found');
  assert.equal(anchorFound([`The free plan allows ${pair(0x1d7cf)}${pair(0x1d7ce)} requests per minute per team.`], `Pricing. ${sentence} More.`), false);
  const judged = quotedToken(sentence, `Free plan: 10 requests per minute. [quote: ${bold}]`);
  assert.deepEqual(judged.filter((f) => f.rule === 'quote-not-found').map((f) => f.severity), ['fail'], JSON.stringify(judged.map((f) => `${f.severity} ${f.rule}`)));
});

// The re-review of 90d6b4e (2026-11-09), C41-F1: a surrogate escape with no partner beside it is read as its code unit,
// as `printable` writes a half an excerpt's cut left alone, and two of them with a character between that the
// comparison drops later - a zero-width space or its escape, a soft hyphen's escape, `_`, `*`, a backtick, a backslash,
// an empty link - stood together after that drop and formed the character they name: a quote in an astral script, or
// of emoji, written wholly in such escapes was found, though GitHub shows none of its letters (the re-review's
// f1-split-halves page, rendered in both modes). The comparison now drops every lone surrogate first. A quote copied to
// the end of an excerpt cut inside a pair is still found (the re-review of 74647cc's A3). On the code before, every
// split shape here was found.
test('two lone surrogate escapes with a character the comparison drops between them do not join, and a quote ending in a cut half is still found (the re-review of 90d6b4e, C41-F1)', () => {
  const C = (...codes) => String.fromCodePoint(...codes);
  const BS = C(92);
  const esc4 = (code) => `${BS}u${code.toString(16).padStart(4, '0')}`;
  const split = (code, between) => { const s = C(code); return `${esc4(s.charCodeAt(0))}${between}${esc4(s.charCodeAt(1))}`; };
  const sentence = (x) => `Most of the reviewers rated the new release ${x} in the survey last week.`;
  const capture = `Reviews. ${sentence(C(0x1f600))} End.`;
  assert.equal(anchorFound([sentence(C(0x1f600))], capture), true, 'the sentence as typed is found');
  for (const between of [C(0x200b), esc4(0x200b), `${BS}xad`, '_', '*', '`', BS, '[](x)']) {
    const quote = sentence(split(0x1f600, between));
    assert.equal(anchorFound([quote], capture), false, `halves split by ${JSON.stringify(between)}: found`);
    assert.equal(normalizeForMatch(quote).includes(C(0x1f600)), false, `halves split by ${JSON.stringify(between)}: compared as the emoji`);
  }
  // Three words of Adlam, every letter as its two escapes with an underscore between: GitHub shows only escapes.
  const words = [[0x1e922, 0x1e923, 0x1e924, 0x1e925, 0x1e926], [0x1e930, 0x1e931, 0x1e932, 0x1e933, 0x1e934], [0x1e940, 0x1e941, 0x1e942, 0x1e936, 0x1e937]];
  const typed = words.map((word) => C(...word)).join(' ');
  const spelled = words.map((word) => word.map((code) => split(code, '_')).join('')).join(' ');
  assert.equal(anchorFound([typed], `Text. ${typed} End.`), true, 'the words as typed are found');
  assert.equal(anchorFound([spelled], `Text. ${typed} End.`), false, 'the words written in split escapes are found');
  const judged = quotedToken(`Text. ${typed} End.`, `An Adlam sentence. [quote: ${spelled}]`);
  assert.deepEqual(judged.filter((f) => f.rule === 'quote-not-found').map((f) => f.severity), ['fail'], JSON.stringify(judged.map((f) => `${f.severity} ${f.rule}`)));
  // An excerpt cut inside a pair prints the half it kept alone; a quote copied to that end, or from that start, is found.
  assert.equal(anchorFound([`Most of the reviewers rated the new release ${esc4(0xd83d)}`], capture), true, 'a quote ending in a cut half');
  assert.equal(anchorFound([`${esc4(0xde00)} in the survey last week.`], capture), true, 'a quote starting with a cut half');
});

// The re-review of 74647cc, C15c-F2: the comparison reads a capture's own text shaped like the kit's escapes too, so
// that a quote copied from it and the text compare as one (ADR-0238), and verdicts moved both ways for a capture of
// code or a specification. Kept, as ADR-0238's amendment decides: read on the quote's side alone, a quote copied
// word for word from such a capture would fail (B3). Pinned, as the spacing rule's merges are: a quote that leaves
// such a text out is found (B1), and one that drops its backslash is not (C1) - the other way round before ADR-0238.
// A guard: it held on the code before.
test("a capture's own escape text compares as the character it names, and a quote copied from it as one (the re-review of 74647cc, C15c-F2)", () => {
  const BS = String.fromCharCode(92);
  const b1 = `Rules. Passwords may not contain ${BS}u200b characters in this field. End.`;
  assert.equal(anchorFound(['Passwords may not contain characters in this field.'], b1), true, 'KNOWN: B1, the escape text left out, is found');
  const c1 = `Docs. Insert ${BS}u200b between the two words to allow a break. End.`;
  assert.equal(anchorFound(['Insert u200b between the two words to allow a break.'], c1), false, 'KNOWN: C1, its backslash dropped, is not found');
  assert.equal(anchorFound([`Insert ${BS}u200b between the two words to allow a break.`], c1), true, 'C1 copied as it stands');
  const code = `Call printf("Hello${BS}x0aWorld") to print two lines.`;
  assert.equal(anchorFound([code], `Code. ${code} End.`), true, 'B3: copied as the capture shows it');
});
