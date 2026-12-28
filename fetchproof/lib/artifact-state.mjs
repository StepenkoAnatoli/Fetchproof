// Shared approval derivation: producer policy and portable package baseline (ADR-0160, ADR-0221).
import { PATHS, resolve, relative, projectFile, readText, sha256 } from './core.mjs';
import { readCorpus, captureOf, parseCapture, requestedUrl, rawPath } from './corpus.mjs';
import { verifyLedger } from './provenance.mjs';
import { verifyHandoff } from './handoff.mjs';
import { runPreflight, verdictContext } from './preflight.mjs';
import { briefState, reviewedBy, draftStamp, briefInputsHash, judgedSection, JUDGED_SECTIONS, sameAsDrafted } from './brief.mjs';
import { firstFinding } from './finding.mjs';

export function deriveState(root, { corpus = null, env = {} } = {}) {
  return derive(root, { corpus, env });
}

export function derivePortableState(root, { corpus = null, formatMajor = 2 } = {}) {
  const snapshot = corpus ?? readCorpus(root);
  if (!snapshot.chain) snapshot.chain = verifyLedger(snapshot.root, { corpus: snapshot });
  const context = {
    root: snapshot.root, corpus: snapshot,
    gate: { gateOff: false, localHooksPath: null }, evidencePolicy: 'pluralist', maxAgeDays: 180,
  };
  return derive(root, { corpus: snapshot, context, legacyFormat: formatMajor === 1 });
}

// Exact pre-ADR-0069 algorithm from 3bac1f26; its actual writer was probed first.
export function legacyBriefInputsHash(snapshot) {
  return sha256(JSON.stringify({
    topic: snapshot.map?.topic || snapshot.plan?.topic || '',
    intent: snapshot.intent ?? '',
    unknowns: (snapshot.unknowns ?? []).map((u) => [u.id, u.text, u.status, u.evidence]),
    evidence: (snapshot.evidence ?? []).map((e) => [e.id, e.retrieved, e.type, e.url, e.finding, e.raw]),
  })).slice(0, 16);
}

function legacyMarker(text) {
  const markers = [...String(text ?? '').matchAll(/<!-- fetchproof:brief-draft body=([0-9a-f]{16}) inputs=([0-9a-f]{16})(?: gate=(pass|fail|unknown))? -->/g)];
  return markers.length > 0 && markers.at(-1)[3] === undefined;
}

/**
 * `deriveState(root)` -> everything the manifest may say about permission.
 *
 * Runs the real gate. No caller input reaches this function.
 */
function derive(root, { corpus = null, env = {}, context = null, legacyFormat = false } = {}) {
  const snapshot = corpus ?? readCorpus(root);

  // The gate, judged by this machine's policy unless a context is given (the portable one is).
  // `env` defaults to an EMPTY object rather than process.env, which keeps the packaging SHELL's
  // overrides out, and only those: a FETCHPROOF_CONFIG or FETCHPROOF_HOME exported there cannot
  // pick another config, and git is asked for the repository's hooksPath with none of the shell's
  // GIT_* variables. The machine config in the OS home is read, so its `evidencePolicy` decides
  // the package as it decides this machine's preflight: strict fails the transport-provenance,
  // capture-completeness and corroboration warnings the portable baseline only reports. That is
  // intended (the owner's decision of 2026-11-08, D11 a; ADR-0160, ADR-0221): the policy can only
  // withhold approval, a validator re-derives every claimed one on the portable baseline, and it
  // notes a package that claims less. GATE_OFF is a file in the project, read from there; it only
  // warns, and it never travels (EXCLUDED in artifact.mjs). The read writes nothing: a verdict read
  // leaves the config's last-good snapshot alone (independent audit 2026-11-04, FP-002 (A-2)).
  let verdict = null;
  let blockingFindings = [];
  try {
    const ctx = context ?? verdictContext(root, { corpus: snapshot, env, refreshLastGood: false });
    verdict = runPreflight(root, { corpus: snapshot, env, context: ctx });
    blockingFindings = (verdict.findings ?? [])
      .filter((f) => f.severity === 'fail')
      .map((f) => ({
        code: `${f.rule}${f.kind ? `/${f.kind}` : ''}`,
        message: String(f.detail ?? f.rule),
        remedy: f.fix ? String(f.fix) : null,
      }));
  } catch (err) {
    blockingFindings = [{ code: 'preflight/unrunnable', message: `the gate could not run: ${err.message}`, remedy: null }];
  }

  const handoff = verifyHandoff(root, { corpus: snapshot, packaged: true });
  const gatePass = Boolean(verdict?.pass) && blockingFindings.length === 0 && handoff.ok;

  // Review, derived.
  const rows = snapshot.subtopics ?? [];
  const mapClassified = rows.length > 0 && rows.every((r) => ['COVERED', 'DISMISSED', 'GAP'].includes(r.status));
  // Reviewed means three things (2026-10-03, output-reliability audit G1): the brief is
  // authored (drafted, no TODO left); every judged section is PRESENT and answered - a missing
  // section holds no TODO, so a drafted brief with no review sections at all had derived
  // APPROVED_BRIEF on the repository's own corpus; and a stamped brief was drafted from the
  // corpus as it is now - one whose evidence changed after the draft had stayed authorized
  // with hygiene's brief-stale warning beside it. A brief with no stamp predates ADR-0055 (the
  // root's own and ten decision briefs do): its currency cannot be checked, so it keeps the
  // approval and hygiene's brief-unstamped says so (ADR-0138); a redraft with --force stamps it.
  // Answered means holding a word the reviewer wrote: a section left blank, or holding only the
  // drafter's prompt once its marker was deleted, is `empty` (ADR-0208), and the brief a draft.
  const briefText = snapshot.brief?.text ?? '';
  const stamp = draftStamp(briefText);
  const briefComplete = JUDGED_SECTIONS.every((key) => judgedSection(briefText, key)?.answered);
  const legacyBriefCompatible = legacyFormat && stamp && legacyMarker(briefText)
    && stamp.inputs === legacyBriefInputsHash(snapshot);
  const briefCurrent = !stamp || stamp.inputs === briefInputsHash(snapshot) || legacyBriefCompatible;
  const briefReviewed = briefState(briefText) === 'authored' && briefComplete && briefCurrent;
  // Who did it is the reviewer's declaration, not a fact the kit can check (ADR-0074), and
  // it is not one of the approval conditions.
  const by = reviewedBy(snapshot.brief?.text ?? '');
  const { reviewed: findingsReviewed, unrewritten, unresolved } = findingsReviewState(root, snapshot);

  const collected = (snapshot.evidence ?? []).length;
  const collectionFailed = collected === 0 || !(snapshot.ledger?.present) || (snapshot.ledger?.entries ?? []).length === 0;

  const approved = gatePass && mapClassified && briefReviewed && findingsReviewed;
  const state = collectionFailed ? 'COLLECTION_FAILED'
    : approved ? 'APPROVED_BRIEF'
      : gatePass ? 'REVIEW_IN_PROGRESS'
        : (mapClassified || briefReviewed || findingsReviewed) ? 'PREFLIGHT_BLOCKED'
          : 'REVIEW_REQUIRED';

  return {
    state,
    kind: approved ? 'APPROVED_RESEARCH' : 'COLLECTED_CORPUS',
    buildAuthorized: approved,
    review: { mapClassified, findingsReviewed, briefReviewed, by },
    gate: {
      verdict: verdict === null ? 'NOT_RUN' : gatePass ? 'PASS' : blockingFindings.length ? 'FAIL' : 'INCOMPLETE',
      buildAuthorized: approved,
      blockingFindings,
    },
    handoff,
    verdict,
    unrewritten,
    unresolved,
    legacyBriefCompatible: Boolean(legacyBriefCompatible),
    corpus: snapshot,
  };
}

const BACKSLASH = String.fromCharCode(92);
// A Finding that is a web address alone, read without the backslashes a writer puts in one (ADR-0207).
const LONE_URL = /^https?:\/\/\S+$/i;

/**
 * What "reviewed" shows and what it does not, for whoever reads a package: README-FIRST, the collection summary and the MCP
 * server's answer say it in these words (the independent audit, 2026-11-04, FP-021; ADR-0074, amended). On one line.
 */
export const REVIEWED_MEANS = 'Reviewed means that every map row has a status, that each finding differs from the text the kit '
  + 'extracted, and that the brief is answered. Nobody checked that the findings are true: open the captures behind what matters to you.';

/**
 * A Finding cell identical to what the extractor produces from the same capture was
 * never rewritten. Negative evidence only, and that is stated rather than implied: this
 * cannot tell a good claim from a bad one, and does not try.
 *
 * Identical in its letters and digits (`sameAsDrafted`, ADR-0208), not in its bytes: any byte
 * difference counted as a rewrite, so the extractor's sentence with a full stop appended made
 * `findingsReviewed` true and the package APPROVED_BRIEF (independent audit 2026-11-04,
 * FP-021 (F-2)). A word or a figure changed still counts; how much was changed is not graded.
 * A backslash a writer put before a `<` or a `|` is neither a letter nor a digit, so a cell
 * escaped as the writers write one compares as the sentence it holds, and so does one that is not.
 *
 * Over a page with no title from which the extractor takes no sentence, the collector drafted the URL
 * it ASKED for, and the capture records the URL it got: behind a redirect the two differ, and an
 * untouched row read as rewritten (the fresh-eyes re-review of ab08129, a lead it found outside its
 * task; ADR-0212). There, a Finding that is one http(s) URL and nothing else is the collector's draft,
 * and so is one the same as a URL the capture's fetches asked for, which the ledger's command records
 * (`requestedUrl`): an asked URL holding a space is no lone URL, and its untouched row read as
 * rewritten (the re-review of c0bdbbf, C36b-F5; ADR-0212, amended). And one the same as a URL the
 * plan asks for (`research/plan.json`'s `urls`): a fetch whose command names no URL - a ledger an
 * older collector wrote, a transport that records none - asked for one there, and the row read as
 * rewritten as before (found while fixing the re-review of c0bdbbf, C36b-F5; ADR-0212's second
 * amendment).
 */
export function findingsReviewState(root, corpus) {
  const rows = corpus.evidence ?? [];
  if (!rows.length) return { reviewed: false, unrewritten: [], unresolved: [] };
  const unrewritten = [];
  const unresolved = [];
  // The URLs the fetches that wrote each capture asked for, read once - by the capture's name as
  // the joins read it (`rawPath`, ADR-0248).
  const asked = new Map();
  for (const entry of corpus.ledger?.entries ?? []) {
    if (entry?.op !== 'scrape' || !entry.raw) continue;
    const url = requestedUrl(entry.cmd);
    const file = rawPath(entry.raw);
    if (url) asked.set(file, [...(asked.get(file) ?? []), url]);
  }
  // And the URLs the plan asks for, a plain URL or one with its reason (`planProblems`).
  const planned = (Array.isArray(corpus.plan?.urls) ? corpus.plan.urls : [])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.url))
    .filter((url) => typeof url === 'string' && url.trim());
  for (const row of rows) {
    const capture = captureOf(corpus, row);
    if (!capture?.file) { unresolved.push(row.id); continue; }
    const named = projectFile(root, capture.file);
    const rawRoot = resolve(root, PATHS.raw);
    const raw = projectFile(rawRoot, relative(rawRoot, named.abs));
    if (named.problem || raw.problem) { unresolved.push(row.id); continue; }
    const text = readText(raw.abs);
    if (text === null) { unresolved.push(row.id); continue; }
    // The collector's own call, over what it extracted from: the page body after the
    // front-matter, falling back to the page's title or URL (collect.mjs). Found 2026-09-27
    // on run 36287211468: run over the whole FILE, the extractor read the front-matter as the
    // page, never matched an untouched JSON capture's Finding, and a corpus nobody had
    // reviewed was packaged as reviewed - one of the four conditions for buildAuthorized.
    const { front, body } = parseCapture(text);
    const extracted = String(firstFinding(body, front.title || front.url || row.url || '') ?? '').trim();
    if (!extracted) continue;
    // A backslash a writer put before `<` (ADR-0207) is neither a letter nor a digit, so a row the
    // collector wrote escaped still compares as drafted (the fresh-eyes review of #441 and #442, M-H1).
    if (sameAsDrafted(row.finding, extracted)) unrewritten.push(row.id);
    else if (!front.title && !firstFinding(body, '')
      && (LONE_URL.test(String(row.finding ?? '').split(BACKSLASH).join('').trim())
        || (asked.get(capture.file) ?? []).some((url) => sameAsDrafted(row.finding, url))
        || planned.some((url) => sameAsDrafted(row.finding, url)))) unrewritten.push(row.id);
  }
  return { reviewed: unrewritten.length === 0 && unresolved.length === 0, unrewritten, unresolved };
}

/** The warnings a reader of the text is shown: the rest say how an approval was re-derived, and stay in --json (ADR-0221). */
const READ_ALOUD = new Set(['BELOW-PORTABLE-BASELINE', 'CREDENTIAL-SHAPED-TEXT', 'SOURCE-NOT-COMPARED']);

/**
 * A validation's warnings as the lines `validate`, `create`, collect-remote and the MCP server print of them: each
 * message, and after the last of those that share a remedy, that remedy once.
 */
export function noteLines(warnings) {
  const notes = warnings.filter((w) => READ_ALOUD.has(w.code));
  return notes.flatMap((w, i) => [`note: ${w.message}`, ...(w.remedy && w.remedy !== notes[i + 1]?.remedy ? [`      ${w.remedy}`] : [])]);
}

/**
 * `whatRemains(state)` -> what is left to do with a package that validated PASS and does not
 * authorize building, by the state its manifest gives: the sentence collect-remote and the MCP
 * server print after it. Both said "Three review steps remain" whatever the state, so a package
 * whose map was classified, one whose review was done but for the gate, and one whose collection
 * stopped before it collected anything were each sent to three steps (independent audit 2026-11-04,
 * FP-074 (F-11); ADR-0232). A count is given where the state fixes it - REVIEW_REQUIRED is a package
 * none of whose review is done - and elsewhere the manifest's `nextActions` names what remains: the
 * validation result does not carry it.
 *
 * It lives here, beside the states it reads, and not in dispatch.mjs (which re-exports it): bin/artifact.mjs,
 * which never fetches, imports it without the module whose functions default to the network, so the proxy
 * test's construction does not count `artifact` as a command that fetches.
 */
export function whatRemains(state) {
  if (state === 'COLLECTION_FAILED') {
    return 'Collection stopped before anything was collected, so there is nothing to review: reports/problems.json inside the package says why.';
  }
  if (state === 'REVIEW_REQUIRED') return 'Three review steps remain, and README-FIRST.md inside the package lists them.';
  return 'README-FIRST.md inside the package lists the three review steps, and its manifest\'s nextActions names what is still to do.';
}
