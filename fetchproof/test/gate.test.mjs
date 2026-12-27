// The gate verdict, the diff-scope rule, the architecture-map rule, and the three
// overrides. Plus the one that matters: it actually blocks.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makePassingProject, makeProject, corrupt, rechained, tempDir, fs, path, KIT_ROOT, requireGit, fixtureInitArgs, fixtureCommitArgs, editGateAnswer } from './harness.mjs';
import { PATHS, resolve, writeText, readText, writeJson, sha256File, tempBase, today } from '../lib/core.mjs';
import { writeRaw } from '../lib/collect.mjs';
import { appendFetch } from '../lib/provenance.mjs';
import { evaluate, isGated, splitPathList, architectureMapBreach, loadGateConfig, DEFAULT_CODE_PATHS, suiteBreach, suiteOwed, runSuiteHere, isKitCheckout, SUITE_RULE, SUITE_TIMEOUT_MS } from '../lib/gate.mjs';
// The suite budget's helpers are read off the namespace, so a missing one fails its own test, not the file.
import * as gateLib from '../lib/gate.mjs';
import { GATE_MARKERS, TEMPLATE_DIR } from '../lib/scaffold.mjs';
import { MATCHER } from '../lib/installer.mjs';

describe('gate');

test('the gate markers stay exactly four', () => {
  assert.equal(GATE_MARKERS.length, 4);
  assert.deepEqual([...GATE_MARKERS].sort(), [PATHS.discovery, PATHS.evidence, PATHS.plan, PATHS.raw].sort());
});

test('a project with none of the markers is not gated', () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'research'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'research', 'notes.md'), 'unrelated notes\n');
  assert.equal(isGated(dir), false, 'a research/ folder with no marker must not gate an unrelated repo');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] }).verdict, 'not-gated');
});

test('gated and passing allows; gated and failing blocks', () => {
  const dir = makePassingProject();
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js', PATHS.architecture] }).allow, true);

  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const blocked = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] });
  assert.equal(blocked.allow, false);
  assert.equal(blocked.verdict, 'block');
  assert.ok(blocked.fix, 'a block must print the exact fix');
});

test('a missing DISCOVERY.md inside a gated project fails HARDER, it does not opt out', () => {
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.discovery));
  assert.equal(isGated(dir), true, 'the other three markers still gate it');
  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] });
  assert.equal(verdict.allow, false);
  assert.ok(verdict.findings.some((f) => f.rule === 'contract-missing'));
});

/**
 * Run `fn` while access(2) and stat(2) fail with `code` for every path `failing` accepts: the
 * errors a research/ this user may not search gives on POSIX, made where any platform can make
 * them. Windows has no such folder mode, so the real case is staged nowhere here.
 */
function withFailingCalls(failing, code, fn) {
  const real = { accessSync: fs.accessSync, statSync: fs.statSync };
  for (const name of Object.keys(real)) {
    fs[name] = function failingCall(target, ...rest) {
      if (failing(path.resolve(String(target)))) throw Object.assign(new Error(`${code}: synthetic, ${name} '${target}'`), { code });
      return real[name].call(this, target, ...rest);
    };
  }
  try { return fn(); } finally { Object.assign(fs, real); }
}
const insideOf = (folder) => (target) => target.startsWith(`${path.resolve(folder)}${path.sep}`);

// Independent audit 2026-11-04, FP-033 (A-9), and its open question 6 (section 14): `exists` and
// `isDirectory` swallow every error, so a research/ this user may not search - EACCES on POSIX,
// where access(2) and stat(2) need search permission on every folder of the path - read as no
// marker at all, and isGated answered "not gated", the allow direction. Absent stays absent.
test('a gate marker the filesystem will not show is unknown, never "not gated"', async () => {
  const { presence } = await import('../lib/core.mjs');
  const dir = makeProject();
  const research = path.join(dir, 'research');
  assert.equal(isGated(dir), true, 'the fixture is not a gated project, so this test proves nothing');
  for (const code of ['EACCES', 'EPERM', 'EIO', 'ELOOP']) {
    withFailingCalls(insideOf(research), code, () => {
      assert.equal(isGated(dir), null, `${code} on everything inside research/ answered ${isGated(dir)}`);
      const state = gateLib.gatedState(dir);
      assert.equal(state.unreadable?.marker, PATHS.discovery, JSON.stringify(state));
      assert.equal(state.unreadable.error.code, code);
      assert.ok(gateLib.unreadableMarker(state).startsWith(`research/DISCOVERY.md: ${code}: `), gateLib.unreadableMarker(state));
      assert.equal(presence(resolve(dir, PATHS.raw), { directory: true }).present, null);
    });
  }
  for (const code of ['ENOENT', 'ENOTDIR']) {
    withFailingCalls(insideOf(research), code, () => assert.equal(isGated(dir), false, `${code} is absence`));
  }
  // A marker that is seen is enough, whatever an earlier one answered.
  withFailingCalls((target) => target === resolve(dir, PATHS.discovery), 'EIO', () => assert.equal(isGated(dir), true));
  // The real absences: no research/, and a file where the folder would be (ENOTDIR on POSIX, ENOENT on Windows).
  const none = tempDir();
  assert.equal(isGated(none), false);
  writeText(path.join(none, 'research'), 'a file where the folder would be\n');
  assert.equal(isGated(none), false, 'a file named research is no marker');
  assert.deepEqual(presence(path.join(none, 'research', 'DISCOVERY.md')), { present: false });
  assert.deepEqual(presence(path.join(none, 'research'), { directory: true }), { present: false }, 'a file is not a folder');
  assert.deepEqual(presence(path.join(none, 'research')), { present: true });
  // The real thing, where a platform has it - the answer to the audit's open question 6. Linux
  // and macOS refuse access(2) and stat(2) inside a folder without search permission, with
  // EACCES, for any user but root. Windows has no such mode bit, so this part runs on the ubuntu
  // CI jobs and not here; the injected cases above run everywhere.
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    const locked = makeProject();
    fs.chmodSync(path.join(locked, 'research'), 0o000);
    try {
      const state = gateLib.gatedState(locked);
      assert.equal(state.gated, null, `a research/ this user may not search answered ${state.gated}`);
      assert.equal(state.unreadable?.error?.code, 'EACCES', JSON.stringify(state));
    } finally {
      fs.chmodSync(path.join(locked, 'research'), 0o755);
    }
  }
});

test('evaluate blocks a project whose gate markers it cannot look at, and names the marker', () => {
  const dir = makePassingProject();
  const verdicts = withFailingCalls(insideOf(path.join(dir, 'research')), 'EACCES', () => [
    evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'], record: false }),
    evaluate(dir, { gate: 'edit', record: false }),
  ]);
  for (const verdict of verdicts) {
    assert.equal(verdict.verdict, 'block', `${verdict.gate}: a project the gate could not see was ${verdict.verdict}`);
    assert.equal(verdict.allow, false);
    assert.equal(verdict.judged, 'nothing', 'it must not claim to have judged anything');
    assert.match(verdict.reason, /could not tell whether this project is gated - research\/DISCOVERY\.md: EACCES/);
    assert.match(verdict.fix, /readable/);
    assert.match(verdict.fix, /--no-verify/, 'GATE_OFF lives in the folder that cannot be read, so the fix names the other override');
  }
});

// A finding of fixing FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214: below the top
// level `isProjectBelowTop` and `stagedProjects` still read a research/ they could not look at as no
// project - the edit gate there, and the commit gate when git could not list the tracked contracts,
// answered "not gated". Unknown stays apart from absent below the top too, and a project above such
// a folder still takes the paths below it (ADR-0235).
test('below the top level, a folder whose research/ the gate cannot look at is unknown, never "no project"', () => {
  const top = tempDir('fp-below-unreadable-');
  const a = makeProject(path.join(top, 'packages', 'a'));
  const research = path.join(a, 'research');
  assert.equal(gateLib.isProjectBelowTop(a), true, 'the fixture is not a project below the top level, so this test proves nothing');
  const staged = ['packages/a/src/app.js', 'README.md'];
  for (const code of ['EACCES', 'EPERM', 'EIO']) {
    withFailingCalls(insideOf(research), code, () => {
      assert.equal(gateLib.isProjectBelowTop(a), null, `${code} inside research/ answered ${gateLib.isProjectBelowTop(a)}`);
      // git could not list the tracked contracts, so each folder is asked of the disk
      const groups = gateLib.stagedProjects(top, staged);
      assert.deepEqual(groups.map((g) => [g.project, g.stagedPaths]), [['packages/a', ['src/app.js']]], `${code}: ${JSON.stringify(groups)}`);
      assert.ok(gateLib.unreadableMarker(groups[0]).startsWith(`research/DISCOVERY.md: ${code}: `), gateLib.unreadableMarker(groups[0]));
      const named = gateLib.stagedProjects(top, [...staged, 'packages/a/research/DISCOVERY.md']);
      assert.equal(named[0]?.unreadable?.marker, PATHS.discovery, `a contract the staged list names is still unknown: ${JSON.stringify(named)}`);
      // listed by git, but a contract new-project did not render, beside a research/raw/ the disk will not show
      const listed = gateLib.stagedProjects(top, staged, { contracts: ['packages/a'], readContract: () => '# Notes on the survey\n' });
      assert.equal(listed[0]?.unreadable?.marker, PATHS.raw, JSON.stringify(listed));
      // the contract new-project rendered, read from the index, still makes it a project to judge
      const rendered = gateLib.stagedProjects(top, staged, { contracts: ['packages/a'], readContract: () => '# Discovery Contract - a fixture\n' });
      assert.deepEqual(rendered.map((g) => [g.project, Boolean(g.unreadable)]), [['packages/a', false]]);
    });
  }
  for (const code of ['ENOENT', 'ENOTDIR']) {
    withFailingCalls(insideOf(research), code, () => {
      assert.equal(gateLib.isProjectBelowTop(a), false, `${code} is absence`);
      assert.deepEqual(gateLib.stagedProjects(top, staged), [], `${code} is absence`);
    });
  }
  // A project above such a folder still takes the paths below it, and the folder is named beside it.
  const x = makeProject(path.join(a, 'vendor', 'x'));
  withFailingCalls(insideOf(path.join(x, 'research')), 'EACCES', () => {
    const groups = gateLib.stagedProjects(top, ['packages/a/vendor/x/src/f.js']);
    assert.deepEqual(groups.map((g) => [g.project, g.stagedPaths, Boolean(g.unreadable)]),
      [['packages/a', ['vendor/x/src/f.js'], false], ['packages/a/vendor/x', ['src/f.js'], true]], JSON.stringify(groups));
  });
  // The real thing, where a platform has it (the ubuntu CI jobs), as for the top level.
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    fs.chmodSync(research, 0o000);
    try {
      assert.equal(gateLib.isProjectBelowTop(a), null, 'a research/ this user may not search');
      assert.equal(gateLib.stagedProjects(top, staged)[0]?.unreadable?.error?.code, 'EACCES');
    } finally {
      fs.chmodSync(research, 0o755);
    }
  }
});

test('diff-scope: a commit confined to research/ is allowed while the verdict fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));

  const research = evaluate(dir, { gate: 'commit', stagedPaths: ['research/EVIDENCE.md', 'research/raw/x.md'] });
  assert.equal(research.allow, true, 'committing collected evidence is the workflow');

  const code = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] });
  assert.equal(code.allow, false);

  const both = evaluate(dir, { gate: 'commit', stagedPaths: ['research/EVIDENCE.md', 'src/a.js'] });
  assert.equal(both.allow, false, 'code and research together still blocks');
});

// ADR-0093. Found 2026-09-29 (break-test, PR #140 item 1): a line typed into a tracked capture
// was committable on its own - "confined to research/ ... committing evidence is the workflow" -
// and blocked only when the same commit also touched a file elsewhere. Whether altered evidence
// enters history cannot depend on what else is staged.
test('diff-scope: altered evidence blocks even when the commit is confined to research/', () => {
  const dir = makePassingProject();
  const capture = fs.readdirSync(resolve(dir, PATHS.raw)).find((f) => f.endsWith('.md'));
  const rel = `${PATHS.raw}/${capture}`;
  corrupt(dir, rel, (t) => `${t}\nA line typed after the fetch.\n`);

  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: [rel] });
  assert.equal(verdict.allow, false, 'a tampered capture was committed because nothing outside research/ was staged');
  assert.ok(verdict.findings.some((f) => f.rule === 'body-unmodified'));
  assert.match(verdict.reason, /altered|integrity/i);
  assert.match(verdict.fix, /restore|git checkout|git restore/i);
});

test('diff-scope: a hand-written capture cited by a row blocks even when confined to research/', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, `${PATHS.raw}/typed.md`), '---\nurl: https://example.invalid/typed\nretrieved: 2026-09-29\n---\nI typed this.\n');
  corrupt(dir, PATHS.evidence, (t) => `${t.trimEnd()}\n| E-99 | 2026-09-29 | P | https://example.invalid/typed | typed | research/raw/typed.md |\n`);
  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: [PATHS.evidence, `${PATHS.raw}/typed.md`] });
  assert.equal(verdict.allow, false);
  assert.ok(verdict.findings.some((f) => f.rule === 'fetch-entry-exists'));
});

test('diff-scope: unfinished evidence is still committable - only integrity findings are held', () => {
  // The workflow ADR-0048 protects: an open unknown, a missing brief, a gap - all normal
  // mid-research, all committable while confined to research/.
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: [PATHS.discovery] });
  assert.equal(verdict.allow, true, verdict.reason);
});

// #312: a committed corpus, so the commit gate judges a real index against a real HEAD.
function committedProject() {
  requireGit('a staged deletion judged against HEAD');
  const dir = makePassingProject();
  const run = (args) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  run(fixtureInitArgs());
  run(['config', 'user.email', 'fixture@example.invalid']);
  run(['config', 'user.name', 'Fixture']);
  run(['add', '-A', '-f']);
  run(fixtureCommitArgs('the corpus'));
  const capture = fs.readdirSync(resolve(dir, PATHS.raw)).find((f) => f.endsWith('.md'));
  return { dir, run, rel: `${PATHS.raw}/${capture}` };
}
const judgeIndex = (dir) => evaluate(dir, { gate: 'commit', stagedPaths: gateLib.readStagedPaths(dir), record: false });

// #312 (2026-10-13): `git rm` of a ledgered, cited capture committed as "confined to research/",
// where editing the same file was refused as altered evidence (ADR-0093). The ledger is
// append-only, so the deletion's raw-missing could never be finished by collecting more, and a
// builder's handoff then said "something did not travel". A rename is the same deletion.
test('diff-scope: deleting or renaming a ledgered capture blocks, naming the file and its seq', () => {
  for (const how of ['rm', 'rm --cached', 'mv']) {
    const { dir, run, rel } = committedProject();
    if (how === 'mv') run(['mv', rel, `${PATHS.raw}/renamed.md`]);
    else run(['rm', '-q', ...(how === 'rm --cached' ? ['--cached'] : []), rel]);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.judged, 'index');
    assert.equal(verdict.allow, false, `git ${how} of a ledgered capture was committable: ${verdict.reason}`);
    assert.ok(verdict.reason.includes(rel), verdict.reason);
    assert.match(verdict.reason, /seq 1/);
    assert.match(verdict.reason, /being deleted/);
    assert.ok(verdict.fix.includes(`git checkout HEAD -- ${rel}`), verdict.fix);
  }
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 1: the restore fix quoted a ledgered
// capture's name by sh's rules alone - `git checkout HEAD -- "research/raw/a\$(b)[1].md"` - so PowerShell ran the name's
// `$(b)`, and git read its `[1]` as a pattern whatever the shell did. A name holding anything but letters, digits, `.`,
// `_`, `-` and `/` is named, and git reads it from a file, as handoff names one (ADR-0070; ADR-0218, amended 2026-11-13);
// a name every shell and git read as written keeps its command.
test('diff-scope: the restore fix prints no command naming a capture a shell or git would read part of', () => {
  const { dir, run, rel } = committedProject();
  const odd = `${PATHS.raw}/a$(b)[1].md`;
  writeText(resolve(dir, odd), `# A page\n\n${'Words on the page. '.repeat(40)}`);
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/a', type: 'P', raw: odd, transport: 'firecrawl-cli', completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/a' });
  run(['add', '-A', '-f']);
  run(fixtureCommitArgs('a capture named with $ and [ ]'));
  run(['--literal-pathspecs', 'rm', '-q', odd]);
  const alone = judgeIndex(dir);
  assert.equal(alone.allow, false, `git rm of a ledgered capture was committable: ${alone.reason}`);
  assert.ok(alone.reason.includes(odd), alone.reason);
  assert.ok(!alone.fix.includes('git checkout HEAD --'), `a printed command names the capture: ${alone.fix}`);
  assert.ok(alone.fix.includes(`restore ${odd} from a file, as no command can name it`), alone.fix);
  assert.ok(alone.fix.includes('git --literal-pathspecs checkout HEAD --pathspec-from-file=restore-names.txt'), alone.fix);
  // Beside it, a capture a command can name keeps its command.
  run(['--literal-pathspecs', 'rm', '-q', rel]);
  const both = judgeIndex(dir);
  assert.equal(both.allow, false, both.reason);
  assert.ok(both.fix.includes(`restore the one a command can name (git checkout HEAD -- ${rel})`), both.fix);
  assert.ok(both.fix.includes(`restore ${odd} from a file`), both.fix);
});

// The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), finding 2: the restore fix checked out every
// file the HEAD ledger names, so a ledger whose entry names src/app.js printed `git checkout HEAD -- ... src/app.js`,
// which discards the uncommitted work there. Only the ledger and the captures are restored; any other file is left as it
// is, and the fix says why (ADR-0273).
test('diff-scope: the restore fix restores the ledger and the captures, and leaves a file of the project the ledger names', () => {
  const { dir, run } = committedProject();
  const committed = 'export const answer = 1;\n';
  writeText(resolve(dir, 'src/app.js'), committed);
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/app', type: 'P', raw: 'src/app.js', transport: 'firecrawl-cli', completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/app' });
  run(['add', '-A', '-f']);
  run(fixtureCommitArgs('a ledger entry naming a file of the project'));
  writeText(resolve(dir, PATHS.ledger), '');
  run(['add', '-f', PATHS.ledger]);
  const verdict = judgeIndex(dir);
  assert.equal(verdict.allow, false, `a ledger losing its entries was committable: ${verdict.reason}`);
  assert.ok(verdict.fix.includes(`git checkout HEAD -- ${PATHS.ledger}`), verdict.fix);
  assert.doesNotMatch(verdict.fix, /git checkout HEAD -- [^)]*src\/app\.js/, verdict.fix);
  assert.ok(verdict.fix.includes('leave src/app.js as it is: the ledger\'s restore keeps its entry, and it is no file the kit wrote (each capture is one file directly in research/raw/, its name not beginning with a dot, and the registered prior is research/PRIOR.md), so no command restores it'), verdict.fix);
});

// The same review, round 4, 2026-11-15, finding 3: for a staged deletion of a ledgered file below research/raw/ that is
// no capture - a hand-made or received ledger's file in a subfolder, or a dot file - the fix said to leave it as it is,
// as a checkout would discard work there where nothing stood, and every commit stayed blocked. It is checked out with the
// rest where nothing stands on disk, and put back in the index alone, the copy on disk kept, where one does; following
// the fix ends the block (ADR-0273, amended 2026-11-15).
test('diff-scope: a deleted file the ledger names that is no capture is put back by command, as what stands on disk allows', () => {
  for (const [rel, how] of [[`${PATHS.raw}/sub/notes.md`, 'rm'], [`${PATHS.raw}/.notes.md`, 'rm'], [`${PATHS.raw}/sub/notes.md`, 'rm --cached']]) {
    const { dir, run } = committedProject();
    writeText(resolve(dir, rel), '# notes kept beside the captures\n');
    // Pinned to LF as the template pins the captures, so the checkout the fix prints gives back the recorded bytes under
    // core.autocrlf=true, Git for Windows' default: an unpinned file is checked out there in CRLF and blocked as altered,
    // the line-ending remedy's case and not this one's.
    if (rel.includes('/sub/')) fs.appendFileSync(resolve(dir, '.gitattributes'), `${PATHS.raw}/sub/* text eol=lf\n`);
    appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/notes', type: 'P', raw: rel, bodySha256: sha256File(resolve(dir, rel)), transport: 'firecrawl-cli', completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/notes' });
    run(['add', '-A', '-f']);
    run(fixtureCommitArgs('a ledger entry naming a file that is no capture'));
    run(['rm', '-q', ...(how === 'rm --cached' ? ['--cached'] : []), rel]);
    if (how === 'rm --cached') fs.appendFileSync(resolve(dir, rel), 'a line written after the commit\n');
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, false, `git ${how} of ${rel} was committable: ${verdict.reason}`);
    assert.doesNotMatch(verdict.fix, /\bleave\b/, verdict.fix);
    const commands = [...verdict.fix.matchAll(/\((git [^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(commands, [how === 'rm' ? `git checkout HEAD -- ${rel}` : `git restore --staged -- ${rel}`], verdict.fix);
    for (const command of commands) run(command.split(' ').slice(1));
    const after = judgeIndex(dir);
    assert.equal(after.allow, true, `git ${how} of ${rel}: the fix was followed and the commit is still blocked: ${after.reason}`);
    if (how === 'rm --cached') assert.ok(readText(resolve(dir, rel)).includes('written after the commit'), 'the copy on disk lost its work');
  }
});

// The same review, round 4, finding 2: a commit that drops the registered prior's entry was told to restore the ledger
// and to leave research/PRIOR.md as it is - no capture - and following that left the prior edited, which the gate then
// blocked. The prior is a file the kit wrote, restored with the ledger (`writtenByKit`; ADR-0273, amended 2026-11-15).
test("diff-scope: a commit that drops the registered prior's entry restores the ledger and research/PRIOR.md together", () => {
  const { dir, run } = committedProject();
  const prior = 'research/PRIOR.md';
  writeText(resolve(dir, prior), 'I expect a per-minute rate limit and a monthly quota.\n');
  appendFetch(dir, { op: 'prior', raw: prior, bodySha256: sha256File(resolve(dir, prior)), completeness: 'unspecified' });
  run(['add', '-A', '-f']);
  run(fixtureCommitArgs('a registered prior'));
  const ledger = resolve(dir, PATHS.ledger);
  writeText(ledger, readText(ledger).split('\n').filter((line) => !line.includes('"op":"prior"')).join('\n'));
  fs.appendFileSync(resolve(dir, prior), 'an edit made after it was registered\n');
  run(['add', '-f', PATHS.ledger, prior]);
  const verdict = judgeIndex(dir);
  assert.equal(verdict.allow, false, `a ledger dropping the prior's entry was committable: ${verdict.reason}`);
  assert.ok(verdict.fix.includes(`restore them (git checkout HEAD -- ${PATHS.ledger} ${prior})`), verdict.fix);
  assert.doesNotMatch(verdict.fix, /\bleave\b/, verdict.fix);
  run(['checkout', 'HEAD', '--', PATHS.ledger, prior]);
  const after = judgeIndex(dir);
  assert.equal(after.allow, true, `the fix was followed and the commit is still blocked: ${after.reason}`);
});

// The phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 3: the restore for a commit that drops
// an entry put the file the entry names into the ledger's checkout whether HEAD held it or not, and git refuses a
// checkout whole for one name it cannot match - the registered prior, its ledger committed alone after `registerPrior`
// as the gate allows; a ledgered file in a subfolder gone from disk; a capture never committed. The fix exited 1, restored
// nothing, and the commit stayed blocked. A file HEAD does not hold is left out of the checkout and named (ADR-0273,
// amended 2026-11-27).
test('diff-scope: a commit dropping the entry of a file HEAD does not hold gets a restore whose every command runs', () => {
  for (const [rel, op, keep] of [['research/PRIOR.md', 'prior', true], [`${PATHS.raw}/sub/notes.md`, 'scrape', false], [`${PATHS.raw}/2026-01-01-example-invalid-late.md`, 'scrape', true]]) {
    const { dir, run } = committedProject();
    const before = readText(resolve(dir, PATHS.ledger));
    writeText(resolve(dir, rel), 'I expect a per-minute rate limit.\n');
    appendFetch(dir, op === 'prior'
      ? { op: 'prior', raw: rel, bodySha256: sha256File(resolve(dir, rel)), completeness: 'unspecified' }
      : { op: 'scrape', url: 'https://example.invalid/late', type: 'P', raw: rel, bodySha256: sha256File(resolve(dir, rel)), transport: 'firecrawl-cli', completeness: 'full', cmd: 'firecrawl scrape https://example.invalid/late' });
    run(['add', '-f', PATHS.ledger]);
    run(fixtureCommitArgs('the ledger, without the file its last entry names'));
    if (!keep) fs.rmSync(resolve(dir, rel));
    writeText(resolve(dir, PATHS.ledger), before);
    run(['add', '-f', PATHS.ledger]);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, false, `${rel}: a ledger dropping an entry was committable: ${verdict.reason}`);
    const commands = [...verdict.fix.matchAll(/\((git [^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(commands, [`git checkout HEAD -- ${PATHS.ledger}`], `${rel}: ${verdict.fix}`);
    assert.ok(verdict.fix.includes(`leave ${rel} as it is: HEAD does not hold it`), verdict.fix);
    for (const command of commands) {
      const r = spawnSync('git', command.split(' ').slice(1), { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, `${rel}: the printed ${command} failed: ${r.stderr}`);
    }
    const after = judgeIndex(dir);
    assert.equal(after.allow, true, `${rel}: the fix was followed and the commit is still blocked: ${after.reason}`);
  }
});

// The same review, round 5, finding 8: the restore named five files, so a commit deleting six ledgered captures was
// blocked again on the sixth after its fix was followed, where the CHANGELOG and ADR-0273 say every restore ends its
// block. It names every file (ADR-0273, amended 2026-11-27).
test('diff-scope: a commit deleting six ledgered captures gets a restore that, followed once, ends the block', () => {
  const { dir, run } = committedProject();
  const names = [];
  for (let i = 1; i <= 6; i += 1) {
    const rel = `${PATHS.raw}/2026-11-26-example-invalid-extra-${i}.md`;
    writeText(resolve(dir, rel), `# extra ${i}\n\nbody ${i}\n`);
    appendFetch(dir, { op: 'scrape', url: `https://example.invalid/extra-${i}`, type: 'P', raw: rel, bodySha256: sha256File(resolve(dir, rel)), transport: 'firecrawl-cli', completeness: 'full', cmd: `firecrawl scrape https://example.invalid/extra-${i}` });
    names.push(rel);
  }
  run(['add', '-A', '-f']);
  run(fixtureCommitArgs('six more captures'));
  run(['rm', '-q', ...names]);
  const verdict = judgeIndex(dir);
  assert.equal(verdict.allow, false, `six ledgered captures deleted were committable: ${verdict.reason}`);
  const commands = [...verdict.fix.matchAll(/\((git [^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(commands, [`git checkout HEAD -- ${names.join(' ')}`], verdict.fix);
  for (const command of commands) run(command.split(' ').slice(1));
  const after = judgeIndex(dir);
  assert.equal(after.allow, true, `the fix was followed once and the commit is still blocked: ${after.reason}`);
});

// The same finding: every file named, a restore of more than one line cmd.exe runs holds (8,191 characters) is printed
// as a command per part, each one such a line holds, the parts naming every file once.
test('diff-scope: a restore naming more files than one line holds prints a command per part, and names each file once', () => {
  requireGit('the restore of a commit judged against HEAD');
  const dir = tempDir();
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: dir, encoding: 'utf8' }).status, 0);
  const files = Array.from({ length: 150 }, (_, i) => `${PATHS.raw}/2026-11-27-example-invalid-a-capture-with-a-long-name-${i}.md`);
  const ledger = `${files.map((raw, i) => JSON.stringify({ seq: i + 1, op: 'scrape', raw })).join('\n')}\n`;
  for (const [label, deleted, back] of [['checked out', files, false], ['put back in the index', files.map((f) => f.replace('/raw/', '/raw/sub/')), true]]) {
    const head = back ? `${deleted.map((raw, i) => JSON.stringify({ seq: i + 1, op: 'scrape', raw })).join('\n')}\n` : ledger;
    const taken = gateLib.headEvidenceRemoval(dir, { stagedPaths: deleted, stagedText: () => head, headLedger: () => head, diskLedger: () => head,
      listDeleted: () => deleted.map((rel) => ({ gitPath: rel, rel })), onDisk: () => back });
    assert.ok(taken && typeof taken.fix === 'string', `${label}: ${JSON.stringify(taken)}`);
    const commands = [...taken.fix.matchAll(/\((git [^)]*)\)/g)].map((m) => m[1]);
    assert.ok(commands.length > 1, `${label}: one command for ${deleted.length} names: ${taken.fix.slice(0, 300)}`);
    for (const command of commands) assert.ok(command.length <= 8191, `${label}: a command of ${command.length} characters`);
    const lead = back ? 'git restore --staged -- ' : 'git checkout HEAD -- ';
    assert.ok(commands.every((command) => command.startsWith(lead)), `${label}: ${commands.map((c) => c.slice(0, 40)).join(' | ')}`);
    assert.deepEqual(commands.flatMap((command) => command.slice(lead.length).split(' ')), deleted, label);
  }
  // And HEAD is asked about a list that long a part at a time, each part's command line one Windows starts.
  const asked = [];
  const run = (args) => { asked.push(args); return `${args.slice(5).filter((name) => !name.endsWith('7.md')).join('\0')}\0`; };
  const many = Array.from({ length: 700 }, (_, i) => `${PATHS.raw}/2026-11-27-example-invalid-a-capture-with-a-long-name-${i}.md`);
  const held = gateLib.headHolds(dir, many, { run });
  assert.ok(asked.length > 1 && asked.every((args) => args.join(' ').length < 32767), asked.map((args) => args.join(' ').length).join(', '));
  assert.deepEqual(asked.flatMap((args) => args.slice(5)), many);
  assert.deepEqual([...held], many.filter((name) => !name.endsWith('7.md')));
});

test('diff-scope: a capture that is not in HEAD yet is unfinished, not deleted - still committable', () => {
  const { dir, run } = committedProject();
  // A second fetch, its ledger line staged and its capture not: a part-staged corpus.
  const entry = writeRaw(dir, {
    url: 'https://example.invalid/docs/pricing', title: 'Pricing', markdown: `# Pricing\n\n${'Pricing words. '.repeat(40)}`,
    cmd: 'firecrawl scrape https://example.invalid/docs/pricing', statusCode: 200, transport: 'firecrawl-cli', completeness: 'full',
  });
  appendFetch(dir, { op: 'scrape', url: entry.url, type: 'P', raw: entry.file, transport: 'firecrawl-cli', completeness: 'full', cmd: entry.command });
  run(['add', '-f', PATHS.ledger]);
  const partStaged = judgeIndex(dir);
  assert.equal(partStaged.allow, true, `a capture on disk and not staged yet was refused: ${partStaged.reason}`);
  // The same entry with its capture gone from disk, never having been committed: mid-collection.
  fs.rmSync(resolve(dir, entry.file));
  const neverCommitted = judgeIndex(dir);
  assert.equal(neverCommitted.allow, true, `a capture never committed was treated as deleted: ${neverCommitted.reason}`);
  // A file under research/raw/ that no ledger entry names is not evidence; removing it is not an alteration.
  writeText(resolve(dir, `${PATHS.raw}/stray.md`), 'not a capture\n');
  run(['add', '-f', `${PATHS.raw}/stray.md`]);
  run(fixtureCommitArgs('a stray file'));
  run(['rm', '-q', `${PATHS.raw}/stray.md`]);
  assert.equal(judgeIndex(dir).allow, true, 'removing an unledgered file was refused');
});

// Review of #312 (2026-10-18): the deletion check read only the STAGED ledger, so a commit that
// took the ledger with the captures - `git rm -r research/raw` - found nothing named and allowed
// "committing evidence is the workflow"; and a capture deleted with the ledger line naming it
// left a chain that verifies, preflight passed, and the check never ran.
test('diff-scope: removing the ledger, or a ledger entry with its capture, blocks against HEAD', () => {
  {
    const { dir, run } = committedProject();
    run(['rm', '-r', '-q', PATHS.raw]);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, false, `git rm -r research/raw was committable: ${verdict.reason}`);
    assert.match(verdict.reason, /\.fetches\.jsonl is in HEAD and is being deleted/);
    assert.ok(verdict.fix.includes(`git checkout HEAD -- ${PATHS.ledger}`), verdict.fix);
  }
  {
    const { dir, run, rel } = committedProject();
    run(['rm', '-q', '-f', rel, PATHS.ledger]);
    assert.equal(judgeIndex(dir).allow, false, 'a capture and the ledger removed together were committable');
  }
  {
    // Two fetches committed; the newest capture and the ledger line naming it removed together.
    const { dir, run } = committedProject();
    const entry = writeRaw(dir, {
      url: 'https://example.invalid/docs/pricing', title: 'Pricing', markdown: `# Pricing\n\n${'Pricing words. '.repeat(40)}`,
      cmd: 'firecrawl scrape https://example.invalid/docs/pricing', statusCode: 200, transport: 'firecrawl-cli', completeness: 'full',
    });
    appendFetch(dir, { op: 'scrape', url: entry.url, type: 'P', raw: entry.file, transport: 'firecrawl-cli', completeness: 'full', cmd: entry.command });
    run(['add', '-A', '-f']);
    run(fixtureCommitArgs('a second fetch'));
    run(['rm', '-q', entry.file]);
    const ledger = resolve(dir, PATHS.ledger);
    const lines = fs.readFileSync(ledger, 'utf8').split('\n').filter(Boolean);
    fs.writeFileSync(ledger, `${lines.slice(0, -1).join('\n')}\n`);
    run(['add', '-f', PATHS.ledger]);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, false, `a ledger entry removed with its capture was committable: ${verdict.reason}`);
    assert.match(verdict.reason, /loses the entry HEAD records \(seq 2\)/);
  }
  {
    // A ledger chained anew with every entry's seq and file kept stays committable, and preflight names the entry that records it.
    const { dir, run } = committedProject();
    rechained(dir, () => ({}), [{ op: 'migration', at: '2026-11-08T00:00:00.000Z', note: 'fixture migration' }]);
    run(['add', '-f', PATHS.ledger]);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, true, `a ledger chained anew was refused: ${verdict.reason}`);
  }
});

// A second page collected since HEAD, on disk as the collector leaves it: its capture, its ledger line with the capture's
// hash, and a row citing it.
function collectSecond(dir) {
  const LF = String.fromCharCode(10);
  const entry = writeRaw(dir, {
    url: 'https://example.invalid/docs/pricing', title: 'Pricing', markdown: `# Pricing${LF}${LF}${'Pricing words. '.repeat(40)}`,
    cmd: 'firecrawl scrape https://example.invalid/docs/pricing', statusCode: 200, transport: 'firecrawl-cli', completeness: 'full',
  });
  appendFetch(dir, { op: 'scrape', url: entry.url, type: 'P', raw: entry.file, bodySha256: sha256File(resolve(dir, entry.file)),
    transport: 'firecrawl-cli', completeness: 'full', cmd: entry.command });
  fs.appendFileSync(resolve(dir, PATHS.evidence), `| E-02 | ${today()} | P | ${entry.url} | Pricing words. | ${entry.file} |${LF}`);
  return entry;
}
/** The command a fix prints between `(` and the `)` that closes it, beginning at `start`, as argv. */
function printedCommand(fix, start) {
  const at = fix.indexOf(`(${start}`);
  assert.ok(at >= 0, `the fix prints no ${start}: ${fix}`);
  return fix.slice(at + 1, fix.indexOf(')', at)).split(' ');
}

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 2: a page collected since HEAD, its capture and
// its row staged by name and the ledger dotfile left out, was blocked as evidence "altered after it was fetched" and "a
// hand-written capture", and every remedy the fix named lost what was paid for: the ledger restored from git lost its line
// on disk, the capture restored was deleted, and collecting it again paid again. The block names the ledger line on disk,
// and its fix, run as printed, keeps every entry and capture and clears it (ADR-0093, amended 2026-11-15).
test('integrity: a capture whose ledger line is on disk and not staged names git add -f, and the printed fix loses nothing', () => {
  const { dir, run } = committedProject();
  const entry = collectSecond(dir);
  run(['add', '-f', PATHS.evidence, entry.file]);
  const ledger = resolve(dir, PATHS.ledger);
  const before = readText(ledger);
  const verdict = judgeIndex(dir);
  assert.equal(verdict.allow, false, `a capture the staged ledger does not record was committable: ${verdict.reason}`);
  assert.ok(verdict.reason.includes(entry.file) && verdict.reason.includes('is not in this commit'), verdict.reason);
  for (const said of [verdict.reason, verdict.fix, ...verdict.findings.filter((f) => f.check === 'provenance').map((f) => f.detail)]) {
    for (const word of ['altered', 'hand-written', 're-collect', 'collect a page again', 'restore']) {
      assert.ok(!said.includes(word), `the block says "${word}" of a capture whose ledger line is on disk: ${said}`);
    }
  }
  const command = printedCommand(verdict.fix, 'git add -f ');
  assert.deepEqual(command, ['git', 'add', '-f', PATHS.ledger]);
  run(command.slice(1));
  assert.equal(readText(ledger), before, 'the printed fix changed the ledger on disk');
  assert.ok(fs.existsSync(resolve(dir, entry.file)), 'the printed fix removed the capture');
  const after = judgeIndex(dir);
  assert.equal(after.allow, true, `the printed fix did not clear the block: ${after.reason}`);
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 11: `git commit <paths>` commits HEAD and the
// named paths as they are on disk, through a temporary index git hands the hook, and what is staged for other paths is
// not in it (git-commit(1), --only). The fix "stage the ledger on disk (git add -f ...), then commit again", run as
// printed, gave the same block again, and its "is not staged" was untrue the second time. The block says the ledger on
// disk is not in this commit, and the fix names both ways of choosing files: stage it, and name it among the paths of a
// commit that names its files (ADR-0093, amended 2026-11-26). The temporary index is made as git makes it.
test('integrity: a commit that names its files is told to name the ledger among them, and naming it clears the block', () => {
  const { dir, run } = committedProject();
  const entry = collectSecond(dir);
  const partial = path.join(dir, '.git', 'next-index-fixture.lock');
  const naming = (paths) => {
    const env = { ...process.env, GIT_INDEX_FILE: partial };
    for (const args of [['read-tree', 'HEAD'], ['add', '-f', '--', ...paths]]) {
      const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env });
      assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    }
    return withEnv({ GIT_INDEX_FILE: partial }, () => judgeIndex(dir));
  };
  const verdict = naming([PATHS.evidence, entry.file]);
  assert.equal(verdict.allow, false, `a capture the commit's ledger does not record was committable: ${verdict.reason}`);
  assert.ok(verdict.reason.includes('is not in this commit') && !verdict.reason.includes('is not staged'), verdict.reason);
  assert.deepEqual(printedCommand(verdict.fix, 'git add -f '), ['git', 'add', '-f', PATHS.ledger]);
  assert.ok(verdict.fix.includes(`a commit that names its files (git commit <paths>) must name ${PATHS.ledger} among them`), verdict.fix);
  // Staged as printed, in .git/index, which a commit that names its files does not read: the same commit is blocked again,
  // and named among its paths, the ledger is committed with the capture.
  run(['add', '-f', PATHS.ledger]);
  assert.equal(naming([PATHS.evidence, entry.file]).allow, false, 'a commit that names its files read what is staged for others');
  const named = naming([PATHS.evidence, entry.file, PATHS.ledger]);
  assert.equal(named.allow, true, `naming the ledger among the commit's paths did not clear the block: ${named.reason}`);
});

// The same finding: any other integrity failure is put right in the index alone. The fix had restored the file from git
// in the working tree too (`git restore --staged --worktree`), which shortened a ledger holding lines since HEAD and
// deleted a capture HEAD lacks, or had the page collected again.
test('integrity: an altered capture is put right in the index alone, and the printed fix leaves every file on disk', () => {
  const { dir, run } = committedProject();
  const entry = collectSecond(dir);
  fs.appendFileSync(resolve(dir, entry.file), `an edit after the fetch${String.fromCharCode(10)}`);
  run(['add', '-f', PATHS.evidence, PATHS.ledger, entry.file]);
  const ledger = resolve(dir, PATHS.ledger);
  const before = readText(ledger);
  const edited = readText(resolve(dir, entry.file));
  const verdict = judgeIndex(dir);
  assert.equal(verdict.allow, false, `an edited capture was committable: ${verdict.reason}`);
  assert.ok(verdict.reason.includes('altered after it was fetched'), verdict.reason);
  assert.deepEqual(printedCommand(verdict.fix, 'git restore '), ['git', 'restore', '--staged', '<file>']);
  assert.ok(!verdict.fix.includes('--worktree') && !verdict.fix.includes('re-collect'), `the fix writes over a file on disk, or pays again: ${verdict.fix}`);
  for (const file of [entry.file, PATHS.ledger]) run(['restore', '--staged', file]);
  assert.equal(readText(ledger), before, 'the printed fix changed the ledger on disk');
  assert.equal(readText(resolve(dir, entry.file)), edited, 'the printed fix changed or removed the capture on disk');
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 3: the ledger taken out of the index while the
// one on disk holds entries collected since - `git rm --cached`, or `git rm -r --cached . && git add .` under a rule
// that hides dotfiles - printed `git checkout HEAD --` of it, which wrote HEAD's over the one on disk, and the entries
// since were lost for good. The ledger on disk decides the step now, and no step shortens it (ADR-0093, amended
// 2026-11-15).
test('diff-scope: the ledger taken out of the index is put back as the one on disk allows, and the printed step loses nothing', () => {
  {
    // The one on disk keeps every entry HEAD records, and one more: it is staged as it is.
    const { dir, run } = committedProject();
    collectSecond(dir);
    run(['rm', '-q', '--cached', PATHS.ledger]);
    const ledger = resolve(dir, PATHS.ledger);
    const before = readText(ledger);
    const verdict = judgeIndex(dir);
    assert.equal(verdict.allow, false, `the ledger left the index unremarked: ${verdict.reason}`);
    assert.ok(verdict.reason.includes(`${PATHS.ledger} is in HEAD and is being deleted`), verdict.reason);
    assert.deepEqual(printedCommand(verdict.fix, 'git add -f '), ['git', 'add', '-f', PATHS.ledger]);
    assert.ok(!verdict.fix.includes('git checkout HEAD'), `the fix writes HEAD's ledger over the one on disk: ${verdict.fix}`);
    run(['add', '-f', PATHS.ledger]);
    assert.equal(readText(ledger), before, 'the printed step changed the ledger on disk');
    assert.ok(!judgeIndex(dir).reason.includes('being deleted'), 'the printed step did not put the ledger back');
  }
  {
    // The one on disk holds a line HEAD lacks and lacks the entry HEAD records: HEAD's goes back into the index alone.
    const { dir, run } = committedProject();
    collectSecond(dir);
    const ledger = resolve(dir, PATHS.ledger);
    const LF = String.fromCharCode(10);
    fs.writeFileSync(ledger, `${readText(ledger).split(LF).filter(Boolean).slice(1).join(LF)}${LF}`);
    run(['rm', '-q', '--cached', PATHS.ledger]);
    const before = readText(ledger);
    const verdict = judgeIndex(dir);
    assert.deepEqual(printedCommand(verdict.fix, 'git restore '), ['git', 'restore', '--staged', PATHS.ledger]);
    assert.ok(!verdict.fix.includes('git checkout HEAD'), verdict.fix);
    run(['restore', '--staged', PATHS.ledger]);
    assert.equal(readText(ledger), before, 'the printed step changed the ledger on disk');
  }
  {
    // None on disk: HEAD's is checked out, as before - there is nothing on disk to lose.
    const { dir, run } = committedProject();
    run(['rm', '-q', PATHS.ledger]);
    assert.ok(judgeIndex(dir).fix.includes(`restore it (git checkout HEAD -- ${PATHS.ledger})`));
  }
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 11: git checkout-index refuses an entry named on
// the command line whose skip-worktree bit is set, and in a checkout that keeps a project's marker on disk with such an
// entry - a non-cone sparse pattern, a hand-set bit - the commit gate blocked every commit as an index it could not read.
test('index: a research/ entry with the skip-worktree bit set is judged from the index, not refused as unreadable', () => {
  const { dir, run } = committedProject();
  run(['update-index', '--skip-worktree', PATHS.evidence]);
  writeText(resolve(dir, 'notes.md'), `a note${String.fromCharCode(10)}`);
  run(['add', 'notes.md']);
  const verdict = judgeIndex(dir);
  assert.equal(verdict.judged, 'index', `${verdict.reason}`);
  assert.equal(verdict.allow, true, `a passing project with a skip-worktree entry was blocked: ${verdict.reason}`);
});

// Found 2026-09-27, on a fresh collector and on a builder that unpacked a remote package: after
// new-project, `git add -A && git commit` was refused. The scaffold's own .gitattributes,
// .gitignore, AGENTS.md, START_HERE.md and docs/ARCHITECTURE.md sit outside research/. So for
// the whole of phase 1 the corpus travelled without the .gitattributes that keeps its hashes
// valid on a Windows checkout (ADR-0020), and without the rules that bind whoever opens it.
test('diff-scope: the project\'s own scaffolding is committed with its corpus while the verdict fails', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const template = readText(path.join(TEMPLATE_DIR, 'docs', 'ARCHITECTURE.md'));
  const staged = (text) => ({ stagedText: (rel) => (rel === PATHS.architecture ? text : null) });
  const scaffolding = ['.gitattributes', '.gitignore', 'AGENTS.md', 'START_HERE.md', 'research/EVIDENCE.md'];

  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: scaffolding }).allow, true, 'the corpus\'s own files were refused');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: [...scaffolding, PATHS.architecture], ...staged(template) }).allow, true,
    'the empty map of code that does not exist yet was refused');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: [PATHS.architecture], ...staged(template.replace(/\n/g, '\r\n')) }).allow, true,
    'a Windows checkout of the same empty map is the same map');

  // What stays phase 2.
  const designed = template.replace('| _module_ | _the one concept it is responsible for_ | _ADR or decision_ |', '| src/app.js | the app | ADR-0001 |');
  assert.notEqual(designed, template, 'the fixture did not change the map');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: [PATHS.architecture], ...staged(designed) }).allow, false, 'a map with a design in it is phase 2');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: [PATHS.architecture], ...staged(null) }).allow, false, 'an unreadable map is not an empty one');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['src/AGENTS.md'] }).allow, false, 'only the root files are the project\'s own');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['AGENTS.md', 'src/a.js'] }).allow, false, 'scaffolding does not carry code with it');
});

test('GATE_OFF is a no-op, reported, and recorded in the overrides log', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, PATHS.gateOff), 'deliberately off\n');

  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] });
  assert.equal(verdict.verdict, 'override');
  assert.equal(verdict.allow, true);
  assert.ok(readText(resolve(dir, PATHS.overrides)).includes('GATE_OFF'));
});

// Independent audit 2026-11-04, FP-083 (H-2): with research/overrides.log a directory - or in a
// read-only checkout - recordOverride threw, the catch kept quiet, and the reason still ended "and
// it is recorded", so the edit gate allowed and named a record that was never written (ADR-0225).
test('GATE_OFF says this use is recorded only when the overrides log took it', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, PATHS.gateOff), 'deliberately off\n');
  fs.mkdirSync(resolve(dir, PATHS.overrides), { recursive: true });   // a log nothing can be appended to

  for (const gate of ['commit', 'edit']) {
    const verdict = evaluate(dir, { gate, stagedPaths: ['src/a.js'] });
    assert.equal(verdict.verdict, 'override', `${gate}: ${verdict.reason}`);
    assert.equal(verdict.allow, true, `${gate}: a log the gate cannot write took the operator's override away`);
    assert.doesNotMatch(verdict.reason, /is recorded/, `${gate}: the reason claims a record that was never written: ${verdict.reason}`);
    assert.match(verdict.reason, /this use could NOT be recorded - research\/overrides\.log could not be written \(.+\)$/,
      `${gate}: the reason does not say the record failed, and why: ${verdict.reason}`);
  }
  assert.equal(fs.statSync(resolve(dir, PATHS.overrides)).isDirectory(), true);
});

// The same reason with recording off (`record: false`), seen in F03's evidence notes of the
// independent audit 2026-11-04 (AR-1): a caller that asked for no record was told there was one.
test('GATE_OFF with record: false says this use is not recorded, and a use that is recorded says where', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, PATHS.gateOff), 'deliberately off\n');

  const unrecorded = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'], record: false });
  assert.equal(unrecorded.verdict, 'override');
  assert.equal(fs.existsSync(resolve(dir, PATHS.overrides)), false, 'record: false wrote the overrides log');
  assert.doesNotMatch(unrecorded.reason, /is recorded/, `a record was claimed with recording off: ${unrecorded.reason}`);
  assert.match(unrecorded.reason, /this use is not recorded - this caller asked for no record$/, unrecorded.reason);

  const recorded = evaluate(dir, { gate: 'commit', stagedPaths: ['src/a.js'] });
  assert.match(recorded.reason, /, and this use is recorded in research\/overrides\.log$/, recorded.reason);
  assert.match(readText(resolve(dir, PATHS.overrides)), /\tGATE_OFF\tcommit gate\n$/);
});

test('the architecture-map rule: a declared code path stages the map with it', () => {
  const dir = makePassingProject();
  writeJson(resolve(dir, PATHS.kit), { architecture: { codePaths: ['fetchproof/lib'] } });

  assert.deepEqual(loadGateConfig(dir).codePaths, ['fetchproof/lib']);
  assert.ok(architectureMapBreach(dir, ['fetchproof/lib/gate.mjs']), 'a code change without the map is a breach');
  assert.equal(architectureMapBreach(dir, ['fetchproof/lib/gate.mjs', PATHS.architecture]), null);
  assert.equal(architectureMapBreach(dir, ['README.md']), null, 'an undeclared path owes nothing');

  const verdict = evaluate(dir, { gate: 'commit', stagedPaths: ['fetchproof/lib/gate.mjs'] });
  assert.equal(verdict.allow, false);
  assert.equal(verdict.breach.rule, 'architecture-map-same-commit');
});

// Found 2026-12-23, as the documents of the map rule were checked: the rule took a leading `./` off a staged path and not off
// the declared folder, so a project that declared `.` or `./src` had no map rule, and nothing said so. A declared folder is
// read as the path it spells, and `.` is the whole project (ADR-0294).
test('a declared code path is the folder it spells, and "." is the whole project', () => {
  const dir = makePassingProject();
  const B = String.fromCharCode(92);
  const staged = ['src/a.js', 'src/sub/b.js', 'srcs/c.js', 'd.js'];
  const guarded = (codePath) => {
    writeJson(resolve(dir, PATHS.kit), { architecture: { codePaths: [codePath] } });
    return architectureMapBreach(dir, staged)?.touched ?? [];
  };
  for (const src of ['src', 'src/', './src', './src/', 'src//', '././src', 'lib/../src', `.${B}src`, `src${B}`]) {
    assert.deepEqual(guarded(src), ['src/a.js', 'src/sub/b.js'], `declared as ${JSON.stringify(src)}`);
  }
  for (const sub of ['./src/sub', `src${B}sub`]) assert.deepEqual(guarded(sub), ['src/sub/b.js'], `declared as ${JSON.stringify(sub)}`);
  for (const root of ['.', './', `.${B}`, 'src/..']) assert.deepEqual(guarded(root), staged, `declared as ${JSON.stringify(root)}`);
  // A folder outside the project, and no folder at all, hold no path a commit stages.
  for (const none of ['..', '../src', '/', '/src', path.resolve(dir, 'src'), '']) assert.deepEqual(guarded(none), [], `declared as ${JSON.stringify(none)}`);
  assert.equal(architectureMapBreach(dir, []), null);
  writeJson(resolve(dir, PATHS.kit), { architecture: { codePaths: ['.'] } });
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['d.js'] }).breach?.rule, 'architecture-map-same-commit');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['d.js', PATHS.architecture] }).allow, true);
});

// ADR-0120 (2026-10-01). "A red suite stops work" was a prose rule, and in one afternoon an
// agent committed twice while the suite was red - a chain that read the result through a pipe,
// then one whose `set -e` did not stop. In the kit's own checkout, a commit touching
// fetchproof/ now needs a green suite: the gate runs the runner and reads its result file,
// so an unsupported test (no Chromium, ADR-0108) is not red, and a runner that crashed before
// reporting is a block, not a pass. Nothing else: not another project, not a docs-only commit.
test('the suite rule: in the kit\'s checkout a commit touching fetchproof/ needs a green suite', () => {
  const dir = makePassingProject();
  writeJson(resolve(dir, PATHS.kit), { architecture: { codePaths: ['fetchproof/lib'] } });
  const calls = [];
  const runner = (result) => () => { calls.push(result); return result; };
  // Not the kit's checkout: no runner here is anybody's to run.
  assert.equal(isKitCheckout(dir), false);
  assert.equal(suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ failures: 3, passed: 1 }) }), null);
  assert.equal(calls.length, 0, 'the suite ran outside the kit\'s checkout');
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/bin/selftest.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  assert.equal(isKitCheckout(dir), true);
  assert.equal(suiteBreach(dir, ['docs/ARCHITECTURE.md', 'CHANGELOG.md', 'README.md'], { run: runner({ failures: 3, passed: 1 }) }), null, 'a commit outside fetchproof/ owes no suite');
  assert.equal(calls.length, 0, 'the suite ran for a docs-only commit');
  const red = suiteBreach(dir, ['fetchproof/README.md'], { run: runner({ failures: 2, passed: 1417, unsupported: 0 }) });
  assert.equal(red.rule, SUITE_RULE);
  assert.match(red.detail, /the suite is red: 2 failed, 1417 passed/);
  assert.match(red.fix, /node fetchproof\/bin\/selftest\.mjs/);
  assert.equal(calls.length, 1);
  assert.equal(suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ failures: 0, passed: 1418, unsupported: 1, exit: 0 }) }), null, 'an unsupported test is not red (ADR-0108)');
  // Green tests and a non-zero exit: the runner's README-count check. Not a pass.
  assert.match(suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ failures: 0, passed: 1422, unsupported: 0, exit: 1 }) }).detail, /still exited 1/);
  // And with CI set in the committer's shell, where the runner waives no unsupported test: the gate said "every test passed"
  // of that run, and named the test count (the phase-2 review of the tests and harness, round 6, 2026-12-23, finding 1).
  const inCi = suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ failures: 0, passed: 1420, unsupported: 2, unsupportedWaived: false, blocking: 2, exit: 1 }) });
  assert.match(inCi.detail, /^no test failed, and 2 tests could not run on this host, which is no pass while CI is set, as it is in this shell \(ADR-0108\)$/);
  assert.match(inCi.fix, /unset CI for the commit/);
  const counted = suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ failures: 0, passed: 1420, unsupported: 2, unsupportedWaived: true, blocking: 0, exit: 1 }) });
  assert.match(counted.detail, /^no test failed and the runner still exited 1 .*test count/, 'two tests did not run, so not every test passed');
  assert.match(suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner({ timedOut: true, seconds: 1200 }) }).detail, /did not finish within 1200 s/);
  assert.equal(suiteOwed(dir, ['fetchproof/lib/x.mjs']), true);
  assert.equal(suiteOwed(dir, ['docs/ARCHITECTURE.md']), false);
  assert.equal(suiteOwed(dir, null), true);
  assert.match(suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: runner(null) }).detail, /produced no result/, 'a runner that crashed is a block, not a pass');
  assert.equal(suiteBreach(dir, null, { run: runner({ failures: 1, passed: 1 }) })?.rule, SUITE_RULE, 'with the staged list unknown, the suite is run');
  // Through the verdict, on a passing project with the map staged: red blocks, green allows, and the edit gate never runs it.
  const red2 = evaluate(dir, { gate: 'commit', stagedPaths: ['fetchproof/lib/x.mjs', PATHS.architecture], runSuite: runner({ failures: 1, passed: 5 }) });
  assert.equal(red2.allow, false);
  assert.equal(red2.breach.rule, SUITE_RULE);
  assert.match(red2.reason, /the suite is red: 1 failed/);
  const green = evaluate(dir, { gate: 'commit', stagedPaths: ['fetchproof/lib/x.mjs', PATHS.architecture], runSuite: runner({ failures: 0, passed: 5 }) });
  assert.equal(green.allow, true, green.reason);
  calls.length = 0;
  const edit = evaluate(dir, { gate: 'edit', stagedPaths: ['fetchproof/lib/x.mjs'], runSuite: runner({ failures: 9, passed: 0 }) });
  assert.equal(edit.allow, true);
  assert.equal(calls.length, 0, 'the edit gate ran the suite');
});

// Independent audit 2026-11-04, FP-032 (A-8): suiteOwed answers an unknown staged list "the suite
// is owed" (ADR-0120), and its comment read as a path `evaluate` takes; it never does - the map rule
// blocks an unknown list first (ADR-0154). The clause stays, the answer in the safe direction for
// any other order or caller; this pins the order that leaves it unreached (ADR-0225).
test('an unknown staged list in the kit\'s checkout is refused by the map rule, and the suite never runs for it', () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/bin/selftest.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  assert.equal(isKitCheckout(dir), true);
  assert.equal(suiteOwed(dir, null), true, 'asked directly, an unknown list owes the suite (ADR-0120)');
  const calls = [];
  const runSuite = () => { calls.push(1); return { failures: 0, passed: 1, exit: 0 }; };
  for (const [how, given] of [
    ['a null list', { stagedPaths: null }],
    ['no list and no reader', {}],
    ['a reader that answers null', { listStaged: () => null }],
    ['a reader that throws', { listStaged: () => { throw new Error('git is gone'); } }],
  ]) {
    calls.length = 0;
    const verdict = evaluate(dir, { gate: 'commit', ...given, runSuite });
    assert.equal(verdict.allow, false, `${how}: ${verdict.reason}`);
    assert.equal(verdict.breach?.rule, 'architecture-map-same-commit', `${how}: another rule answered first: ${verdict.reason}`);
    assert.equal(calls.length, 0, `${how}: the suite ran for an unknown staged list`);
  }
});

test('the suite rule runs the checkout\'s own runner and reads its result file', () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  // A stand-in runner: red while a marker file exists, and it reports through the result file like
  // the real one. It also records the environment it was given.
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `
import fs from 'node:fs';
const red = fs.existsSync(new URL('../../RED', import.meta.url));
fs.writeFileSync(new URL('../../ENV.json', import.meta.url), JSON.stringify(process.env));
fs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, JSON.stringify({ passed: red ? 4 : 5, failures: red ? 1 : 0, failed: red ? ['stand-in > intentional failure'] : [], unsupported: 0, exit: red ? 1 : 0 }));
process.exit(red ? 1 : 0);
`);
  writeText(resolve(dir, 'RED'), '');
  // The hook's environment: git exports the index being committed to its hooks, and a suite that
  // inherited it would run every scratch repository's git against THIS commit's index.
  const hookEnv = { GIT_DIR: '.git', GIT_INDEX_FILE: path.join(dir, '.git', 'index.lock'), GIT_PREFIX: '' };
  const saved = Object.fromEntries(Object.keys(hookEnv).map((k) => [k, process.env[k]]));
  Object.assign(process.env, hookEnv);
  let red;
  try {
    red = suiteBreach(dir, ['fetchproof/lib/x.mjs']);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(red?.rule, SUITE_RULE, JSON.stringify(red));
  assert.match(red.detail, /1 failed, 4 passed/);
  assert.match(red.detail, /stand-in > intentional failure/, 'the gate discarded the label before deleting the scratch result');
  const given = JSON.parse(readText(resolve(dir, 'ENV.json')));
  for (const k of Object.keys(hookEnv)) assert.equal(given[k], undefined, `${k} reached the suite`);
  assert.equal(given.FETCHPROOF_ALLOW_UNSUP, '1', 'an unsupported test must not make the run exit 1 (ADR-0108)');
  assert.match(given.FETCHPROOF_RESULT_FILE, /fp-suite-/);
  assert.equal(fs.existsSync(given.FETCHPROOF_RESULT_FILE), false, 'the scratch result file was left behind');
  fs.rmSync(resolve(dir, 'RED'));
  assert.equal(suiteBreach(dir, ['fetchproof/lib/x.mjs']), null);
  // The file is not taken for green alone: one was, whatever the runner did after writing it and whatever it counted, or did not
  // (Fable's review, 2026-12-24, F-125; ADR-0120, amended).
  const green = { passed: 5, failures: 0, failed: [], unsupported: 0, exit: 0 };
  for (const [report, then, want] of [
    [{}, '', /its result counts no test \(passed: undefined, failures: undefined\) - a suite that ran nothing is not green$/],
    [[], '', /counts no test/],
    [{ ...green, passed: 0 }, '', /counts no test \(passed: 0, failures: 0\)/],
    [{ ...green, passed: '5', failures: '0' }, '', /counts no test \(passed: "5", failures: "0"\)/],
    [green, "process.kill(process.pid, 'SIGKILL');", /the runner still exited (?:SIGKILL|1), while its result says 0 /],
    [green, 'process.exit(1);', /the runner still exited 1, while its result says 0 /],
  ]) {
    writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `import fs from 'node:fs';\nfs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, ${JSON.stringify(JSON.stringify(report))});\n${then}\n`);
    const breach = suiteBreach(dir, ['fetchproof/lib/x.mjs']);
    assert.match(breach?.detail ?? 'allowed', want, `${JSON.stringify(report)} ${then}: ${breach?.detail ?? 'allowed'}`);
  }
  // A runner that crashes before reporting, or refuses to start, as it does for a temp folder it cannot use: the gate said
  // "crashed" of both, and only the runner's own output says which (round 6, 2026-12-23, beside finding 9).
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), 'process.exit(70);\n');
  const silent = suiteBreach(dir, ['fetchproof/lib/x.mjs']);
  assert.match(silent.detail, /produced no result - it refused to start, or crashed before reporting, and its own output says why$/);
  assert.match(silent.fix, /node fetchproof\/bin\/selftest\.mjs/);
  // Where the runner says why, the block does: its words had gone nowhere (round 7, 2026-12-23, finding 6). The rest of what
  // it writes there is not taken for them, and nothing of the run stays in the temp folder.
  const words = 'selftest: the temp folder cannot be used, so no test was run.';
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `process.stderr.write(${JSON.stringify(`a test's own line\n${words}\nthe last line of another\n`)}); process.exit(2);\n`);
  // Of this run's own: a stopped gate that had this process's number may have left one there (round 8, finding 10).
  const files = () => fs.readdirSync(tempBase()).filter((name) => name.startsWith(`fp-suite-${process.pid}-`)).sort();
  const before = files();
  const told = suiteBreach(dir, ['fetchproof/lib/x.mjs']);
  assert.equal(told.detail, `the suite was run and the runner produced no result - it said: ${words}`);
  assert.deepEqual(files(), before, 'a file of the run was left behind');
});

// The phase-2 review of the tests and harness, round 5 (2026-11-27), finding 3: the suite's environment was the hook's
// whole environment, so a harness seam left in the committer's shell - FETCHPROOF_TEST_NO_PYTHON=1, exported to
// reproduce a run without Python - reached the gate's run: every Python test was UNSUP for an untrue reason, the opt-in
// waived it, and the commit was allowed with those tests unrun. The seams go, in any letter case - Windows reads a
// lower-case name as the seam - and the watchdog, the operator's setting for this host, stays (ADR-0120, amended
// 2026-11-27). A stand-in runner records the names it was given. Nor does a git trace the committer asked for, GIT_TRACE
// and its kin (git(1)): the gate reads nothing the suite prints, and on Windows the trace on a test's git stderr ended the
// runner before it reported, so the gate said it "crashed" and refused the commit (round 6, 2026-12-23, finding 5).
test("a harness seam or a git trace in the committer's environment does not reach the gate's suite run, and the watchdog does", () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `
import fs from 'node:fs';
fs.writeFileSync(new URL('../../NAMES.json', import.meta.url), JSON.stringify(Object.keys(process.env)));
fs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, JSON.stringify({ passed: 1, failures: 0, failed: [], unsupported: 0, exit: 0 }));
`);
  const seams = { FETCHPROOF_TEST_NO_PYTHON: '1', fetchproof_test_no_symlink: '1', Fetchproof_Test_Node_Version: '20.11.0', FETCHPROOF_TEST_TIMEOUT: '90000',
    GIT_TRACE: '0', git_trace_setup: '0', GIT_TRACE2_EVENT: '0' };
  const saved = Object.fromEntries(Object.keys(seams).map((name) => [name, process.env[name]]));
  Object.assign(process.env, seams);
  let result;
  try {
    result = runSuiteHere(dir, { timeout: 60_000 });
  } finally {
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  assert.equal(result?.exit, 0, `the stand-in runner did not report: ${JSON.stringify(result)}`);
  const given = JSON.parse(readText(resolve(dir, 'NAMES.json'))).map((name) => name.toUpperCase());
  for (const seam of ['FETCHPROOF_TEST_NO_PYTHON', 'FETCHPROOF_TEST_NO_SYMLINK', 'FETCHPROOF_TEST_NODE_VERSION']) {
    assert.equal(given.includes(seam), false, `${seam} reached the gate's suite run, in some letter case`);
  }
  assert.deepEqual(given.filter((name) => name.startsWith('GIT_TRACE')), [], "a git trace reached the gate's suite run");
  assert.equal(given.includes('FETCHPROOF_TEST_TIMEOUT'), true, "the watchdog, the operator's setting, did not reach the gate's suite run");
});

// Found 2026-10-19 (ADR-0183): the suite rule ran the WORKING TREE's runner in the working tree,
// while every other commit check judges the index (ADR-0024). An unstaged red edit blocked a green
// commit for a 25-40 minute run, and a red file staged and then fixed only on disk was allowed.
// The suite now runs in a scratch repository built from the index being committed.
//
// A stand-in runner whose colour is in its own bytes, so the staged copy and the working copy can
// differ. It reports where it ran, as repo-hygiene's inRepository() would see it.
function suiteRunner(colour) {
  return [
    "import fs from 'node:fs';",
    "import { execFileSync } from 'node:child_process';",
    `const red = '${colour}' === 'red';`,
    "const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };",
    'if (process.env.FP_SUITE_WHERE) {',
    "  fs.writeFileSync(process.env.FP_SUITE_WHERE, JSON.stringify({ cwd: process.cwd(), inside: git('rev-parse', '--is-inside-work-tree'),",
    "    top: git('rev-parse', '--show-toplevel'), head: git('rev-parse', '--verify', '-q', 'HEAD'), staged: git('diff', '--cached', '--name-only'),",
    "    unstaged: git('diff', '--name-only'), untracked: git('ls-files', '--others', '--exclude-standard') }));",
    '}',
    "fs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, JSON.stringify({ passed: red ? 0 : 1, failures: red ? 1 : 0, failed: red ? ['the red runner'] : [], unsupported: 0, exit: red ? 1 : 0 }));",
    'process.exit(red ? 1 : 0);',
    '',
  ].join('\n');
}

/** A git repository holding a kit checkout (at `sub` below the top level, if given), its green runner committed. */
function makeKitRepo(sub = '', ...initArgs) {
  requireGit('the suite rule run on the index');
  const dir = tempDir();
  const kit = sub ? path.join(dir, sub) : dir;
  const git = (args, env = {}) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(kit, rel)), { recursive: true });
    writeText(resolve(kit, rel), '// stand-in\n');
  }
  writeText(resolve(kit, 'fetchproof/bin/selftest.mjs'), suiteRunner('green'));
  git(fixtureInitArgs(...initArgs));
  git(['config', 'user.email', 'fixture@example.invalid']);
  git(['config', 'user.name', 'Fixture']);
  git(['add', '-A']);
  git(fixtureCommitArgs('the kit'));
  return { dir, kit, git };
}

/** Run `fn` with `vars` set in this process's environment, as git sets them for its hook. */
function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

const samePath = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';

test('the suite rule runs the commit\'s index, not the working tree (ADR-0183)', () => {
  const { dir, git } = makeKitRepo();
  const runner = resolve(dir, 'fetchproof/bin/selftest.mjs');
  // A green commit, and a red edit to the runner left unstaged: work in progress is not the commit.
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  writeText(runner, suiteRunner('red'));
  const index = fs.readFileSync(path.join(dir, '.git', 'index'));
  const breach = suiteBreach(dir, ['fetchproof/lib/core.mjs']);
  assert.equal(breach, null, `an unstaged red edit blocked a green commit: ${JSON.stringify(breach)}`);
  assert.deepEqual(fs.readFileSync(path.join(dir, '.git', 'index')), index, 'running the suite wrote the index being committed');
  assert.equal(readText(runner), suiteRunner('red'), 'running the suite touched the working tree');
  // A red runner staged, then fixed on disk only: the commit is red.
  git(['add', 'fetchproof/bin/selftest.mjs']);
  writeText(runner, suiteRunner('green'));
  const red = suiteBreach(dir, ['fetchproof/bin/selftest.mjs', 'fetchproof/lib/core.mjs']);
  assert.equal(red?.rule, SUITE_RULE, `a red runner in the commit was allowed because the working tree is green: ${JSON.stringify(red)}`);
  assert.match(red.detail, /the red runner/);
  assert.equal(git(['diff', '--cached', '--name-only']).trim().split('\n').sort().join(','), 'fetchproof/bin/selftest.mjs,fetchproof/lib/core.mjs', 'the staged set changed');
});

test('the suite\'s scratch is a repository of its own, at the real HEAD, holding the commit, and is removed', () => {
  const { dir, git } = makeKitRepo();
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  writeText(resolve(dir, 'fetchproof/lib/wip.mjs'), '// untracked work in progress\n');
  const where = path.join(tempDir(), 'where.json');
  const breach = withEnv({ FP_SUITE_WHERE: where }, () => suiteBreach(dir, ['fetchproof/lib/core.mjs']));
  assert.equal(breach, null, JSON.stringify(breach));
  const seen = JSON.parse(readText(where));
  assert.ok(!samePath(seen.cwd, dir), 'the suite ran in the working tree');
  // repo-hygiene's inRepository(): inside a work tree whose top level is the checkout judged.
  // A scratch with no .git of its own would make those tests return early - a silent green.
  assert.equal(seen.inside, 'true', 'the scratch is not a repository');
  assert.ok(samePath(seen.top, seen.cwd), `the scratch's top level is ${seen.top}, not the scratch`);
  assert.equal(seen.head, git(['rev-parse', 'HEAD']).trim(), 'the scratch is not at the commit\'s parent');
  assert.equal(seen.staged, 'fetchproof/lib/core.mjs', 'the scratch does not stage what the commit stages');
  assert.equal(seen.unstaged, '', 'the scratch\'s files differ from the index it was built from');
  assert.equal(seen.untracked, '', 'untracked work in progress reached the suite');
  assert.equal(fs.existsSync(seen.cwd), false, 'the scratch was left behind');
});

// `git commit <paths>` and `git commit -a` hand the hook a temporary index (GIT_INDEX_FILE), and
// that index - not .git/index - is the commit.
test('a partial commit\'s suite runs the temporary index git hands the hook', () => {
  const { dir, git } = makeKitRepo();
  const runner = resolve(dir, 'fetchproof/bin/selftest.mjs');
  const partial = path.join(dir, '.git', 'next-index-fixture.lock');
  git(['read-tree', 'HEAD'], { GIT_INDEX_FILE: partial });
  writeText(runner, suiteRunner('red'));
  git(['add', 'fetchproof/bin/selftest.mjs'], { GIT_INDEX_FILE: partial });
  writeText(runner, suiteRunner('green'));
  const realIndex = fs.readFileSync(path.join(dir, '.git', 'index'));
  const partialIndex = fs.readFileSync(partial);
  // The hook's environment as git sets it: GIT_DIR relative to the top level the hook runs at.
  const hookEnv = { GIT_DIR: '.git', GIT_INDEX_FILE: partial };
  const red = withEnv(hookEnv, () => suiteBreach(dir, ['fetchproof/bin/selftest.mjs']));
  assert.equal(red?.rule, SUITE_RULE, `the partial commit's red runner was allowed: ${JSON.stringify(red)}`);
  assert.match(red.detail, /the red runner/);
  assert.deepEqual(fs.readFileSync(path.join(dir, '.git', 'index')), realIndex, 'the real index was written');
  assert.deepEqual(fs.readFileSync(partial), partialIndex, 'the partial commit\'s index was written');
  // The other way round: .git/index and the working tree red, the commit's own index green.
  writeText(runner, suiteRunner('red'));
  git(['add', 'fetchproof/bin/selftest.mjs']);
  git(['read-tree', 'HEAD'], { GIT_INDEX_FILE: partial });
  const green = withEnv(hookEnv, () => suiteBreach(dir, ['fetchproof/bin/selftest.mjs']));
  assert.equal(green, null, `a green partial commit was judged by .git/index: ${JSON.stringify(green)}`);
});

// Found beside finding 3 of the phase-2 review of the tests and harness, round 6, 2026-12-23: git on Windows reads `git_dir`
// as GIT_DIR, and hands a hook the name as the shell spelled it. The gate dropped git's repository names from the scratch's
// environment by their exact spelling, so a lower-case one left the scratch's `git init` and `update-index` at work on the
// repository the commit is made in: bare afterwards, and its index written over. Elsewhere git reads no such name.
test("a repository name in any letter case does not point the suite's scratch at the commit's own repository", () => {
  const { dir, git } = makeKitRepo();
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  const own = ['config', 'index', 'HEAD'].map((name) => path.join(dir, '.git', name));
  const before = own.map((file) => fs.readFileSync(file));
  const breach = withEnv({ git_dir: path.join(dir, '.git') }, () => suiteBreach(dir, ['fetchproof/lib/core.mjs']));
  own.forEach((file, at) => assert.deepEqual(fs.readFileSync(file), before[at], `the scratch's git wrote ${file}`));
  assert.equal(breach, null, `a green commit was refused: ${JSON.stringify(breach)}`);
});

// Round 7, 2026-12-23, finding 4: GIT_REFERENCE_BACKEND, by which git keeps a repository's refs in a folder of its own, was
// not on the gate's list, so for a committer who exports it the scratch's `git init` and `update-ref` wrote the refs of the
// repository the commit is made in: HEAD went to git's default branch, that branch to the commit's parent, and the commit
// landed there. A git that does not know the name passes this either way.
test("a reference backend named in the committer's shell does not point the suite's scratch at the commit's own refs", () => {
  const { dir, git } = makeKitRepo();
  git(['checkout', '-q', '-b', 'feature']);
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  git(fixtureCommitArgs('on feature'));
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited again\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  const refs = () => `${readText(path.join(dir, '.git', 'HEAD'))}${git(['for-each-ref'])}`;
  const before = refs();
  const own = `files://${path.join(dir, '.git').split(path.sep).join('/')}`;
  const breach = withEnv({ GIT_REFERENCE_BACKEND: own }, () => suiteBreach(dir, ['fetchproof/lib/core.mjs']));
  assert.equal(refs(), before, "the scratch's git moved the repository's own HEAD or branches");
  assert.equal(breach, null, `a green commit was refused: ${JSON.stringify(breach)}`);
});

test('a scratch the suite cannot be built in is a block, and leaves nothing behind', () => {
  const { dir } = makeKitRepo();
  const { runSuiteOnCommit } = gateLib;
  assert.equal(typeof runSuiteOnCommit, 'function', 'the suite rule has no way to run the commit\'s index');
  const realGit = (args, { cwd, env = process.env, input } = {}) => {
    const r = spawnSync('git', args, { cwd, env, input, encoding: 'utf8' });
    return r.status === 0 ? r.stdout : null;
  };
  let ran = 0;
  // Each step fails in turn, as "Filename too long" fails checkout-index under a long temp root on Windows.
  for (const step of ['ls-files', 'diff-index', 'rev-parse', 'init', 'update-index', 'checkout-index', 'update-ref']) {
    const tmp = tempDir();
    const failing = (args, opts) => (args.includes(step) ? null : realGit(args, opts));
    const breach = suiteBreach(dir, ['fetchproof/lib/core.mjs'], {
      run: () => runSuiteOnCommit(dir, { git: failing, tmp, runHere: () => { ran += 1; return { failures: 0, passed: 1 }; } }),
    });
    assert.equal(breach?.rule, SUITE_RULE, `${step} failed and the commit was allowed: ${JSON.stringify(breach)}`);
    assert.match(breach.detail, /could not build the commit's tree to run the suite on/, step);
    assert.deepEqual(fs.readdirSync(tmp), [], `${step} failed and the scratch was left behind`);
  }
  assert.equal(ran, 0, 'the suite ran on a scratch that was not built');
  // With every step working, the same injection runs the suite.
  const tmp = tempDir();
  assert.equal(suiteBreach(dir, ['fetchproof/lib/core.mjs'], { run: () => runSuiteOnCommit(dir, { git: realGit, tmp }) }), null);
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind');
});

test('a kit checkout below the top level runs its suite from the same place in the scratch (#309)', () => {
  const { dir, kit, git } = makeKitRepo('kit');
  writeText(resolve(kit, 'fetchproof/bin/selftest.mjs'), suiteRunner('red'));
  const where = path.join(tempDir(), 'where.json');
  const breach = withEnv({ FP_SUITE_WHERE: where }, () => suiteBreach(kit, ['fetchproof/lib/core.mjs'], { top: dir }));
  assert.equal(breach, null, `an unstaged red edit blocked a green commit: ${JSON.stringify(breach)}`);
  const seen = JSON.parse(readText(where));
  assert.equal(path.basename(seen.cwd), 'kit');
  assert.ok(samePath(seen.top, path.dirname(seen.cwd)), `the scratch's top level is ${seen.top}`);
  assert.equal(seen.head, git(['rev-parse', 'HEAD']).trim());
});

// Windows hands a temp folder over as an 8.3 short name (C:\Users\RUNNER~1 on CI) and git reports
// the long one, so repo-hygiene's inRepository() did not know the scratch for the repository it is
// and returned early - green, and silent. A junction is the same alias on any machine.
test('a scratch reached through an aliased temp folder is the top level its suite sees', () => {
  const { dir } = makeKitRepo();
  const real = tempDir();
  const alias = path.join(tempDir(), 'aliased-temp');
  fs.symlinkSync(real, alias, 'junction');
  const where = path.join(tempDir(), 'where.json');
  const breach = withEnv({ FP_SUITE_WHERE: where }, () => suiteBreach(dir, ['fetchproof/lib/core.mjs'], {
    run: () => gateLib.runSuiteOnCommit(dir, { tmp: alias }),
  }));
  assert.equal(breach, null, JSON.stringify(breach));
  const seen = JSON.parse(readText(where));
  assert.ok(samePath(seen.top, seen.cwd), `git sees the scratch as ${seen.top} and the suite runs in ${seen.cwd}: repo-hygiene would not know its repository`);
  assert.deepEqual(fs.readdirSync(real), [], 'the scratch was left behind');
});

// A plain `git commit` holds no lock on the index while its hook runs, and commits what the index
// holds when the hook returns: a `git add` from another terminal during the run reached the commit untested.
test('an index changed while the suite ran is a block', () => {
  const { dir, git } = makeKitRepo();
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  const green = () => ({ failures: 0, passed: 1, exit: 0 });
  const addedMidRun = () => {
    writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), suiteRunner('red'));
    git(['add', 'fetchproof/bin/selftest.mjs']);
    return green();
  };
  const breach = suiteBreach(dir, ['fetchproof/lib/core.mjs'], { run: () => gateLib.runSuiteOnCommit(dir, { tmp: tempDir(), runHere: addedMidRun }) });
  assert.equal(breach?.rule, SUITE_RULE, `a red runner staged during the run reached the commit untested: ${JSON.stringify(breach)}`);
  assert.match(breach.detail, /the index changed while the suite ran/);
  // The index left alone, the same green run passes.
  assert.equal(suiteBreach(dir, ['fetchproof/lib/core.mjs'], { run: () => gateLib.runSuiteOnCommit(dir, { tmp: tempDir(), runHere: green }) }), null);
});

// The scratch's `git init` took the machine's default object format (init.defaultObjectFormat,
// GIT_DEFAULT_HASH): a sha256 scratch refuses a sha1 index, and a sha1 scratch a sha256 one.
test('the scratch takes the commit\'s object format, not the machine\'s default', () => {
  const sha1 = makeKitRepo();
  const onSha256Machine = withEnv({ GIT_DEFAULT_HASH: 'sha256' }, () => suiteBreach(sha1.dir, ['fetchproof/lib/core.mjs'], {
    run: () => gateLib.runSuiteOnCommit(sha1.dir, { tmp: tempDir() }),
  }));
  assert.equal(onSha256Machine, null, `a sha1 repository on a machine defaulting to sha256: ${JSON.stringify(onSha256Machine)}`);
  const sha256 = makeKitRepo('', '--object-format=sha256');
  const onSha1Machine = withEnv({ GIT_DEFAULT_HASH: 'sha1' }, () => suiteBreach(sha256.dir, ['fetchproof/lib/core.mjs'], {
    run: () => gateLib.runSuiteOnCommit(sha256.dir, { tmp: tempDir() }),
  }));
  assert.equal(onSha1Machine, null, `a sha256 repository on a machine defaulting to sha1: ${JSON.stringify(onSha1Machine)}`);
});

// `git commit` refuses an unmerged index before its hook runs, and checkout-index skips a conflicted
// path without an error: a gate run by hand on one tested a tree without the conflicted files.
test('an index with unmerged paths is not a tree the suite runs on', () => {
  const { dir, git } = makeKitRepo();
  const blob = git(['hash-object', '-w', 'fetchproof/lib/core.mjs']).trim();
  const conflicted = 'fetchproof/lib/core.mjs';
  const input = [`0 ${'0'.repeat(blob.length)}\t${conflicted}`, ...[1, 2, 3].map((stage) => `100644 ${blob} ${stage}\t${conflicted}`)].join('\n') + '\n';
  const put = spawnSync('git', ['update-index', '--index-info'], { cwd: dir, input, encoding: 'utf8' });
  assert.equal(put.status, 0, put.stderr);
  assert.match(git(['ls-files', '--unmerged']), /core\.mjs/, 'the fixture index has no unmerged path');
  const tmp = tempDir();
  let ran = 0;
  const result = gateLib.runSuiteOnCommit(dir, { tmp, runHere: () => { ran += 1; return { failures: 0, passed: 1 }; } });
  assert.equal(result?.unbuilt, true, `the suite ran on an unmerged index: ${JSON.stringify(result)}`);
  assert.match(result.detail, /unmerged/);
  assert.equal(ran, 0, 'the suite ran');
  assert.deepEqual(fs.readdirSync(tmp), [], 'a scratch was left behind');
});

// `ls-files --stage` lists an intent-to-add entry (`git add -N`) as the empty blob, and `git commit`
// leaves it out: the scratch held an empty file the commit would not - a test that a file exists
// passed on a commit without it, and an empty module imported made a green commit red.
test('an intent-to-add entry is not in the scratch, and a staged empty file is', () => {
  const { dir, git } = makeKitRepo();
  writeText(resolve(dir, 'fetchproof/lib/planned.mjs'), 'export const planned = 1;\n');
  git(['add', '-N', 'fetchproof/lib/planned.mjs']);
  writeText(resolve(dir, 'fetchproof/lib/empty.mjs'), '');
  git(['add', 'fetchproof/lib/empty.mjs']);
  let seen = null;
  const result = gateLib.runSuiteOnCommit(dir, { tmp: tempDir(), runHere: (d) => {
    seen = {
      planned: fs.existsSync(path.join(d, 'fetchproof/lib/planned.mjs')),
      empty: fs.existsSync(path.join(d, 'fetchproof/lib/empty.mjs')),
      staged: spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: d, encoding: 'utf8' }).stdout.trim(),
    };
    return { failures: 0, passed: 1 };
  } });
  assert.equal(result?.failures, 0, JSON.stringify(result));
  assert.equal(seen.planned, false, 'an intent-to-add file the commit leaves out was in the tested tree');
  assert.equal(seen.empty, true, 'a staged empty file was left out');
  assert.equal(seen.staged, 'fetchproof/lib/empty.mjs', 'the scratch does not stage what the commit stages');
});

const TWO_DAYS_AGO = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

// A gate stopped by Ctrl-C or the hook's watchdog never reaches its `finally`, and each scratch it
// leaves is a copy of the checkout. The next run removes those: its own, past a day, nothing else.
// Its own are, too, the two files of a suite run, whose second one, the runner's words, no run removed,
// and the empty folder that is left where a program stood in a scratch, skipped for want of a .git (the
// phase-2 review of the tests and harness, round 8, 2026-12-24, finding 10).
test('a commit scratch a killed gate left a day ago is removed by the next run, and nothing else is', () => {
  const { dir } = makeKitRepo();
  const tmp = tempDir();
  const old = TWO_DAYS_AGO();
  const leave = (name, { repo = true, at = old } = {}) => {
    const p = path.join(tmp, name);
    fs.mkdirSync(path.join(p, repo ? '.git' : 'src'), { recursive: true });
    for (const rel of ['AGENTS.md', 'fetchproof/lib/core.mjs']) writeText(resolve(p, rel), '// stand-in\n');
    fs.utimesSync(p, at, at);
  };
  leave('fetchproof-commit-aB3dE9');
  leave('fetchproof-commit-Fresh1', { at: new Date() });
  leave('fetchproof-commit-NoRepo', { repo: false });
  leave('fetchproof-commit-longer7');
  const file = (name, at = old) => {
    fs.writeFileSync(path.join(tmp, name), 'x\n');
    fs.utimesSync(path.join(tmp, name), at, at);
    return name;
  };
  file('fp-commit-1.txt');
  for (const [name, at] of [['fetchproof-commit-Empty1', old], ['fetchproof-commit-Empty2', new Date()]]) {
    fs.mkdirSync(path.join(tmp, name));
    fs.utimesSync(path.join(tmp, name), at, at);
  }
  // The number of a process that has ended, and this one's.
  const { pid: ended } = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  for (const name of [`fp-suite-${ended}-1.json`, `fp-suite-${ended}-1.json.stderr`]) file(name);
  const stay = [file(`fp-suite-${ended}-2.json.stderr`, new Date()), file(`fp-suite-${process.pid}-1.json.stderr`), file(`fp-suite-${ended}-1.json.txt`), file('fp-suite-notes.json')];
  let scratch = null;
  const result = gateLib.runSuiteOnCommit(dir, { tmp, runHere: (d) => { scratch = d; return { failures: 0, passed: 1 }; } });
  assert.equal(result?.failures, 0, JSON.stringify(result));
  assert.match(path.basename(scratch), /^fetchproof-commit-[A-Za-z0-9]{6}$/, 'the scratch is not named as the sweep knows it');
  assert.deepEqual(fs.readdirSync(tmp).sort(), ['fetchproof-commit-Fresh1', 'fetchproof-commit-NoRepo', 'fetchproof-commit-longer7', 'fetchproof-commit-Empty2', 'fp-commit-1.txt', ...stay].sort());
});

// The phase-2 review of the tests and harness, round 9, 2026-12-24, finding 5: a junction whose target is spelled by the volume is a
// folder to lstat, and one with an old scratch's name was read before it was asked to go: the project it led to was emptied, but
// its .git, by a commit that said nothing. It goes alone; and where its own removal is refused it stays, and what it leads to too.
test('a sweep takes a link that has an old scratch\'s name alone, never what it leads to', () => {
  const tmp = tempDir();
  const project = path.join(tempDir(), 'project');
  for (const rel of ['.git/HEAD', 'notes.md', 'src/a.js']) writeText(resolve(project, rel), 'mine');
  // Where the drive is a volume of its own; on another, and elsewhere, lstat calls the link one, and no sweep looks at it.
  const { root } = path.parse(project);
  const named = process.platform === 'win32' ? String(spawnSync('mountvol.exe', [root, '/L'], { encoding: 'utf8', windowsHide: true }).stdout ?? '').trim() : '';
  const volume = named.includes('Volume{') ? named : '';
  fs.symlinkSync(volume ? volume + project.slice(root.length) : project, path.join(tmp, 'fetchproof-commit-Link01'), 'junction');
  fs.utimesSync(project, TWO_DAYS_AGO(), TWO_DAYS_AGO());
  const whole = () => assert.deepEqual(fs.readdirSync(project).sort(), ['.git', 'notes.md', 'src'], 'the sweep took what the link leads to');
  const { rmdirSync } = fs;
  fs.rmdirSync = (at, ...rest) => {
    if (path.basename(String(at)) === 'fetchproof-commit-Link01') throw Object.assign(new Error('EPERM: refused'), { code: 'EPERM' });
    return rmdirSync(at, ...rest);
  };
  try { gateLib.sweepAbandonedScratches(tmp); } finally { fs.rmdirSync = rmdirSync; }
  whole();
  gateLib.sweepAbandonedScratches(tmp);
  whole();
  assert.deepEqual(fs.readdirSync(tmp), volume ? [] : ['fetchproof-commit-Link01']);
});

// The same finding, its other half: a machine that slept during a run has a scratch of more than a day in use, and the sweep of
// a commit in another checkout emptied it, so the first commit, green, was refused as red. The gate leaves its number in it.
test('the scratch of a gate that still runs is left whole by the sweep of another, however old it is', () => {
  const { dir } = makeKitRepo();
  const tmp = tempDir();
  const listed = (at) => (fs.existsSync(at) ? fs.readdirSync(at, { recursive: true }).map(String).sort() : []);
  let before = null;
  const result = gateLib.runSuiteOnCommit(dir, { tmp, runHere: (scratch) => {
    fs.utimesSync(scratch, TWO_DAYS_AGO(), TWO_DAYS_AGO());
    before = listed(scratch);
    gateLib.sweepAbandonedScratches(tmp);
    return { failures: listed(scratch).length === before.length ? 0 : 1, passed: 1 };
  } });
  assert.ok(before.length > 5, `the scratch held ${before.length} entries, so this proves nothing`);
  assert.equal(result.failures, 0, 'the sweep took from a scratch in use');
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind when its run ended');
});

// And a program that stays behind in a scratch - a test's child, when the run is stopped at its budget - keeps it on Windows.
// The removal took the .git first and left the folder it stands in, which no sweep knew again. It takes the .git last now, a
// sweep leaves the scratch as long as the program is there, and takes it afterwards. Elsewhere all of it goes at once.
test('a commit scratch a program still stands in is taken by a sweep once the program has ended', async () => {
  const { dir } = makeKitRepo();
  const tmp = tempDir();
  const gate = pathToFileURL(path.join(KIT_ROOT, 'lib', 'gate.mjs')).href;
  const ran = spawnSync(process.execPath, ['--input-type=module', '-e', `
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const { runSuiteOnCommit } = await import(${JSON.stringify(gate)});
runSuiteOnCommit(${JSON.stringify(dir)}, { tmp: ${JSON.stringify(tmp)}, runHere: (scratch) => {
  const sub = path.join(scratch, 'fetchproof', 'lib');
  const program = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 50000)'], { cwd: sub, detached: true, stdio: 'ignore', windowsHide: true });
  program.unref();
  // It stands there once Windows will not rename the folder.
  for (let n = 0; process.platform === 'win32' && n < 200; n += 1) {
    try { fs.renameSync(sub, sub); } catch { break; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  console.log(program.pid);
  return { failures: 0, passed: 1 };
} });`], { encoding: 'utf8', windowsHide: true, timeout: 40_000 });
  assert.equal(ran.status, 0, ran.stderr);
  const program = Number(ran.stdout.trim());
  const listed = () => fs.readdirSync(tmp, { recursive: true }).map(String).sort();
  const sweep = () => {
    for (const name of fs.readdirSync(tmp)) fs.utimesSync(path.join(tmp, name), TWO_DAYS_AGO(), TWO_DAYS_AGO());
    gateLib.sweepAbandonedScratches(tmp);
    return listed();
  };
  try {
    const left = listed();
    assert.equal(left.length > 0, process.platform === 'win32', `left in the temp folder: ${left.join(', ')}`);
    // A file nobody holds, as a suite that outlives its gate has them there: it stays with the rest.
    for (const name of fs.readdirSync(tmp)) fs.writeFileSync(path.join(tmp, name, 'AGENTS.md'), '// stand-in\n');
    const whole = listed();
    assert.deepEqual(sweep(), whole, 'a scratch a program stands in was swept');
  } finally {
    process.kill(program);
  }
  for (let n = 0; n < 100 && listed().length; n += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    sweep();
  }
  assert.deepEqual(listed(), [], 'what the program had held was never swept');
});

// "git checkout-index failed" alone does not say whether a path was too long, the disk full or an
// object missing; git's own first line does.
test('a scratch that cannot be built says what git said', () => {
  const { dir, git } = makeKitRepo();
  const head = git(['rev-parse', 'HEAD']).trim();
  // An entry whose object is in no store: the checkout cannot write it.
  git(['update-index', '--add', '--cacheinfo', `100644,${'d'.repeat(head.length)},fetchproof/lib/missing.mjs`]);
  const tmp = tempDir();
  const breach = suiteBreach(dir, ['fetchproof/lib/core.mjs'], { run: () => gateLib.runSuiteOnCommit(dir, { tmp }) });
  assert.equal(breach?.rule, SUITE_RULE, JSON.stringify(breach));
  assert.match(breach.detail, /git checkout-index failed \([^)]*missing\.mjs/, `git's words are not in the detail: ${breach.detail}`);
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind');
});

// Found 2026-10-19 (the review of PR #430): a blobless clone with a sparse checkout - the monorepo
// layout #309 brought the kit into - never fetched the blobs outside its cone. The scratch, built
// with `update-index --index-info`, dropped their skip-worktree bits, so `checkout-index --all`
// asked for every one of them, and every kit commit there was blocked. The scratch keeps the bits.
test('a sparse checkout of a partial clone builds the scratch without the blobs it never fetched', () => {
  const { dir, git } = makeKitRepo('kit');
  writeText(resolve(dir, 'other/big.txt'), 'outside the cone\n'.repeat(64));
  git(['add', 'other/big.txt']);
  git(fixtureCommitArgs('outside the cone'));
  git(['config', 'uploadpack.allowFilter', 'true']);
  const clone = path.join(tempDir(), 'clone');
  git(['clone', '-q', '--filter=blob:none', '--sparse', pathToFileURL(dir).href, clone]);
  const inClone = (args) => {
    const r = spawnSync('git', args, { cwd: clone, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  inClone(['sparse-checkout', 'set', 'kit']);
  writeText(resolve(clone, 'kit/fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  inClone(['add', 'kit/fetchproof/lib/core.mjs']);
  // The fixture is what it claims: the index skips the file outside the cone, and its blob is absent.
  assert.match(inClone(['ls-files', '-t', '--', 'other/big.txt']), /^S other\/big\.txt/, 'the clone is not sparse');
  assert.match(inClone(['rev-list', '--objects', '--missing=print', 'HEAD']), /^\?[0-9a-f]+/m, 'the clone holds every blob: it is not partial');
  const tmp = tempDir();
  let seen = null;
  const result = gateLib.runSuiteOnCommit(path.join(clone, 'kit'), { top: clone, tmp, runHere: (d) => {
    const top = path.dirname(d);
    seen = {
      kit: readText(path.join(d, 'fetchproof', 'lib', 'core.mjs')),
      outside: fs.existsSync(path.join(top, 'other', 'big.txt')),
      status: spawnSync('git', ['status', '--porcelain', '--', 'other'], { cwd: top, encoding: 'utf8' }).stdout,
    };
    return { failures: 0, passed: 1 };
  } });
  assert.equal(result?.unbuilt, undefined, `the scratch of a sparse partial clone was not built: ${JSON.stringify(result)}`);
  assert.equal(result?.failures, 0, JSON.stringify(result));
  assert.match(seen.kit, /edited/, 'the scratch does not hold the staged kit change');
  assert.equal(seen.outside, false, 'a file the sparse checkout leaves out was written');
  assert.equal(seen.status, '', 'the scratch\'s git status reads the file outside the cone as changed: its skip-worktree bit was dropped');
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind');
});

// Found 2026-10-19 (check (c) of the review fixes, F3): the skip-worktree bit has a second writer,
// the user - `git update-index --skip-worktree <file>` keeps local edits out of `git status` in a
// full clone. The scratch marked those entries too, so `checkout-index --all` left out files the
// commit holds and the disk shows, and a test that read one failed the suite: a false block. Only
// an entry absent from the working tree - a sparse checkout's - stays skipped; a name git lists as
// UTF-8 bytes (the Cyrillic one) is looked up on disk as those bytes, not as latin1.
test('a file hidden with update-index --skip-worktree and present on disk is in the scratch, as committed', () => {
  const { dir, git } = makeKitRepo();
  const hidden = ['fetchproof/README.md', 'docs/заметка.md'];
  for (const rel of hidden) writeText(resolve(dir, rel), 'committed\n');
  git(['add', ...hidden]);
  git(fixtureCommitArgs('two files to hide'));
  git(['update-index', '--skip-worktree', ...hidden]);
  for (const rel of hidden) writeText(resolve(dir, rel), 'a local edit git status does not show\n');
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  // The fixture is what it claims: both entries are tagged S, and both files are on disk.
  const tags = git(['-c', 'core.quotePath=false', 'ls-files', '-t', '--', ...hidden]).split('\n').filter(Boolean).sort();
  assert.deepEqual(tags, hidden.map((rel) => `S ${rel}`).sort(), 'the files are not skip-worktree in the index');
  assert.equal(git(['status', '--porcelain']), 'M  fetchproof/lib/core.mjs\n', 'the local edits are not hidden from git status');
  const tmp = tempDir();
  let seen = null;
  const result = gateLib.runSuiteOnCommit(dir, { tmp, runHere: (d) => {
    const inScratch = (args) => spawnSync('git', args, { cwd: d, encoding: 'utf8' }).stdout.trim();
    seen = {
      files: hidden.map((rel) => (fs.existsSync(path.join(d, rel)) ? fs.readFileSync(path.join(d, rel), 'utf8') : null)),
      staged: inScratch(['diff', '--cached', '--name-only']),
      unstaged: inScratch(['diff', '--name-only']),
    };
    return { failures: 0, passed: 1 };
  } });
  assert.equal(result?.unbuilt, undefined, `the scratch was not built: ${JSON.stringify(result)}`);
  assert.equal(result?.failures, 0, JSON.stringify(result));
  assert.deepEqual(seen.files.map((text) => text?.replace(/\r\n/g, '\n') ?? null), ['committed\n', 'committed\n'],
    'a file the commit holds and the disk shows was left out of the scratch, or its hidden local edit was put in');
  assert.equal(seen.staged, 'fetchproof/lib/core.mjs', 'the scratch does not stage what the commit stages');
  assert.equal(seen.unstaged, '', 'the scratch\'s files differ from the index it was built from');
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind');
});

// Found 2026-10-19 (the review of PR #430): checkout-index in the scratch runs the smudge filters the
// machine's config defines (git-lfs: filter.lfs.required=true in Git for Windows' system config),
// and git-lfs, for an object the clone does not hold, made a network request from the commit hook,
// failed, and blocked - quoting its progress line as git's words. The scratch now leaves LFS
// pointers in place (GIT_LFS_SKIP_SMUDGE=1, git-lfs's own switch), and quotes git's error line.
// git-lfs is not needed here (ADR-0108: an unsupported test blocks CI): a stand-in filter, defined in
// the machine's config the way git-lfs is, honours the switch as git-lfs documents it and otherwise
// fails like a download that cannot connect. What this proves: the scratch build hands the switch to
// the filters it runs, and a filter that still fails is named by git's own line. What it does not:
// that git-lfs honours the switch (checked by hand with git-lfs 3.7.1; see the commit report).
test('the scratch leaves LFS pointers unsmudged, and a smudge filter that fails is named by git\'s error line', () => {
  const { dir, git } = makeKitRepo();
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'5'.repeat(64)}\nsize 2048\n`;
  writeText(resolve(dir, '.gitattributes'), '*.bin filter=rkfake\n');
  writeText(resolve(dir, 'assets.bin'), pointer);
  git(['add', '.gitattributes', 'assets.bin']);
  git(fixtureCommitArgs('an LFS pointer'));
  writeText(resolve(dir, 'fetchproof/lib/core.mjs'), '// stand-in, edited\n');
  git(['add', 'fetchproof/lib/core.mjs']);
  const bin = tempDir();
  const log = path.join(bin, 'smudge.log');
  const script = path.join(bin, 'smudge.mjs');
  writeText(script, [
    "import fs from 'node:fs';",
    'const input = fs.readFileSync(0);',
    "const skip = process.env.GIT_LFS_SKIP_SMUDGE === '1' && process.argv[2] !== 'broken';",
    `fs.appendFileSync(${JSON.stringify(log)}, skip ? 'pointer\\n' : 'download\\n');`,
    "if (!skip) { process.stderr.write('Downloading assets.bin (2.0 KB)\\n'); process.exit(1); }",
    'process.stdout.write(input);',
    '',
  ].join('\n'));
  const slash = (p) => p.split(path.sep).join('/');
  // The machine's config, as GIT_CONFIG_COUNT gives it to every git the scratch build runs.
  const machine = (...args) => ({
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'filter.rkfake.smudge', GIT_CONFIG_VALUE_0: [process.execPath, script, ...args].map((word) => `"${slash(word)}"`).join(' '),
    GIT_CONFIG_KEY_1: 'filter.rkfake.required', GIT_CONFIG_VALUE_1: 'true',
  });
  const defined = spawnSync('git', ['config', '--get', 'filter.rkfake.smudge'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...machine() } });
  assert.equal(defined.stdout.trim(), machine().GIT_CONFIG_VALUE_0, 'this git does not read config from GIT_CONFIG_COUNT, so the stand-in filter is not defined');
  let seen = null;
  const tmp = tempDir();
  const result = withEnv(machine(), () => gateLib.runSuiteOnCommit(dir, { tmp, runHere: (d) => {
    seen = readText(path.join(d, 'assets.bin'));
    return { failures: 0, passed: 1 };
  } }));
  assert.equal(result?.unbuilt, undefined, `the scratch ran the LFS download, and was not built: ${JSON.stringify(result)}`);
  assert.match(String(seen), /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/, 'the pointer is not in the scratch as it is in the index');
  assert.equal(readText(log), 'pointer\n', 'the smudge filter was not run, or was not asked to leave the pointer');
  // A filter that fails anyway: its progress line is not git's words.
  const broken = withEnv(machine('broken'), () => suiteBreach(dir, ['fetchproof/lib/core.mjs'], { run: () => gateLib.runSuiteOnCommit(dir, { tmp }) }));
  assert.equal(broken?.rule, SUITE_RULE, JSON.stringify(broken));
  assert.match(broken.detail, /git checkout-index failed \((?:fatal|error): [^)]*rkfake/, `git's own line is not the one quoted: ${broken.detail}`);
  assert.doesNotMatch(broken.detail, /Downloading/, `a progress line was quoted as git's words: ${broken.detail}`);
  assert.deepEqual(fs.readdirSync(tmp), [], 'the scratch was left behind');
});

test('the suite rule stops a suite that does not finish, and says so', () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  // A runner that hangs: it never writes the result file, and leaves a mark only if it lives to the
  // end of its 30 s. The mark, not the clock, says whether it was stopped: a 15 s bound on the whole
  // call was one a loaded host could cross (independent audit 2026-11-04, FP-042 (C-6)).
  const outlived = path.join(tempDir('fp-hung-'), 'outlived');
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `import fs from 'node:fs';\nsetTimeout(() => fs.writeFileSync(${JSON.stringify(outlived)}, 'x'), 30_000);\n`);
  const breach = suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: () => runSuiteHere(dir, { timeout: 1000 }) });
  assert.equal(fs.existsSync(outlived), false, 'the hung runner was not stopped: it lived to the end of its 30 s');
  assert.equal(breach?.rule, SUITE_RULE, JSON.stringify(breach));
  assert.match(breach.detail, /did not finish within 1 s/);
});

// Found 2026-10-05 on the operator's Windows PC (ADR-0142): the whole suite ran green in 1825 s -
// `1599 passed, 0 failed, 7 unsupported in 1824.6s` - and the 20-minute budget stopped it and
// blocked every commit touching fetchproof/ on that green tree. The only way through was
// --no-verify. A budget is a backstop for a hang; one below an honest run on a supported host is
// a gate that teaches the override.
//
// The number written here was compared with the budget and with nothing that grows, so with twice the tests three green commits on
// that PC took longer than the whole budget, and this test passed (the phase-2 review of the tests and harness, round 9,
// 2026-12-24, finding 10). The run's own count stands beside its seconds now: once the kit README's is more than half again above
// it, the run is no measure any more. A run beside other work counts too: it is how that PC commits, and a budget that is too long
// only tells of a hang later.
//
// The pages give the same run, in minutes rounded up to five: they said 45 to 90 when a commit had taken 112 (the phase-2 review of
// the pages, the skills and the tests, 2026-12-27, finding 19).
const SLOWEST_MEASURED_SUITE = { seconds: 6737, tests: 3435 };   // the operator's PC, the hook of 2026-12-25
test('the default suite budget is at least twice the slowest run measured on a supported host, that run is of about this suite, and the pages give it', () => {
  const { seconds, tests } = SLOWEST_MEASURED_SUITE;
  assert.ok(SUITE_TIMEOUT_MS >= 2 * seconds * 1000,
    `a ${SUITE_TIMEOUT_MS / 1000} s budget blocks a green suite that took ${seconds} s on the operator's PC`);
  const now = Number(/^(\d+) tests, offline/m.exec(readText(path.join(KIT_ROOT, 'README.md')))?.[1]);
  assert.ok(now <= 1.5 * tests, `fetchproof/README.md says ${now} tests, more than half again the ${tests} of the run the suite's budget goes by. `
    + 'Time a green run on a supported host and write its seconds and its count here; if twice its seconds is more than SUITE_TIMEOUT_MS in lib/gate.mjs, raise that, and GATE_TIMEOUT in githooks/pre-commit with it (ADR-0142)');
  const upTo = `45 to ${Math.ceil(seconds / 300) * 5} minutes`;
  for (const page of ['AGENTS.md', 'CONTRIBUTING.md']) {
    assert.ok(readText(path.join(KIT_ROOT, '..', page)).replace(/\s+/g, ' ').includes(upTo), `${page} does not say that the suite takes a Windows PC ${upTo}`);
  }
});

// The same day: FETCHPROOF_GATE_TIMEOUT reached the hook's watchdog and not the suite's budget,
// so an operator who raised it to fit a slow suite was still stopped at the node side's 1200 s.
// One setting now governs both layers: the suite gets the watchdog less the rest of the gate's
// allowance (the hook's own 120 s default), and never more than half of a short one, so the gate
// - not the watchdog, whose kill is decided by posture - always reports first.
test('the operator\'s FETCHPROOF_GATE_TIMEOUT sets the suite\'s budget, less the rest of the gate\'s allowance', () => {
  const { suiteBudgetMs, GATE_REST_S } = gateLib;
  assert.equal(typeof suiteBudgetMs, 'function', 'the suite\'s budget does not follow the operator\'s gate timeout');
  assert.equal(GATE_REST_S, 120, 'the rest of the gate\'s allowance is the hook\'s default watchdog');
  const budget = (value) => suiteBudgetMs(value === undefined ? {} : { FETCHPROOF_GATE_TIMEOUT: value });
  assert.equal(budget(undefined), SUITE_TIMEOUT_MS, 'unset: the default budget');
  assert.equal(budget(''), SUITE_TIMEOUT_MS, 'empty is unset, as the hook\'s ${VAR:-} reads it');
  assert.equal(budget('7200'), (7200 - GATE_REST_S) * 1000);
  // The one grammar both layers read (gateTimeoutSeconds, and the hook's gate_timeout_readable):
  // seconds, an optional fraction, an optional s, m, h or d, at most nine digits before the point.
  assert.equal(budget('3600s'), (3600 - GATE_REST_S) * 1000);
  assert.equal(budget('90m'), (5400 - GATE_REST_S) * 1000);
  assert.equal(budget('2h'), (7200 - GATE_REST_S) * 1000);
  assert.equal(budget('1.5h'), (5400 - GATE_REST_S) * 1000);
  assert.equal(budget('1d'), (86400 - GATE_REST_S) * 1000);
  // 0 disables timeout(1)'s watchdog. With no watchdog to stay under, the budget stays the one
  // backstop for a hang: a runner blocked in a synchronous child would otherwise hold the commit.
  assert.equal(budget('0'), SUITE_TIMEOUT_MS);
  assert.equal(budget('0m'), SUITE_TIMEOUT_MS);
  // A watchdog shorter than twice the allowance: the suite gets half of it, still inside it.
  assert.equal(budget('200'), 100_000);
  assert.equal(budget('40'), 20_000);
  assert.equal(budget('239'), 119_500);
  assert.equal(budget('240'), 120_000);
  // Outside the grammar, the default - and the hook, held to the same table in hook.test.mjs, uses
  // its own: timeout(1) takes a sign, an exponent and hex, and a short watchdog this side could not
  // read had fired before the gate's budget (review of ADR-0142, 2026-10-05).
  for (const bad of ['soon', '-5', '10x', 'm', '1 h', ' 7200 ', '+40', '40.', '4e1', '0x28', '40\r', '-0', '.',
    '1234567890', '99999999999999999999', '106751991167300d', '9'.repeat(400)]) {
    assert.equal(budget(bad), SUITE_TIMEOUT_MS, JSON.stringify(bad));
  }
  // A positive watchdog never reads as no bound, and none outruns a timer.
  assert.equal(budget('0.0001'), 1);
  assert.equal(budget('999999999'), 2 ** 31 - 1, 'past a timer\'s reach, the longest timer');
  assert.equal(budget('999999999d'), 2 ** 31 - 1);
  assert.equal(budget('999999999.5'), 2 ** 31 - 1);
});

// Found 2026-10-05 reviewing ADR-0142: spawnSync stops a runner with SIGTERM, and the runner's harness
// listens for SIGTERM to remove its scratch. A listener runs only when the event loop turns, so on
// POSIX a runner blocked synchronously outlived its budget, the hook's watchdog killed the gate, and
// the posture decided. Windows terminates the process whatever the signal: red on POSIX only.
test('a runner blocked synchronously, and listening for SIGTERM, is still stopped at its budget', () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  // Its mark is made only past the end of its 15 s block, where a SIGTERM's listener would first run.
  const outlived = path.join(tempDir('fp-blocked-'), 'outlived');
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), [
    "import fs from 'node:fs';",
    "process.once('SIGTERM', () => process.exit(143));",
    'const end = Date.now() + 15_000;',
    'while (Date.now() < end) { /* blocked: no listener runs until this returns */ }',
    `fs.writeFileSync(${JSON.stringify(outlived)}, 'x');`,
    '',
  ].join('\n'));
  const breach = suiteBreach(dir, ['fetchproof/lib/x.mjs'], { run: () => runSuiteHere(dir, { timeout: 1000 }) });
  assert.equal(fs.existsSync(outlived), false, 'the runner outlived its 1 s budget: it ran to the end of its block');
  assert.equal(breach?.rule, SUITE_RULE, JSON.stringify(breach));
  assert.match(breach.detail, /did not finish within 1 s/);
});

test('a hung suite is stopped at the budget the operator\'s gate timeout leaves it, and the block names that setting', () => {
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  // A runner that never reports: it outlives the budget, then exits with no result file - and marks
  // the end of its 10 s, which a runner stopped at the budget never reaches.
  const outlived = path.join(tempDir('fp-unreported-'), 'outlived');
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `import fs from 'node:fs';\nsetTimeout(() => fs.writeFileSync(${JSON.stringify(outlived)}, 'x'), 10_000);\n`);
  const saved = process.env.FETCHPROOF_GATE_TIMEOUT;
  process.env.FETCHPROOF_GATE_TIMEOUT = '2';
  let breach;
  try {
    breach = suiteBreach(dir, ['fetchproof/lib/x.mjs']);
  } finally {
    if (saved === undefined) delete process.env.FETCHPROOF_GATE_TIMEOUT; else process.env.FETCHPROOF_GATE_TIMEOUT = saved;
  }
  assert.equal(breach?.rule, SUITE_RULE, JSON.stringify(breach));
  assert.match(breach.detail, /did not finish within 1 s/, 'the suite ran past the budget the operator\'s 2 s watchdog leaves it');
  assert.equal(fs.existsSync(outlived), false, 'the runner was not stopped at the budget: it lived to the end of its 10 s');
  // The remedy on a slow host is the setting, not only the override, with the default's margin.
  assert.match(breach.fix, /FETCHPROOF_GATE_TIMEOUT to twice that plus 120/);
});

test('bin/gate.mjs says the suite is about to run, and names the suite rule when it blocks', () => {
  requireGit();
  const dir = makePassingProject();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `
import fs from 'node:fs';
fs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, JSON.stringify({ passed: 7, failures: 2, unsupported: 0, exit: 1 }));
process.exit(1);
`);
  // --staged is repeatable, one path each; it does not split a list.
  const gate = (...staged) => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--gate', 'commit', ...staged.flatMap((p) => ['--staged', p])],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_GATE: '' } });
  const blocked = gate('fetchproof/lib/x.mjs', 'docs/ARCHITECTURE.md');
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(blocked.stderr, /so the suite runs before the commit is allowed \(ADR-0120\)/, 'nothing said before the silence');
  assert.match(blocked.stderr, /BLOCKED - the suite is red: 2 failed, 7 passed/);
  assert.match(blocked.stderr, /This is the suite rule/);
  assert.doesNotMatch(blocked.stderr, /Phase 1 is not done/);
  // Green, with tests this host could not run: allowed, and said, as they are waived here and nothing had named them (Fable's
  // review, 2026-12-24, F-61; ADR-0120, amended).
  const unrun = (count) => writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), `
import fs from 'node:fs';
fs.writeFileSync(process.env.FETCHPROOF_RESULT_FILE, JSON.stringify({ passed: 7, failures: 0, unsupported: ${count}, exit: 0 }));
`);
  for (const [count, args, line] of [[40, [], '40 tests of the suite could not run on this host and were not checked here - CI runs them (ADR-0108)'],
    [1, [], '1 test of the suite could not run on this host and was not checked here - CI runs them (ADR-0108)'], [40, ['--quiet'], null], [0, [], null]]) {
    unrun(count);
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--gate', 'commit', ...args, '--staged', 'fetchproof/lib/x.mjs', '--staged', 'docs/ARCHITECTURE.md'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_GATE: '' } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const said = r.stderr.split('\n').filter((text) => text.includes('could not run'));
    assert.deepEqual(said, line === null ? [] : [`research gate: ${line}`], `${count} ${args}`);
  }
  const docs = gate('docs/ARCHITECTURE.md', 'CHANGELOG.md');
  assert.equal(docs.status, 0, docs.stdout + docs.stderr);
  assert.doesNotMatch(docs.stderr, /suite runs before/, 'a docs-only commit announced a suite it does not owe');
  // A commit the map rule refuses never pays for the suite, and is not told it is running.
  const map = gate('fetchproof/lib/x.mjs', 'src/app.js');
  assert.equal(map.status, 1);
  assert.match(map.stderr, /architecture-map rule/);
  assert.doesNotMatch(map.stderr, /suite runs before/, 'announced a suite the map rule pre-empted');
});

// Found 2026-09-27 committing product code in a project whose preflight PASSes: the block said
// "Phase 1 is not done until preflight prints PASS" - false, it passed - and its fix,
// "git add docs/ARCHITECTURE.md", stages nothing while the map is unchanged, so following it
// exactly left the commit blocked.
test('a map-rule block on a passing gate says what is owed, and its fix works as written', () => {
  const dir = makePassingProject();
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--staged', 'src/app.js'], { cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_GATE: '' } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stderr, /Phase 1 is not done/, `the gate passes, and the block says it does not:\n${r.stderr}`);
  assert.match(r.stderr, /research gate passes/i, r.stderr);
  const [, fix] = r.stderr.match(/Fix: ([^\n]+)/) ?? [];
  assert.match(fix ?? '', /update docs\/ARCHITECTURE\.md/i, `"git add" alone stages nothing while the map is unchanged: ${fix}`);
});

// The edit-time hook, fed the payload the runtime sends. Found 2026-09-27: while phase 1 was open
// it asked "the build is not ready" before EVERY edit - research/MAP.md and DISCOVERY.md
// included, which are the phase-1 work AGENTS.md tells the agent to do. The commit gate lets
// research/ and the project's scaffolding through (ADR-0048); the edit gate did not look at the
// path at all.
function editGate(dir, toolInput, cwd = dir, config = path.join(tempDir(), 'absent.json'), extraEnv = {}) {
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd, tool_input: toolInput }),
    encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config, ...extraEnv },
  });
  return editGateAnswer(r);
}

// Found 2026-09-29 (Arena break test): a payload that is valid JSON but not an object (`null`,
// a number, an array), or one whose cwd is not a string, crashed the hook with a raw stack and
// exit 1 - on every Edit - where an unparsable payload is allowed with a note.
test('the edit gate answers a non-object payload or a non-string cwd instead of crashing', () => {
  const dir = makeProject();
  const payloads = ['null', '5', '[]', '"x"',
    JSON.stringify({ tool_name: 'Write', cwd: 5, tool_input: { file_path: 'src/app.js' } }),
    JSON.stringify({ tool_name: 'Write', cwd: { a: 1 }, project_dir: 7, tool_input: { file_path: 'src/app.js' } })];
  for (const input of payloads) {
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input, cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') },
    });
    assert.equal(r.status, 0, `payload ${input} exited ${r.status}:\n${r.stderr.slice(0, 300)}`);
    const out = editGateAnswer(r);
    assert.ok(['none', 'ask', 'deny'].includes(out.permissionDecision), `payload ${input}: ${r.stdout}`);
  }
});

// Independent audit 2026-11-04, FP-006 (A-7, F-4): a payload the hook could not read was allowed
// whatever the machine's posture, `failOpen: false` included, which the commit gate honours
// (ADR-0020). A fail-closed machine now answers it in the configured mode, wherever it runs:
// with no payload the hook cannot tell which file is edited, and research/raw/ and GATE_OFF are
// denied even on a passing gate. A fail-open machine keeps the old answer.
test('the edit gate honours failOpen: false on a payload it cannot read', () => {
  const failing = makeProject();
  const passing = makePassingProject();
  const outside = tempDir();
  const run = (cwd, settings) => {
    const config = path.join(tempDir(), 'fp.json');
    fs.writeFileSync(config, JSON.stringify(settings));
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: '{"tool_input":{"content": not-a-key-fake}}', cwd, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const denied = run(failing, { failOpen: false, editGate: { mode: 'hard-block' } });
  assert.equal(denied.permissionDecision, 'deny', denied.permissionDecisionReason);
  // By the place of the fault: the parser's message quoted the edit's own text (Fable's review, 2026-12-24, F-80).
  assert.match(denied.permissionDecisionReason, /could not read this call's payload \(it stops being JSON at line 1, column 27\)/, 'the reason says the payload was not read');
  assert.match(denied.permissionDecisionReason, /failOpen: false/, 'and names the posture that decided');
  assert.equal(run(failing, { failOpen: false }).permissionDecision, 'ask', 'the default mode asks');
  assert.equal(run(failing, { failOpen: false, editGate: { mode: 'off' } }).permissionDecision, 'none', 'mode off is off');
  assert.equal(run(passing, { failOpen: false }).permissionDecision, 'ask', 'a passing gate still denies research/raw/ edits, which an unread call may be');
  assert.equal(run(outside, { failOpen: false }).permissionDecision, 'ask', 'the file may be in a gated project elsewhere');
  assert.equal(run(failing, { failOpen: true }).permissionDecision, 'none', 'a fail-open machine keeps the old answer');
  assert.equal(run(outside, { failOpen: true }).permissionDecision, 'none');
});

// The phase-2 review of the gates and hooks (2026-11-10), F8: a payload that parses but is not an object - null,
// an array, a string, a number - was turned into {} and judged by the cwd: in an ungated folder "not a gated
// project", allowed on a fail-closed machine under hard-block too. The test above is the rule d76e696 set for a
// payload that does not parse: with no payload the hook cannot tell which file the call edits, and research/raw/
// and GATE_OFF are denied whatever the verdict. A payload that is not an object goes to the posture the same way.
test('the edit gate sends a payload that parses but is not an object to the posture, as one that does not parse', () => {
  const outside = tempDir();
  const run = (input, settings) => {
    const config = path.join(tempDir(), 'fp.json');
    if (settings) writeJson(config, settings);
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input, cwd: outside, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  for (const input of ['null', '[]']) {
    const asked = run(input, { failOpen: false });
    assert.equal(asked.permissionDecision, 'ask', `${input}: ${asked.permissionDecisionReason}`);
    assert.ok(asked.permissionDecisionReason.includes('could not read this call\'s payload'), `${input}: ${asked.permissionDecisionReason}`);
    assert.ok(asked.permissionDecisionReason.includes('failOpen: false'), `${input}: ${asked.permissionDecisionReason}`);
    assert.equal(run(input, { failOpen: false, editGate: { mode: 'hard-block' } }).permissionDecision, 'deny', input);
    const open = run(input, null);
    assert.equal(open.permissionDecision, 'none', `${input}: a fail-open machine keeps its answer - ${open.permissionDecisionReason}`);
    assert.ok(open.permissionDecisionReason.includes('unparsed payload'), `${input}: ${open.permissionDecisionReason}`);
  }
  for (const input of ['"x"', '5']) assert.equal(run(input, { failOpen: false }).permissionDecision, 'ask', input);
});

// The same finding's other half: a call of a tool the kit registers the hook for - Edit, Write, MultiEdit,
// NotebookEdit - whose payload names neither file_path nor notebook_path was judged by the cwd alone, and an
// ungated cwd allowed it on a fail-closed machine. It is still judged by the cwd (ADR-0182: a failing project there
// asks, on a fail-open machine too), and what that allows is the posture's: the hook cannot tell which file it edits.
test('a file tool\'s call that names no file is judged by the cwd, and what that allows is the posture\'s', () => {
  const outside = tempDir();
  const failing = makeProject();
  const run = (cwd, tool, settings, toolInput = { path: path.join(cwd, 'research', 'raw', 'typed.md') }) => {
    const config = path.join(tempDir(), 'fp.json');
    if (settings) writeJson(config, settings);
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, cwd, tool_input: toolInput }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  // Every tool the installer registers the hook for: the hook's list is held to the matcher.
  for (const tool of MATCHER.split('|')) {
    const asked = run(outside, tool, { failOpen: false });
    assert.equal(asked.permissionDecision, 'ask', `${tool}: ${asked.permissionDecisionReason}`);
    assert.ok(asked.permissionDecisionReason.includes('names no file'), `${tool}: ${asked.permissionDecisionReason}`);
  }
  assert.equal(run(outside, 'Write', { failOpen: false, editGate: { mode: 'hard-block' } }).permissionDecision, 'deny');
  assert.equal(run(outside, 'Write', { failOpen: false, editGate: { mode: 'off' } }).permissionDecision, 'none', 'mode off is off');
  const open = run(outside, 'Write', null);
  assert.equal(open.permissionDecision, 'none', `a fail-open machine allows it, with a note: ${open.permissionDecisionReason}`);
  assert.ok(open.permissionDecisionReason.includes('names no file'), open.permissionDecisionReason);
  // What the cwd's project does not allow stands, on a fail-open machine too.
  const asked = run(failing, 'Write', null, {});
  assert.equal(asked.permissionDecision, 'ask', asked.permissionDecisionReason);
  assert.ok(asked.permissionDecisionReason.includes('the build is not ready'), asked.permissionDecisionReason);
  // A tool the kit does not register the hook for names no file of its own, and is judged by the cwd as before.
  assert.equal(run(outside, 'Bash', { failOpen: false }, { command: 'ls' }).permissionDecision, 'none');
});

// The phase-2 review of the gates and hooks, round 2 (2026-11-13), R2: a payload that names no tool - tool_name absent,
// null or under another key, as an upstream rename of the payload's keys or an empty stdin leaves it - was "another
// tool's call" to the hook and judged by the cwd alone: "allow - not a gated project" in an ungated folder under
// hard-block on a fail-closed machine, for a Write that the same call under Claude Code's keys is denied. It cannot
// say that it edits no file, so it is answered as a call of a file tool that names no file is.
test('a payload that names no tool and no file goes to the posture, as a file tool call that names no file does', () => {
  const outside = tempDir();
  const failing = makeProject();
  const passing = makePassingProject();
  const run = (cwd, input, settings) => {
    const config = path.join(tempDir(), 'fp.json');
    if (settings) writeJson(config, settings);
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input, cwd, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const typed = path.join(outside, 'research', 'raw', 'typed.md');
  const payloads = [
    ['an empty object', '{}'],
    ['an empty stdin', ''],
    ['a tool_name of null', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: null, cwd: outside, tool_input: {} })],
    ['the keys renamed', JSON.stringify({ hookEventName: 'PreToolUse', toolName: 'Write', cwd: outside, toolInput: { file_path: typed } })],
  ];
  for (const [name, input] of payloads) {
    const asked = run(outside, input, { failOpen: false });
    assert.equal(asked.permissionDecision, 'ask', `${name}: ${asked.permissionDecisionReason}`);
    assert.ok(asked.permissionDecisionReason.includes('names no tool and no file'), `${name}: ${asked.permissionDecisionReason}`);
    assert.ok(asked.permissionDecisionReason.includes('failOpen: false'), `${name}: ${asked.permissionDecisionReason}`);
    const denied = run(outside, input, { failOpen: false, editGate: { mode: 'hard-block' } });
    assert.equal(denied.permissionDecision, 'deny', `${name}, hard-block: ${denied.permissionDecisionReason}`);
    const open = run(outside, input, null);
    assert.equal(open.permissionDecision, 'none', `${name}: a fail-open machine allows it, with a note - ${open.permissionDecisionReason}`);
    assert.ok(open.permissionDecisionReason.includes('names no tool and no file'), `${name}: ${open.permissionDecisionReason}`);
  }
  // A passing gated cwd does not let it through: research/raw/ and GATE_OFF are denied whatever the verdict.
  assert.equal(run(passing, '{}', { failOpen: false }).permissionDecision, 'ask', 'a passing cwd allowed a call it cannot place');
  // What the cwd's project does not allow stands, on a fail-open machine too.
  const blocked = run(failing, '{}', null);
  assert.equal(blocked.permissionDecision, 'ask', blocked.permissionDecisionReason);
  assert.ok(blocked.permissionDecisionReason.includes('the build is not ready'), blocked.permissionDecisionReason);
});

// The same audit finding's second branch: an error inside the verdict was allowed whatever the
// posture. No input is known to reach it, so the hook's text is checked: the catch asks the
// posture before it allows, and a fail-closed machine answers in the configured mode.
test('the edit gate asks the posture before it allows an internal error', () => {
  const hook = readText(path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs'));
  const catchAt = hook.indexOf('} catch (err) {', hook.indexOf('evaluate(root, { gate: '));
  assert.ok(catchAt > 0, 'the catch around the verdict is where it was');
  const branch = hook.slice(catchAt, hook.indexOf('\n}', catchAt) + 2);
  const asks = branch.indexOf('if (failOpen())');
  assert.ok(asks > 0 && asks < branch.indexOf('noObjection()'), `the branch allows before it asks the posture:\n${branch}`);
  assert.ok(branch.indexOf('failClosed(') > branch.indexOf('noObjection()'), `a fail-closed machine falls through to failClosed:\n${branch}`);
  assert.match(hook, /const failClosed = /, 'one helper answers both branches');
});

/**
 * A preload under which access(2) and stat(2) fail with EACCES inside `folder`, in the child's
 * own process: the hooks run as children, so `withFailingCalls` cannot reach them.
 */
function unreadablePreload(folder) {
  const file = path.join(tempDir('fp-unreadable-'), 'unreadable.mjs');
  writeText(file, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    `const inside = ${JSON.stringify(`${path.resolve(folder)}${path.sep}`)};`,
    "for (const name of ['accessSync', 'statSync']) {",
    '  const real = fs[name];',
    '  fs[name] = function unreadable(target, ...rest) {',
    "    if (path.resolve(String(target)).startsWith(inside)) throw Object.assign(new Error(`EACCES: permission denied, ${name} '${target}'`), { code: 'EACCES' });",
    '    return real.call(this, target, ...rest);',
    '  };',
    '}',
    '',
  ].join('\n'));
  return pathToFileURL(file).href;
}

// Independent audit 2026-11-04, FP-033 (A-9), at edit time: the edit gate asked isGated of the
// file's project, read a research/ it could not search as no marker, and answered "not a gated
// project" whatever the posture. It cannot tell, so the posture decides, as for every call it
// cannot judge (ADR-0214).
test('the edit gate sends a project whose gate markers it cannot look at to the posture', () => {
  const dir = makeProject();
  const preload = unreadablePreload(path.join(dir, 'research'));
  const run = (settings) => {
    const config = path.join(tempDir(), 'fp.json');
    if (settings) fs.writeFileSync(config, JSON.stringify(settings));
    const r = spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: dir, tool_input: { file_path: path.join(dir, 'src', 'app.js'), content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const open = run(null);
  assert.equal(open.permissionDecision, 'none', 'a fail-open machine allows, with a note, a call it cannot judge');
  assert.match(open.permissionDecisionReason, /could not tell whether .+ is a gated project \(research\/DISCOVERY\.md: EACCES/,
    `the reason does not say why the call was not judged: ${open.permissionDecisionReason}`);
  const asked = run({ failOpen: false });
  assert.equal(asked.permissionDecision, 'ask', asked.permissionDecisionReason);
  assert.match(asked.permissionDecisionReason, /failOpen: false/, 'and names the posture that decided');
  assert.equal(run({ failOpen: false, editGate: { mode: 'hard-block' } }).permissionDecision, 'deny');
});

// The same finding at commit time: the commit CLI read the top level as ungated and allowed the
// commit with no word. No gated project has been found there, so it exits 2 and the hook's
// posture decides, as for a gate that cannot start (ADR-0214).
test('the commit CLI hands a top level whose gate markers it cannot look at to the posture: exit 2, naming the marker', () => {
  const dir = makeProject();
  const r = spawnSync(process.execPath, ['--import', unreadablePreload(path.join(dir, 'research')), path.join(KIT_ROOT, 'bin', 'gate.mjs'),
    '--gate', 'commit', '--staged', 'src/app.js'], { cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') } });
  assert.equal(r.status, 2, `exit ${r.status}:\n${r.stdout}${r.stderr}`);
  assert.match(r.stderr, /gate: internal error - could not tell whether .+ is a gated project - research\/DISCOVERY\.md: EACCES/, r.stderr);
  assert.match(r.stderr, /readable/, 'it says what to change');
});

// A finding of fixing FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214, at edit time
// below the top level: a file in a project there whose research/ the edit gate could not look at was
// "not a gated project", allowed on a fail-closed machine too. That folder may be the project that
// judges the file, so the posture decides - unless a project above it answers other than allow,
// which stands (ADR-0235).
test('the edit gate sends a file below the top level whose project it cannot look at to the posture, and a project above it still judges', () => {
  requireGit('a project below the repository root');
  const top = tempDir('fp-edit-below-unreadable-');
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: top }).status, 0);
  const hook = (file, preload, settings = null) => {
    const config = path.join(tempDir(), 'fp.json');
    if (settings) writeJson(config, settings);
    const r = spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: top, tool_input: { file_path: file, content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const a = makeProject(path.join(top, 'packages', 'a'));
  const unreadableA = unreadablePreload(path.join(a, 'research'));
  const app = path.join(a, 'src', 'app.js');
  const open = hook(app, unreadableA);
  assert.equal(open.permissionDecision, 'none', 'a fail-open machine allows, with a note, a call it cannot judge');
  assert.match(open.permissionDecisionReason, /could not tell whether .+packages.a is a gated project \(research\/DISCOVERY\.md: EACCES/,
    `the folder was read as no project: ${open.permissionDecisionReason}`);
  const asked = hook(app, unreadableA, { failOpen: false });
  assert.equal(asked.permissionDecision, 'ask', asked.permissionDecisionReason);
  assert.match(asked.permissionDecisionReason, /failOpen: false/, 'and names the posture that decided');
  assert.equal(hook(app, unreadableA, { failOpen: false, editGate: { mode: 'hard-block' } }).permissionDecision, 'deny');
  // A failing project above the folder is asked, on a fail-open machine too.
  const x = makeProject(path.join(a, 'vendor', 'x'));
  const failing = hook(path.join(x, 'src', 'f.js'), unreadablePreload(path.join(x, 'research')));
  assert.equal(failing.permissionDecision, 'ask', `the project above the folder did not judge the file: ${failing.permissionDecisionReason}`);
  assert.match(failing.permissionDecisionReason, /the build is not ready/);
  // A passing one above it allows only as far as the posture does.
  const b = makePassingProject(path.join(top, 'packages', 'b'));
  const y = makeProject(path.join(b, 'vendor', 'y'));
  const unreadableY = unreadablePreload(path.join(y, 'research'));
  const passed = hook(path.join(y, 'src', 'f.js'), unreadableY);
  assert.equal(passed.permissionDecision, 'none', passed.permissionDecisionReason);
  assert.match(passed.permissionDecisionReason, /could not tell whether .+vendor.y is a gated project/, passed.permissionDecisionReason);
  assert.equal(hook(path.join(y, 'src', 'f.js'), unreadableY, { failOpen: false }).permissionDecision, 'ask');
});

// The phase-2 review of the gates and hooks (2026-11-10), F3: with the top level's research/ unreadable, the edit
// gate asked the posture as soon as it met the top level, before the research/raw/ and GATE_OFF guards of a
// readable kit project below it - which hold for every project above the file, whatever the verdict (ADR-0182) - so
// a capture typed into packages/a/research/raw/ was allowed with a note on a fail-open machine, where the hook had
// denied it under every posture. The guards hold again; a top level the gate cannot look at still leaves the
// verdict to the posture (ADR-0214: the projects below it are not judged). Outside a repository the cwd's project
// is that bound, and the same holds there; a file outside such a cwd stays the posture's, as it was.
test('the edit gate keeps the research/raw/ and GATE_OFF guards of a project below a top level it cannot look at', () => {
  requireGit('a project below the repository root');
  const LF = String.fromCharCode(10);
  const top = tempDir('fp-edit-unreadable-top-');
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: top }).status, 0);
  const outside = tempDir('fp-edit-unreadable-cwd-');
  for (const dir of [top, outside]) {
    writeText(path.join(dir, 'research', 'DISCOVERY.md'), `# Discovery${LF}`);
    const a = makeProject(path.join(dir, 'packages', 'a'));
    const preload = unreadablePreload(path.join(dir, 'research'));
    const hook = (file, settings) => {
      const config = path.join(tempDir(), 'fp.json');
      if (settings) writeJson(config, settings);
      const r = spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: dir, tool_input: { file_path: file, content: 'x' } }),
        encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
      });
      assert.equal(r.status, 0, r.stderr);
      return editGateAnswer(r);
    };
    const where = dir === top ? 'below a repository top level' : 'below the cwd, outside a repository';
    const postures = dir === top ? [null, { failOpen: false }, { failOpen: false, editGate: { mode: 'hard-block' } }] : [null];
    for (const settings of postures) {
      const typed = hook(path.join(a, 'research', 'raw', 'typed.md'), settings);
      assert.equal(typed.permissionDecision, 'deny', `${where}, ${JSON.stringify(settings)}: ${typed.permissionDecisionReason}`);
      assert.ok(typed.permissionDecisionReason.includes('holds fetched evidence'), `${where}: ${typed.permissionDecisionReason}`);
      const off = hook(path.join(a, 'research', 'GATE_OFF'), settings);
      assert.equal(off.permissionDecision, 'deny', `${where}, ${JSON.stringify(settings)}: ${off.permissionDecisionReason}`);
      assert.ok(off.permissionDecisionReason.includes('is an operator override'), `${where}: ${off.permissionDecisionReason}`);
    }
    // What is not guarded is still the posture's: allowed with a note on a fail-open machine.
    const code = hook(path.join(a, 'src', 'app.js'), null);
    assert.equal(code.permissionDecision, 'none', `${where}: ${code.permissionDecisionReason}`);
    assert.ok(code.permissionDecisionReason.includes('could not tell whether'), `${where}: ${code.permissionDecisionReason}`);
    if (dir === top) assert.equal(hook(path.join(a, 'src', 'app.js'), { failOpen: false }).permissionDecision, 'ask', where);
    if (dir === outside) {
      // A file in a gated folder outside that cwd, and outside every repository, is not made "not a gated project".
      const elsewhere = tempDir('fp-edit-elsewhere-');
      writeText(path.join(elsewhere, 'research', 'DISCOVERY.md'), `# Discovery${LF}`);
      const away = hook(path.join(elsewhere, 'src', 'app.js'), null);
      assert.equal(away.permissionDecision, 'none', `a file outside the cwd: ${away.permissionDecisionReason}`);
      assert.ok(away.permissionDecisionReason.includes('could not tell whether'), `a file outside the cwd: ${away.permissionDecisionReason}`);
      assert.equal(hook(path.join(elsewhere, 'src', 'app.js'), { failOpen: false }).permissionDecision, 'ask', 'a file outside the cwd');
    }
  }
});

// The phase-2 review of the gates and hooks, round 2 (2026-11-13), R4: the test above holds the guards of the projects
// below the bound, and the bound's own research/raw/ and research/GATE_OFF still went to the posture - allowed with a
// note on a fail-open machine. A file written there lands in a folder that is a gate marker, so the bound is a gated
// project or becomes one, and its guards hold as a readable project's do. Any other file in it stays the posture's,
// and editGate.mode=off still lets a guarded one through.
test('the edit gate keeps the research/raw/ and GATE_OFF guards of a top level it cannot look at, in its own research/', () => {
  requireGit('a repository top level');
  const LF = String.fromCharCode(10);
  const top = tempDir('fp-edit-unreadable-own-');
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: top }).status, 0);
  const outside = tempDir('fp-edit-unreadable-own-cwd-');
  for (const dir of [top, outside]) {
    writeText(path.join(dir, 'research', 'DISCOVERY.md'), `# Discovery${LF}`);
    const preload = unreadablePreload(path.join(dir, 'research'));
    const hook = (file, settings) => {
      const config = path.join(tempDir(), 'fp.json');
      if (settings) writeJson(config, settings);
      const r = spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: dir, tool_input: { file_path: file, content: 'x' } }),
        encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
      });
      assert.equal(r.status, 0, r.stderr);
      return editGateAnswer(r);
    };
    const where = dir === top ? 'a repository top level' : 'the cwd, outside a repository';
    for (const settings of [null, { failOpen: false }, { failOpen: false, editGate: { mode: 'hard-block' } }]) {
      const typed = hook(path.join(dir, 'research', 'raw', 'typed.md'), settings);
      assert.equal(typed.permissionDecision, 'deny', `${where}, ${JSON.stringify(settings)}: ${typed.permissionDecisionReason}`);
      assert.ok(typed.permissionDecisionReason.includes('holds fetched evidence'), `${where}: ${typed.permissionDecisionReason}`);
      const off = hook(path.join(dir, 'research', 'GATE_OFF'), settings);
      assert.equal(off.permissionDecision, 'deny', `${where}, ${JSON.stringify(settings)}: ${off.permissionDecisionReason}`);
      assert.ok(off.permissionDecisionReason.includes('is an operator override'), `${where}: ${off.permissionDecisionReason}`);
    }
    const code = hook(path.join(dir, 'src', 'app.js'), null);
    assert.equal(code.permissionDecision, 'none', `${where}: ${code.permissionDecisionReason}`);
    assert.ok(code.permissionDecisionReason.includes('could not tell whether'), `${where}: ${code.permissionDecisionReason}`);
    const off = hook(path.join(dir, 'research', 'raw', 'typed.md'), { editGate: { mode: 'off' } });
    assert.equal(off.permissionDecision, 'none', `${where}: mode off is off - ${off.permissionDecisionReason}`);
  }
});

// The same finding at commit time: where git could not list the tracked contracts each folder is
// asked of the disk, and a research/ the gate could not look at was no project - "not gated", exit 0,
// on a fail-closed machine too; and where git lists them, a tracked contract new-project did not
// render was no project beside a research/raw/ the disk would not show. Nothing gated has been found
// for those paths, so the posture decides, exit 2, unless a project the gate judged blocks (ADR-0235).
test('the commit CLI does not read a project below the top level that it cannot look at as no project', () => {
  requireGit('a project below the repository root');
  const top = tempDir('fp-commit-below-unreadable-');
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: top, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  };
  git(fixtureInitArgs());
  git(['config', 'user.email', 'fixture@example.invalid']);
  git(['config', 'user.name', 'Fixture']);
  const a = makeProject(path.join(top, 'packages', 'a'), { content: true });
  const data = makeProject(path.join(top, 'data'));
  writeText(path.join(data, 'research', 'DISCOVERY.md'), '# Notes on the survey\n');
  git(['add', '-A', '-f']);
  git(fixtureCommitArgs('a monorepo'));
  const gate = (preload, staged, extraEnv = {}) => spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'bin', 'gate.mjs'),
    '--gate', 'commit', ...staged.flatMap((p) => ['--staged', p])], {
    cwd: top, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json'), ...extraEnv },
  });
  // An index git cannot read: `git ls-files` fails, so no contract is listed.
  const index = path.join(tempDir(), 'index');
  writeText(index, 'not an index\n');
  const unlisted = gate(unreadablePreload(path.join(a, 'research')), ['packages/a/src/app.js'], { GIT_INDEX_FILE: index });
  assert.equal(unlisted.status, 2, `exit ${unlisted.status}:\n${unlisted.stdout}${unlisted.stderr}`);
  assert.match(unlisted.stderr, /gate: internal error - could not tell whether packages\/a is a gated project - research\/DISCOVERY\.md: EACCES/, unlisted.stderr);
  assert.match(unlisted.stderr, /readable/, 'it says what to change');
  const unreadableData = unreadablePreload(path.join(data, 'research'));
  const listed = gate(unreadableData, ['data/model.py']);
  assert.equal(listed.status, 2, `exit ${listed.status}:\n${listed.stdout}${listed.stderr}`);
  assert.match(listed.stderr, /could not tell whether data is a gated project - research\/raw: EACCES/, listed.stderr);
  // A project the gate judged and that blocks keeps its block, and the folder is named beside it.
  const both = gate(unreadableData, ['data/model.py', 'packages/a/src/app.js']);
  assert.equal(both.status, 1, `exit ${both.status}:\n${both.stdout}${both.stderr}`);
  assert.match(both.stderr, /BLOCKED in packages\/a/);
  assert.match(both.stderr, /research gate: could not tell whether data is a gated project - research\/raw: EACCES.*, so it was not judged/, both.stderr);
  // Below a top level that is gated and passes it is the posture's too: whether its evidence is whole is not known (Fable's review,
  // 2026-12-24, F-14; ADR-0182, amended).
  makePassingProject(top);
  git(['add', '-A', '-f']);
  const belowGated = gate(unreadableData, ['data/model.py']);
  assert.equal(belowGated.status, 2, `exit ${belowGated.status}:\n${belowGated.stdout}${belowGated.stderr}`);
  assert.match(belowGated.stderr, /could not tell whether data is a gated project - research\/raw: EACCES/, belowGated.stderr);
});

// The phase-2 review of the CLI output and escaping (2026-11-10), F2: where the posture decides, the commit CLI wrote what
// it could not tell - the folder git lists, and the marker's error, which names the path again - as it stood, while beside
// a block the same words printed escaped. A folder named with U+202E showed in the terminal as another name ("pkgexe.doc"
// for pkg<U+202E>cod.exe); on POSIX a control character in a folder's name reaches the terminal the same way. The top
// level's own line was raw too. After the kit has loaded, every line of the posture branch prints through printableLine
// (ADR-0214, amended 2026-11-13). Outside a repository, as the review's probe ran: the folders are asked of the disk.
test('where the posture decides, the commit CLI prints the folder it could not tell about, and its error, escaped as beside a block', () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const RLO = C(0x202e);
  const gate = (cwd, preload, staged) => spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'bin', 'gate.mjs'),
    '--gate', 'commit', ...staged.flatMap((p) => ['--staged', p])], {
    cwd, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json'), GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
  });
  const top = tempDir('fp-posture-escaped-');
  const folder = `pkg${RLO}cod.exe`;
  fs.mkdirSync(path.join(top, folder, 'research'), { recursive: true });
  const preload = unreadablePreload(path.join(top, folder, 'research'));
  const posture = gate(top, preload, [`${folder}/src/a.js`]);
  assert.equal(posture.status, 2, `exit ${posture.status}:\n${posture.stdout}${posture.stderr}`);
  const told = `could not tell whether pkg${B}u202ecod.exe is a gated project - research/DISCOVERY.md: EACCES`;
  assert.ok(posture.stderr.startsWith(`gate: internal error - ${told}`), posture.stderr);
  assert.ok(!posture.stderr.includes(RLO), `the folder's U+202E reached the terminal raw: ${JSON.stringify(posture.stderr)}`);
  // One text, two printers: beside a block it is the same line, escaped the same way.
  makeProject(path.join(top, 'packages', 'a'));
  const both = gate(top, preload, [`${folder}/src/a.js`, 'packages/a/src/app.js']);
  assert.equal(both.status, 1, `exit ${both.status}:\n${both.stdout}${both.stderr}`);
  const said = posture.stderr.slice('gate: internal error - '.length, posture.stderr.indexOf('; make its research/ readable'));
  assert.ok(both.stderr.includes(`research gate: ${said}, so it was not judged`), `the two printers differ:\n${said}\n${both.stderr}`);
  // The top level's own line: its folder, and the marker's error that names it, escaped.
  const named = tempDir(`fp-posture-top${RLO}-`);
  fs.mkdirSync(path.join(named, 'research'));
  const atTop = gate(named, unreadablePreload(path.join(named, 'research')), ['src/app.js']);
  assert.equal(atTop.status, 2, `exit ${atTop.status}:\n${atTop.stdout}${atTop.stderr}`);
  assert.match(atTop.stderr, /^gate: internal error - could not tell whether .+ is a gated project - research\/DISCOVERY\.md: EACCES/, atTop.stderr);
  assert.ok(atTop.stderr.includes(`fp-posture-top${B}u202e-`), atTop.stderr);
  assert.ok(!atTop.stderr.includes(RLO), `the top level's U+202E reached the terminal raw: ${JSON.stringify(atTop.stderr)}`);
});

// A finding of documenting preflight's exit codes, FP-014 (C-4, B-8), independent audit 2026-11-04:
// preflight read a gate marker it could not look at as none of the four and exited 0, "not gated", in
// both output modes; `brief --state` said "template (not a research project - no gate)" and
// `audit --list` "no audits yet", exit 0; the commands that refuse outside a project said it held
// none of the markers and offered new-project. Each names the folder, the marker and the error, writes
// nothing on stdout, and exits 2 (ADR-0235).
test('preflight and the commands that need a research project refuse one whose gate markers they cannot look at', () => {
  const dir = makeProject();
  const preload = unreadablePreload(path.join(dir, 'research'));
  const runs = [['preflight'], ['preflight', '--json'], ['audit'], ['audit', '--list'], ['brief'], ['brief', '--state'],
    ['export-warc'], ['measure'], ['prior'], ['timeline']];
  for (const [command, ...args] of runs) {
    const r = spawnSync(process.execPath, ['--import', preload, path.join(KIT_ROOT, 'bin', `${command}.mjs`), ...args], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') },
    });
    const said = `${[command, ...args].join(' ')}: exit ${r.status}\n${r.stdout}${r.stderr}`;
    assert.equal(r.status, 2, said);
    assert.ok(r.stderr.startsWith(`${command}: could not tell whether `), said);
    assert.match(r.stderr, /is a research project - research\/DISCOVERY\.md: EACCES/, said);
    assert.match(r.stderr, /readable/, said);
    assert.doesNotMatch(r.stdout + r.stderr, /holds none of|new-project/, said);
    assert.equal(r.stdout, '', `nothing on stdout, so a --json reader has no verdict to misread - ${said}`);
  }
});

// Independent audit 2026-11-04, FP-020 (F-1): every ask the edit gate gave kept its reason in
// `permissionDecisionReason`, which the kit's capture of the Claude Code hooks reference says
// reaches the user and not the agent for an allow or an ask, and the agent only for a deny
// (research/raw/2026-09-20-hooks-reference-claude-code-docs-claude-20106b0f.md:1596). In the
// default mode the agent learned the operator's answer and nothing of why. Each ask - a failing
// verdict, and a fail-closed machine's for a call it cannot judge (FP-006, FP-033) - now carries
// the same reason as `additionalContext`, which the capture lists for PreToolUse (:1598): the
// document's word, not a live run (ADR-0222). A deny and an allow carry none.
test('every ask the edit gate gives hands the agent its reason as additionalContext; a deny and an allow do not', () => {
  const dir = makeProject();
  const settings = (value) => {
    const file = path.join(tempDir(), 'fp.json');
    writeJson(file, value);
    return file;
  };
  const hook = (input, config, preload) => {
    const r = spawnSync(process.execPath, [...(preload ? ['--import', preload] : []), path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input, cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: config },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const code = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: dir, tool_input: { file_path: path.join(dir, 'src', 'app.js'), content: 'x' } });
  const asks = [
    ['a failing verdict, in the default mode', hook(code, path.join(tempDir(), 'absent.json')), /the build is not ready[\s\S]+Close the unknown with fetched evidence, then: /],
    ['a payload it cannot read, on a fail-closed machine', hook('{not json', settings({ failOpen: false })), /could not read this call's payload/],
    ['a project whose markers it cannot look at, on a fail-closed machine',
      hook(code, settings({ failOpen: false }), unreadablePreload(path.join(dir, 'research'))), /could not tell whether .+ is a gated project/],
  ];
  for (const [what, out, says] of asks) {
    assert.equal(out.permissionDecision, 'ask', `${what}: ${out.permissionDecisionReason}`);
    assert.equal(typeof out.additionalContext, 'string', `${what}: the reason reached the operator alone - ${JSON.stringify(out)}`);
    assert.ok(out.additionalContext.includes(out.permissionDecisionReason),
      `${what}: the agent was not given the reason the operator saw:\n${out.additionalContext}`);
    assert.match(out.additionalContext, says, `${what}: ${out.additionalContext}`);
    assert.match(out.additionalContext, /asked the operator to approve this call/, `${what}: the agent is not told the operator was asked`);
  }
  const denied = hook(code, settings({ editGate: { mode: 'hard-block' } }));
  assert.equal(denied.permissionDecision, 'deny', denied.permissionDecisionReason);
  assert.match(denied.permissionDecisionReason, /the build is not ready/, 'a deny\'s reason is the one the agent reads');
  assert.equal(denied.additionalContext, undefined, 'a deny would hand the agent its reason twice');
  const off = hook(code, settings({ editGate: { mode: 'off' } }));
  assert.equal(off.permissionDecision, 'none', off.permissionDecisionReason);
  assert.equal(off.additionalContext, undefined, 'an allow puts nothing in the agent\'s context');
});

test('the edit gate lets phase-1 work through and still stops code', () => {
  const dir = makeProject();
  for (const rel of ['research/MAP.md', 'research/DISCOVERY.md', 'research/EVIDENCE.md', 'AGENTS.md']) {
    const out = editGate(dir, { file_path: path.join(dir, rel), content: 'x' });
    assert.equal(out.permissionDecision, 'none', `${rel} is phase-1 work and the edit gate said ${out.permissionDecision}: ${out.permissionDecisionReason}`);
  }
  assert.equal(editGate(dir, { file_path: 'research/BRIEF.md' }).permissionDecision, 'none', 'a path relative to cwd');
  assert.equal(editGate(dir, { file_path: path.join(dir, 'src', 'app.js'), content: 'x' }).permissionDecision, 'ask', 'code is phase 2');
  assert.equal(editGate(dir, { file_path: path.join(dir, 'research', '..', 'src', 'app.js') }).permissionDecision, 'ask', 'a path that only passes through research/');
  assert.equal(editGate(dir, { notebook_path: path.join(dir, 'analysis.ipynb') }).permissionDecision, 'ask', 'a notebook outside research/');
  assert.equal(editGate(dir, {}).permissionDecision, 'ask', 'a call naming no file is judged as before');
});

// Found 2026-09-27: with the session's cwd in a subfolder of a gated repository, the edit hook
// looked for the gate markers in that subfolder, found none, and allowed every edit as "not a
// gated project". The commit gate always judges from the repository's top level, where git
// runs its hooks, so the two gates disagreed about the same file.
test('the edit gate judges a subfolder cwd by the repository it is in', () => {
  requireGit('finding the repository a subfolder is in');
  const dir = makeProject();
  spawnSync('git', fixtureInitArgs(), { cwd: dir });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  const out = editGate(dir, { file_path: 'app.js' }, path.join(dir, 'src'));
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: path.join(dir, 'src'), encoding: 'utf8' });
  assert.equal(out.permissionDecision, 'ask', `code edited from src/ was not judged: ${out.permissionDecisionReason}
    project ${dir}
    git top ${JSON.stringify(top.stdout)} (exit ${top.status}) ${top.stderr}
    native  ${fs.realpathSync.native(dir)}`);
  assert.equal(editGate(dir, { file_path: '../research/MAP.md' }, path.join(dir, 'src')).permissionDecision, 'none',
    'phase-1 work is still phase-1 work from a subfolder');
  const loose = tempDir();
  assert.equal(editGate(loose, { file_path: 'a.js' }).permissionDecision, 'none', 'outside any gated project nothing is judged');
});

// Found 2026-09-28 (Arena break test 6, remaining risk 1): an editor process carrying an
// exported GIT_DIR/GIT_WORK_TREE made the subfolder discovery above ask git about THAT
// repository. Its top level is not an ancestor of the cwd, so the hook fell back to src/,
// found no markers and allowed code as "not a gated project" - the gate failing open. In any letter case: Windows reads
// `git_dir` as GIT_DIR (found beside the phase-2 review of the tests and harness, round 6, 2026-12-23, finding 3).
test('a leaked GIT_DIR does not make the edit gate judge another repository', () => {
  requireGit('finding the repository a subfolder is in, under a leaked GIT_DIR');
  const dir = makeProject();
  spawnSync('git', fixtureInitArgs(), { cwd: dir });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  const other = tempDir('fp-other-repo-');
  spawnSync('git', fixtureInitArgs(), { cwd: other });
  for (const [gitDir, workTree] of [['GIT_DIR', 'GIT_WORK_TREE'], ['git_dir', 'git_work_tree']]) {
    const leaked = { [gitDir]: path.join(other, '.git'), [workTree]: other };
    const out = editGate(dir, { file_path: 'app.js' }, path.join(dir, 'src'), undefined, leaked);
    assert.equal(out.permissionDecision, 'ask', `${gitDir}: code edited from src/ was not judged: ${out.permissionDecisionReason}`);
  }
});

// The phase-2 review of the tests and harness, round 7, 2026-12-23, finding 8: under GIT_REDIRECT_STDERR=2>&1, the usual
// advice to a PowerShell that shows git's stderr as errors, Git for Windows writes "not a git repository" on standard
// output, the hook took it for a git it could not ask, and a fail-closed machine denied an edit of a project in no
// repository, made from outside it, that it allows without the variable. Elsewhere git reads no such name.
test("the edit gate's question to git is not changed by where the shell sends git's errors", () => {
  requireGit("finding that an edited file's folder is in no repository");
  const dir = makePassingProject();
  const closed = path.join(tempDir(), 'closed.json');
  writeJson(closed, { failOpen: false, editGate: { mode: 'hard-block' } });
  for (const name of ['', 'GIT_REDIRECT_STDERR', 'git_redirect_stderr']) {
    const out = editGate(dir, { file_path: path.join(dir, 'src', 'app.js'), content: 'x' }, tempDir(), closed, name ? { [name]: '2>&1' } : {});
    assert.equal(out.permissionDecision, 'none', `${name || 'neither'}: ${out.permissionDecisionReason}`);
    // The project's captures and its override moved on the default machine too (the phase-2 review of the docs, round 4, 2026-12-24,
    // finding 8). They are guarded from any folder since (Fable's review, 2026-12-24, F-82; ADR-0182, amended).
    for (const file of ['raw/x.md', 'GATE_OFF']) {
      const own = editGate(dir, { file_path: path.join(dir, 'research', file), content: 'x' }, tempDir(), undefined, name ? { [name]: '2>&1' } : {});
      assert.equal(own.permissionDecision, 'deny', `${name || 'neither'}, research/${file}: ${own.permissionDecisionReason}`);
    }
  }
});

test('undeclared code paths fall back to the documented defaults', () => {
  const dir = makeProject();
  assert.deepEqual(loadGateConfig(dir).codePaths, [...DEFAULT_CODE_PATHS]);
  assert.equal(loadGateConfig(dir).declared, false);
});

test('the edit gate has no diff-scope: there are no staged paths to confine', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  assert.equal(evaluate(dir, { gate: 'edit' }).allow, false);
});

test('splitPathList: null is "could not read", [] is "read, and empty"', () => {
  assert.equal(splitPathList(null), null);
  assert.deepEqual(splitPathList(''), []);
  assert.deepEqual(splitPathList('a\nb\n'), ['a', 'b']);
  assert.deepEqual(splitPathList('a\0b\0'), ['a', 'b'], 'git -z uses NUL separators');
});

test('one verdict, three callers: the same snapshot cannot yield two answers', async () => {
  const dir = makePassingProject();
  const { readCorpus } = await import('../lib/corpus.mjs');
  const { runPreflight } = await import('../lib/preflight.mjs');
  const corpus = readCorpus(dir);

  const direct = runPreflight(dir, { corpus });
  const viaGate = evaluate(dir, { gate: 'commit', stagedPaths: [], corpus });
  assert.equal(direct.pass, viaGate.allow);
  assert.equal(direct.pass, evaluate(dir, { gate: 'edit', corpus }).allow);
});

// Found 2026-09-27: the edit gate said "allow: phase-1 work" to a Write into research/raw/ -
// a capture or the ledger itself. Evidence is fetched, never typed (AGENTS.md), and a
// ledger line forged with a correct hash and chain link passes preflight. research.mjs
// writes these files itself, so no legitimate agent edit goes there.
test('the edit gate denies typing into research/raw/, even on a passing gate', () => {
  const dir = makePassingProject();
  for (const rel of ['research/raw/2026-09-27-a-page-x-12345678.md', 'research/raw/.fetches.jsonl']) {
    const out = editGate(dir, { file_path: path.join(dir, rel), content: 'x' });
    assert.equal(out.permissionDecision, 'deny', `${rel}: ${out.permissionDecision} - ${out.permissionDecisionReason}`);
    assert.match(out.permissionDecisionReason, /research\.mjs/);
  }
  assert.equal(editGate(dir, { file_path: path.join(dir, 'research/EVIDENCE.md') }).permissionDecision, 'none', 'the rest of research/ is still phase-1 work');

  const off = path.join(tempDir(), 'off.json');
  fs.writeFileSync(off, JSON.stringify({ editGate: { mode: 'off' } }));
  assert.equal(editGate(dir, { file_path: path.join(dir, 'research/raw/.fetches.jsonl') }, dir, off).permissionDecision, 'none', 'editGate.mode=off turns the whole gate off');
  fs.writeFileSync(path.join(dir, 'research/GATE_OFF'), '');
  assert.equal(editGate(dir, { file_path: path.join(dir, 'research/raw/.fetches.jsonl') }).permissionDecision, 'none', 'GATE_OFF turns the whole gate off');
});

// Reproduced 2026-10-10: a Write to GATE_OFF was allowed as research and the next
// product edit, plus the commit gate, allowed the override. No override is written
// through these payloads: denial must happen before the tool can change the file.
test('the edit gate denies creating GATE_OFF before the phase-1 allowance', () => {
  for (const passing of [false, true]) {
    const dir = passing ? makePassingProject() : makeProject();
    const targets = ['research/GATE_OFF', 'research/../research/GATE_OFF',
      'research/GATE_OFF/note.md', 'research/GATE_OFF/..note.md', path.join(dir, 'research/GATE_OFF')];
    if (process.platform === 'win32') targets.push('RESEARCH/gate_off');
    for (const target of targets) {
      for (const key of ['file_path', 'notebook_path']) {
        const out = editGate(dir, { [key]: target, content: 'x' });
        assert.equal(out.permissionDecision, 'deny', `${target}: ${out.permissionDecisionReason}`);
        assert.match(out.permissionDecisionReason, /operator override/);
      }
    }
    assert.equal(editGate(dir, { file_path: 'research/notes.md', notebook_path: 'research/GATE_OFF' }).permissionDecision, 'deny');
    assert.equal(fs.existsSync(resolve(dir, PATHS.gateOff)), false, 'a permission decision must not create the override');
    assert.equal(editGate(dir, { file_path: 'research/GATE_OFF-notes.md' }).permissionDecision, 'none', 'a sibling name is ordinary research');
    if (!passing) {
      assert.equal(editGate(dir, { file_path: 'src/app.js' }).permissionDecision, 'ask');
      assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['src/app.js'] }).allow, false);
    }
  }
});

test('GATE_OFF edit protection preserves deliberate operator off-switches', () => {
  const dir = makeProject();
  const off = path.join(tempDir(), 'off.json');
  writeJson(off, { editGate: { mode: 'off' } });
  assert.equal(editGate(dir, { file_path: 'research/GATE_OFF' }, dir, off).permissionDecision, 'none');
  fs.writeFileSync(resolve(dir, PATHS.gateOff), 'operator fixture override');
  assert.equal(editGate(dir, { file_path: 'research/GATE_OFF' }).permissionDecision, 'none');
  assert.equal(editGate(dir, { file_path: 'src/app.js' }).permissionDecision, 'none');
  assert.equal(evaluate(dir, { gate: 'commit', stagedPaths: ['src/app.js'] }).allow, true);
});
