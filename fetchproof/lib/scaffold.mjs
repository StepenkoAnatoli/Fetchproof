// scaffold.mjs - the canonical project shape has one owner (ADR-0001).
//
// LAYOUT is the structure; `template/` is the content. Every consumer derives from
// LAYOUT: the gate predicate reads GATE_MARKERS, the scaffolder writes it, the test
// fixture calls the same function, and doctor judges shape against it.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PATHS, resolve, exists, isDirectory, readText, readTextOrAbsent, readDocument, readJson, writeText, ensureDir, listFiles, today, keepBackup, ownPath, homeDir,
  shellPath,
} from './core.mjs';
import { readCorpus, escapeLine } from './corpus.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const KIT_ROOT = path.resolve(here, '..');
export const TEMPLATE_DIR = path.join(KIT_ROOT, 'template');

/**
 * The canonical project shape: 12 entries. `gating: true` marks the four artifacts whose
 * presence makes a project gated; `dir: true` marks a directory.
 */
export const LAYOUT = Object.freeze([
  { path: PATHS.agents, required: true, gating: false },
  { path: PATHS.architecture, required: false, gating: false },
  { path: PATHS.gitattributes, required: false, gating: false },
  { path: PATHS.kit, required: false, gating: false },
  { path: PATHS.discovery, required: true, gating: true },
  { path: PATHS.map, required: false, gating: false },
  { path: PATHS.evidence, required: true, gating: true },
  { path: PATHS.sources, required: false, gating: false },
  { path: PATHS.timeline, required: false, gating: false },
  { path: PATHS.brief, required: false, gating: false },
  { path: PATHS.plan, required: true, gating: true },
  { path: PATHS.raw, required: true, gating: true, dir: true },
]);

/** Exactly four. Adding one changes which projects are gated - that needs a new ADR. */
export const GATE_MARKERS = Object.freeze(LAYOUT.filter((e) => e.gating).map((e) => e.path));

/** A hook git cannot execute is a hook git skips, silently, reporting the commit clean. */
export const HOOK_MODE = 0o755;

export function hookExecutability(file) {
  if (!exists(file)) return { ok: false, reason: 'missing', file };
  if (process.platform === 'win32') return { ok: true, reason: 'no-executable-bit-on-this-platform', file };
  const mode = fs.statSync(file).mode & 0o777;
  if (mode & 0o111) return { ok: true, reason: 'executable', file, mode };
  // The hook's path as the kit's own commands name one: a white space in it split it (the phase-2 review of the CLI output
  // and escaping, round 4, 2026-11-15, finding 7).
  return { ok: false, reason: 'not-executable', file, mode, fix: `chmod +x ${shellPath(file)}` };
}

// ---------------------------------------------------------------- template rendering

export function renderTemplate(text, tokens) {
  return String(text).replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => (
    Object.prototype.hasOwnProperty.call(tokens, name) ? String(tokens[name]) : all
  ));
}

/** Where `new-project --force` keeps the scaffolding it replaces outside research/ (#301). */
const BACKUP_DIR = 'research/backups';

/**
 * Whether `text` is this template with SOME token values - a scaffold nobody edited, whatever
 * topic, date or kit spelling it was written with. Forcing a new topic over one has nothing
 * to keep (#301), as `brief --force` keeps nothing of an unedited draft.
 */
export function isUneditedTemplate(source, text) {
  const fold = (value) => String(value).replace(/\r\n/g, '\n');
  const literal = fold(source).split(/\{\{[A-Z_]+\}\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${literal.join('[^\\n]*')}$`).test(fold(text));
}

/**
 * An unresolved `{{TOKEN}}` in a written file is a scaffold defect, not a placeholder.
 *
 * An occurrence inside an inline code span is a document QUOTING the token - which is
 * what `docs/ARCHITECTURE.md` does when it explains that the two `START_HERE.md` copies
 * "differ only in how the kit path is spelled (`$HOME/.agents/fetchproof` vs `{{KIT}}`)".
 * Flagging that made doctor permanently red on a correct project, and a diagnostic that
 * is always red is one nobody reads (ADR-0010's own argument).
 *
 * The narrow cost: a genuinely unrendered token inside a code span is missed here. That
 * is covered where it belongs - `scaffoldProject` renders every token in every template
 * file unconditionally, and a test asserts a fresh scaffold holds none anywhere. This
 * check is the downstream net, not the guarantee.
 */
export function unresolvedPlaceholders(text) {
  const prose = String(text).replace(/`[^`\n]*`/g, ' ');
  // The kit's own names alone: `--topic 'Mustache {{NAME}} templating'` scaffolded a project that failed this check, and nothing its
  // operator could write cleared it (Fable's review, 2026-12-24, F-92).
  return [...new Set([...prose.matchAll(/\{\{(TOPIC|DATE|KIT|SLUG)\}\}/g)].map((m) => m[1]))];
}

function walk(dir, base = dir, out = []) {
  for (const name of listFiles(dir).sort()) {
    const abs = path.join(dir, name);
    if (isDirectory(abs)) walk(abs, base, out);
    else out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

export function templateFiles(templateDir = TEMPLATE_DIR) {
  return walk(templateDir);
}

// ---------------------------------------------------------------- writing the shape

/**
 * Files whose kit lines are merged into an operator's own copy instead of being skipped.
 * `.gitignore` keeps credentials out and the ledger in; `.gitattributes` keeps the corpus
 * LF. Skipping them because a file of that name existed lost both (found 2026-09-27: a
 * .env was staged by `git add -A`).
 */
export const MERGED_FILES = Object.freeze(['.gitignore', '.gitattributes']);
const MERGE_MARK = '# fetchproof: the kit\'s rules, added because this file already existed';

/** The template's rule lines this file lacks - comments and blank lines aside. */
export function missingKitLines(root, rel, templateDir = TEMPLATE_DIR) {
  const own = readText(resolve(root, rel));
  if (own === null) return [];
  return kitLinesMissing(own, readText(path.join(templateDir, ...rel.split('/')), ''));
}

/** `missingKitLines` for texts already read: the rule lines of `kit` that `own` lacks. */
function kitLinesMissing(own, kit) {
  // Compared with whitespace collapsed: aligned columns are the same rule.
  const norm = (line) => line.trim().replace(/\s+/g, ' ');
  const have = new Set(own.split(/\r?\n/).map(norm));
  return kit.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !have.has(norm(line)));
}

/** The first line of the kit's AGENTS.md: a file without it is somebody else's. */
export const AGENTS_MARK = '# Research-first project bootstrap';

/** Structure is always repaired; content is never clobbered without `force`. */
/** The topic a project gets when none is given: a placeholder, never a topic. */
export const UNTITLED_TOPIC = 'Untitled topic';

/** The kit's standard place as a project that travels spells it. Each shell the scaffold's commands are written for reads it inside double quotes. */
export const TRAVELLING_KIT = '$HOME/.agents/fetchproof';

/**
 * How a new project spells the kit at `kit` where `--kit` does not say. The files that hold it are pushed and read on another machine:
 * spelled in full they gave away the account's name, and told a builder to run its first command at a path its machine does not have
 * (Fable's review, 2026-12-24, F-93). So it is the standard place's spelling, but where `$HOME` does not lead a shell to it here: for a kit
 * that stands elsewhere, and where a shell's home is not the one the kit goes by - Git's sh takes HOMEDRIVE and HOMEPATH before USERPROFILE.
 */
export function kitSpelling(kit, { env = process.env, home = homeDir() } = {}) {
  const shells = env.HOME || (env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : home);
  const same = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';
  return same(kit, path.join(home, '.agents', 'fetchproof')) && same(shells, home) ? TRAVELLING_KIT : kit;
}

export function scaffoldProject(dir, { topic = UNTITLED_TOPIC, kit = TRAVELLING_KIT, force = false, templateDir = TEMPLATE_DIR, date = today() } = {}) {
  // `force` re-scaffolds around whatever is here, and a ledger with entries is evidence that
  // is never edited: templates written around it left captures no row cites, the state
  // handoff exists to catch (#301). Refused before anything is written.
  //
  // Every file the scaffold reads to decide a write - this ledger, a file it merges the kit's rules into, a file
  // `force` replaces and keeps, the template it writes - is read once, before anything is written, and one that is
  // there and cannot be read is refused, FILE_UNREADABLE, with nothing written (`readTextOrAbsent`, ADR-0252). Read
  // as the empty text, a reading another program refused for a moment counted no ledger entries and wrote templates
  // around a collected corpus, kept no backup of a file `force` replaced, and wrote the operator's .gitignore as the
  // kit's lines alone (named not covered by ADR-0252, the sweep of its class, 2026-11-10).
  if (force) {
    const entries = readTextOrAbsent(resolve(dir, PATHS.ledger), '').split(/\r?\n/).filter((line) => line.trim()).length;
    if (entries) {
      const rows = readCorpus(dir).evidence.length;
      const err = new Error(`${dir} holds a collected corpus (${entries} ledger ${entries === 1 ? 'entry' : 'entries'}, ${rows} evidence ${rows === 1 ? 'row' : 'rows'}) - `
        + '--force would write templates around it. A different topic is a different project; scaffold it in a new folder.');
      err.code = 'COLLECTED_CORPUS';
      throw err;
    }
  }
  // Each template file's step, with the texts it is written from, read here, before the first write. Without
  // `force` a file already here is kept unread, but for one the kit's rules are merged into. With it such a file is
  // merged too: replaced by the kit's, a .gitignore no longer ignored what its operator had listed, and the next
  // `git add -A` staged his secrets.json (Fable's review, 2026-12-24, F-29).
  //
  // Each file the scaffold writes is a file of the project, judged by the kit's one rule before it is read and before
  // the first write (`ownPath`, ADR-0270): a clone's link at a file it merges the kit's rules into or `force` replaces,
  // or at a folder it keeps a .gitkeep in, was written through, to the file it named outside the project (the phase-2
  // review of the locks, round 8, 2026-11-15: the class of the two writers it found outside its task). A backup `force`
  // keeps is judged where it is named, by `keepBackup`.
  const steps = templateFiles(templateDir).map((rel) => {
    const target = resolve(dir, rel);
    const there = exists(target);
    if (there && !force && !MERGED_FILES.includes(rel)) return { rel, keep: true };
    ownPath(dir, target);
    const own = there ? readDocument(target, null) : null;
    const source = readTextOrAbsent(path.join(templateDir, ...rel.split('/')), '');
    return { rel, target, own, source, merge: own !== null && MERGED_FILES.includes(rel) };
  });
  const written = [];
  const skipped = [];
  const merged = [];
  const repaired = [];
  const backups = [];
  // A folder created in a brand-new project is part of scaffolding it, not a repair:
  // "repaired 1" on a fresh project read as if something had been broken. "Existed" means
  // it was already a kit project - its research/ folder - not that the operator had a
  // .gitignore of their own there (found 2026-09-27).
  const existed = isDirectory(resolve(dir, 'research'));
  // A folder's .gitkeep, judged as the template files are above, before the first write.
  for (const entry of LAYOUT) {
    const keep = path.join(resolve(dir, entry.path), '.gitkeep');
    if (entry.dir && !exists(keep)) ownPath(dir, keep);
  }

  for (const entry of LAYOUT) {
    const abs = resolve(dir, entry.path);
    if (entry.dir) {
      if (!isDirectory(abs)) { ensureDir(abs); if (existed) repaired.push(entry.path); }
      const keep = path.join(abs, '.gitkeep');
      if (!exists(keep)) writeText(keep, '');
      continue;
    }
    ensureDir(path.dirname(abs));
  }

  const tokens = { TOPIC: topic, DATE: date, KIT: kit, SLUG: topic.toLowerCase().replace(/[^a-z0-9]+/g, '-') };

  // A token substituted into JSON must be escaped FOR JSON.
  //
  // `template/research/plan.json` holds `"topic": "{{TOPIC}}"`, and the substitution is
  // textual. A topic containing a double quote - `Why "agentic" search costs more` - ends
  // the string early and writes a plan.json that does not parse, so `research.mjs` reads
  // an empty plan and collects nothing, reporting a corpus problem about a file the
  // operator never edited. A backslash or a newline does the same.
  //
  // Escaped per FILE rather than per token: the markdown templates want the topic as
  // Markdown (below), and escaped for JSON there it would put `\"` into prose. `JSON.stringify`
  // minus its surrounding quotes is exactly the string-interior encoding these templates need.
  const jsonTokens = Object.fromEntries(
    Object.entries(tokens).map(([name, value]) => [name, JSON.stringify(String(value)).slice(1, -1)]),
  );
  // And one substituted into Markdown, FOR Markdown. The topic is text from outside - a flag, a
  // builder's request, a remote agent's `collect` - and written as it stood into the contract's
  // heading and the map's Topic section, `Styling the <select> element` or a PHP processing
  // instruction put both tables in doubt: in CI the gate failed after the paid collection (the
  // fresh-eyes re-review of ab08129, F1). The Markdown templates take it as one line that shows it
  // (`escapeLine`); plan.json keeps it as given.
  const markdownTokens = { ...tokens, TOPIC: escapeLine(topic) };

  for (const step of steps) {
    if (step.keep) { skipped.push(step.rel); continue; }
    const { rel, target, own, source } = step;
    if (step.merge) {
      // Appended, so the operator's lines keep their order and the kit's negations
      // (`!research/raw/.fetches.jsonl`) come after any broader rule of theirs - to the text read above, the one
      // reading that also found the rules missing.
      const missing = kitLinesMissing(own, source);
      if (!missing.length) { skipped.push(rel); continue; }
      writeText(target, `${own.replace(/\s*$/, '')}\n\n${MERGE_MARK}\n${missing.join('\n')}\n`);
      merged.push(rel);
      continue;
    }
    const body = renderTemplate(source, rel.endsWith('.json') ? jsonTokens : rel.endsWith('.md') ? markdownTokens : tokens);
    // What `force` replaces is kept, as `brief --force` keeps a brief (#301) - unless it is
    // the template as scaffolded, with nobody's edit in it. A file under research/ is kept
    // beside itself; scaffolding outside it (AGENTS.md, .gitignore, docs/ARCHITECTURE.md) is
    // kept under research/backups/, because phase 1 may commit research/ and the root
    // scaffolding names only, so `<file>.bak-<date>` beside AGENTS.md blocked the next commit.
    const before = own ?? '';
    if (before.trim() && before !== body && !isUneditedTemplate(source, before)) {
      backups.push(keepBackup(dir, rel.startsWith('research/') ? rel : `${BACKUP_DIR}/${rel}`, before, date));
    }
    writeText(target, body);
    written.push(rel);
  }

  return { dir, written, skipped, merged, repaired, backups };
}

/** Shape with no content - the test fixture and the scaffolder are the same call. */
export function createEmptyProject(dir) {
  for (const entry of LAYOUT) {
    const abs = resolve(dir, entry.path);
    if (entry.dir) { ensureDir(abs); writeText(path.join(abs, '.gitkeep'), ''); continue; }
    ensureDir(path.dirname(abs));
    if (!exists(abs)) writeText(abs, '');
  }
  return dir;
}

// ---------------------------------------------------------------- judging the shape

/**
 * Shape problems only. It never judges contract CONTENT - that stays preflight's job.
 */
export function validateProject(root) {
  const findings = [];
  for (const entry of LAYOUT) {
    const abs = resolve(root, entry.path);
    const there = entry.dir ? isDirectory(abs) : exists(abs);
    if (there) continue;
    findings.push({
      severity: entry.gating || entry.required ? 'fail' : 'warn',
      rule: 'shape-missing',
      path: entry.path,
      detail: `${entry.path} is missing from the project shape`,
    });
  }
  // A name the project's own topic holds is the topic's, written where the topic is - unless the topic is that name, a plan never rendered.
  const topic = String(readJson(resolve(root, PATHS.plan), null)?.topic ?? '').trim();
  const own = /^\{\{[A-Z]+\}\}$/.test(topic) ? [] : unresolvedPlaceholders(topic);
  for (const entry of LAYOUT) {
    if (entry.dir) continue;
    const text = readText(resolve(root, entry.path));
    if (text === null) continue;
    const tokens = unresolvedPlaceholders(text).filter((token) => !own.includes(token));
    if (!tokens.length) continue;
    findings.push({
      severity: 'fail',
      rule: 'unresolved-placeholder',
      path: entry.path,
      detail: `${entry.path} still holds ${tokens.map((t) => `{{${t}}}`).join(', ')}`,
    });
  }
  for (const rel of MERGED_FILES) {
    const missing = missingKitLines(root, rel);
    if (!missing.length) continue;
    findings.push({
      severity: 'warn',
      rule: 'kit-rules-missing',
      path: rel,
      detail: `${rel} lacks the kit's rules (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? `, +${missing.length - 4} more` : ''}) - re-run new-project here to add them`,
    });
  }
  const agents = readText(resolve(root, 'AGENTS.md'));
  if (agents !== null && !agents.includes(AGENTS_MARK)) {
    findings.push({
      severity: 'warn',
      rule: 'agents-md-foreign',
      path: 'AGENTS.md',
      detail: `AGENTS.md is this folder's own and carries none of the research-first rules, so an agent here will not see them - add the kit's version (${path.join(TEMPLATE_DIR, 'AGENTS.md')}) to it by hand`,
    });
  }
  return { ok: !findings.some((f) => f.severity === 'fail'), findings };
}
