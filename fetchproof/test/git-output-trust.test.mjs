// A bounded command log is not a complete Git answer (ADR-0151). Real local Git and
// offline child scripts exercise delivery and continuation; nothing reaches a provider.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, assertEqual, tempDir, fs, path, KIT_ROOT, makeProject, requireGit, fixtureInitArgs } from './harness.mjs';
import * as core from '../lib/core.mjs';
import { createAutoCollect, execFile, RUN_OUTPUT_BYTES } from '../lib/auto-collect.mjs';
import { askedOf } from '../lib/machine.mjs';
import { saveAutoCollect, applyRequest, writeResult, recordTrustedResult, isTrustedResult } from '../lib/requests.mjs';

describe('git-output-trust');
const { writeText, readJson, readText } = core;
const GOOD = { fact: 'What is the endpoint limit?', blocks: 'the retry design', urls: ['https://docs.example.com/limits'] };

function git(cwd, env, ...args) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  assertEqual(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function world({ partial = false, large = false, topic = false, below = '' } = {}) {
  requireGit('bounded Git delivery');
  const machine = tempDir('fp-git-trust-machine-');
  const config = path.join(machine, 'config.json');
  const globalConfig = path.join(machine, 'gitconfig');
  writeText(config, '{"role":"collector"}');
  writeText(globalConfig, '[user]\n name = Collector\n email = collector@example.invalid\n[commit]\n gpgsign = false\n');
  const env = { ...process.env, FETCHPROOF_CONFIG: config, GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1', FP_TEST_CALLS: path.join(machine, 'calls') };
  const remote = tempDir('fp-git-trust-remote-');
  git(remote, env, ...fixtureInitArgs('--bare', '-b', 'main'));
  // Match the listener's project identity when TMP names a Windows short path or junction. In a folder of its own, which a
  // test can lay a repository of the operator's over. The project is at its repository's top, or `below` it.
  const top = path.join(fs.realpathSync.native(tempDir('fp-git-trust-house-')), 'project');
  const project = path.join(top, below);
  fs.mkdirSync(project, { recursive: true });
  makeProject(project, { topic: 'Git output trust', content: true });
  git(top, env, ...fixtureInitArgs('-b', 'main'));
  git(project, env, 'config', 'core.hooksPath', path.join(machine, 'no-hooks'));
  writeText(path.join(project, 'research', 'a.txt'), 'base\n');
  writeText(path.join(project, 'research', 'z.txt'), 'base\n');
  writeText(path.join(project, 'research', 'requests', 'limit.json'), JSON.stringify({ ...GOOD, ...(topic ? { topic: 'New topic' } : {}) }));
  git(project, env, 'add', '-A');
  git(project, env, 'commit', '-q', '-m', 'scaffold and request');
  git(project, env, 'remote', 'add', 'origin', remote);
  git(project, env, 'push', '-q', '-u', 'origin', 'main');
  const kit = tempDir('fp-git-trust-kit-');
  writeText(path.join(kit, 'bin', 'research.mjs'), `
import fs from 'node:fs';
fs.appendFileSync(process.env.FP_TEST_CALLS, 'collected\\n');
${large ? "fs.writeFileSync('research/a.txt', 'x'.repeat(400000) + '\\n'); fs.writeFileSync('research/z.txt', 'A\\n');" : ''}
console.log('spent      1');
${partial ? "console.log('stopped    credits ran out on firecrawl during scrape');" : ''}
if (process.send) await new Promise((resolve) => process.send({ type: 'fetchproof-accounting', spent: 1, stoppedOn: '${partial ? 'firecrawl' : ''}' }, () => { process.disconnect(); resolve(); }));
process.exit(${partial ? 2 : 0});
`);
  writeText(path.join(kit, 'bin', 'preflight.mjs'), "console.log('FAIL - unknown OPEN'); process.exit(1);\n");
  // A new topic's folder is made by the kit's own command, and its map, which would be searched for, by a stand-in.
  writeText(path.join(kit, 'bin', 'new-project.mjs'), `await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'bin', 'new-project.mjs')).href)});\n`);
  writeText(path.join(kit, 'bin', 'decompose.mjs'), "console.log('mapped');\n");
  saveAutoCollect({ mode: 'auto', ...(topic ? { topicsFolder: 'projects' } : {}) }, env);
  return { top, project, remote, env, kit, calls: () => readText(env.FP_TEST_CALLS, '').trim().split('\n').filter(Boolean).length };
}

function loop(w, intercept = () => null) {
  return createAutoCollect({ project: () => w.project, env: w.env, kitRoot: w.kit,
    exec: (command, args, options) => intercept(command, args, options) ?? execFile(command, args, options) });
}

test('real Git output is byte bounded and records when later files were omitted', async () => {
  const w = world();
  writeText(path.join(w.project, 'research', 'a.txt'), 'é'.repeat(200000) + '\n');
  writeText(path.join(w.project, 'research', 'z.txt'), 'A\n');
  const first = await execFile('git', ['diff', '--binary', 'HEAD', '--', 'research'], { cwd: w.project, env: w.env });
  const completeA = git(w.project, w.env, 'diff', '--binary', 'HEAD', '--', 'research');
  writeText(path.join(w.project, 'research', 'z.txt'), 'B\n');
  const second = await execFile('git', ['diff', '--binary', 'HEAD', '--', 'research'], { cwd: w.project, env: w.env });
  const completeB = git(w.project, w.env, 'diff', '--binary', 'HEAD', '--', 'research');
  assert(completeA !== completeB, 'the later tracked file did not change the complete diff');
  assertEqual(first.code, 0);
  assertEqual(second.code, 0);
  assertEqual(first.truncated, true, 'an incomplete successful Git answer was presented as complete');
  assertEqual(second.truncated, true);
  const retained = first.output.replace(/^\[\.\.\. later output truncated \.\.\.\]\n/, '');
  // Decoding a final partial UTF-8 character may add a replacement character; the
  // accounting repair also prefixes its fixed notice, outside the retained buffer.
  assert(Buffer.byteLength(retained) <= RUN_OUTPUT_BYTES * 4 + 3, `retained ${Buffer.byteLength(retained)} bytes`);
  const small = await execFile('git', ['rev-parse', '--show-toplevel'], { cwd: w.project, env: w.env });
  assertEqual(small.truncated, false);
});

test('an oversized real partial diff is refused before staging and remains trusted after restart', async () => {
  const w = world({ partial: true, large: true });
  const before = git(w.project, w.env, 'rev-parse', 'HEAD').trim();
  const status = await loop(w).cycle();
  assertEqual(w.calls(), 1);
  assertEqual(status.requests[0].status, 'partial');
  assert(/truncat/i.test(status.requests[0].git), JSON.stringify(status));
  assertEqual(git(w.project, w.env, 'rev-parse', 'HEAD').trim(), before, 'a fingerprint made from the retained prefix authorized a commit');
  assertEqual(git(w.project, w.env, 'diff', '--cached', '--name-only').trim(), '');
  assert(isTrustedResult(w.project, 'limit', w.env), 'the partial result lost collector trust when fingerprinting failed');
  const resumed = loop(w);
  resumed.resume();
  await resumed.cycle();
  assertEqual(w.calls(), 1, 'a new loop re-collected the already recorded partial result');
  assertEqual(git(w.project, w.env, 'rev-parse', 'HEAD').trim(), before);
  assertEqual(readJson(path.join(w.project, 'research', 'requests', 'limit.result.json')).resume.remainingPages, 3);
});

test('truncated pending status or diff blocks a partial retry without collecting or staging', async () => {
  const w = world({ partial: true });
  await loop(w).cycle();
  const before = git(w.project, w.env, 'rev-parse', 'HEAD').trim();
  for (const kind of ['status', 'diff']) {
    let mutations = 0;
    const auto = loop(w, (command, args) => {
      if (command !== 'git') return null;
      if (args[0] === kind && (kind === 'diff' ? args.includes('--binary') : args.includes('--porcelain=v1'))) {
        return Promise.resolve({ code: 0, output: kind === 'status' ? '' : 'retained prefix', truncated: true });
      }
      if (['add', 'commit', 'push'].includes(args[0])) mutations += 1;
      return null;
    });
    auto.resume();
    const status = await auto.cycle();
    assertEqual(mutations, 0, `${kind}: incomplete Git data reached delivery`);
    assert(status.notes.some((note) => /truncat/i.test(note)), JSON.stringify(status));
    assertEqual(w.calls(), 1, `${kind}: incomplete Git data permitted another collection`);
  }
  assertEqual(git(w.project, w.env, 'rev-parse', 'HEAD').trim(), before);
});

// Found beside the phase-2 review of the tests and harness, round 6, 2026-12-23 (outside its task): git's answer was read
// with what it wrote to stderr beside it. Under GIT_TRACE=1 the project's folder was the trace and the path together, and a
// warning with exit 0, as of an unreadable ~/.config/git/ignore under every `git status`, made a clean research/ read as
// uncommitted work. Here each git writes a line of its own to stderr, through a collection whose commit and then whose push
// is refused once: the folder, the count, the subject, the paths and the fingerprint are read from standard output alone.
// The line is written in, as `execFile` hands on one of a program's: the trace that made it here first no longer reaches the
// cycle's git (round 7, 2026-12-23, finding 7), and no warning is one every git writes under every command.
test('what git writes to stderr beside its answer is not read as the answer', async () => {
  const w = world({ partial: true });
  const both = await execFile(process.execPath, ['-e', "console.error('beside it'); console.log('the answer')"], { cwd: w.project, env: w.env });
  assertEqual(both.stdout, 'the answer\n');
  assert(both.output.includes('beside it') && both.output.includes('the answer'), JSON.stringify(both));
  const refusals = new Set(['commit', 'push']);
  const auto = loop(w, (command, args, options) => {
    if (command !== 'git') return null;
    if (refusals.delete(args[0])) return Promise.resolve({ code: 1, output: `the ${args[0]} is refused once\n` });
    return execFile(command, args, options).then((r) => ({ ...r, output: `warning: a line beside git's answer\n${r.output}` }));
  });
  const said = [];
  for (let check = 0; check < 3; check += 1) {
    const status = await auto.cycle();
    said.push(status.requests[0]?.git ?? JSON.stringify(status.notes));
  }
  assertEqual(JSON.stringify(said), JSON.stringify(['commit refused: the commit is refused once', 'committed; push failed: the push is refused once', 'pushed']));
  assertEqual(w.calls(), 1, 'a delivery retry collected again');
  assertEqual(git(w.project, w.env, 'rev-parse', '@{u}'), git(w.remote, w.env, 'rev-parse', 'main'));
  assertEqual(git(w.project, w.env, 'status', '--porcelain', '--', 'research'), '');
});

// The same place: a delivery asks git what changed beside its result by a pathspec, `:(exclude)`, and where the collector's
// environment holds GIT_LITERAL_PATHSPECS - set so that a name is only a name - git read that as a file's name. So the
// result was the change beside itself, and a refusal whose commit had failed once was never delivered: the builder was told
// nothing, and the panel that "something else under research/ changed". The cycle's own git is given none of the switches.
test("a pathspec switch in the collector's environment does not hold a pending refusal back", async () => {
  const w = world();
  writeText(path.join(w.project, 'research', 'requests', 'limit.json'), '{ not json');
  git(w.project, w.env, 'commit', '-q', '-a', '-m', 'a request that does not parse');
  git(w.project, w.env, 'push', '-q');
  w.env.GIT_LITERAL_PATHSPECS = '1';
  let refusals = 1;
  const auto = loop(w, (command, args) => (command === 'git' && args[0] === 'commit' && refusals-- > 0
    ? Promise.resolve({ code: 1, output: 'the commit is refused once\n' }) : null));
  assertEqual((await auto.cycle()).requests[0].git, 'commit refused: the commit is refused once');
  assertEqual((await auto.cycle()).requests[0].git, 'committed and pushed');
  assertEqual(git(w.remote, w.env, 'show', '--pretty=', '--name-only', 'main').trim(), 'research/requests/limit.result.json');
  assertEqual(w.calls(), 0);
});

/** Every file under `dir` with the hash of its bytes: what a repository, or a folder, holds. */
function held(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort()
    .filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
    .map((rel) => `${rel.split(path.sep).join('/')} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex')}`).join('\n');
}

/** The project's store, moved out of its folder and named by the shell alone, as the shell spells it by `spell`. */
function keptApart(w, spell = (names) => names) {
  const store = path.join(tempDir('fp-git-trust-store-'), 'store.git');
  fs.renameSync(path.join(w.project, '.git'), store);
  Object.assign(w.env, spell({ GIT_DIR: store, GIT_WORK_TREE: w.project }));
  return store;
}

/**
 * A repository of the operator's beside the project's, with a remote that is a commit ahead of it: `{ store, remote, before,
 * now }`, its folder of git's own, the hashes of the two as they were, and as they are. Over the work tree `over` its store
 * is kept apart, as dotfiles setups keep one, or is the `.git` there where `inTree`. It shows no untracked file, or, given
 * `ignores`, ignores what that names. It tracks a file of its own, and `tracks`.
 */
function operators(w, over = null, { inTree = false, ignores = '', tracks = [] } = {}) {
  const tree = over ?? tempDir('fp-git-trust-other-');
  const apart = over !== null && !inTree;
  // By its real name, as the project's folder is (`world`): git's answer is looked up among the stores, and where TEMP is a short name, as on a
  // hosted Windows runner, none but the project's own was found (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 2).
  const store = apart ? fs.realpathSync.native(tempDir('fp-git-trust-store-')) : path.join(tree, '.git');
  const remote = tempDir('fp-git-trust-other-remote-');
  git(remote, w.env, ...fixtureInitArgs('--bare', '-b', 'main'));
  git(apart ? store : tree, w.env, ...fixtureInitArgs(...(apart ? ['--bare'] : []), '-b', 'main'));
  const env = { ...w.env, GIT_DIR: store, GIT_WORK_TREE: tree };
  if (ignores) writeText(path.join(store, 'info', 'exclude'), `${ignores}\n`);
  else git(tree, env, 'config', 'status.showUntrackedFiles', 'no');
  writeText(path.join(tree, 'theirs.txt'), 'one\n');
  git(tree, env, 'add', '-f', 'theirs.txt', ...tracks);
  git(tree, env, 'commit', '-q', '-m', 'one');
  git(tree, env, 'remote', 'add', 'origin', remote);
  git(tree, env, 'push', '-q', '-u', 'origin', 'main');
  writeText(path.join(tree, 'pulled.txt'), 'two\n');
  git(tree, env, 'add', '-f', 'pulled.txt');
  git(tree, env, 'commit', '-q', '-m', 'two');
  git(tree, env, 'push', '-q');
  git(tree, env, 'reset', '-q', '--hard', 'HEAD~1');
  const now = () => `${held(store)}\n${held(remote)}`;
  return { store, remote, before: now(), now };
}

/** Whether git takes two letter cases of a name for one on this disk, as `git init` finds out. */
const takesAnyCase = (w) => spawnSync('git', ['config', '--type=bool', '--get', 'core.ignorecase'], { cwd: w.top, env: w.env, encoding: 'utf8', windowsHide: true }).stdout.trim() === 'true';

/** Rename the folder `from` at the repository's top, which holds the project, in letter case alone. */
function respell(w, from, to) {
  fs.renameSync(path.join(w.top, from), path.join(w.top, 'between'));
  fs.renameSync(path.join(w.top, 'between'), path.join(w.top, to));
  w.project = path.join(w.top, to, path.basename(w.project));
}

// The phase-2 review of the tests and harness, round 7, 2026-12-23, finding 1: the cycle's git kept GIT_DIR, GIT_WORK_TREE
// and their kin, so a panel started from a shell that sets them pulled into, judged and delivered to the repository they
// name: over the folder that holds the project - a dotfiles shell - every result was "pushed", to a remote that got nothing,
// with the operator's own work in research/ unseen; under another repository's GIT_DIR alone that repository's branch moved
// and its files were written into the project; and under the project's own, as a git alias hands it on from a linked
// worktree, every request waited for ever on uncommitted changes there were none of. The project's repository is asked of
// git without them, once a cycle, and everything the cycle does goes by it (ADR-0296).
for (const [shell, named] of [
  ["another repository's GIT_DIR", (w, theirs) => ({ GIT_DIR: theirs.store })],
  ['a GIT_DIR and GIT_WORK_TREE over the folder above', (w, theirs) => ({ GIT_DIR: theirs.store, GIT_WORK_TREE: path.dirname(w.project) })],
  ["the project's own GIT_DIR", (w) => ({ GIT_DIR: path.join(w.project, '.git') })],
]) test(`under ${shell} a collection goes by the project's own repository, and any other keeps every byte`, async () => {
  const w = world();
  const theirs = operators(w, shell.includes('folder above') ? path.dirname(w.project) : null);
  const clean = { ...w.env };
  Object.assign(w.env, named(w, theirs));
  const status = await loop(w).cycle();
  assertEqual(status.requests[0].status, 'collected', JSON.stringify(status));
  assertEqual(status.requests[0].git, 'committed and pushed');
  assertEqual(w.calls(), 1);
  assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the builder's remote has no result");
  assertEqual(git(w.project, clean, 'status', '--porcelain'), '', "the run's own files were left uncommitted");
  assertEqual(theirs.now(), theirs.before, 'another repository, or its remote, changed');
  assert(!fs.existsSync(path.join(w.project, 'pulled.txt')), 'a file of another repository was written into the project');
});

// The same finding, wider: a topic request in the dotfiles shell made its new project in the home folder, committed the whole
// corpus to the dotfiles repository and pushed it to that repository's remote, as "committed and pushed".
test("a new topic's corpus goes to the project's own remote, not to the repository the shell names", async () => {
  const w = world({ topic: true });
  const theirs = operators(w, path.dirname(w.project));
  const clean = { ...w.env };
  Object.assign(w.env, { GIT_DIR: theirs.store, GIT_WORK_TREE: path.dirname(w.project) });
  const status = await loop(w).cycle();
  assertEqual(status.requests[0].git, 'committed and pushed', JSON.stringify(status));
  assert(/^projects\/\d{4}-\d{2}-\d{2}-limit\/research\/DISCOVERY\.md$/m.test(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main')), "the builder's remote has no new project");
  assertEqual(theirs.now(), theirs.before, 'the repository the shell names, or its remote, changed');
  assert(!fs.existsSync(path.join(path.dirname(w.project), 'projects')), "the new project was made in the shell's work tree");
});

// The state the names are kept for (ADR-0296): the project's own repository, kept apart from its folder and named by the shell
// alone, which worked and still does. A new topic is not committed there on the shell's word: it waits, and one an older kit
// collected there and could not push is not pushed.
test("a project whose own repository only the shell names is collected by it, and a new topic there waits", async () => {
  const names = /git finds this project's repository only by GIT_DIR and GIT_WORK_TREE, which the shell the panel was started from sets/;
  const w = world();
  const clean = { ...w.env };
  saveAutoCollect({ mode: 'auto', topicsFolder: 'projects' }, w.env);
  writeText(path.join(w.project, 'research', 'requests', 'topic.json'), JSON.stringify({ ...GOOD, topic: 'New topic' }));
  git(w.project, w.env, 'add', '-A');
  git(w.project, w.env, 'commit', '-q', '-m', 'a topic request');
  git(w.project, w.env, 'push', '-q');
  keptApart(w);
  const status = await loop(w).cycle();
  const row = (id) => status.requests.find((r) => r.id === id);
  assertEqual(row('limit').git, 'committed and pushed', JSON.stringify(status));
  assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the builder's remote has no result");
  assertEqual(row('topic').status, 'waiting', JSON.stringify(row('topic')));
  assert(names.test(row('topic').detail), row('topic').detail);
  assertEqual(w.calls(), 1, 'the topic was collected');
  assert(!fs.existsSync(path.join(w.project, 'projects')), 'a new project was made');

  const older = world({ topic: true });
  const before = git(older.remote, clean, 'rev-parse', 'main');
  writeText(path.join(older.project, 'projects', '2026-12-01-limit', 'research', 'DISCOVERY.md'), '# collected before\n');
  writeResult(older.project, 'limit', { status: 'collected', project: 'projects/2026-12-01-limit', pages: 1, unknown: 'U-1' });
  recordTrustedResult(older.project, 'limit', older.env);
  git(older.project, older.env, 'add', '-A');
  git(older.project, older.env, 'commit', '-q', '-m', 'research: collect request limit');
  keptApart(older);
  // A second request, which the check has to answer: what waits is not pushed to make way for its result either.
  const second = path.join(older.project, 'research', 'requests', 'second.json');
  writeText(second, '{ not json');
  const auto = loop(older);
  const waits = (await auto.cycle()).requests[0].git;
  assert(/^delivery waits: /.test(waits) && names.test(waits), waits);
  assert(/^delivery waits: /.test(auto.status().blocked), `the second request: ${auto.status().blocked}`);
  assertEqual(git(older.remote, clean, 'rev-parse', 'main'), before, "a topic's project was pushed on the shell's word");
  // Pushed by the operator since, it waits for nothing, and the row said at every check that it did: the hold was asked
  // before whether the result had arrived (round 8, 2026-12-24, finding 13).
  fs.rmSync(second);
  git(older.project, older.env, 'push', '-q');
  for (const [panel, which] of [[auto, 'the panel that held it'], [loop(older), 'a panel started since']]) {
    assertEqual((await panel.cycle()).requests[0].git ?? '', '', `${which} says of a result that has arrived`);
  }
}, { periods: 2 });

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 1: the cycle took the first repository git found
// without the shell's names, whatever folder that was the top of, and one around the project is found from it. So a project
// whose own store only the shell names was committed to the branch of the repository around it and pushed to that one's
// remote, as "committed and pushed"; or, where that one ignores the project, its page was paid for and never delivered; or
// it waited for ever on a stray `git init` above. The same where the project's folder holds a repository of its own that
// leaves research/ out. The shell's names are asked about the folder first (ADR-0296, amended 2026-12-24).
for (const [where, around] of [
  ['in a repository that hides untracked files', (w) => operators(w, path.dirname(w.project), { inTree: true })],
  ['in a repository that ignores it', (w) => operators(w, path.dirname(w.project), { inTree: true, ignores: '/project/' })],
  ['below a stray git init', (w) => { git(path.dirname(w.project), w.env, ...fixtureInitArgs('-b', 'main')); return null; }],
  ["over a repository in the project's folder that leaves research/ out", (w) => operators(w, w.project, { inTree: true, ignores: '/research/' })],
]) test(`a project whose store only the shell names is collected by it ${where}`, async () => {
  const w = world();
  const clean = { ...w.env };
  const apart = { ...clean };
  keptApart({ project: w.project, env: apart });
  const theirs = around(w);
  Object.assign(w.env, apart);
  const status = await loop(w).cycle();
  assertEqual(status.requests[0]?.git, 'committed and pushed', JSON.stringify(status));
  assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the project's own remote has no result");
  assertEqual(w.calls(), 1);
  if (theirs) assertEqual(theirs.now(), theirs.before, 'the other repository, or its remote, changed');
});

// The same finding, wider, and finding 14: a store the shell names by a relative path, or without its work tree, is not known
// from another folder for the project's, and the repository around it was taken again. That one is taken only where it tracks
// the project; here nothing is, and the check names the repository and what to set, which ends the wait (round 9, 2026-12-24,
// finding 8: it asked for both names as full paths, whichever was one already).
test('a repository around the project that does not track it is not taken for it, and what the check says to set ends the wait', async () => {
  for (const [spelled, spell, shell, lacks] of [
    ['a relative GIT_DIR', (w) => (names) => ({ ...names, GIT_DIR: path.relative(w.project, names.GIT_DIR) }), 'GIT_DIR and GIT_WORK_TREE name', 'GIT_DIR'],
    ['a GIT_DIR alone', () => ({ GIT_DIR }) => ({ GIT_DIR }), 'GIT_DIR names', 'GIT_WORK_TREE'],
  ]) {
    const w = world();
    const apart = { ...w.env };
    const store = keptApart({ project: w.project, env: apart }, spell(w));
    const theirs = operators(w, path.dirname(w.project), { inTree: true });
    Object.assign(w.env, apart);
    const before = held(store);
    const files = held(w.project);
    const status = await loop(w).cycle();
    const around = path.dirname(w.project);
    const note = `${w.project} is in the repository at ${around}, which tracks neither its research/DISCOVERY.md nor a request; requests travel by git. `
      + `If the project's repository is that one, pull its research/ there, or commit and push it, from a shell without ${shell.replace(/ names?$/, '')}; `
      + `if it is the one ${shell} in the shell the panel was started from, set ${lacks} as a full path; if it is neither, start the panel in a clone of it`;
    assert((status.notes.at(-1) ?? '').endsWith(` ${note}`), `${spelled}: ${JSON.stringify(status.notes)}`);
    // Nor is one whose files git cannot list.
    const unread = await loop(w, (command, args) => (command === 'git' && args[0] === 'ls-files' ? Promise.resolve({ code: 128, output: 'fatal: index file corrupt\n' }) : null)).cycle();
    assert((unread.notes.at(-1) ?? '').endsWith(` git could not list what ${path.join(around, '.git')} tracks (fatal: index file corrupt); requests travel by git. Once it can, the next check goes on`), `${spelled}: ${JSON.stringify(unread.notes)}`);
    assertEqual(w.calls(), 0, `${spelled}: a page was paid for`);
    assertEqual(held(store), before, `${spelled}: the project's own store changed`);
    assertEqual(held(w.project), files, `${spelled}: the project's files changed`);
    Object.assign(w.env, { GIT_DIR: store, GIT_WORK_TREE: w.project });
    assertEqual((await loop(w).cycle()).requests[0]?.git, 'committed and pushed', `${spelled}: set as the check says`);
    assertEqual(theirs.now(), theirs.before, `${spelled}: the repository around the project, or its remote, changed`);
  }
}, { periods: 3 });

// The other way round: a repository the shell lays over the project's very folder is not the project's while the folder's own
// repository tracks it. By any file of research/ it was taken for it, so one private file there was enough (round 9,
// 2026-12-24, finding 2): it was pulled at every check, and the page paid for was never delivered, or every request waited on
// what that repository does not track. And the project's own, named in full by the shell, is the one any shell finds, so a new
// topic goes there as from any other.
test("a repository the shell lays over the project's folder, with a private file in research/, is not taken for it while the folder's own tracks the project", async () => {
  for (const ignores of ['', '*']) {
    const w = world();
    const clean = { ...w.env };
    writeText(path.join(w.project, '.git', 'info', 'exclude'), '/research/private.txt\n/theirs.txt\n');
    writeText(path.join(w.project, 'research', 'private.txt'), 'mine alone\n');
    const theirs = operators(w, w.project, { ignores, tracks: ['research/private.txt'] });
    Object.assign(w.env, { GIT_DIR: theirs.store, GIT_WORK_TREE: w.project });
    const status = await loop(w).cycle();
    assertEqual(status.requests[0]?.git, 'committed and pushed', JSON.stringify(status));
    assertEqual(w.calls(), 1);
    assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the builder's remote has no result");
    assertEqual(theirs.now(), theirs.before, 'the repository the shell names, or its remote, changed');
  }

  const own = world({ topic: true });
  Object.assign(own.env, { GIT_DIR: path.join(own.project, '.git'), GIT_WORK_TREE: own.project });
  const said = await loop(own).cycle();
  assertEqual(said.requests[0]?.git, 'committed and pushed', JSON.stringify(said));
}, { periods: 3 });

// Which of two repositories is the project's is asked in two places: in auto-collect's `repositoryOf`, which pulls, commits and
// pushes by the answer, and in machine.mjs's `askedOf`, by which doctor, preflight and a relative FETCHPROOF_CONFIG read. Round 9
// of the review, 2026-12-24: the first took a store the shell lays over the folder where neither tracks the project (finding 4),
// and set the project's own aside where only GIT_DIR named it (finding 6) or git spells the folder in another letter case
// (finding 7); the second took a second store wherever the first had stopped to (finding 9). One table holds both. Where they
// differ, it says why.
test('auto-collect and what only reads take one repository for the project, whatever the shell names', async () => {
  const w = world({ below: path.join('docs', 'one') });
  const clean = { ...w.env };
  const house = path.dirname(w.top);
  const stores = { own: path.join(w.top, '.git'), second: operators(w, w.project).store, dotfiles: operators(w, house).store };
  const over = (store, tree) => ({ GIT_DIR: stores[store], GIT_WORK_TREE: tree });
  /** Make the repository of `names` track of the project what `what` says, and nothing else of its research/. */
  const tracks = (names, what) => {
    const env = { ...clean, ...names };
    git(w.project, env, 'rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'research');
    const file = { contract: 'research/DISCOVERY.md', request: 'research/requests/limit.json', private: 'research/a.txt' }[what];
    if (file) git(w.project, env, 'add', '-f', '--', file);
  };
  const storeOf = (cwd, env) => {
    const at = fs.realpathSync.native(path.resolve(cwd, git(cwd, env, 'rev-parse', '--git-dir').trim()));
    return Object.keys(stores).find((name) => stores[name] === at) ?? at;
  };
  const answers = async (names) => {
    const env = { ...clean, ...names };
    let cycle = 'none';
    await loop({ ...w, env }, (command, args, options) => {
      if (command !== 'git' || args[0] !== 'pull') return null;
      cycle = storeOf(options.cwd, options.env);
      return Promise.resolve({ code: 1, output: 'fatal: not pulled in this test\n' });
    }).cycle();
    return [cycle, storeOf(w.project, askedOf({ cwd: w.project, env }))];
  };
  const waits = 'a check would write into the repository it took, so it waits and says so';
  const second = () => over('second', w.project);
  for (const [shell, names, own, seconds, cycle, reads = cycle, why = ''] of [
    ['no name', {}, 'contract', '', 'own'],
    ['a second store over the project', second(), 'contract', '', 'own'],
    ['a second store that keeps a private file in research/', second(), 'request', 'private', 'own'],
    ['a second store that tracks the project too', second(), 'contract', 'contract', 'second'],
    ['the same, by the index git lent the editor of a commit there', { ...second(), GIT_INDEX_FILE: path.join(stores.second, 'next-index-1.lock') }, 'contract', 'contract', 'second'],
    ['a second store, in a shell where git reads each path as written', { ...second(), GIT_LITERAL_PATHSPECS: '1' }, 'contract', 'private', 'own'],
    ['a second store that alone tracks the project', second(), 'private', 'request', 'second'],
    ['a second store, where neither tracks the project', second(), 'private', 'private', 'none', 'second', waits],
    ["the project's own GIT_DIR, which does not track it yet", { GIT_DIR: stores.own }, '', '', 'own'],
    ["the project's own by both names, which does not track it yet", over('own', w.top), '', '', 'own'],
    ['a dotfiles store over the folder above', over('dotfiles', house), 'contract', '', 'own'],
    ['the same, before the project is tracked', over('dotfiles', house), '', '', 'none', 'own', waits],
    ["another repository's GIT_DIR alone", { GIT_DIR: stores.dotfiles }, 'contract', '', 'own'],
    ["another repository's GIT_COMMON_DIR", { GIT_COMMON_DIR: stores.dotfiles }, 'contract', '', 'own'],
    ['a second store by a relative GIT_DIR', { ...second(), GIT_DIR: path.relative(w.project, stores.second) }, '', 'contract', 'none', 'own', waits],
  ]) {
    tracks({}, own);
    tracks(second(), seconds);
    assertEqual(JSON.stringify(await answers(names)), JSON.stringify([cycle, reads]), `${shell}: what a check takes, and what reads alone${why && ` (${why})`}`);
  }
  // Of a store git cannot list it is not known that it tracks the project.
  tracks({}, 'contract');
  const [index, kept] = [path.join(stores.second, 'index'), fs.readFileSync(path.join(stores.second, 'index'))];
  fs.writeFileSync(index, 'no index');
  assertEqual(JSON.stringify(await answers(second())), JSON.stringify(['own', 'own']), 'a second store git cannot list');
  fs.writeFileSync(index, kept);
  // Renamed on the disk in letter case alone, where git takes both spellings for one name.
  if (takesAnyCase(w)) {
    tracks(second(), 'private');
    respell(w, 'docs', 'Docs');
    for (const names of [second(), over('dotfiles', house)]) assertEqual(JSON.stringify(await answers(names)), JSON.stringify(['own', 'own']), `the folder renamed in letter case, under ${JSON.stringify(names)}`);
  }
  fs.renameSync(stores.own, path.join(tempDir('fp-git-trust-away-'), 'gone.git'));
  tracks(second(), '');
  assertEqual(JSON.stringify(await answers(second())), JSON.stringify(['second', 'second']), 'the only repository there is');
}, { periods: 4 });

// Round 9, finding 8: a check that takes no repository said the same of every shell, to set both names as full paths, also where
// both were; followed by the one change left to try, the next pull wrote into the wrong folder. Every state it can say it in is
// here, by git's own words, and each has a step of its own that ends it.
test('a check that takes no repository says what git answered, and a step for each repository that can be the project\'s', async () => {
  const w = world();
  const clean = { ...w.env };
  const at = w.project;
  const above = path.dirname(at);
  const elsewhere = path.dirname(clean.FETCHPROOF_CONFIG);
  const temp = fs.realpathSync.native(os.tmpdir());
  const [ours, theirs] = [path.join(at, '.git'), path.join(elsewhere, 'second.git')];
  const none = 'fatal: not a git repository (or any of the parent directories): .git\n';
  const unowned = `fatal: detected dubious ownership in repository at '${at}'\nTo add an exception for this directory, call:\n`;
  const both = { GIT_DIR: theirs, GIT_WORK_TREE: at };
  const top = (dir) => ({ code: 0, output: `${dir}\n` });
  const fails = (output) => ({ code: 128, output });
  // What git answers without the shell's names, what it says by them from the temp folder, and what it lists by either.
  const note = async (names, own, shells = fails(none), lists = [top(''), top('')]) => {
    const env = { ...clean, ...names };
    const status = await loop({ ...w, env }, (command, args, options) => {
      const named = Object.keys(options.env).some((name) => /^GIT_(?:DIR|WORK_TREE|COMMON_DIR)$/i.test(name));
      if (args.includes('--show-toplevel')) return Promise.resolve(options.cwd === at ? own : shells);
      if (args.includes('--git-dir')) return Promise.resolve(top(named ? theirs : ours));
      if (args[0] === 'ls-files') return Promise.resolve(lists[named ? 1 : 0]);
      assertEqual(args[0], 'config', `asked of a repository that is not taken: ${args.join(' ')}`);
      return Promise.resolve(fails(''));
    }).cycle();
    return status.notes.at(-1).replace(/^\S+ /, '');
  };
  const clone = "Start the panel in a clone of the project's repository";
  const mine = "If the project's repository is that one, pull its research/ there, or commit and push it, from a shell without";
  const nothing = `${at} is not in a git repository`;
  const untracked = `${at} is in the repository at ${at}, which tracks neither its research/DISCOVERY.md nor a request`;
  const unstarted = `could not start git in ${at} (${at.length} characters): spawn git ENOENT`;
  for (const [state, given, found, step] of [
    ['no git', [{}, fails(`${unstarted}\n`)], unstarted, 'Start the panel from a shell that finds git'],
    ['no repository', [{}, fails(none)], nothing, clone],
    ['one git will not read', [{}, fails(unowned)], `git names no repository for ${at} (fatal: detected dubious ownership in repository at '${at}')`, 'Once git status typed there answers, the next check goes on'],
    ['the same, under names', [{ GIT_DIR: theirs }, fails(unowned)], `git names no repository for ${at} (fatal: detected dubious ownership in repository at '${at}')`, 'Once git status typed there from a shell without GIT_DIR answers, the next check goes on'],
    ['the names are of another folder', [{ ...both, GIT_WORK_TREE: elsewhere }, fails(none), top(elsewhere)], nothing, clone],
    ['the names are of the folder above', [{ ...both, GIT_WORK_TREE: above }, fails(none), top(above)], `${nothing} but for the one GIT_DIR and GIT_WORK_TREE name in the shell the panel was started from, ${above}, below whose top no project is collected`, clone],
    ['the names are of the temp folder, by both in full', [{ ...both, GIT_WORK_TREE: temp }, fails(none), top(temp)], `${nothing} but for the one GIT_DIR and GIT_WORK_TREE name in the shell the panel was started from, ${temp}, below whose top no project is collected`, clone],
    ['GIT_DIR alone', [{ GIT_DIR: theirs }, fails(none), top(os.tmpdir())], nothing, "If the project's repository is the one GIT_DIR names in the shell the panel was started from, set GIT_WORK_TREE as a full path; if it is not, start the panel in a clone of it"],
    ['both relative, in lower case', [{ git_dir: '.git', git_work_tree: '.' }, fails(none), fails("fatal: not a git repository: '.git'\n")], nothing, "If the project's repository is the one git_dir and git_work_tree name in the shell the panel was started from, set GIT_DIR and GIT_WORK_TREE as full paths; if it is not, start the panel in a clone of it"],
    ['both in full, and not there', [both, fails(none), fails(`fatal: not a git repository: '${theirs}'\n`)], nothing, `If the project's repository is the one GIT_DIR and GIT_WORK_TREE name in the shell the panel was started from, set right what git says of it: fatal: not a git repository: '${theirs}'; if it is not, start the panel in a clone of it`],
    ['its own does not track it, the names are of the folder above', [{ ...both, GIT_WORK_TREE: above }, top(at), top(above)], untracked, `${mine} GIT_DIR and GIT_WORK_TREE; if it is not, start the panel in a clone of it`],
    ['its own does not track it, GIT_DIR alone', [{ GIT_DIR: theirs }, top(at), top(os.tmpdir())], untracked, `${mine} GIT_DIR; if it is the one GIT_DIR names in the shell the panel was started from, set GIT_WORK_TREE as a full path; if it is neither, start the panel in a clone of it`],
    ['two over the folder, neither tracks it', [both, top(at), top(at)], `${at} is in two repositories, and neither tracks its research/DISCOVERY.md or a request`,
      `If the project's repository is the one at ${at}, pull its research/ there, or commit and push it, from a shell without GIT_DIR and GIT_WORK_TREE; if it is the one GIT_DIR and GIT_WORK_TREE name in the shell the panel was started from, ${theirs}, pull its research/ there, or commit and push it, from that shell; if it is neither, start the panel in a clone of it`],
    ['two, and the second cannot be listed', [both, top(at), top(at), [top(''), fails('fatal: index file corrupt\n')]], `git could not list what ${theirs} tracks (fatal: index file corrupt)`, 'Once it can, the next check goes on'],
    ['two, and the first cannot be listed', [both, top(at), top(at), [fails('fatal: index file corrupt\n'), top('')]], `git could not list what ${ours} tracks (fatal: index file corrupt)`, 'Once it can, the next check goes on'],
  ]) assertEqual(await note(...given), `${found}; requests travel by git. ${step}`, state);
});

// Round 9, finding 1: `git commit -a` and `git commit <path>` hand their editor an index of that one commit's, and it is gone once
// the commit is over. A panel started in that editor's terminal kept it as the shell's own: every request waited on uncommitted
// changes there were none of, and the pull staged each new request as deleted, which the operator's next commit took from the
// remote, or left an index.lock that stops every later git add. `git commit` alone gives ".git/index", and in a linked worktree
// .git is a file.
test("the index git lends the editor of a commit is not taken for the shell's own", async () => {
  const w = world();
  const clean = { ...w.env };
  const main = w.project;
  const scratch = tempDir('fp-git-trust-editor-');
  const [editor, given] = [path.join(scratch, 'editor.mjs'), path.join(scratch, 'given.json')];
  writeText(editor, ["import fs from 'node:fs';",
    `fs.writeFileSync(${JSON.stringify(given)}, JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([name]) => /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|PREFIX)$/i.test(name)))));`,
    "fs.writeFileSync(process.argv[2], 'a commit of the operator');", ''].join('\n'));
  const spelled = (file) => `"${file.split(path.sep).join('/')}"`;
  /** The names a commit typed in `at` with `args` hands its editor. */
  const lent = (at, ...args) => {
    fs.appendFileSync(path.join(at, 'mine.txt'), 'x\n');
    git(at, clean, 'add', 'mine.txt');
    git(at, { ...clean, GIT_EDITOR: `${spelled(process.execPath)} ${spelled(editor)}` }, 'commit', '-q', ...args);
    return readJson(given);
  };
  const builder = path.join(scratch, 'builder');
  git(scratch, clean, 'clone', '-q', w.remote, builder);
  const other = path.dirname(operators(w).store);
  let asked = 0;
  const collects = async (what, at, ...args) => {
    const names = lent(at, ...args);
    if (at === main) git(main, clean, 'push', '-q');
    asked += 1;
    const id = `request-${asked}`;
    git(builder, clean, 'pull', '-q', '--ff-only');
    writeText(path.join(builder, 'research', 'requests', `${id}.json`), JSON.stringify(GOOD));
    git(builder, clean, 'add', '-A');
    git(builder, clean, 'commit', '-q', '-m', id);
    git(builder, clean, 'push', '-q');
    const status = await loop({ ...w, env: { ...clean, ...names } }).cycle();
    assertEqual(status.requests.find((r) => r.id === id)?.git, 'committed and pushed', `${what}, under ${JSON.stringify(names)}: ${JSON.stringify(status)}`);
    assertEqual(git(w.project, clean, 'status', '--porcelain'), '', `${what}: git status in a clean shell`);
    assert(!fs.existsSync(path.join(at, '.git', 'index.lock')), `${what}: the panel left an index.lock`);
  };
  await collects('git commit -a', main, '-a');
  await collects('git commit <path> in another repository', other, '--', 'mine.txt');
  // The worktree has no request, so its check pulls and does no more.
  git(main, clean, 'rm', '-rq', 'research/requests');
  git(main, clean, 'commit', '-q', '-m', 'no request');
  git(main, clean, 'checkout', '-q', '--detach');
  w.project = path.join(path.dirname(main), 'linked');
  git(main, clean, 'worktree', 'add', '-q', w.project, 'main');
  const names = lent(main);
  assertEqual(names.GIT_INDEX_FILE, '.git/index', 'what git commit hands its editor in a main checkout');
  assertEqual(JSON.stringify((await loop({ ...w, env: { ...clean, ...names } }).cycle()).notes), '[]', 'the pull of a linked worktree under the index of the main checkout');
}, { periods: 3 });

// Round 9, finding 3: a folder above the project renamed in letter case alone, on the disk or by a pull, which git on Windows and
// macOS goes on tracking by its old spelling. The delivery named it as the disk does, so it left out every changed table - the
// builder got a page and no row - and left the new files staged as deleted, for the operator's next commit to remove; an edit of
// a tracked file did not hold a collection back; and the record of an answered request went by the old spelling, so each was
// collected and paid for again.
test('a project whose folder git spells in another letter case is delivered whole, and paid for once', async () => {
  const w = world({ below: path.join('docs', 'one') });
  const clean = { ...w.env };
  respell(w, 'docs', 'Docs');
  const status = () => git(w.top, clean, 'status', '--porcelain');
  if (!takesAnyCase(w)) {   // two folders to git there, and nothing is collected over what it calls uncommitted
    assertEqual((await loop(w).cycle()).requests[0].status, 'waiting', status());
    return;
  }
  const sources = path.join(w.project, 'research', 'SOURCES.md');
  const kept = readText(sources);
  writeText(sources, `${kept}an unfinished edit\n`);
  const held = (await loop(w).cycle()).requests[0];
  assert(held.status === 'waiting' && /^research\/ has uncommitted changes/.test(held.detail), JSON.stringify(held));
  assertEqual(w.calls(), 0, "a page was collected over the operator's edit");
  writeText(sources, kept);

  let refusals = 1;
  const once = loop(w, (command, args) => (command === 'git' && args[0] === 'push' && refusals-- > 0 ? Promise.resolve({ code: 1, output: 'the push is refused once\n' }) : null));
  assertEqual((await once.cycle()).requests[0].git, 'committed; push failed: the push is refused once');
  respell(w, 'Docs', 'DOCS');
  assertEqual((await loop(w).cycle()).requests[0].git, 'pushed', 'a panel started since, the folder renamed again');
  const [contract, result] = ['DISCOVERY.md', 'requests/limit.result.json'].map((rel) => git(w.remote, clean, 'show', `main:docs/one/research/${rel}`));
  assert(contract.includes(GOOD.fact) && JSON.parse(result).status === 'collected', `the builder has no row for the fact:\n${contract}`);
  assertEqual(status(), '', 'left in the checkout');

  respell(w, 'DOCS', 'docs');
  const again = await loop(w).cycle();
  assertEqual(JSON.stringify([again.requests[0].status, again.notes.length, w.calls()]), JSON.stringify(['collected', 0, 1]), 'renamed once more, the answered request was taken again');

  // And a run the credits stopped goes on with what it left.
  const stopped = world({ partial: true, below: path.join('docs', 'one') });
  assertEqual((await loop(stopped).cycle()).requests[0].status, 'partial');
  respell(stopped, 'docs', 'Docs');
  const resumed = loop(stopped);
  resumed.resume();
  const after = await resumed.cycle();
  assertEqual(stopped.calls(), 2, `a run left partial does not go on: ${JSON.stringify(after)}`);
}, { periods: 4 });

// The record itself: it goes by the folder's real path where the spelling is another, and by no other folder's.
test("a result is this collector's by another spelling of the project's folder, and in no other folder", () => {
  const env = { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir('fp-git-trust-machine-'), 'config.json') };
  const house = fs.realpathSync.native(tempDir('fp-git-trust-house-'));
  const [project, link, copy] = ['project', 'link', 'copy'].map((name) => path.join(house, name));
  for (const id of ['taken-in', 'waiting']) {
    writeText(path.join(project, 'research', 'requests', `${id}.json`), JSON.stringify(GOOD));
    writeResult(project, id, { status: 'collected', pages: 1, unknown: 'U-1' });
  }
  fs.symlinkSync(project, link, 'junction');
  fs.cpSync(project, copy, { recursive: true });
  recordTrustedResult(link, 'taken-in', env);
  recordTrustedResult(link, 'waiting', env, { besideOnly: true });
  for (const id of ['taken-in', 'waiting']) {
    assertEqual(JSON.stringify([link, project, copy].map((dir) => isTrustedResult(dir, id, env))), '[true,true,false]', `${id}: under the spelling recorded, another, and in a copy`);
  }
  fs.rmSync(link);
  assert(!isTrustedResult(project, 'taken-in', env), 'a record whose folder is not there was believed');
});

// Round 9, finding 11: three parts of the code above that no test held. By which names a shell chooses a repository, in any letter
// case, as Windows reads a name; and, beside it, which index of its own is one (finding 1).
test('the names by which a shell chooses a repository, and the index it has of its own, are known in any letter case', () => {
  const { repositoryChosenBy, ownIndex } = core;
  for (const [names, chosen] of [
    [{ GIT_COMMON_DIR: 'x' }, ['GIT_COMMON_DIR']],
    [{ git_dir: 'x', Git_Work_Tree: 'x' }, ['git_dir', 'Git_Work_Tree']],
    [{ GIT_INDEX_FILE: 'x', GIT_OBJECT_DIRECTORY: 'x', GIT_PREFIX: 'x' }, []],
  ]) assertEqual(JSON.stringify(repositoryChosenBy({ PATH: 'x', ...names })), JSON.stringify(chosen));
  assert(typeof ownIndex === 'function', 'core.mjs does not tell an index git lent from the shell\'s own');
  const top = tempDir('fp-git-trust-index-');
  for (const file of ['mine', 'index.lock']) writeText(path.join(top, file), 'x');
  for (const [value, stays] of [['mine', true], [path.join(top, 'mine'), true], ['index.lock', false], [path.join(top, 'gone'), false], ['.', false], ['', false]]) {
    for (const name of ['GIT_INDEX_FILE', 'git_index_file']) assertEqual(name in ownIndex({ PATH: 'x', [name]: value }, top), stays, `${name}=${value}`);
  }
});

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 2: an operator whose git config hides untracked
// files - `status.showUntrackedFiles=no`, git's own advice for a large work tree - had a new file of his in research/ taken for
// none: the request was collected, and the commit, which takes everything under research/, pushed his unfinished work to the
// builder. The wait was promised for it (ADR-0148, decision 4), and the four other questions of the cycle ask past that switch.
test("an unfinished file of the operator's in research/ holds a collection back where his git config hides untracked files", async () => {
  const w = world();
  const clean = { ...w.env };
  git(w.project, clean, 'config', '--global', 'status.showUntrackedFiles', 'no');
  writeText(path.join(w.project, 'research', 'unfinished-notes.md'), 'not for the builder\n');
  const status = await loop(w).cycle();
  assertEqual(status.requests[0].status, 'waiting', JSON.stringify(status));
  assert(/^research\/ has uncommitted changes/.test(status.requests[0].detail), status.requests[0].detail);
  assertEqual(w.calls(), 0, 'a page was collected over unfinished work');
  assert(!git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('unfinished-notes.md'), "the operator's file was pushed");
});

/** Move the project's objects to `to`, leaving the folder git makes for them. */
function moveObjects(w, to) {
  const objects = path.join(w.project, '.git', 'objects');
  fs.renameSync(objects, to);
  for (const name of ['info', 'pack']) fs.mkdirSync(path.join(objects, name), { recursive: true });
}

// The same round, finding 6: every name on the kit's list was taken out, whatever the shell sets, so an index or an objects
// folder the shell gives the project's own repository was set aside in silence. The project waited for ever on changes that
// are committed there, or on a pull that could not read its objects, or was given a commit that shell's git cannot read.
// They are taken out only where the shell chooses another repository.
for (const [what, set] of [
  ['an index', (w, elsewhere) => { fs.copyFileSync(path.join(w.project, '.git', 'index'), path.join(elsewhere, 'index')); return { GIT_INDEX_FILE: path.join(elsewhere, 'index') }; }],
  ['an objects folder', (w, elsewhere) => { moveObjects(w, path.join(elsewhere, 'objects')); return { GIT_OBJECT_DIRECTORY: path.join(elsewhere, 'objects') }; }],
  ['the folder of its older objects', (w, elsewhere) => { moveObjects(w, path.join(elsewhere, 'older')); return { GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(elsewhere, 'older') }; }],
]) test(`${what} the shell gives the project's own repository is the one a collection goes by`, async () => {
  const w = world();
  const clean = { ...w.env };
  Object.assign(w.env, set(w, tempDir('fp-git-trust-part-')));
  writeText(path.join(w.project, 'research', 'b.txt'), 'committed in this shell\n');
  git(w.project, w.env, 'add', '-A');
  git(w.project, w.env, 'commit', '-q', '-m', 'a file of the operator, committed in this shell');
  git(w.project, w.env, 'push', '-q');
  const status = await loop(w).cycle();
  assertEqual(status.requests[0]?.git, 'committed and pushed', JSON.stringify(status));
  assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the builder's remote has no result");
  assertEqual(git(w.project, w.env, 'status', '--porcelain'), '', "that shell's git reads the project otherwise");
});

// The same round, finding 7: git gives an alias typed in a bare repository's folder `GIT_DIR=.` and GIT_IMPLICIT_WORK_TREE=0,
// and the second was not on the kit's list. Left beside the GIT_DIR git sets for the merge a pull starts, it says that the
// project, a linked worktree of that repository, has no work tree, so every check ended at "this operation must be run in a
// work tree".
test("a project in a worktree of a bare repository is collected from an alias typed in that repository's folder", async () => {
  const w = world();
  const clean = { ...w.env };
  const store = path.join(tempDir('fp-git-trust-bare-'), 'project.git');
  git(w.kit, clean, 'clone', '-q', '--bare', w.remote, store);
  git(store, clean, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  git(store, clean, 'fetch', '-q');
  w.project = path.join(path.dirname(w.project), 'linked');
  git(store, clean, 'worktree', 'add', '-q', w.project, 'main');
  git(w.project, clean, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
  Object.assign(w.env, { GIT_DIR: '.', GIT_IMPLICIT_WORK_TREE: '0' });
  const status = await loop(w).cycle();
  assertEqual(status.requests[0]?.git, 'committed and pushed', JSON.stringify(status));
  assert(git(w.remote, clean, 'ls-tree', '-r', '--name-only', 'main').includes('research/requests/limit.result.json'), "the builder's remote has no result");
});

// The finding's other half: under a GIT_DIR alone git takes the folder it is asked in for the work tree, so asked in the
// project it answers the project whatever repository the name is of, and a project in no repository had another's files
// pulled into it. It is set aside, and the check names it.
test("a GIT_DIR that is not this project's is set aside where the project is in no repository, and the check says so", async () => {
  const w = world();
  const theirs = operators(w);
  fs.renameSync(path.join(w.project, '.git'), path.join(tempDir('fp-git-trust-away-'), 'gone.git'));
  const files = held(w.project);
  w.env.GIT_DIR = theirs.store;
  const status = await loop(w).cycle();
  assertEqual(theirs.now(), theirs.before, 'the repository GIT_DIR names changed');
  assertEqual(held(w.project), files, "the other repository's files were written into the project");
  const note = status.notes.at(-1) ?? '';
  assert(/ is not in a git repository; requests travel by git\. If the project's repository is the one GIT_DIR names in the shell the panel was started from, set GIT_WORK_TREE as a full path; if it is not, start the panel in a clone of it$/.test(note), JSON.stringify(status.notes));
  assertEqual(w.calls(), 0);
});

// Round 7, findings 7 and 8, in the cycle's own git: a trace the shell asks for stood beside every answer, and under
// GIT_REDIRECT_STDERR=2>&1, which Git for Windows reads, in it. None reaches a git of the cycle, in any letter case.
test("no trace or redirect of the shell's reaches a git the cycle asks", async () => {
  const w = world();
  Object.assign(w.env, { GIT_TRACE: '1', git_trace_setup: '1', GIT_TRACE2_EVENT: '1', GIT_REDIRECT_STDERR: '2>&1' });
  const given = new Set();
  const auto = loop(w, (command, args, { env }) => { if (command === 'git') Object.keys(env).forEach((name) => given.add(name.toUpperCase())); return null; });
  const status = await auto.cycle();
  assertEqual(status.requests[0].git, 'committed and pushed', JSON.stringify(status));
  assertEqual([...given].filter((name) => /^GIT_(?:TRACE|REDIRECT_)/.test(name)).join(), '', 'the cycle gave its git');
});

test('a truncated repository root refuses the cycle before synchronization', async () => {
  const w = world();
  let pulls = 0;
  const auto = loop(w, (command, args) => {
    if (command !== 'git') return null;
    if (args.includes('--show-toplevel')) return Promise.resolve({ code: 0, output: w.project, truncated: true });
    if (args[0] === 'pull') pulls += 1;
    return null;
  });
  const status = await auto.cycle();
  assertEqual(pulls, 0);
  assertEqual(w.calls(), 0);
  assert(status.notes.some((note) => /truncat/i.test(note)), JSON.stringify(status));
});

test('truncated Git metadata does not authorize a new topic target', async () => {
  const w = world({ topic: true });
  const auto = loop(w, (command, args) => command === 'git' && args.includes('--absolute-git-dir')
    ? Promise.resolve({ code: 0, output: path.join(w.project, '.git'), truncated: true }) : null);
  const status = await auto.cycle();
  assertEqual(w.calls(), 0);
  assertEqual(status.requests[0].status, 'refused');
  assert(/truncat/i.test(status.requests[0].detail), JSON.stringify(status));
  assert(!fs.existsSync(path.join(w.project, 'projects')), 'an incomplete metadata answer authorized scaffolding');
});

test('an empty retained dirty-status prefix cannot authorize collection', async () => {
  const w = world();
  const auto = loop(w, (command, args) => command === 'git' && args.includes('--porcelain')
    ? Promise.resolve({ code: 0, output: '', truncated: true }) : null);
  const status = await auto.cycle();
  assertEqual(w.calls(), 0);
  assertEqual(status.requests[0].status, 'waiting');
  assert(/truncat/i.test(status.requests[0].detail), JSON.stringify(status));
});

test('truncated upstream, ahead count, subject or changed paths cannot authorize pending delivery', async () => {
  const w = world();
  applyRequest(w.project, 'limit', GOOD, 4);
  writeResult(w.project, 'limit', { status: 'collected', project: '.', pages: 1, unknown: 'U-1' });
  recordTrustedResult(w.project, 'limit', w.env);
  git(w.project, w.env, 'add', 'research');
  git(w.project, w.env, 'commit', '-q', '-m', 'research: collect request limit');
  for (const kind of ['upstream', 'ahead', 'subject', 'changed']) {
    let mutations = 0;
    const auto = loop(w, (command, args) => {
      if (command !== 'git') return null;
      const matches = kind === 'upstream' ? args.includes('@{u}')
        : kind === 'ahead' ? args[0] === 'rev-list'
          : kind === 'subject' ? args[0] === 'log' : args[0] === 'diff-tree';
      if (matches) return Promise.resolve({ code: 0, truncated: true, output: {
        upstream: 'origin/main\n', ahead: '1\n', subject: 'research: collect request limit\n', changed: 'research/a.txt\0',
      }[kind] });
      if (['add', 'commit', 'push'].includes(args[0])) mutations += 1;
      return null;
    });
    const status = await auto.cycle();
    assertEqual(mutations, 0, `${kind}: a retained prefix authorized staging or pushing`);
    assert(/truncat/i.test(status.requests[0].git), `${kind}: ${JSON.stringify(status)}`);
    assertEqual(w.calls(), 0, `${kind}: delivery re-collected a trusted result`);
  }
});

test('a malformed ahead count cannot authorize staging or pushing a trusted result', async () => {
  const w = world();
  writeResult(w.project, 'limit', { status: 'collected', project: '.', pages: 1, unknown: 'U-1' });
  recordTrustedResult(w.project, 'limit', w.env);
  let mutations = 0;
  const auto = loop(w, (command, args) => {
    if (command !== 'git') return null;
    if (args[0] === 'rev-list') return Promise.resolve({ code: 0, output: 'warning from git\n1\n', truncated: false });
    if (['add', 'commit', 'push'].includes(args[0])) mutations += 1;
    return null;
  });
  const status = await auto.cycle();
  assertEqual(mutations, 0, 'a non-numeric ahead count was accepted as no pending commits');
  assert(/invalid.*count/i.test(status.requests[0].git), JSON.stringify(status));
  assertEqual(w.calls(), 0);
});

test('a missing quiet-diff exit cannot authorize a commit or push', async () => {
  const w = world();
  writeResult(w.project, 'limit', { status: 'collected', project: '.', pages: 1, unknown: 'U-1' });
  recordTrustedResult(w.project, 'limit', w.env);
  let deliveries = 0;
  const auto = loop(w, (command, args) => {
    if (command !== 'git') return null;
    if (args[0] === 'diff' && args.includes('--quiet')) return Promise.resolve({ code: null, output: 'child terminated', truncated: false });
    if (['commit', 'push'].includes(args[0])) deliveries += 1;
    return null;
  });
  const status = await auto.cycle();
  assertEqual(deliveries, 0, 'a missing inspection exit was accepted as an index with changes');
  assert(/could not inspect isolated git index/.test(status.requests[0].git), JSON.stringify(status));
  assertEqual(w.calls(), 0);
});
