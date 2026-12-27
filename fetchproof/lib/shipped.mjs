// shipped.mjs - whose a file is in a folder an install writes, and what the install does with it (ADR-0305).
//
// An install writes the kit's home and folders of skills: the personal ones, and each bound project's. One rule holds in all of them: a
// file the kit did not write, or that was changed since, is never removed, nor written over before a copy of it is kept. It is left where
// it is and named. In the kit's home alone a changed file the kit ships is kept beside the home and then replaced, because an old module
// among new ones can stop both gates.
//
// A file is the kit's where its bytes are ones the kit wrote at that place. The folder's own record says which (`RECORD`), so that any
// machine can tell, and so does the record of the deployed kit. A folder an older kit wrote has none: there a version shipped before there
// were records (`shipped-files.json`) and the hash the install state kept of a SKILL.md tell it. The deployed kit's files themselves tell
// nothing: the operator may have made one change in both places.

import fs from 'node:fs';
import path from 'node:path';
import {
  compareText, ensureDir, exists, isDirectory, isRegularFile, nearestLink, parseJson, readFileState, readJson, realPath, removeFile, sha256, today,
  writeJson,
} from './core.mjs';
import { SKILL_NAME } from './machine.mjs';
import { HOOK_MODE, KIT_ROOT } from './scaffold.mjs';

/** What the kit wrote: one such file in the kit's home, and one in each folder of skills, beside the skills. */
export const RECORD = '.written-by-fetchproof.json';

/**
 * One higher with every change to a file under skill/ or skills/; `test/skill-set.test.mjs` goes red until it is. A skill's record holds
 * the number of the kit that wrote it, and an older kit leaves the copy of a newer one: a project's skills travel with it, between
 * machines whose kits differ, and a hash does not say which of two versions came first.
 */
export const SKILLS_REVISION = 6;

/** Where the kit keeps its skill set (ADR-0146): one directory per skill, beside `skill/`. */
export const SKILL_SET_DIR = 'skills';

/**
 * Files every kit version has shipped, since the repository's first commit: a folder holding all
 * three is a deployment of some kit. One was not enough - a project of somebody's own with a
 * `lib/core.mjs` was taken for a kit, and its other files were pruned (found 2026-10-01).
 */
export const KIT_MARKERS = Object.freeze(['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs']);

/** The kit's folder that the skill `name` is a copy of; the kit itself for no name. */
const placeOf = (name) => (!name ? '' : name === SKILL_NAME ? 'skill' : `${SKILL_SET_DIR}/${name}`);

const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const under = (dir, rel) => path.join(dir, ...rel.split('/'));

/** A version of a file, short: the first 12 hex digits of the SHA-256 of its bytes, CR LF read as LF, since git writes either in a project. */
const markOf = (bytes) => sha256(Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')).slice(0, 12);

/**
 * Every file under `root`, relative and POSIX-spelled, but for the kit's record, and what a killed write of one leaves.
 *
 * Both reads are guarded, and both guards are for a shape that exists on real machines:
 * `readdirSync` on a path that is a FILE (ENOTDIR - a leftover `fetchproof` tarball, an
 * env var pointing at the wrong thing) and `statSync` on an entry that vanished or
 * dangles (ENOENT - a symlink whose target moved, a file deleted between the readdir and
 * the stat). `doctor` is the command an operator runs when something looks broken, so it
 * must name a problem rather than become one; `deployedDrift` reaching it with
 * `FETCHPROOF_HOME` naming a regular file printed a raw ENOTDIR stack trace instead
 * (found 2026-09-29, break-test). With `only`, the files it holds for, and no folder read past `limit` of them.
 */
export function listTree(root, { limit = Infinity, only = () => true } = {}) {
  const out = [];
  // Each real folder once: a link back to an ancestor otherwise re-lists the tree on every
  // lap until ELOOP ends it, ~40 copies of each file (found 2026-09-29, break-test).
  const seen = new Set();
  const walk = (dir) => {
    let real;
    try { real = fs.realpathSync(dir); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }        // a file, a refusal, a vanished folder
    for (const name of names) {
      if (out.length >= limit) return;                            // the caller asked for a few
      // `__pycache__` is CPython's byproduct of the conformance runners the suite spawns: not the kit, and until 2026-10-04 deployed
      // anyway, after which `deployedDrift` counted it as a stale file on every machine that ran the suite (break-test pass 4, F1).
      if (name === 'node_modules' || name === '.git' || name === '__pycache__' || name === RECORD || name.startsWith(`.${RECORD}.tmp-`)) continue;
      const abs = path.join(dir, name);
      let stat;
      try { stat = fs.statSync(abs); } catch { continue; }        // a dangling symlink, or a race
      if (stat.isDirectory()) { walk(abs); continue; }
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (only(rel)) out.push(rel);
    }
  };
  if (isDirectory(root)) walk(root);
  return out;
}

const holdsFile = (dir) => listTree(dir, { limit: 1 }).length > 0;

/** The record in `dir`: `files` of the kit's home, `skills` of a folder of skills; neither where there is none, or one a merge broke. */
function recordIn(dir) {
  const read = readFileState(path.join(dir, RECORD), { retry: true });
  let said = {};
  try { said = object(parseJson(read.text ?? '{}')); } catch { /* its files are told as those of an older kit are */ }
  return { about: said.about, files: object(said.files), skills: object(said.skills), unread: read.unreadable ? read : null };
}

let shippedBefore = null;

/**
 * How a file of the folder `to` stands to the kit `from`: `judge(rel, ships)`, a word of `planTree`'s, `ships` saying that the kit ships a
 * file at that name. `to` is the kit's home, or with `name` the folder of that skill; `hash` is the install state's of its SKILL.md, and
 * `atHand` the kits deployed on this machine. No file is read where the kit never had one: a home folder can hold millions.
 *
 * What a deployed kit wrote is what its record says, not what lies in it: a change the operator had made there and in a skill was written over,
 * and a file he had put in both was removed, with no word of either (the phase-2 review of the install, 2026-12-25, finding 8). A clone has
 * no record, and holds what this install writes. Of a name on a disk that ignores letter case, `named` is the one spelling asked by.
 */
export function judging({ from, to, name = '', hash = '', atHand = [] }) {
  const record = recordIn(name ? path.dirname(to) : to);
  const entry = object(name ? record.skills[name] : { files: record.files });
  const files = { ...object(entry.files) };
  if (hash) files['SKILL.md'] = `${files['SKILL.md'] ?? ''} ${hash.slice(0, 12)}`.trim();
  shippedBefore ??= object(readJson(path.join(KIT_ROOT, 'lib', 'shipped-files.json'), {}));
  const base = path.basename(to);
  const other = base === base.toUpperCase() ? base.toLowerCase() : base.toUpperCase();
  const named = other !== base && exists(path.join(path.dirname(to), other)) ? (rel) => rel.toLowerCase() : (rel) => rel;
  const known = new Map();
  const place = name ? `${placeOf(name)}/` : '';
  for (const [said, within] of [[files, ''], ...[shippedBefore, ...[from, ...atHand].map((kit) => recordIn(kit).files)].map((list) => [list, place])]) {
    for (const [at, marks] of Object.entries(said)) {
      if (typeof marks !== 'string' || !at.startsWith(within)) continue;
      const rel = named(at.slice(within.length));
      known.set(rel, [...(known.get(rel) ?? []), ...marks.split(' ')]);
    }
  }
  const clone = !exists(path.join(from, RECORD));
  const marks = {};
  const unread = record.unread ? [{ file: path.join(name ? path.dirname(to) : to, RECORD), why: record.unread }] : [];
  const judge = (rel, ships) => {
    const source = under(from, `${place}${rel}`);
    const kits = known.get(named(rel)) ?? [];
    if (!ships && !kits.length && !(clone && exists(source))) return 'others';
    const file = under(to, rel);
    const read = readFileState(file, { bytes: true, retry: true });
    if (read.absent) return ships ? 'missing' : '';
    if (!read.bytes) { if (ships) unread.push({ file, why: read }); return ships ? 'unread' : 'others'; }
    const mark = markOf(read.bytes);
    const mine = ships ? fs.readFileSync(source) : readFileState(source, { bytes: true }).bytes;
    const wrote = kits.includes(mark) || (clone && Boolean(mine) && markOf(mine) === mark);
    if (wrote) marks[rel] = mark;
    if (!ships) return wrote && reachedPlainly(to, rel) ? 'retired' : 'others';
    if (!wrote) return 'edited';
    // Line for line in a skill; byte for byte in the kit's home, where a hook with CR LF does not run.
    return (name ? markOf(mine) === mark : mine.equals(read.bytes)) ? 'same' : 'changed';
  };
  return { judge, named, marks, unread, entry: { ...entry, files } };
}

/**
 * Whether `rel` is a file of the folder `to` itself, reached through no link on the way. A link to a folder inside a bound skill folder had
 * a plain install remove every file in the folder it named that the kit does not ship - research/'s files, up to the whole working tree
 * (the phase-2 review of the locks, round 9, 2026-11-15, F1). `deploy` refuses a tree holding a link that leads out of the folder before
 * anything is written (`treeRefusal`); this keeps a link that stays inside it from being gone through either.
 */
function reachedPlainly(to, rel) {
  try {
    const parent = fs.realpathSync.native(path.dirname(under(to, rel)));
    return path.relative(parent, path.join(fs.realpathSync.native(to), ...rel.split('/').slice(0, -1))) === '';
  } catch {
    return false;
  }
}

/**
 * What an install does with each file of a folder, decided before anything is written; the install, its preview and doctor go by this one
 * answer. By name in the folder: to write, `missing`, `same` and `changed`, the kit's in another version; to remove, `retired`, the
 * kit's that it ships no more; to leave, `edited`, one the kit ships that is not as the kit wrote it, and `others`, any other. `unread`
 * holds `{ file, why }` for one the kit ships that is there and cannot be read, and for the record: what was changed is not known then.
 * `ships: false` is a skill the kit is to take out.
 */
export function planTree({ ships = true, ...folder }) {
  const { to, name = '' } = folder;
  const { judge, named, ...known } = judging(folder);
  const source = under(folder.from, placeOf(name));
  // The kit keeps research-first in skill/ alone. One beside the set is a copy an install put there, where the personal folder links to it.
  const only = (rel) => Boolean(name) || !rel.startsWith(`${SKILL_SET_DIR}/${SKILL_NAME}/`);
  const shipped = new Set(ships ? listTree(source, { only }) : []);
  const names = new Set([...shipped].map(named));
  const plan = { to, name, source, missing: [], same: [], changed: [], retired: [], edited: [], others: [], ...known };
  for (const rel of new Set([...shipped, ...listTree(to, { only })])) {
    const word = judge(rel, shipped.has(rel));
    // A second spelling of a name the kit ships is that file, which is said once.
    if (word && word !== 'unread' && !(word === 'others' && names.has(named(rel)))) plan[word].push(rel);
  }
  return plan;
}

/** Whether the folder of skills `dir` is by its real path a kit's own: a clone's `skills/`, or the deployed kit's. */
function kitsOwn(dir) {
  try {
    const real = realPath(dir);
    return path.basename(real) === SKILL_SET_DIR && KIT_MARKERS.every((rel) => isRegularFile(under(path.dirname(real), rel)));
  } catch {
    return false;
  }
}

/** Whether an install writes or removes anything by a skill's plan. */
export const acts = ({ does }) => does === 'write' || does === 'take out';

/**
 * The plan of the skill `name` in the folder of skills `dir`, with what the install `does`: `write` it; or leave all of it, as `theirs` -
 * a skill of that name that is not the kit's, or whose SKILL.md was changed since, or taken away to turn the skill off - as `newer`,
 * a newer kit's copy, or as `linked`. With `ships: false`: `take out`, where every file is the kit's; else `theirs`; '' where there is none.
 *
 * The content decides, never the path: `brainstorming` is a common name, and a user who replaced the kit's copy had his own written over
 * (found 2026-10-06, review). research-first alone is written again where its SKILL.md is gone, and a folder that holds no file, and of
 * which nothing is recorded, is none: a program that stands in a skill's folder keeps the folder there when the set is taken out.
 *
 * But where the skill's folder is a link, or the folder of skills is a kit's own, `linked`, the files are not a copy of the kit's to write
 * or take out: they may be the ones it is made from. `--skill-set off` removed those of a checkout, work not committed among them, and said
 * that skills were taken out of ~/.claude/skills (the phase-2 review of the install, 2026-12-25, finding 1).
 */
export function planSkill(dir, name, { state, ...folder }) {
  const to = path.join(dir, name);
  const plan = planTree({ ...folder, to, name, hash: object(state?.skillSetHashes)[path.resolve(to)] });
  const differs = plan.missing.length + plan.changed.length + plan.retired.length > 0;
  const does = () => {
    if (!exists(to)) return folder.ships === false ? '' : 'write';
    if (!isDirectory(to) || plan.edited.includes('SKILL.md')) return 'theirs';
    if (folder.ships === false) return plan.others.length ? 'theirs' : plan.retired.length ? 'take out' : '';
    if (name !== SKILL_NAME && plan.missing.includes('SKILL.md') && (holdsFile(to) || Object.keys(plan.entry.files).length)) return 'theirs';
    return differs && plan.entry.revision > SKILLS_REVISION ? 'newer' : 'write';
  };
  const word = does();
  const linked = (acts({ does: word }) && nearestLink(path.resolve(dir), path.resolve(to))) || (word && name !== SKILL_NAME && kitsOwn(dir));
  return { ...plan, differs, does: linked ? 'linked' : word };
}

/** Where the changed files of the kit's home `dir` are kept: a folder of its own beside it, dated, numbered from the second of a day on. */
export function keptIn(dir) {
  const name = `${path.resolve(dir)}.bak-${today()}`;
  for (let n = 1; ; n += 1) if (!exists(n === 1 ? name : `${name}-${n}`)) return n === 1 ? name : `${name}-${n}`;
}

/** Copy what was changed in the kit's home into the folder `kept`. Only then does the plan write over it: no copy, no replacement. */
export function keepChanged(plan, kept) {
  for (const rel of plan.edited) {
    ensureDir(path.dirname(under(kept, rel)));
    fs.copyFileSync(under(plan.to, rel), under(kept, rel), fs.constants.COPYFILE_EXCL);
  }
  plan.changed.push(...plan.edited.splice(0));
}

/** The files a plan writes: a skill's SKILL.md first, by which the next install knows whose the skill is, then those at the folder's top. */
const toWrite = (plan) => {
  const place = (rel) => (rel === 'SKILL.md' ? 0 : rel.split('/').length);
  return [...plan.missing, ...plan.same, ...plan.changed].sort((a, b) => place(a) - place(b));
};

/**
 * Carry out a plan. What the kit ships no more goes first, with each folder that leaves empty, so that a file whose name changed in letter
 * case alone is not removed by its old name once it is written: it is gone by its new one too then, and is written. What the plan leaves is
 * not touched. A skill whose first file cannot be written leaves no empty folder, which would read as a skill somebody turned off.
 *
 * A deploy MIRRORS what the kit wrote; it does not merge. Deploying a 26-module kit over a 34-module one left 27 files from the previous
 * implementation sitting in the deployed tree, and `decompose --recipes` listed ten recipes, half of them from a kit that was replaced.
 */
export function writeTree(plan) {
  const emptied = new Set(plan.does === 'take out' ? ['.'] : []);
  for (const rel of plan.retired) {
    removeFile(under(plan.to, rel));
    for (let dir = path.posix.dirname(rel); dir !== '.'; dir = path.posix.dirname(dir)) emptied.add(dir);
  }
  for (const dir of [...emptied].sort((a, b) => b.length - a.length)) {
    try { fs.rmdirSync(under(plan.to, dir)); } catch { /* not empty, or gone */ }
  }
  const same = new Set(plan.same);
  for (const rel of toWrite(plan)) {
    const from = under(plan.source, rel);
    const target = under(plan.to, rel);
    if (!same.has(rel) || !exists(target)) {
      ensureDir(path.dirname(target));
      // The deployer's copy must stay writable. Earlier output can be read-only even when
      // the incoming source is writable; restore write access before copyFileSync opens it.
      // Windows chmod changes write permission only (E-04/E-05 in the break-test corpus).
      if (fs.existsSync(target)) {
        const dest = fs.statSync(target);
        if (dest.isFile() && (dest.mode & 0o200) === 0) fs.chmodSync(target, (dest.mode & 0o777) | 0o200);
      }
      try {
        fs.copyFileSync(from, target);
      } catch (err) {
        if (plan.name) try { fs.rmdirSync(plan.to); } catch { /* it holds a file */ }
        throw err;
      }
    }
    // Normalize explicitly: source-mode propagation is measured, not an API guarantee.
    // Preserve ordinary POSIX permission/execute bits and make Windows output writable.
    const hook = process.platform !== 'win32' && !plan.name && rel.startsWith('githooks/');
    fs.chmodSync(target, hook ? HOOK_MODE : (fs.statSync(from).mode & 0o777) | 0o200);
  }
}

/**
 * Say in the record of `dir` what `plans` write there: before the first file, so that an install that stops part-way leaves none the next
 * one does not know. Each file's mark stands after the mark of the version it replaces, and either is the kit's. What a plan leaves keeps
 * what the record said of it, and so do the skills beside, while their folder holds a file. An unchanged record is not written again. Of a
 * skill this install changes the revision is this kit's: with a newer one's kept, the next kit took these files for newer than its own.
 */
export function writeRecord(dir, plans) {
  const old = recordIn(dir);
  const filesOf = (plan) => {
    const files = Object.fromEntries(plan.retired.map((rel) => [rel, plan.marks[rel]]));
    for (const rel of plan.edited) if (plan.entry.files[rel]) files[rel] = plan.entry.files[rel];
    for (const rel of toWrite(plan)) {
      const mark = markOf(fs.readFileSync(under(plan.source, rel)));
      const said = String(plan.entry.files[rel] ?? '');
      files[rel] = said.split(' ').includes(mark) ? said : [plan.marks[rel], mark].filter(Boolean).join(' ');
    }
    return Object.fromEntries(Object.entries(files).sort(([a], [b]) => compareText(a, b)));
  };
  const about = 'What the install of Fetchproof wrote here, each file by a short hash of it. A later install, on any machine, leaves a file that was changed since. Keep this file beside them.';
  const skills = Object.fromEntries(Object.entries(old.skills).filter(([name]) => holdsFile(path.join(dir, name))));
  let next = { about, skills };
  for (const plan of plans) {
    const revision = Math.max(SKILLS_REVISION, plan.differs ? 0 : Number(plan.entry.revision) || 0);
    if (!plan.name) next = { about, files: filesOf(plan) };
    else if (plan.does === 'write') skills[plan.name] = { revision, files: filesOf(plan) };
    else if (Object.keys(plan.entry.files).length) skills[plan.name] = plan.entry;
  }
  const said = next.files ? { about: old.about, files: old.files } : { about: old.about, skills: old.skills };
  if (!next.files && !Object.keys(skills).length) removeFile(path.join(dir, RECORD));
  else if (JSON.stringify(said) !== JSON.stringify(next)) writeJson(path.join(dir, RECORD), next);
}
