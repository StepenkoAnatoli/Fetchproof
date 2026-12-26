// What the commit gate does when it CANNOT read the index.
//
// The gate's contract is that it judges the bytes being committed (ADR-0024). Until
// 2026-09-21, a git failure while materialising the index made it judge the working tree
// instead, note that it had done so, and carry on to a normal verdict.
//
// Noting it is not enough. The two sources differ exactly when it matters: stage a corpus
// with an unproven unknown, fix it only in the working tree, and a gate reading the tree
// passes a commit whose staged contents it never saw. That is the defect ADR-0024 exists
// to prevent, reintroduced by an environmental failure rather than by a code path - and
// an environmental failure is the case nobody is watching for.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, assertEqual, fs, path, makePassingProject, cleanup, tempDir, KIT_ROOT, requireGit, fixtureInitArgs, fixtureCommitArgs } from './harness.mjs';
import { writeText } from '../lib/core.mjs';
import { evaluate, materializeIndex } from '../lib/gate.mjs';

describe('gate-index-failure');

/** A git failure, in the shape materializeIndex reports one. */
const brokenIndex = () => ({ ok: false, reason: 'git-failed', detail: 'could not list the index' });

test('a git failure BLOCKS the commit gate; it does not fall back to the working tree', () => {
  const root = makePassingProject();
  try {
    // The corpus on disk passes. Before the fix this returned `pass` - the working tree
    // was judged and it was fine - while the staged bytes were never looked at.
    const good = evaluate(root, { gate: 'commit', stagedPaths: ['research/EVIDENCE.md'], record: false });
    assert(['pass', 'block'].includes(good.verdict), `unexpected baseline verdict: ${good.verdict}`);

    const verdict = evaluate(root, {
      gate: 'commit',
      stagedPaths: ['research/EVIDENCE.md'],
      record: false,
      materialize: brokenIndex,
    });

    assertEqual(verdict.verdict, 'block',
      'the gate could not read the staged bytes and did not block. Whatever it returned, '
      + 'it was a judgement of the working tree presented as a judgement of the commit.');
    assertEqual(verdict.allow, false, 'a gate that cannot do its job must not allow');
    assertEqual(verdict.judged, 'nothing',
      `judged=${verdict.judged}; it must not claim to have judged the index or the tree`);
    assert(/could not read the index/i.test(verdict.indexNote ?? ''),
      `the verdict does not say the index was unreadable: ${JSON.stringify(verdict.indexNote)}`);
    assert(/--no-verify/.test(verdict.fix ?? ''),
      'blocking without naming the recorded escape hatch leaves an operator stuck');
  } finally { cleanup(root); }
});

test('a project that is not a git repository still judges the working tree', () => {
  // The mirror, and the reason the fix is not simply "block on any non-ok". There is no
  // index to fail to read, so the working tree is the only thing there is, and judging it
  // is honest rather than a substitution.
  const root = makePassingProject();
  try {
    const verdict = evaluate(root, {
      gate: 'commit',
      stagedPaths: ['research/EVIDENCE.md'],
      record: false,
      materialize: () => ({ ok: false, reason: 'not-a-repository', detail: 'no .git here' }),
    });
    assert(verdict.verdict !== 'block' || !/could not read the index/.test(verdict.reason ?? ''),
      'a non-repository was treated as an unreadable index');
    // The note carries the REASON CODE, not a rephrasing of it. index-gate.test.mjs
    // already pins `/not-a-repository/`, and this test originally asserted the prose
    // instead — so a better-worded note would have satisfied one test and broken the
    // other. The code is the stable part; the sentence around it is not.
    assert(/not-a-repository/.test(verdict.indexNote ?? ''),
      `the note should name why the tree was judged: ${JSON.stringify(verdict.indexNote)}`);
  } finally { cleanup(root); }
});

test('the edit gate is unaffected: it reads the working tree on purpose', () => {
  // An interactive research check is about what you have in front of you, which is the
  // opposite question to the one the commit gate asks. Blocking it on an index failure
  // would be a regression of its own.
  const root = makePassingProject();
  try {
    const verdict = evaluate(root, { gate: 'edit', record: false, materialize: brokenIndex });
    assert(verdict.verdict !== 'block' || verdict.judged !== 'nothing',
      'the edit gate was blocked by an index failure it does not depend on');
  } finally { cleanup(root); }
});

test('index materialisation does not put every tracked path in one argv', () => {
  // The commit HOOK moved its staged list to stdin when argv proved quadratic and
  // bounded (ADR-0020), but this call still spread every tracked research path as an
  // argument. Windows caps a command line near 32k characters, so a large corpus failed
  // here for a reason unrelated to the index - and, before the fix above, that failure
  // then silently became a working-tree judgement.
  const root = tempDir('fetchproof-index-argv-');
  try {
    const many = Array.from({ length: 900 }, (_, i) => `research/raw/capture-${String(i).padStart(4, '0')}.md`);
    const batches = [];
    const run = (args) => {
      if (args[0] === 'ls-files') return many.join('\0');
      if (args.includes('checkout-index')) {
        batches.push(args.filter((a) => a.startsWith('research/')).length);
        return '';
      }
      return '';
    };
    // isGitRepo reads the filesystem, so give it a .git to find.
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    const result = materializeIndex(root, { run });
    try {
      assertEqual(result.ok, true, JSON.stringify(result));
      assertEqual(result.files, many.length);
      assert(batches.length > 1, `900 paths went to git in ${batches.length} call(s); that is one argv again`);
      assert(Math.max(...batches) <= 500,
        `the largest batch was ${Math.max(...batches)} paths, which is heading back toward the limit`);
      assertEqual(batches.reduce((a, b) => a + b, 0), many.length, 'chunking lost or duplicated paths');
    } finally {
      // materializeIndex made a real scratch dir before the injected run answered; the
      // finally below removes the project, and this one the scratch (found 2026-09-28,
      // break-test: one fetchproof-index-* directory leaked per run from here).
      if (result && result.dir) { try { fs.rmSync(result.dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    }
  } finally { cleanup(root); }
});

test('a temp folder the index cannot be read into BLOCKS the commit gate; it is not an internal error', () => {
  // Found 2026-11-04 by an independent audit (A-1). mkdtemp threw out of materializeIndex, the
  // hook reported "internal error" and, fail-open by default, allowed the commit - while a git
  // failure two lines further down the same function blocked it. Same failure, opposite answers.
  const root = makePassingProject();
  const parent = tempDir('fetchproof-no-temp-');
  const missing = path.join(parent, 'does-not-exist');
  try {
    // isGitRepo reads the filesystem, so give it a .git to find; git itself is never reached.
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    let result;
    try {
      result = materializeIndex(root, { tmp: missing, run: () => { throw new Error('git ran before the scratch folder existed'); } });
    } catch (error) {
      assert(false, `materializeIndex threw instead of reporting a failure: ${error.message}`);
    }
    assertEqual(result.ok, false, JSON.stringify(result));
    assertEqual(result.reason, 'scratch-failed');

    const verdict = evaluate(root, {
      gate: 'commit',
      stagedPaths: ['research/EVIDENCE.md'],
      record: false,
      materialize: (dir, options) => materializeIndex(dir, { ...options, tmp: missing }),
    });
    assertEqual(verdict.verdict, 'block', `a gate that could not read the index returned ${verdict.verdict}`);
    assertEqual(verdict.allow, false);
    assertEqual(verdict.judged, 'nothing');
    assert(/temp folder/.test(verdict.fix ?? ''),
      `the fix sends the operator to git rather than to the temp folder: ${JSON.stringify(verdict.fix)}`);
  } finally { cleanup(root); cleanup(parent); }
});

// Independent audit 2026-11-04, FP-001 (A-1), the part #441 left: #441 caught the mkdtemp above,
// and `evaluate` still called `materialize` with no try around it, so any other throw while the
// index was read left `evaluate`, bin/gate.mjs exited 2 and the fail-open hook allowed the
// commit. The reviewer's first test, as the audit wrote it.
test('a materialize that throws BLOCKS the commit gate as an unread index; it is not an internal error', () => {
  const root = makePassingProject();
  try {
    let verdict;
    try {
      verdict = evaluate(root, {
        gate: 'commit',
        stagedPaths: ['research/EVIDENCE.md'],
        record: false,
        materialize: () => { throw Object.assign(new Error('EPERM: operation not permitted, mkdtemp'), { code: 'EPERM' }); },
      });
    } catch (error) {
      assert(false, `evaluate threw instead of blocking, and the CLI would have exited 2: ${error.message}`);
    }
    assertEqual(verdict.verdict, 'block', `a gate that could not read the index returned ${verdict.verdict}`);
    assertEqual(verdict.allow, false);
    assertEqual(verdict.judged, 'nothing');
    assert(/EPERM: operation not permitted/.test(verdict.reason ?? ''),
      `the error is named nowhere the CLI prints: ${JSON.stringify(verdict.reason)}`);
    assert(/could not read the index/.test(verdict.indexNote ?? ''), JSON.stringify(verdict.indexNote));
    assert(/--no-verify/.test(verdict.fix ?? ''), 'blocking without naming the escape hatch leaves an operator stuck');
  } finally { cleanup(root); }
});

// Review of #441 (2026-11-06), its A-1 note: both git-failed branches of materializeIndex removed
// their scratch with a bare fs.rmSync. `force` covers ENOENT only; EPERM or EBUSY - a file in the
// scratch held open, on Windows - threw out past the block the branch was returning, an internal
// error the fail-open hook allows. The reviewer could not make one throw, so the call is made to:
// `rmdir`, by which core.mjs's `removeTree` takes a folder (ADR-0297).
test('a scratch the git-failed branches cannot remove leaves their answer a block', () => {
  const root = tempDir('fp-index-rm-root-');
  const tmp = tempDir('fp-index-rm-tmp-');
  // isGitRepo reads the filesystem, so give it a .git to find; the injected run is all the git there is.
  fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  const realRm = fs.rmdirSync;
  const held = new Set();
  fs.rmdirSync = function heldOpen(target, options) {
    if (path.relative(path.toNamespacedPath(path.resolve(tmp)), path.dirname(String(target))) === '') {
      held.add(String(target));
      throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${target}'`), { code: 'EBUSY' });
    }
    return realRm.call(this, target, options);
  };
  const results = [];
  try {
    // One run per branch: the listing fails; the listing works and the checkout fails.
    for (const run of [() => null, (args) => (args[0] === 'ls-files' ? 'research/EVIDENCE.md\0' : null)]) {
      try {
        results.push(materializeIndex(root, { run, tmp }));
      } catch (error) {
        results.push({ threw: error.message });
      }
    }
  } finally {
    fs.rmdirSync = realRm;
    cleanup(root);
  }
  // The scratch left behind is inside `tmp`, which the run removes at exit.
  assertEqual(held.size, 2, `the fixture did not make both removals fail, so this proves nothing: ${JSON.stringify(results)}`);
  for (const [at, result] of results.entries()) {
    assertEqual(result.ok, false, `branch ${at + 1}: ${JSON.stringify(result)}`);
    assertEqual(result.reason, 'git-failed', `branch ${at + 1} did not report its git failure: ${JSON.stringify(result)}`);
  }
});

// Independent audit 2026-11-04, FP-001 (A-1): the reviewer's second test. The exit code is what the
// hook reads - 1 blocks, 2 goes to the posture, and the default posture allows - and nothing in the
// suite checked it for this case; only the audit's own regression test a1 did.
test('bin/gate.mjs exits 1, not 2, when the temp folder the index is read into is missing', () => {
  requireGit('the commit CLI over a real index');
  const root = makePassingProject();
  try {
    const git = (args) => {
      const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assertEqual(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    };
    git(fixtureInitArgs());
    git(['config', 'user.email', 'fixture@example.invalid']);
    git(['config', 'user.name', 'Fixture']);
    git(['add', '-A', '-f']);
    git(fixtureCommitArgs('the corpus'));
    writeText(path.join(root, 'src', 'app.js'), 'export const x = 1;\n');
    git(['add', 'src/app.js']);
    const missing = path.join(tempDir('fp-no-temp-cli-'), 'does-not-exist');
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--gate', 'commit', '--json'], {
      cwd: root, encoding: 'utf8',
      env: { ...process.env, TMPDIR: missing, TEMP: missing, TMP: missing, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') },
    });
    assertEqual(r.status, 1, `the hook would hand exit ${r.status} to the posture:\n${r.stdout}${r.stderr}`);
    const verdict = JSON.parse(r.stdout);
    assertEqual(verdict.verdict, 'block');
    assertEqual(verdict.allow, false);
    assert(/scratch-failed/.test(verdict.reason ?? ''), JSON.stringify(verdict.reason));
  } finally { cleanup(root); }
});
