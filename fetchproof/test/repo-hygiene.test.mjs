// Properties of the REPOSITORY, not of the kit's code.
//
// The defect these exist for: `research/raw/.diagnostics.jsonl` was tracked from this
// repository's first commit until 2026-09-20 — added in the very same commit as the
// `.gitignore` rule that excludes it. `.gitignore` only governs UNTRACKED files, so a
// path that reaches the index once is tracked forever, silently, no matter what the
// ignore file says.
//
// The consequence was small per occurrence and endless in aggregate: `bin/gate.mjs`
// appends a line to that file on every invocation, so every commit-gate run, every
// edit-gate run, and every verification left the working tree dirty. A read-only check
// that modifies the repository it is checking is a contradiction, and under branch
// protection it becomes an obstruction as well.
//
// Neither the kit's tests nor its own gate could see it: both judge the corpus, and this
// is a fact about git's index.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, describe, assert, fs, path, KIT_ROOT, requireGit, requireCapability, Unsupported, tempDir, fixtureInitArgs, LEAKED_GIT_CONTEXT } from './harness.mjs';
import { missingKitLines } from '../lib/scaffold.mjs';
// Read off the namespace, so a missing name fails its own test, not the file.
import * as core from '../lib/core.mjs';
import { parseTable, splitRow } from '../lib/corpus.mjs';

describe('repo-hygiene');

const REPO = path.resolve(KIT_ROOT, '..');

/** git, run in this repository. Returns null when git cannot answer. */
function git(args) {
  const result = spawnSync('git', ['-c', 'core.longpaths=true', ...args], {
    cwd: REPO, encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  if (result.error || result.status !== 0) return null;
  return String(result.stdout ?? '');
}

/**
 * Whether this checkout is a git repository at all, so the index-reading tests have
 * something to judge. A `git archive` tree (the ZIP download, CI's archive-tree job)
 * and a scaffolded copy have no `.git`, and there is genuinely nothing to check.
 *
 * `requireGit` comes FIRST, and it is the difference between a named UNSUP and a
 * silent pass. `git rev-parse` fails with the same shape for "git is not on PATH"
 * (spawn ENOENT, status null) as for "there is no repository here" (status 128), so
 * the old `if (!inGitRepo) return;` guard could not tell them apart: on a host with no
 * git every test in this file printed `ok` having asserted nothing - eleven green
 * lines over an unchecked repository, which is exactly the false green ADR-0021 and
 * the `Unsupported` mechanism exist to prevent (reproduced 2026-10-02, break-test:
 * `PATH` without git, `node fetchproof/bin/selftest.mjs`).
 *
 * No `.git` beside fetchproof/ is the one answer that skips. Inside SOME work tree is not
 * inside THIS repository's: a `git archive` tree or a ZIP unpacked under a folder that is
 * itself a repository - a monorepo, a home directory under git - is in that outer work tree,
 * where the kit's files are untracked, and its tests would describe it: "the fetch ledger is
 * not tracked", "no git hook is tracked", three red tests about a repository the kit is not in
 * (found 2026-10-02, break-test: the archive tree extracted into a scratch folder with a .git).
 *
 * Where there is one, git is asked whether this folder is the top of the work tree it is in -
 * `--show-prefix` answers the empty line there - so no spelling is compared, and a git that
 * cannot answer is UNSUP, naming its words. The realpaths compared before kept the spelling the
 * run was started with on Windows - a drive letter typed in lower case after `cd /d`, a folder
 * typed in another case in PowerShell - where git answers the disk's, and a checkout git trusts
 * only through the user's global `safe.directory`, which the run's scratch home hides, made git
 * refuse "dubious ownership": either way the checkout read as no repository, and the nine tests
 * that ask this printed ok having run no git check (the phase-2 review of the tests and harness,
 * round 2, 2026-11-13, finding 3; ADR-0183, amended 2026-11-13).
 */
function inRepository(repo = REPO, env = process.env) {
  requireGit("reading this repository's index");
  if (!fs.existsSync(path.join(repo, '.git'))) return false;
  const asked = spawnSync('git', ['-c', 'core.longpaths=true', 'rev-parse', '--is-inside-work-tree', '--show-prefix'], {
    cwd: repo, env, encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  const answer = String(asked.stdout ?? '').split('\n').map((line) => line.trim());
  if (!asked.error && asked.status === 0 && answer[0] === 'true' && answer[1] === '') return true;
  const words = String(asked.stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const said = asked.error ? `git did not answer (${asked.error.code ?? asked.error.message})`
    : asked.status !== 0 ? `git: ${words.find((line) => line.startsWith('fatal:')) ?? words.find((line) => line.startsWith('error:')) ?? words[0] ?? `exit ${asked.status}`}`
      : `git reads it as ${JSON.stringify(answer[1])} in another work tree`;
  throw new Unsupported('GIT-CANNOT-READ-CHECKOUT', `there is a .git beside fetchproof/ in ${repo}, and git does not read it as this repository (${said}), so its index cannot be checked here`);
}

/** Each path, with the ignore rule that matched it and the file that declared it. */
function whyIgnored(paths) {
  return paths.map((p) => {
    // `-v` prints `<source>:<line>:<pattern>`; `--no-index` because every offender here
    // is tracked, and check-ignore does not judge a tracked path without it.
    const why = git(['check-ignore', '-v', '--no-index', p]);
    return `${p}\n      ${why ? why.trim().split('\n').join('\n      ') : '(git could not say which rule matched)'}`;
  });
}

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 3: the guard above compared git's top level
// with this checkout's folder by their realpaths, and read any git failure as "no repository": a run started from the
// folder spelled in another case on Windows, or a checkout git refused under the run's scratch home, printed ok on the
// nine tests that ask it, having run no git check. A scratch repository asks it now, as the run would: known in any
// spelling of its folder - the drive letter in another case on Windows, a link to it elsewhere - and UNSUP, naming
// git's refusal, when git will not read it; a folder with no .git beside its fetchproof/ is the one answer that skips.
test('a checkout is known by what git says of its folder in any spelling, and one git will not read is UNSUP, never skipped', () => {
  requireGit('a scratch repository');
  const repo = tempDir('fp-hygiene-repo-');
  const made = spawnSync('git', fixtureInitArgs(), { cwd: repo, encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.equal(made.status, 0, made.stderr);
  fs.mkdirSync(path.join(repo, 'fetchproof'));
  assert.equal(inRepository(repo), true, 'a repository at its own top level was not known');
  const spelled = process.platform === 'win32'
    ? `${repo[0] === repo[0].toLowerCase() ? repo[0].toUpperCase() : repo[0].toLowerCase()}${repo.slice(1)}`
    : path.join(tempDir('fp-hygiene-link-'), 'repo');
  if (spelled !== repo && !fs.existsSync(spelled)) fs.symlinkSync(repo, spelled, 'dir');
  assert.equal(inRepository(spelled), true, `the repository spelled ${spelled} was taken for none`);
  const none = tempDir('fp-hygiene-none-');
  fs.mkdirSync(path.join(none, 'fetchproof'));
  assert.equal(inRepository(none), false, 'a folder with no .git was taken for a repository');
  // Another account's checkout, as git's own switch for it simulates one, trusted by no config the run reads.
  const home = tempDir('fp-hygiene-home-');
  const untrusted = { ...process.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, 'no-config'),
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home };
  const refused = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: repo, env: untrusted, encoding: 'utf8', timeout: 30_000, windowsHide: true });
  requireCapability(refused.status !== 0, 'GIT-OWNER-NOT-SIMULATED',
    'this git reads a checkout under GIT_TEST_ASSUME_DIFFERENT_OWNER=1 with no config trusting it, so a checkout git refuses cannot be made here');
  assert.throws(() => inRepository(repo, untrusted), (err) => err instanceof Unsupported && err.code === 'GIT-CANNOT-READ-CHECKOUT'
    && /dubious ownership/.test(err.reason), 'a checkout git refused was not reported as one it cannot read');
});

test('no ignored file is tracked', () => {
  if (!inRepository()) return;          // a scaffolded copy is not a git repository; nothing to check

  // `git ls-files -i -c --exclude-standard` lists exactly the contradiction: paths that
  // are in the index AND matched by an ignore rule.
  //
  // `core.excludesFile=` drops the USER-GLOBAL exclude file - `~/.config/git/ignore`, or
  // whatever `core.excludesFile` names. It is not a property of this repository, and it
  // used to turn this test red on a healthy one: a developer who globally ignores
  // `*.jsonl` got a failure over `docs/measurements/.../results.jsonl`, a tracked file
  // this repository's own .gitignore says nothing about, under a message telling them
  // to fix .gitignore (reproduced 2026-10-02, break-test, with `HOME` pointing at a
  // directory whose `.config/git/ignore` holds `*.jsonl`). The defect this test exists
  // for - `.diagnostics.jsonl` tracked AND matched by the repository's own .gitignore -
  // is still caught, because .gitignore is untouched by the override.
  // `.git/info/exclude` stays in scope: it is local to this repository, so a developer
  // can see and remove it.
  const listed = git(['-c', 'core.excludesFile=', 'ls-files', '-i', '-c', '--exclude-standard']);
  // `git()` answers null when git FAILED, and an empty list is the PASS here, so a git
  // that could not run used to look exactly like a repository with nothing to report.
  // Distinguish them: a check that could not run is not a pass (ADR-0021).
  assert.notEqual(listed, null,
    'git could not list this repository\'s index, so nothing was checked - fix git (a '
    + '30s timeout, a permission, or a "dubious ownership" refusal) and run again');
  const tracked = (listed ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

  assert.deepEqual(tracked, [],
    'these files are ignored by .gitignore and tracked anyway, so the ignore rule does '
    + 'nothing and they will keep appearing in every diff:\n  '
    // Name WHERE each one is ignored, so the cause is read rather than guessed at. A
    // `.gitignore` here is this repository's to fix; a `.git/info/exclude` is local to
    // this clone and is not. The plain list is in the diff below.
    + whyIgnored(tracked).join('\n  '));
});

test('the fetch ledger is tracked, and is NOT ignored', () => {
  if (!inRepository()) return;

  // The mirror of the test above. The ledger is the one dotfile under research/raw/ that
  // must travel — a corpus that arrives without it cannot pass its own gate. If a future
  // ignore rule swept it up with its neighbours, nothing else here would notice.
  const ledger = 'research/raw/.fetches.jsonl';
  const listed = (git(['ls-files', '--', ledger]) ?? '').trim();
  assert.equal(listed, ledger, `${ledger} is not tracked - the provenance chain would not travel`);

  // `--no-index` is load-bearing, not decoration. `git check-ignore` SKIPS tracked
  // paths unless it is given that flag - "tracked paths are not shown at all since
  // they are not subject to exclude rules" - and the ledger is tracked. Without it
  // this assertion answered "not ignored" for every rule anybody could write, so the
  // one regression it exists to catch (an ignore rule sweeping the ledger up with
  // its neighbours) sailed straight through. Reproduced 2026-10-02 (break-test):
  // deleting the `!research/raw/.fetches.jsonl` negation from .gitignore turned the
  // ledger into an ignored, tracked path, `git check-ignore -q` still exited 1, and
  // this test still printed `ok`.
  const ignored = git(['check-ignore', '-q', '--no-index', ledger]);
  assert.equal(ignored, null, `${ledger} is matched by an ignore rule; it is evidence and must travel`);

  // And the flag is still being passed. `-v` names the pattern that decided it; in a
  // healthy repository that is the negation in .gitignore, so a drop of `--no-index`
  // (empty output) and a positive rule (no `!`) both fail here rather than leaving a
  // check that cannot fail again.
  const decided = git(['check-ignore', '-v', '--no-index', ledger]);
  assert.match(decided ?? '', /:!research\/raw\/\.fetches\.jsonl\b/,
    `the ledger is decided by a positive ignore rule, or by nothing at all - the negation that keeps it travelling is gone:\n  ${decided ?? '(no output: git cannot answer, or --no-index was dropped)'}`);
});

test('the gate writes only to paths git is told to ignore', () => {
  // bin/gate.mjs appends to the diagnostics log on every run. That is acceptable ONLY
  // because the path is ignored; if the log ever moves somewhere tracked, every
  // verification starts dirtying the tree again and this test is the thing that says so.
  const source = fs.readFileSync(path.join(KIT_ROOT, 'bin', 'gate.mjs'), 'utf8');
  assert.ok(source.includes('recordDiagnostic'), 'the gate no longer records diagnostics; this test needs rewriting');

  if (!inRepository()) return;
  const ignored = git(['check-ignore', '-q', 'research/raw/.diagnostics.jsonl']);
  assert.notEqual(ignored, null,
    'the gate appends to research/raw/.diagnostics.jsonl on every invocation, and that '
    + 'path is no longer ignored - so every verification will dirty the working tree');
});

// ADR-0008 says "lib/gate.mjs contains no repo-specific path, pinned by test", and no test pinned
// it; the suite rule (ADR-0120) has since named this repository's folder for the kit there
// (independent audit 2026-11-04, FP-004 (A-5)). What holds is pinned now (ADR-0225): the folder is
// named once, as KIT_DIR, and every other use goes through it. The code paths this repository
// declares in research/kit.json all lie in that folder, so none of them is written into the gate:
// the map rule's guarded paths stay each project's configuration (ADR-0008).
test('lib/gate.mjs names this repository\'s folder for the kit once, as the suite rule\'s KIT_DIR', () => {
  const code = fs.readFileSync(path.join(KIT_ROOT, 'lib', 'gate.mjs'), 'utf8').split(/\r?\n/)
    .map((line, i) => ({ line, at: i + 1 }))
    .filter(({ line }) => !/^\s*(\/\/|\/?\*)/.test(line));   // comment lines say where things came from
  // The folder as a path: not the scratch folders' `fetchproof-` prefix, not a FETCHPROOF_ variable.
  const named = code.filter(({ line }) => /fetchproof(?!-)/.test(line)).map(({ line, at }) => `lib/gate.mjs:${at}  ${line.trim()}`);
  assert.equal(named.length, 1, `the folder is named outside KIT_DIR:\n  ${named.join('\n  ')}`);
  assert.match(named[0], /\sconst KIT_DIR = 'fetchproof';$/, named[0]);
});

// ADR-0226's own open item (2026-11-09): a process killed inside a stale-lock recovery leaves its
// claim beside the lock, `.fetches.lock.recover-<nonce>` - machine-local state as the lock is, and
// no rule here named it, so `git add research/` would commit one. Asked of git, not read from the
// files: at the root, and in every nested project, where the root's any-depth rule and the
// project's own one both cover it.
// So is what a command killed while it wrote a file leaves beside it, which no rule named either (Fable's review, 2026-12-24, F-83).
test('a recovery claim beside the collector\'s lock and a killed write\'s scratch are ignored here, at the root and in every nested project', () => {
  if (!inRepository()) return;
  const decisions = path.join(REPO, 'docs', 'decisions');
  const left = ['research/raw/.fetches.lock.recover-0123456789abcdef', 'research/.EVIDENCE.md.tmp-4321-0a1b2c3d'];
  const paths = [...left, ...fs.readdirSync(decisions)
    .filter((d) => fs.existsSync(path.join(decisions, d, 'research')))
    .flatMap((d) => left.map((rel) => `docs/decisions/${d}/${rel}`))];
  assert.ok(paths.length > left.length, 'no nested project was found to ask about');
  // check-ignore prints each ignored path as given, and exits 1 when none is.
  const ignored = new Set((git(['check-ignore', '--', ...paths]) ?? '').split('\n').map((l) => l.trim()).filter(Boolean));
  const kept = paths.filter((p) => !ignored.has(p));
  assert.deepEqual(kept, [], 'a file left here would be committed by `git add research/`');
});

test('the kit README has no parent-relative link, because it ships standalone', () => {
  // `install.mjs` deploys fetchproof/ to ~/.agents/fetchproof with its README. There
  // is no ~/.agents/README.md, so a `](../README.md)` link is broken for everybody using
  // the installed kit - which is everybody not reading the repository. Absolute URLs
  // resolve from both places; a relative one resolves from exactly one.
  const readme = path.join(KIT_ROOT, 'README.md');
  // There, or this test fails: it returned when the README was missing, though every checkout and every
  // deployed kit carries it (the fresh-eyes review of the test-runner fixes, 2026-11-09, finding 5).
  assert.ok(fs.existsSync(readme), 'fetchproof/README.md is not there, so no link in it was checked');
  const text = fs.readFileSync(readme, 'utf8');
  const broken = text.split('\n')
    .map((line, i) => ({ line, at: i + 1 }))
    .filter(({ line }) => /\]\(\.\.\//.test(line))
    .map(({ line, at }) => `README.md:${at}  ${line.trim()}`);

  assert.deepEqual(broken, [],
    'these links assume a parent directory that does not exist in a deployed kit:\n  ' + broken.join('\n  '));
});

test('no collector byproduct is tracked at any depth', () => {
  // `.gitignore` rules with a slash in them are anchored to the file that declares them,
  // so the root rules cover `research/raw/` and nothing else. A NESTED decision project
  // (ADR-0030) is covered by its own `.gitignore` - which protects it only once that
  // project is committed.
  //
  // The window between is real and it caught me: a byproduct written into a nested
  // project on one branch survives the switch away as an untracked orphan, because it was
  // ignored there and so was never removed. `git add -A` on a branch that has not got
  // the nested ignore file yet then commits it.
  //
  // This asserts the invariant rather than the rules: these four are machine-local state,
  // they are never evidence, and they must not be in the index anywhere - nor is a recovery
  // claim beside the lock (ADR-0226).
  if (!inRepository()) return;

  const byproducts = /(^|\/)\.(usage|diagnostics|failures)\.jsonl$|(^|\/)\.fetches\.lock(\.recover-[^/]*)?$|(^|\/)overrides\.log$/;
  const index = git(['ls-files']);
  // Same guard as above: null is "git could not answer", not "the index is empty".
  assert.notEqual(index, null,
    'git could not list this repository\'s index, so nothing was checked - fix git (a '
    + '30s timeout, a permission, or a "dubious ownership" refusal) and run again');
  const tracked = (index ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const offenders = tracked.filter((f) => byproducts.test(f));

  assert.deepEqual(offenders, [],
    'these are machine-local byproducts and must never be tracked:\n  ' + offenders.join('\n  '));
});

// Found 2026-09-28 (Arena break test 7): ADR-0081 added `research/overrides.log` to the
// template and every nested project, but the root got only the any-depth form, which
// missingKitLines does not read as the template's line - so doctor warned
// shape-kit-rules-missing on every clean checkout of this repository.
test('every project in this repository carries the template .gitignore rules', () => {
  if (!inRepository()) return;
  const repo = path.resolve(KIT_ROOT, '..');
  const decisions = path.join(repo, 'docs', 'decisions');
  const projects = [repo, ...fs.readdirSync(decisions).map((d) => path.join(decisions, d))
    .filter((d) => fs.existsSync(path.join(d, 'research')))];
  const gaps = projects.map((d) => [path.relative(repo, d) || '.', missingKitLines(d, '.gitignore')])
    .filter(([, missing]) => missing.length).map(([d, missing]) => `${d}: ${missing.join(', ')}`);
  assert.deepEqual(gaps, [], 'doctor warns shape-kit-rules-missing for:\n  ' + gaps.join('\n  '));
});

// Found 2026-09-28, break-test: the root .gitattributes was replaced with one line and
// the suite stayed green. That file is the shield for every body hash in every corpus -
// a capture's hash is taken over LF bytes, and a default Windows checkout (core.autocrlf)
// smudges them to CRLF, so each hash stops recomputing and handoff and preflight report
// the corpus as damaged when nothing is wrong with it. The template's copy is pinned
// (scaffold.test.mjs) and the remedy is documented (ADR-0062), but the repository's own
// pin lines could be deleted silently - the failure they guard only appears on the next
// Windows checkout, as six named blockers about hashes nobody touched.
test('every project in this repository carries the template .gitattributes pins', () => {
  if (!inRepository()) return;
  const repo = path.resolve(KIT_ROOT, '..');
  const decisions = path.join(repo, 'docs', 'decisions');
  const projects = [repo, ...fs.readdirSync(decisions).map((d) => path.join(decisions, d))
    .filter((d) => fs.existsSync(path.join(d, 'research')))];
  const gaps = projects.map((d) => [path.relative(repo, d) || '.', missingKitLines(d, '.gitattributes')])
    .filter(([, missing]) => missing.length).map(([d, missing]) => `${d}: ${missing.join(', ')}`);
  assert.deepEqual(gaps, [],
    'these projects lose every corpus body-hash on a default Windows checkout:\n  ' + gaps.join('\n  '));
});

test('the ADR log has one file per number, and the index names them all', () => {
  // `docs/adr/README.md` is what a reviewer reads BEFORE suggesting a decision - a
  // recorded one that is missing from the index gets re-proposed, and two files with the
  // same number make every reference to it ambiguous ("per ADR-0042" - which one?).
  // Nothing judged this: adding `0042-duplicate-number.md` beside the real 0042, or a new
  // ADR that never reaches the index, left the suite green (found 2026-09-28, break-test).
  // The realistic path is two branches each adding "the next ADR" and merging cleanly.
  // A link may REPEAT (rows refine and supersede each other in prose); a FILE may not.
  const dir = path.join(path.resolve(KIT_ROOT, '..'), 'docs', 'adr');
  const files = fs.readdirSync(dir).filter((f) => /^\d{4}-.*\.md$/.test(f));
  assert.ok(files.length >= 40, `expected a substantial ADR log, found ${files.length} files`);

  const byNumber = new Map();
  for (const f of files) {
    const list = byNumber.get(f.slice(0, 4)) ?? [];
    list.push(f);
    byNumber.set(f.slice(0, 4), list);
  }
  const forked = [...byNumber.entries()].filter(([, list]) => list.length > 1)
    .map(([n, list]) => `${n}: ${list.join(', ')}`);
  assert.deepEqual(forked, [], 'two ADRs share one number, so every reference to it is ambiguous:\n  ' + forked.join('\n  '));

  const index = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  const links = new Set([...index.matchAll(/\]\((\d{4}-[^)]+\.md)\)/g)].map((m) => m[1]));
  const unlisted = files.filter((f) => !links.has(f));
  assert.deepEqual(unlisted, [], 'these ADRs exist but are absent from docs/adr/README.md:\n  ' + unlisted.join('\n  '));
  const dangling = [...links].filter((f) => !fs.existsSync(path.join(dir, f)));
  assert.deepEqual(dangling, [], 'the index links ADRs that do not exist:\n  ' + dangling.join('\n  '));

  const brokenBodyLinks = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, href] of source.matchAll(/\]\(([^)]+)\)/g)) {
      const target = href.trim().replace(/^<|>$/g, '').split('#', 1)[0];
      if (!target || target.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(target)) continue;
      const decoded = decodeURIComponent(target);
      if (!fs.existsSync(path.resolve(dir, decoded))) brokenBodyLinks.push(`${file}: ${href}`);
    }
  }
  assert.deepEqual(brokenBodyLinks, [], 'the ADRs link files that do not exist:\n  ' + brokenBodyLinks.join('\n  '));
});

// The phase-2 review of the docs, round 2, 2026-12-23, finding 17: a reviewer reads the index before suggesting a decision,
// and seven rows did not name the later ADR that had decided otherwise.
test('the index row of an ADR that another supersedes names the other', () => {
  const dir = path.join(path.resolve(KIT_ROOT, '..'), 'docs', 'adr');
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
  const rows = new Map(read('README.md').split('\n').map((line) => [/^\| \[(\d{4})\]/.exec(line)?.[1], line]));
  const pairs = new Set();
  for (const name of fs.readdirSync(dir).filter((f) => /^\d{4}-.*\.md$/.test(f))) {
    const id = name.slice(0, 4);
    // The head: the title, the status and what stands beside them, each a line again where it was wrapped.
    const head = read(name).split('\n## ')[0].replace(/\n(?:[ \t]+|(?=[A-Za-z`"([]))/g, ' ');
    for (const [, older] of head.matchAll(/\bsupersedes?(?: in part)?\b[^.;]*?ADR-(\d{4})/gi)) if (older !== id) pairs.add(`${older} ${id}`);
    for (const [, later] of head.matchAll(/\bsuperseded(?: in part)? by \[?ADR-(\d{4})/gi)) if (later !== id) pairs.add(`${id} ${later}`);
  }
  assert.ok(pairs.size >= 20, `found ${pairs.size} superseding pairs - this test is looking in the wrong place`);
  const silent = [...pairs].map((pair) => pair.split(' ')).filter(([older, later]) => !new RegExp(`(?:ADR-|\\[)${later}\\b`).test(rows.get(older) ?? ''));
  assert.deepEqual(silent.map(([older, later]) => `row ${older} does not name ADR-${later}`), []);
});

// The phase-2 review of the docs, round 4, 2026-12-24, findings 21 and 9: four rows did not name a later ADR that had amended
// their record, one of them still giving the rule the amendment changed; and two records whose Date line lists their
// amendments left out the last. What an amendment is stands in the record's own head and headings, so both are read there. The row says
// which record changed the rule, and not only its number: one named the ADR that had superseded it in part for something else, and gave
// the old remedy (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 21).
test('the index row of an ADR says which ADRs amended or superseded it, by its Status, and a Date line that lists amendments lists each', () => {
  const dir = path.join(path.resolve(KIT_ROOT, '..'), 'docs', 'adr');
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
  const rows = new Map(read('README.md').split('\n').map((line) => [/^\| \[(\d{4})\]/.exec(line)?.[1], line]));
  const wrong = [];
  let named = 0;
  let listed = 0;
  for (const name of fs.readdirSync(dir).filter((f) => /^\d{4}-.*\.md$/.test(f))) {
    const id = name.slice(0, 4);
    const text = read(name);
    const head = text.split('\n## ')[0].replace(/\n(?:[ \t]+|(?=[A-Za-z`"([]))/g, ' ');
    // What stands in brackets says what each amendment changed, and may name other records.
    let bare = head;
    for (let left = null; left !== bare;) { left = bare; bare = bare.replace(/\([^()]*\)/g, ''); }
    const says = (rows.get(id) ?? '').split(/(?<=[.])\s/).filter((sentence) => /\b(?:amend|supersed)(?:ed|es|s)\b/i.test(sentence)).join(' ');
    for (const [, by] of bare.matchAll(/\b(?:amended|superseded)\b[^;:]*? by ([^;:]*)/gi)) {
      for (const [, later] of by.matchAll(/ADR-(\d{4})/g)) {
        named += 1;
        if (!says.includes(`ADR-${later}`)) wrong.push(`row ${id} does not say that ADR-${later} changed it`);
      }
    }
    const date = head.split('\n').find((line) => /^(?:- )?\*{0,2}Date:/.test(line)) ?? '';
    if (!/\bamended\b/i.test(date)) continue;
    listed += 1;
    const spans = [...date.matchAll(/(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/g)];
    for (const [, day] of text.matchAll(/^#{2,3} Amendment\b[^\n]*?(\d{4}-\d{2}-\d{2})/gm)) {
      if (!date.includes(day) && !spans.some(([, from, to]) => from <= day && day <= to)) wrong.push(`the Date line of ADR-${id} does not list ${day}`);
    }
  }
  assert.ok(named >= 10 && listed >= 15, `found ${named} amending ADRs and ${listed} Date lines - this test is looking in the wrong place`);
  assert.deepEqual([...new Set(wrong)], []);
});

// The phase-2 review of the docs, 2026-12-23, finding 22: a raw `|` in a row of the map's tables starts a new cell,
// and GitHub drops the cells past the header's, so sixteen rows showed part of their text or lost their ADR list.
test('no table row in docs/ARCHITECTURE.md has more cells than its header', () => {
  const lines = fs.readFileSync(path.join(REPO, 'docs', 'ARCHITECTURE.md'), 'utf8').split(/\r?\n/);
  let header = 0;
  let fence = false;
  let rows = 0;
  const over = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence || !line.startsWith('|')) header = 0;
    else if (header) {
      rows += 1;
      const cells = splitRow(line).length;
      if (cells > header) over.push(`line ${i + 1}: ${cells} cells under a header of ${header}`);
    } else if (/^\|[ :|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      header = splitRow(line).length;
      i += 1;
    }
  }
  assert.ok(rows > 100, `found ${rows} table rows in the map - this test is vacuous`);
  assert.deepEqual(over, [], 'GitHub drops the cells past the header\'s; escape a `|` that is text');
});

// The same review, finding 23: blank lines inside the ADR index ended its table at row 0028, so GitHub showed the
// other rows as running text, and the kit's own reader read no further.
test('the kit\'s table reader reads every row of docs/adr/README.md, two cells each', () => {
  const index = fs.readFileSync(path.join(REPO, 'docs', 'adr', 'README.md'), 'utf8');
  const listed = index.split(/\r?\n/).filter((line) => line.startsWith('| ['));
  const read = parseTable(index, ['ADR', 'Decision']);
  assert.deepEqual(read.problems.map((p) => `line ${p.line}: ${p.kind}`), []);
  assert.equal(read.rows.length, listed.length, 'the reader stops before the last row of the index');
  const wide = listed.filter((line) => splitRow(line).length !== 2).map((line) => line.slice(0, 40));
  assert.deepEqual(wide, [], 'rows of the index that are not two cells');
});

test('the ledger is still not swept up by the broader rules', () => {
  // The mirror of the test above, and the reason it is worded as a denylist of four names
  // rather than "ignore everything hidden under research/raw". The chain is evidence and
  // must travel - including in a nested project.
  if (!inRepository()) return;
  const ledgers = (git(['ls-files']) ?? '').split('\n').map((l) => l.trim())
    .filter((f) => f.endsWith('research/raw/.fetches.jsonl'));

  assert.ok(ledgers.length >= 1, 'no fetch ledger is tracked anywhere; the corpus cannot prove itself');
  for (const ledger of ledgers) {
    // `--no-index` for the same reason as above: every one of these is TRACKED, and
    // `git check-ignore` does not judge a tracked path without it.
    assert.equal(git(['check-ignore', '-q', '--no-index', ledger]), null, `${ledger} is matched by an ignore rule; it is evidence and must travel`);
  }
});

test('every shipped git hook is tracked executable', () => {
  // ADR-0001's defect, asserted where a contributor meets it rather than only in CI.
  //
  // `githooks/pre-commit` shipped as mode 100644. git SILENTLY SKIPS a hook without the
  // executable bit - no warning, no non-zero exit - so the gate that is supposed to
  // refuse a bad commit reports a clean one instead. The mode is a property of git's
  // INDEX, not of the working tree, so a `chmod +x` on disk does not fix it and nothing
  // in the kit's own code can observe it.
  //
  // The offline suite checks this on Linux runners, which is a real guard but a late one:
  // the author's machine, and Windows, cannot see the regression before it is pushed.
  // Here it fails in `selftest`, which is the command the contributing docs name.
  if (!inRepository()) return;      // a scaffolded copy has no index to read modes from

  const hooks = (git(['ls-files', '-s', '--', 'fetchproof/githooks']) ?? '')
    .split('\n').map((l) => l.trim()).filter(Boolean)
    .map((line) => {
      const [meta, file] = line.split('\t');
      return { mode: meta.split(/\s+/)[0], file };
    });

  assert.ok(hooks.length >= 1, 'no git hook is tracked; this test would pass vacuously');

  const notExecutable = hooks.filter((h) => h.mode !== '100755').map((h) => `${h.file} is mode ${h.mode}`);
  assert.deepEqual(notExecutable, [],
    'git SKIPS a non-executable hook without saying so, which reports a bad commit as clean.\n'
    + '  fix: git update-index --chmod=+x <path>\n  ' + notExecutable.join('\n  '));
});

// ADR-0116: the kit has one version, KIT_VERSION, and everything that states a version reads it.
// The MCP server announced 1.0.0 while nothing else named a version at all, so a tag, the
// server and the changelog could each say something different.
test('one kit version: the MCP server, doctor and the changelog all state KIT_VERSION', async () => {
  const { KIT_VERSION } = await import('../lib/core.mjs');
  const { SERVER_INFO } = await import('../lib/mcp.mjs');
  assert.match(KIT_VERSION ?? '', /^\d+\.\d+\.\d+$/, `KIT_VERSION is not a version: ${KIT_VERSION}`);
  assert.equal(SERVER_INFO.version, KIT_VERSION, 'the MCP server announces a different version');
  const changelog = fs.readFileSync(path.join(KIT_ROOT, '..', 'CHANGELOG.md'), 'utf8');
  assert.match(changelog, new RegExp(`^## ${KIT_VERSION.replace(/\./g, '\\.')} `, 'm'), 'the changelog has no entry for this version');
  const doctor = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'doctor.mjs'), '--json'], { cwd: KIT_ROOT, encoding: 'utf8' });
  assert.equal(JSON.parse(doctor.stdout).kitVersion, KIT_VERSION, 'doctor does not report the version it is');
});

// #297 (2026-10-17): ten `lib/` exports were referenced nowhere - not by a command, a hook, a
// test or another module - and two of them were named in the architecture map as part of
// their module's contract (`stagedPathsFromStdin`, `PROTOCOL_VERSION`) while the shipped code
// did the work another way. An export nothing calls is surface the freeze (ADR-0117) is meant
// to keep from growing, and a map row that names one misdirects its reader. This reads the
// files, not git's index, so it judges an archive tree the same way.
const UNREFERENCED_ON_PURPOSE = new Map([
  // ADR-0012's register of retired names: a future rename adds the old name here, and the
  // ADR's procedure names these constants. Nothing reads them yet.
  ['RETIRED_FLAGS', 'ADR-0012 register of retired CLI flags'],
  ['RETIRED_PROJECT_SKILL_DIRS', 'ADR-0012 register of retired project skill folders'],
]);

test('every lib/ export is referenced somewhere besides its own definition', () => {
  const THIS_FILE = fileURLToPath(import.meta.url);
  const counts = new Map();
  const readable = /\.(mjs|js|cjs|py|sh|ya?ml|html|json)$/;
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      // githooks carry no extension; every other file is judged by its type.
      if (!readable.test(entry.name) && path.basename(dir) !== 'githooks') continue;
      // This file names the removed exports in prose; it is no reference to them.
      if (full === THIS_FILE) continue;
      let text;
      try { text = fs.statSync(full).size > 4 * 1024 * 1024 ? '' : fs.readFileSync(full, 'utf8'); } catch { continue; }
      for (const word of text.match(/[A-Za-z_$][\w$]*/g) ?? []) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
  };
  for (const part of ['lib', 'bin', 'hooks', 'githooks', 'test', 'panel', 'conformance']) walk(path.join(KIT_ROOT, part));
  walk(path.join(REPO, '.github'));

  const lib = path.join(KIT_ROOT, 'lib');
  const unused = [];
  for (const file of fs.readdirSync(lib).filter((f) => f.endsWith('.mjs'))) {
    const text = fs.readFileSync(path.join(lib, file), 'utf8');
    for (const [, name] of text.matchAll(/^export\s+(?:async\s+)?(?:function\s*\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if ((counts.get(name) ?? 0) < 2 && !UNREFERENCED_ON_PURPOSE.has(name)) unused.push(`lib/${file}: ${name}`);
    }
  }
  assert.deepEqual(unused, [], `exported and referenced nowhere else - delete it, or call it:\n  ${unused.join('\n  ')}`);
});

// Independent audit 2026-11-04, FP-040 (C-3): eight test bodies ended early on a platform or on a
// capability and printed ok having asserted nothing there, against fetchproof/README.md's "never a
// silent skip"; four more of the same shapes have been found since. Each now asserts on every
// platform, or reports UNSUP through requireSymlink. This reads every test file for the two shapes:
// a return under a condition on process.platform, and a symlink made in a try whose catch takes the
// host's refusal in silence - the job requireSymlink does by name.
test('no test returns early on a platform, or swallows a symlink the host refuses', () => {
  const dir = path.join(KIT_ROOT, 'test');
  const found = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
    fs.readFileSync(path.join(dir, name), 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '');   // a comment, not the `//` of a URL
      const platformReturn = /\bif\s*\([^)]*process\.platform[^)]*\)\s*\{?\s*return\b/.test(code);
      const swallowedLink = /symlinkSync\(/.test(code) && /\bcatch\b/.test(code);
      if (platformReturn || swallowedLink) found.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, [], `a test that cannot run its case here must say so - an assertion this platform can make, or UNSUP (requireSymlink, requireCapability) for what this host lacks:\n  ${found.join('\n  ')}`);
});

// The phase-2 review of the tests and harness, round 6, 2026-12-23, finding 1: seven tests asked which platform this is as
// a capability - `requireCapability(windowsSh(), ...)`, `requireCapability(process.platform !== 'win32', ...)` - so each
// reported UNSUP on its other platform, on every host of it. CI never waives UNSUP (ADR-0108), so no leg of it could pass
// whatever the code did, and by hand no host got a full pass. A capability is what one host of a platform has and another
// lacks; a test one platform alone can make asserts what the other does, and returns after that. This reads every test file
// for the question, asked where it stands or through a name the file gives it, as requireCapability's first argument or as
// the condition a thrown Unsupported stands under.
test('no test asks which platform this is as a capability, which every host of the other one lacks', () => {
  const dir = path.join(KIT_ROOT, 'test');
  const question = /\bprocess\.platform\b|\bos\.(?:platform|type)\(|\buname\b/;
  const found = [];
  let read = 0;
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
    const lines = fs.readFileSync(path.join(dir, name), 'utf8').split('\n').map((line) => line.replace(/(^|\s)\/\/.*$/, ''));
    const names = lines.map((line) => /^\s*(?:const|let|function)\s+(\w+)\b(.*)$/.exec(line)).filter((m) => m && question.test(m[2])).map((m) => m[1]);
    const asks = (text) => question.test(text) || names.some((alias) => new RegExp(`\\b${alias}\\b`).test(text));
    lines.forEach((line, i) => {
      const first = /\brequireCapability\((.*?), *['"`][\w-]+['"`]/.exec(line)?.[1] ?? /\bif\s*\((.*)\)\s*\{?\s*throw new Unsupported\(/.exec(line)?.[1];
      if (first === undefined) return;
      read += 1;
      if (asks(first)) found.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.ok(read > 50, `read ${read} capability questions - this test is vacuous`);
  assert.deepEqual(found, [], `these are UNSUP on every host of one platform, and CI never waives UNSUP - assert what that platform does, and return:\n  ${found.join('\n  ')}`);
});

/** The kit's own modules, each line as `{ where, code }` with its comment taken off. */
function kitCode() {
  return ['lib', 'lib/release', 'bin', 'hooks'].flatMap((folder) => fs.readdirSync(path.join(KIT_ROOT, folder)).filter((name) => name.endsWith('.mjs')).sort()
    .flatMap((name) => fs.readFileSync(path.join(KIT_ROOT, folder, name), 'utf8').split('\n')
      .map((line, i) => ({ where: `${folder}/${name}:${i + 1}`, code: /^\s*(?:\*|\/\*)/.test(line) ? '' : line.replace(/(^|\s)\/\/.*$/, '') }))));
}

// The phase-2 review of the tests and harness, round 7, 2026-12-23, findings 1, 4, 7 and 8. The names by which a shell gives
// git another repository were on two lists, in the gate and in the edit hook, both without GIT_REFERENCE_BACKEND, and
// auto-collect and the panel's guard of a key had none: a panel started under a dotfiles GIT_DIR pushed a collection to the
// dotfiles' remote. One list now, core.mjs's, and the harness's wider one holds it. And a trace of git's, or
// GIT_REDIRECT_STDERR, changes what git writes, so every git whose words are read is asked in `askingGit`'s environment
// (ADR-0296); the two that are not are judged by their exit status alone.
test("the kit keeps one list of the names that give git another repository, and asks every git whose words it reads without a trace or a redirect", () => {
  const { REPOSITORY_NAMES, askingGit } = core;
  assert.ok(Array.isArray(REPOSITORY_NAMES) && typeof askingGit === 'function', 'core.mjs has no such list, or no environment to ask git in');
  assert.deepEqual(REPOSITORY_NAMES.filter((name) => !LEAKED_GIT_CONTEXT.includes(name)), [], 'the harness leaves these to the suite');
  const own = Object.fromEntries(REPOSITORY_NAMES.map((name, i) => [i % 2 ? name.toLowerCase() : name, 'x']));
  const noise = { GIT_TRACE: '1', git_trace2_event: '1', Git_Redirect_Stderr: '2>&1' };
  const kept = { PATH: 'x', GIT_AUTHOR_NAME: 'x', GIT_CEILING_DIRECTORIES: 'x' };
  assert.deepEqual(askingGit(REPOSITORY_NAMES, { ...own, ...noise, ...kept }), kept);
  assert.deepEqual(askingGit([], { ...own, ...noise, ...kept }), { ...own, ...kept }, 'a name nobody asked out was taken');

  const lines = kitCode();
  const lists = lines.filter(({ where, code }) => !where.startsWith('lib/core.mjs') && REPOSITORY_NAMES.some((name) => name !== 'GIT_DIR' && new RegExp(`['"\`]${name}['"\`]`).test(code)));
  assert.deepEqual(lists.map(({ where, code }) => `${where}: ${code.trim()}`), [], 'a list of its own: take REPOSITORY_NAMES');
  const byStatus = { 'lib/doctor.mjs': 'ls-files', 'lib/runtime.mjs': '--version' };
  const asks = lines.filter(({ code }) => /\(\s*'git'\s*,/.test(code));
  assert.ok(asks.length >= 8, `only ${asks.length} calls of git found - this test is vacuous`);
  const loose = asks.filter(({ where, code }) => !/\b(?:askingGit|gitEnv)\(|\bindexEnv\b/.test(code) && !code.includes(`'${byStatus[where.split(':')[0]]}'`));
  assert.deepEqual(loose.map(({ where, code }) => `${where}: ${code.trim()}`), [], 'git is asked here in whatever environment the shell gave: ask it in askingGit()');
});

// The phase-2 review of the collection, 2026-12-26, F1: each module started its own `git`, by its bare name, and Windows looks
// for that in the folder it is started in, the project's, before it looks on PATH. One module knows better, and a start that
// goes past it is the hole again (ADR-0309).
test('one module of the kit starts programs, and every other takes that from it', () => {
  const lines = kitCode();
  const own = lines.filter(({ where, code }) => !where.startsWith('lib/programs.mjs') && /child_process/.test(code));
  assert.deepEqual(own.map(({ where, code }) => `${where}: ${code.trim()}`), [], 'take spawn, spawnSync or execFileSync from lib/programs.mjs');
  assert.ok(lines.filter(({ code }) => /^import .*programs\.mjs';$/.test(code)).length >= 16, 'this test is looking in the wrong place');
});

// The phase-2 review of the tests and harness, round 7, 2026-12-23, finding 13: Python is looked for once, before the
// runner's home moves, as an install manager asked under the scratch home has none there and could make one (ADR-0123,
// amended 2026-12-23), and one test asked by name after that, in every full run. This reads every test file for a look of
// its own: `checkPython`, or `requireRuntime` asked for a python, with no stand-in `run`, or a python started by its bare
// name. `findPython` and `requirePython` answer from the one look.
test('no test looks for a python of its own once the home has moved', () => {
  const dir = path.join(KIT_ROOT, 'test');
  const found = [];
  let read = 0;
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8').split('\n').map((line) => line.replace(/(^|\s)\/\/.*$/, '')).join('\n');
    for (const call of text.matchAll(/\b(checkPython|requireRuntime|spawn|spawnSync|execFile|execFileSync)\(/g)) {
      let end = call.index + call[0].length;
      for (let open = 1; open > 0 && end < text.length; end += 1) open += { '(': 1, ')': -1 }[text[end]] ?? 0;
      const given = text.slice(call.index + call[0].length, end - 1);
      const kitsOwn = /^(?:check|require)/.test(call[1]);
      if (kitsOwn) read += 1;
      const looks = kitsOwn ? !/\brun\b/.test(given) && (call[1] === 'checkPython' || /\bpython\b(?!: false)/.test(given)) : /^\s*['"`](?:python[\d.]*|py)(?:\.exe)?['"`]/.test(given);
      if (looks) found.push(`${name}:${text.slice(0, call.index).split('\n').length}: ${call[0]}${given.split('\n').join(' ').slice(0, 80)}`);
    }
  }
  assert.ok(read > 10, `read ${read} calls - this test is vacuous`);
  assert.deepEqual(found, [], `give the check a stand-in \`run\`, or ask the harness (findPython, requirePython):\n  ${found.join('\n  ')}`);
});

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 4: three scans of the workflows folder
// picked its `.yml` files only, where GitHub runs a `.yaml` workflow too, so one named so went unscanned and the tests
// that say "no workflow prints a secret", "passes a flag its entrypoint does not accept" and "uses the falsy-ternary
// footgun" printed ok; the folder's other scans read both. A test that picks files by that extension names both.
test('every test that picks workflow files by their extension reads .yaml as well as .yml', () => {
  const dir = path.join(KIT_ROOT, 'test');
  const ymlOnly = ["endsWith('", ".yml')"].join('');
  const found = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.mjs')).sort()) {
    fs.readFileSync(path.join(dir, name), 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '');
      if (code.includes(ymlOnly) && !code.includes('.yaml')) found.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, [], `these read a workflow named .yml and skip one named .yaml, which GitHub runs as well:\n  ${found.join('\n  ')}`);
});
