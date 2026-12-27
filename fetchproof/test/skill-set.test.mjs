// The skill set (ADR-0146): the kit ships one directory per skill under skills/, beside the
// research-first skill, and a router that says which of them may run on which machine.
//
// What these pin, each a property the evidence or the protocol requires:
// - every shipped skill is a VALID skill directory - SKILL.md at its root, a `name` equal to
//   its directory, a description within the specification's 1024 characters (the builder-
//   skills project, E-02) - because a runtime skips or misnames anything else;
// - every skill reaches every skill root, as a sibling of research-first, and --into the
//   project skill directory (E-03: discovery scans subdirectories of a root);
// - the router's table names every skill exactly once, and never routes a builder to a
//   skill that collects (ADR-0010: a builder does not collect).

import { spawnSync } from 'node:child_process';
import { test, describe, assert, fs, path, KIT_ROOT, tempDir, Unsupported, gitsOwnShell } from './harness.mjs';
import { sha256, writeText } from '../lib/core.mjs';
import { listTree, SKILLS_REVISION } from '../lib/shipped.mjs';

describe('skill-set');

const SET = path.join(KIT_ROOT, 'skills');
const names = () => fs.readdirSync(SET).filter((n) => fs.statSync(path.join(SET, n)).isDirectory()).sort();

/** The frontmatter's top-level scalar fields; enough for `name` and `description`. */
function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(m, `${file} has no YAML frontmatter`);
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-z-]+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return fields;
}

/** A markdown table under `## <heading>`, as arrays of trimmed cells, header row dropped. */
function table(text, heading) {
  const at = text.indexOf(`## ${heading}`);
  assert.ok(at >= 0, `no "## ${heading}" section`);
  const rows = [];
  for (const line of text.slice(at).split('\n').slice(1)) {
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|') || /^\|[-| ]+\|$/.test(line)) continue;
    rows.push(line.slice(1, -1).split('|').map((c) => c.trim()));
  }
  return rows.slice(1);
}

const router = () => fs.readFileSync(path.join(SET, 'skill-router', 'SKILL.md'), 'utf8');
const ticked = (cell) => [...cell.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);

test('every shipped skill is a valid skill directory: SKILL.md, name = directory, description within 1024', () => {
  const found = names();
  assert.ok(found.length > 0, 'the skill set is empty');
  for (const name of found) {
    const file = path.join(SET, name, 'SKILL.md');
    assert.ok(fs.existsSync(file), `${name}/ has no SKILL.md - a runtime would not discover it`);
    const fm = frontmatter(file);
    assert.equal(fm.name, name, `${name}/SKILL.md says name: ${fm.name}`);
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${name}: not a valid skill name`);
    assert.ok(fm.name.length <= 64, `${name}: name over 64 characters`);
    assert.ok(fm.description && fm.description.length <= 1024,
      `${name}: description is ${fm.description ? fm.description.length : 0} characters (1-1024)`);
  }
});

test('no shipped skill shares a name with research-first', () => {
  assert.equal(names().includes('research-first'), false);
});

test('the router names every skill the kit ships exactly once, research-first included', () => {
  const listed = table(router(), 'Skill table').map((r) => r[0]);
  const expected = ['research-first', ...names()].sort();
  assert.deepEqual([...listed].sort(), expected, 'the router table and skills/ disagree');
  assert.equal(new Set(listed).size, listed.length, 'a skill is listed twice');
  // Fable's review, 2026-12-24, F-39: the page that says what the install touches said "the shipped skill set", and named one.
  const readme = fs.readFileSync(path.join(KIT_ROOT, '..', 'README.md'), 'utf8');
  assert.deepEqual(names().filter((name) => !readme.includes(`\`${name}\``)), [], 'README.md does not name these skills, which the install writes');
});

// Fable's review, 2026-12-24, F-78 and F-38: LICENSE, NOTICE and LICENSES/ stand at the repository's root, which no install copies. What went into a
// kit's home, a project's skills and a new project named no licence, and two skills said nowhere whose text they follow (ADR-0130, amended).
test('whatever an install or a new project writes says what licence it is under, and a skill that follows another carries its notice', () => {
  const read = (...at) => fs.readFileSync(path.join(KIT_ROOT, ...at), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(read('LICENSE'), read('..', 'LICENSE'), 'the licence of the deployed kit is not the repository\'s');
  const own = `under the PolyForm Shield License 1.0.0: https://polyformproject.org/licenses/shield/1.0.0\n${read('LICENSE').match(/^Required Notice: .*$/m)[0]}\n`;
  const received = [...read('..', 'REUSE.toml').matchAll(/"fetchproof\/(skills\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(received.length > 10, 'the premise: REUSE.toml lists what was received');
  const texts = ['template/AGENTS.md', ...['skill', 'skills'].flatMap((dir) => listTree(path.join(KIT_ROOT, dir)).map((rel) => `${dir}/${rel}`))]
    .filter((rel) => !rel.endsWith('/LICENSE.txt') && !received.some((p) => (p.endsWith('/**') ? rel.startsWith(p.slice(0, -2)) : rel === p)));
  assert.deepEqual(texts.filter((rel) => !read(rel).endsWith(own)), [], 'the kit\'s own, and without its licence at the end');
  const licences = Object.fromEntries([...new Set(received.map((p) => p.split('/')[1]))].map((name) => [name, read('skills', name, 'LICENSE.txt')]));
  assert.deepEqual(Object.keys(licences).filter((name) => !licences[name].endsWith(read('..', 'LICENSES', 'Apache-2.0.txt'))), [], 'received, and without the text of its licence');
  const mit = read('..', 'LICENSES', 'MIT.txt');
  const permission = mit.slice(mit.indexOf('Permission is hereby granted'));
  const followed = mit.match(/^Copyright .*$/gm);
  assert.equal(followed.length, 2, 'the premise: two skills follow another');
  for (const line of followed) {
    assert.equal(Object.values(licences).filter((text) => text.includes(`${line}\n\n${permission}`)).length, 1, `${line}: with its permission in the folder of one skill`);
    assert.ok(read('..', 'NOTICE').includes(line), `${line}: in NOTICE`);
  }
});

// ADR-0305: an older kit leaves the copy of a newer one by this number alone, where a project shared by two machines holds the skills.
test('SKILLS_REVISION is raised with every change to a shipped skill', () => {
  const files = ['skill', 'skills'].flatMap((dir) => listTree(path.join(KIT_ROOT, dir)).map((rel) => `${dir}/${rel}`)).sort();
  const digest = sha256(files.map((rel) => `${rel}\n${fs.readFileSync(path.join(KIT_ROOT, ...rel.split('/')), 'latin1').replaceAll('\r\n', '\n')}`).join('\n')).slice(0, 16);
  assert.deepEqual([SKILLS_REVISION, digest], [4, '9d4a3d5b19b9cfaf'], `a shipped skill changed: raise SKILLS_REVISION in lib/shipped.mjs by one, and write [${SKILLS_REVISION + 1}, '${digest}'] here`);
});

test('the router never sends a builder to a skill that collects', () => {
  const rows = table(router(), 'Skill table');
  const collects = new Map(rows.map(([skill, c]) => [skill, c]));
  for (const [skill, c, , builder] of rows) {
    assert.ok(['yes', 'stage', 'no'].includes(c), `${skill}: Collects is "${c}"`);
    if (c === 'yes') assert.match(builder, /^never/, `${skill} collects but is routed on a builder: "${builder}"`);
    if (c === 'stage' && !/^never/.test(builder)) {
      assert.match(builder, /fact-request/, `${skill} collects in one stage; on a builder that stage must become fact-request`);
    }
  }
  // The routes by state: every skill a builder row names must not be a collecting one.
  for (const [role, state, use] of table(router(), 'Step 2: route by state')) {
    if (role !== 'builder') continue;
    for (const skill of ticked(use)) {
      assert.ok(collects.has(skill), `builder route "${state}" names ${skill}, which the skill table does not list`);
      assert.notEqual(collects.get(skill), 'yes', `builder route "${state}" sends a builder to ${skill}, which collects`);
    }
  }
  // The task table applies on both machines once building is allowed: no collecting skill there.
  for (const [task, use] of table(router(), 'Step 3: route by task (once building is allowed)')) {
    for (const skill of ticked(use)) {
      assert.ok(collects.has(skill), `task "${task}" names ${skill}, which the skill table does not list`);
      assert.notEqual(collects.get(skill), 'yes', `task "${task}" routes to ${skill}, which collects`);
    }
  }
});

test('auto-build readiness script rejects a missing --base value', () => {
  const bash = gitsOwnShell('bash');
  if (!bash) throw new Unsupported('NO_BASH', 'bash is required to run the auto-build readiness script');

  const script = path.join(SET, 'auto-build', 'scripts', 'pr-readiness.sh');
  for (const args of [
    ['123', '--base'], ['123', '--base='], ['123', '--base', '--base=main'], ['123', '--base', '--help'],
  ]) {
    const result = spawnSync(bash, [script, ...args], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true,
    });
    assert.equal(result.status, 3, result.error?.message || result.stderr);
    assert.match(result.stderr, /BLOCKED: --base requires a branch/);
  }
});

test('auto-build readiness script accepts hyphen-leading base refs', () => {
  const bash = gitsOwnShell('bash');
  if (!bash) throw new Unsupported('NO_BASH', 'bash is required to run the auto-build readiness script');

  const script = path.join(SET, 'auto-build', 'scripts', 'pr-readiness.sh');
  for (const args of [
    ['123', '--base', '-foo', '--help'], ['123', '--base=-foo', '--help'], ['123', '--base=--foo', '--help'],
  ]) {
    const result = spawnSync(bash, [script, ...args], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true,
    });
    assert.equal(result.status, 3, result.error?.message || result.stderr);
    assert.doesNotMatch(result.stderr, /BLOCKED: --base requires a branch/);
    assert.match(result.stdout, /Usage:/);
  }
});

test('the router names no model and no runtime (ADR-0012)', () => {
  assert.doesNotMatch(router(), /\b(claude|gpt|gemini|opus|sonnet|haiku|copilot|codex|cursor)\b/i);
});

test('deploy puts every skill in every skill root, beside research-first, and --into the project', async () => {
  const { deploy, shippedSkills, deployedDrift } = await import('../lib/installer.mjs');
  const rootA = tempDir('fetchproof-skillset-a-');
  const rootB = tempDir('fetchproof-skillset-b-');
  const project = tempDir('fetchproof-skillset-project-');
  writeText(path.join(project, 'AGENTS.md'), '# a project\n');
  const cfg = path.join(tempDir('fetchproof-skillset-cfg-'), 'c.json');
  writeText(cfg, JSON.stringify({ skillRoots: [rootA, rootB] }));
  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: cfg,
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-skillset-state-'), 'install.json'),
  };
  const kitHome = path.join(tempDir('fetchproof-skillset-home-'), 'fetchproof');

  const result = deploy({ from: KIT_ROOT, kitHome, env, into: project });
  assert.equal(result.ok, true);
  const set = shippedSkills(KIT_ROOT);
  assert.deepEqual(set, names());
  for (const root of [rootA, rootB, path.join(project, '.claude', 'skills')]) {
    assert.ok(fs.existsSync(path.join(root, 'research-first', 'SKILL.md')), `${root}: research-first missing`);
    for (const name of set) {
      assert.ok(fs.existsSync(path.join(root, name, 'SKILL.md')), `${root}: ${name} was not deployed`);
      assert.equal(fs.existsSync(path.join(root, 'research-first', name)), false,
        `${name} was nested inside research-first, where no runtime discovers it`);
    }
  }
  assert.equal(deployedDrift({ from: KIT_ROOT, kitHome, env }).drifted, 0, 'a fresh deploy drifted');

  // A root deployed before the set existed is a stale deployment, and is reported as one.
  fs.rmSync(path.join(rootB, set[0]), { recursive: true, force: true });
  const drift = deployedDrift({ from: KIT_ROOT, kitHome, env });
  const gone = drift.skills.find((s) => s.location === path.join(rootB, set[0]));
  assert.ok(gone && gone.missing.includes('SKILL.md'), 'a set skill absent from a deployed root was not reported');
});

test('auto-build carries the kit note that governs it, and the router points at it', () => {
  const note = path.join(SET, 'auto-build', 'references', 'fetchproof.md');
  assert.ok(fs.existsSync(note), 'auto-build/references/fetchproof.md is missing');
  const text = fs.readFileSync(note, 'utf8');
  for (const must of ['handoff.mjs', 'preflight.mjs', 'fact-request', 'awaiting collector',
    'awaiting owner', 'ends its turn', 'never pre-approves', '--no-verify',
    'head commit', 'approval lapses', 'match-head-commit', 'fresh approval', 'Unattended runs stop at the Mandate',
    'volatile automatically', 'refreshDays', 'Stale, not relied on', 'stale acknowledged', 'resume-from-disk', 'commit-report', 'cite-in-code']) {
    assert.ok(text.includes(must), `the auto-build note no longer says ${must}`);
  }
  assert.doesNotMatch(text, /\b(claude|gpt|gemini|opus|sonnet|haiku|copilot|codex|cursor)\b/i);
  const route = table(router(), 'Step 3: route by task (once building is allowed)')
    .find(([, use]) => use.includes('`auto-build`'));
  assert.ok(route && route[1].includes('references/fetchproof.md'), 'the router does not point auto-build at its note');
});

test('every references/*.md a shipped skill names is shipped where it says (ADR-0190)', () => {
  // lead-orchestrator 1.x named three references it did not ship, and auto-build pointed at two
  // of them: an agent that followed the text found nothing. A name resolves in the skill whose
  // file names it, or in the skill named just before it ("lead-orchestrator's `references/x.md`").
  // "its references/x.md" points at a skill named earlier in the sentence, and an HTML comment
  // records history (the name a file was received under), so neither is checked.
  const set = names();
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : []);
  const missing = [];
  for (const skill of set) {
    for (const file of walk(path.join(SET, skill))) {
      const text = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      for (const m of text.matchAll(/(?:\b([a-z][a-z0-9-]*)'s\s+|\b(its)\s+)?`?(references\/[\w.-]+\.md)/g)) {
        if (m[2]) continue;
        const owner = m[1] && set.includes(m[1]) ? m[1] : skill;
        if (!fs.existsSync(path.join(SET, owner, m[3]))) missing.push(`${path.relative(SET, file)} names ${owner}/${m[3]}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('lead-orchestrator\'s kit note answers what 2.0 sends there (ADR-0190)', () => {
  // 2.0's Phase 0 reads the research folder convention from the note's "Readiness", which its
  // own integration reference used to carry; and its description triggers on "continue" and
  // "resume", as resume-from-disk's does, while Phase R starts a fresh run when none exists.
  const dir = path.join(SET, 'lead-orchestrator');
  const note = fs.readFileSync(path.join(dir, 'references', 'fetchproof.md'), 'utf8');
  const section = (title) => note.split(/^## /m).find((s) => s.startsWith(title)) ?? '';
  const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  assert.match(skill, /references\/fetchproof\.md`, "Readiness"/, 'Phase 0 no longer points at Readiness');
  assert.match(section('1. Readiness'), /\*\*Research folder\.\*\*[\s\S]*new-project\.mjs/);
  assert.match(skill.split('\n---')[0], /"resume"/, 'the description no longer triggers on resume');
  assert.match(section('2. Which skill'), /`resume-from-disk`/);
});

// ADR-0196 (2026-10-25). A builder sub-agent has no access to the lead's conversation, so the
// kit's research-to-code rules reached a parallel builder only if the lead happened to paste
// them: the received builder template carries the unit's E-nn list (agent-briefs.md, section 4)
// but only "implement ... from the brief's claims", and Phase 2's task statement names a brief,
// not a row. And the research phase was the one place principle 4 ("No agent reviews its own
// work") did not reach: one researcher collects, rewrites, grades and declares the review. The
// kit note carries all of it, never the received text (ADR-0146, ADR-0190), so these read the
// note's own items, with line wrapping folded to single spaces, and fail when a line of one goes.
const BRIEFS = '5. Briefs and reviewers';
const kitNoteSection = () => fs.readFileSync(path.join(SET, 'lead-orchestrator', 'references', 'fetchproof.md'), 'utf8')
  .split(/^## /m).find((s) => s.startsWith(BRIEFS)) ?? '';
/** The top-level `- **<label>...` item of that section, up to the next one, whitespace folded. */
function kitNoteItem(label) {
  const s = kitNoteSection();
  const at = s.indexOf(`\n- **${label}`);
  if (at < 0) return '';
  const rest = s.slice(at + 1);
  const end = rest.slice(1).search(/\n- \*\*/);
  return (end < 0 ? rest : rest.slice(0, end + 1)).replace(/\s+/g, ' ');
}

test('lead-orchestrator\'s kit note puts the E-## rows, cite-in-code and contract-tests in every builder brief (ADR-0196)', () => {
  assert.ok(kitNoteSection(), `the kit note has no "## ${BRIEFS}" section`);
  assert.match(kitNoteItem('Phase 2'), /task statement names the `E-##` rows/, 'Phase 2\'s task statement no longer names E-## rows');
  const builder = kitNoteItem('Builder brief');
  assert.ok(builder, 'no **Builder brief.** item');
  assert.match(builder, /pastes/, 'the builder item no longer says the brief pastes the rules');
  assert.match(builder, /the unit's `E-##` rows/, 'the builder brief no longer carries the unit\'s E-## rows');
  assert.match(builder, /`cite-in-code` rule[^.]*`E-##` comment/, 'the builder brief no longer carries the cite-in-code rule');
  // U4 review F2 (2026-10-25): Phase 1b makes one research project per topic, so E-01, E-02 ...
  // repeat across a run, and cite-in-code's comment names the project's EVIDENCE.md outside the
  // root; a summary without that part sends a pasting builder to the wrong row.
  assert.match(builder, /`E-##` comment[^.]*naming its `EVIDENCE\.md` path when the project is not the repository root/,
    'the builder brief\'s cite-in-code rule no longer names the EVIDENCE.md path outside the root');
  assert.match(builder, /`contract-tests` rule[^.]*red-first[^.]*`E-##: /, 'the builder brief no longer carries the contract-tests rule');
});

test('lead-orchestrator\'s kit note has a research reviewer with five checks and no gate token (ADR-0196)', () => {
  const reviewer = kitNoteItem('Research reviewer');
  assert.ok(reviewer, 'no **Research reviewer.** item');
  for (const [what, re] of [
    ['fresh context', /fresh-context sub-agent/],
    ['read-only on research/', /read-only on `research\/`/],
    ['never sees the researcher\'s conversation', /never sees the researcher's conversation/],
    // U4 review F4 (2026-10-25): "before handoff" read as both phase 1's hand-off and handoff.mjs.
    ['runs after PASS, at Phase 1b\'s exit, before Phase 2 relies on the brief',
      /after preflight PASS, at Phase 1b's exit, before Phase 2 relies on the brief/],
    ['check: the quote supports the claim', /quote supports the claim as written/],
    ['check: scope, tier, region and version', /scope, tier, region and version/],
    ['check: qualifiers clipped by an ellipsis or outside the quote', /clipped by an ellipsis or [^;]*just outside the quote/],
    ['check: every number appears in the quote', /every number in the claim appears in the quote/],
    ['check: the source owns the fact', /source owns the fact/],
    ['findings go to RUN.md and the researcher', /`RUN\.md`[^;]*back to the researcher/],
    ['the researcher\'s three remedies', /changes the claim, adds evidence or marks the unknown `KNOWN-UNKNOWN`/],
    ['the reviewer never edits research/', /never edits `research\/`/],
    ['no gate token, no approval condition', /No gate token, no approval condition/],
    ['the gate commands behave as today', /preflight, `brief\.mjs --state` and handoff behave exactly as/],
  ]) assert.match(reviewer, re, `the research reviewer item no longer says: ${what}`);
  // Found 2026-10-25 in the U4 review (F1): every line above checks that words are present, so a
  // sentence added beside them - "Phase 2 does not start ... until the reviewer has signed off
  // every row" - made the role the approval condition ADR-0074 and ADR-0107 refuse, and this test
  // stayed green. The item may say what the reviewer is not ("no approval condition"); it may not
  // make anything wait for the reviewer's sign-off or approval. It is a word list: a gate phrased
  // in other words still passes, and review carries the rest.
  assert.doesNotMatch(reviewer, /sign(?:s|ed|ing)?[- ]?off|until the reviewer|approv(?!al condition)/i,
    'the research reviewer item makes its review a sign-off or an approval condition (ADR-0074, ADR-0107)');
});

test('lead-orchestrator\'s kit note gives the spec reviewer a research-conformance duty (ADR-0196)', () => {
  const spec = kitNoteItem('Spec reviewer');
  assert.ok(spec, 'no **Spec reviewer** item');
  assert.match(spec, /Phase 4b/, 'the duty is no longer placed in Phase 4b');
  assert.match(spec, /research-derived constant or behaviour[^.]*traces to an `E-##` row whose quote supports it/);
  assert.match(spec, /missing or unsupported trace is a finding/);
  assert.match(spec, /outside the repository root it names the `EVIDENCE\.md` the row is read in/,
    'the spec reviewer\'s trace no longer names the EVIDENCE.md outside the root (U4 review F2)');
});

test('the router names the default build path, and lead-orchestrator as optional, for parallel units (ADR-0196)', () => {
  const text = router();
  const step3 = text.slice(text.indexOf('## Step 3'), text.indexOf('## Skill table')).replace(/\s+/g, ' ');
  assert.match(step3, /default build path is `build-from-brief` with `day-one-tasks`, `cite-in-code` and `contract-tests`/);
  // U4 review F3 (2026-10-25): the kit note's briefs carry these two rules, not day-one-tasks.
  assert.match(step3, /its builder briefs carry the `cite-in-code` and `contract-tests` rules/,
    'the router no longer names the rules lead-orchestrator\'s builder briefs carry');
  const row = table(text, 'Step 3: route by task (once building is allowed)').find(([, use]) => use.startsWith('`lead-orchestrator`'));
  assert.ok(row, 'the task table no longer routes to lead-orchestrator');
  assert.match(row[1], /optional[^|]*parallel/, 'the lead-orchestrator route no longer says it is optional, for parallel units');
});

test('deploy leaves a same-named skill that is not the kit\'s as it is, and drift ignores it', async () => {
  const { deploy, deployedDrift } = await import('../lib/installer.mjs');
  const root = tempDir('fetchproof-skillset-own-');
  const project = tempDir('fetchproof-skillset-own-project-');
  writeText(path.join(project, 'AGENTS.md'), '# a project\n');
  const own = '---\nname: brainstorming\ndescription: MY OWN\n---\n';
  writeText(path.join(root, 'brainstorming', 'SKILL.md'), own);
  writeText(path.join(root, 'brainstorming', 'notes.md'), 'mine\n');
  writeText(path.join(project, '.claude', 'skills', 'brainstorming', 'SKILL.md'), own);
  const cfg = path.join(tempDir('fetchproof-skillset-own-cfg-'), 'c.json');
  writeText(cfg, JSON.stringify({ skillRoots: [root] }));
  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: cfg,
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-skillset-own-state-'), 'install.json'),
  };
  const kitHome = path.join(tempDir('fetchproof-skillset-own-home-'), 'fetchproof');

  const preview = deploy({ from: KIT_ROOT, kitHome, env, into: project, dryRun: true });
  assert.ok(preview.skillConflicts.includes(path.join(root, 'brainstorming')), 'the dry run did not name the conflict');
  assert.equal(fs.readFileSync(path.join(root, 'brainstorming', 'SKILL.md'), 'utf8'), own);

  for (let run = 0; run < 2; run++) {
    const result = deploy({ from: KIT_ROOT, kitHome, env, into: project });
    assert.equal(result.ok, true);
    assert.deepEqual(result.skillConflicts.sort(),
      [path.join(project, '.claude', 'skills', 'brainstorming'), path.join(root, 'brainstorming')].sort());
    assert.equal(fs.readFileSync(path.join(root, 'brainstorming', 'SKILL.md'), 'utf8'), own, 'the user\'s skill was overwritten');
    assert.equal(fs.readFileSync(path.join(project, '.claude', 'skills', 'brainstorming', 'SKILL.md'), 'utf8'), own);
    assert.ok(fs.existsSync(path.join(root, 'careful-coding', 'SKILL.md')), 'the other set skills were not deployed');
  }
  const drift = deployedDrift({ from: KIT_ROOT, kitHome, env });
  assert.equal(drift.skills.some((s) => s.location === path.join(root, 'brainstorming')), false, 'somebody else\'s skill was reported as drift');
  assert.equal(drift.drifted, 0);
});

/** A disposable kit source, skill root, project and install state, for deploys that change the source. */
function sandbox(prefix) {
  const from = path.join(tempDir(`${prefix}-from-`), 'fetchproof');
  fs.cpSync(KIT_ROOT, from, { recursive: true, filter: (src) => !/[\\/](node_modules|__pycache__)$/.test(src) });
  const root = tempDir(`${prefix}-root-`);
  const project = tempDir(`${prefix}-project-`);
  writeText(path.join(project, 'AGENTS.md'), '# a project\n');
  const cfg = path.join(tempDir(`${prefix}-cfg-`), 'c.json');
  writeText(cfg, JSON.stringify({ skillRoots: [root] }));
  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: cfg,
    FETCHPROOF_INSTALL_STATE: path.join(tempDir(`${prefix}-state-`), 'install.json'),
  };
  const kitHome = path.join(tempDir(`${prefix}-home-`), 'fetchproof');
  return { from, root, project, env, kitHome };
}

test('a recorded path is not ownership: a user skill put where the kit\'s was is left as it is', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const { from, root, env, kitHome } = sandbox('fetchproof-skillset-replaced');
  assert.equal(deploy({ from, kitHome, env }).ok, true);
  fs.rmSync(path.join(root, 'brainstorming'), { recursive: true, force: true });
  const own = '---\nname: brainstorming\ndescription: MINE\n---\n';
  writeText(path.join(root, 'brainstorming', 'SKILL.md'), own);
  assert.ok(deploy({ from, kitHome, env, dryRun: true }).skillConflicts.includes(path.join(root, 'brainstorming')));
  const result = deploy({ from, kitHome, env });
  assert.ok(result.skillConflicts.includes(path.join(root, 'brainstorming')));
  assert.equal(fs.readFileSync(path.join(root, 'brainstorming', 'SKILL.md'), 'utf8'), own, 'the user\'s skill was overwritten through the record');
});

test('the kit\'s own copy in a project bound earlier is still updated after the source changed', async () => {
  const { deploy, deployedDrift } = await import('../lib/installer.mjs');
  const { from, root, project, env, kitHome } = sandbox('fetchproof-skillset-update');
  assert.equal(deploy({ from, kitHome, env, into: project }).ok, true);
  assert.equal(deploy({ from, kitHome, env }).ok, true);
  fs.appendFileSync(path.join(from, 'skills', 'brainstorming', 'SKILL.md'), '\nan update\n');
  assert.ok(deployedDrift({ from, kitHome, env }).skills.some((s) => s.location === path.join(root, 'brainstorming') && s.changed.includes('SKILL.md')),
    'the kit\'s stale copy was not reported as drift');
  const result = deploy({ from, kitHome, env, into: project });
  assert.deepEqual(result.skillConflicts, [], 'the kit\'s own stale copies were taken for somebody else\'s');
  for (const dir of [path.join(root, 'brainstorming'), path.join(project, '.claude', 'skills', 'brainstorming')]) {
    assert.ok(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8').includes('an update'), `${dir} was not updated`);
  }
});

test('a set skill is mirrored: a file the kit no longer ships is drift, and the next deploy removes it', async () => {
  const { deploy, deployedDrift, driftNote } = await import('../lib/installer.mjs');
  const { from, root, project, env, kitHome } = sandbox('fetchproof-skillset-mirror');
  const dropped = path.join(from, 'skills', 'break-test', 'references', 'retired.md');
  writeText(dropped, 'a reference a later kit dropped\n');
  assert.equal(deploy({ from, kitHome, env, into: project }).ok, true);
  const orphans = [path.join(root, 'break-test', 'references', 'retired.md'),
    path.join(project, '.claude', 'skills', 'break-test', 'references', 'retired.md')];
  fs.rmSync(dropped);
  const drift = deployedDrift({ from, kitHome, env });
  assert.ok(drift.skills.some((s) => s.location === path.join(root, 'break-test') && s.extra.includes('references/retired.md')),
    'the orphaned file was not reported');
  assert.ok(drift.drifted > 0, 'an orphaned file in a set skill read as no drift');
  assert.match(driftNote(drift), /orphaned/);
  assert.deepEqual(deploy({ from, kitHome, env, into: project }).skillConflicts, []);
  for (const file of orphans) assert.equal(fs.existsSync(file), false, `${file} survived the deploy`);
  assert.ok(fs.existsSync(path.join(root, 'break-test', 'references', 'fetchproof.md')), 'the mirror removed a shipped file');
});

function permissionFixture() {
  const from = tempDir('fetchproof-ro-source-');
  writeText(path.join(from, 'README.md'), '# kit\n');
  writeText(path.join(from, 'bin', 'selftest.mjs'), '// the runner\n');
  // The files every kit ships (ADR-0111): a repeat deploy goes back into a kit folder, and a
  // recorded folder holding none of them is refused (#327).
  for (const rel of ['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs']) writeText(path.join(from, ...rel.split('/')), '// fixture kit\n');
  const kitHome = path.join(tempDir('fetchproof-ro-home-'), 'fetchproof');
  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: path.join(tempDir('fetchproof-ro-cfg-'), 'c.json'),
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-ro-state-'), 'install.json'),
  };
  return { from, kitHome, env };
}

// Only fixture files are restored: Windows chmod clears their read-only attribute so the
// harness can remove its own scratch even when a regression stops before the repair.
function restoreFixtureWrite(files) {
  for (const file of files) {
    if (fs.existsSync(file)) fs.chmodSync(file, 0o644);
  }
}

test('a second deploy over its own output survives a read-only source tree', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const fixture = permissionFixture();
  const source = path.join(fixture.from, 'README.md');
  const target = path.join(fixture.kitHome, 'README.md');
  // Exercise the actual POSIX mode or Windows read-only attribute, not a platform skip.
  fs.chmodSync(source, 0o444);
  try {
    assert.equal(deploy(fixture).ok, true, 'the first deploy refused');
    assert.equal(deploy(fixture).ok, true, 'the second deploy refused');
    assert.equal(fs.readFileSync(target, 'utf8'), '# kit\n');
    assert.equal(fs.statSync(target).mode & 0o200, 0o200, 'the copied file stayed read-only');
    fs.chmodSync(target, 0o444);
    assert.equal(deploy(fixture).ok, true, 'a deploy over earlier read-only output refused');
    assert.equal(fs.statSync(target).mode & 0o200, 0o200, 'earlier output stayed read-only');
  } finally {
    restoreFixtureWrite([source, target]);
  }
});

test('a writable source replaces earlier read-only output with the new bytes', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const fixture = permissionFixture();
  const source = path.join(fixture.from, 'README.md');
  const target = path.join(fixture.kitHome, 'README.md');
  fs.chmodSync(source, 0o644);
  assert.equal(deploy(fixture).ok, true);
  writeText(source, '# updated kit\n');
  fs.chmodSync(target, 0o444);
  try {
    assert.equal(deploy(fixture).ok, true, 'normal source could not replace read-only output');
    assert.equal(fs.readFileSync(target, 'utf8'), '# updated kit\n');
    assert.equal(fs.statSync(target).mode & 0o200, 0o200, 'replacement stayed read-only');
  } finally {
    restoreFixtureWrite([source, target]);
  }
});

test('deploy preserves POSIX executable permissions and makes the hook executable', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const fixture = permissionFixture();
  const executable = path.join(fixture.from, 'bin', 'fixture-tool');
  const hook = path.join(fixture.from, 'githooks', 'pre-commit');
  const installedExecutable = path.join(fixture.kitHome, 'bin', 'fixture-tool');
  const installedHook = path.join(fixture.kitHome, 'githooks', 'pre-commit');
  const executableText = '#!/bin/sh\nprintf fixture\\n\n';
  const hookText = '#!/bin/sh\nexit 0\n';
  writeText(executable, executableText);
  writeText(hook, hookText);
  if (process.platform !== 'win32') fs.chmodSync(executable, 0o555);
  fs.chmodSync(hook, 0o444);
  try {
    assert.equal(deploy(fixture).ok, true);
    assert.equal(deploy(fixture).ok, true, 'repeat deployment of the executable/hook refused');
    assert.equal(fs.readFileSync(installedExecutable, 'utf8'), executableText);
    assert.equal(fs.readFileSync(installedHook, 'utf8'), hookText);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(installedExecutable).mode & 0o777, 0o755, 'source execute bits were lost');
      assert.equal(fs.statSync(executable).mode & 0o777, 0o555, 'the source permissions were changed');
      assert.equal(fs.statSync(installedHook).mode & 0o777, 0o755, 'the deployed hook is not executable');
    }
  } finally {
    restoreFixtureWrite([executable, hook, installedExecutable, installedHook]);
  }
});
