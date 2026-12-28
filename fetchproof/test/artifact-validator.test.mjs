// The offline artifact validator, against a package that is trying to lie to it.
//
// The table below IS the fixture set. Each case names a mutation and the verdict it must
// produce, so adding a case is one row and one closure rather than a binary file nobody
// can review. Everything runs offline, reads no credential, and writes only into a temp
// directory the harness removes.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { test, describe, assert, fs, path, os, cleanup, tempDir, requirePython, makeProject, withinCost, KIT_ROOT } from './harness.mjs';
import { sha256, canonicalJson, writeBytes, writeFailure } from '../lib/core.mjs';
import { validateArtifact, authorizationProblems, ledgerNamesSpelledAnotherWay, SUPPORTED_FORMAT_MAJOR } from '../lib/artifact-validator.mjs';
import { legacyBriefInputsHash } from '../lib/artifact-state.mjs';
import { renderBrief, briefSection, JUDGED_SECTIONS, TODO_MARK } from '../lib/brief.mjs';
import { firstFinding } from '../lib/finding.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { ZIP_LIMITS, openZip, checkEntryName, pathKey, forbiddenSegment, gitDirectories } from '../lib/artifact-zip.mjs';
import * as artifactZip from '../lib/artifact-zip.mjs';
import { crc32 } from '../lib/archive.mjs';
import { entryHash } from '../lib/provenance.mjs';
import {
  rawZip, seal, basePackage, collectedProject, approvedProject, capturePage, writeFixture, withMachineConfig,
} from './artifact-fixtures.mjs';

describe('artifact-validator');

const scratch = tempDir('fp-fixtures-');

const collected = basePackage(collectedProject());
const approvedRoot = approvedProject();
const approved = basePackage(approvedRoot);

/** Deep clone through canonical JSON, so a mutation cannot leak into the next fixture. */
const clone = (value) => JSON.parse(canonicalJson(value));
const copyPayload = (payload) => payload.map((e) => ({ name: e.name, data: Buffer.from(e.data) }));

const text = (s) => Buffer.from(s, 'utf8');

test('relabelled evidence still requires and verifies its ledger from package contents', () => {
  for (const variant of ['missing-ledger', 'invalid-ledger', 'rows-without-captures']) {
    const manifest = clone(collected.manifest);
    let payload = copyPayload(collected.payload);
    manifest.collection.captures = 0;
    manifest.files = manifest.files.map((entry) => entry.role === 'RAW_CAPTURE' ? { ...entry, role: 'OTHER' } : entry);
    if (variant === 'invalid-ledger') {
      const ledger = payload.find((entry) => entry.name.endsWith('.fetches.jsonl'));
      ledger.data = text('{"garbage":true}\n');
      const declared = manifest.files.find((entry) => entry.path === ledger.name);
      declared.byteLength = ledger.data.length;
      declared.sha256 = sha256(ledger.data);
    } else {
      const removed = new Set(payload.filter((entry) => entry.name.endsWith('.fetches.jsonl')
        || (variant === 'rows-without-captures' && entry.name.startsWith('project/research/raw/'))).map((entry) => entry.name));
      payload = payload.filter((entry) => !removed.has(entry.name));
      manifest.files = manifest.files.filter((entry) => !removed.has(entry.path));
    }
    const file = writeFixture(scratch, variant, seal(payload, manifest, { recomputeFiles: false }));
    const report = validateArtifact({ file, tempRoot: scratch });
    assert.equal(report.status, 'FAIL', variant);
    assert.equal(report.buildAuthorized, false);
    const code = variant === 'invalid-ledger' ? 'LEDGER-INVALID' : 'LEDGER-MISSING';
    assert.ok(report.errors.some((error) => error.code === code), JSON.stringify(report.errors));
  }
});

function legacyApproved({ formatVersion = '1.0.0', explicitUnknown = false, changedInput = false, unstamped = false } = {}) {
  const manifest = clone(approved.manifest);
  manifest.formatVersion = formatVersion;
  const payload = copyPayload(approved.payload);
  const brief = payload.find((entry) => entry.name === 'project/research/BRIEF.md');
  if (unstamped) {
    brief.data = text(brief.data.toString('utf8').replace(/\n?<!-- fetchproof:brief-draft[^>]*-->\s*/g, '\n'));
  } else {
    const marker = brief.data.toString('utf8').match(/<!-- fetchproof:brief-draft body=([0-9a-f]{16}) inputs=[0-9a-f]{16}(?: gate=(?:pass|fail|unknown))? -->/);
    assert.ok(marker, 'approved fixture has a current draft marker');
    const inputs = legacyBriefInputsHash(readCorpus(approvedRoot));
    brief.data = text(brief.data.toString('utf8').replace(marker[0],
      `<!-- fetchproof:brief-draft body=${marker[1]} inputs=${inputs}${explicitUnknown ? ' gate=unknown' : ''} -->`));
  }
  if (changedInput) {
    const evidence = payload.find((entry) => entry.name === 'project/research/EVIDENCE.md');
    evidence.data = text(evidence.data.toString('utf8').replace('1,000 included credits', '1,001 included credits'));
  }
  return { payload, manifest };
}

test('claimed approval is refused when the packaged corpus has not earned it', () => {
  for (const variant of ['unreviewed-corpus', 'opened-contract', 'blank-raw-extractor-finding']) {
    const base = variant === 'unreviewed-corpus' ? collected : approved;
    const manifest = clone(base.manifest);
    const payload = copyPayload(base.payload);
    manifest.state = 'APPROVED_BRIEF';
    manifest.kind = 'APPROVED_RESEARCH';
    manifest.buildAuthorized = true;
    manifest.review = { ...manifest.review, mapClassified: true, findingsReviewed: true, briefReviewed: true, by: 'agent' };
    manifest.gate = { ...manifest.gate, verdict: 'PASS', buildAuthorized: true, blockingFindings: [] };
    if (variant === 'opened-contract') {
      const entry = payload.find((file) => file.name === 'project/research/DISCOVERY.md');
      entry.data = text(entry.data.toString('utf8').replace('CLOSED', 'OPEN'));
    } else if (variant === 'blank-raw-extractor-finding') {
      const entry = payload.find((file) => file.name === 'project/research/EVIDENCE.md');
      const auto = collected.payload.find((file) => file.name === entry.name).data.toString('utf8');
      entry.data = text(auto.replace(/\| research\/raw\/[^|\r\n]+ \|/g, '|  |'));
      const brief = payload.find((file) => file.name === 'project/research/BRIEF.md');
      brief.data = text(brief.data.toString('utf8').replace(/\n?<!-- fetchproof:brief-draft[^>]*-->\s*/g, '\n'));
    }
    const file = writeFixture(scratch, `forged-${variant}`, seal(payload, manifest));
    const result = validateArtifact({ file, tempRoot: scratch });
    assert.equal(result.status, 'FAIL', variant);
    assert.equal(result.buildAuthorized, false, variant);
    assert.ok(result.errors.some((error) => error.code === 'AUTHORIZATION-INCONSISTENT'), JSON.stringify(result.errors));
  }
});

test('a true approval is re-derived from packaged bytes and reports its portable baseline', () => {
  const file = writeFixture(scratch, 'portable-approved', seal(copyPayload(approved.payload), clone(approved.manifest)));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS');
  assert.equal(result.buildAuthorized, true);
  assert.ok(result.warnings.some((warning) => warning.code === 'PORTABLE-BASELINE'), JSON.stringify(result.warnings));
});

test('a conservative false approval is never upgraded from a package the corpus could authorize', () => {
  const manifest = clone(approved.manifest);
  manifest.state = 'REVIEW_REQUIRED';
  manifest.kind = 'COLLECTED_CORPUS';
  manifest.buildAuthorized = false;
  manifest.review = { ...manifest.review, mapClassified: false, findingsReviewed: false, briefReviewed: false };
  manifest.gate = { ...manifest.gate, verdict: 'NOT_RUN', buildAuthorized: false };
  const file = writeFixture(scratch, 'conservative-not-upgraded', seal(copyPayload(approved.payload), manifest));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS');
  assert.equal(result.buildAuthorized, false);
  assert.ok(!result.warnings.some((warning) => warning.code === 'PORTABLE-BASELINE'));
});

// Independent audit 2026-11-04, FP-085 (H-3): the validator re-derived only a claimed approval, so a
// package whose producer's strict policy had withheld one validated PASS without a word, and nobody
// could tell that the producer's policy had decided its verdict. The owner's decision of 2026-11-08
// (D11 a, ADR-0221): the verdict stands, and a note names the policy.
test('a package that claims less than the portable baseline gives is noted, naming the policy, and is not upgraded', () => {
  const root = approvedProject();
  const strict = withMachineConfig({ evidencePolicy: 'strict' }, () => basePackage(root));
  assert.equal(strict.manifest.buildAuthorized, false, 'precondition: the strict producer withheld the approval');
  const result = validateArtifact({ file: writeFixture(scratch, 'strict-producer', seal(copyPayload(strict.payload), clone(strict.manifest))), tempRoot: scratch });
  assert.equal(result.status, 'PASS', JSON.stringify(result.errors));
  assert.equal(result.buildAuthorized, false, 'a validator never upgrades a package');
  const note = result.warnings.find((warning) => warning.code === 'BELOW-PORTABLE-BASELINE');
  assert.ok(note, `a package below the portable baseline carries no note: ${JSON.stringify(result.warnings)}`);
  assert.match(note.message, /machine policy decided this package/);
  assert.match(note.message, /evidencePolicy strict/);
  assert.match(note.message, /corroboration\/single-source/);
  assert.match(note.message, /APPROVED_BRIEF from the same corpus and would authorize building/);

  // A producer whose gate did not run recorded NOT_RUN: noted too, without saying the policy decided,
  // and the package's own blocking codes - package text - are never echoed.
  const unrun = clone(approved.manifest);
  unrun.state = 'PREFLIGHT_BLOCKED';
  unrun.kind = 'COLLECTED_CORPUS';
  unrun.buildAuthorized = false;
  unrun.gate = { verdict: 'NOT_RUN', buildAuthorized: false, blockingFindings: [{ code: 'code-the-package-wrote', message: 'the gate could not run', remedy: null }] };
  const noted = validateArtifact({ file: writeFixture(scratch, 'gate-not-run', seal(copyPayload(approved.payload), unrun)), tempRoot: scratch });
  assert.equal(noted.status, 'PASS', JSON.stringify(noted.errors));
  const generic = noted.warnings.find((warning) => warning.code === 'BELOW-PORTABLE-BASELINE');
  assert.ok(generic, JSON.stringify(noted.warnings));
  assert.match(generic.message, /records gate NOT_RUN/);
  assert.match(generic.message, /evidencePolicy strict/);
  assert.doesNotMatch(generic.message, /policy decided|code-the-package-wrote/);

  // A package judged as the baseline judges it carries no note.
  for (const [name, base] of [['collected', collected], ['approved', approved]]) {
    const plain = validateArtifact({ file: writeFixture(scratch, `as-baseline-${name}`, seal(copyPayload(base.payload), clone(base.manifest))), tempRoot: scratch });
    assert.equal(plain.status, 'PASS', name);
    assert.ok(!plain.warnings.some((warning) => warning.code === 'BELOW-PORTABLE-BASELINE'), name);
  }
});

test('a format-1 unstamped approved brief retains ADR-0138 compatibility with unknown currency', () => {
  const { payload, manifest } = legacyApproved({ unstamped: true });
  const file = writeFixture(scratch, 'legacy-unstamped', seal(payload, manifest));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS', JSON.stringify(result.errors));
  assert.equal(result.buildAuthorized, true);
  assert.ok(result.warnings.some((warning) => warning.code === 'PORTABLE-BASELINE'));
  assert.ok(!result.warnings.some((warning) => warning.code === 'BRIEF-LEGACY-COMPATIBLE'));
});

test('a pre-0069 format-1 stamp is accepted only with its exact covered-input hash', () => {
  // The recorded writer probe used October 13 inputs. Keep that reference sample
  // fixed while the packages below use today's inputs and remain fresh.
  const probedCorpus = readCorpus(approvedProject('2026-10-13'));
  assert.equal(legacyBriefInputsHash(probedCorpus), 'e0babc86cec671c9',
    'the dated synthetic corpus matches the actual pre-0069 writer probe');
  const { payload, manifest } = legacyApproved();
  const file = writeFixture(scratch, 'legacy-stamp', seal(payload, manifest));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS', JSON.stringify(result.errors));
  assert.equal(result.buildAuthorized, true);
  assert.ok(result.warnings.some((warning) => warning.code === 'BRIEF-LEGACY-COMPATIBLE'), JSON.stringify(result.warnings));

  for (const variant of [
    ['changed-covered-input', { changedInput: true, formatVersion: '1.0.0' }],
    ['explicit-unknown-is-not-legacy', { explicitUnknown: true, formatVersion: '1.0.0' }],
    ['legacy-stamp-is-format-1-only', { formatVersion: '2.0.0' }],
  ]) {
    const [name, options] = variant;
    const altered = legacyApproved(options);
    const invalidFile = writeFixture(scratch, name, seal(altered.payload, altered.manifest));
    const refused = validateArtifact({ file: invalidFile, tempRoot: scratch });
    assert.equal(refused.status, 'FAIL', name);
    assert.equal(refused.buildAuthorized, false, name);
    assert.ok(refused.errors.some((error) => error.code === 'AUTHORIZATION-INCONSISTENT'), JSON.stringify(refused.errors));
    assert.ok(!refused.warnings.some((warning) => warning.code === 'BRIEF-LEGACY-COMPATIBLE'), name);
  }
});

// Independent audit 2026-11-04, FP-021 (F-2) and FP-022 (F-3): the validator re-derives a claimed
// approval with the producer's review signals (ADR-0160), so a package whose Finding was the
// extractor's sentence with a full stop appended, or whose judged sections held only the drafter's
// prompt, claimed APPROVED_BRIEF and validated PASS - a format-1 package on the legacy brief path
// too. Both are refused now (ADR-0208).
test('a claimed approval resting on a trivially edited Finding or a prompt-only brief is refused, in format 1 too', () => {
  const sentence = 'The free plan allows 10 requests per minute and includes 1,000 credits.';
  const rewrite = readCorpus(approvedRoot).evidence[0].finding;
  const unstamped = (brief) => brief.replace(/\n?<!-- fetchproof:brief-draft[^>]*-->\s*/g, '\n');
  // The prompts as the drafter writes them, from a fresh draft of the same corpus, markers deleted.
  const draftRoot = collectedProject();
  renderBrief(draftRoot);
  const draft = fs.readFileSync(path.join(draftRoot, 'research', 'BRIEF.md'), 'utf8');
  const promptOnly = (brief) => JUDGED_SECTIONS
    .reduce((t, key) => t.replace(briefSection(t, key), briefSection(draft, key).split(`${TODO_MARK} - `).join('')), brief);
  for (const [name, { payload, manifest }, edits] of [
    ['claimed-trivial-finding', { payload: copyPayload(approved.payload), manifest: clone(approved.manifest) },
      { 'project/research/EVIDENCE.md': (t) => t.replace(rewrite, `${sentence}.`), 'project/research/BRIEF.md': unstamped }],
    ['claimed-prompt-only-brief', { payload: copyPayload(approved.payload), manifest: clone(approved.manifest) },
      { 'project/research/BRIEF.md': promptOnly }],
    ['claimed-format-1-prompt-only-brief', legacyApproved(), { 'project/research/BRIEF.md': promptOnly }],
  ]) {
    for (const [entryName, edit] of Object.entries(edits)) {
      const entry = payload.find((e) => e.name === entryName);
      const before = entry.data.toString('utf8');
      entry.data = text(edit(before));
      assert.notEqual(entry.data.toString('utf8'), before, `${name}: ${entryName} was not edited`);
    }
    const result = validateArtifact({ file: writeFixture(scratch, name, seal(payload, manifest)), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${name}: ${JSON.stringify(result.errors)}`);
    assert.equal(result.buildAuthorized, false, name);
    assert.ok(result.errors.some((error) => error.code === 'AUTHORIZATION-INCONSISTENT'), `${name}: ${JSON.stringify(result.errors)}`);
  }
});

/**
 * name -> { build, expect }. `expect.code` means "this code must be among the errors",
 * not "this is the only error": a package can be wrong in more than one way and pinning
 * the exact list would make every fixture brittle against an added check.
 */
const FIXTURES = {
  '01-collected-valid': {
    build: () => seal(copyPayload(collected.payload), clone(collected.manifest)),
    expect: { status: 'PASS', buildAuthorized: false },
  },
  '02-approved-valid': {
    build: () => seal(copyPayload(approved.payload), clone(approved.manifest)),
    expect: { status: 'PASS', buildAuthorized: true },
  },
  '03-failed-collection-valid': {
    // A scaffolded project that collected nothing: no captures, no ledger, and that is
    // CORRECT rather than a missing chain. The package exists to carry the diagnosis.
    build: () => {
      const payload = copyPayload(collected.payload)
        .filter((e) => !e.name.startsWith('project/research/raw/'));
      // A genuinely uncollected scaffold has no evidence rows either. Leaving the
      // collected fixture's table here falsely claimed evidence with no chain.
      payload.find((entry) => entry.name === 'project/research/EVIDENCE.md').data = text(
        '# Evidence\n\n| ID | Retrieved | Type | URL | Finding | Raw |\n|---|---|---|---|---|---|\n',
      );
      const manifest = clone(collected.manifest);
      manifest.state = 'COLLECTION_FAILED';
      manifest.kind = 'COLLECTED_CORPUS';
      manifest.collection.result = 'FAILED';
      manifest.collection.captures = 0;
      manifest.collection.completeness = 'NONE';
      manifest.nextActions = [{ id: 'READ_PROBLEMS', label: 'Read what stopped the collection', path: 'reports/problems.json', required: true }];
      return seal(payload, manifest);
    },
    expect: { status: 'PASS', buildAuthorized: false },
  },

  '04-missing-manifest': {
    build: () => seal(copyPayload(collected.payload), clone(collected.manifest), { omitManifest: true }),
    expect: { status: 'FAIL', code: 'MANIFEST-MISSING' },
  },
  '05-invalid-manifest-json': {
    build: () => seal(copyPayload(collected.payload), clone(collected.manifest), { manifestBytes: text('{ "format": "fetchproof-artifact", ') }),
    expect: { status: 'FAIL', code: 'MANIFEST-JSON' },
  },
  '06-duplicate-json-key': {
    // JSON.parse keeps the LAST duplicate silently, so two manifests with different
    // meanings can carry the same digest unless the parser refuses.
    build: () => {
      const body = canonicalJson(clone(collected.manifest));
      const doubled = `{"buildAuthorized":false,${body.slice(1)}`;
      return seal(copyPayload(collected.payload), clone(collected.manifest), { manifestBytes: text(doubled) });
    },
    expect: { status: 'FAIL', code: 'MANIFEST-DUPLICATE-KEY' },
  },
  '07-manifest-hash-mismatch': {
    build: () => seal(copyPayload(collected.payload), clone(collected.manifest), { breakDigest: true }),
    expect: { status: 'FAIL', code: 'MANIFEST-HASH-MISMATCH' },
  },
  '08-file-hash-mismatch': {
    build: () => {
      const payload = copyPayload(collected.payload);
      const manifest = clone(collected.manifest);
      const row = manifest.files.find((f) => f.path === 'project/research/EVIDENCE.md');
      const target = payload.find((e) => e.name === 'project/research/EVIDENCE.md');
      target.data = Buffer.concat([target.data, text('\nan edit nobody declared\n')]);
      // Size stays honest, hash does not: this is the tampering case, not truncation.
      row.byteLength = target.data.length;
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'FILE-HASH-MISMATCH' },
  },
  '09-file-size-mismatch': {
    build: () => {
      const payload = copyPayload(collected.payload);
      const manifest = clone(collected.manifest);
      manifest.files.find((f) => f.path === 'README-FIRST.md').byteLength += 10;
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'FILE-SIZE-MISMATCH' },
  },
  '10-declared-file-missing': {
    build: () => {
      const manifest = clone(collected.manifest);
      const payload = copyPayload(collected.payload).filter((e) => e.name !== 'reports/problems.json');
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'FILE-MISSING' },
  },
  '11-undeclared-file': {
    build: () => {
      const manifest = clone(collected.manifest);
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'project/research/smuggled.md', data: text('# not in the manifest\n') });
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'FILE-UNDECLARED' },
  },

  '12-path-traversal': {
    build: () => hostile('../escape.md'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '13-absolute-path': {
    build: () => hostile('/absolute.md'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '14-windows-drive-path': {
    build: () => hostile('C:/absolute.md'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '15-backslash-path': {
    build: () => hostile('project\\research\\EVIDENCE.md'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '16-duplicate-entry': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'README-FIRST.md', data: text('# a second one\n') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-DUPLICATE' },
  },
  '17-case-collision': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'readme-first.md', data: text('# the same file, differently cased\n') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-CASE-COLLISION' },
  },
  '30-file-directory-collision-file-first': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'project/docs/a', data: text('file') });
      payload.push({ name: 'project/docs/a/b.md', data: text('child') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-PATH-COLLISION', noTempPath: true },
  },
  '31-file-directory-collision-child-first': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'project/docs/a/b.md', data: text('child') });
      payload.push({ name: 'project/docs/a', data: text('file') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-PATH-COLLISION', noTempPath: true },
  },
  // Names another platform reads as a different name (independent audit 2026-11-04, F03):
  // each one extracts onto, or beside, a path the validator judged as a different file.
  '32-empty-segment': {
    build: () => hostile('project/research//EVIDENCE.md'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '33-trailing-dot': {
    build: () => hostile('project/docs/readme.md.'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '34-trailing-space': {
    build: () => hostile('project/docs/report.md '),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '35-alternate-data-stream': {
    build: () => hostile('project/research/EVIDENCE.md::$DATA'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '36-character-windows-replaces': {
    build: () => hostile('project/research/GATE?OFF'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '37-device-name': {
    build: () => hostile('project/docs/CON'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '38-short-name': {
    build: () => hostile('project/research/EVIDEN~1.MD'),
    expect: { status: 'FAIL', code: 'ZIP-PATH' },
  },
  '39-file-directory-collision-in-another-case': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'project/docs/A/child.md', data: text('child') });
      payload.push({ name: 'project/docs/a', data: text('file') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-PATH-COLLISION', noTempPath: true },
  },
  '40-unicode-form-collision': {
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({ name: 'project/docs/caf\u00e9.md', data: text('composed') });
      payload.push({ name: 'project/docs/cafe\u0301.md', data: text('decomposed') });
      return seal(payload, clone(collected.manifest), { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'ZIP-CASE-COLLISION' },
  },
  '18-unsupported-major-version': {
    build: () => {
      const manifest = clone(collected.manifest);
      manifest.formatVersion = '3.0.0';
      return seal(copyPayload(collected.payload), manifest);
    },
    expect: { status: 'INCOMPLETE', code: 'FORMAT-UNSUPPORTED' },
  },
  '19-client-ref-mismatch': {
    build: () => {
      const manifest = clone(collected.manifest);
      manifest.clientRef = 'someone-elses-job';
      return seal(copyPayload(collected.payload), manifest);
    },
    expect: { status: 'FAIL', code: 'CLIENT-REF-MISMATCH', expectedClientRef: 'my-job' },
  },

  '20-false-build-authorization': {
    // The attack this format exists to stop: a collected corpus asserting permission.
    build: () => {
      const manifest = clone(collected.manifest);
      manifest.buildAuthorized = true;
      manifest.gate.buildAuthorized = true;
      return seal(copyPayload(collected.payload), manifest);
    },
    expect: { status: 'FAIL', code: 'AUTHORIZATION-INCONSISTENT', buildAuthorized: false },
  },
  '21-gate-pass-but-review-incomplete': {
    // Subtler: the gate really did pass, and the three human steps did not happen.
    build: () => {
      const manifest = clone(approved.manifest);
      manifest.review.findingsReviewed = false;
      return seal(copyPayload(approved.payload), manifest);
    },
    expect: { status: 'FAIL', buildAuthorized: false },
  },

  '22-ledger-missing': {
    build: () => {
      const manifest = clone(collected.manifest);
      const payload = copyPayload(collected.payload).filter((e) => !e.name.endsWith('.fetches.jsonl'));
      manifest.files = manifest.files.filter((f) => !f.path.endsWith('.fetches.jsonl'));
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'LEDGER-MISSING' },
  },
  '23-ledger-chain-broken': {
    build: () => {
      const payload = copyPayload(collected.payload);
      const ledger = payload.find((e) => e.name.endsWith('.fetches.jsonl'));
      const rows = ledger.data.toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
      rows[0].prev = 'f'.repeat(64);          // links to a block that never existed
      ledger.data = text(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
      return seal(payload, clone(collected.manifest));
    },
    expect: { status: 'FAIL', code: 'LEDGER-INVALID' },
  },
  '24-capture-missing': {
    build: () => {
      const manifest = clone(collected.manifest);
      const capture = manifest.files.find((f) => f.role === 'RAW_CAPTURE');
      const payload = copyPayload(collected.payload).filter((e) => e.name !== capture.path);
      manifest.files = manifest.files.filter((f) => f.path !== capture.path);
      return seal(payload, manifest, { recomputeFiles: false });
    },
    expect: { status: 'FAIL', code: 'CAPTURE-MISSING' },
  },
  '25-secret-detected': {
    build: () => {
      const payload = copyPayload(collected.payload);
      const target = payload.find((e) => e.name === 'project/research/plan.json');
      // A synthetic key, shaped like the real thing and belonging to nobody.
      target.data = text(`{"topic":"x","notes":"fc-${'a1b2c3d4'.repeat(3)}"}\n`);
      return seal(payload, clone(collected.manifest));
    },
    expect: { status: 'FAIL', code: 'SECRET-DETECTED' },
  },

  '26-excessive-file-count': {
    build: () => {
      const payload = copyPayload(collected.payload);
      for (let i = 0; i < 40; i += 1) payload.push({ name: `project/research/raw/filler-${i}.md`, data: text(`# ${i}\n`) });
      return seal(payload, clone(collected.manifest));
    },
    expect: { status: 'FAIL', code: 'ZIP-SIZE-LIMIT', limits: { ...ZIP_LIMITS, maxEntries: 20 } },
  },
  '27-excessive-uncompressed-size': {
    build: () => seal(copyPayload(collected.payload), clone(collected.manifest)),
    expect: { status: 'FAIL', code: 'ZIP-SIZE-LIMIT', limits: { ...ZIP_LIMITS, maxTotalBytes: 64 } },
  },
  '28-suspicious-compression-ratio': {
    build: () => {
      const payload = copyPayload(collected.payload);
      // Two megabytes of one byte: over the ratio floor, and roughly 1000:1.
      payload.push({ name: 'project/research/raw/bomb.md', data: Buffer.alloc(2 * 1024 * 1024, 0x41), deflate: true });
      return seal(payload, clone(collected.manifest));
    },
    expect: { status: 'FAIL', code: 'ZIP-RATIO-LIMIT' },
  },
  '29-binary-body-is-not-scanned-as-text': {
    // Found 2026-10-02, running `doctor` on a Windows home folder: an ssh executable's
    // PEM marker was reported as a committed key. The same patterns judge a package, and
    // `docs/` is walked whole, so one vendored image or DLL with that string table would
    // FAIL a package that carries no secret. A NUL byte never occurs in text.
    build: () => {
      const payload = copyPayload(collected.payload);
      payload.push({
        name: 'project/docs/vendor/libssh2.dll',
        data: Buffer.concat([
          Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
          text(`-----BEGIN RSA PRIVATE ${'KEY'}----- ${'sk'}-${'0123456789abcdef'}0123`),
          Buffer.from([0x00, 0x00, 0xff]),
        ]),
      });
      return seal(payload, clone(collected.manifest));
    },
    expect: { status: 'PASS', buildAuthorized: false },
  },
};

/** A package whose only fault is one hostile entry name. */
function hostile(name) {
  const payload = copyPayload(collected.payload);
  payload.push({ name, data: text('# somewhere it should not be\n') });
  return seal(payload, clone(collected.manifest), { recomputeFiles: false });
}

// ---------------------------------------------------------------- the table, run

for (const [name, fixture] of Object.entries(FIXTURES)) {
  test(`fixture ${name}`, () => {
    const file = writeFixture(scratch, name, fixture.build());
    const result = validateArtifact({
      file,
      expectedClientRef: fixture.expect.expectedClientRef ?? null,
      limits: fixture.expect.limits ?? ZIP_LIMITS,
      tempRoot: scratch,
    });

    assert.equal(result.status, fixture.expect.status,
      `${name}: expected ${fixture.expect.status}, got ${result.status}`
      + `${result.errors.length ? `\n  ${result.errors.map((e) => `${e.code}: ${e.message}`).join('\n  ')}` : ''}`);

    if (fixture.expect.code) {
      const codes = result.errors.map((e) => e.code);
      assert.ok(codes.includes(fixture.expect.code),
        `${name}: expected error ${fixture.expect.code}, got ${codes.join(', ') || '(none)'}`);
    }
    if (fixture.expect.noTempPath) {
      const diagnostics = result.errors.map((error) => `${error.message} ${error.remedy ?? ''}`).join('\n');
      assert.ok(!diagnostics.includes(scratch) && !/fp-artifact-|EEXIST|ENOTDIR/.test(diagnostics),
        `${name}: structural ZIP error must not expose a materialization temp path`);
    }
    if ('buildAuthorized' in fixture.expect) {
      assert.equal(result.buildAuthorized, fixture.expect.buildAuthorized,
        `${name}: buildAuthorized should be ${fixture.expect.buildAuthorized}`);
    }
  });
}

// ---------------------------------------------------------------- the copy written out

// Two names that are one file on the machine that validates are refused by name, before anything is written out (ADR-0197).
// Of a pair those rules miss, the later entry was written over the earlier in the copy the checks read, and nothing said so
// (the independent audit 2026-11-04, F03's defence in depth). The pair is played here by a copy whose folder already holds
// one of the package's files: whatever the reason, a file that is there is not the one this entry is to become.
test('an entry whose file the written-out copy already holds is not written over it: nothing is judged or authorized', () => {
  const file = writeFixture(scratch, 'copy-taken', seal(copyPayload(approved.payload), clone(approved.manifest)));
  assert.equal(validateArtifact({ file, tempRoot: scratch }).buildAuthorized, true, 'the control: the package itself is approved');

  // The file there is a second name of one kept here, so what became of it is read after the copy is removed.
  const kept = path.join(scratch, 'copy-taken-kept.md');
  writeBytes(kept, text('another entry\n'));
  const taken = {
    'a file at the path of the brief': ['project/research/BRIEF.md', (at) => fs.linkSync(kept, at)],
    'a folder at the path of the brief': ['project/research/BRIEF.md', (at) => fs.mkdirSync(at)],
    'a file where the captures\' folder is to be': ['project/research/raw', (at) => fs.linkSync(kept, at)],
  };
  for (const [what, [entry, put]] of Object.entries(taken)) {
    const real = fs.mkdtempSync;
    let played = false;
    fs.mkdtempSync = (...args) => {
      const dir = real(...args);
      if (path.basename(dir).startsWith('fp-artifact-')) {
        fs.mkdirSync(path.join(dir, 'project', 'research'), { recursive: true });
        put(path.join(dir, ...entry.split('/')));
        played = true;
      }
      return dir;
    };
    let result;
    try { result = validateArtifact({ file, tempRoot: scratch }); } finally { fs.mkdtempSync = real; }

    assert.ok(played, `${what}: the package was never written out, so this asked nothing`);
    assert.equal(fs.readFileSync(kept, 'utf8'), 'another entry\n', `${what}: the file that was there was written over`);
    assert.equal(result.status, 'BLOCKED', what);
    assert.equal(result.buildAuthorized, false, what);
    const said = result.errors.map((err) => err.message).join('\n');
    assert.ok(said.includes(entry), `${what}: the entry is not named: ${said}`);
    assert.ok(!said.includes(scratch) && !/EEXIST|ENOTDIR/.test(said), `${what}: a temporary path is no help to the reader: ${said}`);
  }
});

// ---------------------------------------------------------------- the rule itself

test('a valid COLLECTED corpus is PASS and still forbids building', () => {
  const file = writeFixture(scratch, 'rule-collected', seal(copyPayload(collected.payload), clone(collected.manifest)));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS');
  assert.equal(result.buildAuthorized, false,
    'PASS means the package is internally valid; it must never by itself authorize a build');
});

test('a failed package cannot authorize a build however its fields read', () => {
  // Both claims true AND the package broken: authorization must not survive the failure.
  const manifest = clone(approved.manifest);
  const payload = copyPayload(approved.payload).filter((e) => e.name !== 'reports/problems.json');
  const file = writeFixture(scratch, 'rule-broken-approved', seal(payload, manifest, { recomputeFiles: false }));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.equal(result.buildAuthorized, false);
});

test('APPROVED_BRIEF requires every review field and an empty blocking list', () => {
  const base = clone(approved.manifest);
  assert.deepEqual(authorizationProblems(base), [], 'the approved fixture should be internally consistent');

  for (const key of ['mapClassified', 'findingsReviewed', 'briefReviewed']) {
    const broken = clone(base);
    broken.review[key] = false;
    assert.ok(authorizationProblems(broken).length, `${key}: false must break authorization`);
  }
  const blocked = clone(base);
  blocked.gate.blockingFindings = [{ code: 'x', message: 'y' }];
  assert.ok(authorizationProblems(blocked).length, 'a blocking finding must break authorization');

  const notPass = clone(base);
  notPass.gate.verdict = 'INCOMPLETE';
  assert.ok(authorizationProblems(notPass).length, 'a non-PASS verdict must break authorization');
});

test('every non-approved state refuses an authorization claim', () => {
  for (const state of ['COLLECTION_FAILED', 'REVIEW_REQUIRED', 'REVIEW_IN_PROGRESS', 'PREFLIGHT_BLOCKED']) {
    const manifest = clone(collected.manifest);
    manifest.state = state;
    manifest.buildAuthorized = true;
    const problems = authorizationProblems(manifest);
    assert.ok(problems.length, `${state} with buildAuthorized: true must be refused`);
  }
});

// ---------------------------------------------------------------- container properties

test('a symlink entry is refused, not followed', () => {
  const payload = copyPayload(collected.payload);
  // 0o120777: S_IFLNK. The body is the link target, which an extractor would honour.
  payload.push({ name: 'project/research/link.md', data: text('/etc/passwd'), unixMode: 0o120777 });
  const file = writeFixture(scratch, 'symlink', seal(payload, clone(collected.manifest), { recomputeFiles: false }));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => e.code === 'ZIP-SPECIAL-ENTRY'), 'a symlink must be named as a special entry');
});

test('a lying uncompressed size is caught by zlib, not by trusting the field', () => {
  // The central directory claims one byte; the entry inflates to far more. A reader that
  // believed the field would allocate one byte and be surprised.
  const bytes = rawZip([{ name: 'a.md', data: Buffer.alloc(4 * 1024 * 1024, 0x42), deflate: true, declareSize: 1 }]);
  const zip = openZip(bytes, { limits: { ...ZIP_LIMITS, ratioFloorBytes: 1, maxRatio: 1_000_000 } });
  assert.throws(() => zip.read('a.md'), /inflated to|could not be decompressed/,
    'the declared size must not be taken on trust');
});

// F05 (independent audit 2026-11-04): the reader took each entry's name, method and CRC-32 from
// the central directory, never comparing the local header or the bytes, so a package whose local
// header named README-ALTER.md where the directory lists README-FIRST.md, and one whose two
// CRC-32 fields were zeroed, validated PASS and stayed buildAuthorized - and Python's zipfile,
// like most extractors, refuses both. Where an entry's two headers lie, found as a reader finds
// them, by walking the central directory.
function headersOf(bytes, name) {
  const eocd = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = bytes.readUInt32LE(eocd + 16);
  for (let i = 0; i < bytes.readUInt16LE(eocd + 10); i += 1) {
    const nameLength = bytes.readUInt16LE(at + 28);
    if (bytes.toString('utf8', at + 46, at + 46 + nameLength) === name) return { central: at, local: bytes.readUInt32LE(at + 42) };
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  throw new Error(`no entry ${name}`);
}

/** The audit's two fixtures, on the approved package: a local name changed, and both CRC-32 fields zeroed. */
function auditFixtures() {
  const renamed = seal(copyPayload(approved.payload), clone(approved.manifest));
  Buffer.from('README-ALTER.md').copy(renamed, headersOf(renamed, 'README-FIRST.md').local + 30);
  const unchecked = seal(copyPayload(approved.payload), clone(approved.manifest));
  const readme = headersOf(unchecked, 'README-FIRST.md');
  unchecked.writeUInt32LE(0, readme.local + 14);
  unchecked.writeUInt32LE(0, readme.central + 16);
  return { renamed, unchecked };
}

test('a local header naming another entry than the directory lists is refused before anything is inflated (audit F05a)', () => {
  const { renamed } = auditFixtures();
  assert.ok(openZip(renamed).problems.some((p) => p.code === 'ZIP-READ' && p.path === 'README-FIRST.md' && p.detail.includes('"README-ALTER.md"')),
    'the container pass, which inflates nothing, did not see it');
  const result = validateArtifact({ file: writeFixture(scratch, 'f05-local-name', renamed), tempRoot: scratch });
  assert.equal(result.status, 'FAIL', JSON.stringify(result.errors));
  assert.equal(result.buildAuthorized, false);
  assert.ok(result.errors.some((e) => e.code === 'ZIP-READ' && e.message.includes('"README-FIRST.md"') && e.message.includes('README-ALTER.md')), JSON.stringify(result.errors));
});

test('each field an extractor takes from a local header must agree with the directory, and no other (audit F05)', () => {
  const problemsAfter = (patch) => {
    const zip = rawZip([{ name: 'a.md', data: 'a body long enough to be worth deflating, a body long enough', deflate: true }]);
    patch(zip, headersOf(zip, 'a.md').local);
    return openZip(zip).problems.map((p) => `${p.code} ${p.detail}`);
  };
  const fields = {
    'the compression method': (zip, at) => zip.writeUInt16LE(0, at + 8),
    encryption: (zip, at) => zip.writeUInt16LE(0x1, at + 6),
    'the UTF-8 name flag': (zip, at) => zip.writeUInt16LE(0x800, at + 6),
    'the CRC-32': (zip, at) => zip.writeUInt32LE(0, at + 14),
    'the compressed size': (zip, at) => zip.writeUInt32LE(zip.readUInt32LE(at + 18) + 1, at + 18),
    'the uncompressed size': (zip, at) => zip.writeUInt32LE(0, at + 22),
  };
  for (const [field, patch] of Object.entries(fields)) {
    const problems = problemsAfter(patch);
    assert.ok(problems.some((p) => p.startsWith('ZIP-READ ') && p.includes(field)), `${field}: ${JSON.stringify(problems)}`);
  }
  // The version needed, the timestamp and a deflate option bit change nothing an extractor writes.
  for (const patch of [(zip, at) => zip.writeUInt16LE(45, at + 4), (zip, at) => zip.writeUInt32LE(0x5a5a5a5a, at + 10), (zip, at) => zip.writeUInt16LE(0x2, at + 6)]) {
    assert.deepEqual(problemsAfter(patch), [], 'a field no extractor writes from was compared');
  }
});

test('an entry whose bytes do not match its CRC-32 is refused, in the manifest as in the payload (audit F05b)', () => {
  const { unchecked } = auditFixtures();
  const result = validateArtifact({ file: writeFixture(scratch, 'f05-crc', unchecked), tempRoot: scratch });
  assert.equal(result.status, 'FAIL', JSON.stringify(result.errors));
  assert.equal(result.buildAuthorized, false);
  assert.ok(result.errors.some((e) => e.code === 'ZIP-READ' && e.message.includes('README-FIRST.md') && e.message.includes('CRC-32')), JSON.stringify(result.errors));
  // The manifest is read before the payload, outside its loop: a body that does not read there is
  // a broken package too, not a validation that could not complete.
  const sealed = seal(copyPayload(approved.payload), clone(approved.manifest));
  const manifest = headersOf(sealed, 'manifest.json');
  sealed.writeUInt32LE(0, manifest.local + 14);
  sealed.writeUInt32LE(0, manifest.central + 16);
  const broken = validateArtifact({ file: writeFixture(scratch, 'f05-crc-manifest', sealed), tempRoot: scratch });
  assert.equal(broken.status, 'FAIL', JSON.stringify(broken.errors));
  assert.ok(broken.errors.some((e) => e.code === 'ZIP-READ' && e.message.includes('manifest.json') && e.message.includes('CRC-32')), JSON.stringify(broken.errors));
});

// The fresh-eyes review of #441 and #442, M-L1: a payload file whose body does not read is refused as
// ZIP-READ ("download the artifact again"), and it is not written out - but the guard before the chain
// check named only the hash and size mismatches, so the chain check ran over a corpus missing it and added
// CAPTURE-MISSING and LEDGER-INVALID for a capture, LEDGER-MISSING ("the corpus arrived without its
// ledger") for the ledger, each with the paid remedy to regenerate the package. Both CRC-32 fields agree,
// so the container opens and only the body is wrong. Its remedy then names the way on if another download
// reads the same, where "download the artifact again" stopped (found 2026-11-09, while ADR-0232's remedies
// were written; ADR-0243).
test('a payload file whose body does not read is the one problem named: no chain check runs over a corpus without it (the fresh-eyes review of #441 and #442, M-L1)', () => {
  const capture = collected.payload.find((e) => e.name.startsWith('project/research/raw/') && !e.name.endsWith('.jsonl')).name;
  for (const name of [capture, 'project/research/raw/.fetches.jsonl']) {
    const sealed = seal(copyPayload(collected.payload), clone(collected.manifest));
    assert.equal(validateArtifact({ file: writeFixture(scratch, 'm-l1-base', sealed), tempRoot: scratch }).status, 'PASS', 'the package before its CRC-32 is broken');
    const at = headersOf(sealed, name);
    const wrong = (sealed.readUInt32LE(at.central + 16) ^ 1) >>> 0;
    sealed.writeUInt32LE(wrong, at.local + 14);
    sealed.writeUInt32LE(wrong, at.central + 16);
    assert.deepEqual(openZip(sealed).problems, [], `${name}: the container must open, its body alone wrong`);
    const result = validateArtifact({ file: writeFixture(scratch, 'm-l1', sealed), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', name);
    assert.deepEqual(result.errors.map((e) => `${e.code} ${e.path}`), [`ZIP-READ ${name}`], `${name}: ${JSON.stringify(result.errors)}`);
    assert.match(result.errors[0].message, /does not match its CRC-32/);
    assert.equal(result.errors[0].remedy, 'download the artifact again; if it fails the same way, the package itself is damaged - regenerate it from the original corpus');
  }
});

test('a ZIP that defers its CRC-32 and sizes to a data descriptor is read, and its bytes are still checked (audit F05)', () => {
  const zip = rawZip([
    { name: 'stored.md', data: 'stored body', descriptor: true },
    { name: 'deflated.md', data: 'deflated body, deflated body, deflated body', deflate: true, descriptor: true },
  ]);
  const opened = openZip(zip);
  assert.deepEqual(opened.problems, []);
  assert.equal(opened.read('stored.md').toString('utf8'), 'stored body');
  assert.equal(opened.read('deflated.md').toString('utf8'), 'deflated body, deflated body, deflated body');
  const wrong = Buffer.from(zip);
  wrong.writeUInt32LE(0, headersOf(wrong, 'stored.md').central + 16);
  assert.deepEqual(openZip(wrong).problems, [], 'bit 3 defers the local fields, so only the directory says what the CRC-32 is');
  assert.throws(() => openZip(wrong).read('stored.md'), /CRC-32/);
});

test('a body is checked against its CRC-32 on a Node without zlib.crc32, which 22.0 and 22.1 lack and the runtime checks admit (#442 review)', () => {
  const body = 'deflated body, deflated body, deflated body';
  const zip = rawZip([{ name: 'stored.md', data: 'stored body' }, { name: 'deflated.md', data: body, deflate: true }]);
  const wrong = Buffer.from(zip);
  const at = headersOf(wrong, 'deflated.md');
  wrong.writeUInt32LE(0x12345678, at.local + 14);
  wrong.writeUInt32LE(0x12345678, at.central + 16);
  // Taken away and put back in one synchronous step, so nothing else in this process meets it gone.
  const native = Object.getOwnPropertyDescriptor(zlib, 'crc32');
  let read;
  let refusal;
  delete zlib.crc32;
  try {
    const opened = openZip(zip);
    read = opened.names.map((name) => opened.read(name).toString('utf8'));
    try { openZip(wrong).read('deflated.md'); } catch (err) { refusal = err; }
  } finally {
    if (native) Object.defineProperty(zlib, 'crc32', native);
  }
  assert.deepEqual(read, ['stored body', body]);
  // The writer's sum, pinned to the published vectors (audit.test.mjs): zlib.crc32 is the very
  // function 22.0 and 22.1 lack, and a test that computed with it threw there (re-review of #442).
  const sum = `0x${crc32(Buffer.from(body)).toString(16).padStart(8, '0')}`;
  assert.equal(refusal?.code, 'ZIP-READ', String(refusal));
  assert.ok(refusal.message.includes(`the directory declares 0x12345678, its bytes give ${sum}`), refusal.message);
});

test('a local header giving its sizes as ZIP64 is refused for that, not as a disagreement with the directory (#442 review)', () => {
  // 0xFFFFFFFF in the local sizes, the real ones in a ZIP64 extra field, 32-bit sizes in the
  // directory: the two headers agree, and the reader, which does not implement ZIP64, must say why it refuses.
  const data = 'a body long enough to be worth deflating, a body long enough';
  const problems = openZip(rawZip([{ name: 'a.md', data, deflate: true, zip64Local: true }])).problems;
  assert.deepEqual(problems.map((p) => [p.code, p.path]), [['ZIP-READ', 'a.md']], JSON.stringify(problems));
  assert.equal(problems[0].detail, 'entry "a.md" uses ZIP64 size fields in its local header, which this reader does not implement');
  // With bit 3 set the local sizes are not the ones read, so they are not judged: such an entry still reads.
  const deferred = openZip(rawZip([{ name: 'a.md', data, deflate: true, zip64Local: true, descriptor: true }]));
  assert.deepEqual(deferred.problems, []);
  assert.equal(deferred.read('a.md').toString('utf8'), data);
});

// The review from six points of view, 2026-12-24, F-44: the reader opened what the directory lists and asked nothing of the
// bytes between, so a package holding another entry in front, 5,000 bytes behind its end record, or a second record inside one,
// validated PASS and authorized building, while an extractor that reads front to back - Perl's and Java's stream readers, tar
// from a pipe - meets the unlisted entry. The entries fill the file now, from its first byte to its directory, and the
// directory's end record ends it. What ordinary writers leave - descriptors of each form, a comment, folder entries - is read.
test('an archive holding bytes its directory does not list is refused, wherever they stand, and what ordinary writers leave is read', () => {
  const hidden = rawZip([{ name: 'project/research/NOT_LISTED.md', data: 'not listed' }]);
  const local = hidden.subarray(0, hidden.readUInt32LE(hidden.length - 6));
  // `zip` with `bytes` put in at `at`, every offset past it moved.
  const withBytes = (zip, at, bytes) => {
    const out = Buffer.concat([zip.subarray(0, at), bytes, zip.subarray(at)]);
    const eocd = zip.length - 22;
    const directory = zip.readUInt32LE(eocd + 16);
    for (let p = directory, n = 0; n < zip.readUInt16LE(eocd + 10); n += 1) {
      const offset = zip.readUInt32LE(p + 42);
      if (offset >= at) out.writeUInt32LE(offset + bytes.length, p + bytes.length + 42);
      p += 46 + zip.readUInt16LE(p + 28) + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    }
    out.writeUInt32LE(directory + bytes.length, eocd + bytes.length + 16);
    return out;
  };
  const sealed = seal(copyPayload(approved.payload), clone(approved.manifest));
  const second = headersOf(sealed, openZip(sealed).names[1]).local;
  for (const [label, bytes, says] of [
    ['an entry in front', withBytes(sealed, 0, local), /begins at byte \d+, and what is listed before it ends at byte 0: .* would read other entries there than the directory lists/],
    ['an entry between two', withBytes(sealed, second, local), new RegExp(`and what is listed before it ends at byte ${second}: `)],
    ['an entry before the directory', withBytes(sealed, sealed.readUInt32LE(sealed.length - 6), local), /the central directory begins at byte \d+, and what is listed before it ends at byte \d+: /],
    ['bytes behind the end record', Buffer.concat([sealed, Buffer.alloc(5000, 65)]), /the archive's end record ends it at byte \d+, its comment counted, and the file ends at \d+/],
  ]) {
    const result = validateArtifact({ file: writeFixture(scratch, `fills-${label.replace(/\W+/g, '-')}`, bytes), tempRoot: scratch });
    assert.deepEqual([result.status, result.buildAuthorized], ['FAIL', false], label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-READ' && says.test(e.message)), `${label}: ${JSON.stringify(result.errors)}`);
  }
  // Behind an entry whose sizes follow it in a descriptor, where a descriptor's own bytes are no entry's and another record's are.
  const followed = rawZip([{ name: 'a.md', data: 'a body', descriptor: true }, { name: 'b.md', data: 'the last' }]);
  const [behind] = openZip(withBytes(followed, headersOf(followed, 'b.md').local, local)).problems;
  assert.match(String(behind?.detail), /^entry "b[.]md" begins at byte \d+, and what is listed before it ends at byte \d+, where a data descriptor of 12, 16, 20 or 24 bytes follows: /);
  // Inside an entry: a stored body with its sizes deferred, which a front-to-back reader ends at the first signature it meets, and
  // a deflate stream that ends before the size the headers give it.
  const deferred = openZip(rawZip([{ name: 'a.md', descriptor: true, data: Buffer.concat([text('a'), Buffer.from([0x50, 0x4b, 0x07, 0x08]), local]) }]));
  assert.deepEqual(deferred.problems.map((p) => p.code), ['ZIP-READ'], JSON.stringify(deferred.problems));
  const padded = openZip(rawZip([{ name: 'a.md', data: 'a body', deflated: Buffer.concat([zlib.deflateRawSync(text('a body')), local]) }]));
  assert.deepEqual(padded.problems, []);
  assert.throws(() => padded.read('a.md'), (err) => err.code === 'ZIP-READ' && /bytes/.test(err.message));

  // A descriptor with the signature and without it, with 4-byte sizes and with ZIP64's; and folder entries among the files.
  for (const descriptor of [12, 16, 20, 24]) {
    const opened = openZip(rawZip([{ name: 'project/', data: '' }, { name: 'project/a.md', data: 'a body, a body, a body', deflate: true, descriptor },
      { name: 'project/b.md', data: 'stored', descriptor }, { name: 'project/docs/', data: '', descriptor }, { name: 'project/c.md', data: 'the last' }]));
    assert.deepEqual(opened.problems, [], `a descriptor of ${descriptor} bytes`);
    assert.deepEqual(opened.names.map((name) => opened.read(name).toString('utf8')), ['a body, a body, a body', 'stored', 'the last'], `${descriptor}`);
  }
  // A folder entry that carries bytes, by either of its sizes, and one a writer deflated the nothing of (the phase-2 review of the
  // collection, 2026-12-26, F17).
  const folder = (shape) => openZip(rawZip([{ name: 'project/docs/', ...shape }, { name: 'project/a.md', data: 'a body' }])).problems.map((p) => `${p.code} ${p.detail}`);
  const carries = (n) => [`ZIP-SPECIAL-ENTRY folder entry "project/docs/" carries ${n} bytes, where a folder has no content`];
  assert.deepEqual(folder({ data: 'hidden' }), carries(6));
  assert.deepEqual(folder({ data: 'x', deflated: zlib.deflateRawSync('x') }), carries(3), 'no more bytes than a deflated nothing may take');
  assert.deepEqual(folder({ data: '', deflated: Buffer.concat([zlib.deflateRawSync(''), local]) }), carries(2 + local.length));
  for (const level of [0, 9]) assert.deepEqual(folder({ data: '', deflated: zlib.deflateRawSync('', { level }), descriptor: true }), [], `an empty body deflated at level ${level}`);
  const comment = Buffer.from('a comment');
  const commented = Buffer.concat([sealed, comment]);
  commented.writeUInt16LE(comment.length, sealed.length - 2);
  assert.equal(validateArtifact({ file: writeFixture(scratch, 'fills-comment', commented), tempRoot: scratch }).status, 'PASS', 'an archive with a comment');
});

test('the fixtures an independent reader refuses are refused here, and the archives it reads are read (audit F05)', () => {
  const { renamed, unchecked } = auditFixtures();
  const cases = {
    approved: seal(copyPayload(approved.payload), clone(approved.manifest)),
    renamed,
    unchecked,
    descriptor: rawZip([{ name: 'a.md', data: 'a body, a body, a body', deflate: true, descriptor: true }]),
  };
  const files = Object.entries(cases).map(([name, bytes]) => writeFixture(scratch, `f05-reader-${name}`, bytes));
  const script = [
    'import json, sys, zipfile',
    'out = []',
    'for f in sys.argv[1:]:',
    '    with zipfile.ZipFile(f) as z:',
    '        out.append(z.testzip())',
    'print(json.dumps(out))',
  ].join('\n');
  const python = JSON.parse(execFileSync(requirePython('the agreement with an independent ZIP reader'), ['-I', '-c', script, ...files], { encoding: 'utf8' }));
  const here = Object.values(cases).map((bytes) => {
    const zip = openZip(bytes);
    if (zip.problems.length) return zip.problems[0].path;
    for (const name of zip.names) {
      try { zip.read(name); } catch (err) { return err.entry; }
    }
    return null;
  });
  assert.deepEqual(python, [null, 'README-FIRST.md', 'README-FIRST.md', null], 'the independent reader moved, so the controls no longer say what they did');
  assert.deepEqual(here, python);
});

test('validation writes nothing outside its own temporary directory', () => {
  const before = fs.readdirSync(scratch).length;
  const file = writeFixture(scratch, 'traversal-write-check', hostile('../../escape.md'));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  const after = fs.readdirSync(scratch).filter((n) => n.endsWith('.zip')).length;
  assert.ok(after >= 1, 'the fixture itself is still there');
  assert.ok(!fs.existsSync(path.join(scratch, '..', 'escape.md')), 'nothing was written beside the temp directory');
  assert.ok(before >= 0);
});

test('the source artifact is never modified', () => {
  const file = writeFixture(scratch, 'immutability', seal(copyPayload(approved.payload), clone(approved.manifest)));
  const before = sha256(fs.readFileSync(file));
  validateArtifact({ file, tempRoot: scratch });
  assert.equal(sha256(fs.readFileSync(file)), before, 'validating an artifact must not change it');
});

test('an error never carries the secret it found', () => {
  const secret = `fc-${'a1b2c3d4'.repeat(3)}`;
  const payload = copyPayload(collected.payload);
  payload.find((e) => e.name === 'project/research/plan.json').data = text(`{"topic":"x","notes":"${secret}"}\n`);
  const file = writeFixture(scratch, 'secret-not-echoed', seal(payload, clone(collected.manifest)));
  const result = validateArtifact({ file, tempRoot: scratch });

  assert.equal(result.status, 'FAIL');
  const printed = canonicalJson(result);
  assert.ok(!printed.includes(secret),
    'the report quoted the credential it was refusing - which copies it into every log that prints the report');
  assert.ok(printed.includes('firecrawl-key'), 'the report should name the PATTERN that matched');
});

// The review from six points of view, 2026-12-24, F-19: a page whose text holds a string shaped like a key - a vendor's
// documentation prints its example keys - failed every package of its corpus, with "rotate it, then regenerate the artifact
// without it" for a capture nobody may edit, so the collector lost a corpus it had paid for. In the captures such a match is a
// warning naming the file and the pattern; elsewhere it fails as before. A key the running machine holds itself is no example:
// that very value fails a package wherever it stands, in a binary and a large file too (ADR-0301).
test('text shaped like a key is a warning in a capture and a failure elsewhere, and a key this machine holds fails wherever it stands', async () => {
  const { credentialsIn } = await import('../lib/artifact-validator.mjs');
  const shaped = `AKIA${'X'.repeat(16)}`;
  const held = [{ name: 'FIRECRAWL_API_KEY', value: ['held', 'by', 'this', 'machine', 'alone'].join('-') }];
  const found = (name, body, keys = held) => credentialsIn([[name, Buffer.isBuffer(body) ? body : text(body)]], keys).map(({ fails, message }) => [fails, message]);
  assert.deepEqual(found('project/research/raw/a.md', `one\ntwo ${shaped}\n`), [[false, 'project/research/raw/a.md:2 matches the aws-access-key-id credential pattern, in text research/raw/ holds']]);
  // Every line of it: the reader told of the first alone read an example there, and nothing sent them to the next one.
  const lines = (n) => Array.from({ length: n }, () => `${shaped} ${shaped}\n\n`).join('');
  for (const [n, at] of [[3, '1, 3, 5'], [10, '1, 3, 5, 7, 9, 11, 13, 15, 17, 19'], [12, '1, 3, 5, 7, 9, 11, 13, 15, 17, 19 (12 lines in all)']]) {
    assert.deepEqual(found('project/research/raw/a.md', lines(n)), [[false, `project/research/raw/a.md:${at} match the aws-access-key-id credential pattern, in text research/raw/ holds`]]);
    assert.deepEqual(found('project/docs/a.md', lines(n)), [[true, `project/docs/a.md:${at} match the aws-access-key-id credential pattern`]]);
  }
  for (const name of ['project/research/EVIDENCE.md', 'project/docs/a.md', 'project/research/rawer/a.md', 'reports/problems.json']) {
    assert.deepEqual(found(name, `one\ntwo ${shaped}\n`), [[true, `${name}:2 matches the aws-access-key-id credential pattern`]]);
  }
  for (const [what, body] of [['a capture', `x ${held[0].value}\n`], ['a binary', Buffer.concat([Buffer.alloc(4), text(held[0].value)])], ['a file past the pattern scan', `${'x'.repeat(600 * 1024)}${held[0].value}`]]) {
    assert.deepEqual(found('project/research/raw/a.md', body), [[true, 'project/research/raw/a.md holds the value of FIRECRAWL_API_KEY, a key this machine holds']], what);
  }
  assert.deepEqual(found('project/research/raw/a.md', `x ${held[0].value}\n`, []), [], 'a value no key of this machine\'s has is no finding');
  const told = JSON.stringify(credentialsIn([['project/research/raw/a.md', text(`${shaped} ${held[0].value}`)]], held));
  assert.ok(!told.includes(shaped) && !told.includes(held[0].value), 'the value is quoted');

  // A package whose capture prints one validates, and says so; validated by a machine that holds it, it fails.
  const root = collectedProject();
  const body = `# Keys\n\nA page of a vendor's documentation, long enough to be a capture of its own.\n\nExample: ${shaped}\n\nMore words follow here.\n`;
  const capture = capturePage(root, 'https://keys.example/access', body);
  const { payload, manifest } = basePackage(root);
  const file = writeFixture(scratch, 'shaped-like-a-key', seal(payload, manifest));
  const passes = validateArtifact({ file, tempRoot: scratch });
  assert.equal(passes.status, 'PASS', JSON.stringify(passes.errors));
  assert.deepEqual(passes.warnings.filter((w) => w.code === 'CREDENTIAL-SHAPED-TEXT').map((w) => w.path), [`project/${capture}`]);
  const own = validateArtifact({ file, tempRoot: scratch, heldKeys: [{ name: 'SERPAPI_API_KEY', value: shaped }] });
  assert.deepEqual([own.status, own.errors.map((e) => e.code)], ['FAIL', ['SECRET-DETECTED']]);
  assert.match(own.errors[0].remedy, /^revoke that key where it was issued and set the new one here/);

  // A hundred of a kind are listed, and one more says how many were found past them (ADR-0263).
  const prints = Array.from({ length: 102 }, (_, i) => ({ name: `project/research/raw/prints-${i}.md`, data: text(`Example: ${shaped}\n`) }));
  const many = validateArtifact({ file: writeFixture(scratch, 'many-shaped', seal([...copyPayload(collected.payload), ...prints], clone(collected.manifest))), tempRoot: scratch });
  const notes = many.warnings.filter((w) => w.code === 'CREDENTIAL-SHAPED-TEXT');
  assert.deepEqual([many.status, notes.length], ['PASS', 101], JSON.stringify(many.errors.slice(0, 2)));
  assert.match(notes.at(-1).message, /^2 more CREDENTIAL-SHAPED-TEXT problems /);
});

// `sk-` and any sixteen characters took ordinary words for a key: a capture is named after its page's title, so EVIDENCE.md failed the
// package of a page titled "SK Hynix reports its results", as an address with such words in it did (found in the fix of F-19). A key of
// each form that begins so is one: OpenAI's, Anthropic's, OpenRouter's, and those a run of sixteen letters and figures would miss,
// LiteLLM's 22 characters, a hyphen anywhere among them, a UUID, as Langfuse's are, and Helicone's four groups of seven.
test('words joined by hyphens are no key though they begin with sk-, and a key of each form that begins so is one', async () => {
  const { credentialsIn } = await import('../lib/artifact-validator.mjs');
  const found = (string) => credentialsIn([['project/docs/notes.md', text(`see ${string} there\n`)]]).map((c) => c.pattern);
  const digest = (i, form) => createHash('sha512').update(`key ${i}`).digest(form);
  for (const words of ['research/raw/2026-12-25-sk-hynix-reports-its-results-of-the-year-news-d0ad106e.md', 'https://news.example/sk-hynix-reports-its-results-', 'sk-learn-contrib-examples',
    'sk-hynix-internationalization-of-memory', 'https://news.example/sk-Hynix-Reports-Its-Results', 'sk-hynix_5g_plans_of_2026', 'sk-what-rfc9110-says-of-it', `sk-${'one-more-word-'.repeat(10)}`,
    'risk-management-framework-2026', ...['task', 'desk'].map((word) => `${word}-${digest(0, 'hex').slice(0, 32)}`)]) assert.deepEqual(found(words), [], words);
  assert.deepEqual(found(['sk', 'lf', 'abcdef12', '3456', '4789', 'abcd', '123456abcdef'].join('-')), ['openai-style-key'], 'a UUID that reads like words');
  for (let i = 0; i < 100; i += 1) {
    const [url64, hex] = [digest(i, 'base64url'), digest(i, 'hex')];
    const small = hex.replace(/\d/g, (d) => 'ghijklmnop'[d]);
    const groups = (from, sizes) => sizes.map((n, at) => from.slice(at * 12, at * 12 + n)).join('-');
    for (const key of [url64.slice(0, 22), url64.replace(/[-_]/g, '').slice(0, 48), `proj-${url64}`, `ant-api03-${url64}`, `or-v1-${hex.slice(0, 64)}`, hex.slice(0, 32), small.slice(0, 48),
      groups(hex, [8, 4, 4, 4, 12]), `helicone-${groups(small, [7, 7, 7, 7])}`]) assert.deepEqual(found(`sk-${key}`), ['openai-style-key'], `key ${i}, ${key.length} characters`);
  }
});

// F-19, its other half: a page's best sentence is drafted as its Finding, so what the capture was forgiven failed the package
// one file further. In the files the kit writes from what it captured such a match is the same warning where a captured page
// prints that text; any other fails, whatever stands beside it - the address a page was asked for at, which may carry the
// operator's own token, among it - and a file a person writes is no such file.
test('in the files the kit writes from its captures, text a captured page prints is a warning and any other fails, each match by itself', async () => {
  const { credentialsIn } = await import('../lib/artifact-validator.mjs');
  const [page, other] = ['Q', 'Z'].map((c) => `AKIA${c.repeat(16)}`);
  // What is said of `name` where one captured page prints `raw`: 'warns 2' and 'fails 3, 5', by the lines.
  const captured = (body, front = 'url: https://keys.example/access') => `---\n${front}\n---\n\n${body}`;
  const beside = (name, body, [file, held], keys = []) => credentialsIn([[name, text(body)], [`project/${file}`, text(held)]], keys)
    .filter((c) => c.path === name).map((c) => `${c.fails ? 'fails' : 'warns'} ${c.message.slice(name.length + 1).split(' match')[0]}`);
  const said = (name, body, raw = `Example: ${page}\n`, keys = []) => beside(name, body, ['research/raw/a.md', captured(raw)], keys);
  const below = (names) => names.map((name) => `project/research/${name}`);
  for (const name of ['README-FIRST.md', 'reports/collection-summary.md', 'reports/problems.json', ...below(['EVIDENCE.md', 'SOURCES.md', 'MAP.md', 'BRIEF.md', 'TIMELINE.md',
    'witnesses.jsonl', 'audits/a-v0.1-2026-12-25.md', 'audits/index.json', 'BRIEF.md.bak-2026-12-25', 'MAP.md.bak-2026-12-25-2'])]) {
    assert.deepEqual(said(name, `one\n${page}\n`), ['warns 2'], name);
    assert.deepEqual(said(name, `${page}\n${other}\n${page} ${other}\n`), ['warns 1, 3', 'fails 2, 3'], name);
    assert.deepEqual(said(name, `${other}\n${page}\n`), ['fails 1', 'warns 2'], name);
  }
  for (const name of ['project/AGENTS.md', 'project/START_HERE.md', 'project/docs/a.md', 'project/docs/decisions/x/research/EVIDENCE.md',
    ...below(['DISCOVERY.md', 'DISCOVERY.md.bak-2026-12-25', 'PRIOR.md', 'plan.json', 'requests/r.json', 'notes.md', 'EVIDENCE.md.txt', 'old/EVIDENCE.md'])]) {
    assert.deepEqual(said(name, `one\n${page}\n`), ['fails 2'], name);
  }
  const evidence = 'project/research/EVIDENCE.md';
  // A key this machine holds fails there too, and a capture holding one, which no package takes, speaks for nothing.
  const own = { name: 'SERPAPI_API_KEY', value: ['held', 'by', 'this', 'machine', 'alone'].join('-') };
  assert.deepEqual(credentialsIn([[evidence, text(`${own.value}\n`)], ['project/research/raw/a.md', text('x\n')]], [own]).map((c) => c.message), [`${evidence} holds the value of SERPAPI_API_KEY, a key this machine holds`]);
  assert.deepEqual(said(evidence, `${page}\n`, `${page} ${own.value}\n`, [own]), ['fails 1']);
  // A page's text is what a capture's body holds, and nothing else is.
  for (const [what, file, held] of [
    ['its address and command, in its front matter', 'research/raw/a.md', captured('Example.\n', `url: https://keys.example/${page}\ncommand: scrape https://keys.example/${page}`)],
    ['the ledger', 'research/raw/.fetches.jsonl', captured(page)],
    ['the source a page was converted from', 'research/raw/a.source.html', captured(page)],
    ['a file in a folder', 'research/raw/kept/a.md', captured(page)],
    ['a copy of a capture elsewhere', 'docs/a.md', captured(page)],
    ['a file no fetch wrote', 'research/raw/notes.md', `${page}\n`],
    ['one whose front matter names no address', 'research/raw/a.md', captured(page, 'title: Keys')],
  ]) assert.deepEqual(beside(evidence, `${page}\n`, [file, held]), ['fails 1'], what);

  // Compared as the page shows it: the extractor takes a page's marks out of a sentence and cuts a long one, and whoever rewrites
  // the row types what the page shows.
  const google = ['AIza', 'Sy', 'B-', '_', 'd'.repeat(30)].join('');
  const long = `?token=${'a1b2c3d4'.repeat(40)}`;
  for (const [what, shaped, cell, drafts] of [
    ['a mark inside it', `**AKIA**${'Q'.repeat(16)}`, page, true],
    ['an underscore the extractor takes out', google, google.replace('_', ''), true],
    ['a long address, cut', `https://keys.example/${long}`, long.slice(0, 100), true],
    ['a backslash of the page\'s Markdown', google.replace('_', '\\_'), google, false],
    ['an invisible character', `AKIA\u200B${'Q'.repeat(16)}`, page, false],
  ]) {
    const raw = `${shaped} is limited to 100 requests per minute.\n`;
    if (drafts) assert.ok(firstFinding(raw).includes(cell), `${what}: the extractor drafts ${firstFinding(raw)}`);
    assert.deepEqual([said(evidence, `| E-01 | ${cell} |\n`, raw), said(evidence, `| E-01 | ${cell} |\n`)], [['warns 1'], cell === page ? ['warns 1'] : ['fails 1']], what);
  }

  // Looked for in time in proportion to the page, whatever repeats itself: the near matches use up V8's first, simple search, and the one
  // after it compared nearly the whole text at each place of the run, for 8 s of processor time (the phase-2 review of the collection,
  // 2026-12-26, F5).
  const letters = `?token=${'a'.repeat(16 * 1024)}`;
  const from = process.cpuUsage();
  assert.deepEqual(said(evidence, `${letters}\n`, `${`${letters.slice(0, -1)}!\n`.repeat(6)}${'a'.repeat(256 * 1024)}\n`), ['fails 1']);
  const { user, system } = process.cpuUsage(from);
  assert.ok(user + system < 1_000_000, `${Math.round((user + system) / 1000)} ms of processor time for a text of one letter`);
  assert.deepEqual(said(evidence, `${letters}\n`, `${'words '.repeat(1000)}${letters}\n`), ['warns 1'], 'a long text that a page prints');

  // A PEM header marks a key and is none: what follows it, up to its last line, has to stand in a capture as well.
  const line = (kind) => `-----${kind} PRIVATE KEY-----`;
  const [begin, end] = [line('BEGIN'), line('END')];
  const lines = (c, n = 3) => Array.from({ length: n }, (_, i) => `${c}${i}`.repeat(32));
  const printed = `The file starts with ${begin} and is Base64.\n\n${begin}\n${lines('M').join('\n')}\n${end}\n`;
  for (const [what, body, is] of [
    ['the header in a sentence', `| E-01 | The file starts with ${begin} and is Base64. |\n| E-02 | another page |\n`, 'warns 1'],
    ['the page\'s own key, on one line', `${begin} ${lines('M').join(' ')} ${end}\n`, 'warns 1'],
    ['the page\'s own key, and past its last line a commit', `${begin} ${lines('M').join(' ')} ${end}\nfixed in ${'0a1b2c3d'.repeat(5)}\n`, 'warns 1'],
    ['the page\'s own key, cut', `${begin} ${lines('M').join(' ').slice(0, 180)}…\n`, 'warns 1'],
    ['another key, on one line', `${begin} ${lines('N').join(' ')} ${end}\n`, 'fails 1'],
    ['another key, on lines of its own', `x\n${begin}\n${lines('N').join('\n')}\n${end}\n`, 'fails 2'],
    ['another key without its last line', `${begin}\n${lines('N').join('\n')}\n`, 'fails 1'],
    ['another key under a header of its own', `${begin}\nProc-Type: 4,ENCRYPTED\n\n${lines('N').join('\n')}\n${end}\n`, 'fails 1'],
    ['one line of it another\'s', `${begin} ${[...lines('M', 2), ...lines('N', 1)].join(' ')} ${end}\n`, 'fails 1'],
  ]) assert.deepEqual(said(evidence, body, printed), [is], what);
  assert.deepEqual(said(evidence, `${begin} ${lines('M').join(' ')} ${end}\n`, 'Another page.\n'), ['fails 1'], 'no page prints the header');

  // Past a bound no corpus comes near - each text looked for in each capture - a text counts as held by none, so a package made
  // to be slow ends at once.
  const many = Array.from({ length: 20_000 }, (_, i) => `AKIA${String(i).padStart(16, '0')}`).join('\n');
  assert.deepEqual(said(evidence, many, `${many}\n${'x'.repeat(200 * 1024)}\n`), ['fails 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 (20000 lines in all)']);
});

// The same review, F-43: the validator asked only that each file be declared, and the manifest is the package author's, so a
// package holding `project/.claude/settings.json`, which can name a command for an agent's host to run, or a `CLAUDE.md` of its
// own, validated PASS and authorized building. What a package holds is one list, which the producer collects by and the
// validator refuses by (ADR-0301): the kit's own files at a project's root and what is below research/ and docs/.
test('a declared file no package holds is refused and authorizes nothing, and every file the producer packs is on the list', () => {
  const judged = (name) => validateArtifact({ file: writeFixture(scratch, 'held', seal([...copyPayload(approved.payload), { name, data: text('placeholder\n') }], clone(approved.manifest))), tempRoot: scratch });
  for (const name of ['project/.claude/settings.json', 'project/CLAUDE.md', '.claude/settings.json', 'CLAUDE.md', 'project/package.json', 'project/researched/a.md',
    'research/a.md', 'reports/other.md', 'schemas/other.json', 'project/docs.md']) {
    const result = judged(name);
    assert.deepEqual([result.status, result.buildAuthorized], ['FAIL', false], name);
    assert.ok(result.errors.some((e) => e.code === 'FILE-UNDECLARED' && e.path === name && e.message.startsWith(`${name} is declared, and no Fetchproof package holds such a file: `)), `${name}: ${JSON.stringify(result.errors)}`);
  }
  for (const name of ['project/docs/a.md', 'project/docs/deep/er/b.bin', 'project/research/notes.txt']) assert.deepEqual([judged(name).status, judged(name).buildAuthorized], ['PASS', true], name);

  // A project holding every such file at its root: the package leaves them out, and validates.
  const root = approvedProject();
  for (const rel of ['.claude/settings.json', 'CLAUDE.md', 'package.json', 'src/a.mjs', '.gitignore', 'docs/figure.bin', 'docs/.hidden', 'research/notes/a.txt']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'placeholder\n');
  }
  const made = basePackage(root);
  const names = made.payload.map((e) => e.name);
  for (const rel of ['.gitignore', 'docs/figure.bin', 'docs/.hidden', 'research/notes/a.txt']) assert.ok(names.includes(`project/${rel}`), rel);
  for (const rel of ['.claude/settings.json', 'CLAUDE.md', 'package.json', 'src/a.mjs']) assert.ok(!names.includes(`project/${rel}`), rel);
  const whole = validateArtifact({ file: writeFixture(scratch, 'held-whole', seal(made.payload, made.manifest)), tempRoot: scratch });
  assert.deepEqual([whole.status, whole.buildAuthorized], ['PASS', true], JSON.stringify(whole.errors));
});

test('the topic may be in the manifest and is never in the package name', () => {
  assert.ok(collected.manifest.topic.length > 0, 'the manifest carries the topic for a consumer to display');
  // The filename is the one field that leaks before anybody opens anything.
  const name = `fetchproof-corpus-v1-${collected.manifest.clientRef ?? `run-${collected.manifest.source.workflowRunId}`}.zip`;
  assert.ok(!name.toLowerCase().includes('fixture'), 'the package name must not carry the topic');
});

test('an unreadable file is BLOCKED, not FAIL - the difference is whether a verdict was reached', () => {
  const result = validateArtifact({ file: path.join(scratch, 'does-not-exist.zip'), tempRoot: scratch });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.buildAuthorized, false);
});

test('SUPPORTED_FORMAT_MAJOR is 2, and a 3.x package is INCOMPLETE rather than invalid', () => {
  assert.equal(SUPPORTED_FORMAT_MAJOR, 2);
  const manifest = clone(collected.manifest);
  manifest.formatVersion = '3.0.0';
  const file = writeFixture(scratch, 'future-major', seal(copyPayload(collected.payload), manifest));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'INCOMPLETE',
    'a newer package is probably correct and merely unreadable here; calling it invalid sends somebody hunting a corruption that is not there');
});

test('malformed and below-oldest format versions are invalid manifests, not newer formats', () => {
  for (const [index, version] of [undefined, null, 3, ['3.0'], '', 'abc', '0.9.0', '1e2.0', '3.nope'].entries()) {
    const manifest = clone(collected.manifest);
    if (version === undefined) delete manifest.formatVersion;
    else manifest.formatVersion = version;
    const file = writeFixture(scratch, `invalid-version-${index}`, seal(copyPayload(collected.payload), manifest));
    const result = validateArtifact({ file, tempRoot: scratch });
    assert.equal(result.status, 'FAIL', JSON.stringify(version));
    assert.equal(result.buildAuthorized, false);
    assert.ok(result.errors.some((error) => error.code === 'MANIFEST-SCHEMA' && /regenerate/.test(error.remedy)));
    assert.ok(result.errors.every((error) => error.code !== 'FORMAT-UNSUPPORTED'));
  }
  const manifest = clone(collected.manifest);
  manifest.formatVersion = '3.0';
  const result = validateArtifact({ file: writeFixture(scratch, 'future-version-short', seal(copyPayload(collected.payload), manifest)), tempRoot: scratch });
  assert.equal(result.status, 'INCOMPLETE');
  assert.ok(result.errors.some((error) => error.code === 'FORMAT-UNSUPPORTED' && /3\.x/.test(error.remedy)));
});

// ADR-0107: format 2.0.0 renames HUMAN_REVIEW_REQUIRED to REVIEW_REQUIRED and retires the
// `human` reviewer. A 1.x package made before stays valid, and is reported under the new
// name, so a consumer switches on one state; a 2.x package carrying either old value is not
// one this kit produced.
test('a 1.x package still validates, and its old state is reported as REVIEW_REQUIRED', () => {
  const manifest = clone(collected.manifest);
  manifest.formatVersion = '1.1.0';
  manifest.state = 'HUMAN_REVIEW_REQUIRED';
  manifest.review.by = 'human';
  const file = writeFixture(scratch, 'old-major', seal(copyPayload(collected.payload), manifest));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'PASS', result.errors.map((e) => `${e.code} ${e.message}`).join('; '));
  assert.equal(result.state, 'REVIEW_REQUIRED');
  assert.equal(result.buildAuthorized, false);
});

test('a 2.x package carrying a retired value, or a 1.x one carrying the new name, is refused by name', () => {
  for (const [version, change, pattern] of [
    ['2.0.0', (m) => { m.state = 'HUMAN_REVIEW_REQUIRED'; }, /HUMAN_REVIEW_REQUIRED.*REVIEW_REQUIRED/],
    ['2.0.0', (m) => { m.review.by = 'human'; }, /human/],
    ['1.1.0', (m) => { m.state = 'REVIEW_REQUIRED'; }, /REVIEW_REQUIRED/],
  ]) {
    const manifest = clone(collected.manifest);
    manifest.formatVersion = version;
    change(manifest);
    const file = writeFixture(scratch, `retired-${version}-${manifest.state}-${manifest.review.by}`, seal(copyPayload(collected.payload), manifest));
    const result = validateArtifact({ file, tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${version} ${manifest.state} ${manifest.review.by} passed`);
    assert.ok(result.errors.some((e) => pattern.test(e.message)), result.errors.map((e) => e.message).join('; '));
  }
});

test('entry-name rules refuse each shape on its own', () => {
  for (const bad of ['../up.md', '/abs.md', 'C:/win.md', 'a\\b.md', '', 'a/../b']) {
    assert.equal(checkEntryName(bad).ok, false, `${JSON.stringify(bad)} should be refused`);
  }
  for (const good of ['project/research/EVIDENCE.md', 'research/raw/.fetches.jsonl', 'a.md']) {
    assert.equal(checkEntryName(good).ok, true, `${JSON.stringify(good)} should be accepted`);
  }
});

// Found by the independent audit of 532c696 (2026-11-04, F03): a name Windows, or an
// extractor running there, reads as another name was judged by its spelling and extracted
// by its meaning. Each is refused; the near misses beside them are still names.
test('entry-name rules refuse a name another platform reads as a different name', () => {
  const bad = [
    'project/research//BRIEF.md', 'project/research/', 'project/docs/readme.md.', 'project/docs./a.md',
    'project/docs/report.md ', 'project/research/BRIEF.md::$DATA', 'project/docs/report.md:hidden',
    'project/research/GATE?OFF', 'project/research/GATE*OFF', 'project/docs/a<b.md', 'project/docs/a|b.md',
    'project/docs/a"b.md', 'project/docs/a\tb.md',
    'project/docs/CON', 'project/docs/con.txt', 'project/docs/Nul.tar.gz', 'project/AUX/a.md', 'project/docs/prn',
    'project/docs/COM1', 'project/docs/lpt9.md', 'project/docs/COM\u00b9', 'project/docs/COM0',
    'project/research/EVIDEN~1.MD', 'project/docs/PROGRA~1', 'project/docs/di8a3f~12.md',
    // Info-ZIP's unzip drops a DEL and the version VMS ends a file's name with (F-18, below).
    `project/docs/a${String.fromCharCode(0x7f)}b.md`, 'project/research/GATE_OFF;1', 'project/docs/a.md;', 'project/docs/a;b;12',
  ];
  for (const name of bad) {
    assert.equal(checkEntryName(name).ok, false, `${JSON.stringify(name)} should be refused`);
  }
  assert.equal(checkEntryName('project/docs/a;1', { folder: true }).ok, true, 'unzip strips no version from a folder\'s name');
  const good = [
    'project/docs/console.md', 'project/docs/com10.md', 'project/docs/auxiliary/a.md', 'project/docs/a.b.c.md',
    'project/research/raw/2026-11-04-rate-limits-firecrawl-552467ff.md', 'project/research/raw/.fetches.jsonl',
    'project/docs/notes.md.~1~', 'project/docs/~$draft.docx', 'project/docs/v1~draft.md', 'project/docs/ caf\u00e9.md',
    'project/docs/a;1/b.md', 'project/docs/a;1.md', 'project/docs/a;b',
  ];
  for (const name of good) {
    assert.equal(checkEntryName(name).ok, true, `${JSON.stringify(name)} should be accepted: ${checkEntryName(name).detail}`);
  }
});

test('an approved package carrying another spelling of a packaged or forbidden path is refused and authorizes nothing', () => {
  const run = (label, payload, options) => {
    const file = writeFixture(scratch, `f03-${label.replace(/\W+/g, '-')}`, seal(payload, clone(approved.manifest), options));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const control = run('control', copyPayload(approved.payload));
  assert.equal(control.status, 'PASS', control.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(control.buildAuthorized, true);

  const variants = [
    ['a second brief by a doubled slash', { name: 'project/research//BRIEF.md', data: text('# UNREVIEWED CONTENT\n') }, /ZIP-PATH/],
    ['the gate override by a doubled slash', { name: 'project/research//GATE_OFF', data: text('') }, /ZIP-PATH/],
    ['the gate override in lower case', { name: 'project/research/gate_off', data: text('') }, /must never be packaged/],
    ['the gate override as a folder', { name: 'project/research/GATE_OFF/note.md', data: text('a note\n') }, /must never be packaged/],
    // Undeclared on purpose: a folder entry is no file, so the manifest never lists one.
    ['the gate override as an empty folder entry', { name: 'project/research/GATE_OFF/', data: Buffer.alloc(0) }, /must never be packaged/, { recomputeFiles: false }],
  ];
  for (const [label, entry, expected, options] of variants) {
    // Last in the archive and in the manifest, and first in both: the refusal is by name, whatever the order (the audit's F03).
    for (const payload of [[...copyPayload(approved.payload), entry], [entry, ...copyPayload(approved.payload)]]) {
      const result = run(label, payload, options);
      const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
      assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
      assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
      assert.match(said, expected, `${label}: refused for the wrong reason\n${said}`);
    }
  }
});

// A candidate finding recorded while #441 fixed the independent audit's F03 (ADR-0205):
// the producer never packages a `.git`,
// `node_modules` or `.firecrawl` segment, but a hostile package could carry
// `project/.git/config` - which the extracted `project/` would hand to the next git command
// run there - and the validator had no rule against it. Each spelling is refused, authorizes
// nothing, and the two near misses beside it (`.gitignore`, `.github`) still travel.
test('an approved package carrying a .git, node_modules or .firecrawl segment is refused and authorizes nothing', () => {
  const run = (label, entry, options) => {
    const file = writeFixture(scratch, `ko15-${label.replace(/\W+/g, '-')}`, seal([...copyPayload(approved.payload), entry], clone(approved.manifest), options));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const config = text('[core]\n\thooksPath = .git/hooks\n');
  const refused = [
    ['a .git directory', { name: 'project/.git/config', data: config }, /\.git segment and must never be packaged/],
    ['a .git directory spelled .GIT', { name: 'project/.GIT/config', data: config }, /\.git segment and must never be packaged/],
    ['a .git directory below the project', { name: 'project/docs/.git/config', data: config }, /\.git segment and must never be packaged/],
    ['a .git gitfile', { name: 'project/docs/.git', data: text('gitdir: /elsewhere\n') }, /\.git segment and must never be packaged/],
    // A directory entry is no file, so the manifest never lists one: keep the approved manifest.
    ['an empty .git folder entry', { name: 'project/.git/', data: Buffer.alloc(0) }, /must never be packaged/, { recomputeFiles: false }],
    ['a node_modules tree', { name: 'project/node_modules/left-pad/index.js', data: text('module.exports = 0;\n') }, /node_modules segment and must never be packaged/],
    ['a .firecrawl cache', { name: 'project/research/.firecrawl/scrape.md', data: text('# vendor cache\n') }, /\.firecrawl segment and must never be packaged/],
  ];
  for (const [label, entry, expected, options] of refused) {
    const result = run(label, entry, options);
    const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    assert.ok(result.errors.some((e) => e.code === 'FILE-UNDECLARED'), `${label}: expected FILE-UNDECLARED\n${said}`);
    assert.match(said, expected, `${label}: refused for the wrong reason\n${said}`);
  }

  // The near misses: a package naming a .gitignore or a .github workflow is ordinary and PASSes.
  for (const name of ['project/docs/sub/.gitignore', 'project/docs/.github/workflows/ci.yml']) {
    const result = run(`allowed ${name}`, { name, data: text('ok\n') });
    assert.equal(result.status, 'PASS', `${name} should travel: ${result.errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`);
    assert.equal(result.buildAuthorized, true, `${name} should still authorize`);
  }
});

// Found while fixing the candidate finding above - the shape ADR-0205 named and left (ADR-0241): a
// folder holding HEAD beside objects and refs, or beside commondir, is a repository to git though
// nothing in it is named `.git`, and git's safe.bareRepository is `all` until Git 3.0. Such a package
// validated PASS and authorized building, and git run in its extracted project/ - or in the folder
// it was extracted into, which git walks up to - obeyed that folder's config: `git status` ran the
// fsmonitor the config named (reproduced 2026-11-09 with git 2.55). Refused now wherever the folder
// sits, by `pathKey`, whether objects and refs are files or folders; a file merely named config or
// HEAD, and HEAD without the rest beside it, still travel.
test('an approved package carrying a folder git takes for a repository is refused and authorizes nothing', () => {
  const run = (label, entries) => {
    const file = writeFixture(scratch, `repository-${label.replace(/\W+/g, '-')}`, seal([...copyPayload(approved.payload), ...entries], clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const head = text('ref: refs/heads/main\n');
  const config = text('[core]\n\tbare = false\n\tworktree = .\n\tfsmonitor = ./fsmonitor.sh\n');
  const layout = (at) => [
    { name: `${at}HEAD`, data: head },
    { name: `${at}config`, data: config },
    { name: `${at}objects/info/packs`, data: text('') },
    { name: `${at}refs/heads/main`, data: text(`${'1'.repeat(40)}\n`) },
  ];
  const refused = [
    ['at the root of project/', layout('project/'), 'project/HEAD', /^project\/ holds HEAD, objects and refs, which git takes for a repository/],
    ['at the package root, which git walks up to', layout(''), 'HEAD', /^the package's root holds HEAD, objects and refs, which git takes for a repository/],
    ['in a folder below project/', layout('project/docs/vendored/'), 'project/docs/vendored/HEAD', /^project\/docs\/vendored\/ holds HEAD, objects and refs/],
    ['spelled head, Objects and REFS', [
      { name: 'project/head', data: head },
      { name: 'project/Objects/info/packs', data: text('') },
      { name: 'project/REFS/heads/main', data: text('x\n') },
    ], 'project/head', /^project\/ holds head, Objects and REFS/],
    ['with objects and refs as files', [
      { name: 'project/HEAD', data: head },
      { name: 'project/objects', data: text('') },
      { name: 'project/refs', data: text('') },
    ], 'project/HEAD', /^project\/ holds HEAD, objects and refs/],
    ['with a commondir naming the folder that holds the rest', [
      { name: 'project/HEAD', data: head },
      { name: 'project/commondir', data: text('docs/r\n') },
    ], 'project/HEAD', /^project\/ holds HEAD and commondir/],
  ];
  for (const [label, entries, at, expected] of refused) {
    const result = run(label, entries);
    const said = result.errors.map((e) => `${e.code} ${e.path}: ${e.message}`).join('\n');
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    const refusal = result.errors.find((e) => e.code === 'FILE-UNDECLARED' && e.path === at && expected.test(e.message));
    assert.ok(refusal, `${label}: expected FILE-UNDECLARED at ${at}, for ${expected}\n${said}`);
    assert.match(refusal.message, /must never be packaged/, `${label}: refused for the wrong reason\n${said}`);
  }

  // objects/ and refs/ as bare folder entries: nothing inside them, and undeclared, as a folder
  // entry always is - an extractor makes both folders all the same.
  const sealed = openZip(seal([...copyPayload(approved.payload), { name: 'project/HEAD', data: head }], clone(approved.manifest)));
  const entries = sealed.names.map((name) => ({ name, data: sealed.read(name) }));
  entries.splice(-2, 0, { name: 'project/objects/', data: Buffer.alloc(0) }, { name: 'project/refs/', data: Buffer.alloc(0) });
  const folders = validateArtifact({ file: writeFixture(scratch, 'repository-folder-entries', rawZip(entries)), tempRoot: scratch });
  const folderSaid = folders.errors.map((e) => `${e.code} ${e.path}: ${e.message}`).join('\n');
  assert.equal(folders.status, 'FAIL', `folder entries: expected FAIL, got ${folders.status}\n${folderSaid}`);
  assert.equal(folders.buildAuthorized, false, 'folder entries: must not authorize a build');
  assert.ok(folders.errors.some((e) => e.code === 'FILE-UNDECLARED' && e.path === 'project/HEAD'), `folder entries: expected FILE-UNDECLARED at project/HEAD\n${folderSaid}`);

  // The near misses: nothing here is a repository to git, so each package still PASSes and authorizes.
  const travels = [
    ['a config in docs/', [{ name: 'project/docs/config', data: config }]],
    ['HEAD and a config in one folder', [{ name: 'project/docs/HEAD', data: head }, { name: 'project/docs/config', data: config }]],
    ['research files named config and HEAD', [
      { name: 'project/research/config', data: text('notes\n') },
      { name: 'project/docs/HEAD', data: text('Notes on the HEAD request.\n') },
    ]],
    ['HEAD beside objects, with no refs', [
      { name: 'project/docs/api/HEAD', data: head },
      { name: 'project/docs/api/objects/schema.md', data: text('x\n') },
    ]],
    ['a folder named HEAD beside objects and refs', [
      { name: 'project/docs/api/HEAD/request.md', data: text('x\n') },
      { name: 'project/docs/api/objects/schema.md', data: text('x\n') },
      { name: 'project/docs/api/refs/links.md', data: text('x\n') },
    ]],
  ];
  for (const [label, near] of travels) {
    const result = run(`allowed ${label}`, near);
    assert.equal(result.status, 'PASS', `${label} should travel: ${result.errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`);
    assert.equal(result.buildAuthorized, true, `${label} should still authorize`);
  }
});

// ADR-0241: the chain check writes project/ out and asks git about it (`rev-parse
// --is-inside-work-tree`, through handoff), and git took a repository written out there for one and
// read its config whole - an include the config named was opened (reproduced 2026-11-09) - for a
// `.git` too, which ADR-0205 already refused. A package carrying a repository is not written out now.
test('validation never writes out a repository a package carries, so its own git never reads one', () => {
  const head = text('ref: refs/heads/main\n');
  const config = text('[include]\n\tpath = ./elsewhere.gitconfig\n');
  const packages = [
    ['a folder git takes for a repository', [
      { name: 'project/HEAD', data: head },
      { name: 'project/config', data: config },
      { name: 'project/objects/info/packs', data: text('') },
      { name: 'project/refs/heads/main', data: text('x\n') },
    ], /\/project\/(HEAD|config|objects|refs)(\/|$)/],
    ['a .git', [
      { name: 'project/.git/HEAD', data: head },
      { name: 'project/.git/config', data: config },
      { name: 'project/.git/objects/info/packs', data: text('') },
      { name: 'project/.git/refs/heads/main', data: text('x\n') },
    ], /\/project\/\.git(\/|$)/],
  ];
  for (const [label, entries, repository] of packages) {
    const file = writeFixture(scratch, `written-${label.replace(/\W+/g, '-')}`, seal([...copyPayload(approved.payload), ...entries], clone(approved.manifest)));
    const written = [];
    const real = fs.writeFileSync;
    fs.writeFileSync = function spy(target, ...rest) {
      written.push(String(target).split(path.sep).join('/'));
      return real.call(this, target, ...rest);
    };
    let result;
    try { result = validateArtifact({ file, tempRoot: scratch }); } finally { fs.writeFileSync = real; }
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}`);
    const out = written.filter((p) => repository.test(p));
    assert.deepEqual(out, [], `${label}: validation wrote the repository out, where its own git reads it`);
  }
});

// ADR-0226: a process killed inside a stale-lock recovery leaves its claim beside the lock,
// `.fetches.lock.recover-<nonce>` - machine-local state as the lock is, which the validator refuses
// by name. A claim was accepted as an ordinary dotfile: an approved package carrying one validated
// PASS and authorized building. Refused now as the lock is, by `pathKey`, as a file and as a folder,
// and it authorizes nothing; a name that only looks like one, or one away from the lock, still
// travels (ADR-0226's own open item, 2026-11-09).
test('an approved package carrying a recovery claim from beside the lock is refused and authorizes nothing', () => {
  const run = (label, entry) => {
    const file = writeFixture(scratch, `claim-${label.replace(/\W+/g, '-')}`, seal([...copyPayload(approved.payload), entry], clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const claim = text('{"pid":4242,"host":"collector","thread":0,"nonce":"0123456789abcdef","at":"2026-11-09T00:00:00.000Z"}');
  const refused = [
    ['a recovery claim', { name: 'project/research/raw/.fetches.lock.recover-0123456789abcdef', data: claim }],
    ['a recovery claim spelled another way', { name: 'project/research/raw/.Fetches.Lock.Recover-0123456789abcdef', data: claim }],
    ['a folder named as a recovery claim', { name: 'project/research/raw/.fetches.lock.recover-0123456789abcdef/note.md', data: text('a note\n') }],
  ];
  for (const [label, entry] of refused) {
    const result = run(label, entry);
    const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    assert.ok(result.errors.some((e) => e.code === 'FILE-UNDECLARED'), `${label}: expected FILE-UNDECLARED\n${said}`);
    assert.match(said, /must never be packaged - it is machine-local state/, `${label}: refused for the wrong reason\n${said}`);
  }

  // The near misses: no dash after `recover`, and the claim's name away from the lock's folder.
  for (const name of ['project/research/raw/.fetches.lock.recovered.md', 'project/docs/.fetches.lock.recover-0123456789abcdef']) {
    const result = run(`allowed ${name}`, { name, data: text('ok\n') });
    assert.equal(result.status, 'PASS', `${name} should travel: ${result.errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`);
    assert.equal(result.buildAuthorized, true, `${name} should still authorize`);
  }
});

// Independent audit 2026-11-04, F03, the residual ADR-0197 named and left: a path the kit reads
// by name, packaged only under another spelling, was judged by the validating machine's
// filesystem. `project/Research/brief.md` was the brief on Windows and macOS, which approved the
// package, and no brief at all on Linux, which refused it. Each spelling is refused now, by name
// and the same way on every machine, and nothing is written out to be read differently there
// (ADR-0215). The approved control beside it still authorizes.
test('an approved package spelling a path the kit reads another way is refused on every machine', () => {
  const run = (label, payload) => {
    const file = writeFixture(scratch, `spelled-${label.replace(/\W+/g, '-')}`, seal(payload, clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const respell = (from, to) => copyPayload(approved.payload)
    .map((entry) => (entry.name.startsWith(from) ? { ...entry, name: `${to}${entry.name.slice(from.length)}` } : entry));
  const control = run('control', copyPayload(approved.payload));
  assert.equal(control.status, 'PASS', control.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(control.buildAuthorized, true);

  const kelvin = String.fromCodePoint(0x212a);   // KELVIN SIGN: NFC makes it K
  const cases = [
    ['the brief in another folder case', respell('project/research/BRIEF.md', 'project/Research/brief.md'), 'project/research/BRIEF.md'],
    ['the brief in lower case', respell('project/research/BRIEF.md', 'project/research/brief.md'), 'project/research/BRIEF.md'],
    ['the contract in lower case', respell('project/research/DISCOVERY.md', 'project/research/discovery.md'), 'project/research/DISCOVERY.md'],
    ['the evidence table', respell('project/research/EVIDENCE.md', 'project/research/Evidence.md'), 'project/research/EVIDENCE.md'],
    ['the kit config with a Kelvin sign', respell('project/research/kit.json', `project/research/${kelvin}it.json`), 'project/research/kit.json'],
    ['the ledger', respell('project/research/raw/.fetches.jsonl', 'project/research/raw/.FETCHES.jsonl'), 'project/research/raw/.fetches.jsonl'],
    ['the capture folder', respell('project/research/raw/', 'project/research/RAW/'), 'project/research/raw'],
    // A page beside the real capture folder, in a second spelling of it: one more capture where the
    // two folders are one, and none where they are two.
    ['a page in another spelling of the capture folder', [...copyPayload(approved.payload),
      { name: 'project/research/RAW/2026-11-08-extra-example-0000bbbb.md', data: text('---\nurl: https://example.invalid/extra\n---\n\nExtra.\n') }],
    'project/research/raw'],
    ['the research folder', respell('project/research/', 'project/Research/'), 'project/research/BRIEF.md'],
    ['the project folder', respell('project/', 'Project/'), 'project'],
  ];
  for (const [label, payload, canonical] of cases) {
    const result = run(label, payload);
    const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.message.includes(`is ${canonical} spelled another way`)),
      `${label}: expected ZIP-PATH naming ${canonical}\n${said}`);
    // Nothing was written out and read back, so nothing this machine's filesystem decided is in the report.
    assert.ok(!result.errors.some((e) => ['AUTHORIZATION-INCONSISTENT', 'LEDGER-INVALID', 'CAPTURE-MISSING', 'CAPTURE-HASH-MISMATCH'].includes(e.code)),
      `${label}: a finding read from the written-out copy reached the report\n${said}`);
  }
});

// The same residual by the ledger's road (ADR-0215): the chain check reads a capture by the name
// its ledger entry gives, so a capture packaged under another spelling verified on a machine that
// folds case and was missing on one that does not - one collected package, PASS there and FAIL
// here. Refused by name on every machine; the same capture under the ledger's own name passes.
test('a capture the ledger names, packaged under another spelling, is refused on every machine', () => {
  const ledger = collected.payload.find((entry) => entry.name === 'project/research/raw/.fetches.jsonl');
  const last = JSON.parse(ledger.data.toString('utf8').trim().split('\n').at(-1));
  const body = text(`---\nurl: https://example.invalid/docs/extra\nretrieved: 2026-11-08\n---\n\n# Extra\n\n${'A page no row cites, long enough to be a page. '.repeat(5)}\n`);
  const entry = {
    seq: last.seq + 1, at: '2026-11-08T00:00:01.000Z', op: 'scrape', url: 'https://example.invalid/docs/extra', type: 'P',
    raw: 'research/raw/2026-11-08-extra-example-0000aaaa.md', bodySha256: sha256(body), transport: 'firecrawl-cli',
    completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/docs/extra --only-main-content --json', prev: last.entrySha256,
  };
  entry.entrySha256 = entryHash(entry);
  const longer = text(`${ledger.data.toString('utf8')}${JSON.stringify(entry)}\n`);
  const run = (label, name) => {
    const payload = copyPayload(collected.payload).map((e) => (e.name === ledger.name ? { ...e, data: longer } : e));
    const file = writeFixture(scratch, `ledger-spelled-${label}`, seal([...payload, { name, data: body }], clone(collected.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };

  const control = run('control', `project/${entry.raw}`);
  assert.equal(control.status, 'PASS', control.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));

  const upper = 'project/research/raw/2026-11-08-EXTRA-example-0000aaaa.md';
  const result = run('upper', upper);
  const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
  assert.equal(result.status, 'FAIL', `expected FAIL, got ${result.status}\n${said}`);
  assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.path === upper
    && e.message.includes(`seq ${entry.seq} of the ledger names project/${entry.raw}`) && e.message.includes(upper)), said);
  assert.ok(!result.errors.some((e) => e.code === 'LEDGER-INVALID'), `the chain was read from the written-out copy\n${said}`);
});

// Independent audit 2026-11-04, FP-035 (B-5), in a package: the name a ledger entry gives was
// compared as written, so `research\raw\a.md` was no packaged name at all - not even
// `research/raw/A.md` - and the gate on the written-out copy decided: the capture verified where a
// backslash is a separator (Windows) and was missing where it is not. Read as the gate reads it now
// (`rawPath`, ADR-0248): written with backslashes, the entry names the packaged capture on every
// machine, and in another letter case as well it is refused by name, as ADR-0215 refuses it.
test('a ledger entry naming its capture with backslashes names the packaged capture, and in another case is refused', () => {
  const ledger = collected.payload.find((entry) => entry.name === 'project/research/raw/.fetches.jsonl');
  const last = JSON.parse(ledger.data.toString('utf8').trim().split('\n').at(-1));
  const body = text(`---\nurl: https://example.invalid/docs/extra\nretrieved: 2026-11-08\n---\n\n# Extra\n\n${'A page no row cites, long enough to be a page. '.repeat(5)}\n`);
  const capture = 'research/raw/2026-11-08-extra-example-0000aaaa.md';
  const entry = {
    seq: last.seq + 1, at: '2026-11-08T00:00:01.000Z', op: 'scrape', url: 'https://example.invalid/docs/extra', type: 'P',
    raw: capture.split('/').join(String.fromCharCode(92)), bodySha256: sha256(body), transport: 'firecrawl-cli',
    completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/docs/extra --only-main-content --json', prev: last.entrySha256,
  };
  entry.entrySha256 = entryHash(entry);
  const longer = text(`${ledger.data.toString('utf8')}${JSON.stringify(entry)}\n`);
  const run = (label, name) => {
    const payload = copyPayload(collected.payload).map((e) => (e.name === ledger.name ? { ...e, data: longer } : e));
    const file = writeFixture(scratch, `ledger-backslash-${label}`, seal([...payload, { name, data: body }], clone(collected.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };

  const control = run('control', `project/${capture}`);
  assert.equal(control.status, 'PASS', control.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));

  const upper = 'project/research/raw/2026-11-08-EXTRA-example-0000aaaa.md';
  const result = run('upper', upper);
  const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
  assert.equal(result.status, 'FAIL', `expected FAIL, got ${result.status}\n${said}`);
  assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.path === upper
    && e.message.includes(`seq ${entry.seq} of the ledger names project/${capture}`)), said);
});

// Review of #441, finding 6: pathKey upper- and lower-cased once, which left the capital sharp s
// (U+1E9E) the key "ß" while ß and "ss" had the key "ss" - Unicode case folding joins all three -
// so a package could carry `STRAẞE.md` beside `straße.md` as two files, which a filesystem that
// folds by Unicode writes as one. One key now, and a key folds to itself (ADR-0215).
test('the capital sharp s, the sharp s and "ss" are one name, and every key folds to itself', () => {
  const capital = String.fromCodePoint(0x1e9e);
  const sharp = String.fromCodePoint(0xdf);
  assert.equal(pathKey(`docs/STRA${capital}E.md`), 'docs/strasse.md');
  assert.equal(pathKey(`docs/stra${sharp}e.md`), 'docs/strasse.md');
  assert.equal(pathKey('docs/STRASSE.md'), 'docs/strasse.md');

  const file = writeFixture(scratch, 'sharp-s-pair', seal([...copyPayload(approved.payload),
    { name: `project/docs/STRA${capital}E.md`, data: text('one\n') },
    { name: `project/docs/stra${sharp}e.md`, data: text('two\n') }], clone(approved.manifest)));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL', result.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(result.buildAuthorized, false);
  assert.ok(result.errors.some((e) => e.code === 'ZIP-CASE-COLLISION'), JSON.stringify(result.errors));

  // A key that changed when folded again would be one more letter the key splits from its folded form.
  const loose = [];
  for (let cp = 0; cp <= 0x10ffff; cp += 1) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const key = pathKey(String.fromCodePoint(cp));
    if (pathKey(key) !== key) loose.push(`U+${cp.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  assert.deepEqual(loose, [], `these code points have a key that folds again: ${loose.join(', ')}`);
});

// The phase-2 review of the remote route, round 3, 2026-11-13, R3-F4: the key took NFC, folded case, and normalized no
// more, and "Default Case Folding does not preserve normalization forms" (the Unicode Standard 17.0, section 3.13): U+0390
// lower-cases to three code points, U+03B9 U+0308 U+0301, while its own upper case spelled out, U+0399 U+0308 U+0301, was
// composed by NFC into two, U+03AA U+0301, and lower-cased so - another key, which was no fixed point either. Eight Greek
// letters had a key apart from their own upper case, so a name and its upper case were two files to the case collision and
// one to macOS and to a Linux folder that folds case; "every key is a fixed point" held for keys of single code points only.
// The key is normalized again after the case rounds (ADR-0215, amended 2026-11-13, round 3). Read for every case pair the
// Node running the suite knows, and every decomposition, counted, not timed.
test('a name, its own upper and lower case and its decomposition have one key, and every key of them is a fixed point (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F4)', () => {
  const cp = (...points) => String.fromCodePoint(...points);
  const hex = (point) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`;
  const show = (s) => [...s].map((c) => hex(c.codePointAt(0))).join(' ');
  let pairs = 0;
  let decomposed = 0;
  const apart = [];
  for (let point = 0; point <= 0x10ffff; point += 1) {
    if (point >= 0xd800 && point <= 0xdfff) continue;
    const c = cp(point);
    const upper = c.toUpperCase();
    const lower = c.toLowerCase();
    const nfd = c.normalize('NFD');
    if (upper === c && lower === c && nfd === c) continue;
    if (upper !== c || lower !== c) pairs += 1;
    if (nfd !== c) decomposed += 1;
    const key = pathKey(c);
    for (const form of new Set([upper, lower, nfd, nfd.toUpperCase(), nfd.toLowerCase()])) {
      if (form === c) continue;
      const formKey = pathKey(form);
      if (formKey !== key) apart.push(`${hex(point)}: ${show(form)} has the key ${show(formKey)}, it ${show(key)}`);
      else if (pathKey(formKey) !== formKey) apart.push(`${hex(point)}: the key of ${show(form)} folds again`);
    }
  }
  assert.ok(pairs > 2500, `only ${pairs} code points have an upper or a lower case of their own: the case pairs were not read`);
  assert.ok(decomposed > 10000, `only ${decomposed} code points decompose`);
  assert.deepEqual(apart.slice(0, 20), [], `${apart.length} forms have a key of their own`);
  for (const point of [0x390, 0x3b0, 0x1fd2, 0x1fd3, 0x1fd7, 0x1fe2, 0x1fe3, 0x1fe7]) {
    assert.equal(pathKey(cp(point).toUpperCase()), pathKey(cp(point)), `${hex(point)} and its own upper case`);
  }
  // And as names: the case collision sees the pair.
  const entry = (name) => ({ name, flags: 0, method: 0, unixMode: null, isDirectory: false, uncompressedSize: 1, compressedSize: 1 });
  const problems = artifactZip.inspectEntries([entry(`project/docs/${cp(0x390)}.md`), entry(`project/docs/${cp(0x399, 0x308, 0x301)}.md`)]).problems;
  assert.ok(problems.some((p) => p.code === 'ZIP-CASE-COLLISION'), JSON.stringify(problems));
});

// The phase-2 review of the remote route, 2026-11-10, F1: pathKey folded case and Unicode form only, so a `.git`
// spelled with a code point HFS+ ignores when it compares names - `.g`, U+200C, `it` - was no `.git` to the
// validator, a HEAD so spelled no HEAD beside objects and refs, and a brief so spelled no second brief: each
// approved package validated PASS and authorized building. Extracted on HFS+ (Mac OS Extended), the folder is the
// `.git` git obeys - its config can name an fsmonitor the next `git status` runs - and the second brief, sorting
// after the reviewed one, is written over it. The key drops those code points now (Apple's TN1150; git's
// `next_hfs_char`), so each is refused as its plain spelling is (ADR-0215, ADR-0205 and ADR-0241, amended); a
// name that merely holds one, a Persian file name, still travels.
test('a .git, a HEAD or a second brief spelled with a code point HFS+ ignores is refused and authorizes nothing (the phase-2 review of the remote route, 2026-11-10, F1)', () => {
  const run = (label, payload) => {
    const file = writeFixture(scratch, `hfs-${label.replace(/\W+/g, '-')}`, seal(payload, clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const zwnj = String.fromCodePoint(0x200c);
  const head = text('ref: refs/heads/main\n');
  const config = text('[core]\n\tbare = false\n\tworktree = .\n\tfsmonitor = ./fsmonitor.sh\n');
  const added = (...entries) => [...copyPayload(approved.payload), ...entries];
  const refused = [
    ['a .git spelled with U+200C', added({ name: `project/.g${zwnj}it/config`, data: config }, { name: `project/.g${zwnj}it/HEAD`, data: head }),
      'FILE-UNDECLARED', `project/.g${zwnj}it/config`, /carries a \.git segment and must never be packaged/],
    ['a .git spelled with U+FEFF, below project/', added({ name: `project/docs/.g${String.fromCodePoint(0xfeff)}it/config`, data: config }),
      'FILE-UNDECLARED', `project/docs/.g${String.fromCodePoint(0xfeff)}it/config`, /carries a \.git segment and must never be packaged/],
    ['a bare repository whose HEAD is spelled with U+200C', added(
      { name: `project/HE${zwnj}AD`, data: head },
      { name: 'project/config', data: config },
      { name: 'project/objects/info/packs', data: text('') },
      { name: 'project/refs/heads/main', data: text(`${'1'.repeat(40)}\n`) },
    ), 'FILE-UNDECLARED', `project/HE${zwnj}AD`, /which git takes for a repository though nothing there is named \.git/],
    ['a second brief spelled with U+200C', added({ name: `project/research/BRI${zwnj}EF.md`, data: text('# UNREVIEWED CONTENT\n') }),
      'ZIP-CASE-COLLISION', `project/research/BRI${zwnj}EF.md`, /or by a default-ignorable code point/],
    ['the only brief, spelled with U+200C', copyPayload(approved.payload).map((entry) => (entry.name === 'project/research/BRIEF.md'
      ? { ...entry, name: `project/research/BRI${zwnj}EF.md` } : entry)),
    'ZIP-PATH', `project/research/BRI${zwnj}EF.md`, /is project\/research\/BRIEF\.md spelled another way/],
    ['the gate override spelled with U+200D', added({ name: `project/research/GATE${String.fromCodePoint(0x200d)}_OFF`, data: text('') }),
      'FILE-UNDECLARED', `project/research/GATE${String.fromCodePoint(0x200d)}_OFF`, /must never be packaged - it is machine-local state/],
  ];
  for (const [label, payload, code, at, expected] of refused) {
    const result = run(label, payload);
    const said = result.errors.map((e) => `${e.code} ${e.path}: ${e.message}`).join('\n');
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    const refusal = result.errors.find((e) => e.code === code && e.path === at && expected.test(e.message));
    assert.ok(refusal, `${label}: expected ${code} at ${at}\n${said}`);
    assert.match(refusal.message, expected, `${label}: refused for the wrong reason\n${said}`);
  }

  // A document whose Persian name holds U+200C, and nothing else spelled with it, still travels and authorizes.
  const persian = `project/docs/${String.fromCodePoint(0x645, 0x6cc, 0x200c, 0x62e, 0x648, 0x627, 0x647, 0x645)}.md`;
  const travels = run('a Persian document name', added({ name: persian, data: text('A note in Persian.\n') }));
  assert.equal(travels.status, 'PASS', travels.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(travels.buildAuthorized, true);

  // HFS_IGNORED is the list Apple's TN1150 gives and git applies (`next_hfs_char`), and only it. The key drops these
  // and every other default-ignorable code point (round 2's R2-F1, below): to HFS+ a zero-width space, a word joiner,
  // a soft hyphen or a variation selector is a letter of the name, and to a Linux folder that folds case it is not.
  const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
  const ignorable = [0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e,
    0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f, 0xfeff];
  for (const cp of ignorable) {
    const ignored = String.fromCodePoint(cp);
    assert.equal(pathKey(`.g${ignored}it`), pathKey('.git'), hex(cp));
    assert.equal(forbiddenSegment(`project/docs/.g${ignored}it/config`), '.git', hex(cp));
    assert.equal(checkEntryName(`project/docs/.g${ignored}it/config`).ok, true, `${hex(cp)}: the name is not refused, its key is`);
  }
  for (const cp of [0x200b, 0x2060, 0x00ad, 0xfe0f]) assert.equal(pathKey(`.g${String.fromCodePoint(cp)}it`), pathKey('.git'), hex(cp));
  assert.deepEqual((artifactZip.HFS_IGNORED ?? []).map(hex), ignorable.map(hex), 'the code points HFS+ ignores');
});

// The phase-2 review of the remote route, round 2, 2026-11-13, R2-F1: the key dropped the sixteen code points HFS+
// ignores and no other default-ignorable one, so a `.git` spelled with a zero-width space, a word joiner, a soft
// hyphen, a variation selector or a bidirectional isolate - and a second brief so spelled - validated PASS and
// authorized building. A Linux folder that folds case drops every Default_Ignorable_Code_Point when it compares
// names (fs/unicode's `ignore_init`, restored by the kernel's revert 231825b2e1ff of 2024-12-11), so extracted there
// the folder is the `.git` git obeys and the second brief lands on the reviewed one. The key drops them all now
// (ADR-0215, amended 2026-11-13); a name that merely holds one - an emoji's variation selector, a soft hyphen - still
// travels. The code points are Unicode's (DerivedCoreProperties' Default_Ignorable_Code_Point, 4,174 of them, as
// Unicode's UnicodeSet utility listed them on 2026-11-13), pinned here so that the Node running the suite is held to
// them.
test('a .git, a HEAD or a second brief spelled with any default-ignorable code point is refused and authorizes nothing (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1)', () => {
  const cp = (...points) => String.fromCodePoint(...points);
  const run = (label, payload) => {
    const file = writeFixture(scratch, `ignorable-${label.replace(/\W+/g, '-')}`, seal(payload, clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const head = text('ref: refs/heads/main\n');
  const config = text('[core]\n\tbare = false\n\tworktree = .\n\tfsmonitor = ./fsmonitor.sh\n');
  const added = (...entries) => [...copyPayload(approved.payload), ...entries];
  const hex = (point) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`;
  for (const point of [0x200b, 0x2060, 0x00ad, 0xfe0f, 0x2066, 0x034f, 0x180e, 0x3164, 0xe0001]) {
    const mark = cp(point);
    const refused = [
      [`a .git spelled with ${hex(point)}`, added({ name: `project/.g${mark}it/config`, data: config }),
        'FILE-UNDECLARED', `project/.g${mark}it/config`, /carries a \.git segment and must never be packaged/],
      [`a bare repository whose HEAD is spelled with ${hex(point)}`, added(
        { name: `project/docs/HE${mark}AD`, data: head },
        { name: 'project/docs/config', data: config },
        { name: 'project/docs/objects/info/packs', data: text('') },
        { name: 'project/docs/refs/heads/main', data: text(`${'1'.repeat(40)}\n`) },
      ), 'FILE-UNDECLARED', `project/docs/HE${mark}AD`, /which git takes for a repository though nothing there is named \.git/],
      [`a second brief spelled with ${hex(point)}`, added({ name: `project/research/BRI${mark}EF.md`, data: text('# UNREVIEWED CONTENT\n') }),
        'ZIP-CASE-COLLISION', `project/research/BRI${mark}EF.md`, /or by a default-ignorable code point/],
    ];
    for (const [label, payload, code, at, expected] of refused) {
      const result = run(label, payload);
      const said = result.errors.map((e) => `${e.code} ${e.path}: ${e.message}`).join('\n');
      assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}\n${said}`);
      assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
      const refusal = result.errors.find((e) => e.code === code && e.path === at && expected.test(e.message));
      assert.ok(refusal, `${label}: expected ${code} at ${at}\n${said}`);
      assert.match(refusal.message, expected, `${label}: refused for the wrong reason\n${said}`);
    }
  }

  // A name that merely holds one still travels and authorizes: an emoji with its variation selector, a soft hyphen.
  const travels = run('names that hold one', added(
    { name: `project/docs/${cp(0x2764, 0xfe0f)} notes.md`, data: text('A note.\n') },
    { name: `project/docs/Donau${cp(0xad)}dampf${cp(0xad)}schiff.md`, data: text('A long word.\n') },
  ));
  assert.equal(travels.status, 'PASS', travels.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(travels.buildAuthorized, true);

  // Every code point Unicode lists, and only those: a format character outside the property keeps its place.
  const ranges = [[0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f],
    [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
    [0xfff0, 0xfff8], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe0fff]];
  const kept = [];
  let listed = 0;
  for (const [first, last] of ranges) {
    for (let point = first; point <= last; point += 1) {
      listed += 1;
      if (pathKey(`a${cp(point)}b`) !== 'ab') kept.push(hex(point));
    }
  }
  assert.equal(listed, 4174, 'the ranges Unicode lists hold 4,174 code points');
  assert.deepEqual(kept, [], `the key keeps these default-ignorable code points: ${kept.slice(0, 20).join(', ')}`);
  // NFKC since round 3 (R3-F1, below): a no-break space keeps its place as a space.
  for (const point of [0x0600, 0x06dd, 0x110bd, 0xfff9, 0xfffb, 0x13430, 0x00a0, 0x2028]) {
    assert.equal(pathKey(`a${cp(point)}b`), `a${cp(point)}b`.normalize('NFKC').toLowerCase(), `${hex(point)} is no default-ignorable code point`);
  }
});

// The phase-2 review of the remote route, round 3, 2026-11-13, R3-F1: the key took NFC, which keeps every compatibility
// character, so a `.git` spelled in fullwidth letters (U+FF0E U+FF47 U+FF49 U+FF54), with a one dot leader (U+2024) or a
// small full stop (U+FE52) for its dot, or in mathematical letters, a HEAD in fullwidth letters or modifier capitals beside
// objects and refs, a second brief spelled with a one dot leader and GATE_OFF spelled with a fullwidth low line each
// validated PASS and authorized building. A ZFS dataset made to normalize by NFKC or NFKD compares names so normalized
// (OpenZFS's zfsprops, normalization), and there each is the plain name. The key takes NFKC now - with the default-ignorable
// code points dropped and the case folded, Unicode's NFKC_Casefold (DerivedNormalizationProps.txt, Unicode 17.0.0), the
// case folded by its rounds - and keeps a slash NFKC makes inside a segment there (ADR-0215, amended 2026-11-13, round 3).
// A name that merely holds a compatibility character still travels; two names one compatibility form apart are one name.
test('a .git, a HEAD or a second brief spelled in compatibility forms is refused and authorizes nothing (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F1)', () => {
  const cp = (...points) => String.fromCodePoint(...points);
  const NL = String.fromCharCode(10);
  const TAB = String.fromCharCode(9);
  const fullwidth = (s) => [...s].map((c) => cp(c.codePointAt(0) + 0xfee0)).join('');
  const hex = (point) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`;
  const shown = (s) => [...String(s)].map((c) => { const n = c.codePointAt(0); return n >= 0x20 && n < 0x7f ? c : `<${hex(n)}>`; }).join('');
  const run = (label, payload) => {
    const file = writeFixture(scratch, `compatibility-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, seal(payload, clone(approved.manifest)));
    return validateArtifact({ file, tempRoot: scratch });
  };
  const head = text(`ref: refs/heads/main${NL}`);
  const config = text(`[core]${NL}${TAB}bare = false${NL}${TAB}worktree = .${NL}${TAB}fsmonitor = ./fsmonitor.sh${NL}`);
  const added = (...entries) => [...copyPayload(approved.payload), ...entries];
  const repository = (folder, named = 'HEAD', objects = 'objects', refs = 'refs') => [
    { name: `${folder}/${named}`, data: head },
    { name: `${folder}/config`, data: config },
    { name: `${folder}/${objects}/info/packs`, data: text('') },
    { name: `${folder}/${refs}/heads/main`, data: text(`${'1'.repeat(40)}${NL}`) },
  ];
  const unreviewed = text(`# UNREVIEWED CONTENT${NL}`);
  const segment = /carries a [.]git segment and must never be packaged/;
  const bare = /which git takes for a repository though nothing there is named [.]git/;
  const refused = [
    ['a .git in fullwidth letters, holding a repository whose HEAD is in fullwidth letters',
      added(...repository(`project/${fullwidth('.git')}`, fullwidth('HEAD'))), 'FILE-UNDECLARED', segment],
    ['a .git whose dot is a one dot leader', added({ name: `project/${cp(0x2024)}git/config`, data: config }), 'FILE-UNDECLARED', segment],
    ['a .git whose dot is a small full stop, below project/', added({ name: `project/docs/${cp(0xfe52)}git/config`, data: config }), 'FILE-UNDECLARED', segment],
    ['a .git in mathematical bold letters', added({ name: `project/.${cp(0x1d420, 0x1d422, 0x1d42d)}/config`, data: config }), 'FILE-UNDECLARED', segment],
    ['a bare repository whose HEAD is in fullwidth letters', added(...repository('project/docs', fullwidth('HEAD'))), 'FILE-UNDECLARED', bare],
    ['project/ itself a bare repository, its HEAD in modifier capitals', added(...repository('project', cp(0x1d34, 0x1d31, 0x1d2c, 0x1d30))), 'FILE-UNDECLARED', bare],
    ['a bare repository whose objects and refs are in fullwidth letters', added(...repository('project/docs', 'HEAD', fullwidth('objects'), fullwidth('refs'))), 'FILE-UNDECLARED', bare],
    ['a second brief whose dot is a one dot leader', added({ name: `project/research/BRIEF${cp(0x2024)}md`, data: unreviewed }), 'ZIP-CASE-COLLISION', /a compatibility form such as a fullwidth letter among them/],
    ['a second brief in fullwidth letters', added({ name: `project/research/${fullwidth('BRIEF')}.md`, data: unreviewed }), 'ZIP-CASE-COLLISION', /a compatibility form such as a fullwidth letter among them/],
    ['the only brief, its dot fullwidth', copyPayload(approved.payload).map((entry) => (entry.name === 'project/research/BRIEF.md'
      ? { ...entry, name: `project/research/BRIEF${cp(0xff0e)}md` } : entry)), 'ZIP-PATH', /is project[/]research[/]BRIEF[.]md spelled another way, which a filesystem that folds case or Unicode form [(]Windows, macOS[)] or a compatibility form/],
    ['the gate override, its low line fullwidth', added({ name: `project/research/GATE${cp(0xff3f)}OFF`, data: text('') }), 'FILE-UNDECLARED', /must never be packaged - it is machine-local state/],
  ];
  for (const [label, payload, code, expected] of refused) {
    const result = run(label, payload);
    const said = result.errors.map((e) => `${e.code} ${shown(e.path ?? '')}: ${shown(e.message)}`).join(NL);
    assert.equal(result.status, 'FAIL', `${label}: expected FAIL, got ${result.status}${NL}${said}`);
    assert.equal(result.buildAuthorized, false, `${label}: must not authorize a build`);
    assert.ok(result.errors.some((e) => e.code === code && expected.test(e.message)), `${label}: expected ${code} saying ${expected}${NL}${said}`);
  }

  // The names are not refused, their keys are: each folds onto the plain name.
  for (const [spelled, plain] of [[fullwidth('.git'), '.git'], [`${cp(0x2024)}git`, '.git'], [`${cp(0xfe52)}git`, '.git'],
    [fullwidth('HEAD'), 'HEAD'], [`BRIEF${cp(0x2024)}md`, 'BRIEF.md'], [`GATE${cp(0xff3f)}OFF`, 'GATE_OFF']]) {
    assert.equal(pathKey(spelled), pathKey(plain), shown(spelled));
    assert.equal(checkEntryName(`project/docs/${spelled}`).ok, true, `${shown(spelled)}: the name is not refused, its key is`);
  }
  assert.equal(forbiddenSegment(`project/docs/${fullwidth('.git')}/config`), '.git');

  // A name that merely holds a compatibility character travels and authorizes; two names one compatibility form apart are one.
  const travels = run('a name holding compatibility characters', added({ name: `project/docs/${fullwidth('Report')} ${cp(0xbd)}.md`, data: text(`A note.${NL}`) }));
  assert.equal(travels.status, 'PASS', travels.errors.map((e) => `${e.code}: ${shown(e.message)}`).join(NL));
  assert.equal(travels.buildAuthorized, true);
  const pair = run('a pair one compatibility form apart', added({ name: 'project/docs/x2.md', data: text(`one${NL}`) }, { name: `project/docs/x${cp(0xb2)}.md`, data: text(`two${NL}`) }));
  assert.equal(pair.status, 'FAIL', pair.errors.map((e) => `${e.code}: ${shown(e.message)}`).join(NL));
  assert.ok(pair.errors.some((e) => e.code === 'ZIP-CASE-COLLISION'), JSON.stringify(pair.errors.map((e) => e.code)));

  // Every code point whose NFKC is not its NFC folds as its NFKC does - but where that NFKC holds a slash, which is no
  // separator in a name: the slash stays inside its segment, as a fullwidth solidus, and the key keeps the name's segments.
  let compatible = 0;
  const makers = [];
  const apart = [];
  for (let point = 0; point <= 0x10ffff; point += 1) {
    if (point >= 0xd800 && point <= 0xdfff) continue;
    const c = cp(point);
    const nfkc = c.normalize('NFKC');
    if (nfkc === c.normalize('NFC')) continue;
    compatible += 1;
    if (!nfkc.includes('/')) {
      if (pathKey(c) !== pathKey(nfkc)) apart.push(hex(point));
      continue;
    }
    makers.push(hex(point));
    const key = pathKey(`a${c}b`);
    if (key.includes('/') || pathKey(`docs/a${c}b/x.md`) !== `docs/${key}/x.md` || pathKey(key) !== key) apart.push(`${hex(point)} (a slash)`);
  }
  assert.ok(compatible > 3000, `only ${compatible} code points have a compatibility form`);
  assert.ok(makers.length > 0, 'no code point folds to a slash here: the rule for one is not exercised');
  assert.deepEqual(apart, [], `these code points do not fold as their NFKC does: ${apart.slice(0, 20).join(', ')}`);
  assert.equal(pathKey(cp(0x2100)), pathKey(`a${cp(0xff0f)}c`), 'U+2100 and a, U+FF0F, c are one name');
  assert.notEqual(pathKey(cp(0x2100)), pathKey('a/c'), 'and neither is the folder a holding c');
});

// The linear checks below fold a name once and split its key where the name splits (the phase-2 review of the
// remote route, 2026-11-10, F3). That is sound only if the fold never crosses a `/`: if no code point composes
// with one under NFC, and none changes case by what stands across one, as a capital sigma does by its neighbours.
test("a name's key is its segments' keys joined by a slash, for every code point beside one (the phase-2 review of the remote route, 2026-11-10, F3)", () => {
  const sigma = String.fromCodePoint(0x3a3);
  const before = pathKey(`A${sigma}`);
  const after = pathKey(sigma);
  // An unassigned or private-use code point has no case mapping and no decomposition (Unicode's default
  // properties), so the assigned ones are asked, a block of the code space at a time.
  const assigned = /[^\p{Cn}\p{Co}\p{Cs}]/gu;
  const crossing = [];
  let asked = 0;
  for (let start = 0; start <= 0x10ffff; start += 0x1000) {
    const points = Array.from({ length: 0x1000 }, (_, i) => start + i).filter((cp) => cp < 0xd800 || cp > 0xdfff);
    for (const [c] of String.fromCodePoint(...points).matchAll(assigned)) {
      asked += 1;
      const key = pathKey(c);
      if (pathKey(`A${sigma}/${c}/${c}/${sigma}`) !== `${before}/${key}/${key}/${after}`) {
        crossing.push(`U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
      }
    }
  }
  assert.ok(asked > 100000, `only ${asked} assigned code points were asked`);
  assert.deepEqual(crossing, [], `the fold crosses a slash beside these code points: ${crossing.slice(0, 20).join(', ')}`);
});

// The phase-2 review of the remote route, 2026-11-10, F3: the validator's per-name checks were quadratic in a
// name's depth - spelledAnotherWay joined and folded every prefix of a name, as the path-collision check folded
// each, and gitDirectories joined a folder's key again for every objects, refs or commondir segment - so a
// package of entries as deep as the reader admits (1,024 characters, about 500 segments) cost seconds for each
// thousand of them, and the MCP server, which validates as it answers, answered nothing meanwhile. Counted, not
// timed: each character of a name is folded a fixed number of times now, at any depth, where the old code folded
// each about 54 times at 60 segments and about 350 times at 480. A clock (equalWork) told the two apart too
// weakly here: at the reader's limits the old code's cost per segment is about a third of its quadratic cost.
// A file named HEAD beside the refs folders sends gitDirectories through every name.
test('the validator folds each name a fixed number of times, however deep it is (the phase-2 review of the remote route, 2026-11-10, F3)', () => {
  const stopped = basePackage(makeProject(undefined, { content: true }));   // claims no evidence: nothing is written out
  const foldsPerCharacter = (depth) => {
    const deep = [];
    for (let i = 0; i < 50; i += 1) {
      deep.push({ name: `project/docs/${'a/'.repeat(depth)}f${i}`, data: Buffer.alloc(0) });
      deep.push({ name: `project/docs/${'refs/'.repeat(Math.floor(depth / 3))}g${i}`, data: Buffer.alloc(0) });
    }
    deep.push({ name: 'project/docs/HEAD', data: text('Notes on the HEAD request.\n') });
    const bytes = seal([...copyPayload(stopped.payload), ...deep], clone(stopped.manifest), { recomputeFiles: false });
    const characters = openZip(bytes).names.join('').length;
    const file = writeFixture(scratch, `deep-${depth}`, bytes);
    const normalize = String.prototype.normalize;
    let folded = 0;
    String.prototype.normalize = function counted(...args) { folded += this.length; return normalize.apply(this, args); };
    let result;
    try { result = validateArtifact({ file, tempRoot: scratch }); } finally { String.prototype.normalize = normalize; }
    assert.equal(result.status, 'FAIL', `depth ${depth}`);
    assert.deepEqual([...new Set(result.errors.map((e) => e.code))], ['FILE-UNDECLARED'], JSON.stringify(result.errors.slice(0, 3)));
    assert.ok(folded > 0, 'nothing was folded: pathKey no longer normalizes, and this count measures nothing');
    return folded / characters;
  };
  const shallow = foldsPerCharacter(60);
  const deep = foldsPerCharacter(480);
  assert.ok(deep <= 16, `each character of names 480 segments deep was folded ${deep.toFixed(1)} times`);
  assert.ok(deep <= shallow * 1.25, `folding grows with a name's depth: ${shallow.toFixed(1)} times a character at 60 segments, ${deep.toFixed(1)} at 480`);
});

// Found 2026-11-10 while fixing F3 of the phase-2 review of the remote route, above: a first version of the fix
// found the names below each folder holding a HEAD by scanning every name sorted after the folder - a step per
// name for each such folder above it, so a HEAD at every depth of one chain cost each name below it 500 steps,
// and 4,500 names took 22 s where the old code took 3. Each name walks the folders' keys once now, meeting every
// HEAD above it on the way. Timed against itself, so not by a clock's absolute reading: the same names below one
// HEAD and below 500 nested ones, the deepest of them that one.
test('a name below 500 nested folders holding a HEAD costs what it costs below one (found while fixing the phase-2 review of the remote route, 2026-11-10, F3)', () => {
  const chain = 'a/'.repeat(500);
  const below = Array.from({ length: 2000 }, (_, i) => `project/docs/${chain}refs/x${i}`);
  const one = [`project/docs/${chain}HEAD`, ...below];
  const nested = [...Array.from({ length: 500 }, (_, d) => `project/docs/${'a/'.repeat(d + 1)}HEAD`), ...below];
  const { over, result } = withinCost(() => gitDirectories(nested), () => gitDirectories(one), {
    say: (ratio, lightMs, heavyMs) => `the names below 500 nested HEADs took ${ratio}x as long as below one (${lightMs} ms -> ${heavyMs} ms)`,
  });
  assert.equal(over, null, over);
  assert.deepEqual(result, [], 'no folder here holds objects beside refs');
});

// The phase-2 review of the remote route, 2026-11-10, F6: the validator wrote a package's project out for the
// chain check, and again for the portable re-derivation behind it - every unapproved package that claims evidence
// and records a gate other than PASS, which every freshly collected corpus is, and every approved package - though
// ADR-0221 said every other package is validated as before. Written out once now, and each check after the chain
// check reads that copy (ADR-0221, amended).
test('a package is written out once, for the chain check and the portable re-derivation alike (the phase-2 review of the remote route, 2026-11-10, F6)', () => {
  const root = collectedProject();
  const discovery = path.join(root, 'research', 'DISCOVERY.md');
  fs.writeFileSync(discovery, fs.readFileSync(discovery, 'utf8').replace('| CLOSED |', '| OPEN |'), 'utf8');
  const blocked = basePackage(root);
  assert.equal(blocked.manifest.gate.verdict, 'FAIL', 'precondition: the gate records FAIL, as a freshly collected corpus does');
  for (const [label, base] of [['a collected corpus whose gate failed', blocked], ['an approved brief', approved]]) {
    const file = writeFixture(scratch, `written-once-${label.replace(/\W+/g, '-')}`, seal(copyPayload(base.payload), clone(base.manifest)));
    const written = [];
    const real = fs.writeFileSync;
    fs.writeFileSync = function spy(target, ...rest) {
      written.push(String(target).split(path.sep).join('/'));
      return real.call(this, target, ...rest);
    };
    let result;
    try { result = validateArtifact({ file, tempRoot: scratch }); } finally { fs.writeFileSync = real; }
    assert.equal(result.status, 'PASS', `${label}: ${result.errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`);
    const copies = written.filter((p) => /\/fp-artifact-[^/]+\/project\//.test(p));
    const project = base.payload.filter((entry) => entry.name.startsWith('project/')).length;
    assert.equal(new Set(copies).size, copies.length, `${label}: a file was written out more than once: ${copies.join(', ')}`);
    assert.equal(copies.length, project, `${label}: ${copies.length} files written out for ${project} in the project`);
  }
});

// The phase-2 review of the remote route, round 2, 2026-11-13, R2-F5: gitDirectories keyed a folder holding a HEAD by
// its key alone, and a top-level folder whose name is nothing but code points the key drops has the key '' - the
// package root's - so the walk took it for the root and never met the objects and refs it holds: such a repository
// went unfound, where the round before found it (ADR-0241 says "wherever it sits"). A folder is keyed apart from
// the root now (ADR-0241, amended 2026-11-13); the same folder inside project/ was found before and still is.
test('a repository in a top-level folder named only with code points the key drops is found, as one inside project/ is (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F5)', () => {
  for (const point of [0x200c, 0x200b, 0xfeff]) {
    const invisible = String.fromCodePoint(point);
    const repository = (top) => [`${top}HEAD`, `${top}objects/info/packs`, `${top}refs/heads/main`];
    assert.deepEqual(gitDirectories(repository(`${invisible}/`)).map((r) => r.folder), [invisible], `a top-level folder U+${point.toString(16)}`);
    assert.deepEqual(gitDirectories(repository(`project/${invisible}/`)).map((r) => r.folder), [`project/${invisible}`]);
    // Beside the root's own repository, each is found, and named by its own HEAD.
    const both = gitDirectories([...repository(''), ...repository(`${invisible}/`)]);
    assert.deepEqual(both.map((r) => [r.folder, r.paths[0]]).sort(), [['', 'HEAD'], [invisible, `${invisible}/HEAD`]].sort());
  }
  // And the validator refuses a package carrying one, whatever it otherwise holds.
  const invisible = String.fromCodePoint(0x200c);
  const file = writeFixture(scratch, 'invisible-top-level-repository', seal([...copyPayload(approved.payload),
    { name: `${invisible}/HEAD`, data: text('ref: refs/heads/main\n') },
    { name: `${invisible}/config`, data: text('[core]\n\tfsmonitor = ./fsmonitor.sh\n') },
    { name: `${invisible}/objects/info/packs`, data: text('') },
    { name: `${invisible}/refs/heads/main`, data: text(`${'1'.repeat(40)}\n`) },
  ], clone(approved.manifest)));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL', result.errors.map((e) => `${e.code}: ${e.message}`).join('\n'));
  assert.equal(result.buildAuthorized, false);
  assert.ok(result.errors.some((e) => e.code === 'FILE-UNDECLARED' && e.path === `${invisible}/HEAD`
    && /which git takes for a repository though nothing there is named \.git/.test(e.message)), JSON.stringify(result.errors));
});

// The phase-2 review of the remote route, round 2, 2026-11-13, its open question 2 (c55's): a file below another file
// was one problem for each pair - a chain of k files each a folder of the next, with m files below the deepest, drew
// k*m + k(k-1)/2 problems: 2,373,250 within the reader's limits, about 5 billion characters as JSON, past the longest
// string V8 makes, so `validate --json`, collect-remote and the MCP server would crash on such a package instead of
// answering FAIL. Each file below a file is one problem now, naming the shallowest file above it, and a validation
// lists at most 100 problems of one kind - of one code until round 3's R3-F2, below - then one more saying how many
// more of that kind it found (ADR-0263, amended). Counted, not timed.
test('a file below a file is one problem for each file, and a validation lists at most 100 problems of one kind (the phase-2 review of the remote route, round 2, 2026-11-13, open question 2)', async () => {
  // Spelled another way, a folder above is still a file above, and its spelling is named as the file spells it.
  assert.deepEqual(artifactZip.filesBelowFiles(['docs/a', 'docs/A/B/c.md', 'docs/a/b', 'docs/x.md']), [
    { file: 'docs/A/B/c.md', parent: 'docs/a', prefix: 'docs/A' },
    { file: 'docs/a/b', parent: 'docs/a', prefix: 'docs/a' },
  ]);
  const chain = Array.from({ length: 50 }, (_, depth) => `project/docs/${Array(depth + 1).fill('a').join('/')}`);
  const below = Array.from({ length: 450 }, (_, i) => `${chain.at(-1)}/x${i}`);
  const entry = (name) => ({ name, flags: 0, method: 0, unixMode: null, isDirectory: false, uncompressedSize: 0, compressedSize: 0 });
  const collisions = artifactZip.inspectEntries([...chain, ...below].map(entry)).problems.filter((p) => p.code === 'ZIP-PATH-COLLISION');
  assert.equal(collisions.length, 49 + 450, `one problem for each file below a file, not one for each of the ${50 * 450 + (50 * 49) / 2} pairs`);
  assert.ok(collisions.every((p) => p.detail.startsWith('file "project/docs/a" is also a directory prefix of ')), collisions[0]?.detail);
  // The validator lists the first 100 and says how many more it found; the verdict is the same.
  const stopped = basePackage(makeProject(undefined, { content: true }));
  const file = writeFixture(scratch, 'files-below-files', seal([...copyPayload(stopped.payload), ...[...chain, ...below].map((name) => ({ name, data: Buffer.alloc(0) }))],
    clone(stopped.manifest), { recomputeFiles: false }));
  const result = validateArtifact({ file, tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  const listed = result.errors.filter((e) => e.code === 'ZIP-PATH-COLLISION');
  assert.equal(listed.length, 101, `${listed.length} ZIP-PATH-COLLISION problems listed`);
  assert.equal(listed.at(-1).message, '399 more ZIP-PATH-COLLISION problems (a file below another file) were found and are not listed: a validation lists the first 100 problems of each kind');
  assert.equal(listed.at(-1).path, null);
  assert.equal(result.errors.at(-1), listed.at(-1), 'the count closes the list');
  const validatorModule = await import('../lib/artifact-validator.mjs');
  assert.equal(validatorModule.MAX_PROBLEMS_PER_KIND, 100);
});

// The phase-2 review of the remote route, round 3, 2026-11-13, R3-F2: a validation listed the first 100 problems of each
// code, and one code stands for several rules - FILE-UNDECLARED for an undeclared file, a never-packaged path, a .git
// segment and a repository; SECRET-DETECTED for a credential file by name and one in a file's text; ZIP-PATH for every name
// rule - so 100 harmless problems of a code, checked first, hid the one naming a .git whose config runs an fsmonitor, a bare
// repository, GATE_OFF, a credential in a file's text or an entry that climbs out of the archive. The verdict stayed FAIL;
// the report no longer said why the package is dangerous to extract - collect-remote saves the ZIP before it validates.
// ADR-0263 gave a limit for each code as what keeps every kind in the list; it did not. The limit is for each kind now, and
// the first problem of every kind is listed (ADR-0263, amended 2026-11-13). Counted, not timed.
test('a validation lists the first 100 problems of each kind, so a hundred of one kind hide none of another kind of their code (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F2)', async () => {
  const NL = String.fromCharCode(10);
  const TAB = String.fromCharCode(9);
  const padded = (i) => String(i).padStart(3, '0');
  const declaring = (manifest, entries) => {
    for (const entry of entries) {
      manifest.files.push({ path: entry.name, role: 'OTHER', mediaType: 'application/octet-stream', byteLength: entry.data.length, sha256: sha256(entry.data) });
    }
    manifest.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return manifest;
  };
  const config = text(`[core]${NL}${TAB}fsmonitor = ./fsmonitor.sh${NL}`);
  const notes = Array.from({ length: 150 }, (_, i) => ({ name: `project/docs/notes/n${padded(i)}.md`, data: text(`note ${i}${NL}`) }));
  const closing = (code, kind) => `50 more ${code} problems (${kind}) were found and are not listed: a validation lists the first 100 problems of each kind`;
  const cases = [
    ['a .git beside 150 undeclared notes', [{ name: 'project/docs/.git/config', data: config }], notes,
      'FILE-UNDECLARED', /carries a [.]git segment/, 'a file the manifest does not declare'],
    ['a bare repository beside 150 undeclared notes', [
      { name: 'project/docs/repo/HEAD', data: text(`ref: refs/heads/main${NL}`) },
      { name: 'project/docs/repo/config', data: config },
      { name: 'project/docs/repo/objects/info/packs', data: text('') },
      { name: 'project/docs/repo/refs/heads/main', data: text(`${'1'.repeat(40)}${NL}`) },
    ], notes, 'FILE-UNDECLARED', /which git takes for a repository/, 'a file the manifest does not declare'],
    ['GATE_OFF beside 150 undeclared notes', [{ name: 'project/research/GATE_OFF', data: text('') }], notes,
      'FILE-UNDECLARED', /GATE_OFF must never be packaged/, 'a file the manifest does not declare'],
    ['a credential in a file\'s text beside 150 credential files by name', [
      ...Array.from({ length: 150 }, (_, i) => ({ name: `project/docs/certs/c${padded(i)}.pem`, data: text(`x${NL}`) })),
      { name: 'project/research/notes.md', data: text(`a key: fc-${'a1b2c3d4'.repeat(3)}${NL}`) },
    ], [], 'SECRET-DETECTED', /matches the firecrawl-key credential pattern/, 'a credential file by name'],
  ];
  for (const [label, dangerous, undeclared, code, says, other] of cases) {
    const file = writeFixture(scratch, `kinds-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, seal([...copyPayload(approved.payload), ...dangerous, ...undeclared],
      declaring(clone(approved.manifest), dangerous), { recomputeFiles: false }));
    const result = validateArtifact({ file, tempRoot: scratch });
    const listed = result.errors.filter((e) => e.code === code);
    const said = `${listed.length} ${code} listed, the last: ${listed.at(-1)?.message}`;
    assert.equal(result.status, 'FAIL', label);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(listed.some((e) => says.test(e.message)), `${label}: no listed problem says ${says}; ${said}`);
    // The other kind is still limited, and the problem that closes its list names the kind.
    assert.equal(listed.filter((e) => e.path !== null && !says.test(e.message)).length, 100, `${label}: ${said}`);
    assert.ok(listed.some((e) => e.path === null && e.message === closing(code, other)), `${label}: ${said}`);
  }

  // A name rule behind a hundred of another: 150 names ending in a space, then one that climbs out of the archive.
  const slip = [...Array.from({ length: 150 }, (_, i) => ({ name: `project/docs/note ${padded(i)} `, data: 'x' })), { name: 'project/../../.bashrc', data: 'echo x' }];
  const result = validateArtifact({ file: writeFixture(scratch, 'kinds-slip', rawZip(slip)), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && /climbs out of the archive/.test(e.message)),
    `the entry that climbs out is not listed: ${result.errors.at(-1)?.message}`);
  assert.equal(result.errors.at(-1).message, closing('ZIP-PATH', 'a segment ending in a dot or a space'));
  const validatorModule = await import('../lib/artifact-validator.mjs');
  assert.equal(validatorModule.MAX_PROBLEMS_PER_KIND, 100);
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F1: a ZIP entry names its file twice - in its header,
// and in an Info-ZIP Unicode Path extra field (0x7075: a version, the CRC-32 of the header's name, a UTF-8 name) - and the
// extractors write the field's: libarchive's tar (Windows' own tar.exe) from the local header, Info-ZIP's unzip, Python's
// zipfile and 7-Zip from the directory record. The validator read the header's name only, so an entry listed as a note
// whose field named project/.git/config, a bare repository, GATE_OFF or a second brief validated PASS with building
// authorized, and was written as that. Refused now in either header, whatever its version and CRC say; a field that
// repeats the header's own name changes nothing and travels (ADR-0271).
test('an entry whose Unicode Path extra field names another file is refused in either header, and one that repeats its own name travels (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F1)', () => {
  const NL = String.fromCharCode(10);
  const unicodePath = (header, named, { size = null } = {}) => {
    const name = Buffer.from(named, 'utf8');
    const field = Buffer.alloc(9 + name.length);
    field.writeUInt16LE(0x7075, 0);
    field.writeUInt16LE(size ?? 5 + name.length, 2);
    field.writeUInt8(1, 4);
    field.writeUInt32LE(crc32(Buffer.from(header, 'utf8')), 5);
    name.copy(field, 9);
    return size === null ? field : field.subarray(0, 4 + size);
  };
  const withEntry = (entry) => seal([...copyPayload(approved.payload), entry], clone(approved.manifest));
  const note = (name, named, where = 'both', options = {}) => ({
    name,
    data: text(`[core]${NL}  fsmonitor = ./fsmonitor.sh${NL}`),
    ...(where !== 'central' ? { localExtra: unicodePath(name, named, options) } : {}),
    ...(where !== 'local' ? { centralExtra: unicodePath(name, named, options) } : {}),
  });
  const refused = {
    'a .git config, in both headers': note('project/docs/a-note.md', 'project/.git/config'),
    'a second brief, in the directory record alone': note('project/zz-note.md', 'project/research/BRIEF.md', 'central'),
    'GATE_OFF, in the local header alone': note('project/docs/c-note.md', 'project/research/GATE_OFF', 'local'),
    'a field too short for its version and CRC': note('project/docs/d-note.md', '', 'central', { size: 3 }),
  };
  for (const [label, entry] of Object.entries(refused)) {
    const result = validateArtifact({ file: writeFixture(scratch, `upath-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, withEntry(entry)), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${label}: ${JSON.stringify(result.errors.slice(0, 3))}`);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.path === entry.name && e.message.includes('Unicode Path extra field (0x7075)')),
      `${label}: ${JSON.stringify(result.errors.slice(0, 3))}`);
  }
  const repeated = validateArtifact({ file: writeFixture(scratch, 'upath-repeats-its-name', withEntry(note('project/docs/a-note.md', 'project/docs/a-note.md'))), tempRoot: scratch });
  assert.equal(repeated.status, 'PASS', JSON.stringify(repeated.errors.slice(0, 3)));
  assert.equal(repeated.buildAuthorized, true);
});

// Found 2026-11-13 while fixing R4-F1 above, by reading the extractors' sources for every other field they read a name
// from (ADR-0271): with bit 11 clear an extractor picks the name's encoding itself - Python's zipfile code page 437,
// 7-Zip and .NET the system's code page, and Info-ZIP's unzip, for an entry made by FAT (as the kit's writer and this
// file's write it), its own OEM table, which writes byte 0xD5 as "i" and 0xDC as "_". The validator read the same bytes as
// UTF-8, an invalid byte as U+FFFD, so GATE, 0xDC, OFF and a commondir spelled with 0xD5 validated PASS with building
// authorized, and Git for Windows' unzip wrote GATE_OFF and commondir (and, flagged UTF-8 and not, a .git). A name past
// ASCII is refused unless it is flagged UTF-8 and is UTF-8; one that is travels.
test('a name past ASCII travels only flagged as UTF-8 and UTF-8, the one name every extractor reads (found while fixing the phase-2 review of the remote route, round 4, 2026-11-13, R4-F1)', () => {
  const NL = String.fromCharCode(10);
  const bytes = (...parts) => Buffer.concat(parts.map((part) => (typeof part === 'number' ? Buffer.from([part]) : Buffer.from(part, 'utf8'))));
  const entry = (raw, data, utf8Flag = false) => ({ name: raw.toString('utf8'), nameBytes: raw, utf8Flag, data: text(data) });
  const cases = {
    'GATE_OFF to unzip, no flag': [entry(bytes('project/research/GATE', 0xdc, 'OFF'), `off${NL}`)],
    'a commondir to unzip beside a HEAD, no flag': [
      entry(bytes('project/HEAD'), `ref: refs/heads/main${NL}`),
      entry(bytes('project/commond', 0xd5, 'r'), `docs/common${NL}`),
      entry(bytes('project/docs/common/objects/info/packs'), NL),
      entry(bytes('project/docs/common/refs/heads/main'), `${'1'.repeat(40)}${NL}`),
    ],
    'a .git file to unzip, flagged and not UTF-8': [entry(bytes('project/.g', 0xd5, 't'), `gitdir: docs/repo${NL}`, true)],
  };
  for (const [label, entries] of Object.entries(cases)) {
    const sealed = seal([...copyPayload(approved.payload), ...entries], clone(approved.manifest));
    const result = validateArtifact({ file: writeFixture(scratch, `encoding-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, sealed), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${label}: ${JSON.stringify(result.errors.slice(0, 3))}`);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && /no UTF-8 flag [(]bit 11[)]|is flagged as UTF-8 [(]bit 11[)] and its name is not UTF-8/.test(e.message)),
      `${label}: ${JSON.stringify(result.errors.slice(0, 3))}`);
  }
  const accented = seal([...copyPayload(approved.payload), { name: `project/docs/${String.fromCodePoint(0xe9)}t${String.fromCodePoint(0xe9)}.md`, data: text(`A note.${NL}`) }], clone(approved.manifest));
  const travels = validateArtifact({ file: writeFixture(scratch, 'encoding-flagged-utf8', accented), tempRoot: scratch });
  assert.equal(travels.status, 'PASS', JSON.stringify(travels.errors.slice(0, 3)));
  assert.equal(travels.buildAuthorized, true);
});

// R4-F1's test asked of the review: the names the validator passes are the names a real extractor reads. Python's zipfile
// reads both roads above - the Unicode Path field and code page 437 for an unflagged name - so each package it lists
// otherwise than the reader must be one the validator refuses. The field it reads only from 3.12: an older one lists the
// name the reader does, and the package is refused all the same. Every CI leg installs 3.11, the oldest the kit takes, and
// there the test asked PASS of that package, so no leg could be green (the phase-2 review of the tests and harness, round 7,
// 2026-12-23, finding 2). What each Python lists is asserted, by its own version.
test('every package the validator passes is one whose names Python\'s zipfile lists as the reader does (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F1)', () => {
  const NL = String.fromCharCode(10);
  const field = (header, named) => {
    const name = Buffer.from(named, 'utf8');
    const out = Buffer.alloc(9 + name.length);
    out.writeUInt16LE(0x7075, 0);
    out.writeUInt16LE(5 + name.length, 2);
    out.writeUInt8(1, 4);
    out.writeUInt32LE(crc32(Buffer.from(header, 'utf8')), 5);
    name.copy(out, 9);
    return out;
  };
  const raw = Buffer.concat([Buffer.from('project/research/GATE', 'utf8'), Buffer.from([0xdc]), Buffer.from('OFF', 'utf8')]);
  const cases = {
    approved: [],
    'a field repeating its name': [{ name: 'project/docs/a-note.md', data: text(`a${NL}`), centralExtra: field('project/docs/a-note.md', 'project/docs/a-note.md') }],
    'a flagged UTF-8 name': [{ name: `project/docs/${String.fromCodePoint(0xe9)}.md`, data: text(`a${NL}`) }],
    'a field naming .git': [{ name: 'project/docs/a-note.md', data: text(`a${NL}`), centralExtra: field('project/docs/a-note.md', 'project/.git/config') }],
    'an unflagged name past ASCII': [{ name: raw.toString('utf8'), nameBytes: raw, utf8Flag: false, data: text(`a${NL}`) }],
  };
  const built = Object.entries(cases).map(([label, extra]) => {
    const bytes = seal([...copyPayload(approved.payload), ...extra], clone(approved.manifest));
    return { label, bytes, file: writeFixture(scratch, `agree-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, bytes) };
  });
  const script = [
    'import json, sys, zipfile',
    'print(json.dumps([sys.version_info[:2], [zipfile.ZipFile(f).namelist() for f in sys.argv[1:]]]))',
  ].join(NL);
  const [[major, minor], listed] = JSON.parse(execFileSync(requirePython('the names an independent extractor writes'), ['-I', '-c', script, ...built.map((b) => b.file)], { encoding: 'utf8' }));
  const controls = ['approved', 'a field repeating its name', 'a flagged UTF-8 name'];
  const alike = [];
  built.forEach(({ label, bytes, file }, at) => {
    const same = JSON.stringify(listed[at]) === JSON.stringify(openZip(bytes).names);
    if (same) alike.push(label);
    const result = validateArtifact({ file, tempRoot: scratch });
    if (!same) assert.equal(result.status, 'FAIL', `${label}: Python lists other names than the reader, and the validator passed it`);
    assert.equal(result.status, controls.includes(label) ? 'PASS' : 'FAIL', `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
  });
  // The controls: Python reads the code page, and from 3.12 the field, so the hostile packages are listed otherwise.
  const readsTheField = major > 3 || minor >= 12;
  assert.deepEqual(alike, readsTheField ? controls : [...controls, 'a field naming .git'],
    `Python ${major}.${minor}, the independent extractor, moved, so the controls no longer say what they did`);
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F3 and R4-F4: NFKC orders a run of combining marks by
// insertion, a step for each pair out of order, so a ledger line naming A and 64,000 marks in descending class held the
// validator 46 s (a longer one, hours), and 4,900 entry names of 1,000 marks 351 s; a name holding one slash maker was
// folded a segment at a time, 500 calls to normalize where one did; and 1,000 U+FDFA, 18 code points each in NFKC, made
// an 18,000-unit key. Counted, not timed: no run of more than 30 marks reaches normalize - the bound Unicode's
// normalization is built for (UAX #15) - nor the 64,000-mark name at all; a deep name holding a slash maker is folded in
// a few calls; a name past the bounds keys as written; and the reader refuses an entry name past the bounds the key folds
// within (ADR-0215, amended).
test('the fold is never handed a run of more than 30 marks, folds a deep name in a few calls and keys a name past its bounds as written (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F3 and R4-F4)', () => {
  const NL = String.fromCharCode(10);
  const cp = (...points) => String.fromCodePoint(...points);
  const longestRun = (value) => Math.max(0, ...[...String(value).matchAll(/[\p{M}]+/gu)].map((m) => [...m[0]].length));
  const counted = (fn) => {
    const normalize = String.prototype.normalize;
    const seen = { calls: 0, longest: 0, run: 0 };
    String.prototype.normalize = function counting(...args) {
      seen.calls += 1;
      seen.longest = Math.max(seen.longest, this.length);
      seen.run = Math.max(seen.run, longestRun(this));
      // Stopped here, so the old fold fails in a moment rather than after most of a minute.
      if (seen.run > 30) throw new Error(`normalize was handed a run of ${seen.run} combining marks`);
      return normalize.apply(this, args);
    };
    try { fn(); } finally { String.prototype.normalize = normalize; }
    return seen;
  };
  // A ledger line naming A and 64,000 marks in descending class, as the review's: never folded.
  const payload = copyPayload(collected.payload);
  const ledger = payload.find((e) => e.name === 'project/research/raw/.fetches.jsonl');
  const first = JSON.parse(ledger.data.toString('utf8').split(NL)[0]);
  const marks = [0x345, 0x35d, 0x35c, 0x315, 0x301, 0x316, 0x31b, 0x321].map((point) => cp(point)).join('').repeat(8000);
  ledger.data = Buffer.concat([ledger.data, text(`${JSON.stringify({ ...first, seq: 2, raw: `research/raw/A${marks}.md` })}${NL}`)]);
  const file = writeFixture(scratch, 'marks-ledger', seal(payload, clone(collected.manifest)));
  let result;
  const ledgerFold = counted(() => { result = validateArtifact({ file, tempRoot: scratch }); });
  assert.ok(ledgerFold.run <= 30, `normalize was handed a run of ${ledgerFold.run} marks`);
  assert.ok(ledgerFold.longest < marks.length, `a text of ${ledgerFold.longest} units was normalized`);
  assert.equal(result.status, 'FAIL', 'the line breaks the chain');

  // A name as deep as the reader admits, holding one slash maker: a few calls, not one a segment.
  const deep = `project/docs/${'a/'.repeat(480)}${cp(0x2100)}1`;
  assert.ok(deep.length <= ZIP_LIMITS.maxNameLength);
  const deepFold = counted(() => pathKey(deep));
  assert.ok(deepFold.calls <= 4, `a deep name holding U+2100 cost ${deepFold.calls} calls to normalize`);
  assert.equal(pathKey(deep), `project/docs/${'a/'.repeat(480)}a${cp(0xff0f)}c1`);

  // A name the reader admits keys within three times the name limit; the review's 1,000 U+FDFA, past the bound, as written.
  assert.ok(pathKey(`project/${cp(0xfdfa).repeat(56)}`).length <= 3 * ZIP_LIMITS.maxNameLength);
  assert.equal(pathKey(cp(0xfdfa).repeat(1000)), cp(0xfdfa).repeat(1000));
  assert.equal(pathKey(`docs/${cp(0xfdfa).repeat(1000)}`), `docs/${cp(0xfdfa).repeat(1000)}`);

  // The reader admits only names the key folds whole: no run of more than 30 marks, no NFKC past the limit.
  assert.equal(checkEntryName(`project/A${cp(0x301).repeat(30)}.md`).ok, true);
  assert.equal(checkEntryName(`project/A${cp(0x301).repeat(31)}.md`).kind, 'a name holding a long run of combining marks');
  assert.equal(checkEntryName(`project/${cp(0xfdfa).repeat(56)}`).ok, true);
  assert.equal(checkEntryName(`project/${cp(0xfdfa).repeat(57)}`).kind, 'a name over the length limit once folded');

  // The facts the bounds rest on, read again on this Node: the code points whose NFKC holds a slash, and the two outside
  // the marks that decompose to marks alone (to one of class 8), and so join the runs on either side - which the bound
  // counts with the marks since round 5's R5-F5 (below).
  const slashing = [];
  const joining = [];
  for (let point = 0x80; point <= 0x10ffff; point += 1) {
    if (point >= 0xd800 && point <= 0xdfff) continue;
    const c = cp(point);
    if (c.normalize('NFKC').includes('/')) slashing.push(point);
    if (!/^\p{M}$/u.test(c) && /^\p{M}+$/u.test(c.normalize('NFKD'))) joining.push(point);
  }
  assert.deepEqual(slashing, [...artifactZip.SLASH_MAKERS].sort((a, b) => a - b), 'the code points NFKC makes a slash of moved');
  assert.deepEqual(joining, [0xff9e, 0xff9f], 'another code point outside the marks decomposes to marks alone');
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F5: U+0345 has the combining class 240 and folds to iota,
// a letter of class 0. NFKC moves it behind a mark of lower class before the case is folded, so a name holding it before
// such a mark is one name with its canonical reordering - as macOS reads them - and another than its iota spelling, which
// a Linux folder that folds case and a ZFS dataset that ignores case read as one (they fold the case first). No key can
// join both pairs without joining the third, and Unicode's own caseless match parts them as the key does: the exception
// is named (ADR-0215, amended), and pinned here. It held before this change too: a pin, not a red test.
test('a name holding U+0345 before a mark of lower class is one name with its canonical order, and the one exception to a name and its upper case being one (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F5)', () => {
  const cp = (...points) => String.fromCodePoint(...points);
  const name = `a${cp(0x345, 0x305)}.md`;
  assert.equal(pathKey(name), pathKey(`a${cp(0x305, 0x345)}.md`), 'the canonical pair, which macOS joins');
  assert.notEqual(pathKey(name), pathKey(`a${cp(0x3b9, 0x305)}.md`), 'the iota spelling, which the key keeps apart');
  assert.notEqual(pathKey(name), pathKey(name.toUpperCase()), 'its own upper case, the exception');
  // A cased letter and a mark, a mark and a cased letter, or U+0345 after the mark: one key with the upper case. U+0345
  // before a mark of lower class - every mark here: two.
  const marks = [0x300, 0x301, 0x305, 0x308, 0x316, 0x31b, 0x327, 0x334, 0x35c, 0x35d];
  const apart = [];
  const joined = [];
  for (const letter of ['a', 'i', 's', cp(0x3b9), cp(0x3c3), cp(0x438), cp(0xdf), cp(0x131)]) {
    for (const mark of marks.map((point) => cp(point))) {
      for (const pair of [`${letter}${mark}`, `${mark}${letter}`, `${letter}${mark}${cp(0x345)}`]) {
        if (pathKey(pair) !== pathKey(pair.toUpperCase())) apart.push(pair);
      }
      const exception = `${letter}${cp(0x345)}${mark}`;
      if (pathKey(exception) === pathKey(exception.toUpperCase())) joined.push(exception);
    }
  }
  assert.deepEqual(apart, [], 'a name and its upper case have two keys where U+0345 is not the cause');
  assert.deepEqual(joined, [], 'U+0345 before a mark of lower class no longer parts a name from its upper case: the exception ADR-0215 names moved');
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F6: one structural fault - one entry ending in a space,
// two names one key apart - or a manifest whose digest does not match ended the validation before the checks that read
// names alone, so the FAIL report named no .git, repository, GATE_OFF or credential file the package held, where ADR-0263's
// amendment said it named every kind. Those checks inflate nothing, so they run however the container or the manifest is
// faulty (ADR-0263, amended again).
test('a structural fault or a broken manifest does not hide a .git, a repository or GATE_OFF from the report (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F6)', () => {
  const NL = String.fromCharCode(10);
  const config = text(`[core]${NL}  fsmonitor = ./fsmonitor.sh${NL}`);
  const dangers = [
    ['a .git', [{ name: 'project/.git/config', data: config }], /carries a [.]git segment/],
    ['a bare repository', [
      { name: 'project/docs/repo/HEAD', data: text(`ref: refs/heads/main${NL}`) },
      { name: 'project/docs/repo/config', data: config },
      { name: 'project/docs/repo/objects/info/packs', data: text('') },
      { name: 'project/docs/repo/refs/heads/main', data: text(`${'1'.repeat(40)}${NL}`) },
    ], /which git takes for a repository/],
    ['GATE_OFF', [{ name: 'project/research/GATE_OFF', data: text('') }], /GATE_OFF must never be packaged/],
  ];
  const faults = [
    ['a name ending in a space', (payload) => [...payload, { name: 'project/docs/note ', data: text('x') }], {}],
    ['a manifest whose digest does not match', (payload) => payload, { breakDigest: true }],
  ];
  for (const [danger, entries, says] of dangers) {
    for (const [fault, add, options] of faults) {
      const sealed = seal(add([...copyPayload(approved.payload), ...entries]), clone(approved.manifest), options);
      const result = validateArtifact({ file: writeFixture(scratch, `early-${danger}-${fault}`.replace(/[^A-Za-z0-9]+/g, '-'), sealed), tempRoot: scratch });
      assert.equal(result.status, 'FAIL', `${danger}, ${fault}`);
      assert.ok(result.errors.some((e) => says.test(e.message)), `${danger}, ${fault}: ${JSON.stringify(result.errors.map((e) => e.message.slice(0, 90)))}`);
    }
  }
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F7: each name rule is one kind, so 150 names ending in a
// space hid project/.git./config, which Windows writes as project/.git/config, and 150 names holding "?" hid GATE?OFF,
// which Python's zipfile writes as GATE_OFF. Each name is judged as Windows writes it too, and what it lands on is a kind
// of its own (ADR-0271).
test('a hundred names of one rule hide no name Windows writes as .git or GATE_OFF (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F7)', () => {
  const NL = String.fromCharCode(10);
  const padded = (i) => String(i).padStart(3, '0');
  const repository = ['HEAD', 'config', 'objects/info/packs', 'refs/heads/main'].map((rel) => ({ name: `project/.git./${rel}`, data: `x${NL}` }));
  const cases = [
    ['.git. behind 150 names ending in a space', Array.from({ length: 150 }, (_, i) => ({ name: `project/docs/note ${padded(i)} `, data: 'x' })), repository,
      /project[/][.]git[.][/]config, which Windows writes as project[/][.]git[/]config, carries a [.]git segment/],
    ['GATE?OFF behind 150 names holding "?"', Array.from({ length: 150 }, (_, i) => ({ name: `project/docs/q${padded(i)}?.md`, data: 'x' })),
      [{ name: 'project/research/GATE?OFF', data: 'x' }], /GATE[?]OFF, which Windows writes as project[/]research[/]GATE_OFF, must never be packaged/],
  ];
  for (const [label, decoys, danger, says] of cases) {
    const result = validateArtifact({ file: writeFixture(scratch, `readings-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, rawZip([...decoys, ...danger])), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    assert.ok(result.errors.some((e) => says.test(e.message)), `${label}: ${result.errors.at(-1)?.message}`);
  }
});

// The review from six points of view, 2026-12-24, F-18, and a third road found fixing it: Info-ZIP's unzip, which Git for
// Windows and most Linux systems carry, writes a name otherwise in three ways no rule read - it drops a DEL, strips a version
// `;1` from the end of a file's name, and, in the build Git for Windows ships, reads the UTF-8 bytes of a name in an entry marked
// FAT-made, as the kit marks its own, through its OEM table, which writes a few characters past ASCII in ASCII: U+0558 as
// `i`, U+0718 as `_`, U+0118 as `-`. Each package validated PASS and authorized building, and that unzip wrote `.git/config`,
// `GATE_OFF` and a note over the kit's own summary (run 2026-12-25, UnZip 6.00). A name the third road writes in ASCII is
// refused only where what is written is one of those: names past ASCII are ordinary and still travel (ADR-0271, amended).
test('a name Info-ZIP\'s unzip writes as .git, GATE_OFF, a repository\'s HEAD or another entry of the package is refused, and ordinary names past ASCII travel', () => {
  const at = (code) => String.fromCodePoint(code);
  const config = text('[core]\n\tfsmonitor = ./fsmonitor.sh\n');
  const judged = (label, names) => {
    const payload = [...copyPayload(approved.payload), ...names.map((name) => ({ name, data: config }))];
    return validateArtifact({ file: writeFixture(scratch, `unzip-${label.replace(/\W+/g, '-')}`, seal(payload, clone(approved.manifest))), tempRoot: scratch });
  };
  const writes = (name, as) => new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, which Info-ZIP's unzip writes as ${as.replaceAll('.', '[.]')}, `);
  for (const [label, names, code, says] of [
    ['a DEL in .git', [`project/docs/.g${at(0x7f)}it/config`], 'FILE-UNDECLARED', writes(`project/docs/.g${at(0x7f)}it/config`, 'project/docs/.git/config')],
    ['GATE_OFF with a version', ['project/research/GATE_OFF;1'], 'FILE-UNDECLARED', writes('project/research/GATE_OFF;1', 'project/research/GATE_OFF')],
    ['a HEAD with a version', ['HEAD;1', 'objects/info/packs', 'refs/heads/main'].map((rel) => `project/docs/r/${rel}`), 'FILE-UNDECLARED',
      /^project\/docs\/r\/ holds HEAD, objects and refs, which git takes for a repository though nothing there is named \.git \(as Info-ZIP's unzip writes project\/docs\/r\/HEAD;1\): /],
    ['.git past ASCII', [`project/docs/.g${at(0x558)}t/config`], 'FILE-UNDECLARED', writes(`project/docs/.g${at(0x558)}t/config`, 'project/docs/.git/config')],
    ['GATE_OFF past ASCII', [`project/research/GATE${at(0x718)}OFF`], 'FILE-UNDECLARED', writes(`project/research/GATE${at(0x718)}OFF`, 'project/research/GATE_OFF')],
    ['the summary past ASCII', [`reports/collection${at(0x118)}summary.md`], 'ZIP-CASE-COLLISION', /reports\/collection-summary\.md/],
  ]) {
    const result = judged(label, names);
    const said = result.errors.map((e) => `${e.code}: ${e.message}`).join('\n');
    assert.deepEqual([result.status, result.buildAuthorized], ['FAIL', false], label);
    assert.ok(result.errors.some((e) => e.code === code && says.test(e.message)), `${label}: ${says}\n${said}`);
  }
  // Czech, Polish, Persian, Romanian, Russian, Syriac, Armenian, Japanese and an emoji, holding those characters among them.
  const ordinary = [[0x158, 0x65, 0x6b, 0x61], [0x540, 0x561, 0x575], [0x118, 0x63, 0x6b, 0x69], [0x698, 0x627, 0x644, 0x647], [0x218, 0x61, 0x70, 0x74, 0x65], [0x418, 0x432, 0x430, 0x43d],
    [0x71d, 0x718, 0x71a], [0x65e5, 0x672c, 0x8a9e], [0x1f600]].map((codes) => `project/docs/${String.fromCodePoint(...codes)}.md`);
  const travels = judged('ordinary', ordinary);
  assert.deepEqual([travels.status, travels.buildAuthorized], ['PASS', true], JSON.stringify(travels.errors));
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F8: every rule of the chain check was one kind under the
// limit, so 101 ledger entries naming captures the package does not hold hid one naming a path outside the project. The
// kind carries the chain rule now (ADR-0263, amended again).
test('a hundred chain problems of one rule hide none of another rule (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F8)', () => {
  const NL = String.fromCharCode(10);
  const payload = copyPayload(collected.payload);
  const ledger = payload.find((e) => e.name === 'project/research/raw/.fetches.jsonl');
  const entries = ledger.data.toString('utf8').split(NL).filter(Boolean).map((line) => JSON.parse(line));
  const first = entries.find((e) => e.raw);
  for (let i = 0; i < 101; i += 1) entries.push({ ...first, raw: `research/raw/missing-${String(i).padStart(3, '0')}.md`, url: `https://example.invalid/${i}` });
  entries.push({ ...first, raw: '../../outside.md', url: 'https://example.invalid/outside' });
  let prev = '0'.repeat(64);
  ledger.data = text(`${entries.map((entry, i) => {
    const e = { ...entry, seq: i + 1, prev };
    delete e.entrySha256;
    e.entrySha256 = entryHash(e);
    prev = e.entrySha256;
    return JSON.stringify(e);
  }).join(NL)}${NL}`);
  const result = validateArtifact({ file: writeFixture(scratch, 'chain-kinds', seal(payload, clone(collected.manifest))), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => /outside the project/.test(e.message)), `the entry outside the project is not listed: ${result.errors.at(-1)?.message}`);
  assert.ok(result.errors.some((e) => e.path === null && /[(]handoff's handoff-chain-broken[/]raw-missing[)]/.test(e.message)), result.errors.at(-1)?.message);
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F9: the name refusal parsed each ledger line as JSON as
// it stood, so a first line behind an editor's byte-order mark did not parse and its entry was skipped, while the chain
// check, which reads past the mark, read it: a capture packaged in another spelling was not refused by name, the copy was
// written out, and the chain's words reached the report. The refusal reads the lines as the chain check does now.
test('a ledger whose first line follows a byte-order mark is read by the name refusal as by the chain check (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F9)', () => {
  const payload = copyPayload(collected.payload);
  const ledger = payload.find((e) => e.name === 'project/research/raw/.fetches.jsonl');
  ledger.data = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ledger.data]);
  const capture = payload.find((e) => e.name.startsWith('project/research/raw/') && e.name.endsWith('.md'));
  capture.name = capture.name.replace('limits', 'Limits');
  const result = validateArtifact({ file: writeFixture(scratch, 'bom-ledger', seal(payload, clone(collected.manifest))), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.message.includes(`the package holds it only as ${capture.name}`)), JSON.stringify(result.errors.map((e) => e.code)));
  assert.ok(!result.errors.some((e) => e.code === 'LEDGER-INVALID'), 'the chain check ran over a copy that is never written after the refusal');
});

/** An Info-ZIP Unicode Path extra field (0x7075) on an entry named `header`, naming `named`: version 1, the header's CRC-32. */
function unicodePathField(header, named) {
  const name = Buffer.from(named, 'utf8');
  const field = Buffer.alloc(9 + name.length);
  field.writeUInt16LE(0x7075, 0);
  field.writeUInt16LE(5 + name.length, 2);
  field.writeUInt8(1, 4);
  field.writeUInt32LE(crc32(Buffer.from(header, 'utf8')), 5);
  name.copy(field, 9);
  return field;
}

// The phase-2 review of the remote route, round 5, 2026-11-14, R5-F1: the reader took an entry's type from the external
// attributes of an entry made by Unix alone, so an entry an extractor writes as a symbolic link passed as a file when
// another host made it, or an extra field gave its type: Info-ZIP's UnZip wrote a link for one made by FAT whose owner
// bits agree with its DOS bits, by VMS, Atari, BeOS or AtheOS, or carrying an ASi Unix field (0x756e) with a link's mode
// (the verifier's run); 7-Zip reads the external attributes of one made by FAT or NTFS too, and takes Windows'
// reparse-point bit for a link's data; libarchive reads the xl field (0x6c78) of either header. Each source is read now,
// whatever host made the entry, and any type but a file's or a folder's is refused; the shapes writers give a file -
// a mode in the high bits of an entry made by FAT (Python's zipfile on Windows), an ASi field, libarchive's own xl field,
// 7-Zip's Windows attributes, GitHub's artifact wrapper - still travel (ADR-0271, amended).
test('an entry an extractor writes as a link, a device or a FIFO is refused whatever host made it or field gives its type, and a file as each writer marks one travels (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F1)', () => {
  const NL = String.fromCharCode(10);
  const high = (mode, low = 0) => ((mode << 16) | low) >>> 0;
  // ASi: tag, size, the CRC-32 of the rest, the mode, a size or device, a uid, a gid (Info-ZIP's extrafld.txt).
  const asi = (mode) => {
    const field = Buffer.alloc(18);
    field.writeUInt16LE(0x756e, 0);
    field.writeUInt16LE(14, 2);
    field.writeUInt16LE(mode, 8);
    field.writeUInt32LE(crc32(field.subarray(8)), 4);
    return field;
  };
  // xl, as libarchive writes it: a bitmap of 7, then the version made by, the internal and the external attributes.
  const xl = (external, system = 3) => {
    const field = Buffer.alloc(13);
    field.writeUInt16LE(0x6c78, 0);
    field.writeUInt16LE(9, 2);
    field.writeUInt8(7, 4);
    field.writeUInt16LE((system << 8) | 20, 5);
    field.writeUInt32LE(external, 9);
    return field;
  };
  const note = (shape) => ({ name: 'project/docs/note.md', data: text(`../research/BRIEF.md${NL}`), ...shape });
  const refused = {
    'a link made by FAT, its owner bits agreeing with its DOS bits (UnZip)': note({ host: 0, externalAttributes: high(0o120644) }),
    'a read-only link made by FAT (UnZip)': note({ host: 0, externalAttributes: high(0o120444, 0x1) }),
    'a link made by BeOS (UnZip)': note({ host: 16, externalAttributes: high(0o120777) }),
    'a link made by VMS (UnZip)': note({ host: 2, externalAttributes: high(0o120777) }),
    'a link made by Atari (UnZip)': note({ host: 5, externalAttributes: high(0o120777) }),
    'a link made by AtheOS (UnZip)': note({ host: 30, externalAttributes: high(0o120777) }),
    'a link made by FAT, its owner bits not its DOS bits (7-Zip)': note({ host: 0, externalAttributes: high(0o120777) }),
    // 7-Zip and Info-ZIP number NTFS 11 (`ZipHeader.h`, `unzpriv.h`), APPNOTE 10 (4.4.2.2); each is read alike.
    'a link made by NTFS, 11 as 7-Zip numbers it (7-Zip)': note({ host: 11, externalAttributes: high(0o120777) }),
    'a link made by NTFS, 10 as APPNOTE numbers it': note({ host: 10, externalAttributes: high(0o120777) }),
    'a reparse point made by FAT (7-Zip)': note({ host: 0, externalAttributes: 0x420 }),
    'a link in an ASi field, the external attributes empty (UnZip)': note({ host: 3, externalAttributes: 0, centralExtra: asi(0o120777) }),
    'a link in an xl field of the local header (libarchive)': note({ host: 0, localExtra: xl(high(0o120777)) }),
    'a device in an xl field of the directory record (libarchive)': note({ host: 3, externalAttributes: high(0o100644), centralExtra: xl(high(0o020644)) }),
    'a FIFO made by Atari': note({ host: 5, externalAttributes: high(0o010644) }),
  };
  for (const [label, entry] of Object.entries(refused)) {
    const result = validateArtifact({ file: writeFixture(scratch, `type-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, seal([...copyPayload(approved.payload), entry], clone(approved.manifest))), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-SPECIAL-ENTRY' && e.path === entry.name), `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
  }
  const travels = {
    "a read-only file made by FAT, its mode in the high bits (Python's zipfile on Windows, PKZIP for Unix)": note({ host: 0, externalAttributes: high(0o100444, 0x21) }),
    'a file made by Unix with an ASi field of a file': note({ host: 3, externalAttributes: high(0o100644), centralExtra: asi(0o100644) }),
    'a file as libarchive writes one with its experimental option, an xl field in its local header': note({ host: 3, externalAttributes: high(0o100644), localExtra: xl(high(0o100644)) }),
    'a file made by FAT with Windows attributes (7-Zip on Windows)': note({ host: 0, externalAttributes: 0x20 }),
    // GitHub's artifact wrapper: upload-artifact zips with archiver, whose compress-commons marks a file made by Unix,
    // its mode a regular file's in the high bits and the DOS archive bit in the low (`setUnixMode`).
    "a file as GitHub's artifact wrapper marks one (archiver, compress-commons)": note({ host: 3, externalAttributes: high(0o100644, 0x20) }),
  };
  for (const [label, entry] of Object.entries(travels)) {
    const result = validateArtifact({ file: writeFixture(scratch, `type-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, seal([...copyPayload(approved.payload), entry], clone(approved.manifest))), tempRoot: scratch });
    assert.equal(result.status, 'PASS', `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.equal(result.buildAuthorized, true, label);
  }
});

// The phase-2 review of the remote route, round 5, 2026-11-14, R5-F2: the reader built an object for every record of
// every entry's extra block before it looked for a Unicode Path field, so 5,000 entries each holding 16,383 empty records
// - 82 million objects - held openZip 34 s before anything was refused, and fetch_corpus validates on the MCP server's
// own event loop. A block is read now without anything made for a record it steps over, and no further than
// ZIP_LIMITS.maxExtraRecords records; one holding more is refused, since every extractor reads a block to its end
// (ADR-0271, amended). Counted, not timed: openZip reads no more two-byte fields for an entry than four walks of a block
// of 128 records make, however many records its blocks hold.
test('an extra block is read at a cost bounded for each entry, and one of more records than the limit is refused (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F2)', () => {
  const empty = (count) => Buffer.alloc(4 * count);   // records of id 0 and size 0, the review's
  const entries = Array.from({ length: 200 }, (_, i) => ({ name: `project/docs/n${String(i).padStart(3, '0')}.md`, data: text('x'), centralExtra: empty(16383), localExtra: empty(16383) }));
  const bytes = rawZip(entries);
  const read = Buffer.prototype.readUInt16LE;
  const bound = entries.length * 4 * 2 * 128;
  let reads = 0;
  Buffer.prototype.readUInt16LE = function counting(...args) {
    reads += 1;
    // Stopped here, so a reader that walks every record fails in a moment rather than after all of them.
    if (reads > bound) throw new Error(`openZip read more than ${bound} two-byte fields for ${entries.length} entries`);
    return read.apply(this, args);
  };
  let zip;
  try { zip = openZip(bytes); } finally { Buffer.prototype.readUInt16LE = read; }
  // The limit: past the 59 kinds of record APPNOTE names (6.3.10, 4.5.2 and 4.6.1), within the bound above.
  const limit = ZIP_LIMITS.maxExtraRecords;
  assert.ok(Number.isInteger(limit) && limit >= 59 && limit < 128, `the record limit is ${limit}`);
  const overLimit = zip.problems.filter((p) => p.code === 'ZIP-SIZE-LIMIT' && p.kind === 'an extra block over the record limit');
  assert.equal(overLimit.length, entries.length, 'one problem for each entry, its two blocks saying one thing');
  assert.ok(overLimit.every((p) => p.detail.includes(`of more than ${limit} records`)), overLimit[0]?.detail);
  // A field within the limit is read wherever it sits; one past it is never needed, its block refused.
  const field = unicodePathField('a.md', 'project/.git/config');
  assert.deepEqual(openZip(rawZip([{ name: 'a.md', data: text('a'), centralExtra: empty(limit) }])).problems, []);
  assert.deepEqual(openZip(rawZip([{ name: 'a.md', data: text('a'), centralExtra: Buffer.concat([empty(limit - 1), field]) }])).problems.map((p) => p.kind), [artifactZip.UNICODE_PATH_KIND]);
  assert.deepEqual(openZip(rawZip([{ name: 'a.md', data: text('a'), localExtra: Buffer.concat([empty(limit), field]) }])).problems.map((p) => p.kind), ['an extra block over the record limit']);
  // And the validator says so, listing the first hundred of the kind.
  const result = validateArtifact({ file: writeFixture(scratch, 'extra-records', bytes), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.equal(result.errors.filter((e) => e.code === 'ZIP-SIZE-LIMIT' && e.path !== null).length, 100);
});

// The phase-2 review of the remote route, round 5, 2026-11-14, R5-F3: checkEntryName counted a run of marks on the name as
// written and pathKey with its default-ignorable code points dropped, so A, 30 marks, a zero-width space, one more mark and
// .md was admitted, and keyed as written - its own upper case a name of its own - and a pair of such names one letter case
// apart validated PASS with building authorized and was one file on NTFS. The reader counts a run as the key does now, so
// a package's names keep the keys they had (ADR-0215, amended).
test('a run of marks split by a default-ignorable code point is one run to the reader as to the key (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F3)', () => {
  const NL = String.fromCharCode(10);
  const cp = (...points) => String.fromCodePoint(...points);
  // The verifier's seven: two marks; a zero-width space, a non-joiner, a word joiner, a soft hyphen, a byte-order mark.
  const variants = [[0x301, 0x200b, 30, 1], [0x300, 0x200b, 30, 1], [0x301, 0x200c, 30, 1], [0x301, 0x2060, 30, 1], [0x301, 0xad, 30, 1], [0x301, 0xfeff, 30, 1], [0x301, 0x200b, 16, 16]];
  for (const [mark, splitter, before, after] of variants) {
    const run = `${cp(mark).repeat(before)}${cp(splitter)}${cp(mark).repeat(after)}`;
    const pair = ['A', 'a'].map((letter) => ({ name: `project/docs/${letter}${run}.md`, data: text(`${letter}${NL}`) }));
    for (const { name } of pair) assert.equal(checkEntryName(name).kind, 'a name holding a long run of combining marks', JSON.stringify(name));
    const result = validateArtifact({ file: writeFixture(scratch, `split-run-${mark}-${splitter}-${before}`, seal([...copyPayload(approved.payload), ...pair], clone(approved.manifest))), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${mark} ${splitter}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.equal(result.buildAuthorized, false);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && /a run of more than 30 combining marks/.test(e.message)), JSON.stringify(result.errors.slice(0, 2)));
  }
  // An unsplit run of 30 is admitted, and the key joins it with its upper case.
  const thirty = cp(0x301).repeat(30);
  assert.equal(checkEntryName(`project/docs/A${thirty}.md`).ok, true);
  assert.equal(pathKey(`project/docs/A${thirty}.md`), pathKey(`project/docs/a${thirty}.md`));
});

// The phase-2 review of the remote route, round 5, 2026-11-14, R5-F4: a name past ASCII not flagged UTF-8 and a Unicode
// Path field naming another file were refusals of one kind, so 101 such names hid a field naming project/.git/config, and
// 101 harmless fields hid it as well: what the field named was judged by nothing but its refusal, the hundred-and-second.
// Each road is a kind of its own now, and the names a field gives are judged as an extractor writes them, as a name is as
// Windows writes it (ADR-0263, amended): the .git, GATE_OFF or second brief it names is a problem of that kind, listed
// however many refusals come before it.
test('a hundred refusals of names an extractor writes otherwise hide no Unicode Path field naming a .git, GATE_OFF or a second brief (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F4)', () => {
  const NL = String.fromCharCode(10);
  const padded = (i) => String(i).padStart(3, '0');
  const unflagged = Array.from({ length: 101 }, (_, i) => {
    const raw = Buffer.concat([Buffer.from('project/docs/caf', 'utf8'), Buffer.from([0xe9]), Buffer.from(`-${padded(i)}.md`, 'utf8')]);
    return { name: raw.toString('utf8'), nameBytes: raw, utf8Flag: false, data: text(`a${NL}`) };
  });
  const harmless = Array.from({ length: 101 }, (_, i) => {
    const name = `project/docs/h${padded(i)}.md`;
    return { name, data: text(`a${NL}`), centralExtra: unicodePathField(name, `project/docs/other-${padded(i)}.md`) };
  });
  const dangers = [
    ['project/.git/config', /^project[/]docs[/]zz-note[.]md, whose Unicode Path extra field names project[/][.]git[/]config, carries a [.]git segment/],
    ['project/research/GATE_OFF', /^project[/]docs[/]zz-note[.]md, whose Unicode Path extra field names project[/]research[/]GATE_OFF, must never be packaged/],
    ['project/research/BRIEF.md', /^project[/]docs[/]zz-note[.]md, whose Unicode Path extra field names project[/]research[/]BRIEF[.]md, is project[/]research[/]BRIEF[.]md to an extractor that reads the field/],
    ['project/.git./config', /names project[/][.]git[.][/]config, which Windows writes as project[/][.]git[/]config, carries a [.]git segment/],
  ];
  for (const [decoys, these] of [['101 unflagged names', unflagged], ['101 harmless fields', harmless]]) {
    for (const [target, says] of dangers) {
      const danger = { name: 'project/docs/zz-note.md', data: text(`[core]${NL}`), centralExtra: unicodePathField('project/docs/zz-note.md', target) };
      const sealed = seal([...copyPayload(approved.payload), ...these, danger], clone(approved.manifest));
      const result = validateArtifact({ file: writeFixture(scratch, `field-target-${decoys}-${target}`.replace(/[^A-Za-z0-9]+/g, '-'), sealed), tempRoot: scratch });
      assert.equal(result.status, 'FAIL', `${target} behind ${decoys}`);
      assert.equal(result.buildAuthorized, false);
      assert.ok(result.errors.some((e) => e.path === danger.name && says.test(e.message)), `${target} behind ${decoys}: ${result.errors.at(-1)?.message}`);
    }
  }
  // The two roads are two kinds: behind both hundreds, each closes a list of its own.
  const both = validateArtifact({ file: writeFixture(scratch, 'field-target-both-roads', seal([...copyPayload(approved.payload), ...unflagged, ...harmless], clone(approved.manifest))), tempRoot: scratch });
  const closing = both.errors.filter((e) => e.code === 'ZIP-PATH' && e.path === null).map((e) => e.message);
  assert.deepEqual(closing, [artifactZip.ENCODING_KIND, artifactZip.UNICODE_PATH_KIND].map((kind) => `1 more ZIP-PATH problem (${kind}) was found and is not listed: a validation lists the first 100 problems of each kind`));
});

// The phase-2 review of the remote route, round 5, 2026-11-14, R5-F5: U+FF9E and U+FF9F are not marks, so the long-run bound
// did not count them, but each decomposes to a mark of class 8: a segment of (U+0316 U+FF9E) x 512 passed the bound and
// became a run of 1,024 marks to put in order, and a recorded name of many such segments folded about a second a megabyte.
// They are counted with the marks now, in the key and in the reader (ADR-0215, amended). Counted, not timed: no run of more
// than 30 of them and the marks reaches normalize, and an entry name holding one is refused.
test('U+FF9E and U+FF9F count toward the long run of marks, in the key and in the reader (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F5)', () => {
  const NL = String.fromCharCode(10);
  const cp = (...points) => String.fromCodePoint(...points);
  const runs = new RegExp(String.raw`[\p{M}${cp(0xff9e, 0xff9f)}]+`, 'gu');
  const longestRun = (value) => Math.max(0, ...[...String(value).matchAll(runs)].map((m) => [...m[0]].length));
  const counted = (fn) => {
    const normalize = String.prototype.normalize;
    let longest = 0;
    String.prototype.normalize = function counting(...args) {
      longest = Math.max(longest, longestRun(this));
      // Stopped here, so the old fold fails in a moment rather than after the whole name.
      if (longest > 30) throw new Error(`normalize was handed a run of ${longest} marks, U+FF9E and U+FF9F among them`);
      return normalize.apply(this, args);
    };
    try { fn(); } finally { String.prototype.normalize = normalize; }
    return longest;
  };
  const bomb = cp(0x316, 0xff9e).repeat(512);
  assert.ok(counted(() => pathKey(`project/research/raw/${Array(100).fill(bomb).join('/')}.md`)) <= 30);
  const ledger = [1, 2].map((seq) => JSON.stringify({ seq, op: 'fetch', raw: `research/raw/${seq}/${Array(50).fill(bomb).join('/')}/x.md` })).join(NL);
  assert.ok(counted(() => ledgerNamesSpelledAnotherWay(ledger, ['project/research/EVIDENCE.md'])) <= 30);
  // The reader: 15 pairs are a run of 30, admitted; 16 are past the bound.
  assert.equal(checkEntryName(`project/docs/a${cp(0x316, 0xff9e).repeat(15)}.md`).ok, true);
  assert.equal(checkEntryName(`project/docs/a${cp(0x316, 0xff9e).repeat(16)}.md`).kind, 'a name holding a long run of combining marks');
  assert.equal(checkEntryName(`project/docs/a${cp(0xff9f).repeat(31)}.md`).kind, 'a name holding a long run of combining marks');
});

// The phase-2 review of the tests and harness, round 3, 2026-11-14, finding 1: CONIN$ and CONOUT$ are device names in
// Microsoft's documentation ("RtlIsDosDeviceName_U function"), and the kit's writer lacked them; its fix added them to the
// writer's set and left the ZIP entry rule a set of its own, which still lacked them, though the finding said to mirror it,
// so an entry project/docs/CONOUT$ validated. The rule takes the writer's set now: one set for both (ADR-0197, amended).
test("a ZIP entry named for a Windows device is refused by the one set the kit's writer refuses, CONIN$ and CONOUT$ among them (the phase-2 review of the tests and harness, round 3, 2026-11-14, finding 1)", async () => {
  for (const name of ['project/docs/CONIN$', 'project/docs/CONOUT$', 'project/docs/conout$.md', 'project/CoNiN$/a.md', 'project/docs/CONOUT$ .txt']) {
    assert.equal(checkEntryName(name).kind, 'a name of a Windows device', name);
  }
  for (const name of ['project/docs/CONIN', 'project/docs/conout$x', 'project/docs/CONIN$$', 'project/docs/xCONOUT$']) {
    assert.equal(checkEntryName(name).ok, true, `${name}: ${checkEntryName(name).detail}`);
  }
  // One set: a segment is the reader's device name exactly where it is the writer's.
  const { WINDOWS_DEVICE_NAME } = await import('../lib/core.mjs');
  assert.ok(WINDOWS_DEVICE_NAME instanceof RegExp, 'core.mjs exports the device set');
  for (const segment of ['CON', 'nul.txt', 'COM0', `LPT${String.fromCodePoint(0xb9)}`, 'CONIN$', 'conout$.log', 'CONIN', 'console.md', 'COM10', 'aux.json']) {
    assert.equal(checkEntryName(`project/docs/${segment}`).kind === 'a name of a Windows device', WINDOWS_DEVICE_NAME.test(segment), segment);
  }
});

/** Unicode Path fields on an entry named `header`, one naming each of `names`. */
const unicodePathFields = (header, names) => Buffer.concat(names.map((named) => unicodePathField(header, named)));

/** A ZIP whose every directory record names the first entry's local header, as the round-6 review's ZIP had them. */
function sharingFirstLocalHeader(bytes) {
  const out = Buffer.from(bytes);
  const end = out.length - 22;
  let at = out.readUInt32LE(end + 16);
  for (let i = 0; i < out.readUInt16LE(end + 10); i += 1) {
    out.writeUInt32LE(0, at + 42);
    at += 46 + out.readUInt16LE(at + 28) + out.readUInt16LE(at + 30) + out.readUInt16LE(at + 32);
  }
  return out;
}

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F1: the names a Unicode Path field gives were gathered
// under the entry's name, and each copy of a name was judged again with all of them, so N directory records of one name
// sharing a local header of 64 fields cost about 64*N*N readings - 800 held the validator 156 s - and N records of one name
// whose fields each named 64 other files made a list of 64*N*N readings, which ran a 48 MB heap out at 150 (the review's
// verifier). Each name is judged once now, however many entries carry it, and each name a field gives once (ADR-0271,
// amended). Counted first - a copy of a name adds one fold, its entry's own, never its fields' readings again (the parent's
// copy added 325), and a local header many records name is decoded once (found while fixing this) - then timed against
// itself (withinCost): N records of one name cost what N records of N names cost, in the reviewer's shape and the
// verifier's.
test('a package\'s names are judged once however many entries repeat them, and what their Unicode Path fields name once, so a name repeated N times costs what N names cost (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F1)', () => {
  const others = (record) => Array.from({ length: 64 }, (_, j) => `project/docs/r${String(record).padStart(4, '0')}-f${String(j).padStart(2, '0')}.md`);
  const named = (i) => `project/e${String(i).padStart(4, '0')}.md`;
  const shapes = {
    // The reviewer's: every record names one local header of 64 fields.
    'sharing a local header': (n, one) => sharingFirstLocalHeader(rawZip(Array.from({ length: n }, (_, i) => {
      const name = one ? 'project/a.md' : named(i);
      return { name, data: text(''), ...(i === 0 ? { localExtra: unicodePathFields(name, others(0)) } : {}) };
    }))),
    // The verifier's heap shape: each directory record's 64 fields name 64 files of its own.
    'naming 64 files of its own in each record': (n, one) => rawZip(Array.from({ length: n }, (_, i) => {
      const name = one ? 'project/a.md' : named(i);
      return { name, data: text(''), centralExtra: unicodePathFields(name, others(i)) };
    })),
  };
  let written = 0;
  const validated = (bytes) => {
    const result = validateArtifact({ file: writeFixture(scratch, `r6-f1-${written += 1}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', JSON.stringify(result.errors.slice(0, 2)));
    return result;
  };
  const counting = (target, method, fn) => {
    const original = target[method];
    let calls = 0;
    target[method] = function counted(...args) { calls += 1; return original.apply(this, args); };
    try { fn(); } finally { target[method] = original; }
    return calls;
  };
  // A copy of a name adds what its entry's own checks fold - one fold, measured - and none of its fields' readings again.
  const share = shapes['sharing a local header'];
  const folds = (n) => {
    const bytes = share(n, true);
    return counting(String.prototype, 'normalize', () => validated(bytes));
  };
  const perCopy = (folds(100) - folds(50)) / 50;
  assert.ok(perCopy <= 8, `each copy of a name made the validation fold ${perCopy.toFixed(1)} more names: its fields were judged again with it`);
  // And the local header 200 records name is decoded once: 200 names in the directory, the header's 64 fields once.
  const bytes = share(200, true);
  const decoded = counting(Buffer.prototype, 'toString', () => openZip(bytes));
  assert.ok(decoded <= 200 + 64 + 8, `openZip decoded ${decoded} names for 200 records naming one header of 64 fields`);
  // Timed against itself: N records of one name against N records of N names, which the judging never repeated.
  for (const [label, make] of Object.entries(shapes)) {
    const n = label === 'sharing a local header' ? 80 : 40;
    const heavy = writeFixture(scratch, `r6-f1-one-${n}-${label.replace(/[^a-z0-9]+/g, '-')}`, make(n, true));
    const light = writeFixture(scratch, `r6-f1-many-${n}-${label.replace(/[^a-z0-9]+/g, '-')}`, make(n, false));
    const { over, result } = withinCost(() => validateArtifact({ file: heavy, tempRoot: scratch }), () => validateArtifact({ file: light, tempRoot: scratch }), {
      say: (ratio, lightMs, heavyMs) => `${label}: ${n} records of one name took ${ratio}x as long as ${n} records of ${n} names (${lightMs} ms -> ${heavyMs} ms)`,
    });
    assert.equal(over, null, over);
    assert.equal(result.status, 'FAIL', label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-PATH' && e.path === 'project/a.md'), `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
  }
});

// R6-F1's bound, above: no more names are judged than a package within the reader's limits holds - as many names fields
// give as it may hold entries, and of names longer than an entry name may be as many characters as those entries' names
// may hold - and one problem says how many were not; a name it judges, it names as before (ADR-0271, amended). Driven with
// small limits, as the reader's own refusals are.
test('a validation judges as many names as a package within the limits holds, and one problem says how many more it did not judge (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F1)', () => {
  const others = (record, count) => Array.from({ length: count }, (_, j) => `project/docs/r${record}-f${String(j).padStart(2, '0')}.md`);
  const name = 'project/a.md';
  // Three records of one name naming 64 files each, the first record's first field project/.git/config: 192 names fields
  // give, of which 64 are judged where a package may hold 64 entries.
  const records = [0, 1, 2].map((i) => ({ name, data: text(''), centralExtra: unicodePathFields(name, i === 0 ? ['project/.git/config', ...others(i, 63)] : others(i, 64)) }));
  const result = validateArtifact({ file: writeFixture(scratch, 'r6-f1-bound', rawZip(records)), tempRoot: scratch, limits: { ...ZIP_LIMITS, maxEntries: 64 } });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => e.path === name && /whose Unicode Path extra field names project[/][.]git[/]config, carries a [.]git segment/.test(e.message)), JSON.stringify(result.errors.map((e) => e.message.slice(0, 90))));
  const unjudged = result.errors.filter((e) => e.code === 'ZIP-PATH' && /not judged as names are/.test(e.message));
  assert.equal(unjudged.length, 1, JSON.stringify(result.errors.map((e) => e.message.slice(0, 90))));
  assert.match(unjudged[0].message, /^128 more names /);
  assert.equal(unjudged[0].remedy, 'this package is not safe to extract; regenerate it from the original corpus');
  // Names longer than an entry name may be: as many characters as two entries' names may hold, 2,048 - one of three
  // fields of 1,130 characters is judged, whole, and names the GATE_OFF folder it makes.
  const long = (stem) => `project/research/${stem}/${'aaaaaaaaaa/'.repeat(100)}x.md`;
  const fields = unicodePathFields(name, [long('GATE_OFF'), long('b'), long('c')]);
  assert.ok(long('GATE_OFF').length > ZIP_LIMITS.maxNameLength);
  const longResult = validateArtifact({ file: writeFixture(scratch, 'r6-f1-bound-long', rawZip([{ name, data: text(''), centralExtra: fields }])), tempRoot: scratch, limits: { ...ZIP_LIMITS, maxEntries: 2 } });
  assert.equal(longResult.status, 'FAIL');
  assert.ok(longResult.errors.some((e) => e.path === name && /makes a folder project[/]research[/]GATE_OFF, and project[/]research[/]GATE_OFF must never be packaged/.test(e.message)), JSON.stringify(longResult.errors.map((e) => e.message.slice(0, 90))));
  assert.ok(longResult.errors.some((e) => e.code === 'ZIP-PATH' && /^2 more names .* not judged as names are/.test(e.message)), JSON.stringify(longResult.errors.map((e) => e.message.slice(0, 90))));
  // A package whose names the reader admits reaches neither bound.
  const plain = validateArtifact({ file: writeFixture(scratch, 'r6-f1-bound-approved', seal(copyPayload(approved.payload), clone(approved.manifest))), tempRoot: scratch });
  assert.equal(plain.status, 'PASS', JSON.stringify(plain.errors.slice(0, 2)));
});

/** The local header's offset of the entry `name`, read from the directory of `bytes`, a ZIP rawZip wrote. */
function localOffsetOf(bytes, name) {
  const end = bytes.length - 22;
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i += 1) {
    const length = bytes.readUInt16LE(at + 28);
    if (bytes.toString('utf8', at + 46, at + 46 + length) === name) return bytes.readUInt32LE(at + 42);
    at += 46 + length + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  throw new Error(`no entry ${name}`);
}

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F2: an extra block over the record limit drew its
// refusal and ended the entry's judging, so what the reader had named before it had the limit was named nowhere: a
// Unicode Path field naming project/.git/config read before the limit, in either header; a local header naming
// project/.git/config under another directory name; a second brief (the review's three packages - Python's zipfile,
// UnZip and libarchive write the field's name, tar.exe the local one). The limit's refusal is one more refusal now
// (ADR-0263, amended).
test('an extra block over the record limit is one more refusal: a field read before the limit, a local header naming another file and a second brief are still named (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F2)', () => {
  const NL = String.fromCharCode(10);
  const empty = (count) => Buffer.alloc(4 * count);   // records of id 0 and size 0
  const withEntries = (...entries) => seal([...copyPayload(approved.payload), ...entries], clone(approved.manifest));
  const validated = (label, bytes) => {
    const result = validateArtifact({ file: writeFixture(scratch, `r6-f2-${label}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-SIZE-LIMIT' && e.path !== null), `${label}: the block over the limit is not refused`);
    return result;
  };
  const listing = (result) => JSON.stringify(result.errors.map((e) => e.message.slice(0, 100)));
  const note = 'project/docs/zz-note.md';
  for (const where of ['centralExtra', 'localExtra']) {
    const result = validated(`field-${where}`, withEntries({ name: note, data: text(`[core]${NL}`), [where]: Buffer.concat([unicodePathField(note, 'project/.git/config'), empty(64)]) }));
    assert.ok(result.errors.some((e) => e.path === note && /whose Unicode Path extra field names project[/][.]git[/]config, carries a [.]git segment/.test(e.message)), `${where}: ${listing(result)}`);
  }
  const listed = 'project/docs/zz.txt';
  const local = withEntries({ name: listed, data: text('x'), localExtra: empty(65) });
  Buffer.from('project/.git/config', 'utf8').copy(local, localOffsetOf(local, listed) + 30);
  const renamed = validated('local-name', local);
  assert.ok(renamed.errors.some((e) => e.path === listed && e.message.includes('its local header disagrees with the central directory on the name ("project/.git/config" there)')), listing(renamed));
  const second = validated('second-brief', withEntries({ name: 'project/research/BRIEF.md', data: text(`a second brief${NL}`), centralExtra: empty(65) }));
  assert.ok(second.errors.some((e) => e.code === 'ZIP-DUPLICATE' && e.path === 'project/research/BRIEF.md'), listing(second));
});

// Found 2026-11-15 while fixing R6-F2, above: the refusals of an entry's two extra blocks were compared by their names
// joined with "/", so a directory record whose fields named project/research and GATE_OFF made the same refusal as a local
// header whose field named project/research/GATE_OFF - the name libarchive's tar writes - and that name was judged
// nowhere. The two lists are compared as lists.
test('a local header whose Unicode Path field names in one name what the directory record names in two is judged as its own (found while fixing the phase-2 review of the remote route, round 6, 2026-11-15, R6-F2)', () => {
  const name = 'project/docs/zz-note.md';
  const entry = { name, data: text('x'), centralExtra: unicodePathFields(name, ['project/research', 'GATE_OFF']), localExtra: unicodePathField(name, 'project/research/GATE_OFF') };
  const result = validateArtifact({ file: writeFixture(scratch, 'r6-f2-joined', seal([...copyPayload(approved.payload), entry], clone(approved.manifest))), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.ok(result.errors.some((e) => e.path === name && /whose Unicode Path extra field names project[/]research[/]GATE_OFF, must never be packaged/.test(e.message)), JSON.stringify(result.errors.map((e) => e.message.slice(0, 100))));
});

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F3: the device refusal said Microsoft's documentation
// gives CONIN$ and CONOUT$ with an extension to a device, and the kit's writer said so too: it does not - "RtlIsDosDeviceName_U
// function" lists each name alone, a colon after it ignored, and "Naming Files, Paths, and Namespaces" gives an extension
// to CON, PRN, AUX, NUL, COM1 to COM9 and LPT1 to LPT9 alone - and Windows 11 makes CONIN$.md, conout$.md, COM0.md and
// LPT0.md files (the review's run, and one on this Windows 11, 2026-11-26). Both claim the documentation now, and call
// the rest a precaution (ADR-0197, amended again).
test("the device refusals claim of Microsoft's documentation what it says, and call CONIN$, CONOUT$, COM0 and LPT0 with an extension a precaution (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F3)", () => {
  const reader = checkEntryName('project/docs/conout$.md').detail;
  assert.equal(reader, `entry "project/docs/conout$.md" is named for a Windows device ("conout$.md"): Microsoft's documentation gives CON, PRN, AUX, NUL, CONIN$, CONOUT$, and COM or LPT with a digit, to a device, and each of them but CONIN$, CONOUT$, COM0 and LPT0 with an extension too, so an extractor on Windows may write to the device and not a file; the kit refuses those four with an extension, and each of them with spaces before its extension, as a precaution`);
  let refused = null;
  try { writeBytes(path.join(tempDir('fp-device-words-'), 'conout$.md'), 'x', 'utf8', { platform: 'win32' }); } catch (err) { refused = err; }
  assert.equal(refused?.code, 'WINDOWS_DEVICE_NAME', 'the writer wrote conout$.md');
  const writer = writeFailure(refused, '/elsewhere');
  assert.ok(writer.includes("Microsoft's documentation - CON, PRN, AUX, NUL, CONIN$, CONOUT$, or COM or LPT with a digit, alone or with a colon after it, and each of them but CONIN$, CONOUT$, COM0 and LPT0 with an extension too - and the kit writes none of them, nor, as a precaution, those four with an extension"), writer);
  for (const said of [reader, writer]) assert.ok(!/CONOUT[$], or COM or LPT with a digit - alone or with an extension/.test(said), said);
});

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F4: a name was judged as Windows writes it but not as
// extractors end it at a NUL or split it at a backslash, so behind 101 harmless Unicode Path fields a field naming
// project/research/GATE_OFF, a NUL and .md, or project, a backslash, .git, a backslash and config - which Python's zipfile,
// Windows' tar.exe and UnZip write as GATE_OFF and project/.git/config - was named nowhere, nor a 102nd header name holding
// a backslash or a NUL; and a field's name longer than an entry name may be was left out of the judging, named by the
// refusal only when it was its block's first (the review's runs). Each name is read to its first NUL and with a backslash
// for a separator too, and a long name is judged whole (ADR-0263 and ADR-0271, amended).
test('a name is judged as extractors end it at a NUL and split it at a backslash, and a long name a field gives is judged whole, however many refusals come before it (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F4)', () => {
  const NL = String.fromCharCode(10);
  const NUL = String.fromCharCode(0);
  const BS = String.fromCharCode(92);
  const padded = (i) => String(i).padStart(3, '0');
  const listing = (result) => JSON.stringify(result.errors.map((e) => e.message.slice(0, 100)));
  const harmless = Array.from({ length: 101 }, (_, i) => {
    const name = `project/docs/h${padded(i)}.md`;
    return { name, data: text(`a${NL}`), centralExtra: unicodePathField(name, `project/docs/other-${padded(i)}.md`) };
  });
  const note = 'project/docs/zz-note.md';
  const fields = {
    'GATE_OFF ended at a NUL': [[`project/research/GATE_OFF${NUL}.md`], /which Windows writes as project[/]research[/]GATE_OFF, must never be packaged/],
    '.git split at backslashes': [[['project', '.git', 'config'].join(BS)], /which Windows writes as project[/][.]git[/]config, carries a [.]git segment/],
    'a second brief split at backslashes': [[['project', 'research', 'BRIEF.md'].join(BS)], /which Windows writes as project[/]research[/]BRIEF[.]md, is project[/]research[/]BRIEF[.]md to an extractor that reads the field/],
    'a GATE_OFF folder past 1,024 characters, the second field': [['project/docs/other.md', `project/research/GATE_OFF/${'aaaaaaaaaa/'.repeat(100)}x.md`], /makes a folder project[/]research[/]GATE_OFF, and project[/]research[/]GATE_OFF must never be packaged/],
  };
  for (const [label, [targets, says]] of Object.entries(fields)) {
    const danger = { name: note, data: text(`[core]${NL}`), centralExtra: unicodePathFields(note, targets) };
    const result = validateArtifact({ file: writeFixture(scratch, `r6-f4-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, seal([...copyPayload(approved.payload), ...harmless, danger], clone(approved.manifest))), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.path === note && says.test(e.message)), `${label}: ${listing(result)}`);
  }
  // A header name, behind 101 of its own rule.
  const headers = {
    backslash: [(i) => `project/docs/b${padded(i)}${BS}x.md`, ['project', 'research', 'GATE_OFF'].join(BS)],
    NUL: [(i) => `project/docs/n${padded(i)}${NUL}.md`, `project/research/GATE_OFF${NUL}.md`],
  };
  for (const [label, [decoy, danger]] of Object.entries(headers)) {
    const entries = [...Array.from({ length: 101 }, (_, i) => ({ name: decoy(i), data: 'x' })), { name: danger, data: 'x' }];
    const result = validateArtifact({ file: writeFixture(scratch, `r6-f4-header-${label}`, rawZip(entries)), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    assert.ok(result.errors.some((e) => e.path === danger && /which Windows writes as project[/]research[/]GATE_OFF, must never be packaged/.test(e.message)), `${label}: ${listing(result)}`);
  }
});

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F5: the reader took an entry for a folder by its
// trailing slash alone, so a declared file marked as a folder - the MS-DOS directory bit, a folder's mode in the high bits,
// an xl field saying either - validated APPROVED_BRIEF with building authorized, and Windows' own tar.exe wrote the brief
// as an empty folder, exit 0, as 7-Zip does by its source (`CItem::IsDir`); Python's zipfile and UnZip wrote the file (the
// review's verifier). ADR-0271's amendment had left it uncovered; it is refused now, one more refusal, and a file as each
// writer marks one still travels (ADR-0271, amended again).
test('a file an extractor writes as a folder - marked so by its attributes or an xl field, its name ending in no slash - is refused, and a file as each writer marks one travels (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F5)', () => {
  const high = (mode, low = 0) => ((mode << 16) | low) >>> 0;
  // xl, as libarchive writes it: a bitmap of 7, then the version made by, the internal and the external attributes.
  const xl = (external, system = 3) => {
    const field = Buffer.alloc(13);
    field.writeUInt16LE(0x6c78, 0);
    field.writeUInt16LE(9, 2);
    field.writeUInt8(7, 4);
    field.writeUInt16LE((system << 8) | 20, 5);
    field.writeUInt32LE(external, 9);
    return field;
  };
  const brief = 'project/research/BRIEF.md';
  const withBrief = (shape) => seal(copyPayload(approved.payload).map((e) => (e.name === brief ? { ...e, ...shape } : e)), clone(approved.manifest));
  const validated = (label, shape) => validateArtifact({ file: writeFixture(scratch, `r6-f5-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, withBrief(shape)), tempRoot: scratch });
  const refused = {
    'the MS-DOS directory bit, made by FAT (libarchive, 7-Zip)': { host: 0, externalAttributes: 0x10 },
    'the bit beside the archive bit, made by FAT (libarchive, 7-Zip)': { host: 0, externalAttributes: 0x30 },
    'the bit, made by NTFS as 7-Zip numbers it (7-Zip)': { host: 11, externalAttributes: 0x10 },
    "a folder's mode, made by Unix (libarchive, 7-Zip)": { host: 3, externalAttributes: high(0o040755) },
    "an Amiga folder's type (7-Zip)": { host: 1, externalAttributes: high(0o4000) },
    'the bit in an xl field of the local header (libarchive)': { host: 0, localExtra: xl(0x10, 0) },
    "a folder's mode in an xl field of the directory record (libarchive)": { host: 3, externalAttributes: high(0o100644), centralExtra: xl(high(0o040755)) },
  };
  for (const [label, shape] of Object.entries(refused)) {
    const result = validated(label, shape);
    assert.equal(result.status, 'FAIL', `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-SPECIAL-ENTRY' && e.path === brief && /is named as a file and marked as a folder/.test(e.message)), `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
  }
  const travels = {
    "a file made by FAT with Windows' archive bit (7-Zip, Explorer)": { host: 0, externalAttributes: 0x20 },
    "a file made by FAT, its mode in the high bits (Python's zipfile on Windows)": { host: 0, externalAttributes: high(0o100666) },
    "a file as GitHub's artifact wrapper marks one (archiver, compress-commons)": { host: 3, externalAttributes: high(0o100644, 0x20) },
    "an Amiga file's type": { host: 1, externalAttributes: high(0o2000) },
    "a file in libarchive's xl field": { host: 3, externalAttributes: high(0o100644), localExtra: xl(high(0o100644)) },
  };
  for (const [label, shape] of Object.entries(travels)) {
    const result = validated(label, shape);
    assert.equal(result.status, 'PASS', `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.equal(result.buildAuthorized, true, label);
  }
});

// The phase-2 review of the remote route, round 6, 2026-11-15, R6-F6: Windows' own ZIP writers - Explorer's compressed
// folder and tar.exe - zip a name past ASCII in the OEM code page with bit 11 clear, so a reviewed package zipped again by
// hand on Windows is FAIL - rightly, since on that machine Windows PowerShell 5.1's .NET read the bytes as another name
// than Python's zipfile and Explorer did (the review's runs) - while ADR-0271 named only 7-Zip and an older writer among
// those such a package came from, and the refusal's remedy said only to regenerate it. The remedy names the kit's
// re-package line now (ADR-0052), and ADR-0271 names Windows' own writers. Its words were reworded by round 7, R7-F7,
// below: the command, not "README-FIRST's re-package line", which an approved package does not hold.
test("a name past ASCII that Windows' own writers zip in the OEM code page is refused, with a remedy that names the kit's re-package line (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F6)", () => {
  const raw = Buffer.concat([Buffer.from('project/docs/caf', 'utf8'), Buffer.from([0x82]), Buffer.from('-notes.md', 'utf8')]);
  const rezipped = seal([...copyPayload(approved.payload), { name: raw.toString('utf8'), nameBytes: raw, utf8Flag: false, data: text('A note.') }], clone(approved.manifest));
  const result = validateArtifact({ file: writeFixture(scratch, 'r6-f6-rezipped', rezipped), tempRoot: scratch });
  assert.equal(result.status, 'FAIL');
  assert.equal(result.buildAuthorized, false);
  const refusal = result.errors.find((e) => e.code === 'ZIP-PATH' && /no UTF-8 flag [(]bit 11[)]/.test(e.message));
  assert.ok(refusal, JSON.stringify(result.errors.slice(0, 2)));
  assert.match(refusal.remedy, /Explorer's compressed folder and Windows' tar[.]exe/);
  assert.match(refusal.remedy, /package the project again with the kit instead, which flags such a name UTF-8: artifact[.]mjs create --root project --output reviewed[.]zip/);
  const folder = path.join(KIT_ROOT, '..', 'docs', 'adr');
  const record = fs.readFileSync(path.join(folder, fs.readdirSync(folder).find((name) => name.startsWith('0271-'))), 'utf8');
  for (const writer of ['Compressed (zipped) folder', 'tar.exe -a']) assert.ok(record.includes(writer), `ADR-0271 does not name ${writer} among the writers whose re-zip it refuses`);
});

/**
 * `bytes`, a ZIP `rawZip` or `seal` wrote, with `hidden` - entries as `rawZip` takes them - after its own: their local
 * headers after its local headers, their directory records after its records. The end record keeps its count, in both
 * of its fields, unless `total` or `disk` says otherwise, and its size covers the added records, so a reader that reads
 * as many records as the count reads none of them; with `between`, its size is the package's own records' alone, so the
 * added records sit between the directory and the end record.
 */
function withRecordsPastTheCount(bytes, hidden, { total = null, disk = null, between = false } = {}) {
  const end = bytes.length - 22;
  const count = bytes.readUInt16LE(end + 10);
  const offset = bytes.readUInt32LE(end + 16);
  const more = rawZip(hidden);
  const moreEnd = more.length - 22;
  const moreOffset = more.readUInt32LE(moreEnd + 16);
  const records = Buffer.from(more.subarray(moreOffset, moreEnd));
  // Each added record names its local header where it sits now, after the package's own.
  for (let at = 0; at < records.length; at += 46 + records.readUInt16LE(at + 28) + records.readUInt16LE(at + 30) + records.readUInt16LE(at + 32)) {
    records.writeUInt32LE(records.readUInt32LE(at + 42) + offset, at + 42);
  }
  const record = Buffer.from(bytes.subarray(end));
  record.writeUInt16LE(disk ?? total ?? count, 8);
  record.writeUInt16LE(total ?? count, 10);
  record.writeUInt32LE(end - offset + (between ? 0 : records.length), 12);
  record.writeUInt32LE(offset + moreOffset, 16);
  return Buffer.concat([bytes.subarray(0, offset), more.subarray(0, moreOffset), bytes.subarray(offset, end), records, record]);
}

/** `bytes`, a ZIP `rawZip` or `seal` wrote, with `comment` the comment of its last directory record. */
function withLastRecordComment(bytes, comment) {
  const end = bytes.length - 22;
  let last = bytes.readUInt32LE(end + 16);
  for (let at = last; at < end; at += 46 + bytes.readUInt16LE(at + 28) + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)) last = at;
  const out = Buffer.concat([bytes.subarray(0, end), comment, bytes.subarray(end)]);
  out.writeUInt16LE(out.readUInt16LE(last + 32) + comment.length, last + 32);
  out.writeUInt32LE(out.readUInt32LE(end + comment.length + 12) + comment.length, end + comment.length + 12);
  return out;
}

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F1: the reader read as many directory records as the
// end record counted and no more, so a record past the count - the directory's size covering it - was judged by no check
// here: an approved package hiding a GATE_OFF, a second brief or a .git so validated APPROVED_BRIEF with building
// authorized, and Python's zipfile, Windows' tar.exe and UnZip each wrote the hidden file (the review's runs, and one
// 2026-11-27). The directory is walked now as they walk it, from its offset to the end record, every record an entry
// judged as any is, and a count that is not the records' is refused; so is a directory that does not end where the end
// record begins - Python's zipfile and libarchive read the bytes before the end record, and UnZip read the records at
// the offset and the hidden one after them and wrote its GATE_OFF (run 2026-11-27) - and a ZIP64 end locator before the
// end record, by which Python's zipfile and libarchive read another directory (ADR-0289).
test("a directory record past the end record's count is read and judged, the count is refused, and the directory is read where every extractor reads it (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F1)", () => {
  const NL = String.fromCharCode(10);
  const sealed = seal(copyPayload(approved.payload), clone(approved.manifest));
  const count = sealed.readUInt16LE(sealed.length - 22 + 10);
  const listing = (result) => JSON.stringify(result.errors.map((e) => `${e.code} ${e.message.slice(0, 90)}`));
  const validated = (label, bytes) => {
    const result = validateArtifact({ file: writeFixture(scratch, `r7-f1-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', `${label}: ${listing(result)}`);
    assert.equal(result.buildAuthorized, false, label);
    return result;
  };
  const gateOff = { name: 'project/research/GATE_OFF', data: text(`off${NL}`) };
  const gitConfig = { name: 'project/.git/config', data: text(`[core]${NL}`) };
  const hidden = {
    'a GATE_OFF': [[gateOff], (e) => e.code === 'FILE-UNDECLARED' && e.path === gateOff.name],
    'a second brief': [[{ name: 'project/research/BRIEF.md', data: text(`# planted${NL}`) }], (e) => e.code === 'ZIP-DUPLICATE' && e.path === 'project/research/BRIEF.md'],
    'a .git': [[gitConfig], (e) => e.code === 'FILE-UNDECLARED' && e.path === gitConfig.name],
    'two, the second past the first': [[gateOff, gitConfig], (e) => e.code === 'FILE-UNDECLARED' && e.path === gitConfig.name],
  };
  for (const [label, [entries, named]] of Object.entries(hidden)) {
    const bytes = withRecordsPastTheCount(sealed, entries);
    for (const { name } of entries) assert.ok(openZip(bytes).names.includes(name), `${label}: the reader did not read ${name}`);
    const result = validated(label, bytes);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-READ' && e.message.startsWith(`the central directory holds ${count + entries.length} records and the end record counts ${count}:`)), `${label}: ${listing(result)}`);
    assert.ok(result.errors.some(named), `${label}: the hidden entry is not named: ${listing(result)}`);
  }
  // A count over the records, and the end record's two counts apart - libarchive reads such an archive by its local
  // headers alone - are refused too.
  const over = validated('count over the records', withRecordsPastTheCount(sealed, [], { total: count + 1 }));
  assert.ok(over.errors.some((e) => e.code === 'ZIP-READ' && e.message.startsWith(`the central directory holds ${count} records and the end record counts ${count + 1}:`)), listing(over));
  const disk = validated('counts apart', withRecordsPastTheCount(sealed, [], { disk: count + 1 }));
  assert.ok(disk.errors.some((e) => e.code === 'ZIP-READ' && e.message.startsWith(`the central directory holds ${count} records and the end record counts ${count} in all and ${count + 1} on this disk`)), listing(disk));
  const between = validated('records between the directory and the end record', withRecordsPastTheCount(sealed, [gateOff], { between: true }));
  assert.ok(between.errors.some((e) => e.code === 'ZIP-READ' && /does not end where the end record begins/.test(e.message)), listing(between));
  // A ZIP64 end locator in the 20 bytes before the end record, the last record's comment; a comment of 20 other bytes
  // travels.
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeUInt32LE(1, 16);
  const zip64 = validated('a ZIP64 locator', withLastRecordComment(sealed, locator));
  assert.ok(zip64.errors.some((e) => e.code === 'ZIP-READ' && /uses ZIP64/.test(e.message)), listing(zip64));
  for (const [label, bytes] of [['the package', sealed], ['a comment of 20 bytes', withLastRecordComment(sealed, Buffer.alloc(20, 0x41))]]) {
    const result = validateArtifact({ file: writeFixture(scratch, `r7-f1-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'PASS', `${label}: ${listing(result)}`);
  }
});

/**
 * `bytes`, a ZIP `seal` wrote, with the local header of `entry` - an entry as `rawZip` takes it, or none - after its own
 * local headers and no directory record naming it, its end record numbering its own disk `disk` and the directory's
 * `directoryDisk`, and `comment` after the end record, its comment.
 */
function withLocalHeaderNoRecordNames(bytes, entry, { disk = 0, directoryDisk = 0, comment = Buffer.alloc(0) } = {}) {
  const end = bytes.length - 22;
  const offset = bytes.readUInt32LE(end + 16);
  const more = entry ? rawZip([entry]) : null;
  const local = more ? more.subarray(0, more.readUInt32LE(more.length - 22 + 16)) : Buffer.alloc(0);
  const record = Buffer.from(bytes.subarray(end));
  record.writeUInt16LE(disk, 4);
  record.writeUInt16LE(directoryDisk, 6);
  record.writeUInt32LE(offset + local.length, 16);
  record.writeUInt16LE(comment.length, 20);
  return Buffer.concat([bytes.subarray(0, offset), local, bytes.subarray(offset, end), record, comment]);
}

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F1, and a road beside it found while fixing it:
// libarchive - Windows' tar.exe among its builds - takes an end record only where it names disk 0 in both its fields and
// begins fewer than 16,384 bytes before the file's end, and reads any other archive by its local headers alone, writing
// a local header no directory record names. An approved package with such a header naming GATE_OFF after its own, its
// end record naming disk 1 in either field or followed by a comment of 16,362 bytes, validated APPROVED_BRIEF with
// building authorized while tar.exe wrote the GATE_OFF; with a comment of 16,361 bytes tar.exe read the directory and
// wrote no GATE_OFF (runs 2026-11-27). Such an end record is refused now (ADR-0289).
test("an end record for which libarchive reads the local headers alone, naming another disk or beginning 16,384 bytes or more before the end, is refused (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F1)", () => {
  const NL = String.fromCharCode(10);
  const sealed = seal(copyPayload(approved.payload), clone(approved.manifest));
  const gateOff = { name: 'project/research/GATE_OFF', data: text(`off${NL}`) };
  const listing = (result) => JSON.stringify(result.errors.map((e) => `${e.code} ${e.message.slice(0, 90)}`));
  const validated = (label, bytes) => validateArtifact({ file: writeFixture(scratch, `r7-f1-end-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, bytes), tempRoot: scratch });
  const refused = {
    'its own disk 1': [{ disk: 1 }, "the end record names disk 1 as its own and disk 0 as the directory's, where a package is one file, disk 0:"],
    "the directory's disk 1": [{ directoryDisk: 1 }, "the end record names disk 0 as its own and disk 1 as the directory's"],
    'both disks 1': [{ disk: 1, directoryDisk: 1 }, "the end record names disk 1 as its own and disk 1 as the directory's"],
    'a comment of 16,362 bytes': [{ comment: Buffer.alloc(16362, 0x41) }, 'the end record begins 16384 bytes before the end of the file:'],
  };
  for (const [label, [shape, words]] of Object.entries(refused)) {
    const result = validated(label, withLocalHeaderNoRecordNames(sealed, gateOff, shape));
    assert.equal(result.status, 'FAIL', `${label}: ${listing(result)}`);
    assert.equal(result.buildAuthorized, false, label);
    assert.ok(result.errors.some((e) => e.code === 'ZIP-READ' && e.message.startsWith(words) && /by its local headers alone, writing a local header no directory record names/.test(e.message)), `${label}: ${listing(result)}`);
  }
  // The window's edge, the package alone: an end record 16,383 bytes before the end, which libarchive finds, travels, and
  // one 16,384 bytes before it does not.
  const edge = validated('a comment of 16,361 bytes', withLocalHeaderNoRecordNames(sealed, null, { comment: Buffer.alloc(16361, 0x41) }));
  assert.equal(edge.status, 'PASS', listing(edge));
  const past = validated('a comment of 16,362 bytes alone', withLocalHeaderNoRecordNames(sealed, null, { comment: Buffer.alloc(16362, 0x41) }));
  assert.equal(past.status, 'FAIL', listing(past));
  assert.ok(past.errors.some((e) => e.code === 'ZIP-READ' && e.message.startsWith('the end record begins 16384 bytes before the end of the file:')), listing(past));
});

/**
 * The most string keys longer than 16,383 characters that any one set or map is given while `run` runs. V8 hashes a
 * string longer than that by its length alone ("For strings longer than this limit the string length is used as the
 * hash value", `kMaxHashCalcLength`, deps/v8/src/objects/string.h, Node 24.20.0), so N distinct names of one such length
 * kept in one set cost about N*N/2 comparisons, each as long as the prefix they share.
 */
function longKeysInOneCollection(run) {
  const given = new WeakMap();
  let most = 0;
  const wrapped = [[Set.prototype, 'add'], [Map.prototype, 'set']].map(([proto, method]) => [proto, method, proto[method]]);
  for (const [proto, method, original] of wrapped) {
    proto[method] = function counted(key, ...rest) {
      if (typeof key === 'string' && key.length > 16383) {
        const count = (given.get(this) ?? 0) + 1;
        given.set(this, count);
        most = Math.max(most, count);
      }
      return original.call(this, key, ...rest);
    };
  }
  try { run(); } finally { for (const [proto, method, original] of wrapped) proto[method] = original; }
  return most;
}

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F2: the sets that counted the names past the bound
// kept each name's text, and V8 hashes a string longer than 16,383 characters by its length alone, so 5,000 local
// headers overlapping one region, each with a field naming a distinct name of 46,260 characters, held the validator 113 s
// of CPU for a ZIP of 700 KB; and the sets and maps that kept entries' names did the same for entries of long names of
// their own, 9.5 s for 1,000 of 32,620 characters (the review's reviewer and verifier). No set or map the reader or the
// validator keeps holds a long name's text now: each keeps a name longer than an entry name may be by its digest
// (`nameKey`). Pinned structurally, as the review proposed: no set or map is given more than two such keys - one name's
// readings at most - in the fields' road, the entries' and a repository's in long folders.
test("no set or map the reader or the validator keeps holds a long name's text, so distinct long names of one length cost what other names cost (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F2)", () => {
  const LENGTH = 16400;
  const long = (stem, tail) => `${stem}${'a'.repeat(LENGTH - stem.length - tail.length)}${tail}`;
  const padded = (i) => String(i).padStart(4, '0');
  const listing = (result) => JSON.stringify(result.errors.map((e) => `${e.code} ${e.message.slice(0, 80)}`));
  // Room for three such names, so most are counted past the bound and a few are judged whole.
  const limits = { ...ZIP_LIMITS, maxEntries: 50 };
  const shapes = {
    'names fields give': [rawZip(Array.from({ length: 40 }, (_, i) => {
      const name = `project/docs/e${padded(i)}.md`;
      return { name, data: text(''), centralExtra: unicodePathField(name, long('project/docs/c/', `${padded(i)}.md`)), localExtra: unicodePathField(name, long('project/docs/l/', `${padded(i)}.md`)) };
    })), (e) => e.code === 'ZIP-PATH' && /^77 more names .* not judged as names are/.test(e.message)],
    "entries' own names": [rawZip(Array.from({ length: 6 }, (_, i) => ({ name: long('project/docs/', `${padded(i)}.md`), data: text('') }))),
      (e) => e.code === 'ZIP-PATH' && /^3 more names .* not judged as names are/.test(e.message)],
    'a repository in a long folder': [rawZip(Array.from({ length: 3 }, (_, i) => {
      const name = `project/docs/r${padded(i)}.md`;
      const folder = long('project/docs/', `-${padded(i)}`);
      return { name, data: text(''), centralExtra: unicodePathFields(name, [`${folder}/HEAD`, `${folder}/objects/x`, `${folder}/refs/x`]) };
    })), (e) => e.code === 'FILE-UNDECLARED' && /which git takes for a repository/.test(e.message)],
  };
  for (const [label, [bytes, said]] of Object.entries(shapes)) {
    let result;
    const most = longKeysInOneCollection(() => {
      result = validateArtifact({ file: writeFixture(scratch, `r7-f2-${label.replace(/[^a-z]+/g, '-')}`, bytes), tempRoot: scratch, limits });
    });
    assert.equal(result.status, 'FAIL', `${label}: ${listing(result)}`);
    assert.ok(result.errors.some(said), `${label}: ${listing(result)}`);
    assert.ok(most <= 2, `${label}: one set or map was given ${most} keys longer than 16,383 characters`);
  }
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F3: each directory record naming a local header kept a
// refusal of its own that quoted the header's first Unicode Path field name whole, as JSON: a field of 0xFF and 65,525
// bytes of 0x01 - U+FFFD, then controls JSON writes as six characters each - made each detail about 393,000 two-byte
// characters, so 400 records ran a 200 MB heap out and about 3,000 the default one; and a local header whose name of
// 65,535 bytes was not its records' did the same through its "disagrees" detail (the review's verifier: 77 MB more at 100
// records). A refusal quotes at most 200 characters of a name now, and says how long it is (ADR-0263, amended).
test('a refusal quotes at most 200 characters of a name, so 300 records naming one local header hold 300 short refusals (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F3)', () => {
  const field = (bytes) => {
    const out = Buffer.alloc(9 + bytes.length);
    out.writeUInt16LE(0x7075, 0);
    out.writeUInt16LE(5 + bytes.length, 2);
    out.writeUInt8(1, 4);
    bytes.copy(out, 9);
    return out;
  };
  const wide = (length) => {
    const bytes = Buffer.alloc(length, 0x01);
    bytes[0] = 0xff;
    return bytes;
  };
  const records = (first) => sharingFirstLocalHeader(rawZip(Array.from({ length: 300 }, (_, i) => ({ name: `project/${String(i).padStart(4, '0')}`, data: text(''), ...(i === 0 ? first : {}) }))));
  const shapes = {
    'a Unicode Path field': [records({ localExtra: field(wide(65526)) }), '(the first 200 of its 65526 characters)'],
    'a local name of its own': [records({ nameBytes: wide(65535) }), '(the first 200 characters of its 65535 bytes)'],
  };
  for (const [label, [bytes, said]] of Object.entries(shapes)) {
    const { problems } = openZip(bytes);
    const total = problems.reduce((sum, p) => sum + p.detail.length, 0);
    assert.ok(total < 300 * 2000, `${label}: the reader's refusals hold ${total} characters`);
    assert.ok(problems.filter((p) => p.detail.includes(said)).length >= 299, `${label}: ${JSON.stringify(problems.slice(0, 2).map((p) => p.detail.slice(0, 120)))}`);
    const result = validateArtifact({ file: writeFixture(scratch, `r7-f3-${label.replace(/[^a-z]+/g, '-')}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    const told = result.errors.reduce((sum, e) => sum + e.message.length, 0);
    assert.ok(told < 300 * 2000, `${label}: the report's problems hold ${told} characters`);
  }
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F4: the bound charged a long name its length, and a
// name of U+FDFA folds to 18 times that, three times for each of its readings - by the never-packaged check, the segment
// check and the kit-path check - so the room of 5,120,000 characters held the validator 31 s of CPU for a ZIP of 137 KB,
// String.prototype.normalize returning 460 million characters (the review's runs). A long name is charged now what its
// folds may cost, and each reading is folded once (ADR-0271, amended). Counted, never timed: what normalize returns for
// the long names a validation judges is no more than the room the bound gives them.
test('what folding the long names a validation judges costs is within the room the bound gives them, each reading folded once (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F4)', () => {
  const FDFA = String.fromCodePoint(0xfdfa);
  const limits = { ...ZIP_LIMITS, maxEntries: 40 };
  const room = limits.maxEntries * limits.maxNameLength;
  // Six names of 1,110 characters, 20 segments of 54 U+FDFA each, two in the directory record of each of three entries:
  // each folds to 19,470 characters and is charged 19,980, the most NFKC may make of it, so two fit the room of 40,960.
  const fdfa = (i) => `project/${String(i).padStart(2, '0')}${`/${FDFA.repeat(54)}`.repeat(20)}`;
  const entries = (named) => rawZip([0, 1, 2].map((i) => {
    const name = `project/docs/e${i}.md`;
    return { name, data: text(''), centralExtra: unicodePathFields(name, [named(2 * i), named(2 * i + 1)]) };
  }));
  const folded = (label, bytes) => {
    const original = String.prototype.normalize;
    let returned = 0;
    String.prototype.normalize = function counted(...args) {
      const out = original.apply(this, args);
      returned += out.length;
      return out;
    };
    let result;
    try { result = validateArtifact({ file: writeFixture(scratch, `r7-f4-${label}`, bytes), tempRoot: scratch, limits }); } finally { String.prototype.normalize = original; }
    return { returned, result };
  };
  // The same package with fields naming short names: what the rest of the validation folds.
  const plain = folded('short', entries((i) => `project/docs/s${i}.md`));
  const heavy = folded('fdfa', entries(fdfa));
  assert.equal(heavy.result.status, 'FAIL');
  assert.ok(heavy.result.errors.some((e) => e.code === 'ZIP-PATH' && /^4 more names .* not judged as names are/.test(e.message)), JSON.stringify(heavy.result.errors.map((e) => e.message.slice(0, 80))));
  const spent = heavy.returned - plain.returned;
  assert.ok(spent <= room, `folding the two long names judged returned ${spent} characters more, past the room of ${room}`);
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F5: the refusal of a file marked as a folder said that
// 7-Zip and libarchive's tar, Windows' tar.exe among them, write an empty folder for every mark on every host, and tar.exe
// wrote the file for one made by NTFS with the MS-DOS directory bit, by Unix with the bit and a file's mode, by FAT with
// a folder's mode and no bit, and for an xl field naming Unix with the bit or FAT with the mode (the review's runs; 7-Zip
// by its source, `CItem::IsDir`). The words name now who writes the folder by the host each reads the mark for, and,
// where none does, that the kit refuses the mark as a precaution (ADR-0271, amended).
test('the refusal of a file marked as a folder names who writes the folder by the host each reads the mark for, and a mark none reads as a precaution (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F5)', () => {
  const high = (mode, low = 0) => ((mode << 16) | low) >>> 0;
  // xl, as libarchive writes it: a bitmap, then the version made by where bit 0 says so, the internal and the external
  // attributes.
  const xl = (external, system = null) => {
    const field = Buffer.alloc(system === null ? 11 : 13);
    field.writeUInt16LE(0x6c78, 0);
    field.writeUInt16LE(field.length - 4, 2);
    field.writeUInt8(system === null ? 6 : 7, 4);
    if (system !== null) field.writeUInt16LE((system << 8) | 20, 5);
    field.writeUInt32LE(external, field.length - 4);
    return field;
  };
  const brief = 'project/research/BRIEF.md';
  const withBrief = (shape) => seal(copyPayload(approved.payload).map((e) => (e.name === brief ? { ...e, ...shape } : e)), clone(approved.manifest));
  const SEVEN = '7-Zip';
  const TAR = "libarchive's tar [(]Windows' own tar[.]exe among them[)]";
  const writes = {
    both: new RegExp(`: ${SEVEN} and ${TAR} write an empty folder in its place, and Python's zipfile and Info-ZIP's unzip write the file, so`),
    seven: new RegExp(`: ${SEVEN} writes an empty folder in its place, and ${TAR}, Python's zipfile and Info-ZIP's unzip write the file, so`),
    tar: new RegExp(`: ${TAR} writes an empty folder in its place, and ${SEVEN}, Python's zipfile and Info-ZIP's unzip write the file, so`),
    none: new RegExp(`, which no extractor named here takes for a folder there - .* - so ${SEVEN}, ${TAR}, Python's zipfile and Info-ZIP's unzip write the file; the kit refuses the mark as a precaution`),
  };
  const shapes = {
    'the bit, made by FAT': [{ host: 0, externalAttributes: 0x10 }, 'both', /0x10, in its external attributes, made by FAT/],
    'the bit, made by NTFS as 7-Zip numbers it': [{ host: 11, externalAttributes: 0x10 }, 'seven', /made by NTFS/],
    'the bit, made by HPFS': [{ host: 6, externalAttributes: 0x10 }, 'seven', /made by HPFS/],
    'the bit, made by host 10, TOPS-20 to 7-Zip': [{ host: 10, externalAttributes: 0x10 }, 'none', /made by host 10/],
    "the bit, made by Unix with a file's mode": [{ host: 3, externalAttributes: high(0o100644, 0x10) }, 'none', /made by Unix/],
    "a folder's mode, made by Unix": [{ host: 3, externalAttributes: high(0o040755) }, 'both', /unix mode 0o40000 in its external attributes, made by Unix/],
    "a folder's mode, made by FAT with no bit": [{ host: 0, externalAttributes: high(0o040755) }, 'none', /unix mode 0o40000 in its external attributes, made by FAT/],
    "an Amiga folder's type": [{ host: 1, externalAttributes: high(0o4000) }, 'seven', /an Amiga folder's type/],
    'the bit in an xl field naming FAT, in the local header': [{ host: 0, localExtra: xl(0x10, 0) }, 'tar', /an xl extra field [(]0x6c78[)] in its local header, made by FAT/],
    'the bit in an xl field naming no host, in a local header made by FAT': [{ host: 0, localExtra: xl(0x10) }, 'tar', /in its local header, made by FAT/],
    'the bit in an xl field naming Unix': [{ host: 3, externalAttributes: high(0o100644), localExtra: xl(0x10, 3) }, 'none', /in its local header, made by Unix/],
    "a folder's mode in an xl field naming FAT": [{ host: 0, localExtra: xl(high(0o040755), 0) }, 'none', /unix mode 0o40000 in an xl extra field [(]0x6c78[)] in its local header, made by FAT/],
    "a folder's mode in an xl field of the directory record naming Unix": [{ host: 3, externalAttributes: high(0o100644), centralExtra: xl(high(0o040755), 3) }, 'tar', /in its directory record, made by Unix/],
  };
  for (const [label, [shape, who, mark]] of Object.entries(shapes)) {
    const result = validateArtifact({ file: writeFixture(scratch, `r7-f5-${label.replace(/[^A-Za-z0-9]+/g, '-')}`, withBrief(shape)), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    const refusal = result.errors.find((e) => e.code === 'ZIP-SPECIAL-ENTRY' && e.path === brief && /is named as a file and marked as a folder/.test(e.message));
    assert.ok(refusal, `${label}: ${JSON.stringify(result.errors.slice(0, 2))}`);
    assert.match(refusal.message, writes[who], label);
    assert.match(refusal.message, mark, label);
  }
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F6: the bound measured a folder entry's name with its
// trailing slash, which the reader does not count, so a package whose names the reader admits - 4,996 folders of 1,024
// characters and a slash beside a package that passes - reached it and was FAIL, "1 more name ... was not judged" (the
// review's runs). A name is measured as the reader measures it (ADR-0271, amended). Driven with small limits, as the
// bound's own test is: 61 folders of 20 characters and a slash, where the room is 64 names of 20.
test("a folder's trailing slash costs the bound nothing, so a package whose names the reader admits reaches no bound, and a folder past the limit still does (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F6)", () => {
  const keep = copyPayload(collected.payload).filter((e) => e.name === 'README-FIRST.md');
  const manifest = clone(collected.manifest);
  manifest.collection = { ...manifest.collection, captures: 0 };
  manifest.files = keep.map((e) => ({ path: e.name, role: collected.manifest.files.find((f) => f.path === e.name).role, mediaType: 'text/markdown', byteLength: e.data.length, sha256: sha256(e.data) }));
  const limits = { ...ZIP_LIMITS, maxEntries: 64, maxNameLength: 20 };
  const folders = (length) => Array.from({ length: 61 }, (_, i) => {
    const head = `project/d${String(i).padStart(2, '0')}/`;
    return { name: `${head}${'a'.repeat(length - head.length)}/`, data: '' };
  });
  const validated = (label, entries) => validateArtifact({ file: writeFixture(scratch, `r7-f6-${label}`, seal([...keep, ...entries], manifest, { recomputeFiles: false })), tempRoot: scratch, limits });
  const listing = (result) => JSON.stringify(result.errors.map((e) => e.message.slice(0, 80)));
  const alone = validated('alone', []);
  assert.equal(alone.status, 'PASS', listing(alone));
  const atLimit = validated('at-the-limit', folders(20));
  assert.equal(atLimit.status, 'PASS', listing(atLimit));
  // A character more and each folder is past the limit, charged its 21: 61 of them are past the room of 1,280.
  const past = validated('past-the-limit', folders(21));
  assert.equal(past.status, 'FAIL');
  assert.ok(past.errors.some((e) => e.code === 'ZIP-PATH' && /^1 more name .* was not judged as names are/.test(e.message)), listing(past));
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F7: the remedy of a name a hand re-zip wrote in the OEM
// code page pointed to "README-FIRST's re-package line", which the README-FIRST of an approved package - the one such a
// re-zip comes from - does not hold, nor a failed collection's, and named `artifact.mjs create --root project` alone,
// which exits 3 for the identity flags it lacks (the review's runs). It names the command and each flag create needs
// now, and which package spells them out (ADR-0052, amended).
test('the re-zip remedy names the command and every flag create needs, and points to no line an approved package lacks (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F7)', () => {
  const raw = Buffer.concat([Buffer.from('project/docs/caf', 'utf8'), Buffer.from([0x82]), Buffer.from('-notes.md', 'utf8')]);
  const rezipped = seal([...copyPayload(approved.payload), { name: raw.toString('utf8'), nameBytes: raw, utf8Flag: false, data: text('A note.') }], clone(approved.manifest));
  const result = validateArtifact({ file: writeFixture(scratch, 'r7-f7-rezipped', rezipped), tempRoot: scratch });
  const refusal = result.errors.find((e) => e.code === 'ZIP-PATH' && /no UTF-8 flag [(]bit 11[)]/.test(e.message));
  assert.ok(refusal, JSON.stringify(result.errors.slice(0, 2)));
  assert.ok(!refusal.remedy.includes("README-FIRST's re-package line"), refusal.remedy);
  assert.ok(refusal.remedy.includes('artifact.mjs create --root project --output reviewed.zip'), refusal.remedy);
  // Each flag create will not run without, as the command itself lists them.
  const cli = fs.readFileSync(path.join(KIT_ROOT, 'bin', 'artifact.mjs'), 'utf8');
  const listed = cli.indexOf('const required = [');
  assert.ok(listed !== -1, 'bin/artifact.mjs lists the flags create needs');
  const required = cli.slice(listed + 'const required = ['.length, cli.indexOf(']', listed)).split(',').map((flag) => `--${flag.trim().split("'").join('')}`);
  assert.ok(required.length >= 5, required.join(' '));
  for (const flag of required) assert.ok(refusal.remedy.includes(`${flag},`) || refusal.remedy.includes(`${flag} `), `the remedy does not name ${flag}`);
  // README-FIRST spells the command out in a package not yet approved, and not in an approved one.
  const readme = (pkg) => String(pkg.payload.find((e) => e.name === 'README-FIRST.md').data);
  assert.ok(readme(collected).includes('create --root project --output reviewed.zip'), 'the README-FIRST of a package not yet approved does not spell the command out');
  assert.ok(!readme(approved).includes('create --root project'), "an approved package's README-FIRST holds a re-package line");
  assert.match(refusal.remedy, /a package not yet approved spells the command and its values out in README-FIRST/);
});

// The phase-2 review of the remote route, round 7, 2026-11-27, R7-F8: a header name that is the brief once ended at its
// NUL, or split at its backslashes, was reported as the brief "spelled another way" - a filesystem that folds case reads
// it as the brief, and Linux as a path of its own - with the remedy to spell it exactly, which would make a second brief;
// Python's zipfile, tar.exe and UnZip each wrote it over the reviewed one (the review's runs). It is refused as the brief
// those extractors write, over the one the package holds, with the remedy that the package is not safe to extract
// (ADR-0197, amended).
test('a name that is the brief once ended at its NUL or split at its backslashes is refused as a second brief, not as a spelling (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F8)', () => {
  const NUL = String.fromCharCode(0);
  const BS = String.fromCharCode(92);
  const brief = 'project/research/BRIEF.md';
  const names = {
    'ended at its NUL': [`${brief}${NUL}.txt`, /is project[/]research[/]BRIEF[.]md to every extractor named here, which ends a name at its first NUL/],
    'split at its backslashes, made by FAT': [['project', 'research', 'BRIEF.md'].join(BS), /is project[/]research[/]BRIEF[.]md to those that split it at its backslashes/],
  };
  for (const [label, [name, says]] of Object.entries(names)) {
    const bytes = seal([...copyPayload(approved.payload), { name, host: 0, data: text('a second brief') }], clone(approved.manifest));
    const result = validateArtifact({ file: writeFixture(scratch, `r7-f8-${label.replace(/[^a-z]+/g, '-')}`, bytes), tempRoot: scratch });
    assert.equal(result.status, 'FAIL', label);
    const about = result.errors.filter((e) => e.path === name);
    const second = about.find((e) => e.code === 'ZIP-PATH' && says.test(e.message));
    assert.ok(second, `${label}: ${JSON.stringify(about.map((e) => e.message.slice(0, 120)))}`);
    assert.ok(second.message.endsWith(`so they write it as ${brief}, over the one this package holds`), second.message);
    assert.equal(second.remedy, 'this package is not safe to extract; regenerate it from the original corpus');
    for (const e of about) {
      assert.ok(!/spelled another way|a path of its own/.test(e.message), `${label}: ${e.message}`);
      assert.ok(!String(e.remedy).startsWith('spell it exactly'), `${label}: ${e.remedy}`);
    }
  }
});

test('the fixture scratch directory is removed', () => {
  cleanup(scratch);
  assert.ok(!fs.existsSync(scratch));
});
