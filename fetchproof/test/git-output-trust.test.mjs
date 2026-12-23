// A bounded command log is not a complete Git answer (ADR-0151). Real local Git and
// offline child scripts exercise delivery and continuation; nothing reaches a provider.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, assertEqual, tempDir, fs, path, KIT_ROOT, makeProject, requireGit, fixtureInitArgs } from './harness.mjs';
import { writeText, readJson, readText } from '../lib/core.mjs';
import { createAutoCollect, execFile, RUN_OUTPUT_BYTES } from '../lib/auto-collect.mjs';
import { saveAutoCollect, applyRequest, writeResult, recordTrustedResult, isTrustedResult } from '../lib/requests.mjs';

describe('git-output-trust');
const GOOD = { fact: 'What is the endpoint limit?', blocks: 'the retry design', urls: ['https://docs.example.com/limits'] };

function git(cwd, env, ...args) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  assertEqual(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function world({ partial = false, large = false, topic = false } = {}) {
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
  // test can lay a repository of the operator's over.
  const project = path.join(fs.realpathSync.native(tempDir('fp-git-trust-house-')), 'project');
  fs.mkdirSync(project);
  makeProject(project, { topic: 'Git output trust', content: true });
  git(project, env, ...fixtureInitArgs('-b', 'main'));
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
  return { project, remote, env, kit, calls: () => readText(env.FP_TEST_CALLS, '').trim().split('\n').filter(Boolean).length };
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

/**
 * A repository of the operator's beside the project's, with a remote that is a commit ahead of it: `{ store, remote, before,
 * now }`, its folder of git's own, the hashes of the two as they were, and as they are. Over the work tree `over` its store
 * is kept apart, as dotfiles setups keep one, and shows no untracked file.
 */
function operators(w, over = null) {
  const tree = over ?? tempDir('fp-git-trust-other-');
  const store = over ? tempDir('fp-git-trust-store-') : path.join(tree, '.git');
  const remote = tempDir('fp-git-trust-other-remote-');
  git(remote, w.env, ...fixtureInitArgs('--bare', '-b', 'main'));
  git(store.endsWith('.git') ? tree : store, w.env, ...fixtureInitArgs(...(over ? ['--bare'] : []), '-b', 'main'));
  const env = { ...w.env, GIT_DIR: store, GIT_WORK_TREE: tree };
  git(tree, env, 'config', 'status.showUntrackedFiles', 'no');
  writeText(path.join(tree, 'theirs.txt'), 'one\n');
  git(tree, env, 'add', 'theirs.txt');
  git(tree, env, 'commit', '-q', '-m', 'one');
  git(tree, env, 'remote', 'add', 'origin', remote);
  git(tree, env, 'push', '-q', '-u', 'origin', 'main');
  writeText(path.join(tree, 'pulled.txt'), 'two\n');
  git(tree, env, 'add', 'pulled.txt');
  git(tree, env, 'commit', '-q', '-m', 'two');
  git(tree, env, 'push', '-q');
  git(tree, env, 'reset', '-q', '--hard', 'HEAD~1');
  const now = () => `${held(store)}\n${held(remote)}`;
  return { store, remote, before: now(), now };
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
  /** The project's store, moved out of its folder and named by the shell. */
  const keptApart = (w) => {
    const store = path.join(tempDir('fp-git-trust-store-'), 'store.git');
    fs.renameSync(path.join(w.project, '.git'), store);
    Object.assign(w.env, { GIT_DIR: store, GIT_WORK_TREE: w.project });
  };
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
  const held = (await loop(older).cycle()).requests[0].git;
  assert(/^delivery waits: /.test(held) && names.test(held), held);
  assertEqual(git(older.remote, clean, 'rev-parse', 'main'), before, "a topic's project was pushed on the shell's word");
}, { periods: 2 });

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
  assert(/is not in a git repository; requests travel by git\. GIT_DIR, which the shell the panel was started from sets, was set aside/.test(note), JSON.stringify(status.notes));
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
