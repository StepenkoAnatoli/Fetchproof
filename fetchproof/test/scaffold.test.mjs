// The canonical project shape has one owner (ADR-0001). These are the tests that would
// have caught the drift: 76 of 112 tests failing on a fresh checkout because the fixture
// invented a directory the template never carried.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, makeProject, corrupt, tempDir, fs, path, KIT_ROOT, requireCapability, requireSymlink } from './harness.mjs';
import { PATHS, resolve, readText, writeText } from '../lib/core.mjs';
import {
  LAYOUT, GATE_MARKERS, HOOK_MODE, hookExecutability, scaffoldProject, createEmptyProject,
  validateProject, renderTemplate, unresolvedPlaceholders, templateFiles, TEMPLATE_DIR, missingKitLines, kitSpelling,
} from '../lib/scaffold.mjs';
import { isGated } from '../lib/gate.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { applyRequest } from '../lib/requests.mjs';

describe('scaffold');

test('LAYOUT holds twelve entries and is the one definition of shape', () => {
  assert.equal(LAYOUT.length, 12);
  assert.equal(new Set(LAYOUT.map((e) => e.path)).size, 12, 'no entry is declared twice');
});

test('the gate markers DERIVE from LAYOUT rather than keeping their own list', () => {
  assert.deepEqual([...GATE_MARKERS], LAYOUT.filter((e) => e.gating).map((e) => e.path));
  assert.equal(GATE_MARKERS.length, 4);
});

test('.gitattributes is a LAYOUT entry but NOT a gate marker', () => {
  assert.ok(LAYOUT.some((e) => e.path === PATHS.gitattributes));
  assert.equal(GATE_MARKERS.includes(PATHS.gitattributes), false,
    'a project without it still gates - it just breaks on a Windows builder');
});

test('kit.json and the architecture map travel with the scaffold, and neither gates', () => {
  for (const entry of [PATHS.kit, PATHS.architecture]) {
    assert.ok(LAYOUT.some((e) => e.path === entry), `${entry} is missing from LAYOUT`);
    assert.equal(GATE_MARKERS.includes(entry), false);
  }
});

test('the fixture and the scaffolder are the same call', () => {
  const empty = createEmptyProject(tempDir());
  for (const entry of LAYOUT) {
    const abs = resolve(empty, entry.path);
    assert.ok(fs.existsSync(abs), `createEmptyProject did not produce ${entry.path}`);
  }
  assert.ok(fs.existsSync(path.join(empty, 'research', 'raw')), 'research/raw/ is real, not invented by a fixture');
});

test('scaffoldProject renders every template file with no placeholder left behind', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Widget pricing', kit: '~/.agents/fetchproof' }).dir;
  for (const rel of templateFiles()) {
    const text = readText(resolve(dir, rel));
    assert.notEqual(text, null, `${rel} was not written`);
    assert.deepEqual(unresolvedPlaceholders(text), [], `${rel} still holds a placeholder`);
  }
  assert.match(readText(resolve(dir, PATHS.discovery)), /Widget pricing/);
});

// Found 2026-09-27 reading a real returned package: START_HERE.md said
// "node ~/.agents/fetchproof\bin\doctor.mjs". In bash each \b is an escaped b, so it ran
// ".../fetchproofbindoctor.mjs" - MODULE_NOT_FOUND - and every other template file already
// wrote /bin/. Scaffolded with this kit's own path, every command a project's documents give
// must name a file that exists, read exactly as written.
test('every node command in a scaffolded project names a kit file that exists', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything', kit: KIT_ROOT }).dir;
  const commands = [];
  for (const rel of templateFiles().filter((f) => f.endsWith('.md'))) {
    for (const [, file] of readText(resolve(dir, rel)).matchAll(/\bnode\s+("[^"]+"|\S+\.mjs)/g)) {
      commands.push({ rel, file: file.replace(/^"|"$/g, '') });
    }
  }
  assert.ok(commands.some((c) => c.rel === 'START_HERE.md'), 'START_HERE.md gives no command - this test is vacuous');
  for (const { rel, file } of commands) {
    assert.ok(fs.existsSync(file), `${rel} tells its reader to run "node ${file}", which does not exist`);
  }
});

// docs/decisions/2026-09-27-kit-path-spelling. A project that travels spells the kit
// $HOME/.agents/fetchproof, and every command double-quotes its path. That reaches node as one
// absolute path in every PowerShell (U-2) and in bash and zsh (U-3), with a space in the home
// folder. The bare ~ it replaced reaches node literally in Windows PowerShell 5.1, 7.4 and 7.5
// (U-1), and a quoted ~ is never expanded (U-3).
const TRAVELLING_KIT = '$HOME/.agents/fetchproof';
const SH = ['sh', '/bin/sh'].find((candidate) => spawnSync(candidate, ['-c', 'echo ok'], { encoding: 'utf8' }).stdout?.trim() === 'ok') ?? null;

// What node receives when a reader types "node <arg>": through Windows PowerShell 5.1 on Windows,
// the shell Windows ships, and through sh elsewhere. The home folder is the one given.
function argumentNodeReceives(arg, home) {
  // No quote characters inside: Windows PowerShell 5.1 rewrites embedded double quotes in an
  // argument to a native command, and the probe must not be the thing that breaks.
  const echo = 'process.stdout.write(String(process.argv[1]))';
  if (process.platform === 'win32') {
    const script = `& '${process.execPath}' -e '${echo}' ${arg}`;
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { encoding: 'utf8', env: { ...process.env, USERPROFILE: home, HOME: home } }).stdout ?? '';
  }
  requireCapability(SH, 'SHELL-NOT-FOUND', 'no POSIX sh on this host');
  return spawnSync(SH, ['-c', `"${process.execPath}" -e '${echo}' ${arg}`], { encoding: 'utf8', env: { ...process.env, HOME: home } }).stdout ?? '';
}

test('a travelling project\'s commands reach node whole, from a home folder with a space', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything', kit: TRAVELLING_KIT }).dir;
  const home = path.join(tempDir('fp-home-'), 'a home with space');
  fs.mkdirSync(path.join(home, '.agents'), { recursive: true });
  fs.symlinkSync(KIT_ROOT, path.join(home, '.agents', 'fetchproof'), 'junction');
  const commands = [];
  for (const rel of templateFiles().filter((file) => file.endsWith('.md'))) {
    for (const [, arg] of readText(resolve(dir, rel)).matchAll(/\bnode\s+("[^"]+"|\S+?\.mjs)/g)) commands.push({ rel, arg });
  }
  assert.ok(commands.length >= 10, `only ${commands.length} commands found - this test is looking in the wrong place`);
  for (const { rel, arg } of commands) {
    const received = argumentNodeReceives(arg, home);
    assert.ok(received && fs.existsSync(received), `${rel}: "node ${arg}" hands node ${JSON.stringify(received)}, which is not a file`);
  }
});

// Fable's review, 2026-12-24, F-93: the files a new project is made of named the kit by the account's home folder, and are pushed.
test('a project spells the kit at the standard place by $HOME, unless a shell here has another home or the kit stands elsewhere', () => {
  const [home, other] = [tempDir('fp-home-'), tempDir('fp-other-home-')];
  const kit = path.join(home, '.agents', 'fetchproof');
  const [drive, rest] = [path.parse(home).root.slice(0, 2), (dir) => dir.slice(2)];
  for (const [env, spelled] of [
    [{}, TRAVELLING_KIT], [{ HOME: home }, TRAVELLING_KIT], [{ HOMEDRIVE: drive, HOMEPATH: rest(home) }, drive + rest(home) === home ? TRAVELLING_KIT : kit],
    [{ HOME: other }, kit], [{ HOMEDRIVE: drive, HOMEPATH: rest(other) }, kit], [{ HOME: home, HOMEDRIVE: drive, HOMEPATH: rest(other) }, TRAVELLING_KIT],
  ]) assert.equal(kitSpelling(kit, { env, home }), spelled, JSON.stringify(env));
  const elsewhere = path.join(home, 'src', 'fetchproof');
  assert.equal(kitSpelling(elsewhere, { env: {}, home }), elsewhere);
});

// U-1 cannot be exercised on a host without Windows PowerShell, so it is held here as text: no
// document that tells a reader to run the kit may spell it with a bare ~.
test('no document that runs the kit spells it with a bare ~', () => {
  const docs = [
    ...templateFiles().filter((file) => file.endsWith('.md')).map((file) => path.join(TEMPLATE_DIR, file)),
    path.join(KIT_ROOT, 'START_HERE.md'),
    path.join(KIT_ROOT, 'skill', 'SKILL.md'),
  ];
  for (const file of docs) {
    assert.doesNotMatch(readText(file), /\bnode\s+"?~\//, `${path.relative(KIT_ROOT, file)} tells its reader to run node ~/..., which Windows PowerShell 5.1 hands to node unexpanded`);
  }
  const workflow = readText(path.join(KIT_ROOT, '..', '.github', 'workflows', 'collect.yml'));
  assert.match(workflow, /"--kit", "\$HOME\/\.agents\/fetchproof"/, 'the collector must scaffold packages with the $HOME spelling');
});

test('structure is always repaired; content is never clobbered without --force', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'First' }).dir;
  writeText(resolve(dir, PATHS.evidence), '# my own evidence, irreplaceable\n');
  fs.rmSync(resolve(dir, PATHS.raw), { recursive: true });

  const again = scaffoldProject(dir, { topic: 'Second' });
  assert.match(readText(resolve(dir, PATHS.evidence)), /irreplaceable/, 'evidence is never overwritten by default');
  assert.ok(again.repaired.includes(PATHS.raw), 'a missing research/raw/ comes back on every run');
  assert.ok(fs.existsSync(resolve(dir, PATHS.raw)));

  scaffoldProject(dir, { topic: 'Third', force: true });
  assert.doesNotMatch(readText(resolve(dir, PATHS.evidence)), /irreplaceable/, '--force is the deliberate act');
});

test('a scaffolded project is gated, and shaped', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything' }).dir;
  assert.equal(isGated(dir), true);
  const shape = validateProject(dir);
  assert.equal(shape.ok, true, shape.findings.map((f) => f.detail).join('; '));
});

test('validateProject fails a missing gating artifact and an unresolved placeholder', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything' }).dir;
  fs.rmSync(resolve(dir, PATHS.plan));
  writeText(resolve(dir, PATHS.sources), '# Sources for {{TOPIC}}\n');

  const shape = validateProject(dir);
  assert.equal(shape.ok, false);
  assert.ok(shape.findings.some((f) => f.rule === 'shape-missing' && f.path === PATHS.plan));
  assert.ok(shape.findings.some((f) => f.rule === 'unresolved-placeholder' && f.detail.includes('{{TOPIC}}')));
});

test('validateProject never judges contract CONTENT - that stays preflight\'s job', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything' }).dir;
  assert.equal(validateProject(dir).ok, true, 'an empty contract is a shape that is fine and a verdict that is not');
});

test('renderTemplate leaves an unknown token alone rather than emptying it', () => {
  assert.equal(renderTemplate('a {{TOPIC}} b {{UNKNOWN}}', { TOPIC: 'x' }), 'a x b {{UNKNOWN}}');
});

test('the template ships .gitattributes, so a scaffolded project cannot be born without it', () => {
  assert.ok(templateFiles().includes('.gitattributes'));
  const text = readText(path.join(TEMPLATE_DIR, '.gitattributes'));
  assert.match(text, /research\/raw\/\* text eol=lf/);
  assert.match(text, /\*\.jsonl text eol=lf/);
});

test('the template .gitignore keeps the chain committed with an explicit negation', () => {
  const text = readText(path.join(TEMPLATE_DIR, '.gitignore'));
  assert.match(text, /!research\/raw\/\.fetches\.jsonl/, 'a broader dotfile rule must not silently exclude the chain');
  assert.match(text, /research\/raw\/\.usage\.jsonl/);
});

test('START_HERE.md is deployed and scaffolded, and is NOT a LAYOUT entry', () => {
  assert.ok(templateFiles().includes('START_HERE.md'));
  assert.ok(fs.existsSync(path.join(KIT_ROOT, 'START_HERE.md')), 'the kit root carries the operator\'s twin');
  assert.equal(LAYOUT.some((e) => e.path === 'START_HERE.md'), false, 'no rule needs it, so a project without it reports nothing');
});

test('the two START_HERE copies differ only in how the kit path is spelled', () => {
  const kitCopy = readText(path.join(KIT_ROOT, 'START_HERE.md'));
  const templateCopy = readText(path.join(TEMPLATE_DIR, 'START_HERE.md'));
  assert.equal(kitCopy, templateCopy.replace(/\{\{KIT\}\}/g, '$HOME/.agents/fetchproof'));
});

test('the deployed hook\'s mode is part of its contract', () => {
  assert.equal(HOOK_MODE, 0o755);
  const state = hookExecutability(path.join(KIT_ROOT, 'githooks', 'pre-commit'));
  assert.equal(state.ok, true, state.fix ?? state.reason);
  assert.equal(hookExecutability(path.join(tempDir(), 'absent')).reason, 'missing');
});

test('a placeholder in PROSE is a defect; one quoted in a code span is documentation', () => {
  assert.deepEqual(unresolvedPlaceholders('the kit lives at {{KIT}} and is installed once'), ['KIT']);
  assert.deepEqual(
    unresolvedPlaceholders('the two copies differ only in how the path is spelled (`~/.agents/fetchproof` vs `{{KIT}}`)'),
    [],
    'a document explaining the token is not a document that failed to render it',
  );
  assert.deepEqual(unresolvedPlaceholders('`{{KIT}}` is the token, and {{TOPIC}} was never rendered'), ['TOPIC']);
});

// Fable's review, 2026-12-24, F-92: a topic about templates made a project whose shape failed, and nothing its operator wrote cleared it.
test('a name in double braces that the topic holds is the topic\'s, and a plan never rendered is still named', () => {
  for (const topic of ['Mustache {{NAME}} templating', 'What {{TOPIC}} and {{DATE}} mean in a template']) {
    const dir = scaffoldProject(tempDir(), { topic }).dir;
    assert.deepEqual(validateProject(dir).findings, [], topic);
    writeText(resolve(dir, PATHS.sources), '# Sources, by {{KIT}}\n');
    assert.deepEqual(validateProject(dir).findings.map((f) => [f.rule, f.path]), [['unresolved-placeholder', PATHS.sources]], topic);
  }
  const raw = scaffoldProject(tempDir(), { topic: 'Anything' }).dir;
  corrupt(raw, PATHS.plan, (text) => text.replace('"Anything"', '"{{TOPIC}}"'));
  assert.deepEqual(validateProject(raw).findings.map((f) => f.path), [PATHS.plan]);
});

test('THE guarantee: a freshly scaffolded project holds no token anywhere, code spans included', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'Anything', kit: '~/.agents/fetchproof' }).dir;
  for (const rel of templateFiles()) {
    const text = readText(resolve(dir, rel), '');
    assert.doesNotMatch(text, /\{\{[A-Z_]+\}\}/, `${rel} shipped with an unrendered token`);
  }
});

test('a topic containing JSON punctuation still scaffolds a plan that parses', () => {
  // Found by feeding the Actions collector a deliberately hostile topic. The substitution
  // into `plan.json` is textual, so `Why "agentic" search costs more` ended the JSON
  // string early and wrote a plan.json that does not parse - after which `research.mjs`
  // reads an empty plan and collects nothing, blaming a file the operator never touched.
  //
  // Nothing about this needed a workflow: any operator typing a quote in their topic hit it.
  const hostile = 'Why "agentic" search costs more \ and when it does not\tand a tab';
  const dir = scaffoldProject(tempDir(), { topic: hostile, kit: KIT_ROOT }).dir;

  const planText = readText(resolve(dir, PATHS.plan), '');
  let plan;
  assert.doesNotThrow(() => { plan = JSON.parse(planText); },
    `a topic with a double quote produced a plan.json that does not parse:\n${planText}`);
  assert.equal(plan.topic, hostile, 'the topic must survive escaping byte for byte, not be stripped');

  // The markdown templates want it VERBATIM: escaping everywhere would put \" into prose.
  const discovery = readText(resolve(dir, PATHS.discovery), '');
  assert.ok(discovery.includes('Why "agentic" search costs more'),
    'the topic should reach markdown unescaped; only JSON files need encoding');
  assert.ok(!discovery.includes('\\"agentic\\"'), 'markdown must not carry JSON escapes');
});

test('every scaffolded .json file parses, whatever the topic', () => {
  const dir = scaffoldProject(tempDir(), { topic: 'A "quoted" topic', kit: KIT_ROOT }).dir;
  for (const rel of templateFiles().filter((r) => r.endsWith('.json'))) {
    const text = readText(resolve(dir, rel), '');
    assert.doesNotThrow(() => JSON.parse(text), `${rel} does not parse after scaffolding`);
  }
});

// Found 2026-09-27: a brand-new project reported "repaired 1" - creating research/raw/ for
// the first time was counted as a repair, which reads as if something had been broken.
test('a brand-new project repairs nothing; the same folder missing later is a repair', () => {
  const fresh = scaffoldProject(path.join(tempDir(), 'p'), { topic: 'Fresh' });
  assert.deepEqual(fresh.repaired, [], `a new project reported repairs: ${fresh.repaired.join(', ')}`);
  assert.ok(fs.existsSync(resolve(fresh.dir, PATHS.raw)), 'the folder is still created');
});

// Found 2026-09-27: scaffolding into a folder with its own .gitignore kept it and added none
// of the kit's rules, so `git add -A` staged a .env (AGENTS.md Rule 6), and the ledger lost
// its explicit keep. An existing AGENTS.md was kept silently too, and an agent there never
// saw the research-first rules. The output said only "kept 1".
//
// Fable's review, 2026-12-24, F-29: with --force both files were replaced by the kit's, so what the operator's .gitignore had kept out - his
// secrets.json - was in the next `git add -A`.
test('scaffolding into a folder with its own .gitignore adds the kit\'s missing rules, once, with --force too', () => {
  for (const force of [false, true]) {
    const dir = path.join(tempDir(), 'p');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\nsecrets.json\n');
    fs.writeFileSync(path.join(dir, '.gitattributes'), '*.png binary\n');
    const first = scaffoldProject(dir, { topic: 'Merge', force });
    const ignore = readText(path.join(dir, '.gitignore'));
    assert.match(ignore, /^node_modules\/\nsecrets\.json\n/, `force=${force}: the operator's own lines stay first`);
    assert.match(ignore, /^\.env$/m);
    assert.match(ignore, /^!research\/raw\/\.fetches\.jsonl$/m);
    assert.match(readText(path.join(dir, '.gitattributes')), /^\*\.png binary\n[^]*^research\/raw\/\* text eol=lf$/m);
    assert.ok(first.merged.includes('.gitignore') && first.merged.includes('.gitattributes'), `force=${force}, merged: ${first.merged}`);
    scaffoldProject(dir, { topic: 'Merge', force });
    assert.equal(readText(path.join(dir, '.gitignore')), ignore, `force=${force}: a second run changed the file again`);
    assert.deepEqual(validateProject(dir).findings.filter((f) => f.rule === 'kit-rules-missing'), []);
  }
});

test('a kept AGENTS.md without the research-first rules is named, not silent', () => {
  const dir = path.join(tempDir(), 'p');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Our rules: use tabs.\n');
  scaffoldProject(dir, { topic: 'Kept' });
  assert.equal(readText(path.join(dir, 'AGENTS.md')), '# Our rules: use tabs.\n', 'the operator\'s file was changed');
  const finding = validateProject(dir).findings.find((f) => f.rule === 'agents-md-foreign');
  assert.ok(finding, 'the missing rules were not reported');
  assert.equal(finding.severity, 'warn');
});

test('validateProject names a .gitignore that does not keep .env out', () => {
  const dir = scaffoldProject(path.join(tempDir(), 'p'), { topic: 'Old' }).dir;
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  const finding = validateProject(dir).findings.find((f) => f.rule === 'kit-rules-missing');
  assert.ok(finding, 'a .gitignore without .env passed');
  assert.match(finding.detail, /\.env/);
  assert.match(finding.detail, /new-project/);
});

test('a kit rule written with different spacing counts as present', () => {
  const dir = scaffoldProject(path.join(tempDir(), 'p'), { topic: 'Spaced' }).dir;
  fs.writeFileSync(path.join(dir, '.gitattributes'), 'research/raw/*   text eol=lf\n*.jsonl\ttext eol=lf\nresearch/*.md    text eol=lf\n');
  assert.deepEqual(missingKitLines(dir, '.gitattributes'), [], 'aligned columns were read as missing rules');
});

// Found 2026-09-27: a folder holding only the operator's own .gitignore reported "repaired 1"
// - the folder was never a kit project, so creating research/raw/ repaired nothing.
test('a folder that was not yet a kit project repairs nothing', () => {
  const dir = path.join(tempDir(), 'p');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  assert.deepEqual(scaffoldProject(dir, { topic: 'Theirs' }).repaired, []);
});

// Found 2026-09-27: the skill and the project's AGENTS.md told an agent to run
// `decompose.mjs --topic "<topic>"`; since ADR-0056 a paraphrased topic is refused.
test('the agent instructions run decompose on the project\'s own topic', () => {
  for (const file of [path.join(KIT_ROOT, 'skill', 'SKILL.md'), path.join(TEMPLATE_DIR, 'AGENTS.md')]) {
    assert.doesNotMatch(readText(file), /decompose\.mjs"? --topic "<topic>"/, `${file} still asks for the topic again`);
  }
});

// The three documents that give an agent the research sequence, read as text.
const LF = String.fromCharCode(10);
const sequenceDocs = () => ({
  'AGENTS.md': readText(path.join(KIT_ROOT, '..', 'AGENTS.md'), ''),
  'template/AGENTS.md': readText(path.join(TEMPLATE_DIR, 'AGENTS.md'), ''),
  'skill/SKILL.md': readText(path.join(KIT_ROOT, 'skill', 'SKILL.md'), ''),
});
const flat = (text) => text.split(LF).map((line) => line.trim()).join(' ');

// Independent audit 2026-11-04, FP-056 (F-9): the root AGENTS.md and the template gave the sequence
// as "decompose -> contract -> collect -> gate -> brief", while the skill - and the MCP's `collect` -
// put the prior between the contract and the collection, so an agent reading AGENTS.md alone never
// heard of the one step that is possible only before the first page (ADR-0039). One line now, in
// the three, with the prior named as optional.
test('the root AGENTS.md, the template and the skill state one sequence, the prior named as optional', () => {
  const lines = Object.entries(sequenceDocs()).map(([file, text]) => {
    const found = text.match(/^(?:The sequence is )?(decompose -> .*?)[.]?$/m);
    assert.ok(found, `${file} no longer states the sequence - this test is vacuous there`);
    return [file, found[1]];
  });
  for (const [file, line] of lines) {
    assert.equal(line, lines[0][1], `${file} gives the sequence as "${line}", ${lines[0][0]} as "${lines[0][1]}"`);
  }
  assert.ok(lines[0][1].includes('contract -> prior (optional) -> collect'), `the prior is not named as optional: ${lines[0][1]}`);
});

// Independent audit 2026-11-04, FP-056 (F-9), its second half: the root AGENTS.md numbered Rule 1's
// steps 0, 1, 3, 4, 5, 6 - no step 2 - from the day the file was adopted. The prior is step 2 in both
// copies now, and the sentences that name the review steps by number name those steps.
test('both AGENTS.md copies number Rule 1\'s steps from 0 with no gap, and name the review steps by those numbers', () => {
  const docs = sequenceDocs();
  for (const file of ['AGENTS.md', 'template/AGENTS.md']) {
    const rule1 = docs[file].split(`${LF}## Rule 1 `)[1]?.split(`${LF}## `)[0] ?? '';
    const steps = [...rule1.matchAll(/^([0-9]+)[.] (?:[*][*])?([A-Za-z]+)/gm)].map((m) => ({ n: Number(m[1]), word: m[2] }));
    assert.ok(steps.length >= 6, `${file}: found ${steps.length} steps in Rule 1 - this test is looking in the wrong place`);
    assert.deepEqual(steps.map((s) => s.n), steps.map((_, i) => i), `${file} numbers Rule 1's steps ${steps.map((s) => s.n).join(', ')}`);
    const at = (word) => steps.find((s) => s.word === word)?.n;
    const named = file === 'AGENTS.md'
      ? `Classifying the map (step ${at('Decompose')}), rewriting the findings (step ${at('Rewrite')})`
      : `Steps ${at('Decompose')}, ${at('Rewrite')} and ${at('Hand')} are the review`;
    assert.ok(flat(rule1).includes(named), `${file} does not say "${named}"`);
  }
});

// Independent audit 2026-11-04, FP-078 (F-16): the template's standing protocol called its five
// rules "Documentation, not enforcement: no check judges prose", and three lines on, rule 1
// "Enforced". The root AGENTS.md says which rule the commit gate enforces; the template now does too.
test('each AGENTS.md copy says which of its standing rules the commit gate enforces', () => {
  const docs = sequenceDocs();
  for (const file of ['AGENTS.md', 'template/AGENTS.md']) {
    const opening = flat(docs[file].split(`${LF}## The standing protocol`)[1]?.split(`${LF}1. `)[0] ?? '');
    assert.ok(opening.includes('not enforcement'), `${file}: the protocol's opening was not found - this test is vacuous there`);
    assert.ok(opening.includes('Rule 1 is enforced by the commit gate'), `${file} says "not enforcement" and never which rule a gate enforces: ${opening}`);
  }
});

// The fresh-eyes re-review of ab08129 (2026-11-08), F1: the topic - a flag, a builder's request, a
// remote agent's `collect` - was written as it stood into the contract's heading and the map's Topic
// section, and `Styling the <select> element`, a PHP processing instruction or a topic opening with
// a code fence put the contract's and the map's tables in doubt: in CI the gate's hygiene failed
// after the paid collection, and a builder's request into the new project was refused (GitHub showed
// neither table). The Markdown files now take it as one line that shows it; plan.json keeps it as
// given. On the code before, hygiene named a table-split and applyRequest threw TABLE_HIDDEN.
test('a topic holding raw HTML or opening with a code fence leaves the contract and the map judged', () => {
  const fence = String.fromCharCode(96).repeat(3);
  for (const topic of ['Styling the <select> element on mobile Safari', 'Output comments with <?php if ($a > 1) echo "<!--"; ?> in PHP templates', `${fence}js tricks`]) {
    const dir = scaffoldProject(tempDir(), { topic, kit: KIT_ROOT }).dir;
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.problems.filter((p) => p.kind === 'table-split'), [], JSON.stringify(topic));
    assert.equal(corpus.plan.topic, topic, 'plan.json does not keep the topic as given');
    assert.equal(applyRequest(dir, 'r-0001', { fact: 'The rate limit', blocks: 'The design', urls: ['https://docs.example.com/limits'] }, 1).unknown, 'U-1');
  }
});

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10): the scaffold read the files that decide its
// writes with a reader that answered the empty text for a reading another program refused for a moment. --force over a
// collected corpus read the ledger as empty and wrote templates around the corpus, #301's guard passed; a file --force
// replaced read as empty and no backup was kept; and the merge of the kit's rules read the operator's .gitignore twice -
// the first reading found rules missing, and the second, refused, was the empty text: the file was written as the
// kit's lines alone. Each file is now read once, before anything is written, and one that is there and cannot be read
// is refused, FILE_UNREADABLE, with nothing written at all (ADR-0252, amended). On the code before, each wrote.
test('a file another program will not let the scaffold read decides no write: --force over a corpus, its backup and the merge refuse it with nothing written', async () => {
  const { makePassingProject } = await import('./harness.mjs');
  const treeOf = (dir) => fs.readdirSync(dir, { recursive: true }).sort()
    .filter((rel) => fs.statSync(path.join(dir, rel)).isFile()).map((rel) => [rel, fs.readFileSync(path.join(dir, rel), 'utf8')]);
  const refusing = (file, fn, after = 0) => {
    const real = fs.readFileSync;
    let seen = 0;
    fs.readFileSync = function (p, ...rest) {
      if (typeof p === 'string' && path.resolve(p) === path.resolve(file) && (seen += 1) > after) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    try { fn(); return { refusal: null, seen }; } catch (err) { return { refusal: err, seen }; } finally { fs.readFileSync = real; }
  };
  const corpus = makePassingProject();
  const forcedOverEdit = scaffoldProject(path.join(tempDir(), 'p'), { topic: 'First' }).dir;
  fs.appendFileSync(path.join(forcedOverEdit, 'AGENTS.md'), '\nThe operator added this rule by hand.\n');
  const merged = path.join(tempDir(), 'p');
  fs.mkdirSync(merged, { recursive: true });
  fs.writeFileSync(path.join(merged, '.gitignore'), '# mine\nnode_modules/\nsecrets/\n');
  for (const [label, dir, file, options] of [
    ['--force over a collected corpus, its ledger refused', corpus, resolve(corpus, PATHS.ledger), { topic: 'Another', force: true }],
    ['--force over an edited AGENTS.md, its reading refused', forcedOverEdit, path.join(forcedOverEdit, 'AGENTS.md'), { topic: 'Second', force: true }],
    ['the kit\'s rules merged into the operator\'s .gitignore, its reading refused', merged, path.join(merged, '.gitignore'), { topic: 'Merge' }],
  ]) {
    const before = treeOf(dir);
    const { refusal, seen } = refusing(file, () => scaffoldProject(dir, options));
    assert.ok(seen >= 1, `${label}: the premise: no reading was refused`);
    assert.deepEqual(treeOf(dir), before, `${label}: the scaffold wrote after a reading another program refused`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${label}: ${refusal?.message ?? 'scaffolded'}`);
    assert.match(refusal.message, /cannot be read \(EBUSY\) - another program may be holding it/, label);
  }
  // A reading the scaffold took and one after it refused: the merge is written from the one reading, so the operator's
  // lines stay - written as the kit's lines alone on the code before.
  const { refusal } = refusing(path.join(merged, '.gitignore'), () => scaffoldProject(merged, { topic: 'Merge' }), 1);
  assert.equal(refusal, null, refusal?.message);
  const ignore = readText(path.join(merged, '.gitignore'));
  assert.match(ignore, /^# mine\nnode_modules\/\nsecrets\/\n/, `the operator's lines were lost:\n${ignore}`);
  assert.match(ignore, /^!research\/raw\/\.fetches\.jsonl$/m, 'the kit\'s rules were not added');
});

// The phase-2 review of the locks, round 8, 2026-11-15: the class of the two writers it found outside its task. A
// research/raw that is a link out of the project had its .gitkeep made in the folder the link named, and a clone's
// .gitignore that is a link to a file outside the project had the kit's rules merged into that file. Each file the
// scaffold writes is judged by the kit's one rule before it is read and before the first write (`ownPath`, ADR-0270):
// LINK_OUT, with nothing written, here or there. A junction on Windows (no privilege needed), a symbolic link elsewhere;
// the file link only where the account may make one.
test('a file or folder the scaffold would write that links out of the project is refused, LINK_OUT, and nothing is written here or there', () => {
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() && !e.isSymbolicLink() ? files(path.join(dir, e.name)).map((n) => `${e.name}/${n}`) : [e.name]));
  const contents = (dir) => fs.readdirSync(dir).sort().map((name) => [name, fs.readFileSync(path.join(dir, name), 'utf8')]);
  const words = (shown, what, fix) => `${shown} ${what}. The kit reads and writes only the project's own files, so nothing was read from it or written to it: ${fix}.`;
  const refuses = (dir, outside, message) => {
    const before = { here: files(dir), there: contents(outside) };
    assert.throws(() => scaffoldProject(dir, { topic: 'Linked' }), (err) => err.code === 'LINK_OUT' && err.message === message,
      'a file the scaffold writes that links out of the project was not refused');
    assert.deepEqual({ here: files(dir), there: contents(outside) }, before, 'the scaffold wrote here or there');
  };
  const raw = path.join(tempDir(), 'p');
  const away = tempDir('fp-scaffold-away-');
  fs.mkdirSync(path.join(raw, 'research'), { recursive: true });
  fs.symlinkSync(away, path.join(raw, 'research', 'raw'), process.platform === 'win32' ? 'junction' : 'dir');
  refuses(raw, away, words('research/raw/.gitkeep', 'leads out of the project through the link research/raw', 'make research/raw a folder of the project, then run again'));
  const merged = path.join(tempDir(), 'p');
  const theirs = tempDir('fp-scaffold-theirs-');
  fs.writeFileSync(path.join(theirs, 'ignore'), 'node_modules/\n');
  fs.mkdirSync(merged, { recursive: true });
  requireSymlink(path.join(theirs, 'ignore'), path.join(merged, '.gitignore'), 'a .gitignore linked out of the project');
  refuses(merged, theirs, words('.gitignore', 'is a link that leads out of the project', 'replace the link with what it names, or remove it, then run again'));
});
