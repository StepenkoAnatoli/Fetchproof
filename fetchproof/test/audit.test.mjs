// The audit family and its container (ADR-0019). A derived artifact: it reads the
// corpus and never writes back to it, and it renders only when the gate passes.
//
// The archive's format is proved offline - CRC-32 against its published vectors, and
// every entry read back out of the central directory by a reader that stands in for the
// operator's unzip tool.

import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makePassingProject, corrupt, fs, path, tempDir, KIT_ROOT, requireSymlink, requireGit, requireCapability, fixtureInitArgs, fixtureCommitArgs } from './harness.mjs';
import { PATHS, resolve, readText, readJson, writeText, makeSlug } from '../lib/core.mjs';
import { writeAudit, listVersions, resolveVersion, nextVersion, zipAudit, fingerprintOf, readManifest, TOPIC_SLUG, SUBTOPIC_SLUG } from '../lib/audit.mjs';
import { crc32, buildZip, entryName } from '../lib/archive.mjs';
import { readCentralDirectory, ZIP_LIMITS } from '../lib/artifact-zip.mjs';
import { rawZip } from './artifact-fixtures.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { holdsLock } from '../lib/provenance.mjs';

describe('audit');

test('returning to an earlier warning state updates the default audit bundle without rewriting history', () => {
  for (const ages of [[1, 60, 1], [60, 1, 60]]) {
    const date = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const dir = makePassingProject(undefined, { date });
    const config = resolve(tempDir(), 'config.json');
    const env = { FETCHPROOF_CONFIG: config };
    const history = [];
    const original = [];
    for (const maxAgeDays of ages) {
      writeText(config, JSON.stringify({ maxAgeDays }));
      const result = writeAudit(dir, { env });
      history.push(result);
      if (history.length <= 2) original.push([result.main, readText(resolve(dir, result.main))]);
    }
    const bundle = zipAudit(dir);
    assert.equal(bundle.ok, true, bundle.reason);
    const contents = readZip(fs.readFileSync(resolve(dir, bundle.file)));
    for (const entry of contents) {
      assert.equal(entry.text.includes('unknown-closure/stale-evidence'), ages[2] === 1,
        `${entry.name} does not carry the most recently evaluated warning state`);
    }
    assert.equal(history[2].written, true, 'a return to an older state is a new observation');
    assert.equal(bundle.version, '0.3');
    for (const [file, text] of original) assert.equal(readText(resolve(dir, file)), text);
    assert.equal(writeAudit(dir, { env }).written, false, 'a consecutive identical observation reuses the latest version');
  }
});

test('standalone audits retain the full preflight warning that accompanies a pass', () => {
  const dir = makePassingProject();
  const result = writeAudit(dir, { env: {} });
  assert.equal(result.written, true);
  assert.equal(result.verdict.pass, true);
  const warning = result.verdict.warnings.find((f) => f.check === 'corroboration' && f.rule === 'single-source');
  assert.ok(warning);
  assert.ok(result.subtopics.length > 0);
  for (const file of [result.main, ...result.subtopics]) {
    const text = readText(resolve(dir, file));
    assert.match(text, /corroboration\/single-source/);
    assert.ok(text.includes(warning.detail), `${file} drops the warning reason`);
  }
});

test('changed gate warnings earn a new audit version without rewriting the earlier snapshot', () => {
  const date = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const dir = makePassingProject(undefined, { date });
  const config = resolve(tempDir(), 'config.json');
  const env = { FETCHPROOF_CONFIG: config };
  writeText(config, JSON.stringify({ maxAgeDays: 60 }));
  const first = writeAudit(dir, { env });
  assert.equal(first.written, true);
  const original = readText(resolve(dir, first.main));
  assert.doesNotMatch(original, /unknown-closure\/stale-evidence/);
  writeText(config, JSON.stringify({ maxAgeDays: 1 }));
  const second = writeAudit(dir, { env });
  assert.equal(second.written, true, second.reason);
  assert.notEqual(second.version, first.version);
  const warning = second.verdict.warnings.find((f) => f.rule === 'stale-evidence');
  assert.ok(warning);
  assert.ok(readText(resolve(dir, second.main)).includes(warning.detail));
  assert.equal(readText(resolve(dir, first.main)), original, 'the historical snapshot was rewritten');
  assert.equal(writeAudit(dir, { env }).written, false, 'an unchanged evaluation should reuse its snapshot');
});

// --- the container -----------------------------------------------------------------

test('crc32 matches its published vectors', () => {
  assert.equal(crc32(Buffer.from('')), 0);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.from('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

test('entryName refuses anything that could unpack outside the folder', () => {
  assert.equal(entryName('a/b.md'), 'a/b.md');
  // A backslash is refused, not translated (2026-09-28, Arena break test 10): translating
  // `a\\b.md` into `a/b.md` stored a file under a name nobody gave it, and the package
  // writer then contradicted its own manifest. The writer changes no name it is handed.
  assert.throws(() => entryName('a\\b.md'), /backslash/);
  assert.throws(() => buildZip([{ name: 'research\\raw\\x.md', data: 'x' }]), /backslash/);
  assert.throws(() => entryName('/etc/passwd'), /not a relative path/);
  assert.throws(() => entryName('C:/Windows/x'), /not a relative path/);
  assert.throws(() => entryName('../escape.md'), /climbs out/);
  assert.throws(() => entryName(''), /no name/);
});

test('an archive with no entries is refused, not written empty', () => {
  assert.throws(() => buildZip([]), /no entries/);
});

// #348: the writer met the ZIP field limits only when Buffer refused a write - a raw
// ERR_OUT_OF_RANGE after every entry was hashed and deflated - and at exactly 65,535 entries
// it wrote the ZIP64 sentinel as a count, an archive its own reader then refused. The bounds
// are now refused by name, before any work, and exclude the sentinels.
test('#348 an archive the ZIP format cannot carry is refused by name, never as ERR_OUT_OF_RANGE', () => {
  const byName = (pattern) => (err) => {
    assert.notEqual(err.code, 'ERR_OUT_OF_RANGE', `a raw RangeError escaped: ${err.message}`);
    assert.match(err.message, pattern);
    return true;
  };
  const many = Array.from({ length: 65_535 }, (_, i) => ({ name: `f${i}`, data: 'x' }));
  assert.throws(() => buildZip(many), byName(/65535 entries.*65534/));
  assert.throws(() => buildZip([{ name: 'a'.repeat(65_536), data: 'x' }]), byName(/name is 65536 bytes.*65535/));
  assert.throws(() => buildZip([{ name: '\u65e5'.repeat(21_846), data: 'x' }]), byName(/name is 65538 bytes/));
  // 65,534 entries is the most the writer may emit, and the kit's reader must open a count
  // that high. Built stored by rawZip: deflating 65,534 entries through buildZip took 100 s.
  const most = rawZip(many.slice(1));
  assert.equal(readCentralDirectory(most, { limits: { ...ZIP_LIMITS, maxEntries: 65_534 } }).totalEntries, 65_534);
});

test('#348 entry data is a string or bytes - a Uint8Array is stored as its bytes, anything else is refused', () => {
  const [entry] = readZip(buildZip([{ name: 'bytes.bin', data: new Uint8Array([1, 2, 3]) }]));
  assert.equal(entry.text, '\u0001\u0002\u0003', 'a Uint8Array was stored as its decimal digits');
  for (const data of [null, undefined, 42, { a: 1 }]) {
    assert.throws(() => buildZip([{ name: 'x.md', data }]), /data must be a string or bytes/, `${JSON.stringify(data)} was stored`);
  }
});

/** A minimal reader, standing in for the operator's unzip tool. */
function readZip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.notEqual(end, -1, 'no end-of-central-directory record');
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50, 'central directory signature');
    const method = bytes.readUInt16LE(at + 10);
    const sum = bytes.readUInt32LE(at + 16);
    const compressed = bytes.readUInt32LE(at + 20);
    const uncompressed = bytes.readUInt32LE(at + 24);
    const nameLen = bytes.readUInt16LE(at + 28);
    const offset = bytes.readUInt32LE(at + 42);
    const name = bytes.slice(at + 46, at + 46 + nameLen).toString('utf8');

    const localName = bytes.readUInt16LE(offset + 26);
    const localExtra = bytes.readUInt16LE(offset + 28);
    const start = offset + 30 + localName + localExtra;
    const raw = bytes.slice(start, start + compressed);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;

    assert.equal(data.length, uncompressed, `${name}: size disagrees with the directory`);
    assert.equal(crc32(data), sum, `${name}: CRC disagrees with the directory`);
    out.push({ name, text: data.toString('utf8'), method, flags: bytes.readUInt16LE(at + 8), localFlags: bytes.readUInt16LE(offset + 6) });
    at += 46 + nameLen + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return out;
}

test('every entry reads back out of the central directory intact', () => {
  const entries = [
    { name: 'one.md', data: `# One\n${'deflate shrinks markdown by about seventy percent. '.repeat(50)}` },
    { name: 'two.md', data: 'x' },
  ];
  const read = readZip(buildZip(entries));
  assert.deepEqual(read.map((e) => e.name), ['one.md', 'two.md']);
  assert.equal(read[0].text, entries[0].data);
  assert.equal(read[1].text, 'x');
  assert.equal(read[0].method, 8, 'a compressible payload deflates');
  assert.equal(read[1].method, 0, 'a payload deflate would only grow is stored');
});

test('two runs produce byte-identical archives, so re-zipping is free', () => {
  const entries = [{ name: 'a.md', data: 'same bytes every time' }];
  assert.ok(buildZip(entries).equals(buildZip(entries)));
});

test('UTF-8 names declare their encoding in both ZIP headers', () => {
  const names = ['ascii.md', 'docs/über-日本語.md'];
  const entries = readZip(buildZip(names.map((name) => ({ name, data: 'contents' }))));
  assert.deepEqual(entries.map((entry) => entry.name), names);
  for (const entry of entries) {
    assert.equal(entry.flags & 0x0800, 0x0800, `${entry.name}: central UTF-8 flag`);
    assert.equal(entry.localFlags & 0x0800, 0x0800, `${entry.name}: local UTF-8 flag`);
  }
});

// --- the audit ---------------------------------------------------------------------

test('an audit renders only when the gate passes', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const refused = writeAudit(dir);
  assert.equal(refused.written, false);
  assert.match(refused.reason, /the gate fails/);
  assert.equal(fs.existsSync(resolve(dir, PATHS.audits)), false);
});

test('a pass renders the main audit plus one file per COVERED/GAP subtopic', () => {
  const dir = makePassingProject();
  const result = writeAudit(dir);
  assert.equal(result.written, true, result.reason);
  assert.equal(result.version, '0.1');

  const covered = readCorpus(dir).subtopics.filter((s) => s.status === 'COVERED' || s.status === 'GAP');
  assert.equal(result.subtopics.length, covered.length);
  assert.equal(result.subtopics.length, 5, 'four COVERED plus no GAP in this fixture');

  const main = readText(resolve(dir, result.main));
  assert.match(main, /## Blocking unknowns/);
  assert.match(main, /## Evidence/);
  assert.match(main, /firecrawl-cli/, 'the transport of each capture is in the snapshot');
  assert.match(main, /Gate:\*\* PASS/);
});

test('the audit is DERIVED: it never writes back into the corpus', () => {
  const dir = makePassingProject();
  const before = {
    discovery: readText(resolve(dir, PATHS.discovery)),
    evidence: readText(resolve(dir, PATHS.evidence)),
    ledger: readText(resolve(dir, PATHS.ledger)),
  };
  writeAudit(dir);
  assert.equal(readText(resolve(dir, PATHS.discovery)), before.discovery);
  assert.equal(readText(resolve(dir, PATHS.evidence)), before.evidence);
  assert.equal(readText(resolve(dir, PATHS.ledger)), before.ledger);
});

test('an unchanged corpus keeps its version; a changed one earns the next', () => {
  const dir = makePassingProject();
  writeAudit(dir);

  const again = writeAudit(dir);
  assert.equal(again.written, false);
  assert.match(again.reason, /unchanged since v0\.1/);

  corrupt(dir, PATHS.evidence, (text) => text.replace('The free plan allows', 'Rewritten: the free plan allows'));
  const bumped = writeAudit(dir);
  assert.equal(bumped.version, '0.2');
});

// The review from six points of view, 2026-12-24, F-122: rendered with --force on a later day, an unchanged corpus kept its
// version and took that day's name, so v0.1 had two files, the manifest named the second, and the first - an audit is
// immutable - was recorded nowhere. A version keeps its date, and its files with it.
test('--force on a later day renders an unchanged version again under its own date: one file for each audit, and a lost one is written back', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-12-20', env: {} });
  const names = () => fs.readdirSync(resolve(dir, PATHS.audits)).sort();
  const [before, bytes, manifest] = [names(), readText(resolve(dir, first.main)), readText(resolve(dir, `${PATHS.audits}/index.json`))];
  const again = writeAudit(dir, { date: '2026-12-24', force: true, env: {} });
  assert.deepEqual([again.written, again.version, again.date, again.main, again.subtopics], [true, '0.1', '2026-12-20', first.main, first.subtopics]);
  assert.deepEqual([names(), readText(resolve(dir, `${PATHS.audits}/index.json`))], [before, manifest]);
  fs.rmSync(resolve(dir, first.main));
  assert.equal(writeAudit(dir, { date: '2026-12-25', force: true, env: {} }).main, first.main);
  assert.deepEqual([names(), readText(resolve(dir, first.main))], [before, bytes]);
  // A changed corpus earns the next version, dated the day it is rendered.
  corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, 'deserves it, again.'));
  const next = writeAudit(dir, { date: '2026-12-26', force: true, env: {} });
  assert.deepEqual([next.version, next.date], ['0.2', '2026-12-26']);
});

test('the fingerprint tracks what an audit says, not when it was written', () => {
  const dir = makePassingProject();
  const one = fingerprintOf(readCorpus(dir));
  assert.equal(one, fingerprintOf(readCorpus(dir)));
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'KNOWN-UNKNOWN'));
  assert.notEqual(one, fingerprintOf(readCorpus(dir)));
});

test('listVersions and resolveVersion are THE readers, with one ordering', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  corrupt(dir, PATHS.evidence, (text) => text.replace('The free plan', 'Revised: the free plan'));
  writeAudit(dir);

  const { known, topics } = listVersions(dir);
  assert.deepEqual(known, ['fixture-topic']);
  assert.deepEqual(topics[0].versions, ['0.1', '0.2'], 'versions sort numerically, not lexically');
  assert.equal(topics[0].latest, '0.2');

  assert.equal(resolveVersion(dir, 'fixture-topic').version, '0.2', 'no version named means the latest');
  assert.equal(resolveVersion(dir, 'fixture-topic', '0.1').version, '0.1');
  assert.equal(resolveVersion(dir, 'nope'), null);
});

test('versions sort numerically: v0.10 comes after v0.9', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  const manifest = readManifest(dir);
  const record = manifest.topics['fixture-topic'];
  for (const version of ['0.9', '0.10']) {
    record.versions[version] = { date: '2026-09-17', fingerprint: version, main: `${PATHS.audits}/x-v${version}.md`, subtopics: [] };
  }
  writeText(resolve(dir, `${PATHS.audits}/index.json`), `${JSON.stringify(manifest, null, 2)}\n`);
  assert.deepEqual(listVersions(dir).topics[0].versions, ['0.1', '0.9', '0.10']);
});

// --- the bundle --------------------------------------------------------------------

test('the bundle holds the latest main audit and its subtopics, and is named for them', () => {
  const dir = makePassingProject();
  const rendered = writeAudit(dir);
  const bundle = zipAudit(dir);

  assert.equal(bundle.ok, true, bundle.reason);
  assert.match(bundle.file, /research\/audits\/fixture-topic-v0\.1-\d{4}-\d{2}-\d{2}\.zip$/);
  assert.equal(bundle.count, rendered.subtopics.length + 1);

  const read = readZip(fs.readFileSync(resolve(dir, bundle.file)));
  assert.equal(read.length, rendered.subtopics.length + 1);
  assert.ok(read.some((e) => e.text.includes('## Blocking unknowns')));
});

test('the file list comes from the manifest, never a directory listing', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  corrupt(dir, PATHS.evidence, (text) => text.replace('The free plan', 'Revised: the free plan'));
  const second = writeAudit(dir);

  const bundle = zipAudit(dir);
  assert.equal(bundle.version, '0.2');
  assert.equal(bundle.count, second.subtopics.length + 1,
    'v0.1 is still sitting beside v0.2 on disk and must not be swept in');
});

test('a manifest naming a file that is not on disk is REFUSED, not bundled short', () => {
  const dir = makePassingProject();
  const rendered = writeAudit(dir);
  fs.rmSync(resolve(dir, rendered.subtopics[0]));

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, false);
  assert.match(bundle.reason, /refusing to bundle short/);
  assert.match(bundle.fix, /bin[\\/]audit\.mjs/, 'the command that makes one, in this platform path spelling');
});

// Found 2026-09-28 (break-test): the 2026-09-14 writer stored a version as
// {file: <basename>, scope, at, ...} and held subtopics under the TOPIC; the current
// reader expected {main, subtopics} on the version itself. Every audit shipped before the
// rename - including this repository's own - was refused by --show and --zip, and the
// refusal interpolated held.main as the literal word "undefined". resolveVersion reads
// either shape, basenames resolving against research/audits.
test('an audit manifest in the 2026-09-14 shape still shows and zips', () => {
  const dir = tempDir('fp-old-manifest-');
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  fs.writeFileSync(resolve(audits, 'old-shape-v0.1-2026-09-14.md'), '# the main audit\n## Blocking unknowns\nnone\n');
  fs.writeFileSync(resolve(audits, 'old-shape--d-1-v0.1-2026-09-14.md'), '# a subtopic audit\n');
  fs.writeFileSync(resolve(audits, 'index.json'), JSON.stringify({
    topics: {
      'old-shape': {
        latest: '0.1',
        versions: {
          0.1: { file: 'old-shape-v0.1-2026-09-14.md', scope: 'full', at: '2026-09-14T20:30:57.908Z', date: '2026-09-14', evidenceCount: 6, closedUnknowns: 4, knownUnknowns: 0, failures: 0, fingerprint: 'x' },
        },
        subtopics: {
          'd-1': { versions: { 0.1: { file: 'old-shape--d-1-v0.1-2026-09-14.md', scope: 'subtopic', at: '2026-09-14T20:30:57.909Z', date: '2026-09-14', fingerprint: 'y' } }, latest: '0.1', id: 'D-1', subtopic: 'Old' },
        },
      },
    },
  }));

  const resolved = resolveVersion(dir, 'old-shape');
  assert.equal(resolved.main, `${PATHS.audits}/old-shape-v0.1-2026-09-14.md`);
  assert.deepEqual(resolved.subtopics, [`${PATHS.audits}/old-shape--d-1-v0.1-2026-09-14.md`]);
  assert.equal(readText(resolve(dir, resolved.main)).includes('# the main audit'), true, '--show reads the same spelling');

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, true, bundle.reason);
  assert.equal(bundle.count, 2, 'one main plus one topic-held subtopic');
  const read = readZip(fs.readFileSync(resolve(dir, bundle.file)));
  assert.ok(read.some((e) => e.text.includes('# the main audit')), 'the old main audit is in the bundle');
  assert.ok(read.some((e) => e.text.includes('# a subtopic audit')), 'the old subtopic audit is in the bundle');
});

// #304 (2026-10-17): this repository's committed audit (v0.1, 2026-09-14) is keyed
// `fetchproofs-own-protocol-metered-primary-sourc`; makeSlug has since changed, and spells the
// same topic `fetchproof-s-own-protocol-metered-primary-source-collection`. writeAudit looked
// the record up by makeSlug alone, so the next render started a second topic at v0.1 and every
// later --zip and --show needed --topic. A record that predates the stored topic text is
// continued under the slug it already has when it is the SAME topic: keyed by the old
// spelling of it (apostrophes dropped, cut at 46), or naming it in its main audit.

/** A project whose map topic is `topic`, holding one 2026-09-14-shape audit record under `key`. */
function oldShapeProject(topic, key, mainText = '# the main audit\n') {
  const dir = makePassingProject();
  const map = resolve(dir, PATHS.map);
  writeText(map, readText(map).replace(/^## Topic\n\n.+$/m, `## Topic\n\n${topic}`));
  assert.equal(readCorpus(dir).map.topic, topic, 'the fixture did not set the map topic');
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  fs.writeFileSync(resolve(audits, `${key}-v0.1-2026-09-14.md`), mainText);
  fs.writeFileSync(resolve(audits, 'index.json'), JSON.stringify({
    topics: {
      [key]: {
        latest: '0.1',
        versions: { 0.1: { file: `${key}-v0.1-2026-09-14.md`, scope: 'full', at: '2026-09-14T20:30:57.908Z', date: '2026-09-14', fingerprint: 'x' } },
      },
    },
  }));
  return dir;
}

test('a render continues a 2026-09-14-shape record whose slug makeSlug no longer produces', () => {
  const topic = 'The fixture\'s own protocol: metered primary-source collection, provenance';
  const old = 'the-fixtures-own-protocol-metered-primary-sour';
  assert.notEqual(makeSlug(topic), old);
  const dir = oldShapeProject(topic, old);

  const rendered = writeAudit(dir, { date: '2026-10-17' });
  assert.equal(rendered.written, true, rendered.reason);
  assert.equal(rendered.slug, old, 'the render started a new topic instead of continuing the old one');
  assert.equal(rendered.version, '0.2');
  assert.deepEqual(rendered.continued, { from: makeSlug(topic), as: old });
  assert.equal(rendered.main, `${PATHS.audits}/${old}-v0.2-2026-10-17.md`);

  const listed = listVersions(dir);
  assert.deepEqual(listed.known, [old], 'the manifest holds two topics');
  assert.equal(listed.topics[0].latest, '0.2');
  assert.equal(listed.topics[0].topic, topic, 'the continued record does not carry the topic text');
  assert.equal(resolveVersion(dir, old, '0.1').main, `${PATHS.audits}/${old}-v0.1-2026-09-14.md`, 'v0.1 is no longer readable');

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, true, bundle.reason);
  assert.equal(bundle.version, '0.2');
});

// ADR-0186 (2026-10-20): the rename re-keyed this repository's own record. A key mapped by the
// spelling map, not derived again from the renamed topic, matched neither slug, so the next root
// audit started a second chain at v0.1. The fixtures above could not see that; this reads the
// repository's own research/, on a copy.
test("this repository's own audit record is continued by the next render, not started again", () => {
  const dir = tempDir();
  fs.cpSync(path.resolve(KIT_ROOT, '..', 'research'), resolve(dir, 'research'), { recursive: true });
  const before = listVersions(dir);
  assert.equal(before.known.length, 1, `the repository's audits hold ${before.known.length} topics`);
  const [key] = before.known;

  const rendered = writeAudit(dir, { date: '2026-10-20', force: true });
  assert.equal(rendered.written, true, rendered.reason);
  assert.equal(rendered.slug, key, "the render started a new topic instead of continuing the repository's record");
  assert.notEqual(rendered.version, '0.1');
  assert.deepEqual(listVersions(dir).known, [key], 'the manifest holds two topics');
});

test('an old record whose main audit names this topic is continued, whatever its key', () => {
  const dir = oldShapeProject('Fixture topic', 'fixture-topic-other-spelling', '---\ntitle: "Fixture topic"\ntopic: "Fixture topic"\n---\n# the main audit\n');
  const rendered = writeAudit(dir, { date: '2026-10-17' });
  assert.equal(rendered.slug, 'fixture-topic-other-spelling');
  assert.equal(rendered.version, '0.2');
});

// Review of #304 (2026-10-18): the first version continued ANY lone old-shape record, whatever
// topic it held, and stamped this topic's text onto it.
test('a lone old record of another topic is not continued, and keeps its own text', () => {
  const dir = oldShapeProject('Fixture topic', 'an-earlier-question', '---\ntopic: "An earlier question"\n---\n# the main audit\n');
  const rendered = writeAudit(dir, { date: '2026-10-17' });
  assert.equal(rendered.slug, makeSlug('Fixture topic'));
  assert.equal(rendered.version, '0.1');
  assert.equal(rendered.continued, undefined);
  const listed = listVersions(dir);
  assert.deepEqual(listed.known, ['an-earlier-question', 'fixture-topic']);
  assert.equal(readManifest(dir).topics['an-earlier-question'].topic, undefined, 'this topic was stamped on another record');
});

test('a record holding this topic text under another slug is continued, beside other topics', () => {
  const dir = makePassingProject();
  const topic = readCorpus(dir).map.topic;
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  const record = (name, text) => ({ topic: text, latest: '0.1', versions: { 0.1: { date: '2026-09-14', fingerprint: 'x', main: `${PATHS.audits}/${name}-v0.1-2026-09-14.md`, subtopics: [] } } });
  fs.writeFileSync(resolve(audits, 'index.json'), JSON.stringify({
    topics: { 'same-text-old-slug': record('same-text-old-slug', topic), 'another-topic': record('another-topic', 'Another topic') },
  }));
  const rendered = writeAudit(dir);
  assert.equal(rendered.slug, 'same-text-old-slug');
  assert.equal(rendered.version, '0.2');
  assert.deepEqual(listVersions(dir).known, ['another-topic', 'same-text-old-slug']);
});

// A record that carries its topic text and a DIFFERENT one is another topic, not a re-spelling:
// a refined topic line still starts its own chain (cli.test.mjs, 2026-09-30).
test('a one-record manifest holding a different topic text is not continued', () => {
  const dir = makePassingProject();
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  fs.writeFileSync(resolve(audits, 'index.json'), JSON.stringify({
    topics: { 'another-topic': { topic: 'Another topic', latest: '0.1', versions: { 0.1: { date: '2026-09-14', fingerprint: 'x', main: `${PATHS.audits}/another-topic-v0.1-2026-09-14.md`, subtopics: [] } } } },
  }));
  const rendered = writeAudit(dir);
  assert.equal(rendered.written, true, rendered.reason);
  assert.equal(rendered.slug, makeSlug(readCorpus(dir).map.topic));
  assert.equal(rendered.version, '0.1');
  assert.equal(rendered.continued, undefined);
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F5: the render asked an old record's main audit which topic
// it holds with a reader that answered "no audit" for a reading another program refused for a moment. The record was
// then another topic's: the render started a second chain beside it, that chain was the one continued from then on, the
// old record never again, and `audit` said the topic had changed. The audit is read as a writer reads now: one that
// stays held refuses the render, FILE_UNREADABLE, nothing written (ADR-0250 and ADR-0252, amended 2026-11-13). On the
// code before, the render started the topic again at v0.1.
test('an old record whose main audit another program will not let the render read is not forked: the render refuses, nothing written', () => {
  const key = 'fixture-topic-other-spelling';
  const dir = oldShapeProject('Fixture topic', key, '---\ntitle: "Fixture topic"\ntopic: "Fixture topic"\n---\n# the main audit\n');
  const audits = resolve(dir, PATHS.audits);
  const main = path.resolve(audits, `${key}-v0.1-2026-09-14.md`);
  const tree = () => fs.readdirSync(audits).sort().map((name) => [name, fs.readFileSync(path.join(audits, name), 'utf8')]);
  const before = tree();
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (path.resolve(String(p)) === main) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  let rendered;
  try { rendered = writeAudit(dir, { date: '2026-10-17' }); } catch (err) { rendered = { threw: err }; } finally { fs.readFileSync = real; }
  assert.ok(refused >= 1, 'the premise: no reading of the main audit was refused');
  assert.equal(rendered.threw?.code, 'FILE_UNREADABLE', rendered.threw?.message ?? `rendered ${rendered.slug} v${rendered.version}`);
  assert.match(rendered.threw.message, /cannot be read \(EBUSY\) - another program may be holding it/);
  assert.deepEqual(tree(), before, 'the render wrote');
  // The other program lets go: the old record is continued.
  const next = writeAudit(dir, { date: '2026-10-17' });
  assert.deepEqual([next.slug, next.version], [key, '0.2'], JSON.stringify(next));
});

test('a version with no audit file recorded is named as such, not interpolated as undefined', () => {
  const dir = tempDir('fp-no-file-manifest-');
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  fs.writeFileSync(resolve(audits, 'index.json'), JSON.stringify({
    topics: { 'no-file': { latest: '0.1', versions: { 0.1: { date: '2026-09-14', fingerprint: 'x' } } } },
  }));

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, false);
  assert.match(bundle.reason, /records no audit file for "no-file" v0\.1/);
  assert.ok(!bundle.reason.includes('undefined'), 'the literal word undefined is not the diagnosis');
});

test('no audits at all: refused, with the command that makes one', () => {
  const bundle = zipAudit(makePassingProject());
  assert.equal(bundle.ok, false);
  assert.equal(bundle.exit, 1);
  assert.match(bundle.fix, /bin[\\/]audit\.mjs/, 'the command that makes one, in this platform path spelling');
});

test('several topics and none named: refused, every topic listed, --topic offered', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  const manifest = readManifest(dir);
  manifest.topics['another-topic'] = { topic: 'Another', latest: '0.1', versions: { '0.1': { date: '2026-09-17', fingerprint: 'x', main: 'research/audits/a.md', subtopics: [] } } };
  writeText(resolve(dir, `${PATHS.audits}/index.json`), `${JSON.stringify(manifest, null, 2)}\n`);

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, false);
  assert.equal(bundle.exit, 2, 'a usage question, not a failure');
  assert.deepEqual(bundle.known.sort(), ['another-topic', 'fixture-topic']);
  assert.match(bundle.fix, /--topic/);
});

test('an exact --topic wins; only a non-exact input falls back to prefix matching', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  const manifest = readManifest(dir);
  manifest.topics['fixture-topic-legacy'] = { topic: 'Legacy', latest: '0.1', versions: { '0.1': { date: '2026-09-17', fingerprint: 'y', main: manifest.topics['fixture-topic'].versions['0.1'].main, subtopics: [] } } };
  writeText(resolve(dir, `${PATHS.audits}/index.json`), `${JSON.stringify(manifest, null, 2)}\n`);

  const exact = zipAudit(dir, { topic: 'fixture-topic' });
  assert.equal(exact.ok, true, 'an exact name must not come back "ambiguous" because a longer slug extends it');
  assert.equal(exact.slug, 'fixture-topic');

  const ambiguous = zipAudit(dir, { topic: 'fixture-' });
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.exit, 2, 'more than one prefix match is a question, not a guess');
});

test('a named topic that does not exist is refused with the known topics listed', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  const bundle = zipAudit(dir, { topic: 'nonexistent' });
  assert.equal(bundle.ok, false);
  assert.equal(bundle.exit, 1);
  assert.deepEqual(bundle.known, ['fixture-topic']);
});

test('the bundle renders nothing and bumps no version', () => {
  const dir = makePassingProject();
  writeAudit(dir);
  const before = readJson(resolve(dir, `${PATHS.audits}/index.json`));
  const markdown = fs.readdirSync(resolve(dir, PATHS.audits)).filter((n) => n.endsWith('.md')).sort();

  zipAudit(dir);

  assert.deepEqual(readJson(resolve(dir, `${PATHS.audits}/index.json`)), before, 'the manifest is not written to');
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)).filter((n) => n.endsWith('.md')).sort(), markdown, 'no .md file is created');
});

test('no subtopics is not an error: the archive holds the one main file', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace(/COVERED/g, 'DISMISSED').replace(/\| U-1 \|/g, '| out of scope for this fixture |'));
  const rendered = writeAudit(dir);
  assert.equal(rendered.subtopics.length, 0);

  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.count, 1);
});

// ---------------------------------------------------------------- filename budget
//
// Windows MAX_PATH is 260 for tools without long-path support, and the project root
// counts against it. This repository's own audit files are 114-character relative paths
// under a 157-character root - 272 absolute - and `git add` refused until
// `core.longpaths` was set. The files already written are left alone; the generator is
// what stops producing more of them.

test('makeSlug trims AFTER truncating, so a cut never leaves a dangling separator', () => {
  // It trimmed first, so a slice landing on a hyphen kept it. That is why every audit
  // file in this repository is named `...-metered-primary--d-1-access-model-...`, with
  // a double hyphen nobody chose.
  const cut = makeSlug('the research kits own protocol metered primary source collection', 'topic', 47);
  assert.equal(cut.endsWith('-'), false, `a dangling separator survived: ${cut}`);
  assert.equal(/--/.test(`${cut}-d-1-access`), false, 'composing with the cut slug still doubles the separator');
});

test('makeSlug honours an explicit limit and keeps its old default', () => {
  assert.ok(makeSlug('a'.repeat(200)).length <= 60, 'the default cap moved');
  assert.ok(makeSlug('a'.repeat(200), 'topic', 28).length <= 28);
  assert.equal(makeSlug('', 'fallback'), 'fallback');
  assert.equal(makeSlug('!!!', 'fallback'), 'fallback', 'a slug of pure punctuation must fall back');
});

// Found 2026-10-01 (break-test PR #188, latent): makeSlug is documented as a filename-safe
// slug, and returned `con`, `aux`, `lpt1` - names Windows reserves for devices whatever
// follows them, so a file by that base name cannot be created there. No caller hands a bare
// slug to the filesystem today (every audit name composes one with other parts), so nothing
// that exists changes; the contract is closed where it is stated. A reserved name gets a
// prefix inside the slug's own alphabet, on the slug path and the fallback path alike, and
// a cut that lands on one (`console` at limit 3) is caught after the cut.
test('makeSlug never returns a name Windows reserves, on either path or after a cut', () => {
  const reserved = ['con', 'prn', 'aux', 'nul', ...[...Array(10).keys()].flatMap((n) => [`com${n}`, `lpt${n}`])];
  for (const name of reserved) {
    for (const got of [makeSlug(name), makeSlug(name.toUpperCase()), makeSlug('', name), makeSlug('', name.toUpperCase())]) {
      assert.notEqual(got.toLowerCase(), name, `${name} came back as a bare reserved name: ${got}`);
      assert.match(got, /^[a-z0-9-]+$/i, `the escape left the slug alphabet: ${got}`);
      assert.ok(got.length <= 60, `the escape broke the limit: ${got}`);
    }
  }
  assert.equal(makeSlug('con'), 'name-con');
  assert.equal(makeSlug('', 'AUX'), 'name-AUX', 'the fallback keeps its case, and still gets the prefix');
  assert.equal(makeSlug('Console', 'topic', 3), 'nam', 'a cut that lands on a reserved name is escaped after the cut, inside the limit');
  assert.equal(makeSlug('con-text'), 'con-text', 'a name that merely starts with one is not reserved');
  assert.equal(makeSlug('com'), 'com', 'com without a digit is not reserved');
});
// Found 2026-09-29 (Arena break test, latent): the fallback came back whole, past the limit the
// caller asked for - a length contract the slug path kept and the fallback path did not.
test('makeSlug keeps its limit when it falls back', () => {
  assert.equal(makeSlug('', 'a-very-long-fallback-name', 6), 'a-very', 'the fallback exceeded the limit');
  assert.equal(makeSlug('!!!', 'ab-cd', 3), 'ab', 'and a cut fallback does not end on a separator');
  assert.equal(makeSlug('', 'topic'), 'topic');
});

test('a generated audit path stays inside the budget, however long the inputs', () => {
  const dir = makePassingProject();
  // Names far longer than anything a person would type.
  writeText(resolve(dir, PATHS.map), readText(resolve(dir, PATHS.map), '')
    .replace(/^# .*$/m, `# ${'Extremely Verbose Research Topic Name '.repeat(6)}`));

  const out = writeAudit(dir, { date: '2026-09-20' });
  assert.equal(out.written, true, out.reason);

  const paths = [out.main, ...(out.subtopics ?? [])];
  assert.ok(paths.length > 0, 'nothing was rendered, so nothing was measured');
  for (const rel of paths) {
    assert.ok(rel.length <= 120,
      `generated a ${rel.length}-character relative path, which leaves no room for a deep project root: ${rel}`);
    assert.equal(/--/.test(rel), false, `a doubled separator survived into ${rel}`);
  }
});

test('the subtopic segment is capped independently of the topic slug', () => {
  assert.ok(SUBTOPIC_SLUG < TOPIC_SLUG, 'the subtopic budget should be the smaller of the two');
  assert.ok(TOPIC_SLUG + SUBTOPIC_SLUG + 'research/audits/'.length + '-v0.1-2026-09-20.md'.length <= 130,
    'the two budgets together no longer fit the documented path ceiling');
});

// Found 2026-09-28 (checking an outside break-test, F-06): writeAudit picked the next
// version from the manifest, wrote the immutable files, then read-modified-wrote the
// manifest - all without the project's lock, so two audits at once could interleave and
// lose a version or collide on an immutable file. It now runs that span under withLock.
test('an audit allocates its version and writes its manifest under the project lock', () => {
  const root = makePassingProject();
  const realWrite = fs.writeFileSync;
  const seen = [];
  fs.writeFileSync = (file, ...rest) => {
    if (String(file).includes('audits')) seen.push({ file: String(file), locked: holdsLock(root) });
    return realWrite(file, ...rest);
  };
  let result;
  try { result = writeAudit(root); } finally { fs.writeFileSync = realWrite; }
  assert.equal(result.written, true, result.reason);
  assert.ok(seen.length >= 2, `expected audit writes, saw ${seen.length}`);
  const unlocked = seen.filter((w) => !w.locked).map((w) => w.file);
  assert.deepEqual(unlocked, [], `written without the lock: ${unlocked.join(', ')}`);
});

// The re-review of c0bdbbf (2026-11-08), C36b-F1, in the audit: it prints the gate's warnings above its three
// tables, and a partial capture's `omitted` - here a server's charset holding `<?x > <!-- ?>`, as the keyless
// transport names one it cannot decode - put raw HTML there that hid all three on GitHub, in both modes, in a file
// that is never rewritten. The warnings are printed with no raw HTML (`renderGateWarnings`), and the fingerprint
// takes them as printed. On the code before, the reader put the evidence table in doubt.
test('the audit prints a gate warning carrying raw HTML from outside with its three tables judged', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { collectOne } = await import('../lib/collect.mjs');
  const { appendRow, upsertRow, tableHidden } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const dir = makeProject();
  const url = 'https://docs.example.com/limits';
  const omitted = 'the page declares charset "<?x > <!-- ?>", which TextDecoder does not know - decoded as UTF-8';
  const runScrape = (u) => ({ ok: true, url: u, title: '', markdown: '# Limits\n\nThe free tier allows 10 requests per minute for each key, and the paid tier allows 100.\n',
    statusCode: 200, transport: 'stub-transport', completeness: 'partial', omitted, cmd: `stub scrape ${u}` });
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  const row = readCorpus(dir).evidence[0];
  upsertRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', row.retrieved, 'P', url, 'The free tier allows 10 requests a minute for each key.', row.raw]);
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the free tier rate limit?', 'It sizes the client queue', 'CLOSED', 'E-01']);
  const out = writeAudit(dir, { force: true, env: {} });
  assert.equal(out.written, true, out.reason);
  const text = readText(resolve(dir, out.main));
  for (const header of [['ID', 'Unknown', 'Status', 'Claim it rests on'], ['ID', 'Retrieved', 'Type', 'URL', 'Finding', 'Transport', 'Completeness'],
    ['ID', 'Subtopic', 'Status', 'Covered by']]) {
    // Each in its turn: three tables led by `ID` are three tables of an audit, and of a contract one too many (ADR-0206).
    const [, name] = header;
    const alone = text.replace(/^\| ID \| (?=(\w+))/gm, (lead, next) => (next === name ? lead : '| No | '));
    assert.equal(alone.split('\n| ID | ').length, 2, `the audit holds no table of ${name}`);
    assert.equal(tableHidden(alone, header), null, `the audit's table of ${name} is in doubt`);
  }
  assert.ok(text.includes(`charset "${BS}<?x > ${BS}<!-- ?>"`), text.slice(0, 1500));
});

// Found while fixing the fresh-eyes re-review of ab08129 (2026-11-08), and named in ADR-0207's amendment of that date
// as not covered: the map holds its topic as one line of Markdown (`escapeLine`), a backslash before a `<`, and the
// audit stored and listed it so in its manifest, which is plain text. The manifest holds the topic as GitHub shows it;
// the audit's heading keeps the map's Markdown, and the fingerprint the map's text, so an unchanged corpus keeps its
// version. On the code before, the manifest held the backslash.
test('the audit manifest stores a topic holding a `<` as given, and the audit heading keeps it escaped', async () => {
  const { escapeLine } = await import('../lib/corpus.mjs');
  const topic = 'Styling the <select> element';
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('Fixture topic', escapeLine(topic)));
  const out = writeAudit(dir, { force: true, env: {} });
  assert.equal(out.written, true, out.reason);
  assert.equal(out.slug, 'styling-the-select-element');
  assert.equal(readManifest(dir).topics[out.slug].topic, topic, 'the manifest does not hold the topic as given');
  assert.deepEqual(listVersions(dir).topics.map((t) => t.topic), [topic]);
  assert.equal(readText(resolve(dir, out.main)).split('\n')[0].startsWith(`# Audit - ${escapeLine(topic)} (v0.1, `), true, 'the audit heading is not Markdown that shows the topic');
  const again = writeAudit(dir, { env: {} });
  assert.equal(again.written, false, 'an unchanged corpus earned a new version');
});

// --- where the family writes: research/audits itself, under the names it makes ------------------

// Seen in passing by the re-review of 90d6b4e (2026-11-09), outside its findings: `audit --zip` named the bundle from
// the manifest - its key, the version and the date - and wrote it wherever that name pointed, and index.json travels
// with the corpus: a key `../../../victim` replaced a .zip two folders above research/audits. A date or a version
// holding `../` did the same, and a key `sub/x` made a folder for the bundle; a render continued such a key where its
// record held the project's topic, and wrote its audit outside the folder too. Each name is judged before anything is
// written, as the reader judges the files the manifest names: one that is not a file of research/audits itself, or
// that holds a character no line can print as it is, is refused, in words naming the key, the version and the date
// (ADR-0250). On the code before, every bundle below was written, and the audit. The names climb out of
// research/audits but stay in the scratch project, so the code before leaves nothing outside it.
test('a manifest key, version or date that puts a name outside research/audits is refused, for the bundle and for a render', () => {
  const C = (...codes) => String.fromCodePoint(...codes);
  const record = (date = '2026-11-09', latest = '0.1') => ({ topic: 't', latest, versions: { [latest]: { date, fingerprint: 'x', main: `${PATHS.audits}/a.md`, subtopics: [] } } });
  const why = (name, key, version, date, tail) => `the bundle's name ${PATHS.audits}/${name}, made of the manifest's key "${key}", its version "${version}" and the date "${date}", ${tail} - refusing to write it`;
  const outside = `resolves outside ${PATHS.audits}/`;
  for (const [key, held, name, version, date, tail, lands] of [
    ['../../victim', record(), '../../victim-v0.1-2026-11-09.zip', '0.1', '2026-11-09', outside, 'victim-v0.1-2026-11-09.zip'],
    ['d', record('x/../../../victim'), 'd-v0.1-x/../../../victim.zip', '0.1', 'x/../../../victim', outside, 'victim.zip'],
    ['v', record('2026-11-09', '/../../../victim'), 'v-v/../../../victim-2026-11-09.zip', '/../../../victim', '2026-11-09', outside, 'victim-2026-11-09.zip'],
    ['sub/x', record(), 'sub/x-v0.1-2026-11-09.zip', '0.1', '2026-11-09', `puts it in a folder below ${PATHS.audits}/`, `${PATHS.audits}/sub`],
    [`e${C(0x1b)}]52;c;cHduZWQ=${C(7)}x`, record(), `e${C(0x1b)}]52;c;cHduZWQ=${C(7)}x-v0.1-2026-11-09.zip`, '0.1', '2026-11-09', 'holds a character no line can print as it is', null],
  ]) {
    const dir = tempDir('fp-zip-name-');
    fs.mkdirSync(resolve(dir, PATHS.audits), { recursive: true });
    writeText(resolve(dir, `${PATHS.audits}/a.md`), '# the main audit\n');
    writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { [key]: held } }));
    const bundle = zipAudit(dir);
    assert.deepEqual([bundle.ok, bundle.exit, bundle.reason, bundle.fix], [false, 1, why(name, key, version, date, tail), `repair ${PATHS.audits}/index.json`], JSON.stringify(key));
    if (lands) assert.equal(fs.existsSync(resolve(dir, lands)), false, `${JSON.stringify(key)}: ${lands} was written`);
    assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)).sort(), ['a.md', 'index.json'], JSON.stringify(key));
  }
  // A render continues a manifest key whose record holds this project's topic: refused before any file is written.
  const dir = makePassingProject();
  const topic = readCorpus(dir).map.topic;
  fs.mkdirSync(resolve(dir, PATHS.audits), { recursive: true });
  const manifest = JSON.stringify({ version: 1, topics: { '../../victim': { ...record('2026-11-01'), topic } } });
  writeText(resolve(dir, `${PATHS.audits}/index.json`), manifest);
  const rendered = writeAudit(dir, { date: '2026-11-10' });
  assert.deepEqual([rendered.written, rendered.refused, rendered.reason, rendered.fix], [false, true,
    `the audit's name ${PATHS.audits}/../../victim-v0.2-2026-11-10.md, made of the manifest's key "../../victim" this topic's audits are held under, ${outside} - refusing to write it`,
    `repair ${PATHS.audits}/index.json`]);
  assert.equal(fs.existsSync(resolve(dir, 'victim-v0.2-2026-11-10.md')), false, 'the audit was written outside research/audits');
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)), ['index.json'], 'a file was written before the refusal');
  assert.equal(readText(resolve(dir, `${PATHS.audits}/index.json`)), manifest, 'the manifest was rewritten');
});

// The same: the kit's other writers judge where a name lands by the real path - the capture writer refuses a link at
// its file's name and a folder that leads out of the project (`assertCapturePath`) - and a clone can hold either. The
// bundle was written through a link at its name into the file the link names (ADR-0250). requireSymlink names a host
// that refuses the link, UNSUP. On the code before, the bundle replaced the linked file.
test('a link at the bundle name is refused, and the file it names is left as it was', () => {
  const linked = tempDir('fp-zip-link-');
  fs.mkdirSync(resolve(linked, PATHS.audits), { recursive: true });
  writeText(resolve(linked, `${PATHS.audits}/a.md`), '# the main audit\n');
  writeText(resolve(linked, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { t: { topic: 't', latest: '0.1', versions: { 0.1: { date: '2026-11-09', main: `${PATHS.audits}/a.md`, subtopics: [] } } } } }));
  const target = path.join(tempDir('fp-zip-link-target-'), 'kept.txt');
  writeText(target, 'a file that was here before\n');
  requireSymlink(target, resolve(linked, `${PATHS.audits}/t-v0.1-2026-11-09.zip`), 'a link at the bundle name');
  const bundle = zipAudit(linked);
  assert.deepEqual([bundle.ok, bundle.reason, bundle.fix], [false,
    `${PATHS.audits}/t-v0.1-2026-11-09.zip is a link, and the bundle would be written where it points - refusing to write it`,
    `remove the link ${PATHS.audits}/t-v0.1-2026-11-09.zip, then run again`]);
  assert.equal(readText(target), 'a file that was here before\n', 'the bundle was written through the link');
});

// The same, for the folder: research/audits made a link out of the project - a junction here, which Windows makes with
// no privilege - took the render's audits and its manifest, and the bundle, outside the project (ADR-0250). On the code
// before, both were written there.
test('research/audits leading out of the project through a link is refused, for a render and for the bundle', () => {
  const dir = makePassingProject();
  const away = tempDir('fp-audits-away-');
  fs.rmSync(resolve(dir, PATHS.audits), { recursive: true, force: true });
  fs.symlinkSync(away, resolve(dir, PATHS.audits), 'junction');
  const rendered = writeAudit(dir, { date: '2026-11-10' });
  const folder = (what) => `${PATHS.audits}/ leads out of the project through a link - refusing to write the ${what} there`;
  assert.deepEqual([rendered.written, rendered.refused, rendered.reason], [false, true, folder('audit')]);
  assert.deepEqual(fs.readdirSync(away), [], 'the render wrote through the link');
  writeText(path.join(away, 'a.md'), '# the main audit\n');
  writeText(path.join(away, 'index.json'), JSON.stringify({ version: 1, topics: { t: { topic: 't', latest: '0.1', versions: { 0.1: { date: '2026-11-09', main: `${PATHS.audits}/a.md`, subtopics: [] } } } } }));
  const zipped = zipAudit(dir);
  assert.deepEqual([zipped.ok, zipped.reason, zipped.fix], [false, folder('bundle'), `make ${PATHS.audits} a folder of the project, then run again`]);
  assert.deepEqual(fs.readdirSync(away).sort(), ['a.md', 'index.json'], 'the bundle was written through the link');
});

// --- a render reads what it would write over once, and refuses what it cannot read ------------------

/** Run `fn` with the readings of `file` after the first `after` refused as another program holding it refuses one. */
function readingsRefused(file, fn, after = 0) {
  const real = fs.readFileSync;
  let seen = 0;
  fs.readFileSync = function (p, ...rest) {
    if (typeof p === 'string' && path.resolve(p) === path.resolve(file) && (seen += 1) > after) {
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  try { return { result: fn(), refusal: null, seen }; } catch (err) { return { result: null, refusal: err, seen }; } finally { fs.readFileSync = real; }
}

/** A passing project whose topic holds three audits, v0.1 to v0.3, each from a build intent of its own. */
function threeVersions() {
  const dir = makePassingProject();
  for (const [date, word] of [['2026-11-01', 'one'], ['2026-11-05', 'two'], ['2026-11-08', 'three']]) {
    corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, `deserves it, ${word}.`));
    const out = writeAudit(dir, { date, env: {} });
    assert.equal(out.written, true, `the premise: ${date}: ${out.reason}`);
  }
  corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, 'deserves it, four.'));
  return dir;
}

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10), and found sweeping it again: a render read an
// audit already at its name, and the manifest, with readers that answered "nothing" for a reading another program
// refused for a moment. An audit it could not read was refused as "these bytes differ"; a manifest it could not read
// was `{}`, readable and empty, so the render started the topic at v0.1 again - a second, different v0.1 - and wrote
// index.json back holding that one version, v0.1 to v0.3 gone, whichever of its four readings was refused. The manifest
// is now read once under the lock, every audit already at its name before the first is written, and one that is there
// and cannot be read is refused, FILE_UNREADABLE, with nothing written (ADR-0252, amended). On the code before, the
// audit was refused in other words and the manifest was written back.
test('a render refuses what it cannot read: an audit already there is not "these bytes differ", and the manifest is never written back without its versions', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-11-10', env: {} });
  const main = resolve(dir, first.main);
  const audit = fs.readFileSync(main, 'utf8');
  const again = readingsRefused(main, () => writeAudit(dir, { date: '2026-11-10', force: true, env: {} }));
  assert.ok(again.seen >= 1, 'the premise: no reading of the audit was refused');
  assert.equal(again.refusal?.code, 'FILE_UNREADABLE', again.refusal?.message ?? JSON.stringify(again.result));
  assert.match(again.refusal.message, /fixture-topic-v0\.1-2026-11-10\.md cannot be read \(EBUSY\) - another program may be holding it/);
  assert.equal(fs.readFileSync(main, 'utf8'), audit);

  for (const after of [0, 1]) {
    const held = threeVersions();
    const manifest = resolve(held, `${PATHS.audits}/index.json`);
    const before = fs.readFileSync(manifest, 'utf8');
    const audits = fs.readdirSync(resolve(held, PATHS.audits)).sort();
    const label = after ? 'every reading after the first refused' : 'every reading refused';
    const out = readingsRefused(manifest, () => writeAudit(held, { date: '2026-11-10', env: {} }), after);
    assert.ok(out.seen > after, `${label}: the premise: no reading of the manifest was refused`);
    assert.equal(fs.readFileSync(manifest, 'utf8'), before, `${label}: the manifest was written back after a reading another program refused`);
    assert.deepEqual(fs.readdirSync(resolve(held, PATHS.audits)).sort(), audits, `${label}: an audit was written`);
    assert.equal(out.refusal?.code, 'FILE_UNREADABLE', `${label}: ${out.refusal?.message ?? JSON.stringify(out.result)}`);
    assert.match(out.refusal.message, /index\.json cannot be read \(EBUSY\) - another program may be holding it/, label);
    // The other program lets go: the chain continues.
    const next = writeAudit(held, { date: '2026-11-10', env: {} });
    assert.equal(next.version, '0.4', `${label}: ${JSON.stringify(next)}`);
    assert.deepEqual(listVersions(held).topics.map((t) => t.versions), [['0.1', '0.2', '0.3', '0.4']], label);
  }
});

// The re-review of d747660 (2026-11-10), C50-F1: a name holding a character Windows does not allow in a file name but
// `printable` prints - `:` anywhere but in a one-letter drive, `*?"<>|` - passed every rule, and on Windows the write
// died with Node's EINVAL or ENOENT and its stack: a key `ab:c` left an empty `.ab` in research/audits, the stream NTFS
// reads the scratch name as, and a timestamp date `2026-09-14T10:00:00.000Z` failed the same way. Such a name is
// refused before anything is written, on every platform, in words that name the character (ADR-0250, amended). On the
// code before, each threw on Windows and was written elsewhere.
test('a manifest key, version or date holding a character Windows does not allow in a file name is refused before the write, on every platform', () => {
  const BS = String.fromCharCode(92);
  const record = (date = '2026-11-09', latest = '0.1') => ({ topic: 't', latest, versions: { [latest]: { date, fingerprint: 'x', main: `${PATHS.audits}/a.md`, subtopics: [] } } });
  const words = { ':': 'a colon', '*': 'an asterisk', '?': 'a question mark', '"': 'a double quote', '<': 'a less-than sign', '>': 'a greater-than sign', '|': 'a vertical bar', [BS]: 'a backslash' };
  const audits = (key, held) => {
    const dir = tempDir('fp-zip-windows-');
    fs.mkdirSync(resolve(dir, PATHS.audits), { recursive: true });
    writeText(resolve(dir, `${PATHS.audits}/a.md`), '# the main audit\n');
    writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { [key]: held } }));
    return dir;
  };
  for (const [key, held, character] of [
    ['ab:c', record(), ':'], [':c', record(), ':'], ['t', record('2026-09-14T10:00:00.000Z'), ':'], ['v', record('2026-11-09', '0:1'), ':'],
    ['a*b', record(), '*'], ['a?b', record(), '?'], ['a"b', record(), '"'], ['a<b', record(), '<'], ['a>b', record(), '>'], ['a|b', record(), '|'],
  ]) {
    const dir = audits(key, held);
    const version = held.latest;
    const date = held.versions[version].date;
    let bundle;
    try { bundle = zipAudit(dir); } catch (err) { bundle = { threw: `${err.code} ${err.message}` }; }
    assert.deepEqual([bundle.ok, bundle.exit, bundle.reason, bundle.fix], [false, 1,
      `the bundle's name ${PATHS.audits}/${key}-v${version}-${date}.zip, made of the manifest's key "${key}", its version "${version}" and the date "${date}", holds ${words[character]} (${character}), a character Windows does not allow in a file name - refusing to write it`,
      `repair ${PATHS.audits}/index.json`], `${JSON.stringify(key)}: ${bundle.threw ?? ''}`);
    assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)).sort(), ['a.md', 'index.json'], `${JSON.stringify(key)}: a file was left in research/audits`);
  }
  // A backslash is a separator on Windows, so the name leaves research/audits there; elsewhere it is a character.
  const bundle = zipAudit(audits(`a${BS}b`, record()));
  assert.equal(bundle.ok, false, `a key holding a backslash was bundled: ${bundle.file}`);
  assert.ok(bundle.reason.endsWith(process.platform === 'win32' ? `puts it in a folder below ${PATHS.audits}/ - refusing to write it`
    : `holds a backslash (${BS}), a character Windows does not allow in a file name - refusing to write it`), bundle.reason);
  // A render continuing such a key: refused before any file is written.
  const project = makePassingProject();
  const topic = readCorpus(project).map.topic;
  fs.mkdirSync(resolve(project, PATHS.audits), { recursive: true });
  const manifest = JSON.stringify({ version: 1, topics: { 'ab:c': { ...record('2026-11-01'), topic } } });
  writeText(resolve(project, `${PATHS.audits}/index.json`), manifest);
  let rendered;
  try { rendered = writeAudit(project, { date: '2026-11-10' }); } catch (err) { rendered = { threw: `${err.code} ${err.message}` }; }
  assert.deepEqual([rendered.written, rendered.refused, rendered.reason, rendered.fix], [false, true,
    `the audit's name ${PATHS.audits}/ab:c-v0.2-2026-11-10.md, made of the manifest's key "ab:c" this topic's audits are held under, holds a colon (:), a character Windows does not allow in a file name - refusing to write it`,
    `repair ${PATHS.audits}/index.json`], rendered.threw ?? '');
  assert.deepEqual(fs.readdirSync(resolve(project, PATHS.audits)), ['index.json'], 'a file was written before the refusal');
  assert.equal(readText(resolve(project, `${PATHS.audits}/index.json`)), manifest, 'the manifest was rewritten');
});

// The re-review of d747660 (2026-11-10), C50-F2: a link at research/audits/index.json was refused with "remove the link
// research/audits/index.json, then run again". Followed, the next render found no manifest and started the topic at
// v0.1 again - a second, different v0.1 - and --list lost v0.1 to v0.3. The manifest's remedy now keeps the history it
// names: replace the link with the file it names (ADR-0250, amended). A link that names nothing is still removed.
// requireSymlink names a host that refuses the link, UNSUP. On the code before, the remedy said "remove the link".
// The peer's re-review of 8657276 (2026-11-13), C54-F1, narrowed it: "replace" is offered only for a manifest of this
// project, which the words name - one outside it may be another project's, or no manifest at all (the test below) - and
// a link to anything else is removed (ADR-0250, amended 2026-11-13).
test('a link at index.json is refused with a remedy that keeps the topic\'s history: replaced with the file it names, the next render is v0.4', () => {
  const dir = threeVersions();
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const kept = path.join(dir, 'history', 'index.json');
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.renameSync(manifest, kept);
  requireSymlink(kept, manifest, 'a link at research/audits/index.json');
  const linked = writeAudit(dir, { date: '2026-11-10', env: {} });
  assert.deepEqual([linked.written, linked.refused, linked.reason, linked.fix], [false, true,
    `${PATHS.audits}/index.json is a link, and the manifest would be written where it points - refusing to write it`,
    `replace the link ${PATHS.audits}/index.json with the file it names, history/index.json, then run again`]);
  // The same manifest outside the project is not this project's to take in: the link is removed.
  const shared = path.join(tempDir('fp-shared-manifest-'), 'index.json');
  fs.copyFileSync(kept, shared);
  fs.rmSync(manifest);
  requireSymlink(shared, manifest, 'a link at research/audits/index.json');
  assert.equal(writeAudit(dir, { date: '2026-11-10', env: {} }).fix, `remove the link ${PATHS.audits}/index.json, then run again`);
  // The project's own, followed as worded.
  fs.rmSync(manifest);
  fs.copyFileSync(kept, manifest);
  const next = writeAudit(dir, { date: '2026-11-10', env: {} });
  assert.equal(next.version, '0.4', JSON.stringify(next));
  assert.deepEqual(listVersions(dir).topics.map((t) => [t.latest, t.versions]), [['0.4', ['0.1', '0.2', '0.3', '0.4']]]);
  // A link that names nothing holds no history: it is removed.
  const dangling = threeVersions();
  const at = resolve(dangling, `${PATHS.audits}/index.json`);
  fs.rmSync(at);
  requireSymlink(path.join(tempDir('fp-gone-'), 'index.json'), at, 'a dangling link at research/audits/index.json');
  assert.equal(writeAudit(dangling, { date: '2026-11-10', env: {} }).fix, `remove the link ${PATHS.audits}/index.json, then run again`);
});

// The phase-2 review of the locks, round 8 (2026-11-15), F1: the manifest a link at index.json names was parsed with
// JSON.parse, so the project's own manifest saved with a byte-order mark - which every reader of the family reads past
// (ADR-0250, amended 2026-11-13) - was no manifest to the remedy, which said "remove the link"; followed, the next render
// started the topic at v0.1 again. It is parsed as the manifest itself is read. requireSymlink names a host that refuses
// the link, UNSUP. On the code before, the remedy said "remove the link".
test('a link at index.json to the project\'s manifest saved with a byte-order mark is told to be replaced with it, which keeps the history', () => {
  const dir = threeVersions();
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const kept = path.join(dir, 'history', 'index.json');
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, `${String.fromCharCode(0xfeff)}${fs.readFileSync(manifest, 'utf8')}`);
  fs.rmSync(manifest);
  requireSymlink(kept, manifest, 'a link at research/audits/index.json');
  const linked = writeAudit(dir, { date: '2026-11-10', env: {} });
  assert.deepEqual([linked.written, linked.refused, linked.fix], [false, true,
    `replace the link ${PATHS.audits}/index.json with the file it names, history/index.json, then run again`], JSON.stringify(linked));
  // Followed as worded, the history is kept: the next render is v0.4.
  fs.rmSync(manifest);
  fs.copyFileSync(kept, manifest);
  const next = writeAudit(dir, { date: '2026-11-10', env: {} });
  assert.equal(next.version, '0.4', JSON.stringify(next));
});

// The peer's re-review of 8657276 (2026-11-13), C54-F1: "replace the link research/audits/index.json with the file it
// names" was offered for any file the link named. Over a link to the machine config, followed as worded, the config was
// copied into the project, and the render read it as `{ ...emptyManifest(), ...parsed }` and wrote it back with the
// search key in it - into a file the collector's next step adds to git. A link to a file that is no manifest of this
// project is removed now, and the render writes back the manifest's own fields and nothing else (ADR-0250, amended
// 2026-11-13). The key is a fake. On the code before, the remedy said "replace", and the key was written back.
test('a link at index.json to a file that is no manifest of this project is removed, and the render writes back no field but the manifest\'s', () => {
  const FAKE = 'fake-search-key-for-a-test';
  const config = `${JSON.stringify({ role: 'collector', serpapiKey: FAKE }, null, 2)}\n`;
  for (const [label, place] of [
    ['the machine config, outside the project', () => path.join(tempDir('fp-machine-config-'), 'fetchproof.config.json')],
    ['a copy of it inside the project', (dir) => path.join(dir, 'notes', 'fetchproof.config.json')],
  ]) {
    const dir = makePassingProject();
    const target = place(dir);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    writeText(target, config);
    const manifest = resolve(dir, `${PATHS.audits}/index.json`);
    fs.mkdirSync(path.dirname(manifest), { recursive: true });
    requireSymlink(target, manifest, 'a link at research/audits/index.json');
    const linked = writeAudit(dir, { date: '2026-11-10', env: {} });
    assert.deepEqual([linked.written, linked.refused, linked.fix], [false, true, `remove the link ${PATHS.audits}/index.json, then run again`], label);
    assert.equal(readText(target), config, `${label}: the file the link names was written`);
    // Copied in all the same - as the old words said, or by hand: the render keeps none of its other fields.
    fs.rmSync(manifest);
    fs.copyFileSync(target, manifest);
    const rendered = writeAudit(dir, { date: '2026-11-10', env: {} });
    assert.equal(rendered.written, true, `${label}: ${rendered.reason}`);
    const written = readText(manifest);
    assert.ok(!written.includes(FAKE), `${label}: the render wrote the key back into the project:\n${written}`);
    assert.deepEqual(Object.keys(JSON.parse(written)).sort(), ['topics', 'version'], label);
  }
});

// The re-review of d747660 (2026-11-10), C50-F3: the refusal said "puts it in a folder below research/audits/" of a name
// that lands in research/audits itself under another name - a date `x/../y`, a key `E:x` on drive E: - and, with
// research/ linked out of the project and research/audits a folder in it, told the operator to "make research/audits a
// folder of the project", which it already was. The words name where the name lands, and the link the folder leads out
// through (ADR-0250, amended). On the code before, both said otherwise.
test('a name that lands in research/audits itself is not said to go to a folder below, and the folder refusal names the link it leads out through', () => {
  const record = (date = '2026-11-09') => ({ topic: 't', latest: '0.1', versions: { 0.1: { date, fingerprint: 'x', main: `${PATHS.audits}/a.md`, subtopics: [] } } });
  const audits = (dir, key, held) => {
    fs.mkdirSync(resolve(dir, PATHS.audits), { recursive: true });
    writeText(resolve(dir, `${PATHS.audits}/a.md`), '# the main audit\n');
    writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { [key]: held } }));
    return dir;
  };
  const why = (name, key, date, tail) => `the bundle's name ${PATHS.audits}/${name}, made of the manifest's key "${key}", its version "0.1" and the date "${date}", ${tail} - refusing to write it`;
  const dotdot = zipAudit(audits(tempDir('fp-zip-same-'), 't', record('x/../y')));
  assert.equal(dotdot.reason, why('t-v0.1-x/../y.zip', 't', 'x/../y', `resolves to another file of ${PATHS.audits}/ (y.zip)`));
  const sameDrive = tempDir('fp-zip-drive-');
  // The scratch's own drive on Windows, a letter all the same where a root has none: the key was `/:x` there, and the test red on every
  // Linux and macOS (the review from six points of view, 2026-12-24, F-3).
  const letter = path.parse(path.resolve(sameDrive)).root.replace(/[^a-z].*$/i, '') || 'C';
  const drive = `${letter}:x`;
  const driveKey = zipAudit(audits(sameDrive, drive, record()));
  assert.equal(driveKey.reason, why(`${drive}-v0.1-2026-11-09.zip`, drive, '2026-11-09', process.platform === 'win32'
    ? `resolves to another file of ${PATHS.audits}/ (x-v0.1-2026-11-09.zip)` : 'holds a colon (:), a character Windows does not allow in a file name'));
  // The drive letter in lower case is the same drive, as Windows compares it: `e:x` on drive E: was still said to go to
  // a folder below (the peer's re-review of 8657276, 2026-11-13, C54-F3).
  const lowerDrive = tempDir('fp-zip-drive-lower-');
  const lower = `${letter.toLowerCase()}:x`;
  const lowerKey = zipAudit(audits(lowerDrive, lower, record()));
  assert.equal(lowerKey.reason, why(`${lower}-v0.1-2026-11-09.zip`, lower, '2026-11-09', process.platform === 'win32'
    ? `resolves to another file of ${PATHS.audits}/ (x-v0.1-2026-11-09.zip)` : 'holds a colon (:), a character Windows does not allow in a file name'));
  // research/ a link out of the project - a junction here, which Windows makes with no privilege - and research/audits a
  // folder of what it names.
  const away = audits(tempDir('fp-research-away-'), 't', record());
  const dir = tempDir('fp-research-linked-');
  fs.symlinkSync(path.join(away, 'research'), path.join(dir, 'research'), 'junction');
  const zipped = zipAudit(dir);
  assert.deepEqual([zipped.ok, zipped.reason, zipped.fix], [false,
    'research/ leads out of the project through a link - refusing to write the bundle there', 'make research a folder of the project, then run again']);
  assert.deepEqual(fs.readdirSync(resolve(away, PATHS.audits)).sort(), ['a.md', 'index.json'], 'the bundle was written through the link');
});
/**
 * How a path is spelled in the GLOBALROOT form, its volume found by reading `probe` (holding `text`) through each device;
 * a junction whose target is so spelled Node reads as a plain folder, and the system resolves where it leads. The device
 * forms are Windows's: elsewhere a path as it is, and a junction is a directory link, of which the same is asked.
 */
function deviceSpelling(probe, text) {
  if (process.platform === 'win32') {
    const BS = String.fromCharCode(92);
    const device = (p, n) => [`${BS}${BS}?`, 'GLOBALROOT', 'Device', `HarddiskVolume${n}`, path.resolve(p).slice(3)].join(BS);
    let volume = null;
    for (let n = 1; n <= 64 && volume === null; n += 1) {
      try { if (fs.readFileSync(device(probe, n), 'utf8') === text) volume = n; } catch { /* not this one */ }
    }
    requireCapability(volume, 'DEVICE-PATH-NOT-FOUND', `${probe} is reached through no HarddiskVolume device, so no path can be spelled in the device form`);
    return (p) => device(p, volume);
  }
  return (p) => path.resolve(p);
}

/** Removes the links `made` names, never walking into one: Node reads a junction to a device-form target as a folder. */
function unmakeLinks(made) {
  for (const at of [...made].reverse()) {
    try { const s = fs.lstatSync(at); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(at); else fs.unlinkSync(at); } catch { /* gone */ }
  }
}

// The peer's re-review of 4b2f412 (2026-11-15), C75-F3 and C75-F8: a junction whose target is spelled in the volume-GUID
// or GLOBALROOT form, which Node reads as a plain folder, was judged by Node's look alone in two places of the family. At
// research, to a copy of it outside the project, the render and the bundle were refused naming research/audits, already
// a folder, so the step could not end the refusal; at the bundle's name it was no link, and the bundle's write failed on
// it. Both are judged as the kit's one rule judges them (`leadsOut`, ADR-0250, amended 2026-11-15): the link named, and
// nothing written through it.
test('a junction Node reads as a folder, at research or at the bundle\'s name, is named as the link it is, and nothing is written through it', () => {
  const away = tempDir('fp-audit-device-away-');
  writeText(path.join(away, 'probe.txt'), 'outside');
  const spell = deviceSpelling(path.join(away, 'probe.txt'), 'outside');
  const made = [];
  const junction = (target, at) => { fs.symlinkSync(target, at, 'junction'); made.push(at); };
  try {
    const dir = makePassingProject();
    const copy = path.join(away, 'research-copy');
    fs.cpSync(resolve(dir, 'research'), copy, { recursive: true });
    fs.rmSync(resolve(dir, 'research'), { recursive: true, force: true });
    junction(spell(copy), resolve(dir, 'research'));
    const before = fs.readdirSync(copy).sort();
    const rendered = writeAudit(dir, { date: '2026-11-15', env: {} });
    const zipped = zipAudit(dir);
    const folder = (what) => `research/ leads out of the project through a link - refusing to write the ${what} there`;
    assert.deepEqual([rendered.written, rendered.reason, rendered.fix], [false, folder('audit'), 'make research a folder of the project, then run again']);
    assert.deepEqual([zipped.ok, zipped.reason, zipped.fix], [false, folder('bundle'), 'make research a folder of the project, then run again']);
    assert.deepEqual(fs.readdirSync(copy).sort(), before, 'something was written into the copy outside the project');

    const bundled = tempDir('fp-zip-device-');
    writeText(resolve(bundled, `${PATHS.audits}/a.md`), '# the main audit\n');
    writeText(resolve(bundled, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { t: { topic: 't', latest: '0.1', versions: { 0.1: { date: '2026-11-09', main: `${PATHS.audits}/a.md`, subtopics: [] } } } } }));
    const kept = path.join(away, 'kept');
    writeText(path.join(kept, 'a.txt'), 'a file that was here before\n');
    junction(spell(kept), resolve(bundled, `${PATHS.audits}/t-v0.1-2026-11-09.zip`));
    let bundle;
    try { bundle = zipAudit(bundled); } catch (err) { bundle = { threw: `${err.code}: ${err.message}` }; }
    assert.deepEqual([bundle.ok, bundle.reason, bundle.fix], [false,
      `${PATHS.audits}/t-v0.1-2026-11-09.zip is a link, and the bundle would be written where it points - refusing to write it`,
      `remove the link ${PATHS.audits}/t-v0.1-2026-11-09.zip, then run again`], bundle.threw ?? JSON.stringify(bundle));
    assert.deepEqual(fs.readdirSync(kept), ['a.txt'], 'the bundle was written through the junction');
  } finally {
    unmakeLinks(made);
  }
});

// The same review, C75-F1: a link at index.json to a manifest reached through such a junction - the rule calling it
// outside - was read whole by the remedy's own check, Node's real path first, and offered as the file to put in the link's
// place; followed, the topics of a manifest outside the project came in. The file the link names is judged by the rule
// before a byte of it is read (`linkedManifest`): the link is removed, and the manifest outside is never read.
// requireSymlink names a host that refuses a file link, UNSUP.
test('a link at index.json to a manifest reached through a junction Node reads as a folder is removed, and that manifest is never read', () => {
  const away = tempDir('fp-manifest-device-away-');
  writeText(path.join(away, 'probe.txt'), 'outside');
  const spell = deviceSpelling(path.join(away, 'probe.txt'), 'outside');
  const elsewhere = path.join(away, 'index.json');
  writeText(elsewhere, `${JSON.stringify({ version: 1, topics: { elsewhere: { topic: 'elsewhere', latest: '0.1', versions: {} } } }, null, 2)}\n`);
  const dir = makePassingProject();
  const audits = resolve(dir, PATHS.audits);
  fs.mkdirSync(audits, { recursive: true });
  const other = path.join(audits, 'other');
  const manifest = path.join(audits, 'index.json');
  const made = [];
  try {
    fs.symlinkSync(spell(away), other, 'junction');
    made.push(other);
    requireSymlink(path.join(other, 'index.json'), manifest, 'a link at research/audits/index.json');
    made.push(manifest);
    const reads = [];
    const read = fs.readFileSync;
    fs.readFileSync = function counted(p, ...rest) { if (typeof p === 'string') reads.push(path.resolve(p)); return read.call(this, p, ...rest); };
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-15', env: {} }); } finally { fs.readFileSync = read; }
    assert.deepEqual([rendered.written, rendered.reason, rendered.fix], [false,
      `${PATHS.audits}/index.json is a link, and the manifest would be written where it points - refusing to write it`,
      `remove the link ${PATHS.audits}/index.json, then run again`], JSON.stringify(rendered));
    const ofManifest = reads.filter((p) => [path.resolve(manifest), path.resolve(other, 'index.json'), path.resolve(elsewhere)].includes(p));
    assert.deepEqual(ofManifest, [], 'the manifest outside the project was read');
  } finally {
    unmakeLinks(made);
  }
});
// The same review, C75-F8: `readAuditFile`'s second check - is the audit inside research/audits by its real path - was
// Node's walk of each side alone: from a working folder spelled as the share of its own drive, an audit behind an
// in-project junction resolved to the drive's spelling, and was refused as outside research/audits by --show and by the
// bundle. It asks by the kit's one rule's pair (`realInside`, ADR-0270, amended 2026-11-15). On Windows where the share
// answers; elsewhere, and where it does not, the project's own spelling, of which the same is asked.
test('an audit behind an in-project junction, from a working folder spelled as the share of its drive, is bundled as the project\'s own', () => {
  const dir = tempDir('fp-zip-share-');
  const store = resolve(dir, `${PATHS.audits}/store`);
  writeText(path.join(store, 'a.md'), '# the main audit\n');
  writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { t: { topic: 't', latest: '0.1', versions: { 0.1: { date: '2026-11-09', main: `${PATHS.audits}/kept/a.md`, subtopics: [] } } } } }));
  fs.symlinkSync(store, resolve(dir, `${PATHS.audits}/kept`), process.platform === 'win32' ? 'junction' : 'dir');
  const BS = String.fromCharCode(92);
  const share = process.platform === 'win32'
    ? [`${BS}${BS}localhost`, `${path.resolve(dir)[0]}${String.fromCharCode(36)}`, path.resolve(dir).slice(3)].join(BS) : '';
  const root = share && fs.existsSync(share) ? share : dir;
  const bundle = zipAudit(root);
  assert.equal(bundle.ok, true, `from ${root}: ${bundle.reason} ${bundle.fix ?? ''}`);
});



// The peer's re-review of 8657276 (2026-11-13), C54-F2: two subtopic rows whose IDs make one audit name - a row pasted
// twice (the gate fails the duplicate ID, so under --force), or two IDs that differ only past the name's cut, under a
// passing gate - were each judged against the disk before either was written, so both were written, the second over
// the first, and the manifest and the bundle named the file twice, under exit 0. The render refuses before anything is
// written, naming both rows (ADR-0250, amended 2026-11-13).
// The peer's re-review of 364f88c (2026-11-13), C61-F4: the rule the remedy gave - "the ID's letters and digits, in lower
// case, the first 28 characters of them" - is not the one the name follows: the cut counts a hyphen, and drops a hyphen it
// ends on, so IDs the rule called distinct made one name (the last two cases). The remedy words the rule as `makeSlug`
// applies it, and names the name both IDs make (ADR-0250, amended 2026-11-13). On the code before, the words were the rule's.
test('two subtopic rows whose IDs make one audit name are refused before anything is written, naming both', () => {
  const LONG = 'ACCESSMODELANDAUTHENTICATION';
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const [label, ids, force] of [['a row pasted twice', ['D-1', 'D-1'], true], ['two IDs that differ past the cut', [`${LONG}-1`, `${LONG}-2`], false],
    ['27 letters and a hyphen, which the cut counts and then drops', [`${LETTERS}A-1`, `${LETTERS}A-2`], false],
    ['26 letters, a hyphen and two digits', [`${LETTERS}-12`, `${LETTERS}-13`], false]]) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.map, (text) => text.replace('| D-1 |', `| ${ids[0]} |`).replace('| D-2 |', `| ${ids[1]} |`));
    const name = `${PATHS.audits}/${makeSlug(readCorpus(dir).map.topic)}-${makeSlug(ids[0], 'row', SUBTOPIC_SLUG)}-v0.1-2026-11-10.md`;
    const rendered = writeAudit(dir, { date: '2026-11-10', force, env: {} });
    assert.deepEqual([rendered.written, rendered.refused, rendered.reason, rendered.fix], [false, true,
      `the subtopic rows ${ids[0]} and ${ids[1]} of ${PATHS.map} make one audit name, ${name} - refusing to write it, as the second would write over the first`,
      `give each subtopic row of ${PATHS.map} an ID that makes a name of its own - both make "${makeSlug(ids[0], 'row', SUBTOPIC_SLUG)}": an audit's name `
        + 'takes the ID in lower case, each run of characters other than letters and digits as one hyphen, '
        + `cut at ${SUBTOPIC_SLUG} characters, a hyphen at either end dropped - then run again`], label);
    const audits = resolve(dir, PATHS.audits);
    assert.deepEqual(fs.existsSync(audits) ? fs.readdirSync(audits) : [], [], `${label}: a file was written`);
  }
});

// The peer's re-review of 8657276 (2026-11-13), C54-F4: a manifest key of about 236 characters made a name longer than
// a file name may be. On Windows the write died with Node's ENOENT and its stack; on Linux the reading before it was
// refused as a held file. A name longer than 255 bytes is refused by name before anything is written, on every
// platform (ADR-0250, amended 2026-11-13). On the code before, each threw.
test('a manifest key that makes a name longer than a file name may be is refused by name before the write, on every platform', () => {
  const key = 'a'.repeat(250);
  const record = { topic: 't', latest: '0.1', versions: { 0.1: { date: '2026-11-09', fingerprint: 'x', main: `${PATHS.audits}/a.md`, subtopics: [] } } };
  const dir = tempDir('fp-zip-long-');
  fs.mkdirSync(resolve(dir, PATHS.audits), { recursive: true });
  writeText(resolve(dir, `${PATHS.audits}/a.md`), '# the main audit\n');
  writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics: { [key]: record } }));
  let bundle;
  try { bundle = zipAudit(dir); } catch (err) { bundle = { threw: `${err.code} ${err.message}` }; }
  const name = `${key}-v0.1-2026-11-09.zip`;
  assert.deepEqual([bundle.ok, bundle.exit, bundle.reason, bundle.fix], [false, 1,
    `the bundle's name ${PATHS.audits}/${name}, made of the manifest's key "${key}", its version "0.1" and the date "2026-11-09", `
      + `is ${Buffer.byteLength(name, 'utf8')} bytes long, more than the 255 most filesystems allow in a file name - refusing to write it`,
    `repair ${PATHS.audits}/index.json`], bundle.threw ?? '');
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)).sort(), ['a.md', 'index.json'], 'a file was left in research/audits');
  // A render continuing such a key: refused by name before any file is written.
  const project = makePassingProject();
  const topic = readCorpus(project).map.topic;
  fs.mkdirSync(resolve(project, PATHS.audits), { recursive: true });
  const manifest = JSON.stringify({ version: 1, topics: { [key]: { ...record, topic } } });
  writeText(resolve(project, `${PATHS.audits}/index.json`), manifest);
  let rendered;
  try { rendered = writeAudit(project, { date: '2026-11-10' }); } catch (err) { rendered = { threw: `${err.code} ${err.message}` }; }
  const main = `${key}-v0.2-2026-11-10.md`;
  assert.deepEqual([rendered.written, rendered.refused, rendered.reason], [false, true,
    `the audit's name ${PATHS.audits}/${main}, made of the manifest's key "${key}" this topic's audits are held under, `
      + `is ${Buffer.byteLength(main, 'utf8')} bytes long, more than the 255 most filesystems allow in a file name - refusing to write it`], rendered.threw ?? '');
  assert.deepEqual(fs.readdirSync(resolve(project, PATHS.audits)), ['index.json'], 'a file was written before the refusal');
  assert.equal(readText(resolve(project, `${PATHS.audits}/index.json`)), manifest, 'the manifest was rewritten');
});

// The peer's re-review of 364f88c (2026-11-13), C61-F5: index.json was read through a link before the link was judged, and
// a file there that was no JSON was refused as a corrupt manifest in JSON.parse's own words, which quote the text - its
// first characters. A clone carrying a link at research/audits/index.json to a key file beside it printed part of the key,
// and `audit` read it so before every command. The link is judged first now: a file outside the project by its real path
// is read by no command of the family, the render refuses it as a link and the bundle as no file of the project; a
// manifest of the project that does not parse is said to, and where, never what it holds (ADR-0250, amended 2026-11-13).
// The secret is a fake, and not key-shaped.
test('a link at index.json to a file outside the project is never read, and a manifest that does not parse is never quoted', () => {
  const FAKE = 'not-a-key-fake-value';
  const dir = makePassingProject();
  const secret = path.join(tempDir('fp-beside-the-clone-'), 'secret.env');
  writeText(secret, `FAKE_SECRET=${FAKE}\n`);
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  requireSymlink(secret, manifest, 'a link at research/audits/index.json');
  const named = fs.realpathSync(secret);
  const real = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (p, ...rest) {
    let at = '';
    try { at = fs.realpathSync(String(p)); } catch { /* not there */ }
    if (at === named) reads += 1;
    return real.call(this, p, ...rest);
  };
  let listed;
  let rendered;
  let zipped;
  try {
    listed = listVersions(dir);
    rendered = writeAudit(dir, { date: '2026-11-13', env: {} });
    zipped = zipAudit(dir);
  } finally { fs.readFileSync = real; }
  assert.equal(reads, 0, 'the file the link names was read');
  assert.deepEqual(listed, { known: [], topics: [] });
  assert.deepEqual([rendered.written, rendered.refused, rendered.reason, rendered.fix], [false, true,
    `${PATHS.audits}/index.json is a link, and the manifest would be written where it points - refusing to write it`,
    `remove the link ${PATHS.audits}/index.json, then run again`]);
  assert.deepEqual([zipped.ok, zipped.exit, zipped.reason, zipped.fix], [false, 1,
    `${PATHS.audits}/index.json is not a file of this project by its real path - refusing to read it`,
    `make ${PATHS.audits}/index.json a file of the project, then run again`]);
  assert.equal(readText(secret), `FAKE_SECRET=${FAKE}\n`, 'the file the link names was written');
  // A manifest of the project that does not parse: said by line and column where JSON.parse gives them, and none of its text.
  const tail = '. Refusing to render: treating a corrupt manifest as an empty one restarts the version count and overwrites an immutable audit.';
  for (const [text, where] of [[`FAKE_SECRET=${FAKE}\n`, null], [`{"version": 1, "topics": {} ${FAKE}}\n`, ' (at line 1, column 29)']]) {
    fs.rmSync(manifest);
    writeText(manifest, text);
    const corrupt = writeAudit(dir, { date: '2026-11-13', env: {} });
    const head = `${manifest} does not parse as JSON`;
    assert.ok(corrupt.reason?.startsWith(head) && corrupt.reason.endsWith(tail), corrupt.reason);
    const middle = corrupt.reason.slice(head.length, corrupt.reason.length - tail.length);
    if (where !== null) assert.equal(middle, where);
    else assert.ok(middle === '' || /^ [(]at line [0-9]+, column [0-9]+[)]$/.test(middle), corrupt.reason);
    for (const quoted of ['FAKE', 'not-a-key', 'SECRET']) assert.ok(!corrupt.reason.includes(quoted), corrupt.reason);
  }
});

// The peer's re-review of 364f88c (2026-11-13), C61-F6: a topic record that was null made `listVersions` throw a TypeError,
// and bin/audit.mjs asks it before every command of the family: a render, --list, --show and --zip each died with a stack.
// A record that is not an object, or whose versions are not one, is a manifest that does not parse as one: the readers
// read no audits from it, and the render refuses it naming the record's key (ADR-0250, amended 2026-11-13).
test('a topic record that is not an object is refused by its key, and no command of the family throws on it', () => {
  for (const [label, record, why] of [
    ['null', null, 'its record of "old" is JSON null, not an object'],
    ['an array', [], 'its record of "old" is a JSON array, not an object'],
    ['versions a number', { topic: 'old', versions: 5 }, 'the versions of its record of "old" are a JSON number, not an object'],
  ]) {
    const dir = makePassingProject();
    const manifest = resolve(dir, `${PATHS.audits}/index.json`);
    fs.mkdirSync(path.dirname(manifest), { recursive: true });
    const text = JSON.stringify({ version: 1, topics: { old: record } });
    writeText(manifest, text);
    assert.deepEqual(listVersions(dir), { known: [], topics: [] }, label);
    assert.equal(resolveVersion(dir, 'old'), null, label);
    assert.equal(zipAudit(dir).ok, false, label);
    const rendered = writeAudit(dir, { date: '2026-11-13', env: {} });
    assert.deepEqual([rendered.written, rendered.reason], [false,
      `${manifest} does not parse (${why}). Refusing to render: treating a corrupt manifest as an empty one restarts the version count and overwrites an immutable audit.`], label);
    assert.equal(readText(manifest), text, `${label}: the manifest was rewritten`);
  }
});

// The peer's re-review of 364f88c (2026-11-13), C61-F1: to know every audit the manifest records, the render asked
// `versionIn` for each version, and for a record of the 2026-09-14 shape - its subtopics under the topic, each with
// versions of its own - `versionIn` rebuilt the subtopic list every time: versions times subtopics, inside the collector's
// lock, for a manifest a clone carries (4,000 versions took 17 s). The files are gathered in one pass. Counted, not timed:
// the walks of the record's subtopic list in one render, the same for 10 versions as for 400.
test('a render walks an old-shape record\'s subtopics a fixed number of times, however many versions it holds', () => {
  const walksFor = (versions) => {
    const dir = makePassingProject();
    const recorded = {};
    const subtopics = {};
    for (let n = 1; n <= versions; n += 1) {
      recorded[`0.${n}`] = { date: '2026-09-14', fingerprint: `f${n}`, file: `old-v0.${n}-2026-09-14.md` };
      subtopics[`D-${n}`] = { versions: { [`0.${n}`]: { file: `old-d-${n}-v0.${n}-2026-09-14.md` } } };
    }
    const manifest = resolve(dir, `${PATHS.audits}/index.json`);
    fs.mkdirSync(path.dirname(manifest), { recursive: true });
    writeText(manifest, JSON.stringify({ version: 1, topics: { old: { latest: `0.${versions}`, versions: recorded, subtopics } } }));
    const parse = JSON.parse;
    let walks = 0;
    JSON.parse = function (text, ...rest) {
      const value = parse.call(this, text, ...rest);
      const record = value?.topics?.old;
      if (record?.subtopics) record.subtopics = new Proxy(record.subtopics, { ownKeys(target) { walks += 1; return Reflect.ownKeys(target); } });
      return value;
    };
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-13', env: {} }); } finally { JSON.parse = parse; }
    assert.equal(rendered.written, true, `${versions}: ${rendered.reason}`);
    return walks;
  };
  const few = walksFor(10);
  const many = walksFor(400);
  assert.ok(few > 0 && few <= 5, `10 versions: the subtopics were walked ${few} times`);
  assert.equal(many, few, `400 versions: the subtopics were walked ${many} times, 10 versions ${few}`);
});

// The peer's re-review of 364f88c (2026-11-13), C61-F2: an audit of another topic at this render's name - the map's topic
// changed the same day to the old topic and a row's ID, "Fixture topic D-1", whose main audit takes the name of the old
// topic's audit of D-1 - was told "render without --force, which keeps it": the render just refused, refused again. The
// words name the audit there, its topic and version, and a step that ends the refusal (ADR-0250, amended 2026-11-13).
test('another topic\'s audit at the render\'s name is named as that audit, and the remedy is a step that ends the refusal', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const taken = first.subtopics.find((file) => file.includes(`${first.slug}-d-1-v0.1-`));
  assert.ok(taken, `the premise: no audit of D-1 among ${first.subtopics}`);
  const before = readText(resolve(dir, taken));
  corrupt(dir, PATHS.map, (text) => text.replace('## Topic\n\nFixture topic\n', '## Topic\n\nFixture topic D-1\n'));
  for (const force of [false, true]) {
    const refused = writeAudit(dir, { date: '2026-11-13', force, env: {} });
    assert.deepEqual([refused.written, refused.code, refused.fix], [false, 'IMMUTABLE_AUDIT',
      `${taken} is the audit of "${first.slug}" v0.1, which ${PATHS.audits}/index.json records, and this render's audit takes the same name: `
        + `change the topic line of ${PATHS.map}, or render on another day, then run again`], JSON.stringify(refused));
  }
  // Followed: another day's render is written, and the audit of D-1 stands as it was.
  const next = writeAudit(dir, { date: '2026-11-14', env: {} });
  assert.equal(next.written, true, next.reason);
  assert.equal(readText(resolve(dir, taken)), before);
});

// The remedy for a recorded audit changed since it was written (ADR-0250, amended 2026-11-15): each case is named by the
// check that finds its copy - HEAD's by `git ls-tree HEAD --`, the index's alone by `git ls-files --error-unmatch` - and
// "no copy" is said only where neither names one (the phase-2 review of the locks, round 9, 2026-11-15, F10).
function restoreWords(rel) {
  return `${PATHS.audits}/index.json records ${rel}, so it stays as it is: render without --force, which keeps it - and if it `
    + 'was changed since it was written, restore it as git holds it, line ends included: committed, where '
    + `git ls-tree HEAD -- ${rel} names it, git rm --cached --ignore-unmatch ${rel}, then `
    + `git -c core.autocrlf=false -c core.eol=lf checkout HEAD -- ${rel}; staged and not yet committed, where only `
    + `git ls-files --error-unmatch ${rel} names it (a name git add -N recorded holds no copy), delete ${rel}, then `
    + `git -c core.autocrlf=false -c core.eol=lf checkout -- ${rel} (git checkout -- ${rel} alone leaves line ends a `
    + 'checkout rewrote as they are); where neither names it, git has no copy to restore - then run again';
}

// The peer's re-review of 364f88c (2026-11-13), C61-F3: the restore the remedy named for a recorded audit changed since it
// was written - `git checkout -- <file>` - leaves a file whose line ends a checkout under core.autocrlf=true rewrote as it
// is, since git finds it unchanged; the template's line-ending pins do not reach research/audits. The remedy names the
// restore that writes the file as git holds it, line ends included. Run here as worded, in a repository whose checkout
// rewrote the audit's line ends: the audit is the bytes the render wrote, and the render keeps it (ADR-0250, amended
// 2026-11-13). On the code before, the remedy named `git checkout --` alone.
test('the restore a recorded audit\'s remedy names undoes line ends a checkout rewrote, run as worded', () => {
  requireGit('the restore of an audit whose line ends a checkout rewrote');
  const dir = makePassingProject();
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tempDir('fp-crlf-git-'), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const audit = resolve(dir, first.main);
  const written = fs.readFileSync(audit);
  for (const args of [fixtureInitArgs(), ['add', '-A'], ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...fixtureCommitArgs('audits')]]) {
    const done = git(...args);
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  }
  // A checkout under core.autocrlf=true writes the audit with CRLF line ends, and git finds it unchanged.
  git('config', 'core.autocrlf', 'true');
  fs.rmSync(audit);
  assert.equal(git('checkout', '--', first.main).status, 0);
  assert.ok(!fs.readFileSync(audit).equals(written), 'the premise: the checkout did not rewrite the line ends');
  const refused = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  const steps = [['rm', '--cached', '--ignore-unmatch', first.main], ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'checkout', 'HEAD', '--', first.main]];
  // The committed audit's restore; a staged one's is named beside it (the tests after this one).
  assert.equal(refused.fix, restoreWords(first.main), JSON.stringify(refused));
  assert.ok(refused.fix.includes(`committed, where git ls-tree HEAD -- ${first.main} names it, git ${steps[0].join(' ')}, then git ${steps[1].join(' ')}; `), refused.fix);
  // The committed case's check names it: HEAD holds it (the phase-2 review of the locks, round 9, 2026-11-15, F10).
  assert.ok(git('ls-tree', 'HEAD', '--', first.main).stdout.includes(first.main), 'the committed case\'s check named no copy HEAD holds');
  // The step git names first, as the words say, leaves the line ends as they are.
  assert.equal(git('checkout', '--', first.main).status, 0);
  assert.ok(!fs.readFileSync(audit).equals(written), 'git checkout -- alone restored the line ends');
  // The restore named, as worded: the bytes the render wrote, and a working tree git finds clean.
  for (const step of steps) {
    const done = git(...step);
    assert.equal(done.status, 0, `git ${step.join(' ')}: ${done.stderr}`);
  }
  assert.ok(fs.readFileSync(audit).equals(written), 'the restore named did not restore the bytes the render wrote');
  assert.equal(git('status', '--porcelain', '--', PATHS.audits).stdout, '', 'the restore left a change behind');
  const kept = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  assert.equal(kept.written, true, kept.reason ?? kept.fix);
});

// The phase-2 review of the locks, round 9, 2026-11-15, F10, and the peer's re-review of 4b2f412, 2026-11-15, C75-F2: the
// check the words named, `git ls-files --error-unmatch`, reads the index only. Once the committed case's own first step had
// taken the audit out of the index, it named none, and the words said git had no copy to restore while HEAD held one;
// and it named a staged audit as it named a committed one. Each case is named by the check that finds its copy, HEAD's by
// `git ls-tree HEAD --`. Run here over a half-done restore, as worded from its start: the first step ends at 0, and the
// checkout writes back the bytes the render wrote. And a name `git add -N` recorded, which `git ls-files` names, is in
// the staged case's words as no copy, and HEAD names none for it. On the code before, the words said "no copy" here.
test('the restore a recorded audit\'s remedy names finds HEAD\'s copy after its first step was run, and a name git add -N recorded is no copy', () => {
  requireGit('the restore of a committed audit taken out of the index');
  const dir = makePassingProject();
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tempDir('fp-halfway-git-'), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  const commit = ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid'];
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  for (const args of [fixtureInitArgs(), ['add', '-A'], [...commit, ...fixtureCommitArgs('audits')]]) {
    const done = git(...args);
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  }
  const audit = resolve(dir, first.main);
  const written = fs.readFileSync(audit);
  // Changed since it was written, and the committed case's first step run: out of the index, and HEAD holds it.
  fs.appendFileSync(audit, 'an edit after the audit was written\n');
  assert.equal(git('rm', '--cached', '--', first.main).status, 0);
  assert.notEqual(git('ls-files', '--error-unmatch', first.main).status, 0, 'the premise: the index still holds the audit');
  const refused = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  assert.equal(refused.fix, restoreWords(first.main), JSON.stringify(refused));
  assert.ok(git('ls-tree', 'HEAD', '--', first.main).stdout.includes(first.main), 'the committed case\'s check named no copy HEAD holds');
  // As worded, from the start: the first step ends at 0 over the half-done restore, and the checkout writes the bytes back.
  for (const step of [['rm', '--cached', '--ignore-unmatch', first.main], ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'checkout', 'HEAD', '--', first.main]]) {
    const done = git(...step);
    assert.equal(done.status, 0, `git ${step.join(' ')}: ${done.stderr}`);
  }
  assert.ok(fs.readFileSync(audit).equals(written), 'the restore named did not write back the bytes the render wrote');
  assert.equal(git('status', '--porcelain', '--', PATHS.audits).stdout, '', 'the restore left a change behind');

  // An audit rendered since and recorded with `git add -N`: the index names it with no content, HEAD names none - the
  // staged case's check names it, and its words say such a name holds no copy.
  corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, 'deserves it, again.'));
  const next = writeAudit(dir, { date: '2026-11-14', env: {} });
  assert.equal(next.written, true, next.reason);
  assert.equal(git('add', '-N', '--', next.main).status, 0);
  fs.appendFileSync(resolve(dir, next.main), 'an edit after the audit was written\n');
  const again = writeAudit(dir, { date: '2026-11-14', force: true, env: {} });
  assert.equal(again.fix, restoreWords(next.main), JSON.stringify(again));
  assert.equal(git('ls-files', '--error-unmatch', next.main).status, 0, 'the premise: git add -N recorded no name');
  assert.equal(git('ls-tree', 'HEAD', '--', next.main).stdout, '', 'HEAD names an audit never committed');
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F5: the restore the remedy named is a committed audit's. For one staged
// and not yet committed, `git rm --cached` took it out of the index, and the checkout of HEAD then failed - HEAD holds no
// such path - leaving the audit untracked, with the line ends an editor or a checkout rewrote. The remedy names the staged
// audit's restore too, from the index with the conversion off; run here as worded, it writes back the bytes the render
// wrote, still staged (ADR-0250, amended 2026-11-13). On the code before, the remedy named the committed restore alone.
test('the restore a staged, uncommitted audit\'s remedy names writes back the bytes the render wrote, run as worded', () => {
  requireGit('the restore of a staged audit whose line ends were rewritten');
  const dir = makePassingProject();
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tempDir('fp-staged-git-'), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  for (const args of [fixtureInitArgs(), ['add', '-A'], ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...fixtureCommitArgs('corpus')]]) {
    const done = git(...args);
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  }
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const audit = resolve(dir, first.main);
  const written = fs.readFileSync(audit);
  assert.equal(git('add', '--', first.main).status, 0);
  // Staged, then written back with CRLF line ends, as an editor or a checkout under core.autocrlf=true writes it.
  fs.writeFileSync(audit, written.toString('utf8').split('\n').join(`${String.fromCharCode(13)}\n`));
  assert.ok(!fs.readFileSync(audit).equals(written), 'the premise: the line ends were not rewritten');
  const refused = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  assert.equal(refused.code, 'IMMUTABLE_AUDIT', JSON.stringify(refused));
  const restore = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'checkout', '--', first.main];
  assert.equal(refused.fix, restoreWords(first.main), JSON.stringify(refused));
  assert.ok(String(refused.fix).includes(`, delete ${first.main}, then git ${restore.join(' ')} (`), `the remedy names no restore for a staged audit: ${refused.fix}`);
  // Only the staged case's check names it: the index holds it, HEAD does not (the peer's re-review of 063a9f6, 2026-11-14,
  // C70-F4; the phase-2 review of the locks, round 9, 2026-11-15, F10).
  assert.equal(git('ls-files', '--error-unmatch', first.main).status, 0, 'the check named no copy of a staged audit');
  assert.equal(git('ls-tree', 'HEAD', '--', first.main).stdout, '', 'HEAD named a staged audit');
  // As worded: the file deleted, then checked out of the index with the conversion off.
  fs.rmSync(audit);
  const done = git(...restore);
  assert.equal(done.status, 0, `git ${restore.join(' ')}: ${done.stderr}`);
  assert.ok(fs.readFileSync(audit).equals(written), 'the restore named did not write back the bytes the render wrote');
  assert.equal(git('diff', '--name-only', '--', first.main).stdout, '', 'the restore left a change in the working tree');
  assert.equal(git('diff', '--cached', '--name-only', '--', first.main).stdout.trim(), first.main, 'the audit is staged no more');
  const kept = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  assert.equal(kept.written, true, kept.reason ?? kept.fix);
});

// The peer's re-review of 063a9f6 (2026-11-14), C70-F4: for an audit the manifest records and git never held, the restore
// named a committed case and a staged one, and neither fits: followed as the staged case, "delete <file>, then git ...
// checkout -- <file>" deleted the only copy, and the checkout then failed. Both restore a copy git holds, and each is now
// named by the check that finds its copy (round 9 of the phase-2 review of the locks, 2026-11-15, F10): run here as
// worded, neither names one, so no step is taken and the audit stays (ADR-0250, amended 2026-11-15). On the code before
// 4b2f412, the remedy named no such check.
test('the restore a recorded audit\'s remedy names is for a copy git holds: for an audit git never held, the check names none', () => {
  requireGit('the check of an audit git never held');
  const dir = makePassingProject();
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tempDir('fp-untracked-git-'), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  for (const args of [fixtureInitArgs(), ['add', '-A'], ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...fixtureCommitArgs('corpus')]]) {
    const done = git(...args);
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  }
  // Rendered after the commit and never added: an audit git never held.
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const audit = resolve(dir, first.main);
  fs.appendFileSync(audit, 'an edit after the audit was written\n');
  const edited = fs.readFileSync(audit);
  const refused = writeAudit(dir, { date: '2026-11-13', force: true, env: {} });
  assert.equal(refused.code, 'IMMUTABLE_AUDIT', JSON.stringify(refused));
  const check = ['ls-files', '--error-unmatch', first.main];
  assert.equal(refused.fix, restoreWords(first.main), JSON.stringify(refused));
  assert.ok(String(refused.fix).includes('; where neither names it, git has no copy to restore - then run again'), `the remedy names no case without a copy: ${refused.fix}`);
  // As worded: neither check names a copy, so neither restore is run, and the audit is as it was.
  const asked = git(...check);
  assert.notEqual(asked.status, 0, `git ${check.join(' ')} named an audit git never held: ${asked.stdout}`);
  assert.equal(git('ls-tree', 'HEAD', '--', first.main).stdout, '', 'HEAD named an audit git never held');
  assert.ok(fs.readFileSync(audit).equals(edited), 'the audit changed');
  // Render without --force, which keeps it, as the remedy says first.
  const kept = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.notEqual(kept.refused, true, JSON.stringify(kept));
  assert.ok(fs.readFileSync(audit).equals(edited), 'the render without --force changed the audit');
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F3: the render read the corpus with readers that answered "no
// table" for a reading another program refused - EVIDENCE.md held by a sync client - and `audit --force` wrote that
// reading as a new immutable version, no evidence and a failing gate, recorded as the latest; without --force it was
// refused as "the gate fails", which was not the cause. The corpus is read as a writer reads (`readCorpus`'s `strict`): a
// file of it that is there and cannot be read refuses the render, FILE_UNREADABLE, nothing written (ADR-0252, amended
// 2026-11-13). The other program lets go, and the render writes the audit of the corpus as it is.
test('a render whose corpus another program will not let it read refuses, --force too, and writes nothing', () => {
  for (const [rel, force] of [[PATHS.evidence, true], [PATHS.evidence, false], [PATHS.discovery, true], [PATHS.map, true], [PATHS.ledger, true]]) {
    const label = `${rel}${force ? ' --force' : ''}`;
    const dir = makePassingProject();
    const audits = resolve(dir, PATHS.audits);
    const file = resolve(dir, rel);
    const real = fs.readFileSync;
    let refused = 0;
    fs.readFileSync = function (p, ...rest) {
      if (path.resolve(String(p)) === file) {
        refused += 1;
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-13', force, env: {} }); } catch (err) { rendered = { threw: err }; } finally { fs.readFileSync = real; }
    assert.ok(refused >= 1, `${label}: the premise: no reading was refused`);
    assert.equal(rendered.threw?.code, 'FILE_UNREADABLE', `${label}: ${JSON.stringify(rendered)}`);
    assert.ok(rendered.threw.message.includes(`${path.basename(rel)} cannot be read (EBUSY)`), rendered.threw.message);
    assert.deepEqual(fs.existsSync(audits) ? fs.readdirSync(audits) : [], [], `${label}: an audit was written`);
    // The other program lets go: the audit of the corpus as it is.
    const next = writeAudit(dir, { date: '2026-11-13', env: {} });
    assert.deepEqual([next.written, next.version, next.verdict?.pass], [true, '0.1', true], `${label}: ${next.reason}`);
  }
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F8: to find the old record a render continues, each untitled
// record's main audit was read for the topic it states - once per record, so a crafted manifest of many untitled records
// naming one large audit kept the render inside the collector's lock for records times its size. Each main audit is read
// once now, whatever number of records name it. Counted, not timed: the readings of the audit for 1 record and for 60.
test('a render reads an audit that untitled records name once, however many records name it', () => {
  const readingsFor = (records) => {
    const dir = makePassingProject();
    const main = `${PATHS.audits}/shared-v0.1-2026-11-01.md`;
    writeText(resolve(dir, main), `---\ntopic: Another topic\n---\n\n# Another topic\n\n${'An audit of another topic. '.repeat(200)}\n`);
    const topics = {};
    for (let n = 1; n <= records; n += 1) {
      topics[`old-${n}`] = { latest: '0.1', versions: { '0.1': { main, date: '2026-11-01', fingerprint: `f${n}`, subtopics: [] } } };
    }
    writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics }));
    const abs = path.resolve(resolve(dir, main));
    const real = fs.readFileSync;
    let readings = 0;
    fs.readFileSync = function (p, ...rest) {
      if (path.resolve(String(p)) === abs) readings += 1;
      return real.call(this, p, ...rest);
    };
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-13', env: {} }); } finally { fs.readFileSync = real; }
    assert.equal(rendered.written, true, `${records}: ${rendered.reason}`);
    return readings;
  };
  const one = readingsFor(1);
  const many = readingsFor(60);
  assert.ok(one >= 1, `the premise: the audit an untitled record names was not read (${one})`);
  assert.equal(many, one, `60 untitled records naming one audit: it was read ${many} times, for 1 record ${one}`);
});

// The phase-2 review of the locks, round 8 (2026-11-15), F7: the reading above was kept by how a record spells the
// audit's name, so sixty records each spelling one audit another way - `./`, `d<i>/..`, its letter case where the
// filesystem folds case - read it sixty times inside the collector's lock. Kept by the file the name reaches, the audit
// is read as often as for one record. Counted, not timed.
test('a render reads an audit that untitled records name once, however each record spells its name', () => {
  const readingsFor = (records) => {
    const dir = makePassingProject();
    const name = 'shared-v0.1-2026-11-01.md';
    const main = `${PATHS.audits}/${name}`;
    writeText(resolve(dir, main), `---\ntopic: Another topic\n---\n\n# Another topic\n\n${'An audit of another topic. '.repeat(200)}\n`);
    const abs = path.resolve(resolve(dir, main));
    // Letter case spells the same file only where the filesystem folds case (Windows, macOS).
    const folds = fs.existsSync(resolve(dir, `${PATHS.audits}/${name.toUpperCase()}`));
    const spelled = (n) => (records === 1 ? main : [
      `${PATHS.audits}/./${name}`,
      `${PATHS.audits}/d${n}/../${name}`,
      folds ? `${PATHS.audits}/${n % 2 ? name.toUpperCase() : name.replace('shared', 'Shared')}` : `${PATHS.audits}/././${name}`,
    ][n % 3]);
    const topics = {};
    for (let n = 1; n <= records; n += 1) {
      topics[`old-${n}`] = { latest: '0.1', versions: { '0.1': { main: spelled(n), date: '2026-11-01', fingerprint: `f${n}`, subtopics: [] } } };
    }
    writeText(resolve(dir, `${PATHS.audits}/index.json`), JSON.stringify({ version: 1, topics }));
    const real = fs.readFileSync;
    let readings = 0;
    fs.readFileSync = function (p, ...rest) {
      const named = path.resolve(String(p));
      if (named === abs || (folds && named.toLowerCase() === abs.toLowerCase())) readings += 1;
      return real.call(this, p, ...rest);
    };
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-13', env: {} }); } finally { fs.readFileSync = real; }
    assert.equal(rendered.written, true, `${records}: ${rendered.reason}`);
    return readings;
  };
  const one = readingsFor(1);
  const many = readingsFor(60);
  assert.ok(one >= 1, `the premise: the audit an untitled record names was not read (${one})`);
  assert.equal(many, one, `60 untitled records each spelling one audit another way: it was read ${many} times, for 1 record ${one}`);
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F9 (C61-F6's class): a record's topic, latest, a version's
// main, file or date, or a subtopic's file that is a JSON object is read as a name - and an object holding its own
// `toString` cannot be one: `audit --list`, `--show`, `--zip` and a render continuing an untitled record threw a TypeError
// with a stack. Such a record is a manifest that does not parse as one: the readers read no audits from it, and the
// render refuses it by its key, nothing written (ADR-0250, amended 2026-11-13).
test('a record holding an object where a name goes is refused by its key, and no command of the family throws on it', () => {
  const hostile = { toString: 1, valueOf: 1 };
  const version = (fields = {}) => ({ main: `${PATHS.audits}/old-v0.1-2026-11-01.md`, date: '2026-11-01', subtopics: [], ...fields });
  for (const [label, record] of [
    ['the topic', { topic: hostile, latest: '0.1', versions: { '0.1': version() } }],
    ['latest', { topic: 'Old', latest: hostile, versions: { '0.1': version() } }],
    ['a version\'s main', { latest: '0.1', versions: { '0.1': version({ main: hostile }) } }],
    ['a version\'s date', { latest: '0.1', versions: { '0.1': version({ date: hostile }) } }],
    ['a version\'s subtopic', { latest: '0.1', versions: { '0.1': version({ subtopics: [hostile] }) } }],
    ['an old record\'s subtopic file', { latest: '0.1', versions: { '0.1': { file: 'old-v0.1-2026-09-14.md', date: '2026-09-14' } },
      subtopics: { 'D-1': { versions: { '0.1': { file: hostile } } } } }],
  ]) {
    const dir = makePassingProject();
    const manifest = resolve(dir, `${PATHS.audits}/index.json`);
    const text = JSON.stringify({ version: 1, topics: { old: record } });
    writeText(manifest, text);
    let outcome;
    try {
      outcome = { listed: listVersions(dir), resolved: resolveVersion(dir, 'old'), zipped: zipAudit(dir), rendered: writeAudit(dir, { date: '2026-11-13', env: {} }) };
    } catch (err) { outcome = { threw: `${err?.name}: ${err?.message}` }; }
    assert.equal(outcome.threw, undefined, `${label}: ${outcome.threw}`);
    assert.deepEqual(outcome.listed, { known: [], topics: [] }, label);
    assert.equal(outcome.resolved, null, label);
    assert.equal(outcome.zipped.ok, false, label);
    assert.deepEqual([outcome.rendered.written, outcome.rendered.refused], [false, true], `${label}: ${JSON.stringify(outcome.rendered)}`);
    assert.ok(outcome.rendered.reason.startsWith(`${manifest} does not parse (its record of "old" holds `), `${label}: ${outcome.rendered.reason}`);
    assert.equal(readText(manifest), text, `${label}: the manifest was rewritten`);
  }
});

// The phase-2 review of the locks, round 8 (2026-11-15), F2: a topic whose slug is "constructor" - the one name of
// Object.prototype a slug can be - was looked up as a property: the render took the Object function for the topic's
// record, set its versions on it, and wrote a manifest that recorded nothing - --list printed nothing, --zip said "no
// audits exist yet", and each render was v0.1 again. A record is the one the manifest holds under its own key, or none.
test('a topic whose slug is "constructor" is recorded, listed, continued and bundled like any other', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('## Topic\n\nFixture topic\n', '## Topic\n\nConstructor\n'));
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.deepEqual([first.written, first.slug, first.version], [true, 'constructor', '0.1'], JSON.stringify(first));
  assert.deepEqual(listVersions(dir).topics.map((t) => [t.slug, t.latest]), [['constructor', '0.1']]);
  corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, 'deserves it, again.'));
  const next = writeAudit(dir, { date: '2026-11-14', env: {} });
  assert.deepEqual([next.written, next.version], [true, '0.2'], JSON.stringify(next));
  const bundle = zipAudit(dir);
  assert.equal(bundle.ok, true, bundle.reason);
  assert.equal(Object.hasOwn(Object, 'versions'), false, 'the render set versions on the Object function');
});
// The peer's re-review of 4b2f412 (2026-11-15), C75-F7: a version was looked up as a property, so `--show <topic> --version
// toString` found Object.prototype's member and said the manifest recorded no audit file for "vtoString", where no such
// version is recorded; a manifest's `latest` so named did the same for the bundle. A version is the one the record holds
// under its own key, or none, and the bundle's refusal of a record with no latest version names its repair.
test('a version named as a member of every object is no version: --show says there is none, and the bundle names its repair', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const env = { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir('fp-version-key-config-'), 'absent.json') };
  for (const version of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) {
    assert.equal(resolveVersion(dir, first.slug, version), null, version);
    const shown = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'audit.mjs'), '--show', first.slug, '--version', version],
      { cwd: dir, env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    assert.equal(shown.status, 1, `${version}: ${shown.stdout}${shown.stderr}`);
    assert.equal(shown.stderr, `no such version for "${first.slug}"\n`, version);
  }
  const at = resolve(dir, `${PATHS.audits}/index.json`);
  const manifest = readJson(at);
  manifest.topics[first.slug].latest = 'toString';
  writeText(at, `${JSON.stringify(manifest, null, 2)}\n`);
  const bundle = zipAudit(dir);
  assert.deepEqual([bundle.ok, bundle.reason, bundle.fix], [false, `the manifest holds no latest version for "${first.slug}"`, `repair ${PATHS.audits}/index.json`]);
  assert.equal(nextVersion(dir, first.slug, 'another fingerprint').version, '0.2', 'the next render took a member of every object for the latest version');
});


// The phase-2 review of the locks, round 8 (2026-11-15), F6: with no topic in the map, plan.json's was taken for the
// record's however it was stored: a number was written as the record's topic, and the next render refused the manifest
// the kit had written ("holds a topic that is a JSON number, not a string"), --list printing nothing; an object holding
// its own `toString` threw. It is taken only as text, as decompose, the panel and the WARC export take it.
test('a plan.json topic that is not text is not the record\'s topic: renders on two days are written, listed and bundled', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => text.replace('## Topic\n\nFixture topic\n', '## Topic\n\n'));
  const planAt = resolve(dir, PATHS.plan);
  const plan = readJson(planAt);
  const versions = [];
  for (const [date, topic, word] of [['2026-11-13', 2026, 'one'], ['2026-11-14', { toString: 1 }, 'two']]) {
    writeText(planAt, `${JSON.stringify({ ...plan, topic }, null, 2)}\n`);
    corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, `deserves it, ${word}.`));
    let rendered;
    try { rendered = writeAudit(dir, { date, env: {} }); } catch (err) { rendered = { threw: `${err?.name}: ${err?.message}` }; }
    assert.equal(rendered.threw, undefined, `${JSON.stringify(topic)}: ${rendered.threw}`);
    assert.equal(rendered.written, true, `${JSON.stringify(topic)}: ${rendered.reason}`);
    versions.push(rendered.version);
  }
  assert.deepEqual(versions, ['0.1', '0.2']);
  assert.deepEqual(listVersions(dir).topics.map((t) => [t.slug, t.latest, t.versions]), [['untitled', '0.2', ['0.1', '0.2']]]);
  assert.equal(zipAudit(dir).ok, true);
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F10: research/audits a link to itself - a junction made by
// mistake, or a clone's link - was read as "not there, the project's own", then refused as "cannot be looked at (ELOOP) -
// another program may be holding it", which no wait ends; the render threw. It is judged by the kit's one rule for a file
// of the project (ADR-0270): a loop, named as one, with the link to remove - nothing read, nothing written.
test('research/audits a link to itself is refused as a loop, naming the link, for the list, the bundle and a render', () => {
  const dir = makePassingProject();
  const audits = resolve(dir, PATHS.audits);
  fs.rmSync(audits, { recursive: true, force: true });
  fs.symlinkSync(audits, audits, 'junction');
  let outcome;
  try {
    outcome = { listed: listVersions(dir), zipped: zipAudit(dir), rendered: writeAudit(dir, { date: '2026-11-13', env: {} }) };
  } catch (err) { outcome = { threw: `${err?.code}: ${err?.message}` }; } finally { fs.rmSync(audits, { force: true }); }
  assert.equal(outcome.threw, undefined, outcome.threw);
  const loop = `${PATHS.audits}/index.json cannot be reached - ${PATHS.audits} is a link that leads back to itself: nothing is behind it, and waiting does not change that`;
  for (const [label, refusal] of [['the bundle', outcome.zipped], ['a render', outcome.rendered]]) {
    assert.equal(refusal.ok ?? refusal.written, false, `${label}: ${JSON.stringify(refusal)}`);
    assert.ok(refusal.reason.startsWith(loop), `${label}: ${refusal.reason}`);
    assert.ok(!/another program/.test(refusal.reason), `${label}: a loop is told to wait: ${refusal.reason}`);
    assert.ok(refusal.fix.startsWith(`remove the link ${PATHS.audits}`), `${label}: ${refusal.fix}`);
  }
});

// The phase-2 review of the locks, round 8 (2026-11-15), F8: a loop at the main audit an untitled record names - a link
// to itself - was read as a file another program holds: the render said "cannot be looked at (ELOOP) - another program
// may be holding it ... run again once it can be read", every time and with --force too, and --zip said "which is not on
// disk - refusing to bundle short" and named the render. The audit is judged by the kit's one rule for a file of the
// project before it is read (`readAuditFile`, ADR-0270): a loop, named, with the link to remove - nothing written.
test('a loop at the main audit an untitled record names is refused as a loop by the render, the bundle and --show', () => {
  const dir = makePassingProject();
  const main = `${PATHS.audits}/old-v0.1-2026-11-01.md`;
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const text = JSON.stringify({ version: 1, topics: { old: { latest: '0.1', versions: { '0.1': { main, date: '2026-11-01', subtopics: [] } } } } });
  writeText(manifest, text);
  const at = resolve(dir, main);
  fs.symlinkSync(at, at, 'junction');
  const names = () => fs.readdirSync(resolve(dir, PATHS.audits)).sort();
  const before = names();
  let outcome;
  try {
    let rendered;
    try { rendered = writeAudit(dir, { date: '2026-11-13', force: true, env: {} }); } catch (err) { rendered = { threw: err }; }
    const shown = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'audit.mjs'), '--show', 'old'], { cwd: dir, encoding: 'utf8', windowsHide: true });
    outcome = { rendered, zipped: zipAudit(dir, { topic: 'old' }), shown, after: names() };
  } finally { fs.rmSync(at, { force: true }); }
  const { rendered, zipped, shown, after } = outcome;
  const loop = 'is a link that leads back to itself: nothing is behind it, and waiting does not change that';
  const fix = `remove the link ${main}, or put a folder or a file of the project in its place, then run again`;
  assert.equal(rendered.threw?.code, 'LINK_OUT', `a render: ${rendered.threw?.message ?? JSON.stringify(rendered)}`);
  assert.equal(rendered.threw.message, `${main} ${loop}. The kit reads and writes only the project's own files, so nothing was read `
    + `from it or written to it: ${fix}.`);
  assert.deepEqual(after, before, 'the render wrote in research/audits');
  assert.equal(readText(manifest), text, 'the render wrote the manifest');
  assert.deepEqual([zipped.ok, zipped.reason, zipped.fix], [false, `the manifest names ${main}, which ${loop} - refusing to bundle short`, fix],
    JSON.stringify(zipped));
  assert.equal(shown.status, 1, shown.stderr);
  assert.equal(shown.stderr, `the manifest names ${main}, which ${loop}\n${fix}\n`);
  for (const words of [rendered.threw.message, zipped.reason, shown.stderr]) assert.ok(!/another program|not on disk/.test(words), words);
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F3: the render's refusal of a manifest that does not parse carried
// no `refused` mark, so `audit` printed its reason on stdout, exited 0 - success to a script - and never showed its fix.
// It is a refusal as the outside one beside it is: `audit` prints it and the fix on stderr, exit 1.
// The review from six points of view, 2026-12-24, F-122: over an index.json that does not parse, --list said "no audits yet",
// exit 0, --show "no audits for ... Known topics: (none)", and --zip "no audits exist yet" with the render, which refuses it,
// as the remedy. Each says what is wrong with the file, as the render does; one another program holds, too, and a link out.
test('--list, --show and --zip over a manifest that cannot be read say so, and not that there are no audits', () => {
  const dir = makePassingProject();
  const { slug } = writeAudit(dir, { env: {} });
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const good = readText(manifest);
  const commands = [['--list'], ['--show', slug], ['--zip']];
  const run = (args, preload = []) => spawnSync(process.execPath, [...preload, path.join(KIT_ROOT, 'bin', 'audit.mjs'), ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  const all = (says, exit, preload) => {
    for (const args of commands) {
      const r = run(args, preload);
      assert.deepEqual([r.status, r.stdout], [exit, ''], `${args[0]}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, says, args[0]);
      assert.doesNotMatch(r.stderr, /no audits|Known topics/, args[0]);
    }
  };
  writeText(manifest, good.replace(/\}\s*$/, ',}'));
  all(/index\.json does not parse as JSON \(at line \d+, column \d+\)\nrepair .*index\.json, then run again\n$/, 1);
  writeText(manifest, JSON.stringify({ version: 1, topics: { old: null } }));
  all(/index\.json does not parse \(its record of "old" is JSON null, not an object\)\n/, 1);
  writeText(manifest, good);
  const preload = path.join(tempDir('fp-audit-held-'), 'held.mjs');
  fs.writeFileSync(preload, [
    "import fs from 'node:fs';", "import { syncBuiltinESMExports } from 'node:module';", 'const read = fs.readFileSync;',
    "fs.readFileSync = (p, ...rest) => { if (/audits[\\\\/]index\\.json$/.test(String(p))) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return read(p, ...rest); };",
    'syncBuiltinESMExports();'].join('\n'));
  all(/index\.json cannot be read \(EACCES\) - another program may be holding it/, 2, ['--import', pathToFileURL(preload).href]);
  // And a manifest that is not there is no audits, as before.
  fs.rmSync(manifest);
  assert.deepEqual([run(['--list']).stdout, run(['--list']).status], ['no audits yet\n', 0]);
  assert.match(run(['--zip']).stderr, /^no audits exist yet\n/);
});

test('a manifest that does not parse is a refusal: marked refused, with its fix', () => {
  const dir = makePassingProject();
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  writeText(manifest, JSON.stringify({ version: 1, topics: { old: null } }));
  const rendered = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.deepEqual([rendered.written, rendered.refused, rendered.fix], [false, true, `repair or move ${manifest}, then re-run`], JSON.stringify(rendered));
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F4: a manifest saved with a byte-order mark in front - Notepad saves
// one - was refused "does not parse as JSON", with no place, where every other JSON file a person saves is read past it;
// "move" as the remedy started a second v0.1. And the place of a fault was counted by line feeds alone: a manifest saved
// with carriage returns alone was told line 1. A mark is read past now, and a carriage return ends a line too.
test('a manifest with a byte-order mark is read, and a fault in one with carriage-return line ends is placed by its line', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-11-01', env: {} });
  assert.equal(first.written, true, first.reason);
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  writeText(manifest, `${String.fromCharCode(0xFEFF)}${readText(manifest)}`);
  assert.deepEqual(listVersions(dir).topics.map((t) => [t.latest, t.versions]), [['0.1', ['0.1']]], 'a manifest with a byte-order mark was read as none');
  corrupt(dir, PATHS.discovery, (text) => text.replace(/deserves it[^.]*\./, 'deserves it, again.'));
  const next = writeAudit(dir, { date: '2026-11-02', env: {} });
  assert.deepEqual([next.written, next.version], [true, '0.2'], next.reason);
  const CR = String.fromCharCode(13);
  writeText(manifest, ['{', '  "version": 1,', '  "topics": {} stray', '}', ''].join(CR));
  const refused = writeAudit(dir, { date: '2026-11-03', env: {} });
  assert.ok(refused.reason?.startsWith(`${manifest} does not parse as JSON (at line 3, column `), refused.reason);
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F6: a clone's manifest key such as `x$(whoami)` passed every rule a
// name was held to, and stood unquoted in the restore an audit's remedy prints and in the bundle hint after a render - a
// command an operator pastes, where the shell runs it; quoted, a key holding a quote still breaks out, and bash and
// PowerShell escape one differently. A name the family makes is lower-case letters, digits, hyphens and dots, and a key
// that makes one with any other character is refused before anything is written (ADR-0250, amended 2026-11-13).
test('a manifest key holding a character no name the family makes holds is refused before the write, for a render and for the bundle', () => {
  const dir = makePassingProject();
  const key = 'x$(whoami)';
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const text = JSON.stringify({ version: 1, topics: { [key]: { topic: 'Fixture topic', versions: {} } } });
  writeText(manifest, text);
  const rendered = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.deepEqual([rendered.written, rendered.refused], [false, true], JSON.stringify(rendered));
  assert.ok(rendered.reason.includes(`made of the manifest's key "${key}" this topic's audits are held under, holds "$", a character no name the kit makes holds`), rendered.reason);
  assert.equal(rendered.fix, `repair ${PATHS.audits}/index.json`);
  assert.deepEqual(fs.readdirSync(resolve(dir, PATHS.audits)), ['index.json'], 'a file was written before the refusal');
  assert.equal(readText(manifest), text, 'the manifest was rewritten');
  // A recorded audit under such a key: the bundle, named of the key, is refused too.
  const audit = `${PATHS.audits}/${key}-v0.1-2026-11-01.md`;
  writeText(resolve(dir, audit), '---\ntopic: Fixture topic\n---\n\n# Fixture topic\n');
  writeText(manifest, JSON.stringify({ version: 1, topics: { [key]: { topic: 'Fixture topic', latest: '0.1', versions: { '0.1': { main: audit, date: '2026-11-01', subtopics: [] } } } } }));
  const zipped = zipAudit(dir, { topic: key });
  assert.equal(zipped.ok, false, JSON.stringify(zipped));
  assert.ok(zipped.reason.includes('a character no name the kit makes holds'), zipped.reason);
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F7: from a working folder spelled with the long-path prefix (two
// backslashes, a question mark, a backslash), Node's realpath threw EISDIR for the root and every file, so every manifest
// was outside the project: `--list` listed nothing, and a link at index.json to the project's own manifest was told
// "remove the link". The prefix is dropped before a path is resolved (`plainPath`, ADR-0270).
test('a project spelled with the long-path prefix lists its audits, and a link at index.json to its own manifest keeps its remedy', () => {
  const dir = makePassingProject();
  const first = writeAudit(dir, { date: '2026-11-13', env: {} });
  assert.equal(first.written, true, first.reason);
  const BS = String.fromCharCode(92);
  // The prefix is Windows's; elsewhere the project is spelled as it is, and the same is asked of it.
  const spelled = process.platform === 'win32' ? `${BS}${BS}?${BS}${path.resolve(dir)}` : path.resolve(dir);
  assert.deepEqual(listVersions(spelled).topics.map((t) => [t.slug, t.latest]), [[first.slug, '0.1']], 'a project spelled with the prefix listed no audits');
  const manifest = resolve(dir, `${PATHS.audits}/index.json`);
  const kept = path.join(dir, 'history', 'index.json');
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.renameSync(manifest, kept);
  requireSymlink(kept, manifest, 'a link at research/audits/index.json');
  assert.equal(writeAudit(spelled, { date: '2026-11-13', force: true, env: {} }).fix,
    `replace the link ${PATHS.audits}/index.json with the file it names, history/index.json, then run again`);
});

// The peer's re-review of 5e8af0b (2026-11-13), C64-F2 and C64-F1: the render reads its corpus as a writer reads, and
// refused a folder at research/SOURCES.md, BRIEF.md or kit.json that the gate reads as no file and passes - an audit of a
// passing corpus refused - and a loop there was told to wait for another program; while research/overrides.log, which
// it read outside that reading, was taken as no overrides when another program held it, and a later version recorded
// "no overrides" over a log that holds some. A folder is read as the gate reads it; a link that loops, names nothing or
// leads out of the project is refused as one (`LINK_OUT`, ADR-0270); and the override log is read with the corpus.
test('a render reads a folder at SOURCES.md, BRIEF.md or kit.json as the gate does, refuses a link loop there, and refuses an override log it cannot read', () => {
  for (const rel of [PATHS.sources, PATHS.brief, PATHS.kit]) {
    const dir = makePassingProject();
    fs.rmSync(resolve(dir, rel), { force: true });
    fs.mkdirSync(resolve(dir, rel));
    const rendered = writeAudit(dir, { date: '2026-11-13', env: {} });
    assert.equal(rendered.written, true, `a folder at ${rel}: ${rendered.reason}`);
  }
  const dir = makePassingProject();
  const brief = resolve(dir, PATHS.brief);
  fs.rmSync(brief, { force: true });
  fs.symlinkSync(brief, brief, 'junction');
  let looped;
  try { looped = writeAudit(dir, { date: '2026-11-13', env: {} }); } catch (err) { looped = { threw: err }; } finally { fs.rmSync(brief, { force: true }); }
  assert.equal(looped.threw?.code, 'LINK_OUT', JSON.stringify(looped));
  assert.ok(looped.threw.message.startsWith(`${PATHS.brief} is a link that leads back to itself: nothing is behind it, and waiting does not change that.`), looped.threw.message);
  assert.ok(!fs.existsSync(resolve(dir, PATHS.audits)), 'an audit was written');
  // The override log another program holds: refused, nothing written; let go, the render goes on.
  const log = resolve(dir, PATHS.overrides);
  writeText(log, '2026-11-13T00:00:00.000Z\tGATE_OFF\tedit gate\n');
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (path.resolve(String(p)) === path.resolve(log)) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  let held;
  try { held = writeAudit(dir, { date: '2026-11-13', env: {} }); } catch (err) { held = { threw: err }; } finally { fs.readFileSync = real; }
  assert.ok(refused >= 1, 'the premise: the override log was not read');
  assert.equal(held.threw?.code, 'FILE_UNREADABLE', `the render went on over an override log it could not read: ${JSON.stringify(held)}`);
  assert.ok(held.threw.message.includes(`${path.basename(PATHS.overrides)} cannot be read (EBUSY)`), held.threw.message);
  assert.ok(!fs.existsSync(resolve(dir, PATHS.audits)), 'an audit was written');
  assert.equal(writeAudit(dir, { date: '2026-11-13', env: {} }).written, true);
});
