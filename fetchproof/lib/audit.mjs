// audit.mjs - the audit family (ADR-0019).
//
// Immutable single-file snapshots under `research/audits/`: one full-corpus file plus
// one per COVERED/GAP subtopic, their versioning (fingerprint-driven, never
// overwritten), the manifest reader, and the bundle.
//
// A DERIVED artifact: it reads the corpus and never writes back to it, and it renders
// only when the gate passes.

import fs from 'node:fs';
import path from 'node:path';
import {
  PATHS, resolve, relative, isInside, realInside, exists, readJson, writeJson, writeText, readText, today,
  readFileState, readTextOrAbsent, fileUnreadable, isRegularFile,
  makeSlug, sha256, canonicalJson, compareText,
} from './core.mjs';
import { readCorpus, claimOf, captureOf, traceOf, unescapeMarkdown } from './corpus.mjs';
import { runPreflight } from './preflight.mjs';
import { briefSection, judgedSection, BRIEF_SECTIONS } from './brief.mjs';
import { writeZip } from './archive.mjs';
import { withLock } from './provenance.mjs';
import { renderGateWarnings, printable } from './render.mjs';

import { kitCommand } from './core.mjs';
/**
 * Filename budget, in characters, for the two variable segments of an audit path.
 *
 * Windows MAX_PATH is 260 for tools without long-path support, and the project root
 * counts against it. A relative path this kit generates should leave room for a deep
 * one: 60 + 28 plus the fixed parts keeps an audit under ~110 characters, which fits a
 * ~145-character root. Beyond that an operator needs `core.longpaths`, and the kit
 * should say so rather than letting them discover it when `git add` refuses - which is
 * how this repository found out, at a 272-character absolute path.
 */
export const TOPIC_SLUG = 60;
export const SUBTOPIC_SLUG = 28;

const MANIFEST = 'index.json';

function manifestPath(root) {
  return resolve(root, `${PATHS.audits}/${MANIFEST}`);
}

/**
 * A FUNCTION, not a constant. A shared `{ topics: {} }` spread into every read hands
 * every caller the same inner object, so the first project to record a version mutates
 * the template and every later project inherits its topics.
 */
const emptyManifest = () => ({ version: 1, topics: {} });

/**
 * ABSENT and CORRUPT are different answers.
 *
 * Collapsing them made a corrupt `index.json` read as "no audits yet": the next render
 * restarted at v0.1 and overwrote an existing v0.1 file, which is the immutability the
 * whole family promises. A corrupt manifest is refused; recovery is a deliberate act.
 */
export function readManifestState(root) {
  const file = manifestPath(root);
  // And a manifest that is there and cannot be read is neither (`readFileState`, ADR-0252): `unreadable`, and a render
  // refuses it. Read as the empty text it was `{}`, readable and empty, and the render restarted the topic at v0.1
  // and wrote the manifest back holding that one version, the history it held gone (found sweeping ADR-0252's
  // class again, 2026-11-10). The readers that list and show read it as no audits, as before.
  const read = readFileState(file, { retry: true });
  if (read.absent) return { state: 'absent', manifest: emptyManifest(), file };
  if (read.text === undefined) return { state: 'unreadable', manifest: null, file, unreadable: read };
  const { text } = read;
  try {
    const parsed = JSON.parse(text || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return { state: 'readable', manifest: { ...emptyManifest(), ...parsed }, file };
  } catch (err) {
    return { state: 'corrupt', manifest: null, file, error: err.message };
  }
}

export function readManifest(root) {
  const read = readManifestState(root);
  return read.manifest ?? emptyManifest();
}

/**
 * `listVersions(root)` -> `{ known, topics }` with THE one ordering. `bin/audit.mjs`
 * prints what this returns; it used to walk the raw index itself with a second sort,
 * which made this reader dead code and the ordering unsettleable.
 */
export function listVersions(root) {
  const manifest = readManifest(root);
  const topics = Object.entries(manifest.topics ?? {})
    .map(([slug, record]) => ({
      slug,
      topic: record.topic ?? slug,
      latest: record.latest ?? null,
      versions: Object.keys(record.versions ?? {}).sort(compareVersions),
    }))
    .sort((a, b) => compareText(a.slug, b.slug));
  return { known: topics.map((t) => t.slug), topics };
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** One version's paths, or null. Never a directory listing. */
export function resolveVersion(root, slug, version = null) {
  return versionIn(readManifest(root), slug, version);
}

/** `resolveVersion` in a manifest already read. */
function versionIn(manifest, slug, version = null) {
  const record = manifest.topics?.[slug];
  if (!record) return null;
  const want = version ?? record.latest;
  const held = record.versions?.[want];
  if (!held) return null;
  // The 2026-09-14 writer named a version's audit `file` - a basename in research/audits -
  // and held subtopics under the TOPIC, each with versions of its own. The current writer
  // stores a root-relative `main` and a flat `subtopics` list on the version itself. Both
  // shapes are manifests this kit has shipped, so read both: an audit somebody was handed
  // stays readable (found 2026-09-28, break-test: this repository's OWN --show and --zip
  // refused every 0.1 audit, and the refusal interpolated held.main as the literal word
  // "undefined", blaming the wrong thing).
  const fromAudits = (value) => (typeof value === 'string' && value
    ? (value.startsWith(`${PATHS.audits}/`) ? value : `${PATHS.audits}/${value}`)
    : null);
  const main = held.main ?? fromAudits(held.file);
  const subtopics = Array.isArray(held.subtopics)
    ? held.subtopics
    : Object.values(record.subtopics ?? {})
        .map((sub) => fromAudits(sub?.versions?.[want]?.file))
        .filter(Boolean);
  return { slug, topic: record.topic ?? slug, version: want, date: held.date, main, subtopics };
}

/** Reuse only the latest observation; returning to a historical state earns a new version. */
export function nextVersion(root, slug, fingerprint) {
  return nextVersionIn(readManifest(root), slug, fingerprint);
}

/** `nextVersion` in a manifest already read. */
function nextVersionIn(manifest, slug, fingerprint) {
  const record = manifest.topics?.[slug];
  if (!record) return { version: '0.1', fresh: true };
  const latest = record.versions?.[record.latest];
  if (latest?.fingerprint === fingerprint) return { version: record.latest, fresh: false };
  const highest = Object.keys(record.versions ?? {}).sort(compareVersions).pop() ?? '0.0';
  const parts = String(highest).split('.').map(Number);
  return { version: `${parts[0] ?? 0}.${(parts[1] ?? 0) + 1}`, fresh: true };
}

/**
 * The fingerprint covers EVERY input the audit renders.
 *
 * It used to cover only IDs, dates, paths and statuses, so editing a claim - or
 * answering the brief's Decision, which the audit prints verbatim - left the version
 * saying "unchanged". A derived artifact whose dependency set is narrower than its
 * output is one that quietly goes stale.
 */
export function fingerprintOf(corpus, verdict = null) {
  return sha256(canonicalJson({
    topic: corpus.map.topic,
    intent: corpus.intent,
    unknowns: corpus.unknowns.map((u) => [u.id, u.text, u.why, u.status, u.evidence]),
    evidence: corpus.evidence.map((e) => [e.id, e.retrieved, e.type, e.url, e.finding, e.raw]),
    subtopics: corpus.subtopics.map((s) => [s.id, s.text, s.why, s.status, s.coveredBy]),
    sources: corpus.sources.map((s) => [s.url, s.type, s.title, s.retrieved, s.usedFor]),
    // The audit renders these, so they are inputs like any other.
    judged: BRIEF_SECTIONS.filter((s) => s.judged).map((s) => [s.key, briefSection(corpus.brief.text, s.key)]),
    captures: corpus.captures.entries.map((c) => [c.file, c.transport, c.completeness, c.omitted]),
    chain: corpus.ledger.entries.length,
    // Warnings depend on policy and age as well as the corpus. A changed evaluation
    // earns a new immutable snapshot; legacy fingerprints earn their first warning-aware
    // version on the next render (ADR-0143), without rewriting an existing audit.
    gate: verdict ? {
      pass: verdict.pass,
      blocking: verdict.counts.fail,
      warnings: renderGateWarnings(verdict),
    } : null,
  })).slice(0, 16);
}

/**
 * Where a file the audit family writes lands - an audit, the manifest, the bundle - named `file` in research/audits,
 * a name the manifest's key, a version and a date make: `{ abs, problem }`, `problem` null, or the first rule the
 * name breaks:
 *   'outside' - it is not a file of research/audits itself: a `..`, a separator or a drive in the key, the version
 *               or the date, which an index.json from another machine holds as readily as this one's
 *   'hidden'  - it holds a character `printable` escapes, so no line can name the file as it is, and Windows
 *               refuses most of them as a name
 *   'windows' - it holds a character Windows does not allow in a file name and `printable` prints, one of
 *               `<>:"|?*` or a backslash - refused on every platform, `character` naming it
 *   'link'    - a link stands at the name, dangling or not, and the file would be written where it points
 *   'folder'  - research/audits, or the nearest folder above it on disk, leads out of the project through a link
 * The reader judged the manifest's file names so (`readAuditFile`), and the capture writer judges its own name and
 * its folder so (`assertCapturePath`, collect.mjs); the audit's writers judged nothing, so a key `../../../victim`
 * wrote the bundle outside the project, over a file there, and a render continued that key and wrote its audit
 * beside it (seen in passing by the re-review of 90d6b4e; ADR-0250). 'windows' since the re-review of d747660
 * (2026-11-10), C50-F1: a `:` anywhere but in a one-letter drive, or `*?"<>|`, passed every rule, and on Windows the
 * write died with Node's EINVAL or ENOENT and its stack - a key `ab:c` leaving an empty `.ab` beside the audits, the
 * stream NTFS reads `.ab:c...` as. No name the kit makes holds one, and a manifest travels between platforms.
 */
const WINDOWS_REFUSES = `<>:"|?*${String.fromCharCode(92)}`;

function auditTarget(root, file) {
  const name = String(file);
  const dir = path.resolve(resolve(root, PATHS.audits));
  const abs = path.resolve(dir, name);
  if (path.dirname(abs) !== dir || path.basename(abs) !== name) return { abs, problem: 'outside' };
  if (printable(name) !== name) return { abs, problem: 'hidden' };
  const character = [...name].find((c) => WINDOWS_REFUSES.includes(c));
  if (character) return { abs, problem: 'windows', character };
  let link = false;
  try { link = fs.lstatSync(abs).isSymbolicLink(); } catch { /* nothing there yet */ }
  if (link) return { abs, problem: 'link' };
  let held = dir;
  while (!exists(held) && path.dirname(held) !== held) held = path.dirname(held);
  const same = (() => { try { return fs.realpathSync(held) === fs.realpathSync(root); } catch { return false; } })();
  return { abs, problem: same || realInside(root, held) ? null : 'folder' };
}

/**
 * The refusal of a name `auditTarget` judged: `{ reason, fix }`. `made` says what made the name - the manifest's key,
 * and its version and date for the bundle - with each value as the manifest holds it, and `what` is the file.
 */
function targetRefusal(root, { problem, abs, character }, { file, made, what }) {
  const at = `${PATHS.audits}/${file}`;
  const dir = path.resolve(resolve(root, PATHS.audits));
  if (problem === 'outside' || problem === 'hidden' || problem === 'windows') {
    // The words say where the name lands. A name that resolves to another file of research/audits itself - a key
    // `E:x` on drive E:, a date `x/../y` - was said to put the file "in a folder below" (the re-review of d747660,
    // 2026-11-10, C50-F3).
    const why = problem === 'hidden' ? 'holds a character no line can print as it is'
      : problem === 'windows' ? `holds ${WINDOWS_NAMES[character]} (${character}), a character Windows does not allow in a file name`
        : path.dirname(abs) === dir ? `resolves to another file of ${PATHS.audits}/ (${path.basename(abs)})`
          : isInside(dir, abs) ? `puts it in a folder below ${PATHS.audits}/` : `resolves outside ${PATHS.audits}/`;
    return { reason: `the ${what}'s name ${at}, made of ${made}, ${why} - refusing to write it`, fix: `repair ${PATHS.audits}/${MANIFEST}` };
  }
  if (problem === 'link') {
    // The manifest's link names the file that holds every topic's versions: removed as the fix said, the next render
    // found no manifest and started the topic at v0.1 again, a second v0.1, and --list lost the versions before it
    // (C50-F2). A link at a bundle's or an audit's name, or a manifest's link that names no file, is removed. Asked
    // with `stat`, which follows the link: `access` on Windows answers for the link itself, a dangling one included.
    const history = file === MANIFEST && isRegularFile(abs);
    return {
      reason: `${at} is a link, and the ${what} would be written where it points - refusing to write it`,
      fix: history ? `replace the link ${at} with the file it names, then run again` : `remove the link ${at}, then run again`,
    };
  }
  // The folder the words name is the link the path leads out through: with research/ linked out of the project and
  // research/audits a folder in it, the remedy named research/audits, which already is a folder (C50-F3).
  const link = linkOut(root, dir);
  const named = link ? relative(path.resolve(root), link) : PATHS.audits;
  return { reason: `${named}/ leads out of the project through a link - refusing to write the ${what} there`, fix: `make ${named} a folder of the project, then run again` };
}

/** How `targetRefusal` names a character Windows does not allow in a file name. */
const WINDOWS_NAMES = Object.freeze({
  '<': 'a less-than sign', '>': 'a greater-than sign', ':': 'a colon', '"': 'a double quote', '|': 'a vertical bar',
  '?': 'a question mark', '*': 'an asterisk', [String.fromCharCode(92)]: 'a backslash',
});

/** The nearest folder from `dir` up to the project's root, not the root itself, that is a link (a junction, too), or null. */
function linkOut(root, dir) {
  const top = path.resolve(root);
  for (let at = dir; isInside(top, at); at = path.dirname(at)) {
    try { if (fs.lstatSync(at).isSymbolicLink()) return at; } catch { /* not on disk: a folder not made yet */ }
  }
  return null;
}

/**
 * An audit file is immutable. Writing one that already exists is allowed only when the
 * bytes are identical (a re-render of the same version is idempotent); different bytes
 * under the same name is refused, because that is the promise being broken.
 *
 * Judged before anything is written: `{ write: true }` where no audit is at the name, `{ write: false }` for the same
 * bytes already there, and `{ refusal }` for other bytes - the render's refusal, `IMMUTABLE_AUDIT`, which `writeAudit`
 * returns as it returns a refused name (ADR-0250, amended): thrown, it reached `audit` as Node's stack under exit 1,
 * after the main audit had been written (found checking the render's readings, 2026-11-10). An audit that is there
 * and cannot be read is refused, FILE_UNREADABLE (`readTextOrAbsent`, ADR-0252), where a reading another program
 * refused was refused as "these bytes differ" (named not covered by ADR-0252, the sweep of its class, 2026-11-10).
 */
function judgeAudit(root, rel, body) {
  const there = readTextOrAbsent(resolve(root, rel), null);
  if (there === null) return { write: true };
  if (there === body) return { write: false };
  return {
    refusal: {
      code: 'IMMUTABLE_AUDIT',
      reason: `refusing to overwrite ${rel}: an audit is immutable, and these bytes differ from the ones already there`,
      // Moved out only where the manifest does not hold it: an audit the manifest records stays where it names it.
      fix: `if ${PATHS.audits}/${MANIFEST} does not record ${rel}, restore the manifest or move that file out of ${PATHS.audits}, then run again`,
    },
  };
}

// ---------------------------------------------------------------- rendering

function mainAudit(corpus, { version, date, verdict }) {
  const lines = [];
  lines.push(`# Audit - ${corpus.map.topic || 'this project'} (v${version}, ${date})`);
  lines.push('');
  lines.push('A self-contained snapshot of one research pass: everything a reader needs to');
  lines.push('judge it without opening the repository. Immutable - a later pass writes a new version.');
  lines.push('');
  lines.push(`**Gate:** ${verdict.pass ? 'PASS' : 'FAIL'} - ${verdict.counts.fail} blocking, ${verdict.counts.warn} warning(s).`);
  lines.push('');
  lines.push(renderGateWarnings(verdict), '');
  lines.push('## Build intent');
  lines.push('');
  lines.push(corpus.intent || '_not stated_');
  lines.push('');
  lines.push('## Blocking unknowns');
  lines.push('');
  lines.push('| ID | Unknown | Status | Claim it rests on |');
  lines.push('|---|---|---|---|');
  for (const unknown of corpus.unknowns) {
    lines.push(`| ${unknown.id} | ${unknown.text} | ${unknown.status} | ${claimOf(corpus, unknown).replace(/\|/g, '\\|')} |`);
  }
  lines.push('');
  lines.push('## Evidence');
  lines.push('');
  lines.push('| ID | Retrieved | Type | URL | Finding | Transport | Completeness |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const row of corpus.evidence) {
    const trace = traceOf(corpus, row);
    const capture = trace.capture;
    lines.push(`| ${row.id} | ${row.retrieved} | ${row.type} | ${row.url} | ${row.finding.replace(/\|/g, '\\|')} | ${trace.fetch?.transport ?? capture?.transport ?? '-'} | ${capture?.completeness ?? '-'} |`);
  }
  lines.push('');
  lines.push('## Subtopic coverage');
  lines.push('');
  lines.push('| ID | Subtopic | Status | Covered by |');
  lines.push('|---|---|---|---|');
  for (const row of corpus.subtopics) {
    lines.push(`| ${row.id} | ${row.text} | ${row.status} | ${row.coveredBy.replace(/\|/g, '\\|')} |`);
  }
  lines.push('');
  lines.push('## The brief\'s judged sections');
  lines.push('');
  for (const section of BRIEF_SECTIONS.filter((s) => s.judged)) {
    const judged = judgedSection(corpus.brief.text, section.key);
    lines.push(`### ${section.heading}`);
    lines.push('');
    lines.push(judged?.answered ? judged.body : '_not yet answered_');
    lines.push('');
  }
  lines.push('## Provenance');
  lines.push('');
  lines.push(`- ledger entries: ${corpus.ledger.entries.length}`);
  lines.push(`- captures on disk: ${corpus.captures.entries.length}`);
  lines.push(`- chain: ${corpus.chain?.ok ? 'verifies' : `${corpus.chain?.problems.length ?? '?'} problem(s)`}`);
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function subtopicAudit(corpus, row, { version, date, verdict }) {
  const cited = row.cites
    .map((id) => corpus.unknowns.find((u) => u.id.toUpperCase() === id.toUpperCase()))
    .filter(Boolean);
  const lines = [
    `# Audit - ${row.id} ${row.text} (v${version}, ${date})`,
    '',
    `**Status:** ${row.status}`,
    '',
    renderGateWarnings(verdict),
    '',
    `**Why it matters:** ${row.why || '_not stated_'}`,
    '',
    `**Covered by:** ${row.coveredBy || '_nothing cited_'}`,
    '',
    '## The unknowns behind it',
    '',
  ];
  if (!cited.length) lines.push('_None cited._');
  for (const unknown of cited) {
    lines.push(`### ${unknown.id} - ${unknown.text}`);
    lines.push('');
    lines.push(`- status: ${unknown.status}`);
    lines.push(`- claim: ${claimOf(corpus, unknown)}`);
    for (const id of unknown.cites.filter((x) => /^E-\d+$/i.test(x))) {
      const evidenceRow = corpus.evidence.find((e) => e.id.toUpperCase() === id.toUpperCase());
      if (!evidenceRow) continue;
      const capture = captureOf(corpus, evidenceRow);
      lines.push(`- ${id}: ${evidenceRow.url} (${evidenceRow.type}, retrieved ${evidenceRow.retrieved}, ${capture?.completeness ?? 'unspecified'})`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- writing

/**
 * The manifest a render continues and writes back: `{ manifest }`, or `{ refusal }` for a corrupt one. One that is
 * there and cannot be read is refused, FILE_UNREADABLE, with nothing written (ADR-0252).
 */
function renderableManifest(root) {
  const held = readManifestState(root);
  if (held.state === 'unreadable') throw fileUnreadable(held.file, held.unreadable);
  if (held.state === 'corrupt') {
    return {
      refusal: {
        written: false,
        reason: `${held.file} does not parse (${held.error}). Refusing to render: treating a corrupt manifest as an empty one restarts the version count and overwrites an immutable audit.`,
        fix: `repair or move ${held.file}, then re-run`,
      },
    };
  }
  return { manifest: held.manifest };
}

/**
 * Render a pass. Refuses while the gate fails - an audit of an unproven corpus is a
 * snapshot of a claim nobody checked.
 */
export function writeAudit(root, { date = today(), force = false, env = process.env } = {}) {
  const held = renderableManifest(root);
  if (held.refusal) return held.refusal;

  const corpus = readCorpus(root);
  const verdict = runPreflight(root, { corpus, env });
  if (!verdict.pass && !force) {
    return { written: false, reason: `the gate fails (${verdict.counts.fail} blocking finding(s)) - an audit renders only when it passes`, verdict };
  }

  // The manifest stores the topic as plain text, the map's Topic read as GitHub shows it: written into Markdown with
  // a backslash before a `<` (`escapeLine`), it was stored and listed with that backslash (ADR-0207, amended). The
  // audit's own heading keeps the map's Markdown, and so does the fingerprint; a slug reads both alike.
  const topic = (corpus.map.topic ? unescapeMarkdown(corpus.map.topic) : '') || corpus.plan?.topic || 'untitled';
  const made = makeSlug(topic);
  const fingerprint = fingerprintOf(corpus, verdict);
  // Choosing the version, writing the immutable files and updating the manifest are one
  // exclusive section: unlocked, two audits at once could interleave, lose a version or
  // collide on an immutable file (found 2026-09-28). withLock is re-entrant.
  return withLock(root, () => {
    // The manifest is read once here, under the lock, and the version, the slug it continues and the manifest written
    // back all come from that one reading (ADR-0252): it was read four times, and a later reading another program
    // refused started the topic at v0.1 or wrote the manifest back without the versions it held.
    const read = renderableManifest(root);
    if (read.refusal) return read.refusal;
    const { manifest } = read;
    const slug = continuedSlug(root, manifest, topic, made);
    const { version, fresh } = nextVersionIn(manifest, slug, fingerprint);
    if (!fresh && !force) {
      const held = versionIn(manifest, slug, version);
      return { written: false, reason: `the corpus is unchanged since v${version} - nothing to snapshot`, version, held };
    }

    const dir = `${PATHS.audits}`;
    const mainFile = `${dir}/${slug}-v${version}-${date}.md`;
    // The subtopic segment is capped for the same reason the slug is (SUBTOPIC_SLUG).
    // Uncapped, the two together produced 114-character relative paths in this
    // repository - which, under a 157-character project root, is 272 and past Windows'
    // 260-character MAX_PATH. `git add` refused until `core.longpaths` was set. The
    // files already written are left alone: they read fine, and renaming them would
    // break both the manifest that names them and the history that contains them.
    const rows = corpus.subtopics.filter((row) => row.status === 'COVERED' || row.status === 'GAP')
      .map((row) => [row, `${dir}/${slug}-${makeSlug(row.id, 'row', SUBTOPIC_SLUG)}-v${version}-${date}.md`]);
    // Every name is judged before anything is written, so a refused one leaves no audit half written: the slug can be
    // a manifest key another machine wrote (`continuedSlug`), and the manifest is rewritten in place (`auditTarget`).
    for (const [file, what] of [[mainFile, 'audit'], ...rows.map(([, file]) => [file, 'audit']), [`${dir}/${MANIFEST}`, 'manifest']]) {
      const named = file.slice(dir.length + 1);
      const target = auditTarget(root, named);
      if (!target.problem) continue;
      const made = `the manifest's key "${slug}" this topic's audits are held under`;
      return { written: false, refused: true, ...targetRefusal(root, target, { file: named, made, what }), version };
    }
    // And every audit already at its name is judged before the first is written, as the names are: one that cannot be
    // read is refused, FILE_UNREADABLE (ADR-0252), and one holding other bytes is refused as a name is, its words and
    // a remedy (`judgeAudit`, ADR-0250, amended) - where the main audit had been written first.
    const audits = [[mainFile, mainAudit(corpus, { version, date, verdict })],
      ...rows.map(([row, file]) => [file, subtopicAudit(corpus, row, { version, date, verdict })])];
    const judged = audits.map(([file, body]) => ({ file, body, ...judgeAudit(root, file, body) }));
    const kept = judged.find((audit) => audit.refusal);
    if (kept) return { written: false, refused: true, ...kept.refusal, version };
    for (const { file, body, write } of judged) if (write) writeText(resolve(root, file), body);
    const subtopics = rows.map(([, file]) => file);

    manifest.topics = manifest.topics ?? {};
    const record = manifest.topics[slug] ?? { topic, versions: {} };
    record.topic = topic;
    record.versions[version] = { date, fingerprint, main: mainFile, subtopics };
    record.latest = version;
    manifest.topics[slug] = record;
    writeJson(manifestPath(root), manifest);

    return { written: true, slug, topic, version, date, main: mainFile, subtopics, verdict, ...(slug !== made ? { continued: { from: made, as: slug } } : {}) };
  });
}

/**
 * The manifest key this topic's history is held under (#304).
 *
 * `makeSlug` changed after this repository's first audit was recorded - `kit's` became
 * `kit-s`, and the cap went from 46 to 60 characters - and nothing re-keyed the manifest, so
 * the next render of the same topic started a second chain at v0.1 and every later --zip and
 * --show needed --topic. A slug that misses is continued, not re-keyed: the manifest and the
 * audit files on disk keep the names they were written under. Only the SAME topic continues:
 * a record holding this topic's text; or, for a record written before topic text was stored
 * (the 2026-09-14 shape), one keyed by the old spelling of this topic (`legacySlug`) or whose
 * latest main audit names this topic in its front matter. Anything else is another topic: a
 * refined topic line still starts its own chain (2026-09-30), and the CLI says so - the review
 * of the first version of this found it continuing any lone old record, whatever its topic.
 */
function continuedSlug(root, manifest, topic, made) {
  const topics = manifest?.topics ?? {};
  if (topics[made]) return made;
  const keys = Object.keys(topics).sort(compareText);
  const sameText = keys.find((key) => topics[key]?.topic === topic);
  if (sameText) return sameText;
  const legacy = legacySlug(topic);
  const untitled = keys.filter((key) => typeof topics[key]?.topic !== 'string');
  return untitled.find((key) => key === legacy)
    ?? untitled.find((key) => auditedTopic(root, manifest, key) === topic)
    ?? made;
}

/** The 2026-09-14 writer's spelling: apostrophes dropped, not hyphenated, and cut at 46. */
function legacySlug(topic) {
  return String(topic ?? '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 46).replace(/-+$/g, '');
}

/** The `topic:` an old record's latest main audit states in its front matter, or null. */
function auditedTopic(root, manifest, key) {
  const held = versionIn(manifest, key);
  const text = held?.main ? readAuditFile(root, held.main).text : null;
  const raw = text?.match(/^topic:[ \t]*(.+)$/m)?.[1]?.trim();
  if (!raw) return null;
  try { return raw.startsWith('"') ? JSON.parse(raw) : raw; } catch { return null; }
}

// ---------------------------------------------------------------- the bundle

/**
 * One audit file the manifest names, read only if it is inside research/audits/:
 * `{ text }`, or `{ text: null, outside, reason }`. `zipAudit` and `audit --show` both read
 * through this - --show read the path as given, and printed a file --zip refused
 * (2026-09-28). A manifest can arrive from another machine with the corpus, so containment
 * is checked on the SOURCE PATH, before the read.
 */
export function readAuditFile(root, file) {
  const auditsDir = resolve(root, PATHS.audits);
  // The BOUNDARY must be resolved the same way the file is, or the comparison is between
  // two different namings of the same place.
  //
  // It was not. `real` was realpath'd and `auditsDir` was not, so any project reached
  // through a symlink refused to bundle its own files: on macOS /var is a symlink to
  // /private/var, so a file at /var/.../audits/x.md realpaths to /private/var/... and
  // "resolves outside" an audits directory it is literally inside. Real users hit this
  // wherever a project lives under a symlink - a macOS temp dir, a symlinked ~/projects,
  // a Linux /home -> /mnt/home. Found by the macOS CI leg on its first run.
  //
  // Both comparisons are kept: plain against plain still catches a manifest naming ../..
  // when the target does not exist and realpath cannot say anything.
  let auditsReal = auditsDir;
  try { auditsReal = fs.realpathSync(auditsDir); } catch { /* not created yet; plain check still applies */ }
  const abs = resolve(root, file);
  let real = abs;
  try { real = fs.realpathSync(abs); } catch { /* checked as a plain path below */ }
  if (!isInside(auditsDir, abs) || (exists(abs) && !isInside(auditsReal, real))) {
    return { text: null, outside: true, reason: `the manifest names ${file}, which resolves outside ${PATHS.audits}/` };
  }
  const text = readText(abs);
  return text === null ? { text: null, outside: false, reason: `the manifest names ${file}, which is not on disk` } : { text };
}

/**
 * One topic's latest main audit plus every subtopic audit of that version, in one zip.
 * The file list comes from the MANIFEST, never a directory listing: a listing would
 * sweep in v0.1 sitting beside v0.9, which is precisely what an operator cannot check
 * by eye once the files are inside an archive.
 */
export function zipAudit(root, { topic = '', date = today() } = {}) {
  const { known, topics } = listVersions(root);
  if (!known.length) {
    return { ok: false, exit: 1, reason: 'no audits exist yet', fix: kitCommand('audit.mjs') };
  }

  let slug = '';
  if (topic) {
    const exact = known.find((k) => k === topic);
    if (exact) slug = exact;
    else {
      const prefixed = known.filter((k) => k.startsWith(topic));
      if (prefixed.length === 1) [slug] = prefixed;
      else if (prefixed.length > 1) {
        return { ok: false, exit: 2, reason: `"${topic}" matches ${prefixed.length} topics`, known: prefixed };
      } else {
        return { ok: false, exit: 1, reason: `no audits for topic "${topic}"`, known };
      }
    }
  } else if (known.length === 1) {
    [slug] = known;
  } else {
    return { ok: false, exit: 2, reason: 'several topics hold audits and none was named', known, fix: 'pass --topic <slug>' };
  }

  const record = topics.find((t) => t.slug === slug);
  const resolved = resolveVersion(root, slug, record.latest);
  if (!resolved) return { ok: false, exit: 1, reason: `the manifest holds no latest version for "${slug}"` };
  if (!resolved.main) {
    return { ok: false, exit: 1, reason: `the manifest records no audit file for "${slug}" v${resolved.version}`, fix: `repair ${PATHS.audits}/index.json` };
  }

  const files = [resolved.main, ...resolved.subtopics];
  const entries = [];
  for (const file of files) {
    const read = readAuditFile(root, file);
    if (read.outside) return { ok: false, exit: 1, reason: `${read.reason} - refusing to package it`, fix: `repair ${PATHS.audits}/index.json` };
    if (read.text === null) {
      // A partial bundle looks like a complete one until somebody reads it.
      return { ok: false, exit: 1, reason: `${read.reason} - refusing to bundle short`, fix: kitCommand('audit.mjs') };
    }
    entries.push({ name: path.basename(file), data: read.text });
  }

  // The archive's name is deterministic from the manifest - topic, version and date -
  // so it is self-describing before anyone opens it, and nothing needs recording. Each of the
  // three is the manifest's, which travels with the corpus, so the name is judged before the
  // write as the reader judges the files it names (`auditTarget`).
  const file = `${slug}-v${resolved.version}-${resolved.date ?? date}.zip`;
  const target = auditTarget(root, file);
  if (target.problem) {
    const made = `the manifest's key "${slug}", its version "${resolved.version}" and the date "${resolved.date ?? date}"`;
    return { ok: false, exit: 1, ...targetRefusal(root, target, { file, made, what: 'bundle' }) };
  }
  const name = `${PATHS.audits}/${file}`;
  const written = writeZip(target.abs, entries);
  return {
    ok: true,
    exit: 0,
    file: name,
    absolute: written.file,
    bytes: written.bytes,
    slug,
    version: resolved.version,
    count: entries.length,
  };
}

export { briefSection, exists };
