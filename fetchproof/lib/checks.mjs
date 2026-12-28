// checks.mjs - the ordered contract-check registry (ADR-0004).
//
// Thirteen checks, in reporting order. Every check is a function of the corpus
// snapshot plus options, and reads only files the snapshot names.
//
// A check emits findings. It never decides what a finding MEANS for the build - that is
// the verdict's single judgement, in lib/preflight.mjs.

import { hostOf, siteOf, PATHS, HEADERS, resolve, exists, ageInDays, isoDay, urlKey, readText, kitCommand, compareText } from './core.mjs';
import { captureOf, traceOf, citedIds, nearMissIds, stripReviewNotes, parseCapture, ledgerRank, requestedUrl, malformedOverridesDetail, seenText, shownText } from './corpus.mjs';
import { documentGroups, closestPair, MIN_SHINGLES, SHINGLE_WORDS } from './similarity.mjs';
import { coverageOfUniversals } from './dimensions.mjs';
import { verifyLedger } from './provenance.mjs';
import { readPrior, onDiskOf, unrecordedDetail, PRIOR_PATH } from './prior.mjs';
import { quoteAnchors, quotePlace, quoteTooShort, quoteTooShortOnRaw, quoteTooManyFragments, unreadableQuoteMarkers, comparedCaptures, sameText, MIN_QUOTE_WORDS, MIN_QUOTE_CHARS, MAX_QUOTE_FRAGMENTS } from './quotes.mjs';
import { draftStamp, briefInputsHash, briefState, redraftCommand, oldNameRemedy } from './brief.mjs';
import { goneStatus, standingFailure } from './fetch-failure.mjs';
import { rawPath, spellingKey, misspelledCapture, misspelledCitation, misspellingFix, TWO_SPELLINGS } from './corpus.mjs';

const VALID_STATUSES = ['CLOSED', 'KNOWN-UNKNOWN'];
const MIN_CAPTURE_CHARS = 200;

function finding(severity, check, rule, detail, extra = {}) {
  return { severity, check, rule, detail, ...extra };
}

// The calendar day a retrieval value names, or null. The collector writes the same `today()`
// into the capture's front-matter and the table's Retrieved cell, but a capture written
// before 2026-09-19 carries a full timestamp (`2026-09-13T17:38:25.128Z`) against a
// day-only cell, so the two are compared as days, never as strings. The day is `isoDay`'s,
// the grammar `ageInDays` reads: a cell such as `2026/09/20` was taken at this machine's
// midnight and named the day before east of UTC (independent audit 2026-11-04, FP-012 (B-3);
// ADR-0244), and is now no day, as unparseable-date says.
function retrievedDay(value) {
  return isoDay(value);
}

// The date freshness is judged by. The table's Retrieved cell is typed and hand-editable;
// the capture's `retrieved` was written by the collector at the fetch and is under the
// ledger's hash. Until 2026-10-03 only the cell was read, so editing E-19's cell from
// 2026-09-20 to today made its stale warning disappear while the capture on disk still
// said 2026-09-20 (output-reliability audit, G8). A row that cites no capture, or one
// whose capture carries no parseable date, is still judged by the cell - there is
// nothing better to judge it by, and hygiene says when the two disagree.
function freshnessDate(corpus, row) {
  const capture = ownCapture(corpus, row);
  return capture && ageInDays(capture.retrieved) !== null ? capture.retrieved : row.retrieved;
}

// The capture a row NAMES in its Raw cell - not the one `captureOf` finds for a blank cell,
// which is the URL's latest capture and may be a later fetch the row never read. Judged by
// that one, a row with a blank Raw cell and a 2026-01-01 reading borrowed a fresh fetch's
// date, lost its stale warning, and drew a date-mismatch telling the operator to write the
// later date into the row (found 2026-10-03, review of G8). A row that names no capture is
// judged by its cell, and has nothing to reconcile against.
function ownCapture(corpus, row) {
  return row?.raw ? (corpus.captures.byFile.get(row.raw) ?? null) : null;
}

/**
 * The day a row's freshness is judged by, as a comparable string ('' when it has none).
 * Exported for the handoff's fetch dates (ADR-0187), so both read one rule.
 */
export function freshnessDay(corpus, row) {
  return retrievedDay(freshnessDate(corpus, row)) ?? '';
}

// ---------------------------------------------------------------- 1. discovery-contract

function discoveryContract(corpus) {
  const out = [];
  if (!corpus.discovery.present) {
    return [finding('fail', 'discovery-contract', 'contract-missing',
      `${PATHS.discovery} is missing or could not be read. A gated project without its contract fails harder, not open.`)];
  }
  if (!corpus.intent.trim()) {
    // Missing and empty are different fixes: a renamed heading read as "is empty" while the
    // intent sat under its new name (found 2026-09-27).
    out.push(finding('fail', 'discovery-contract', 'build-intent', corpus.intentHidden
      ? `${PATHS.discovery}:${corpus.intentHidden} heads a Build intent that GitHub does not show - the heading or its text stands in a comment, a code block, `
        + 'an HTML block or a link definition, or is struck through; move it out, so that whoever reads the contract sees what is being built'
      : corpus.intentHeading === false ? `${PATHS.discovery} has no "## Build intent" heading - the gate reads the intent from under that exact heading`
        : '## Build intent is empty, still the scaffold\'s own words, or opens with TODO or TBD - state what is being built, for whom, and what "done" means'));
  }
  if (!corpus.unknowns.length) {
    out.push(finding('fail', 'discovery-contract', 'no-unknowns',
      'the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim'));
  }
  for (const unknown of corpus.unknowns) {
    if (VALID_STATUSES.includes(unknown.status)) continue;
    out.push(finding('fail', 'discovery-contract', 'status',
      `${unknown.id} has status "${unknown.status || '(blank)'}" - must be CLOSED or KNOWN-UNKNOWN`,
      { row: unknown.id, line: unknown.line }));
  }
  if (!out.length) out.push(finding('pass', 'discovery-contract', 'contract', `${corpus.unknowns.length} unknowns, all with a valid status`));
  return out;
}

// ---------------------------------------------------------------- 2. citations

/**
 * The evidence table this corpus lost, as `{ rule, detail, hidden }`, or null (ADR-0199). A missing
 * `research/EVIDENCE.md`, a directory in its place, or a file holding no evidence table was read
 * as an empty table: corpus-shape said the corpus parsed cleanly, citations vouched for its zero
 * rows, and a corpus of known-unknowns passed (independent audit 2026-11-04, FP-011). Both
 * checks name it, in every gated project, as raw-missing and contract-missing are named.
 * `hidden`: where the reader named why it read no table there, the remedy that fixes it in place
 * (`hiddenTable`); null where the file is to be restored. `fix`: for a file not read because it leads out of the
 * project through a link (`file-outside`, ADR-0270), the rule's own step - it was "not a readable file", to restore
 * "from git", which holds the link (the phase-2 review of the locks, round 8, 2026-11-15, F10).
 */
function lostEvidenceTable(corpus) {
  const file = corpus.evidenceFile;
  if (file.present && file.found) return null;
  if (!file.present && file.outside) {
    return { rule: 'evidence-missing', detail: `${PATHS.evidence} ${file.outside.what}, so it was not read`, hidden: null, fix: file.outside.fix };
  }
  if (!file.present) {
    return {
      rule: 'evidence-missing',
      detail: file.unreadable
        ? `${PATHS.evidence} is not a readable file (a directory, or a file that could not be read)`
        : `${PATHS.evidence} does not exist`,
      hidden: null,
    };
  }
  return {
    rule: 'evidence-unparsed',
    detail: `${PATHS.evidence} holds no evidence table (a header row of ${HEADERS.evidence.join(' | ')}, outside a code block or an HTML comment)`,
    hidden: hiddenTable(corpus, PATHS.evidence),
  };
}

/**
 * The remedy for a table the reader named as there and unread in `rel` - its `table-split` from the
 * branch that reads no table - or null. A block never closed above the header is named with the line
 * it starts at, and how to close it (the problem's `hiddenBy`); any other cause, a header GitHub makes
 * no table of or a table no check can judge, is hygiene's table-split, which names it and the fix, as
 * ADR-0233 sends a map's reader there. "Restore the file" was the evidence table's remedy where a fence
 * or a comment left open above it hid it, and restoring it undid every edit since (review of #441,
 * finding 3). Exported for handoff's `handoff-evidence-unparsed`, which said "rewritten or damaged in transit" of the
 * same table (the same finding's class in another module, found while fixing it in ce76cf4).
 */
export function hiddenTable(corpus, rel) {
  const why = corpus.problems.find((p) => p.kind === 'table-split' && p.artifact === rel);
  if (!why) return null;
  return why.hiddenBy
    ? `the table is there, but its header at line ${why.line} is ${why.hiddenBy.block} - ${why.hiddenBy.close}`
    : `the table is there, but hygiene's table-split at ${rel}:${why.line} names what keeps it from GitHub - make that fix`;
}

/** A quote's first `size` characters, for a finding that does not print the whole of it. */
function quoteOpening(quote, size = 40) {
  const chars = [...quote];
  return chars.length > size ? `${chars.slice(0, size).join('')}...` : quote;
}

/** Where a quote is that is not `found` (`quotePlace`), before its capture's name. */
const PLACE = { missing: 'is not in', cut: 'is only inside a longer word or number in', struck: 'is only in struck-through text in' };

/**
 * The captures one check call compares quotes with, each read and normalized once for the call
 * (`comparedCaptures`, ADR-0217): read and normalized again for each quote, a Finding of some
 * hundreds of quotes over one large capture could hold the gate past the commit hook's watchdog.
 */
function capturesToCompare(corpus) {
  return comparedCaptures((file) => {
    const text = readText(resolve(corpus.root, file));
    return text === null ? null : parseCapture(text).body;
  });
}

function citations(corpus) {
  // With the table lost there is no row to vouch for: the pass over zero rows vouched for
  // nothing, and a run of this check alone passed over the loss.
  const lost = lostEvidenceTable(corpus);
  if (lost) {
    return [finding('fail', 'citations', lost.rule,
      `${lost.detail} - every citation rests on a row of that table, so none can be checked; `
      + (lost.fix ? lost.fix
        : `${lost.hidden ? `${lost.hidden}, rather than restoring the file or editing` : 'restore the file (from git, or from the handoff it came in) rather than editing'} `
          + 'the citations that now point at nothing'))];
  }
  const out = [];
  let quoted = 0;
  const compared = capturesToCompare(corpus);
  for (const row of corpus.evidence) {
    if (!row.url) {
      out.push(finding('fail', 'citations', 'row-url', `${row.id} has no URL`, { row: row.id, line: row.line }));
    }
    if (!row.finding.trim()) {
      out.push(finding('fail', 'citations', 'row-finding', `${row.id} has an empty Finding cell`, { row: row.id, line: row.line }));
    }
    // A quote marker the parser cannot read is a quotation nothing checks, so it blocks like a
    // quote the capture refutes (#319, ADR-0175).
    for (const attempt of unreadableQuoteMarkers(row.finding)) {
      out.push(finding('fail', 'citations', 'quote-unreadable',
        `${row.id} holds a quote marker the gate cannot read, "${attempt.text}${attempt.text.length < 40 ? '' : '...'}" - write it as [quote: the passage], the colon right after "quote" and the marker closed with "]", or drop the marker and paraphrase`,
        { row: row.id, line: row.line }));
    }
    if (!['P', 'S', 'L'].includes(row.type)) {
      out.push(finding('warn', 'citations', 'row-type', `${row.id} has source type "${row.type || '(blank)'}" - expected P, S, or L`, { row: row.id, line: row.line }));
    }
    const capture = captureOf(corpus, row);
    // A Raw cell naming its capture in another spelling is that capture where letter case folds and
    // no capture where it does not. It read "no cached page behind it", beside an uncited-capture
    // warning for the file, and handoff called the intact ledger lost (independent audit 2026-11-04,
    // FP-049 (E-6)); now it is named as what it is, with both spellings, on every machine (ADR-0248).
    const misspelled = capture ? null : misspelledCitation(corpus, row);
    if (misspelled) {
      out.push(finding('fail', 'citations', 'raw-spelling',
        `${row.id} cites ${misspelled.cited}, which is the capture ${misspelled.file} spelled another way - ${TWO_SPELLINGS}, `
        + `so the row cites it on one machine and nothing on the next; ${misspellingFix(misspelled)}`,
        { row: row.id, line: row.line, file: misspelled.file }));
      continue;
    }
    if (!capture) {
      out.push(finding('fail', 'citations', 'raw-missing',
        `${row.id} cites ${row.raw || row.url} with no cached page behind it - a claim without a capture is not evidence`,
        { row: row.id, line: row.line }));
      continue;
    }
    if (!exists(resolve(corpus.root, capture.file))) {
      out.push(finding('fail', 'citations', 'raw-missing', `${row.id} cites ${capture.file}, which is not on disk`, { row: row.id, line: row.line }));
      continue;
    }
    // The row's URL is what a reader is shown as the source. It was never compared with the
    // page its capture was fetched from, so a row could name another page and pass (found
    // 2026-09-27). Compared by urlKey: another spelling of the same page is the same page.
    if (row.url && capture.url && urlKey(row.url) !== urlKey(capture.url)) {
      out.push(finding('fail', 'citations', 'url-mismatch',
        `${row.id} names ${row.url}, but its capture ${capture.file} was fetched from ${capture.url} - the URL cell must be the page the claim rests on`,
        { row: row.id, line: row.line }));
    }
    if (capture.bytes < MIN_CAPTURE_CHARS) {
      out.push(finding('warn', 'citations', 'raw-thin',
        `${row.id}'s capture is ${capture.bytes} bytes - too thin to carry a claim`, { row: row.id, line: row.line }));
    }
    // A capture of an error page, from a corpus collected before collectOne refused them
    // (2026-09-28). A warning, not a block: some corpora cite a 404 on purpose, as the record
    // of a lookup that was attempted - and a row that names the status itself has said so,
    // so it is not flagged (a string check, like a quote anchor: the row says "404").
    const status = Number(capture.statusCode);
    if (Number.isInteger(status) && status >= 400 && !new RegExp(`\\b${status}\\b`).test(row.finding)) {
      out.push(finding('warn', 'citations', 'raw-error-status',
        `${row.id}'s capture ${capture.file} is an HTTP ${status} page - it records that the page failed, not what the page says`,
        { row: row.id, line: row.line }));
    }
    // Quote anchors (ADR-0087): `[quote: ...]` in the Finding must occur in this row's
    // capture. A quote the capture refutes is a claim about the evidence that the evidence
    // denies - the same class as an edited capture - so it blocks under every policy.
    const anchors = quoteAnchors(row.finding);
    if (anchors.length) {
      for (const anchor of anchors) {
        quoted += 1;
        // At most MAX_QUOTE_FRAGMENTS fragments, asked before anything else (ADR-0217): the search
        // can cost one read of every occurrence per fragment, and a crafted quote of a thousand
        // took about 2 s over a 200 KB capture, growing with the capture toward the hook's
        // watchdog (review of #442, finding 2). It is never compared, so it blocks for the reason
        // quote-unreadable does: a quote nothing compares is a quotation nothing checks.
        if (quoteTooManyFragments(anchor)) {
          out.push(finding('fail', 'citations', 'quote-too-many-fragments',
            `${row.id} quotes "${quoteOpening(anchor.quote)}" in ${anchor.fragments.length} fragments, split on its ellipses - a quote may hold at most ${MAX_QUOTE_FRAGMENTS}, and one with more is not compared with its capture; quote fewer pieces of the passage, or split it into several [quote: ...] markers of at most ${MAX_QUOTE_FRAGMENTS} fragments each`,
            { row: row.id, line: row.line }));
          continue;
        }
        // Short in words AND in characters, per fragment: a long token of one "word" anchors one
        // exact line, and an ellipsis does not turn three one-word fragments into a sentence.
        // Measured on the compared text (ADR-0191); the comparison is skipped only for a quote
        // that was short on its raw text too, as before ADR-0191. A quote long raw and short
        // compared - `[Enterprise plan](https://...)` - warns AND is compared, so an invented one
        // still fails (review of ADR-0191, F1, 2026-10-25).
        if (quoteTooShort(anchor)) {
          out.push(finding('warn', 'citations', 'quote-too-short',
            `${row.id} quotes "${anchor.quote}" - no fragment reaches ${MIN_QUOTE_WORDS} words or ${MIN_QUOTE_CHARS} characters of the compared text (link targets, emphasis and invisible characters do not count), so it anchors almost nothing; quote the sentence the claim rests on`,
            { row: row.id, line: row.line }));
          if (quoteTooShortOnRaw(anchor)) continue;
        }
        // The capture as compared, read and normalized once for the whole check (ADR-0217).
        const place = quotePlace(anchor, compared.of(capture.file));
        if (place === 'found') continue;
        out.push(finding('fail', 'citations', place === 'struck' ? 'quote-struck-through' : 'quote-not-found',
          `${row.id} quotes "${anchor.quote}", which ${place === 'missing' ? 'does not occur in' : PLACE[place]} ${capture.file} - `
          + (place === 'struck' ? 'the page took those words back: quote what it says now, or copy its ~~ marks into the quote to cite them as withdrawn'
            : 'copy the passage from the capture, or drop the marker and paraphrase'),
          { row: row.id, line: row.line }));
      }
    }
  }
  if (!out.some((f) => f.severity !== 'pass')) {
    out.push(finding('pass', 'citations', 'citations', `${corpus.evidence.length} evidence rows, each with a cached page`
      + (quoted ? `; ${quoted} quote${quoted === 1 ? '' : 's'} found in ${quoted === 1 ? 'its' : 'their'} capture` : '')));
  }
  return out;
}

// ---------------------------------------------------------------- 3. provenance

function provenance(corpus) {
  const out = [];
  const chain = corpus.chain ?? verifyLedger(corpus.root, { corpus });

  if (!chain.present) {
    // A ledger that leads out of the project is not read (`readLedger`, ADR-0270), and is named so, not "absent".
    return [finding('fail', 'provenance', 'ledger-missing', chain.outside
      ? `${PATHS.ledger} ${chain.outside.what} - not read, so nothing proves the evidence was fetched; ${chain.outside.fix}`
      : `${PATHS.ledger} is absent - evidence must be fetched, not typed, and the ledger is what proves it`)];
  }
  // Which repair applies to an unparsed line. `doctor --fix-arity` drops a torn LAST line - an
  // interrupted append - and nothing else; a broken line inside the chain is restored from git.
  // The finding named neither (found 2026-09-27).
  const ledgerLines = String(readText(resolve(corpus.root, PATHS.ledger)) ?? '').split(/\r?\n/).filter((l) => l.trim()).length;
  const repairOf = (problem) => (problem.rule !== 'ledger-unparsed' ? ''
    : problem.line === ledgerLines
      ? ` - the last line is torn (an interrupted append): ${kitCommand('doctor.mjs', '--fix-arity')} drops it`
      : ' - a broken line inside the chain cannot be repaired here: restore research/raw/.fetches.jsonl from git');
  for (const problem of chain.problems) {
    const rule = problem.rule === 'body-unmodified' && problem.kind === 'line-endings' ? 'body-unmodified' : problem.rule;
    out.push(finding('fail', 'provenance', rule === 'seq' || rule === 'prev' || rule === 'entry-hash' ? 'chain-intact' : rule,
      problem.detail + (problem.line ? ` (line ${problem.line})` : '') + repairOf(problem),
      { line: problem.line, file: problem.file, kind: problem.kind }));
  }

  // A capture a ledger entry names in another spelling: verifyLedger names the two (`raw-spelling`),
  // and an entry is there, so the capture is not "hand-written" (ADR-0248).
  const respelled = new Set(chain.problems.filter((p) => p.rule === 'raw-spelling').map((p) => spellingKey(p.file)));
  for (const row of corpus.evidence) {
    const trace = traceOf(corpus, row);
    if (!trace.capture) continue; // citations already named it
    if (!trace.fetch) {
      if (respelled.has(spellingKey(trace.capture.file))) continue;
      out.push(finding('fail', 'provenance', 'fetch-entry-exists',
        `${row.id} cites ${trace.capture.file} with no entry in the ledger - a hand-written capture is not evidence`,
        { row: row.id, line: row.line }));
      continue;
    }
    const front = trace.capture;
    if (!front.command && !trace.fetch.cmd) {
      out.push(finding('warn', 'provenance', 'capture-command',
        `${row.id}'s capture records no collector command in its front-matter`, { row: row.id, line: row.line }));
    }
    if (front.retrieved && trace.fetch.at && !String(trace.fetch.at).startsWith(String(front.retrieved).slice(0, 10))) {
      out.push(finding('warn', 'provenance', 'timestamp-agreement',
        `${row.id}: capture says retrieved ${front.retrieved}, ledger says ${trace.fetch.at}`, { row: row.id, line: row.line }));
    }
  }
  out.push(...priorOrder(corpus, chain));

  if (!out.some((f) => f.severity !== 'pass')) {
    out.push(finding('pass', 'provenance', 'chain-intact', `chain of ${chain.entries.length} entries verifies`));
  }
  // A ledger rewritten and chained again verifies as one never touched does, and the entry that says so was named by nothing
  // (Fable's review, 2026-12-24, F-96). The kit writes none now.
  for (const entry of chain.entries.filter((e) => e.op === 'migration')) {
    const why = quoteOpening(String(entry.reason || entry.note || ''), 200);
    out.push(finding('warn', 'provenance', 'ledger-migrated',
      `${PATHS.ledger}:${entry.line} records that the ledger was rewritten on ${String(entry.at ?? '').slice(0, 10) || 'a day it does not say'}${why ? `: "${why}"` : ''} - the entries `
      + 'above it were chained anew then, so compare them with the ledger git holds from before', { line: entry.line, file: PATHS.ledger }));
  }
  return out;
}

/**
 * Where the registered prior sits in the chain, when there is one.
 *
 * A prior is optional and its absence is silent - most corpora do not claim one, and a
 * warning that fires on every project is a warning nobody reads. But a corpus that DOES
 * claim a prediction has made a checkable claim about ORDER, and this is the check of it:
 * a prediction registered after the evidence is not a prediction. `lib/prior.mjs` refuses
 * to write one late, and this does not trust that it was used - the chain is the witness,
 * not the tool.
 *
 * Nothing here reads the prediction. Whether it was specific, reasonable, or right is the
 * reader's to judge (ADR-0013); a gate that preferred correct predictions would teach
 * exactly the wrong habit. The file's immutability needs no code of its own: the prior is
 * chained with its `bodySha256`, so editing it after the fact fails `body-unmodified`
 * through the same machinery a capture does.
 */
function priorOrder(corpus, chain) {
  const prior = readPrior(corpus.root, { entries: chain.entries, onDisk: onDiskOf(corpus) });
  if (!prior.present) return [];

  const out = [];
  if (prior.duplicates > 1) {
    out.push(finding('fail', 'provenance', 'prior-single',
      `the ledger holds ${prior.duplicates} registered priors - one corpus predicts once, or the prediction `
      + 'that matched gets chosen afterwards', { file: PRIOR_PATH }));
  }
  if (prior.scrapesBefore) {
    out.push(finding('fail', 'provenance', 'prior-precedes-collection',
      `${PRIOR_PATH} is registered at seq ${prior.entry.seq}, after ${prior.scrapesBefore} page(s) were already `
      + 'collected - a prediction made with the evidence in hand is not one. Say what you now believe in the '
      + 'brief, where it is labelled honestly', { file: PRIOR_PATH, line: prior.entry.line }));
    return out;
  }
  // Collection a ledger recording no scrape cannot place, so nothing shows the prior came
  // before it (#353): a lost or emptied ledger, where a prior lands at seq 1 and this passed it
  // as made "before anything was collected" beside every capture the corpus held. A stray
  // capture beside scrapes on record is not this - `hygiene/uncited-capture` reports it.
  if (prior.unrecorded) {
    out.push(finding('fail', 'provenance', 'prior-precedes-collection',
      `${PRIOR_PATH} is registered at seq ${prior.entry.seq}, but nothing shows it came before the evidence: `
      + unrecordedDetail(prior.unrecorded), { file: PRIOR_PATH, line: prior.entry.line }));
    return out;
  }
  if (!out.length) {
    const firstLine = prior.text.trim().split('\n')[0] ?? '';
    out.push(finding('pass', 'provenance', 'prior-precedes-collection',
      `a prior was registered at seq ${prior.entry.seq}, before anything was collected: `
      + (firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine), { file: PRIOR_PATH }));
  }
  return out;
}

// ---------------------------------------------------------------- 4. transport-provenance

function transportProvenance(corpus) {
  const out = [];
  const superseded = supersededRows(corpus);
  for (const row of corpus.evidence) {
    // A row that has been re-collected and is relied on by nothing is HISTORY (ADR-0026).
    // Reporting the provenance of a capture no claim rests on is noise, and worse than
    // noise: it buries the rows that DO carry a claim. Six such warnings stood in this
    // corpus after the 2026-09-20 refresh, all of them about superseded captures.
    if (isReleasedHistory(corpus, row, superseded)) continue;
    const trace = traceOf(corpus, row);
    if (!trace.fetch) continue;
    const transport = trace.fetch.transport || trace.capture?.transport || '';
    if (!transport) {
      out.push(finding('warn', 'transport-provenance', 'transport-unrecorded',
        `${row.id}'s fetch records no transport - a cmd string is an annotation and proves nothing`,
        { row: row.id, line: row.line }));
      continue;
    }
    if (transport === 'firecrawl-cli-anonymous') {
      out.push(finding('warn', 'transport-provenance', 'transport-not-metered',
        `${row.id} was collected by the Firecrawl CLI with NO credential - keyless access capped per IP, not a metered fetch`,
        { row: row.id, line: row.line, transport }));
    } else if (transport !== 'firecrawl-cli') {
      out.push(finding('warn', 'transport-provenance', 'transport-not-metered',
        `${row.id} was collected by "${transport}", not the metered Firecrawl CLI`,
        { row: row.id, line: row.line, transport }));
    }
  }
  if (!out.length) out.push(finding('pass', 'transport-provenance', 'transport', 'every cited capture names its transport'));
  return out;
}

// ---------------------------------------------------------------- 5. gate-integrity

function gateIntegrity(corpus, options = {}) {
  const out = [];
  // It ended "and it is recorded", which nothing here does: this reads the file's presence, and each
  // use is the gates' to record - they say on each use whether the line was written (ADR-0225).
  // Found while fixing that reason of theirs (independent audit 2026-11-04, FP-083 (H-2)).
  if (corpus.gateOff) {
    out.push(finding('warn', 'gate-integrity', 'gate-off',
      `${PATHS.gateOff} is present - the gate is deliberately off for this repository; the commit and edit gates record each use of it in ${PATHS.overrides}, when they can write that log`));
  }
  // An empty value is one too: git then runs none of the gate's hooks, and a truthiness test had read it as unset (the
  // phase-2 review of the gates and hooks, round 4, 2026-11-15, finding 9; ADR-0131).
  if (typeof options.localHooksPath === 'string') {
    const shown = options.localHooksPath === '' ? '"" (empty, so git runs none of the gate\'s hooks)' : options.localHooksPath;
    out.push(finding('warn', 'gate-integrity', 'local-hooks-path',
      `this repository sets core.hooksPath=${shown}, which displaces the machine-wide commit gate`));
  }
  // Each override once - one kind with one detail - and the lines that record it. Lines were the
  // count, and a line is not an override: doctor wrote one for a standing local hooksPath on every
  // run, and the edit gate writes one for research/GATE_OFF on every edit it judges, so
  // "N overrides recorded" grew with routine runs (independent audit 2026-11-04, FP-018 (E-4);
  // ADR-0236). A line that is no record is named apart, and counted as no override (FP-050 (E-7)).
  const recorded = new Map();
  for (const entry of corpus.overrides) {
    const key = `${entry.kind}\t${entry.detail}`;
    recorded.set(key, { kind: entry.kind, detail: entry.detail, lines: (recorded.get(key)?.lines ?? 0) + 1 });
  }
  // A GATE_OFF is one override by its kind alone: its detail names the gate that used it, "commit
  // gate" or "edit gate", and one research/GATE_OFF both gates used read as two overrides (the phase-2
  // review of the gates and hooks, 2026-11-10, F6). Each gate's lines are named beside it.
  const overrides = [];
  for (const use of recorded.values()) {
    const same = use.kind === 'GATE_OFF' ? overrides.find((one) => one.kind === use.kind) : null;
    if (same) same.uses.push(use);
    else overrides.push({ kind: use.kind, uses: [use] });
  }
  const counted = (n) => `${n} line${n === 1 ? '' : 's'}`;
  if (overrides.length) {
    out.push(finding('warn', 'gate-integrity', 'overrides-recorded',
      `${overrides.length} override${overrides.length === 1 ? '' : 's'} recorded in ${PATHS.overrides}: `
        + overrides.map(({ kind, uses }) => `${kind} ${uses.map(({ detail, lines }) => `${detail ? `${detail} ` : ''}(${counted(lines)})`).join(' and ')}`).join(', ')));
  }
  const malformed = corpus.overridesMalformed ?? [];
  if (malformed.length) {
    out.push(finding('warn', 'gate-integrity', 'overrides-malformed', malformedOverridesDetail(malformed)));
  }
  // "No override RECORDED" is what was measured. "No override in effect" is what this used
  // to say, and the two differ by the escape hatch the kit documents most prominently:
  // `git commit --no-verify` leaves nothing behind. doctor.mjs has said so in its header
  // since it was written - "the third override is silent by nature, the bypassed hook
  // cannot report itself" - while this line quietly claimed the opposite.
  //
  // Found by sweeping all thirteen pass messages for claims wider than their measurement,
  // after two checks in one day turned out to be reporting the existence of a thing as
  // proof that the thing was right. This was the only one of the thirteen; the rest state
  // what they counted.
  //
  // Nothing here can be made to detect a bypassed hook, so the fix is the sentence. An
  // accurate pass is worth more than a confident one: a reader who finds a claim false once
  // discounts the next, and the next may be the true one (ADR-0035).
  if (!out.length) {
    out.push(finding('pass', 'gate-integrity', 'gate',
      'no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence'));
  }
  return out;
}

// ---------------------------------------------------------------- 6. unknown-closure

// The words of a cell that cites no row which are written like an ID of `letter`'s table - `e-19`,
// or `E-22` with an en dash - named, and still not read as citations: the finding said "cites no
// E-## row" of a cell that showed one, and sent the agent to collect evidence it held
// (independent audit 2026-11-04, FP-037 (B-7); ADR-0244). An ID it holds that no reader sees there (`seenText`) is named too.
function nearMissNote(cell, letter, column) {
  const unseen = citedIds(stripReviewNotes(cell)).filter((id) => id.startsWith(`${letter}-`));
  if (unseen.length) return ` - ${unseen.join(', ')} in its ${column} cell is struck through, or stands in a comment, a tag or a link's target, and cites nothing`;
  const near = [...new Map(nearMissIds(stripReviewNotes(cell))
    .filter((m) => m.id.startsWith(`${letter}-`)).map((m) => [m.text, m])).values()];
  if (!near.length) return '';
  const one = near.length === 1;
  return ` - ${near.map((m) => `\`${m.text}\``).join(', ')} in its ${column} cell ${one ? 'is not read as a citation' : 'are not read as citations'}: `
    + `write ${near.map((m) => m.id).join(', ')}, a capital ${letter} and a plain hyphen`;
}

/**
 * `(row, unknown) => words`: how a stale row's page is collected again. `--refresh-days` reaches the pages the plan's `urls` name, and
 * a search whose unknowns are CLOSED is not run again (ADR-0127), so a page a search found is reached once `urls` holds it.
 * The line said "re-collect with --refresh-days" alone, and that run collected nothing and left the same line (the phase-2
 * review of the docs, round 4, 2026-12-24, finding 1). A page the plan does not hold is named as the one to add - held by the
 * row's URL, or by the one its own fetch asked for, where that was redirected - and with no plan to read, the rule is said.
 *
 * The entry is printed whole, with the row's own type: one without a type is P, so the line made a PRIMARY row of a page the
 * reviewer had graded S or L, and `secondary-only` or `lead-only` was said no more (round 5 of that review, finding 2). A page the plan
 * names already gets the type of its entry there, so where that is another than the row's, the line has it changed first: the first
 * entry for the page, as the run fetches that one. It is shown at the address the row or its fetch has, not as the plan spells it, which
 * may hold a password. And a page whose last fetch was refused for good within the limit (`standingFailure`) is not asked again by
 * that flag: the collector leaves it alone, by the same rule (`recentlyGone`), for as many days as the flag names (the same round,
 * finding 6). Nor does a run end the line where the page's last capture is within the limit and no row names it: one that found the page unchanged
 * gets no row from a run (`leftOut`), so the line names it and the row to write by hand (the last review before the push, 2026-12-27, finding 10).
 */
function refreshRemedy(corpus, maxAgeDays) {
  const days = Math.max(0, Math.floor(maxAgeDays));
  const urls = corpus.plan?.urls;
  // The plan's pages in its order, each with the type a run gives it (`runResearch`).
  const planned = Array.isArray(urls) && urls.map((entry) => (typeof entry === 'string' ? { url: entry } : entry ?? {}))
    .map(({ url, type, why }) => ({ key: urlKey(url), type: String(type || 'P').trim().toUpperCase(), why }));
  const entries = corpus.ledger?.entries ?? [];
  const rank = ledgerRank(entries);
  const { last, landedScrape } = fetchIndex(entries);
  return (row, unknown) => {
    const kept = corpus.captures.byFile.get(rawPath(entries[landedScrape.get(urlKey(row.url))]?.raw));
    const since = ageInDays(kept?.retrieved);
    if (since !== null && since <= days && !corpus.evidence.some((e) => spellingKey(e.raw || captureOf(corpus, e)?.file) === spellingKey(kept.file))) {
      return `${kept.file} is already a fresher capture of the same URL, and no evidence row names it: write its row in ${PATHS.evidence} ${BY_HAND}, then re-read it and move the citation`;
    }
    const asked = requestedUrl(entries[rank.get(row.raw || captureOf(corpus, row)?.file)]?.cmd);
    const address = new Map([asked, row.url].filter(Boolean).map((url) => [urlKey(url), url]));
    const held = planned && planned.find(({ key }) => address.has(key));
    const fetched = entries[last.get(held ? held.key : urlKey(row.url))];
    const age = ageInDays(fetched?.at);
    const refused = fetched?.op === 'fail' && age !== null && age <= days ? standingFailure(fetched.error, { sameRoute: true }) : null;
    const first = refused ? `its last fetch, on ${String(fetched.at).slice(0, 10)}, got no page (${refused.why}): cite another page, or ` : '';
    const again = refused ? 're-collect with --force, which fetches the plan\'s pages and asks its searches again' : `re-collect with --refresh-days ${days}`;
    if (!planned || !/^https?:\/\//i.test(row.url)) return `${first}${again}; that reaches the pages \`urls\` names in ${PATHS.plan}, so add a page a search found there first, with the type its row has`;
    const grade = ['P', 'S', 'L'].includes(row.type) ? row.type : '';
    const entry = (url, why) => `{ "url": ${JSON.stringify(url)}, "type": "${grade || '<P, S or L>'}", "why": ${JSON.stringify(why)} }`;
    if (!held) return `${first}add ${entry(row.url, unknown.id)} to \`urls\` in ${PATHS.plan}, then ${again}${refused ? '' : ': a search for a closed unknown is not run again'}`;
    if (!grade || held.type === grade) return `${first}${again}`;
    return `${first}give the page's first entry in \`urls\` in ${PATHS.plan} the row's type, ${entry(address.get(held.key), held.why || unknown.id)}, then ${again}`;
  };
}

function unknownClosure(corpus, options = {}) {
  const out = [];
  const maxAgeDays = options.maxAgeDays ?? 180;
  const byId = new Map(corpus.evidence.map((row) => [row.id.toUpperCase(), row]));
  const collectAgain = refreshRemedy(corpus, maxAgeDays);

  for (const unknown of corpus.unknowns) {
    if (unknown.status === 'KNOWN-UNKNOWN') {
      if (!seenText(unknown.evidence).trim()) {
        out.push(finding('fail', 'unknown-closure', 'verification-step',
          `${unknown.id} is KNOWN-UNKNOWN with an empty Evidence cell${unknown.evidence.trim() ? ', as GitHub shows it' : ''} - name the day-one verification step`,
          { row: unknown.id, line: unknown.line }));
      }
      continue;
    }
    if (unknown.status !== 'CLOSED') continue; // discovery-contract owns a bad status

    const cited = unknown.cites.filter((id) => /^E-\d+$/i.test(id));
    if (!cited.length) {
      out.push(finding('fail', 'unknown-closure', 'no-evidence',
        `${unknown.id} is CLOSED but cites no E-## row${nearMissNote(unknown.evidence, 'E', 'Evidence')}`, { row: unknown.id, line: unknown.line }));
      continue;
    }
    for (const id of cited) {
      const row = byId.get(id.toUpperCase());
      if (!row) {
        out.push(finding('fail', 'unknown-closure', 'dangling-citation',
          `${unknown.id} cites ${id}, which is not a row in ${PATHS.evidence}`, { row: unknown.id, line: unknown.line }));
        continue;
      }
      const dated = freshnessDate(corpus, row);
      const age = ageInDays(dated);
      if (age !== null && age > maxAgeDays) {
        // A refresh that has already happened is a different instruction from one that
        // has not: "go and collect" versus "go and read what was collected".
        const fresher = corpus.evidence.find((e) => urlKey(e.url) === urlKey(row.url) && freshnessDay(corpus, e) > freshnessDay(corpus, row));
        // When the capture and the cell disagree, the reader looking at the table sees a
        // date that does not explain the age - so the judging date is named.
        const judged = retrievedDay(dated) !== retrievedDay(row.retrieved)
          ? ` by its capture's date, ${retrievedDay(dated)} (the table says ${row.retrieved || '(blank)'})`
          : '';
        out.push(finding('warn', 'unknown-closure', 'stale-evidence',
          fresher
            ? `${unknown.id} rests on ${id}, retrieved ${age} days ago${judged} (limit ${maxAgeDays}) - ${fresher.id} is already a fresher capture of the same URL; re-read it and move the citation`
            : `${unknown.id} rests on ${id}, retrieved ${age} days ago${judged} (limit ${maxAgeDays}) - ${collectAgain(row, unknown)}`,
          { row: unknown.id, line: unknown.line }));
      }
      if (row.type === 'L') {
        out.push(finding('warn', 'unknown-closure', 'lead-only',
          `${unknown.id} rests on ${id}, which is lead-only (L) - a hint, never proof`,
          { row: unknown.id, line: unknown.line }));
      }
    }
    // The registry promised "a primary row" and only L was checked (found 2026-09-28 by the
    // first measurement: three corpora closed everything on S rows with no warning). Rule 4:
    // P carries the design, S is context - so a closure with no P row at all is said. If the
    // page owns the fact (a vendor's own terms, a spec), its row should be typed P.
    const rows = cited.map((id) => byId.get(id.toUpperCase())).filter(Boolean);
    if (rows.length && !rows.some((row) => row.type === 'P') && rows.some((row) => row.type === 'S')) {
      out.push(finding('warn', 'unknown-closure', 'secondary-only',
        `${unknown.id} rests only on secondary (S) rows - S is context, P carries the design; `
        + 'collect the page that owns the fact, or type its row P if it already is that page',
        { row: unknown.id, line: unknown.line }));
    }
  }
  if (!out.length) {
    const closed = corpus.unknowns.filter((u) => u.status === 'CLOSED').length;
    const known = corpus.unknowns.filter((u) => u.status === 'KNOWN-UNKNOWN').length;
    out.push(finding('pass', 'unknown-closure', 'closure', `${closed} closed, ${known} known-unknown`));
  }
  return out;
}

// ---------------------------------------------------------------- 7. subtopic-coverage

/**
 * A file that is there and holds no table any check reads, as `{ rule, detail, remedy }`, or null
 * (ADR-0233): something at the path that is not a readable file (`<name>-unreadable`), or a file
 * holding no table with `header`'s columns outside a code block or an HTML comment
 * (`<name>-unparsed`). `artifact` is the snapshot's `{ present, found, unreadable }` for it. Where
 * the reader named why it found no table - a block above it never closed, a header GitHub makes no
 * table of - hygiene fails it as a `table-split` at the header's line, with the fix, and the remedy
 * sends the reader there rather than to git. One not read because it leads out of the project through a link is named
 * with the rule's step (`artifact.outside`, ADR-0270): it was "not a readable file", to make so "from git", which holds
 * the link (the phase-2 review of the locks, round 8, 2026-11-15, F10).
 */
function unreadTable(corpus, { name, rel, header, artifact = {}, what }) {
  if (artifact.outside) return { rule: `${name}-unreadable`, detail: `${rel} ${artifact.outside.what}, so it was not read`, remedy: artifact.outside.fix };
  if (artifact.unreadable) {
    return { rule: `${name}-unreadable`, detail: `${rel} is not a readable file (a directory, or a file that could not be read)`,
      remedy: 'make it a readable file again, from git' };
  }
  if (!artifact.present || artifact.found) return null;
  const why = corpus.problems.find((p) => p.kind === 'table-split' && p.artifact === rel);
  return {
    rule: `${name}-unparsed`,
    detail: `${rel} holds no ${what} (a header row of ${header.join(' | ')}, outside a code block or an HTML comment)`,
    remedy: why ? `hygiene's table-split at ${rel}:${why.line} names what keeps that table from GitHub, and the fix`
      : 'restore the table from git, or move it out of the code block or the comment that holds it',
  };
}

function subtopicCoverage(corpus) {
  const out = [];
  // A map that is there and that no check reads is a coverage claim lost, not one never made: its GAP
  // rows passed unjudged under the one warning a project with no map gets (independent audit
  // 2026-11-04, FP-011's residual, its harness case S21 and open question 9; the owner's decision of
  // 2026-11-08, D5 b; ADR-0233). A map that is not there keeps that warning (AGENTS.md, rule 1).
  const lost = unreadTable(corpus, { name: 'map', rel: PATHS.map, header: HEADERS.subtopics, what: 'subtopic table',
    artifact: { present: corpus.map.present, found: corpus.map.table?.found, unreadable: corpus.map.unreadable, outside: corpus.map.outside } });
  if (lost) {
    return [finding('fail', 'subtopic-coverage', lost.rule,
      `${lost.detail} - the map is there, so its rows are a coverage claim, and no check reads them: a GAP among them passes unjudged; ${lost.remedy}`)];
  }
  if (!corpus.map.present || !corpus.subtopics.length) {
    return [finding('warn', 'subtopic-coverage', 'no-coverage-claim',
      `no coverage claim: ${PATHS.map} has no subtopic rows, so the gate cannot tell a thorough contract from a shallow one`)];
  }

  const unknownIds = new Set(corpus.unknowns.map((u) => u.id.toUpperCase()));
  // An unknown whose row ID hygiene fails as malformed, a near miss of its ID (`U-1` with a
  // non-breaking hyphen), is that one finding: each COVERED row citing U-1 failed again as citing
  // an unknown that does not exist, five more fails for one character (independent audit 2026-11-04,
  // FP-037 (B-7), its case T10). Those rows are judged once the ID is written as the table's are.
  const misspelt = new Set(corpus.problems.filter((p) => p.kind === 'malformed-id' && p.artifact === PATHS.discovery)
    .flatMap((p) => nearMissIds(p.row).filter((m) => m.text === p.row).map((m) => m.id)));
  // A contract that holds no unknown - missing, unread, its table lost - is one cause, which discovery-contract fails by its
  // name. Each citation in the map failed again under it as naming an unknown that does not exist, 18 of them for the kit's
  // own corpus with its DISCOVERY.md away (independent audit 2026-11-04, sections 4 and 7). They are one finding then. Where
  // hygiene names a near miss of an ID there, the unknowns are read once it is written right, and each citation stands alone.
  const noneRead = !unknownIds.size && !misspelt.size;
  const uncheckable = [];
  for (const row of corpus.subtopics) {
    if (row.status === 'GAP' || !row.status) {
      out.push(finding('fail', 'subtopic-coverage', 'gap',
        `${row.id} (${row.text}) is ${row.status || 'unstatused'} - a GAP is the shape of a question nobody asked`,
        { row: row.id, line: row.line }));
      continue;
    }
    if (row.status === 'DISMISSED') {
      if (!seenText(row.coveredBy).trim()) {
        out.push(finding('fail', 'subtopic-coverage', 'dismissed-without-reason',
          `${row.id} is DISMISSED with no reason${row.coveredBy.trim() ? ' that GitHub shows' : ''} - a dismissal without a reason is a silent gap wearing a label`,
          { row: row.id, line: row.line }));
      }
      continue;
    }
    if (row.status === 'COVERED') {
      const cited = row.cites.filter((id) => /^U-\d+$/i.test(id));
      if (!cited.length) {
        out.push(finding('fail', 'subtopic-coverage', 'covered-without-citation',
          `${row.id} is COVERED but cites no U-## unknown${nearMissNote(row.coveredBy, 'U', 'Covered by')}`, { row: row.id, line: row.line }));
      }
      const unknown = cited.filter((id) => !unknownIds.has(id.toUpperCase()) && !misspelt.has(id.toUpperCase()));
      if (noneRead) {
        if (unknown.length) uncheckable.push(row);
        continue;
      }
      for (const id of unknown) {
        out.push(finding('fail', 'subtopic-coverage', 'covered-by-unknown-that-does-not-exist',
          `${row.id} cites ${id}, which is not a row in ${PATHS.discovery}`, { row: row.id, line: row.line }));
      }
      continue;
    }
    out.push(finding('fail', 'subtopic-coverage', 'status',
      `${row.id} has status "${row.status}" - must be COVERED, DISMISSED, or GAP`, { row: row.id, line: row.line }));
  }

  for (const { dimension } of coverageOfUniversals(corpus.subtopics).missing) {
    out.push(finding('fail', 'subtopic-coverage', 'dimension-omitted',
      `the universal dimension "${dimension.name}" (${dimension.id}) appears nowhere in ${PATHS.map} - dismissing is fine, omitting is not`));
  }

  if (uncheckable.length) {
    out.push(finding('fail', 'subtopic-coverage', 'covered-by-unknown-that-does-not-exist',
      `${uncheckable.length} COVERED row${uncheckable.length === 1 ? '' : 's'} of ${PATHS.map} cite${uncheckable.length === 1 ? 's' : ''} unknowns, and no unknown is read from ${PATHS.discovery}, so none can be looked up - `
      + 'discovery-contract names what is wrong there; put that right first', { row: uncheckable[0].id, line: uncheckable[0].line }));
  }
  if (!out.length) out.push(finding('pass', 'subtopic-coverage', 'coverage', `${corpus.subtopics.length} subtopics, every universal dimension present`));
  return out;
}

// ---------------------------------------------------------------- 8. capture-completeness

/** A recorded render review must say what was checked; this is the floor that makes it mean something. */
const MIN_RENDER_REVIEW = 30;

/** How many render-failure notices this capture's page printed, or 0. */
function renderFailureMarkers(corpus, capture) {
  return corpus.captures.renderFailures?.get(capture.file) ?? 0;
}

const RENDER_REVIEW_RE = /\[render-reviewed:\s*([^\]]*)\]/i;

/**
 * The reviewer's note that a capture's render-failure notice was checked out, read from
 * the EVIDENCE row that cites the capture - never from the capture itself, which the
 * ledger hashes whole.
 */
function renderReviewNote(corpus, capture) {
  for (const row of corpus.evidence) {
    if (captureOf(corpus, row)?.file !== capture.file) continue;
    const match = RENDER_REVIEW_RE.exec(String(row.finding ?? ''));
    if (match) return match[1].trim();
  }
  return '';
}


function captureCompleteness(corpus) {
  const out = [];
  for (const unknown of corpus.unknowns) {
    if (unknown.status !== 'CLOSED') continue;
    const rows = unknown.cites
      .map((id) => corpus.evidence.find((e) => e.id.toUpperCase() === id.toUpperCase()))
      .filter(Boolean);
    if (!rows.length) continue;
    const captures = rows.map((row) => captureOf(corpus, row)).filter(Boolean);
    if (!captures.length) continue;
    if (captures.every((c) => c.completeness === 'partial')) {
      const omitted = captures.map((c) => c.omitted).filter(Boolean).join('; ');
      out.push(finding('warn', 'capture-completeness', 'partial-only',
        `${unknown.id} rests solely on partial captures${omitted ? ` (omitted: ${omitted})` : ''}`,
        { row: unknown.id, line: unknown.line }));
    }
  }
  for (const capture of corpus.captures.entries) {
    if (capture.completeness === 'partial' && !capture.omitted) {
      out.push(finding('warn', 'capture-completeness', 'partial-unnamed',
        `${capture.file} is graded partial but does not say what was omitted`, { file: capture.file }));
    }
  }

  // A page that SAYS it failed to render, in its own words.
  //
  // `completeness` grades the TRANSPORT - how much of the response arrived - and a page
  // whose body is built by script arrives whole and empty. That gap was found the hard way:
  // a GitHub Discussion graded `full` while carrying page furniture and no discussion.
  //
  // This does NOT claim a capture is empty, and the distinction is the whole reason it is
  // worded the way it is. Measured over the 60 captures in this repository, four carry such
  // a marker and THREE OF THOSE WERE USED AND CITED - GitHub renders the main content while
  // some side widget fails. So the honest finding is "part of this page reported a failure,
  // confirm the text you cite actually arrived", which was true in all four cases.
  //
  // Detecting emptiness itself was attempted and abandoned; ADR-0037 records the
  // measurements, because both obvious heuristics fail in opposite directions.
  // Only a capture some unknown cites (through its EVIDENCE row) gets the instruction: on a
  // context-only row there is no cited text to confirm, and every phase-0 map collects
  // such pages (ADR-0099). An uncited capture is hygiene's to report, not this check's.
  const citedFiles = new Set();
  for (const unknown of corpus.unknowns) {
    for (const id of unknown.cites ?? []) {
      const row = corpus.evidence.find((e) => e.id.toUpperCase() === String(id).toUpperCase());
      const file = row ? captureOf(corpus, row)?.file : null;
      if (file) citedFiles.add(file);
    }
  }
  for (const capture of corpus.captures.entries) {
    if (!citedFiles.has(capture.file)) continue;
    const hits = renderFailureMarkers(corpus, capture);
    if (!hits) continue;

    // The finding is a REVIEW INSTRUCTION - "confirm the text you cite is present" - so it
    // has to be closable by having done the review. Same bargain `completeness: partial`
    // strikes with `omitted:`: you may say the shortfall is accounted for, and you must say
    // what you checked. Without it the warning stands forever on three captures this
    // repository actively relies on, and a permanent warning is one nobody reads.
    //
    // THE NOTE LIVES ON THE EVIDENCE ROW, NOT IN THE CAPTURE'S FRONT-MATTER, and the reason
    // is worth keeping: `verifyLedger` hashes the WHOLE capture file, front-matter included.
    // Annotating a capture would break `body-unmodified` and fail the chain. A capture is
    // evidence and stays byte-immutable; a reviewer's judgement about it is corpus prose,
    // and corpus prose is where judgements already live (the unknown's status, the map's
    // DISMISSED reason). The first design put it in front-matter and the ledger refused it.
    const reviewed = renderReviewNote(corpus, capture);
    if (reviewed.length >= MIN_RENDER_REVIEW) {
      out.push(finding('pass', 'capture-completeness', 'partial-render-reviewed',
        `${capture.file} prints ${hits} render-failure notice(s), and the review is recorded: ${reviewed}`,
        { file: capture.file }));
      continue;
    }
    // The instruction names the EVIDENCE row on purpose. It used to say "a `renderReview:`
    // front-matter line", which is the one place the note must NOT go - the paragraph above
    // explains why, and the message contradicted it. A reviewer who followed it literally
    // got a BLOCKING `provenance/body-unmodified` failure and kept this warning, because
    // editing a capture breaks the hash recorded at fetch. Measured, not reasoned: doing
    // exactly what the old text said turned a 1-warning PASS into a 1-blocking FAIL.
    out.push(finding('warn', 'capture-completeness', 'partial-render',
      `${capture.file} contains ${hits} render-failure notice(s) from the page itself - `
      + 'it arrived whole, so `completeness` cannot see this. Confirm the text cited from it is '
      + `present, then write \`[render-reviewed: what you checked]\` (at least ${MIN_RENDER_REVIEW} `
      + 'characters) into the Finding cell of an EVIDENCE row that cites this capture. Do not edit '
      + 'the capture: the ledger hashes it whole, front-matter included'
      + (reviewed ? ` (the current note gives only "${reviewed}")` : ''),
      { file: capture.file }));
  }
  if (!out.length) out.push(finding('pass', 'capture-completeness', 'completeness', 'no closed unknown rests on a partial capture alone'));
  return out;
}

// ---------------------------------------------------------------- 9. evidence-supersession

/**
 * A refresh must trigger CLAIM REVIEW, not a silent substitution (ADR-0026).
 *
 * Re-collecting a page adds a new row and leaves the old one standing, still cited. The
 * claim above it was written against bytes that are no longer what the source says, and
 * nothing asked anybody to re-read it - so `--refresh-days` produced a fresher capture
 * and left the citation pointing at the stale one, which is the shape of a claim that
 * quietly stops being true.
 *
 * The old capture is KEPT - it is history, and evidence is irreplaceable. What is refused
 * is a superseded row still carrying an unknown.
 */
/**
 * Which rows have been replaced by a fresher capture of the same URL.
 *
 * Extracted 2026-09-20 because three checks need the same answer and two of them were
 * getting it wrong by not asking. `evidence-supersession` computed it privately, while
 * `transport-provenance` and `hygiene` knew nothing about ADR-0026 and warned about the
 * exact state that ADR REQUIRES: two rows for one URL, the older one kept as history.
 *
 * Returns `Map<upper-cased old id, the row that replaced it>`.
 */
export function supersededRows(corpus) {
  const byUrl = new Map();
  for (const row of corpus.evidence) {
    if (!row.url) continue;
    const key = urlKey(row.url);
    if (!byUrl.has(key)) byUrl.set(key, []);
    byUrl.get(key).push(row);
  }

  // On ONE date the ledger decides, as `newer` (corpus.mjs) decides for the collector: the row
  // whose capture the later fetch wrote is current, a capture no fetch recorded ranks below
  // every one a fetch did, and only among those does the table's order still break the tie.
  // Until 2026-10-03 (output-reliability audit, G4) the sort was by date alone and a same-day
  // tie fell to the stable sort's TABLE ORDER: with A fetched, then B, then A again - the
  // third fetch reusing A's file - the collector held A current while this said B had
  // superseded it, and swapping two evidence rows swapped the verdict.
  // The date is the capture's, as freshness is judged (`freshnessDay`), not the table cell's:
  // ordered by the cell, one edit to an older row's date made the gate fail the genuinely
  // newest row for citing a "superseded" capture and told the operator to cite the older one
  // (found 2026-10-03, review of G4 and G8).
  const rank = ledgerRank(corpus.ledger?.entries);
  const rankOf = (row) => rank.get(row.raw || captureOf(corpus, row)?.file) ?? -1;

  const superseded = new Map();
  for (const rows of byUrl.values()) {
    if (rows.length < 2) continue;
    const ordered = [...rows].sort((a, b) => compareText(freshnessDay(corpus, a), freshnessDay(corpus, b)) || (rankOf(a) - rankOf(b)));
    const current = ordered[ordered.length - 1];
    // A row is never superseded by itself: a row pasted twice read "E-01 has been superseded
    // by E-01" (found 2026-09-27). The duplicate ID is hygiene's to name.
    for (const row of ordered.slice(0, -1)) {
      if (row.id.toUpperCase() !== current.id.toUpperCase()) superseded.set(row.id.toUpperCase(), current);
    }
  }
  return superseded;
}

/** Is this row superseded AND relied on by nothing? Then it is history, and silent. */
function isReleasedHistory(corpus, row, superseded = supersededRows(corpus)) {
  if (!superseded.has(row.id.toUpperCase())) return false;
  return !corpus.unknowns.some((u) => u.cites.some((c) => c.toUpperCase() === row.id.toUpperCase()));
}

/**
 * The page behind a cited row, when a later refresh found it gone (ADR-0194): `{ status, day }`,
 * or null.
 *
 * A refresh the page answered 404 or 410 writes an `op: 'fail'` ledger entry and nothing else -
 * no capture, no row - so `supersededRows`, which sees rows, saw no replacement, the old row
 * stayed current, and a claim resting on a deleted page passed the gate: the quiet failure
 * ADR-0026 exists to prevent (found 2026-10-25, plan v0.4 §8).
 *
 * Gone means: after the scrape that wrote the row's capture the ledger records a failure for the
 * row's URL (by urlKey, whichever transport ran it) that the collector's own `standingFailure`
 * reads as gone, and no scrape of that URL since. A later failure of another kind - a 503, a
 * timeout, a rate limit, a refusal - got no page either and ends nothing: until 2026-12-24 only
 * the URL's last entry was read, so running the collector again on a bad day turned the gate green
 * (Fable's review, F-41). "Since" and "after" are ledger POSITION, not the
 * entries' dates: the ledger is append-only and hash-chained, so its order is the order the
 * fetches happened, while until 2026-10-04 a scrape entry carried midnight of its day and a
 * fail the real time, so dates put a morning 404 after the scrape that followed it. A page that
 * came back - a scrape after the 404 - is current again, and a refresh that replaced the row is
 * `cites-superseded-row`'s to report. So is a page that moved: a later scrape that ASKED for the
 * row's URL and got content, wherever it landed, ends the gone state, and the move is judged
 * instead (ADR-0193 decision 8). That scrape is filed under the landed URL, so until 2026-10-26
 * the earlier 404 stayed the last word and the reader was told a
 * moved page was gone (G1-fix review 1, C). A row whose capture no fetch recorded has no scrape to be
 * after; provenance fails it already. A blank Raw cell is the capture its URL names, as
 * `supersededRows` ranks it.
 *
 * A row whose Finding names the status itself has said so, and is not flagged: the exemption
 * `raw-error-status` makes for a corpus that cites a 404 on purpose (a string check).
 *
 * `findingExempts: false` asks only the ledger's question - did the newest fetch after this
 * row's capture find the page gone - for the quote recheck (ADR-0193). Its question is whether
 * any capture of the page is current, and the old row's Finding cannot answer it: with the
 * exemption, a row whose Finding named "HTTP 404" as content passed `quote-survived-refresh`
 * with no finding at all on a page the newest fetch found gone (found 2026-10-25, U8 review F3).
 * Dropping it there costs nothing in the case the exemption exists for, a row that documents an
 * error page: the recheck runs only where a row N replaced it, and a fetch the page answered with
 * an error writes no N (the collector refuses error pages since 2026-09-28) or, kept before
 * that, an error-page capture the recheck reopens anyway. `cites-gone-page` keeps the exemption.
 */
function goneAfterScrape(corpus, row, rank, fetches, { findingExempts = true } = {}) {
  if (!row?.url) return null;
  const own = rank.get(row.raw || captureOf(corpus, row)?.file);
  if (own === undefined) return null;
  const gone = goneSince(corpus, row.url, own, fetches);
  if (!gone || (findingExempts && new RegExp(`\\b${gone.status}\\b`).test(row.finding))) return null;
  return gone;
}

/**
 * ADR-0194's ledger question for one URL, with no row in it: is there a fail filed under `url`
 * (by urlKey) that `goneStatus` reads as gone, after ledger position `after`, with no scrape
 * that landed on `url` or asked for it since? `{ status, day }` of the last, or null. `goneAfterScrape` asks it of a row's URL
 * after the row's capture; a moved citation also asks it of the address the move came through,
 * after the move, and an ordinary refresh of the address its replacement's own fetch asked for,
 * after that fetch (`goneThroughOwnAsk`; ADR-0193 decision 8).
 */
function goneSince(corpus, url, after, fetches) {
  const key = urlKey(url);
  const at = fetches.gone.get(key) ?? -1;
  if (at <= after || at < Math.max(fetches.landedScrape.get(key) ?? -1, fetches.askedScrape.get(key) ?? -1)) return null;
  const entry = corpus.ledger.entries[at];
  return { status: goneStatus(entry.error), day: String(entry.at ?? '').slice(0, 10) };
}

/**
 * The gone state of the address a row's own fetch asked for, after that fetch, when it is not the
 * row's URL (urlKey) - a row captured through a redirect: `{ status, day, place }` or null. A
 * failure is filed under the address it asked for, so `goneAfterScrape`, which reads the row's
 * URL, never sees it. The ordinary refresh's twin of movedCitation's `goneThrough` (found
 * 2026-11-01, PR review round 4, BR4-1); like it, only the quote recheck's reason reads it.
 */
function goneThroughOwnAsk(corpus, row, rank, fetches) {
  if (!row?.url) return null;
  const own = rank.get(row.raw || captureOf(corpus, row)?.file);
  if (own === undefined) return null;
  const asked = requestedUrl(corpus.ledger?.entries?.[own]?.cmd);
  if (!asked || urlKey(asked) === urlKey(row.url)) return null;
  const gone = goneSince(corpus, asked, own, fetches);
  return gone && { ...gone, place: `${asked}, the address ${row.id}'s own fetch asked for,` };
}

/**
 * The ledger's positions, keyed once per corpus, each urlKey -> its LAST position:
 * - `last`: each URL's last scrape-or-fail entry, by the URL it was filed under;
 * - `gone`: each URL's last failure that found the page gone (`goneStatus`), by the same URL;
 * - `landedScrape`: each URL's last scrape, by the URL it landed on (its `url`);
 * - `askedScrape`: each URL's last scrape, by the URL it asked for (`requestedUrl` of its
 *   command; a command naming no URL is read as asking for where it landed).
 * No failure enters the last two: it is ADR-0194's (gone) or changes nothing, never a
 * move. Until 2026-10-26 a move was found by walking the ledger once per citation, three URL
 * parses a step (G1-fix review 1, F: 4 s at 1000 entries and 300 citations).
 */
function fetchIndex(entries) {
  const last = new Map();
  const gone = new Map();
  const landedScrape = new Map();
  const askedScrape = new Map();
  (entries ?? []).forEach((e, i) => {
    if ((e?.op !== 'scrape' && e?.op !== 'fail') || !e.url) return;
    const landed = urlKey(e.url);
    last.set(landed, i);
    if (e.op === 'fail' && goneStatus(e.error) !== null) gone.set(landed, i);
    if (e.op !== 'scrape') return;
    landedScrape.set(landed, i);
    askedScrape.set(urlKey(requestedUrl(e.cmd) || e.url), i);
  });
  return { last, gone, landedScrape, askedScrape };
}

/**
 * The refresh that asked for a cited row's page and landed on another one (ADR-0193 decision 8):
 * `{ asked, landed, day, file, at, through, row }` - `at` the move's ledger position; `through`
 * the row's URL when the move asked for the address the row's own fetch asked for instead of it,
 * else null; `row` the evidence row naming the landed capture, or null - or null when the page
 * did not move.
 *
 * A fetch that follows a redirect records where the bytes came from as its `url`, and the
 * collector files the new row under that URL, so `supersededRows`, which joins rows by urlKey,
 * never joined it to the cited row: no recheck, no reopen, and a green gate over a page that no
 * longer said what was quoted (found 2026-10-26, Stage 7 gap audit, gap 1). The ledger keeps the
 * other half of the pair, the URL the fetch asked for, in its command (`requestedUrl`); this
 * joins on that, and `supersededRows` is left as it is, because transport-provenance, hygiene,
 * evidence-context and the handoff read it (plan v0.4 §7.4).
 *
 * Moved means: the LAST scrape after the row's own (ledger position, as `goneAfterScrape`
 * orders) that asked for the row's URL or landed on it - urlKey throughout - landed elsewhere.
 * When no scrape since the row's own has done either, the last that asked for the URL the row's
 * OWN fetch asked for is read instead. That join covers a row first captured through a redirect
 * (its URL is where it landed; its refreshes ask the plan's old address): by the owner's ruling
 * of 2026-10-26 ("Cover them"), after the G1-fix review found such a row's moves silent (B). It
 * also closes gap 4's shape without any fact about what a transport records on a redirect. It
 * comes second, not as an equal: until the G1-fix review 2 (R2-1, R2-5) the latest of the
 * three joins won, so a later move of the old address was judged over the row's own URL - a
 * pass where the row's URL had lost the quote, a reopen where it had kept it. A later scrape that
 * landed on the row's URL - the page came back, or a refresh through the redirect again - is the
 * last word and an ordinary refresh, `supersededRows`' to judge, or `unnamedRefresh`'s when no
 * row names its capture: wider than "asked for", and said so in ADR-0193
 * decision 8. Only scrapes count (`fetchIndex`). A trailing slash or `www.` is one urlKey, so not
 * a move.
 */
function movedAfterScrape(corpus, row, rank, fetches) {
  if (!row?.url) return null;
  const own = rank.get(row.raw || captureOf(corpus, row)?.file);
  if (own === undefined) return null;
  const key = urlKey(row.url);
  const entries = corpus.ledger?.entries ?? [];
  const askedOwn = urlKey(requestedUrl(entries[own]?.cmd) || row.url);
  // The row's own URL first: the address its own fetch asked for is read only when nothing has
  // asked for or landed on the row's URL since its capture (G1-fix review 2, R2-1 and R2-5).
  const atKey = Math.max(fetches.landedScrape.get(key) ?? -1, fetches.askedScrape.get(key) ?? -1);
  const at = atKey > own ? atKey : (fetches.askedScrape.get(askedOwn) ?? -1);
  if (at <= own) return null;
  const last = entries[at];
  if (urlKey(last.url) === key) return null;
  // The row naming the landed capture, the last in table order (two rows naming one capture are
  // hygiene's to report). Never the cited row itself: its capture's scrape is at or before its
  // rank, and this one is after it.
  const file = rawPath(last.raw);                 // as a Raw cell is read (ADR-0248)
  const named = corpus.evidence.filter((r) => file && r.raw === file);
  const asked = requestedUrl(last.cmd) || last.url;
  return {
    asked, landed: last.url, day: String(last.at ?? '').slice(0, 10), file, at,
    through: urlKey(asked) === key ? null : row.url,
    row: named.length ? named[named.length - 1] : null,
  };
}

/**
 * The newest capture of a cited row's page, kept by a later refresh of its URL, when no evidence row names it:
 * `{ file, day }`, or null. A refresh of a changed page writes a capture, a ledger entry and a row, and
 * `supersededRows` reads rows alone: with that one row deleted the old row was current again, and a claim the kit's
 * own ledger shows replaced passed (Fable's review, 2026-12-24, F-17). Asked of a page that has not moved since
 * (`movedAfterScrape`, which judges the capture it landed on). `named` holds the captures the rows name, each by its
 * `spellingKey`: a Raw cell that spells one otherwise names it, and is `raw-spelling`'s to report. A refresh that found the
 * same text replaced nothing: the hashes of the two files differ by the day they hold, so it is the text below that is
 * compared (the phase-2 review of the reader, 2026-12-26, F7). Nor did one that found the text of `current`, the row that
 * replaced this one, whose capture the quotes are judged against then: a run writes no row for it (`leftOut`), and the message named that run
 * (the last review before the push, 2026-12-27, finding 9). The last row of the table is not always that one: a page that changed and changed
 * back on one day leaves the changed page's row last, and the cited row current.
 */
function unnamedRefresh(corpus, row, current, rank, fetches, named, compared) {
  if (!row?.url) return null;
  const own = rank.get(row.raw || captureOf(corpus, row)?.file);
  const at = fetches.landedScrape.get(urlKey(row.url)) ?? -1;
  if (own === undefined || at <= own) return null;
  const { [own]: was, [at]: now } = corpus.ledger.entries;
  const file = rawPath(now.raw);
  if (!file || named.has(spellingKey(file)) || (was.bodySha256 && was.bodySha256 === now.bodySha256)
    || sameText(compared, rawPath(was.raw), file)) return null;
  if (corpus.captures.byFile.has(current?.raw) && sameText(compared, current.raw, file)) return null;
  return { file, day: String(now.at ?? '').slice(0, 10) };
}

// What the recheck can say, and what it cannot: it ends every pass and every reopen of a
// superseded citation (ADR-0193), so no reader takes a pass, or a reopen's reason, for more than
// it measured. Until 2026-10-25 (U8 review F2) it ended reopens only, and the pass - shown with
// --show-pass and in --json, not in preflight's default output - did not carry it.
const REFRESH_LIMIT = 'Refresh confirmation detects whether the quoted words are still in the new capture, never whether the claim is still true.';

/**
 * The body of the capture a row's Raw cell NAMES (`ownCapture`): `{ capture, body }`, or
 * `{ problem }` saying why there is nothing to read. Never `captureOf`'s fallback for a blank
 * cell - the URL's newest capture - because for an old row that IS the replacement's capture,
 * and the old quote would be "found" in the very page it is compared with (plan v0.4 §2). A
 * file that is gone or unreadable is a problem, never an empty page that "lacks" the words.
 */
function namedCaptureBody(corpus, row, compared) {
  if (!row.raw) return { problem: `${row.id} names no capture in its Raw cell, and the recheck reads only the capture a row names` };
  const capture = ownCapture(corpus, row);
  // Read once for the check call, however many citations recheck it, and compared as
  // `compared.of(capture.file)`, normalized once too, only when a quote is (ADR-0217).
  if (!capture || !compared.readable(capture.file)) return { problem: `${row.id} names ${row.raw}, which is not on disk or could not be read as a capture` };
  return { capture };
}

/** The ledger's scrape that wrote `file` - the position `ledgerRank` gives it - or null. */
function scrapeOf(corpus, rank, file) {
  const at = rank.get(file);
  return at === undefined ? null : corpus.ledger.entries[at];
}

/**
 * Why a quote found in the old row's capture is missing from the replacement's, as far as the
 * ledger can tell (plan v0.4 §7.3; Testimonium's drift attribution). It only EXPLAINS a reopen:
 * it is asked after the reopen is decided and can never turn one into a pass, because here the
 * risky output is the pass - it removes a re-read. The first cause that matches is named, from
 * fields the ledger and the capture already carry. Unmeasured: when ADR-0193 was written no real
 * refresh had lost a quote.
 */
function driftAttribution(corpus, rank, old, replacement, capture) {
  const was = scrapeOf(corpus, rank, old.raw);
  const now = scrapeOf(corpus, rank, replacement.raw);
  // The ledger hashes the whole capture file, so equal hashes are one file's bytes, and a quote
  // found in one is found in the other: an honest corpus never gets here. Equal hashes over
  // files that differ mean a capture was edited after its fetch, which provenance fails.
  if (was?.bodySha256 && was.bodySha256 === now?.bodySha256) {
    return 'The ledger records the same bytes for both captures, yet the words are in one and not the other: '
      + 'one of them was changed after its fetch, and provenance names which.';
  }
  if (was?.sourceSha256 && was.sourceSha256 === now?.sourceSha256) {                 // ADR-0140
    return 'The page\'s source is unchanged; the capture differs because the conversion did. '
      + 'This is not a defect in your research. Re-read before concluding anything about the page.';
  }
  const before = was?.transport || ownCapture(corpus, old)?.transport || '';
  const after = now?.transport || capture.transport || '';
  if (before && after && before !== after) {
    return `Captured by ${before} then, ${after} now. A transport change alone can lose a quote.`;
  }
  if (capture.completeness === 'partial' || now?.completeness === 'partial') {
    const omitted = capture.omitted || now?.omitted || '';
    return `${replacement.id}'s capture is partial; the words may be in the part not captured${omitted ? `: ${omitted}` : ''}.`;
  }
  if (capture.bytes < MIN_CAPTURE_CHARS) {
    return `${replacement.id}'s capture is ${capture.bytes} bytes, too thin to tell. The recheck could not look. This is not evidence the words are gone.`;
  }
  return 'The page changed, or the converter changed without being recorded. Both are possible.';
}

/**
 * The quote-level recheck of one citation of a superseded row (ADR-0193, plan v0.4 §7.1):
 * `{ survived: true, file }`, or `{ reason }` to reopen.
 *
 * One state passes: every usable quote anchor of the old row - quote-too-short excluded, measured
 * on the compared text (ADR-0191) - is found in the old row's OWN capture (the baseline,
 * Testimonium's rule: a quote its own page never held proves nothing about the new one) and in
 * the replacement row's OWN capture body, which is readable and not an HTTP error page. Every
 * other state is a reason to reopen, and a state added later defaults to one: the pass is the
 * output that removes a re-read. The first such state is ADR-0194's: a refresh after the
 * replacement found the page gone (`gone`, asked without ADR-0194's Finding exemption), and a
 * page that is gone is not one whose words survived, whatever its last capture held.
 */
function quoteRecheck(corpus, rank, id, replacement, gone, compared) {
  const old = corpus.evidence.find((row) => row.id.toUpperCase() === id.toUpperCase());
  if (!old) return { reason: `${id} is not in the evidence table, so it has nothing to recheck.` };
  const anchors = quoteAnchors(old.finding);
  if (!anchors.length) return { reason: `${old.id} carries no quote to recheck.` };
  // Refused by `citations` and never compared (ADR-0217), too short or not, so it cannot vouch for
  // a refresh either: a state the recheck cannot judge reopens.
  const crowded = anchors.find((anchor) => quoteTooManyFragments(anchor));
  if (crowded) {
    return { reason: `${old.id}'s quote "${quoteOpening(crowded.quote)}" holds ${crowded.fragments.length} fragments, more than `
      + `the ${MAX_QUOTE_FRAGMENTS} a quote may hold (quote-too-many-fragments), so it is not compared and cannot be rechecked.` };
  }
  const usable = anchors.filter((anchor) => !quoteTooShort(anchor));
  if (!usable.length) return { reason: `Every quote ${old.id} carries is too short to anchor anything (quote-too-short), so none can be rechecked.` };
  if (gone) return { reason: `A refresh on ${gone.day} found ${gone.place ?? 'the page'} gone (HTTP ${gone.status}), so no capture of it is current.` };

  const baseline = namedCaptureBody(corpus, old, compared);
  if (baseline.problem) return { reason: `${baseline.problem}, so its quote has no baseline to recheck.` };
  // The first usable quote not found in `file`, with how it stands there.
  const lostIn = (file) => usable.map((anchor) => ({ quote: anchor.quote, place: quotePlace(anchor, compared.of(file)) })).find(({ place }) => place !== 'found');
  const unfounded = lostIn(baseline.capture.file);
  if (unfounded) {
    return { reason: `${old.id}'s quote "${unfounded.quote}" ${PLACE[unfounded.place]} its own capture ${baseline.capture.file}, so it has no baseline to recheck against.` };
  }

  const fresh = namedCaptureBody(corpus, replacement, compared);
  if (fresh.problem) return { reason: `${fresh.problem}, so the recheck could not look.` };
  const file = fresh.capture.file;
  // An error page kept as a capture (before 2026-09-28) can hold the words - a cached copy, a
  // "this page has moved" notice quoting it - and is still not the page.
  //
  // A status that is there and is not a number - "404 Not Found", "HTTP 404", a quoted "404" in
  // the header - cannot say it is not one. Number() reads all of them as NaN, and until
  // 2026-10-26 (Phase 4b breaker, F2) NaN counted as "not an error page", so such a capture
  // holding the old words passed. The Firecrawl adapter keeps a string status as it came, and
  // the collector reads it with the same Number() and keeps the page. An empty status says
  // nothing either way and is read as before (5 committed captures carry one).
  const statusText = String(fresh.capture.statusCode ?? '').trim();
  const status = Number(statusText);
  if (statusText && !Number.isInteger(status)) {
    return { reason: `${replacement.id}'s capture ${file} records its HTTP status as "${statusText}", which is not a number, `
      + 'so the recheck cannot tell whether it is an error page - and words found on an error page are not the page\'s.' };
  }
  if (Number.isInteger(status) && status >= 400) {
    return { reason: `${replacement.id}'s capture ${file} is an HTTP ${status} page - words found on an error page are not the page's.` };
  }
  const lost = lostIn(file);
  if (!lost) return { survived: true, file };
  return { reason: `${old.id}'s quote "${lost.quote}" ${PLACE[lost.place]} ${replacement.id}'s capture ${file}. `
    + driftAttribution(corpus, rank, old, replacement, fresh.capture) };
}

/**
 * The finding for a citation whose page a refresh found at another URL (ADR-0193 decision 8): never
 * silent. When an evidence row names the landed capture, the recheck runs against the current row
 * of the landed URL - that row, or the row that has since superseded it - as the replacing row,
 * and only every usable quote found there, with none of the three addresses below found gone,
 * passes `quote-survived-refresh`; every other outcome, and a landed capture no row names, reopens
 * `cites-superseded-row`. Both name the
 * move - asked for X, landed on Y - because the reader must judge whether Y is still the page the
 * claim was about, which no string check can, and both end with the limit line.
 */
function movedCitation(corpus, rank, unknown, id, moved, goneOwn, superseded, fetches, compared) {
  const move = `the refresh${moved.day ? ` on ${moved.day}` : ''} asked for ${moved.asked}`
    + (moved.through ? ` - the address ${id}'s own fetch asked for before it landed on ${moved.through} -` : '')
    + ` and landed on ${moved.landed}, a different page`;
  // The landed row may itself have been refreshed since - the next step after seeing a move is to
  // collect the new address directly - so the recheck is against the newest row of that address,
  // as an ordinary refresh's is (G1-fix review 1, A: a superseded capture had passed).
  const current = moved.row ? superseded.get(moved.row.id.toUpperCase()) ?? moved.row : null;
  const recorded = !current ? '' : current === moved.row ? `recorded as ${moved.row.id}`
    : `recorded as ${moved.row.id} and since superseded by ${current.id}`;
  const fields = { row: unknown.id, line: unknown.line, superseded: id, ...(current ? { by: current.id } : {}), asked: moved.asked, landed: moved.landed };
  // Gone is read at three addresses, each by ADR-0194's rule: the row's own URL; where the move
  // landed, after the current row's capture there (G1-fix review 2, R2-2: a direct fetch of that
  // address that answered 404 is filed under it, and the move had passed on a page found gone);
  // and, for a move that came through the address the row's own fetch asked for, that address
  // after the move (R2-3). A failure is filed under the address it asked for, so the row's own
  // URL never sees the last two. Only this reason reads them: `cites-gone-page` stays the row URL's.
  const goneLanded = current ? goneAfterScrape(corpus, current, rank, fetches, { findingExempts: false }) : null;
  const goneThrough = moved.through ? goneSince(corpus, moved.asked, moved.at, fetches) : null;
  const gone = goneOwn
    ?? (goneLanded && { ...goneLanded, place: `${current.url}, where the page landed,` })
    ?? (goneThrough && { ...goneThrough, place: `${moved.asked}, the address the move asked for,` });
  // The landed page can move on in turn - asked for directly, it now lands somewhere else. A move
  // of a move is not followed, so it never passes (found 2026-10-26, G1-fix builder round 3: it
  // passed on the first landing's capture, and after a 404 there the ask that moved on cleared
  // the gone state above as well). The finding is a reopen naming the second move.
  const onward = current && !gone ? movedAfterScrape(corpus, current, rank, fetches) : null;
  const recheck = !current ? null
    : onward ? { reason: `${current.url} has moved on since: the refresh${onward.day ? ` on ${onward.day}` : ''} asked for ${onward.asked} `
      + `and landed on ${onward.landed}. A move after a move is not followed, so ${current.id}'s capture is not rechecked.` }
    : quoteRecheck(corpus, rank, id, current, gone, compared);
  if (recheck?.survived) {
    return finding('pass', 'evidence-supersession', 'quote-survived-refresh',
      `${id}'s quoted words occur in ${current.id}'s capture ${recheck.file}, and ${move}, ${recorded}. `
      + `That says the words survived, not that the claim still holds. Re-read ${current.id} when you next touch ${unknown.id}. `
      + REFRESH_LIMIT,
      { ...fields, capture: recheck.file });
  }
  return finding('fail', 'evidence-supersession', 'cites-superseded-row',
    `${unknown.id} rests on ${id}, and ${move}, `
    + (current ? `${recorded}. ` : `and no evidence row names its capture ${moved.file}, so give it one. `)
    + `Re-read it, then ${MOVE_THE_CITATION}`
    + (recheck ? `${recheck.reason} ` : '') + REFRESH_LIMIT,
    fields);
}

// How a capture that no evidence row names gets its row without a run.
const BY_HAND = 'by hand with the page\'s URL, the capture\'s date and that file in the Raw cell';

// What ends a reopened citation. A reason recorded with the citation left where it was ended nothing, in whichever place it was written, though
// the words offered it (the phase-2 review of the reader, 2026-12-26, F26; ADR-0026, amended).
const MOVE_THE_CITATION = 'move the citation to it, and record there why the earlier reading still holds, if it does. ';

function evidenceSupersession(corpus) {
  const out = [];
  const superseded = supersededRows(corpus);
  const rank = ledgerRank(corpus.ledger?.entries);
  const fetches = fetchIndex(corpus.ledger?.entries);
  // Every capture the quote recheck compares, read and normalized once for this call (ADR-0217).
  const compared = capturesToCompare(corpus);
  // The first row under each ID, as a find would return it, looked up once per citation, not scanned.
  const byId = new Map();
  for (const e of corpus.evidence) if (!byId.has(e.id.toUpperCase())) byId.set(e.id.toUpperCase(), e);
  const rowOf = (id) => byId.get(id.toUpperCase());
  const named = new Set(corpus.evidence.map((e) => spellingKey(e.raw || captureOf(corpus, e)?.file)));

  // A citation of a superseded row reopens (ADR-0026) unless its quoted words survived the
  // refresh (ADR-0193). Either way the citation stays where it is: moving it is the act of
  // somebody who re-read the page.
  for (const unknown of corpus.unknowns) {
    for (const id of unknown.cites) {
      // A refresh that asked for the row's page and landed on another URL (ADR-0193 decision 8)
      // is the newest word on that page, so it is judged before - and instead of - any earlier
      // refresh that superseded the row by URL.
      const moved = movedAfterScrape(corpus, rowOf(id), rank, fetches);
      const unnamed = moved ? null : unnamedRefresh(corpus, rowOf(id), superseded.get(id.toUpperCase()), rank, fetches, named, compared);
      if (unnamed) {
        out.push(finding('fail', 'evidence-supersession', 'cites-superseded-row',
          `${unknown.id} rests on ${id}, and the refresh on ${unnamed.day} kept a newer capture of its page, ${unnamed.file}, that no evidence row names. `
          + `Put its row back in ${PATHS.evidence} - from git, ${BY_HAND}, or by `
          + 'a run of research.mjs whose plan names the page, which writes it from a capture still fresh that the file does not name elsewhere. Then re-read it, and '
          + MOVE_THE_CITATION + REFRESH_LIMIT,
          { row: unknown.id, line: unknown.line, superseded: id, file: unnamed.file }));
        continue;
      }
      const replacement = superseded.get(id.toUpperCase());
      if (!moved && !replacement) continue;
      const gone = goneAfterScrape(corpus, rowOf(id), rank, fetches, { findingExempts: false });
      if (moved) {
        out.push(movedCitation(corpus, rank, unknown, id, moved, gone, superseded, fetches, compared));
        continue;
      }
      // The replacement can have moved since, through the address its own fetch asked for - a
      // redirect-first row refreshed through its plan address, which was later re-pointed. Its own
      // citation is judged by that move; this one is not followed there, and reopens (decision 3's
      // default): a move is the newest word on the page, and a moved row's capture is not rechecked
      // (found 2026-11-01, PR review round 3, BR3-1: it passed on that capture). That address can be
      // found gone instead - a 404 or 410 filed under it, which the replacement's URL never sees - so
      // it is read after the replacement's own fetch, as movedCitation's `goneThrough` is read after
      // a move (round 4, BR4-1: it passed on that capture too). Any later ask of the replacement's
      // URL would be the cited row's own move, judged above, so a move here never clears the URL's
      // `gone`; a move through the asked address after its 404 ends that address's (`goneSince`) and
      // is named. Whatever gone is left is named first.
      const goneHere = gone ?? goneThroughOwnAsk(corpus, replacement, rank, fetches);
      const onward = goneHere ? null : movedAfterScrape(corpus, replacement, rank, fetches);
      const recheck = onward
        ? { reason: `${replacement.url} has moved on since: the refresh${onward.day ? ` on ${onward.day}` : ''} asked for ${onward.asked}`
          + (onward.through ? ` - the address ${replacement.id}'s own fetch asked for -` : '')
          + ` and landed on ${onward.landed}. A move is the newest word on the page, so ${replacement.id}'s capture is not rechecked.` }
        : quoteRecheck(corpus, rank, id, replacement, goneHere, compared);
      if (recheck.survived) {
        out.push(finding('pass', 'evidence-supersession', 'quote-survived-refresh',
          `${id}'s quoted words occur in ${replacement.id}'s capture ${recheck.file}. `
          + `That says the words survived, not that the claim still holds. Re-read ${replacement.id} when you next touch ${unknown.id}. `
          + REFRESH_LIMIT,
          { row: unknown.id, line: unknown.line, superseded: id, by: replacement.id, capture: recheck.file }));
        continue;
      }
      out.push(finding('fail', 'evidence-supersession', 'cites-superseded-row',
        `${unknown.id} rests on ${id}, which has been superseded by ${replacement.id} - a fresher capture of the same URL `
        + `(${replacement.retrieved}). Re-read it, then ${MOVE_THE_CITATION}`
        + `${recheck.reason} ${REFRESH_LIMIT}`,
        { row: unknown.id, line: unknown.line, superseded: id, by: replacement.id }));
    }
  }

  // Not a supersession - nothing replaced the row - so its own name (ADR-0194), and it is
  // asked whether or not anything was re-collected.
  for (const unknown of corpus.unknowns) {
    for (const id of unknown.cites) {
      const gone = goneAfterScrape(corpus, rowOf(id), rank, fetches);
      if (!gone) continue;
      out.push(finding('fail', 'evidence-supersession', 'cites-gone-page',
        `${unknown.id} rests on ${id}. A refresh on ${gone.day} found the page gone (HTTP ${gone.status}). `
        + `Re-research ${unknown.id} or record in ${id}'s Finding that the page now answers HTTP ${gone.status} `
        + 'and why the earlier reading still holds.',
        { row: unknown.id, line: unknown.line, cited: id, status: gone.status }));
    }
  }

  for (const [id, replacement] of superseded) {
    if (corpus.unknowns.some((u) => u.cites.some((c) => c.toUpperCase() === id))) continue;
    out.push(finding('pass', 'evidence-supersession', 'superseded-and-released',
      `${id} was superseded by ${replacement.id} and is cited by nothing - kept as history`));
  }
  if (!out.length) out.push(finding('pass', 'evidence-supersession', 'supersession', 'no evidence row has been re-collected'));
  return out;
}

// ---------------------------------------------------------------- 10. collection-attempts

// The http(s) URLs a cell names, read as GitHub shows it (`shownText`): each run from a scheme to the next white space,
// and that run with its trailing punctuation off, one character at a time up to `TRAILING` of them, as a sentence or a
// bracket may end there; a longer tail is no URL's, and each try parses the run again. No try is made of a run that
// ends in a path segment of one or two dots, with nothing after them but question marks (`DOT_END`): GitHub takes
// trailing dots and question marks off a link, so none it shows ends so, and the URL parser reads such a segment as
// the folder it is in or the one above - `.../billing/...` was tried as `.../billing/..`, the host's root, so a
// KNOWN-UNKNOWN naming a page the ledger never fetched read as reached for where the ledger held the root under
// another spelling (the re-review of 90d6b4e, C41-F3). A backslash counts as a slash there, as the parser reads it.
const TRAILING = 8;
const DOT_END = new RegExp(`[/${String.fromCharCode(92).repeat(2)}][.][.]?[?]*$`);
function namedUrls(text) {
  const out = [];
  for (const [run] of shownText(text).matchAll(/https?:\/\/\S+/gi)) {
    let url = run;
    for (let cut = 0; url && cut <= TRAILING; cut += 1) {
      if (!DOT_END.test(url)) out.push(url);
      if (!/[!-/:-@[-`{-~]$/.test(url)) break;
      url = url.slice(0, -1);
    }
  }
  return out;
}

function collectionAttempts(corpus) {
  const out = [];
  let reached = null;
  for (const unknown of corpus.unknowns) {
    if (unknown.status !== 'KNOWN-UNKNOWN') continue;
    // An attempt counts when the ledger holds any entry for a URL the row names - directly,
    // or through an E-row it cites. The citation is the stronger proof: an E-row is a
    // CAPTURE of its URL. Until 2026-09-26 only a literal URL counted, so a KNOWN-UNKNOWN
    // citing the page it reached for was warned as never attempted.
    // The E-row's URL is compared with the ledger's as a URL (`urlKey`), as this check's
    // neighbours compare it: the writers write the cell with its `<` as `%3C` (ADR-0207), and the
    // ledger keeps the URL as fetched, so compared as strings a page the kit fetched read as
    // never reached for, and failed the gate under --strict (the re-review of c0bdbbf, C36b-F3).
    // A URL the Evidence text names is compared so too: the text is Markdown, and a URL holding a `<` is written there
    // with a backslash before it - as the reader's remedy asks, and as `appendRow` writes a cell, a backslash before its
    // `:` too - or as `%3C`, as the writers write a URL cell, or `&lt;`. Matched as a string in the cell as written, a
    // KNOWN-UNKNOWN that named the page it failed to fetch read as never reached for, and failed the gate under
    // --strict (found while fixing the re-review of c0bdbbf, C36b-F3). Read as GitHub shows it (`shownText`), each
    // URL it names is compared by `urlKey`; the cell as written is still matched as a string.
    const citedUrls = unknown.cites
      .map((id) => corpus.evidence.find((row) => row.id.toUpperCase() === id.toUpperCase())?.url)
      .filter(Boolean);
    reached ??= new Set(corpus.ledger.entries.filter((entry) => entry.url).map((entry) => urlKey(entry.url)));
    const attempted = citedUrls.some((url) => reached.has(urlKey(url)))
      || namedUrls(unknown.evidence).some((url) => reached.has(urlKey(url)))
      || corpus.ledger.entries.some((entry) => entry.url && unknown.evidence.includes(entry.url));
    if (attempted) continue;
    out.push(finding('warn', 'collection-attempts', 'unknown-attempted',
      `${unknown.id} is KNOWN-UNKNOWN with no recorded fetch attempt - an unreachable fact should have been reached for`,
      { row: unknown.id, line: unknown.line }));
  }
  if (!out.length) out.push(finding('pass', 'collection-attempts', 'attempts', 'every known-unknown was reached for'));
  return out;
}

// ---------------------------------------------------------------- 11. hygiene

function hygiene(corpus) {
  const out = [];
  // "One row per fetched page" is right for a duplicate and WRONG for a refresh.
  //
  // ADR-0026 requires a re-collection to add a row and leave the old one standing, so
  // two rows for one URL is the designed state, not a hygiene problem. This check
  // predated that ADR and warned about it anyway - six times, immediately after the
  // refresh the ADR exists to govern. What is still worth warning about is two rows for
  // one URL fetched on the SAME DAY, which no refresh produces and which is the real
  // duplicate this check was written for.
  const superseded = supersededRows(corpus);
  // Fetches the ledger records per URL per day. Two rows for one URL on one day are a
  // refresh when the ledger holds a fetch for each of them - `research.mjs --force` - and
  // a duplicate when it does not, which is what a pasted row looks like.
  const fetchesOn = new Map();
  for (const entry of corpus.ledger?.entries ?? []) {
    if (entry.op !== 'scrape' || !entry.url) continue;
    const key = `${urlKey(entry.url)} ${String(entry.at ?? '').slice(0, 10)}`;
    fetchesOn.set(key, (fetchesOn.get(key) ?? 0) + 1);
  }
  const rowsOn = new Map();
  for (const row of corpus.evidence) {
    if (!row.url) continue;
    const key = `${urlKey(row.url)} ${row.retrieved}`;
    rowsOn.set(key, (rowsOn.get(key) ?? 0) + 1);
  }
  const fetchedEach = (row) => {
    const key = `${urlKey(row.url)} ${row.retrieved}`;
    return (fetchesOn.get(key) ?? 0) >= (rowsOn.get(key) ?? 0);
  };
  const seenUrl = new Map();
  for (const row of corpus.evidence) {
    if (!row.url) continue;
    const key = urlKey(row.url);
    const held = seenUrl.get(key);
    if (held) {
      const isRefresh = superseded.has(held.id.toUpperCase())
        && (held.retrieved !== row.retrieved || fetchedEach(row));
      // The same ID twice is duplicate-id's to name, not a second row citing the same URL.
      if (!isRefresh && held.id.toUpperCase() !== row.id.toUpperCase()) {
        // The days are the two Retrieved cells': "on the same day" was said of rows dated apart
        // (independent audit 2026-11-04, FP-036 (B-6)).
        const dated = (r) => (r.retrieved ? `retrieved ${r.retrieved}` : 'with no Retrieved date');
        const pair = held.retrieved === row.retrieved
          ? `${row.id} cites the same URL as ${held.id} ${row.retrieved ? `on the same day, ${row.retrieved}` : 'and neither row gives a Retrieved date'}`
          : `${row.id}, ${dated(row)}, cites the same URL as ${held.id}, ${dated(held)}`;
        out.push(finding('warn', 'hygiene', 'duplicate-url', `${pair} - one row per fetched page`,
          { row: row.id, line: row.line }));
      }
    }
    // The LATEST row for a URL is the one a further duplicate should be compared against.
    if (!held || compareText(row.retrieved, held.retrieved) >= 0) seenUrl.set(key, row);
  }

  const ids = new Set();
  for (const row of [...corpus.evidence, ...corpus.unknowns, ...corpus.subtopics]) {
    const key = row.id.toUpperCase();
    // A fail, not a warn: the ID is how a citation, a COVERED cell or the brief names a
    // row, and with two rows under it every such reference resolves to one of them
    // silently - lookups keep the last.
    if (ids.has(key)) {
      out.push(finding('fail', 'hygiene', 'duplicate-id',
        `${row.id} is used twice - give the second row its own ID, or delete it if it is a copy`,
        { row: row.id, line: row.line }));
    }
    ids.add(key);
  }

  // The brief is the one file phase 2 must read. A draft stamped with inputs that no longer
  // match the corpus says whatever the corpus said then - a failing gate, a missing unknown.
  const stamp = corpus.brief?.present ? draftStamp(corpus.brief.text) : null;
  if (stamp && stamp.inputs !== briefInputsHash(corpus)) {
    out.push(finding('warn', 'hygiene', 'brief-stale',
      `${PATHS.brief} was drafted before the contract or evidence last changed - redraft with ${redraftCommand(stamp)}`,
      { file: PATHS.brief }));
  }
  // A drafted brief with no stamp was drafted before ADR-0055 gave drafts one. Its currency
  // cannot be checked, so it keeps its approval (ADR-0138) - and this says so, because an
  // approval nothing can check is otherwise silent (found 2026-10-03, review of the G1 fix).
  const state = corpus.brief?.present ? briefState(corpus.brief.text) : 'template';
  if (!stamp && (state === 'draft' || state === 'authored')) {
    out.push(finding('warn', 'hygiene', 'brief-unstamped', oldNameRemedy(corpus.brief.text)
      || (`${PATHS.brief} carries no draft stamp (it was drafted before ADR-0055), so whether it is current with the contract and `
        + `evidence cannot be checked - redraft with ${redraftCommand(null)}`),
      { file: PATHS.brief }));
  }

  const cited = new Set(corpus.evidence.map((row) => row.raw || captureOf(corpus, row)?.file).filter(Boolean));
  // A capture a Raw cell names only in another spelling is cited: citations/raw-spelling names the
  // two spellings, where this warned of a file no row cites (ADR-0248).
  for (const row of corpus.evidence) {
    const spelled = misspelledCapture(corpus.captures, row.raw);
    if (spelled) cited.add(spelled);
  }
  // "Was collected" is the ledger's to say: a file under research/raw that no scrape entry
  // names was planted or copied there, and that is what its reader needs to hear (break-test
  // pass 4, F5a, 2026-10-04). The same warning, in the words that are true of the file. An
  // entry's name is read as a Raw cell's is (`rawPath`), and an entry naming a capture only in
  // another spelling records it: the ledger's raw-spelling names the two (ADR-0248).
  const fetched = new Set((corpus.ledger?.entries ?? []).filter((e) => e.op !== 'fail' && e.raw).map((e) => rawPath(e.raw)));
  const fetchedAs = new Set([...fetched].filter((file) => !corpus.captures.byFile.has(file)).map(spellingKey));
  for (const capture of corpus.captures.entries) {
    if (cited.has(capture.file)) continue;
    out.push(finding('warn', 'hygiene', 'uncited-capture',
      fetched.has(capture.file) || fetchedAs.has(spellingKey(capture.file))
        ? `${capture.file} was collected but no evidence row cites it`
        : `${capture.file} is under ${PATHS.raw} but no ledger entry records a fetch of it and no evidence row cites it`,
      { file: capture.file }));
  }

  for (const row of corpus.evidence) {
    if (!row.retrieved || ageInDays(row.retrieved) !== null) continue;
    out.push(finding('warn', 'hygiene', 'unparseable-date',
      `${row.id} has retrieval date "${row.retrieved}", which does not parse - a retrieval date is the day the page was fetched, written YYYY-MM-DD`,
      { row: row.id, line: row.line }));
  }

  // The cell and the capture it cites must name the same day. The collector writes one
  // `today()` into both, so a disagreement is an edit to the table after the fetch - and
  // until 2026-10-03 nothing said so, while freshness read the cell: editing E-19's date
  // alone made its stale warning disappear (output-reliability audit, G8). Freshness now
  // reads the capture (`freshnessDate`), and this is the finding that explains why the
  // table's date is not the one being judged. A cell that does not parse is
  // unparseable-date's to name; a capture with no date gives nothing to reconcile against.
  for (const row of corpus.evidence) {
    const capture = ownCapture(corpus, row);
    const captureDay = retrievedDay(capture?.retrieved);
    if (!captureDay) continue;
    if (row.retrieved && ageInDays(row.retrieved) === null) continue;
    if (retrievedDay(row.retrieved) === captureDay) continue;
    out.push(finding('warn', 'hygiene', 'date-mismatch',
      `${row.id} has retrieval date ${row.retrieved || '(blank)'}, but its capture ${capture.file} records retrieved ${captureDay} - `
      + 'write the capture\'s date in the row; freshness is judged by the capture, not the table',
      { row: row.id, line: row.line }));
  }

  // No page was fetched in the future, and a future date hides the row's age from every
  // freshness check: 2030-01-01 passed without a word (found 2026-09-27). A day of slack, so
  // a date written in a time zone ahead of this machine's is not a failure.
  for (const row of corpus.evidence) {
    const age = row.retrieved ? ageInDays(row.retrieved) : null;
    if (age !== null && age < -1) {
      out.push(finding('fail', 'hygiene', 'future-date',
        `${row.id} has retrieval date ${row.retrieved}, which is in the future - write the date the page was fetched (its capture records it)`,
        { row: row.id, line: row.line }));
      continue;
    }
    // The capture's date is the one freshness is judged by, so a future date there hides the
    // row's age just as well, and only date-mismatch had anything to say (found 2026-10-03,
    // review of G8). It takes a collector whose clock was ahead; it is still not evidence.
    const capture = ownCapture(corpus, row);
    const captureAge = capture ? ageInDays(capture.retrieved) : null;
    if (captureAge === null || captureAge >= -1) continue;
    out.push(finding('fail', 'hygiene', 'future-date',
      `${row.id}'s capture ${capture.file} records retrieved ${retrievedDay(capture.retrieved)}, which is in the future - the collector's clock was ahead `
      + 'when the page was fetched, and freshness is judged by that date; re-collect the page',
      { row: row.id, line: row.line, file: capture.file }));
  }

  // A row whose ID is not in its table's form is a fail, for the same reason duplicate-id is:
  // the ID is how every check finds the row, and a row no check can find is a requirement
  // that has silently left the gate. `U_99` was read as nothing at all - not an unknown, not a
  // problem, not a finding (found 2026-10-03, output-reliability audit G2); readCorpus now
  // records it, and this is where it is named.
  for (const problem of corpus.problems) {
    if (problem.kind !== 'malformed-id' && problem.kind !== 'table-split') continue;
    out.push(finding('fail', 'hygiene', problem.kind,
      `${problem.artifact}:${problem.line} ${problem.detail}`, { row: problem.row, line: problem.line }));
  }

  if (!out.length) out.push(finding('pass', 'hygiene', 'hygiene', 'no duplicate rows, no uncited captures'));
  return out;
}

// ---------------------------------------------------------------- 12. corpus-shape

function corpusShape(corpus) {
  const out = [];
  for (const problem of corpus.problems) {
    // hygiene names a malformed ID (as a fail, beside duplicate-id); echoing it here as a warn
    // would report one typo twice.
    if (problem.kind === 'malformed-id' || problem.kind === 'table-split') continue;   // hygiene's, as a fail
    // A file of the corpus that leads out of the project through a link, or whose link names nothing or loops, is not read
    // (`file-outside`, ADR-0270), and blocks as a capture outside does (ADR-0076): the corpus has to live in the project.
    // One that is not UTF-8 text is not read either (`file-encoding`, ADR-0302).
    const blocking = problem.kind === 'raw-dangling' || problem.kind === 'plan-unparsed' || problem.kind === 'kit-unparsed'
      || problem.kind === 'capture-outside' || problem.kind === 'raw-outside' || problem.kind === 'capture-too-large' || problem.kind === 'capture-unreadable'
      || problem.kind === 'file-outside' || problem.kind === 'file-encoding';
    out.push(finding(blocking ? 'fail' : 'warn', 'corpus-shape', problem.kind,
      `${problem.artifact ?? ''}${problem.line ? `:${problem.line}` : ''} ${problem.detail ?? problem.file ?? ''}`.trim(),
      { line: problem.line, file: problem.file }));
  }
  if (!corpus.rawPresent) {
    out.push(finding('fail', 'corpus-shape', 'raw-missing',
      `${PATHS.raw}/ does not exist - a gated project needs somewhere to keep its captures`));
  }
  // A file of the corpus not read because it leads out of the project is this check's `file-outside`, above, with the
  // step that ends it: named again here as a file to restore, the remedy was git's, which holds the link (the phase-2
  // review of the locks, round 8, 2026-11-15, F10).
  const lost = lostEvidenceTable(corpus);
  if (lost && !lost.fix) {
    out.push(finding('fail', 'corpus-shape', lost.rule,
      `${lost.detail} - a gated project keeps its evidence table there; `
      + `${lost.hidden ? `${lost.hidden}, rather than restoring the file or editing` : 'restore the file rather than editing'} the citations that now point at nothing`));
  }
  // The plan is required and a gate marker, as the contract, the evidence table and raw/ are, and its
  // loss was the one corpus-shape passed over: a truncated plan failed and a missing one passed
  // (independent audit 2026-11-04, its harness case S04 and open question 9; ADR-0233). A plan that
  // parses to no object is a `plan-unparsed` problem, above.
  if (!corpus.planPresent && !corpus.planOutside) {
    out.push(finding('fail', 'corpus-shape', 'plan-missing',
      `${PATHS.plan} ${corpus.planUnreadable ? 'is not a readable file (a directory, or a file that could not be read)' : 'does not exist'}`
      + ' - a gated project keeps its collection plan there, and research.mjs refuses to run without it; restore it from git, '
      + 'or write one: an object with "topic", "queries" and "urls"'));
  }
  // The source list is not required, and no check reads it: one that is there and holds no table the
  // reader reads is named, not blocked; one that is not there is not named (the owner's decision of
  // 2026-11-08, D5 b; ADR-0233).
  const sources = corpus.sourcesFile?.outside ? null
    : unreadTable(corpus, { name: 'sources', rel: PATHS.sources, header: HEADERS.sources, what: 'source table', artifact: corpus.sourcesFile });
  if (sources) {
    out.push(finding('warn', 'corpus-shape', sources.rule,
      `${sources.detail} - the collector lists each page it fetched there, and that list is not read; ${sources.remedy}`));
  }
  if (!out.length) out.push(finding('pass', 'corpus-shape', 'shape', 'the corpus parses cleanly'));
  return out;
}


// ---------------------------------------------------------------- 13. corroboration

/**
 * How many independent readings does a closed unknown rest on?
 *
 * WHY THIS EXISTS. Every check before it asks whether a claim is BACKED - is there a row,
 * is there a capture, does the chain verify, is it fresh, is it primary. None of them asks
 * whether it is backed more than once, so a corpus in which every unknown rested on a
 * single page passed preflight and `--strict` with nothing to say about it. From inside
 * such a corpus, a single CORRECT source and a single LUCKY one are indistinguishable.
 *
 * Found in this repository's own delivery-architecture corpus on 2026-09-21: nine rows,
 * all primary, all complete, all fresh - and eight unknowns each resting on exactly one of
 * them. Three of those eight carried architecture decisions.
 *
 * WHY IT IS A WARNING. Single-sourcing is often the right answer: a vendor's own API
 * reference is the authority on that API, and demanding a second opinion about it would be
 * ceremony. This check refuses to make that judgement - it reports the shape of the
 * support so a reviewer can make it. `evidencePolicy=strict` or `--strict` is where an
 * operator says they want the harder rule.
 *
 * WHY THE HOST MATTERS. Two pages from one vendor are not two witnesses. They are one
 * witness read twice, which catches a misreading and cannot catch a vendor being wrong
 * about itself. The finding says which of those it found, because the remedies differ:
 * one wants another page, the other wants another party.
 */
/**
 * A reviewer's recorded judgement that an unknown has ONE witness and cannot have two.
 *
 * WHY THIS EXISTS. `corroboration` reports the shape of support and leaves the judgement
 * to a reviewer (ADR-0036) - but it gave the reviewer nowhere to put the judgement. So a
 * claim that had been considered and correctly left single-sourced looked exactly like one
 * nobody had looked at twice, forever, and `evidencePolicy=strict` was unsatisfiable by
 * any corpus containing an honest one.
 *
 * WHY A REASON IS REQUIRED, and why that is the whole mechanism: this is the same shape
 * `MAP.md` already uses for `DISMISSED` and `completeness: partial` uses for `omitted` -
 * you may overrule the default, and you must say why in writing that survives in the
 * corpus. The check does not grade the reason (ADR-0013); it requires one to exist and
 * shows it in the finding, so the judgement is auditable rather than invisible.
 *
 * MIN_REASON exists because `[single-witness: n/a]` would otherwise be a silent mute.
 */
const SINGLE_WITNESS_RE = /\[single-witness:\s*([^\]]*)\]/i;
const MIN_WITNESS_REASON = 30;

function singleWitnessNote(unknown) {
  const match = SINGLE_WITNESS_RE.exec(String(unknown.evidence ?? ''));
  if (!match) return null;
  return { reason: match[1].trim() };
}

/**
 * Why each of these rows has no sketch, as one clause: "E-01 and E-02 hold too little text to
 * compare (...)". The rows `documentGroups` leaves out of every group (ADR-0210): a capture with
 * too little text to fingerprint, a row whose capture is not on disk (`citations` fails that
 * one), or a capture the snapshot holds no sketch for - one read without sketches, as the
 * collector reads its own - each said as what it is.
 */
function unmeasuredClause(corpus, rows) {
  const SAYS = {
    thin: ['holds', 'hold', `too little text to compare (fewer than ${MIN_SHINGLES} different ${SHINGLE_WORDS}-word runs)`],
    missing: ['has', 'have', 'no capture to compare'],
    unsketched: ['was', 'were', 'not fingerprinted'],
  };
  const byReason = new Map();
  for (const row of rows) {
    const capture = captureOf(corpus, row);
    const reason = !capture ? 'missing' : corpus.captures.sketches?.has(capture.file) ? 'thin' : 'unsketched';
    if (!byReason.has(reason)) byReason.set(reason, []);
    byReason.get(reason).push(row.id);
  }
  const listed = (ids) => (ids.length < 3 ? ids.join(' and ') : `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`);
  return [...byReason].map(([reason, ids]) => {
    const [one, many, rest] = SAYS[reason];
    return `${listed(ids)} ${ids.length === 1 ? one : many} ${rest}`;
  }).join(', and ');
}

function corroboration(corpus) {
  const out = [];
  const byId = new Map(corpus.evidence.map((row) => [row.id.toUpperCase(), row]));

  const weighed = new Set();
  for (const unknown of corpus.unknowns) {
    // A KNOWN-UNKNOWN rests on nothing by definition, and unknown-closure already owns
    // the case of a CLOSED one citing no row at all.
    if (unknown.status !== 'CLOSED') continue;
    // Once per ID: a second row under the same ID is hygiene's duplicate-id, and weighing
    // it again printed the same finding twice.
    if (weighed.has(unknown.id.toUpperCase())) continue;
    weighed.add(unknown.id.toUpperCase());

    // DEDUPED BY ID, and that is load-bearing. `citedIds` returns every E-## mention in the
    // cell, so an unknown whose prose names E-10 twice - "E-10 says X … as E-10 also notes"
    // - yields the same row twice. Counting it twice would inflate the support, and once
    // `documentGroups` folds the duplicate it reports a "republished copy" about a row that
    // was only ever mentioned twice. Host-counting masked this: duplicates inflated
    // `rows.length` but collapsed in the host Set, so the finding stayed right by accident.
    // Found 2026-09-21 by running the new grouping over the delivery-architecture corpus.
    const rows = [...new Set(unknown.cites.filter((id) => /^E-\d+$/i.test(id)).map((id) => id.toUpperCase()))]
      .map((id) => byId.get(id))
      .filter(Boolean);
    if (!rows.length) continue;

    // The SHAPE of the support, computed once. Whether that shape is acceptable is a
    // separate question, answered below, because a reviewer may overrule it with a reason.
    let shape;
    if (rows.length === 1) {
      shape = { rule: 'single-source', detail: `rests on ${rows[0].id} alone - one reading, so a correct source and a lucky one look the same` };
    } else {
      // By SITE, not hostname: two subdomains of one company are one voice (2026-09-28).
      const hosts = new Set(rows.map((row) => siteOf(row.url)).filter(Boolean));
      if (hosts.size === 1) {
        shape = { rule: 'one-voice', detail: `cites ${rows.length} rows and all are ${[...hosts][0]} - a second reading of one source, which catches a misreading and not a source that is wrong about itself` };
      } else {
        // Several hosts is where the host heuristic used to stop and say `independent`. A
        // mirror passes that test while carrying LESS than either genuine page, so the rows
        // are grouped into distinct DOCUMENTS before the hosts are counted again.
        const sketches = rows.map((row) => corpus.captures.sketches?.get(captureOf(corpus, row)?.file) ?? null);
        const groups = documentGroups(sketches);
        // The rows with no sketch are in no group (ADR-0210): each could be a copy of a document
        // here or one of its own, so none is counted as either. Counted as a document of its
        // own, two short copies of one page on two hosts graded `independent` - the best grade,
        // for a pair nothing compared (independent audit 2026-11-04, FP-010).
        const unmeasured = rows.filter((_, i) => !sketches[i]);
        // Hosts that survive as DISTINCT documents. A three-row unknown where two rows
        // mirror each other still counts the third, so this reports what is independent.
        const distinctHosts = new Set(groups.map((g) => siteOf(rows[g[0]].url)).filter(Boolean));
        if (unmeasured.length && distinctHosts.size < 2) {
          // What was compared shows no second site, and what was not could hold one, or be a
          // republished copy: neither can be said. The compared rows alone decide when they DO
          // show two sites (below), so a short extra citation never takes the grade away.
          shape = { rule: 'unjudged', detail: `cites ${rows.length} rows across ${hosts.size} hosts, but ${unmeasuredClause(corpus, unmeasured)}, so whether they are independent witnesses or one republished copy was not measured` };
        } else if (groups.length === 1) {
          shape = { rule: 'mirror', detail: `cites ${rows.length} rows across ${hosts.size} hosts but they are the same document - a republished copy is one witness, and the copy may be the stale one` };
        } else if (distinctHosts.size === 1) {
          shape = { rule: 'one-voice', detail: `cites ${rows.length} rows across ${hosts.size} hosts, but after grouping republished copies only ${[...distinctHosts][0]} remains - one voice` };
        } else {
          const mirrored = rows.length - unmeasured.length - groups.length;
          const closest = closestPair(sketches);
          shape = {
            corroborated: true,
            rule: 'independent',
            // The closest pair is REPORTED, never acted on. The threshold has two measured
            // blind spots and containment - the obvious repair - ranks a genuinely
            // different pair above a real mirror, so trying harder would report second
            // sources as copies. A number a reviewer can act on beats a verdict that
            // pretends to more certainty than the measurement supports.
            detail: `rests on ${groups.length} distinct documents across ${distinctHosts.size} hosts`
              + (mirrored ? ` (${mirrored} of ${rows.length} rows are republished copies and were not counted twice)` : '')
              + (closest === null ? '' : `; closest pair ${closest.toFixed(2)}`)
              + (unmeasured.length ? `; ${unmeasuredClause(corpus, unmeasured)}, so ${unmeasured.length === 1 ? 'it is' : 'they are'} not counted` : ''),
          };
        }
      }
    }

    const note = singleWitnessNote(unknown);

    // An acknowledgement left on an unknown that has SINCE been corroborated is reported,
    // not silently ignored. It now claims no second witness exists while the corpus holds
    // one - which is a stale claim of exactly the kind this repository keeps finding in its
    // own prose, and the only moment anything can notice is right here. It stays a warning
    // that names its limit: sites are what it counts, and a paper beside its authors' own
    // repository is two sites and one voice (found 2026-09-29).
    if (shape.corroborated) {
      if (note) {
        out.push(finding('warn', 'corroboration', 'single-witness-stale',
          `${unknown.id} ${shape.detail}, but still carries a [single-witness: ...] note claiming it cannot be corroborated. This check counts sites, not authors: if these pages share an author, the note stands; if not, remove the note or the claim is false`,
          { row: unknown.id, line: unknown.line }));
        continue;
      }
      out.push(finding('pass', 'corroboration', shape.rule, `${unknown.id} ${shape.detail}`,
        { row: unknown.id, line: unknown.line }));
      continue;
    }

    if (!note) {
      out.push(finding('warn', 'corroboration', shape.rule, `${unknown.id} ${shape.detail}`,
        { row: unknown.id, line: unknown.line }));
      continue;
    }

    // A note with no real reason is a mute button, and gets its own finding rather than
    // quietly behaving like the default - otherwise the weakest possible acknowledgement
    // and no acknowledgement at all would be indistinguishable.
    if (note.reason.length < MIN_WITNESS_REASON) {
      out.push(finding('warn', 'corroboration', 'single-witness-unreasoned',
        `${unknown.id} ${shape.detail}; its [single-witness: ...] note gives ${note.reason.length ? `only "${note.reason}"` : 'no reason'} - state why no second witness exists, in at least ${MIN_WITNESS_REASON} characters`,
        { row: unknown.id, line: unknown.line }));
      continue;
    }

    out.push(finding('pass', 'corroboration', 'single-witness',
      `${unknown.id} ${shape.detail} - accepted on the record: ${note.reason}`,
      { row: unknown.id, line: unknown.line }));
  }

  if (!out.length) out.push(finding('pass', 'corroboration', 'support', 'no closed unknown to weigh'));
  return out;
}

// ---------------------------------------------------------------- the registry

/** Order is part of the interface: a failure a person must act on precedes a warning. */
export const CHECKS = Object.freeze([
  { name: 'discovery-contract', about: 'the contract exists, states intent, and every unknown has a valid status', run: discoveryContract },
  { name: 'citations', about: 'every evidence row has a URL, a claim, and a cached page behind it', run: citations },
  { name: 'provenance', about: 'the chain verifies and every cited capture was actually fetched', run: provenance },
  { name: 'transport-provenance', about: 'which adapter fetched each cited capture', run: transportProvenance },
  { name: 'gate-integrity', about: 'overrides in effect, and whether this repository displaces the gate', run: gateIntegrity },
  { name: 'unknown-closure', about: 'every CLOSED unknown rests on a real, fresh, primary row', run: unknownClosure },
  { name: 'subtopic-coverage', about: 'the map covers every universal dimension, and states a status for each', run: subtopicCoverage },
  { name: 'capture-completeness', about: 'no closed unknown rests solely on a partial capture', run: captureCompleteness },
  { name: 'evidence-supersession', about: 'no unknown still rests on a row a later capture replaced, unless its quoted words survived the refresh (ADR-0193), or on a page a refresh found gone (ADR-0194)', run: evidenceSupersession },
  { name: 'collection-attempts', about: 'a known-unknown was reached for before it was declared unreachable', run: collectionAttempts },
  { name: 'hygiene', about: 'duplicate rows, uncited captures, unparseable dates', run: hygiene },
  { name: 'corpus-shape', about: 'the corpus parses and the shape is there', run: corpusShape },
  { name: 'corroboration', about: 'how many independent readings a closed unknown rests on', run: corroboration },
]);

export const CHECK_NAMES = Object.freeze(CHECKS.map((c) => c.name));

export function runCheck(name, corpus, options = {}) {
  const check = CHECKS.find((c) => c.name === name);
  if (!check) {
    const err = new Error(`unknown check "${name}". Known checks: ${CHECK_NAMES.join(', ')}`);
    err.code = 'UNKNOWN_CHECK';
    throw err;
  }
  return check.run(corpus, options);
}

export function runChecks(corpus, options = {}) {
  const only = options.only?.length ? options.only : CHECK_NAMES;
  for (const name of only) {
    if (!CHECK_NAMES.includes(name)) {
      const err = new Error(`unknown check "${name}". Known checks: ${CHECK_NAMES.join(', ')}`);
      err.code = 'UNKNOWN_CHECK';
      throw err;
    }
  }
  const findings = [];
  for (const check of CHECKS) {
    if (!only.includes(check.name)) continue;
    // One at a time, never `push(...check.run())`: a spread passes every finding as an
    // argument, and past the engine's argument limit - between 60,000 and 130,000 findings
    // from one check, depending on the Node line - it throws RangeError out of the verdict
    // (2026-10-01, break-test PR #188). A loop has no such ceiling.
    for (const finding of check.run(corpus, options)) findings.push(finding);
  }
  return findings;
}

export { citedIds };
