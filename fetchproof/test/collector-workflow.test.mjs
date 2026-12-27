// Properties of the collector workflow, asserted offline.
//
// This file exists because the thing it checks cannot be checked any other way that is
// affordable. `collect.yml` spends real credits, so it is never run in ordinary CI - and
// a workflow nobody runs is a workflow whose regressions nobody sees. Every property
// below is one a reader would have to hold in their head while reviewing the YAML, which
// is exactly the kind of thing that survives one review and dies at the next.
//
// Text, not a parsed document: the kit has no dependencies and therefore no YAML parser,
// and writing one to test a config file would be a larger risk than the file. The same
// approach already guards `live-collection.yml` in architecture-map.test.mjs.
//
// Comments are stripped before every scan. A rule that matched its own explanation would
// be a rule that passes because somebody described the danger, which is how the structural
// guard in this repository first fooled itself.

import { test, describe, assert, fs, path, KIT_ROOT, tempDir } from './harness.mjs';
import { spawnSync } from 'node:child_process';
import { DEPTH_SCRAPES } from '../lib/research-run.mjs';
import { SUITE_TIMEOUT_MS } from '../lib/gate.mjs';

describe('collector-workflow');

const REPO = path.resolve(KIT_ROOT, '..');
const WORKFLOWS = path.join(REPO, '.github', 'workflows');
const COLLECTOR = path.join(WORKFLOWS, 'collect.yml');

const yaml = fs.existsSync(COLLECTOR) ? fs.readFileSync(COLLECTOR, 'utf8') : null;

/** The lines that actually execute: comments explain, they do not run. */
function executable(text) {
  return text.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
}

const body = yaml === null ? '' : executable(yaml);

/** Index of the first line matching `re`, or -1. Used for ordering assertions. */
function lineOf(text, re) {
  return text.split('\n').findIndex((line) => re.test(line));
}

/**
 * The scope-canary job on its own: everything from `jobs:` up to the `collect:` job.
 *
 * Sliced out rather than searched whole, because the canary's defining property is a
 * NEGATIVE - it must not declare an environment - and a negative asserted against the
 * whole file would pass for the wrong reason the moment any job declared one.
 */
function canaryJob() {
  const jobs = body.slice(body.indexOf('\njobs:'));
  const end = jobs.indexOf('\n  collect:');
  return end === -1 ? jobs : jobs.slice(0, end);
}

test('the collector workflow exists', () => {
  assert.ok(yaml !== null, '.github/workflows/collect.yml is missing; every test below is vacuous without it');
});

// ---------------------------------------------------------------- the environment

test('collection runs in the environment that holds its key', () => {
  assert.ok(/^\s*environment:\s*research-collection\s*$/m.test(body),
    'the job must declare `environment: research-collection` - it keeps the key from every job that does not, '
    + 'and any protection rule its owner sets is there');
  // Any branch's workflow may name it, so the set-up an operator follows admits main alone (the review from six points of view, 2026-12-24, F-119).
  const readme = fs.readFileSync(path.join(REPO, 'README.md'), 'utf8').split(/\s+/).join(' ');
  assert.match(readme, /Under \*\*Deployment branches and tags\*\* choose \*\*Selected branches and tags\*\* and add `main`/);
  assert.doesNotMatch(readme, /only the collector can read/);
});

test('a missing or auto-created environment stops the run BEFORE it spends', () => {
  // GitHub does not fail a workflow that names an environment which does not exist: it
  // CREATES one, with no protection rules and no secrets. So after a typo in the environment
  // name, or with the environment deleted, the run would go on in an empty one. The marker
  // variable is what notices - an auto-created environment has no variables.
  assert.ok(body.includes('vars.FETCHPROOF_COLLECTION_ENV'),
    'nothing checks that the environment actually exists, so after a typo in its name the run '
    + 'would go on in an empty one GitHub created, without the rules its owner set');

  const marker = lineOf(body, /vars\.FETCHPROOF_COLLECTION_ENV/);
  const spends = lineOf(body, /bin\/research\.mjs/);
  assert.ok(marker !== -1 && spends !== -1 && marker < spends,
    'the environment check must run before the first step that can spend a credit');
});

// The phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 5: the README's steps admit main alone to the environment
// that holds the key. What a run prints to somebody whose environment is empty did not, and nor did the live test's table: a key put there
// by them is read by whoever can push a branch (ADR-0033, amended).
test('whatever has somebody put a key in an environment has him admit main alone to it', () => {
  const silent = [];
  let fixes = 0;
  for (const name of fs.readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file))) {
    // What a step prints before it stops the run.
    for (const step of fs.readFileSync(path.join(WORKFLOWS, name), 'utf8').split(/^\s*exit 1$/m)) {
      const printed = step.split('\n').filter((line) => /^\s*echo "/.test(line)).join('\n');
      if (!printed.includes('Settings > Environments >')) continue;
      fixes += 1;
      if (!/Settings > Environments >[^]*Set its Deployment branches and tags to main alone/.test(printed)) silent.push(`${name}: ${printed.trim().split('\n')[0]}`);
    }
  }
  assert.ok(fixes >= 6, `found ${fixes} fixes that name an environment - this test is looking in the wrong place`);
  const tables = fs.readFileSync(path.join(KIT_ROOT, 'README.md'), 'utf8').split(/^\| in environment /m).slice(1).map((text) => text.split(/^#/m)[0]);
  assert.equal(tables.length, 2, 'the kit README describes the environments of the collector and of the live test');
  silent.push(...tables.filter((text) => !/Admit `main` alone under[^.]*\*\*Deployment branches and tags\*\*/i.test(text)).map((text) => text.split('\n')[0]));
  assert.deepEqual(silent, []);
});

// The phase-2 review of the docs, round 3, 2026-12-23, finding 6: the environment step's fix ended "and add the required
// reviewers", and the steps before it spoke of an approval gate. The kit sets none: with one, every dispatched run waits for a
// person, an agent's too.
test('no line a workflow prints, and no name it shows, asks for a reviewer or speaks of an approval that is not there', () => {
  for (const name of fs.readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file))) {
    const shown = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8')).split('\n')
      .filter((line) => /\becho\b|console\.|\bname:/.test(line));
    assert.ok(shown.length, `${name}: read no line it prints, so this proves nothing`);
    assert.deepEqual(shown.filter((line) => /reviewer|approval gate|without approval|\bapproved this\b/i.test(line)), [], name);
  }
  const fix = body.slice(body.indexOf('did not supply FETCHPROOF_COLLECTION_ENV'), body.indexOf('environment marker present'));
  for (const needed of ['FIRECRAWL_API_KEY', 'FETCHPROOF_COLLECTION_ENV = research-collection']) {
    assert.ok(fix.includes(needed), `the fix it prints for an environment that is not set up leaves out ${needed}`);
  }
});

test('the credential is required, and required before anything is spent', () => {
  assert.ok(body.includes('secrets.FIRECRAWL_API_KEY'), 'the collector needs the metered credential');

  const checked = lineOf(body, /FIRECRAWL_API_KEY:-\}/);
  const spends = lineOf(body, /bin\/research\.mjs/);
  assert.ok(checked !== -1, 'nothing checks the credential is non-empty');
  assert.ok(checked < spends, 'the credential check must run before collection, not alongside it');
});

test('there is no keyless fallback: a missing credential fails rather than degrading', () => {
  // The temptation is a `transport: http-keyless` fallback so the run "still works". It
  // would return a quietly worse corpus under the same artifact name, and the person who
  // asked for research would have no way to tell. A refusal is the honest answer.
  assert.ok(!/http-keyless/.test(body),
    'the collector offers a keyless route; a missing credential must refuse, not silently collect a worse corpus');
  assert.ok(/FETCHPROOF_TRANSPORT:\s*firecrawl-cli/.test(body),
    'the collector should pin the metered transport rather than letting a probe choose');
});

test('the credential is never echoed, written, or put on a command line', () => {
  const lines = body.split('\n').filter((l) => l.includes('FIRECRAWL_API_KEY'));
  for (const line of lines) {
    assert.ok(!/echo\s+["']?\$\{?FIRECRAWL_API_KEY/.test(line), `the credential is echoed: ${line.trim()}`);
    assert.ok(!/>\s*\S*\.env/.test(line), `the credential is written to a file: ${line.trim()}`);
    assert.ok(!/--api-key|--key\b/.test(line), `the credential is put on a command line: ${line.trim()}`);
  }
});

// ---------------------------------------------------------------- injection

test('no workflow interpolates a dispatch input into a shell script', () => {
  // `${{ inputs.topic }}` inside a `run:` block is TEXTUAL SUBSTITUTION performed before
  // the shell sees the script, so a topic containing a backtick or $(...) executes on the
  // runner. Inputs must arrive through `env:` and be read as variables.
  //
  // Checked across every workflow, not only the collector: this is the class of defect,
  // and the next workflow to be added is the one most likely to reintroduce it.
  const offenders = [];
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
    let inRun = false;
    let runIndent = 0;
    for (const line of text.split('\n')) {
      const indent = line.length - line.trimStart().length;
      if (/^\s*run:\s*\|?\s*$/.test(line)) { inRun = true; runIndent = indent; continue; }
      if (inRun && line.trim() && indent <= runIndent) inRun = false;
      if (!inRun) continue;
      const m = line.match(/\$\{\{\s*(inputs\.[A-Za-z0-9_]+|github\.event\.inputs\.[A-Za-z0-9_]+)/);
      if (m) offenders.push(`${name}: ${line.trim()}`);
    }
  }
  assert.deepEqual(offenders, [],
    'a dispatch input is substituted into a shell script; pass it through `env:` instead:\n  '
    + offenders.join('\n  '));
});

test('the candidate pool is WIDER than the page budget, or ranking decides nothing', () => {
  // `limit` is how many results the search is asked for; `perQuery` is how many survive
  // selectCandidates' ranked slice. Setting both to max_pages made them equal, so the slice
  // kept everything the search returned and `rankCandidate` - the preferred-domain bonus,
  // the docs/terms bonuses, the blog and forum penalty - could not affect a single
  // collection on the dispatched path.
  //
  // Measured on job-0922h: "searched firecrawl-cli 8 -> 8 distinct", max_pages 8, all 8
  // collected, seven of them off topic. Ranking was inert, and had been since perQuery was
  // raised to max_pages to fix a different bug - a fix that widened breadth and destroyed
  // selection in the same line.
  //
  // Widening is not free: Firecrawl bills 2 credits for every 10 results (the phase-2 review of
  // the docs, round 2, 2026-12-23, finding 4). The pages stay bounded by maxScrapes and perQuery.
  const limit = body.match(/plan\.limit\s*=\s*([^;]+);/);
  const perQuery = body.match(/plan\.perQuery\s*=\s*([^;]+);/);
  assert.ok(limit && perQuery, 'the workflow no longer writes both plan.limit and plan.perQuery');
  assert.ok(/\*\s*[2-9]|Math\.max\([^)]*\*/.test(limit[1]),
    `plan.limit must be a MULTIPLE of the page budget, or the funnel is flat: ${limit[1].trim()}`);
  assert.ok(!/^\s*Number\(process\.env\.MAX_PAGES\)\s*$/.test(limit[1]),
    'plan.limit equals the page budget, which is the flat funnel this test exists to prevent');
});

// The phase-2 review of the docs, round 2, 2026-12-23, finding 4: QUICKSTART gave two credits a search, whatever the
// collector asked for. The numbers come from collect.yml's own line and the kit's estimator, so neither can move alone.
test('QUICKSTART and the kit README price a search of the collector as the kit estimates it', async () => {
  const { searchCredits } = await import('../lib/firecrawl.mjs');
  const asks = body.match(/plan\.limit\s*=\s*([^;]+);/)?.[1];
  const most = (pages) => searchCredits(new Function('process', `return ${asks}`)({ env: { MAX_PAGES: String(pages) } }));
  const usual = Number(yaml.match(/      max_pages:\r?\n(?:        .*\r?\n)*?        default: '(\d+)'/)?.[1]);
  const ceiling = Number(body.match(/"\$MAX_PAGES" -gt (\d+)/)?.[1]);
  assert.ok(usual > 0 && ceiling > usual && most(ceiling) > most(usual), `read ${usual} and ${ceiling} pages from collect.yml`);
  const page = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8').replace(/\s+/g, ' ');
  assert.match(page('QUICKSTART.md'), new RegExp(`up to ${most(usual)} credits a search at the default ${usual} pages, up to ${most(ceiling)} at ${ceiling}\\b`));
  assert.match(page('fetchproof/README.md'), new RegExp(`up to ${most(ceiling)} credits a search at ${ceiling}\\b`));
});

test('the dispatcher can supply the real queries, and nothing guesses how to split a topic', () => {
  // A topic is a DESCRIPTION. Used verbatim as the one search string it returns the words
  // rather than the subject when those words are common - three corpora here came back
  // mostly noise that way ("input", "data retention", "regulation").
  //
  // The caller knows the question, so the caller may state it. What must NOT appear is a
  // heuristic that splits a topic into queries by itself: four such heuristics have been
  // measured and rejected in this repository, and a fifth invented here would be the same
  // mistake in a place nobody tests, because this workflow costs money to run.
  assert.match(body, /process\.env\.QUERIES/, 'the workflow ignores dispatched queries');
  assert.match(body, /QUERIES: \$\{\{ inputs\.queries \}\}/, 'and they must arrive through env, like every other input');
  assert.match(body, /plan\.prefer = /, 'preferred domains are the other half - the page that OWNS the fact');

  // Falling back to the topic keeps every dispatch that predates these inputs working.
  assert.match(body, /supplied\.length[\s\S]{0,200}the dispatched topic/,
    'without supplied queries the topic must still be used, or old dispatches break');
});

test('collect.yml counts its own dispatch inputs, and stays under the most GitHub documents', () => {
  // Above that number a dispatch fails for every caller, so the next input should be a decision, not a surprise.
  // The comment counted seven under a ceiling of "probably ten" with nine declared, and this test held them to the
  // ten (the phase-2 review of the docs, round 3, 2026-12-23, finding 21).
  const inputs = body.slice(body.indexOf('    inputs:'), body.indexOf('run-name:'))
    .split('\n').filter((line) => /^      [a-z_]+:$/.test(line)).map((line) => line.trim());
  const [, said, most] = yaml.match(/# (\d+) INPUTS OF (\d+)\b/) ?? [];
  assert.equal(Number(said), inputs.length, `collect.yml's comment does not count the inputs it declares: ${inputs.join(' ')}`);
  assert.ok(inputs.length <= Number(most), `${inputs.length} dispatch inputs, and GitHub allows ${most}`);
});

test('a dispatched prior is registered BEFORE the collect step, or it is worthless', () => {
  // The ordering this whole mechanism rests on, pinned at the one place it could silently
  // invert. `bin/prior.mjs` refuses after the first scrape, so a registration step that
  // drifted below `collect` would not corrupt anything - it would simply stop working, on
  // a workflow nobody runs in CI because it spends real money.
  //
  // This exists because the local mechanism was nearly useless without the remote one: the
  // runner scaffolds its own project with an empty ledger, so a prior registered on the
  // operator's machine cannot reach the corpus that comes back, and every corpus in this
  // repository since the remote collector shipped was collected on this path.
  const register = lineOf(body, /bin\/prior\.mjs/);
  const collect = lineOf(body, /bin\/research\.mjs/);
  assert.ok(register !== -1, 'the collector never registers a dispatched prior');
  assert.ok(collect !== -1, 'the collector never collects');
  assert.ok(register < collect,
    'the prior is registered after collection starts, where bin/prior.mjs refuses it');
  assert.match(body, /if: inputs\.prior != ''/, 'the step must be skipped when no prior was dispatched');
});

test('the prior reaches node through the environment, like the topic', () => {
  // Same class of defect as the topic, and the same remedy - covered generally by the
  // interpolation test above, asserted positively here so the intended shape is pinned
  // rather than merely the absence of the wrong one.
  const step = body.slice(body.indexOf('register the prior'));
  assert.match(step.slice(0, 600), /PRIOR: \$\{\{ inputs\.prior \}\}/);
  assert.match(step.slice(0, 900), /process\.env\.PRIOR/);
});

// ---------------------------------------------------------------- what the names disclose

test('the topic is not in the run name', () => {
  const runName = (body.match(/^run-name:.*$/m) ?? [''])[0];
  assert.ok(runName, 'the workflow should set an explicit run-name rather than inheriting one');
  assert.ok(!/inputs\.topic|event\.inputs\.topic/.test(runName),
    `the run name carries the topic, and a run listing is readable by an anonymous caller on a public repository: ${runName}`);
});

test('the artifact name is derived from the caller reference or the run id, never the topic', () => {
  // The whole STEP, not the one line: the name is assembled from a shell variable set a
  // line earlier, and a single-line assertion would either miss the derivation or pin the
  // exact spelling of it. What matters is that no ingredient is the topic.
  const steps = body.split(/\n      - /);
  const naming = steps.filter((s) => s.includes('ARTIFACT_NAME='));
  assert.equal(naming.length, 1, `expected exactly one step to name the artifact, found ${naming.length}`);
  const step = naming[0];

  assert.ok(!/TOPIC|inputs\.topic/.test(step),
    `the artifact name is built from the topic, and an artifact listing is readable by an anonymous caller on a public repository:\n${step}`);
  assert.ok(/CLIENT_REF/.test(step) && /GITHUB_RUN_ID/.test(step),
    `the artifact name should come from the client reference, falling back to the run id:\n${step}`);
});

test('the step summary reports hosts and counts, never URLs', () => {
  const summary = body.slice(body.indexOf('sanitized summary'));
  assert.ok(summary.includes('hostname'), 'the summary should reduce each URL to its hostname');
  assert.ok(!/r\.url\s*\}/.test(summary) && !summary.includes('${r.url}'),
    'the summary prints a whole URL; a path or query string discloses what was being researched');
});

/** The script in a workflow's text that holds `phrase`, as the shell hands it to node, or null. */
function scriptHolding(text, phrase) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/node\s+-e\s+'\s*$/.test(lines[i])) continue;
    const end = lines.findIndex((line, j) => j > i && (line.trim() === "'" || /^\s*'\s*\S/.test(line)));
    const script = lines.slice(i + 1, end).join('\n');
    if (script.includes(phrase)) return script;
  }
  return null;
}

/**
 * The summary over `pkg` - a package's bytes, or null where none was written - with the outcomes GitHub passes
 * the step (`job.status`, `steps.<id>.outcome`), each a success unless `outcomes` says otherwise. Run as the
 * shell hands the script to node.
 */
function summaryOf(pkg, outcomes = {}) {
  const script = scriptHolding(yaml, 'GITHUB_STEP_SUMMARY');
  assert.ok(script, 'the summary script was not found in collect.yml - this test is vacuous');
  const dir = tempDir('collect-summary-');
  const file = path.join(dir, 'fetchproof-corpus-v1-run-123.zip');
  if (pkg) fs.writeFileSync(file, pkg);
  const out = path.join(dir, 'summary.md');
  const run = spawnSync(process.execPath, ['-e', script], {
    cwd: dir, encoding: 'utf8',
    env: {
      ...process.env, GITHUB_STEP_SUMMARY: out, GITHUB_RUN_ID: '123', RUNNER_OS: 'Linux', KIT: KIT_ROOT,
      ARTIFACT_NAME: 'fetchproof-corpus-v1-run-123', ARTIFACT_PATH: file,
      JOB_STATUS: 'success', PACKAGED: 'success', VALIDATED: 'success', UPLOADED: 'success', ...outcomes,
    },
  });
  assert.equal(run.status, 0, `the summary script failed: ${run.stderr}`);
  return fs.readFileSync(out, 'utf8');
}

// Found 2026-11-09, while ADR-0232's words were written: the run's public summary ended "This artifact is a
// COLLECTED CORPUS, not an approved brief ... Three review steps remain, for the agent" for every run - one
// that wrote no package and no ledger, one whose collection stopped, one with two steps left, one whose
// package did not validate - and named the artifact before one was written. It follows the package now,
// read by the consumer's validator for its status and state alone, never its problems, and says what
// remains in collect-remote's and the MCP server's words (ADR-0243). Run as the shell hands it to node.
test("the step summary's last words follow the package: none written, one whose collection stopped, a collected one, one that does not validate (found 2026-11-09)", async () => {
  const { basePackage, collectedProject, seal } = await import('./artifact-fixtures.mjs');
  const { makeProject } = await import('./harness.mjs');
  const { whatRemains } = await import('../lib/dispatch.mjs');
  const sealed = (root, options) => { const { payload, manifest } = basePackage(root); return seal(payload, manifest, options); };
  const none = summaryOf(null, { JOB_STATUS: 'failure', PACKAGED: 'skipped', VALIDATED: 'skipped', UPLOADED: 'skipped' });
  assert.ok(none.includes('| artifact | (no package was written) |'), none);
  assert.ok(none.endsWith('\n**No package was written.** The run stopped before its package step, and its log names the step that failed: '
    + 'there is nothing to review or build from.\n'), none);
  const stopped = summaryOf(sealed(makeProject(undefined, { content: true })));
  assert.ok(stopped.includes('| artifact | fetchproof-corpus-v1-run-123 |'), stopped);
  assert.ok(stopped.endsWith(`\n**This package holds no usable corpus.** It does not authorize building. ${whatRemains('COLLECTION_FAILED')} `
    + '`manifest.json` carries the authorization state.\n'), stopped);
  const collected = summaryOf(sealed(collectedProject()));
  assert.ok(collected.endsWith(`\n**This artifact is a COLLECTED CORPUS, not an approved brief.** It does not authorize building. ${whatRemains('REVIEW_IN_PROGRESS')} `
    + '`manifest.json` carries the authorization state.\n'), collected);
  // The step that validates it failed, so the upload behind it was skipped (the phase-2 review of the remote
  // route, 2026-11-10, F7).
  const broken = summaryOf(sealed(collectedProject(), { breakDigest: true }), { JOB_STATUS: 'failure', VALIDATED: 'failure', UPLOADED: 'skipped' });
  assert.ok(broken.includes('| artifact | (a package was written and not uploaded) |'), broken);
  assert.ok(broken.endsWith('\n**The package did not validate (FAIL).** The step that validates it names its problems, and it was not uploaded: '
    + 'do not review or build from it.\n'), broken);
  assert.doesNotMatch(broken, /MANIFEST-|does not match/, 'a problem of the package reached the public summary');
  for (const text of [none, stopped, collected, broken]) assert.doesNotMatch(text, /review steps remain, for the agent/, text);
  for (const text of [none, stopped, broken]) assert.doesNotMatch(text, /COLLECTED CORPUS/, text);
});

// The phase-2 review of the remote route, 2026-11-10, F7: a package the package step wrote and then refused at
// its own read-back - a captured page holding a token-shaped example is enough - stops the run there, and the
// steps that validate and upload it are skipped. The summary found the file and named the artifact, which was
// never uploaded, and said the step that validates it names its problems, a step that never ran; a cancelled
// run was told its log names the step that failed. The artifact is named once the upload step took it, the
// problems are where they were printed, and a cancelled run is told so (ADR-0243, amended). A package with a
// broken digest stands in for the refused one: the summary reads its status alone.
test("the step summary names an artifact only once it was uploaded, and the step that printed a package's problems (the phase-2 review of the remote route, 2026-11-10, F7)", async () => {
  const { basePackage, collectedProject, seal } = await import('./artifact-fixtures.mjs');
  const { payload, manifest } = basePackage(collectedProject());
  const skipped = { JOB_STATUS: 'failure', VALIDATED: 'skipped', UPLOADED: 'skipped' };
  const refused = summaryOf(seal(payload, manifest, { breakDigest: true }), { ...skipped, PACKAGED: 'failure' });
  assert.ok(refused.includes('| artifact | (a package was written and not uploaded) |'), refused);
  assert.doesNotMatch(refused, /fetchproof-corpus-v1-run-123/, refused);
  assert.ok(refused.endsWith('\n**The package did not validate (FAIL).** The step that packages the corpus names its problems, and it was not uploaded: '
    + 'do not review or build from it.\n'), refused);
  const cancelled = summaryOf(null, { ...skipped, JOB_STATUS: 'cancelled', PACKAGED: 'skipped' });
  assert.ok(cancelled.includes('| artifact | (no package was written) |'), cancelled);
  assert.ok(cancelled.endsWith('\n**No package was written.** The run was cancelled before its package step wrote one: '
    + 'there is nothing to review or build from.\n'), cancelled);
  const unwritten = summaryOf(null, { ...skipped, PACKAGED: 'failure' });
  assert.ok(unwritten.endsWith('\n**No package was written.** The step that packages the corpus refused it, and its log says why: '
    + 'there is nothing to review or build from.\n'), unwritten);
  for (const text of [refused, cancelled, unwritten]) assert.doesNotMatch(text, /names the step that failed|The step that validates it/, text);
});

// The phase-2 review of the remote route, round 2, 2026-11-13, R2-F4: a package that validated and was not uploaded -
// the upload step failed (the artifact store's error, a private repository at its storage quota), or the run was
// cancelled between the package step and the upload - got the last words of one that was: "This artifact is a
// COLLECTED CORPUS ... README-FIRST.md inside the package lists the three review steps", or "This package is an
// APPROVED brief. README-FIRST.md inside it says what to read before building", with nothing to download. It is said
// to be written and not uploaded now, with nothing to download, and what it validated as (ADR-0243, amended
// 2026-11-13).
test("the step summary says a package that validated and was not uploaded is that, with nothing to download (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F4)", async () => {
  const { basePackage, collectedProject, approvedProject, seal } = await import('./artifact-fixtures.mjs');
  const { whatRemains } = await import('../lib/dispatch.mjs');
  const sealed = (root) => { const { payload, manifest } = basePackage(root); return seal(payload, manifest); };
  const [collected, approved] = [sealed(collectedProject()), sealed(approvedProject())];
  const cases = [
    ['the upload failed', collected, { JOB_STATUS: 'failure', UPLOADED: 'failure' },
      'The step that uploads it failed, and its log says why. It validated as a COLLECTED CORPUS, not an approved brief.'],
    ['the run was cancelled while it was validated', collected, { JOB_STATUS: 'cancelled', VALIDATED: 'cancelled', UPLOADED: 'skipped' },
      'The run was cancelled before its upload step took it. It validated as a COLLECTED CORPUS, not an approved brief.'],
    ['the run stopped before the upload', collected, { JOB_STATUS: 'failure', VALIDATED: 'failure', UPLOADED: 'skipped' },
      'The run stopped before its upload step, and its log names the step that failed. It validated as a COLLECTED CORPUS, not an approved brief.'],
    ['an approved brief whose upload failed', approved, { JOB_STATUS: 'failure', UPLOADED: 'failure' },
      'The step that uploads it failed, and its log says why. It validated as an APPROVED brief.'],
  ];
  for (const [what, pkg, outcomes, why] of cases) {
    const summary = summaryOf(pkg, outcomes);
    assert.ok(summary.includes('| artifact | (a package was written and not uploaded) |'), `${what}: ${summary}`);
    assert.ok(summary.endsWith(`\n**A package was written and not uploaded:** there is no package to download from this run. ${why}\n`), `${what}: ${summary}`);
    assert.doesNotMatch(summary, /This artifact|inside it|inside the package|fetchproof-corpus-v1-run-123/, `${what}: ${summary}`);
    // The review from six points of view, 2026-12-24, F-59: where the run kept what it had collected, the last sentence says so.
    const kept = summaryOf(pkg, { ...outcomes, PARTIAL: 'success', PARTIAL_NAME: 'fetchproof-partial-run-123' });
    assert.equal(kept, summary.replace(/\n$/, ' What the run had collected is in the artifact fetchproof-partial-run-123: the captures, the ledger and the other '
      + 'project files a package would hold. It is not a package, and nothing has judged it.\n'), what);
  }
  // The step that packages the corpus holds the keys and compares them; this one does not, and that step's refusal stands (F-19).
  assert.ok(summaryOf(collected, { JOB_STATUS: 'failure', PACKAGED: 'failure', VALIDATED: 'skipped', UPLOADED: 'skipped' })
    .endsWith('\n**The package did not validate (FAIL).** The step that packages the corpus names its problems, and it was not uploaded: do not review or build from it.\n'));
  // Uploaded, the last words are as before.
  assert.ok(summaryOf(collected).endsWith(`\n**This artifact is a COLLECTED CORPUS, not an approved brief.** It does not authorize building. ${whatRemains('REVIEW_IN_PROGRESS')} `
    + '`manifest.json` carries the authorization state.\n'));
});

test('the caller reference is declared PUBLIC where a dispatcher will read it', () => {
  // Everything this workflow does to keep the topic out of the run and artifact names is
  // undone by a caller who puts the subject in the reference - `layoff-plan-q3` fits the
  // permitted shape perfectly. No regex can judge that, so the defence is that nobody can
  // say they were not told, in the place they are actually looking: the dispatch form.
  const input = body.slice(body.indexOf('client_ref:'));
  const description = (input.match(/^\s*description:.*$/m) ?? [''])[0];
  assert.ok(/PUBLIC/.test(description),
    `the client_ref input does not warn that it becomes the public run and artifact name: ${description.trim()}`);

  assert.ok(/::warning::client_ref/.test(body),
    'the run should also warn on the run itself, where the reference was actually used');
});

test('the anonymous disclosure table never appears without the signed-in caveat', () => {
  // The rule ADR-0035's amendment exists to enforce: state the SCOPE of a measurement in
  // the same breath as its result.
  //
  // The anonymous table is true and was honestly obtained - 403 on logs, 401 on artifacts,
  // the topic in none of the readable responses. Printed alone it still misleads, because a
  // list of refusals reads as "the subject is private" and it is not: Actions echoes a
  // step's `env:` block into the job log, every dispatch input arrives through `env:`, and
  // on a public repository anyone with an account can read that log.
  //
  // Neither half is deleted. A correction that erases what it corrected teaches nobody, and
  // this pins that the two travel together wherever the table is repeated.
  const sources = [
    ['collect.yml', yaml ?? ''],
    ['fetchproof/README.md', fs.readFileSync(path.join(KIT_ROOT, 'README.md'), 'utf8')],
  ];
  for (const [name, text] of sources) {
    if (!/job \*?\*?logs?\*?\*?[^\n]*403/i.test(text)) continue;
    assert.ok(/signed[- ]in/i.test(text),
      `${name} prints the anonymous refusal table without saying what a signed-in reader sees`);
    assert.ok(/env:/.test(text) && /\blog\b/i.test(text),
      `${name} does not name the mechanism - the job log echoing a step's env: block`);

    // And it must not still call the same thing unknown somewhere else in the file.
    //
    // The first version of this guard asked only whether the caveat appeared ANYWHERE, and
    // it passed a file that carried both: the correction near the top, and thirty lines
    // below it the original "treat that as unknown rather than safe", untouched and reading
    // as current. A reader reaching the second sentence would have believed it.
    //
    // A stale sentence surviving beside its own correction is the defect ADR-0035 names,
    // committed in the act of recording it.
    //
    // The second version was worse: it was VACUOUS. It tried to match "signed-in user" and
    // "unknown rather than safe" in one line-anchored expression, and those sit on separate
    // lines, so `[^\n]*` could never bridge them and nothing could ever fail it. Found by
    // running the red check, which is the only reason this comment is not describing a
    // guard that silently guards nothing.
    //
    // Quoting the superseded claim is allowed and is the house style; asserting it is not.
    // So the phrase may appear only on a line that also marks it as past.
    const stale = text.split('\n').filter((line) => /unknown rather than safe/i.test(line)
      && !/used to|no longer|superseded|this used to say/i.test(line));
    assert.deepEqual(stale, [],
      `${name} still asserts the signed-in surface is unknown, in the same file that measures it:\n  `
      + stale.map((l) => l.trim()).join('\n  '));
  }
});

// ---------------------------------------------------------------- correlation

test('the dispatch API version is pinned, and the documented one', () => {
  assert.ok(body.includes('2026-03-10'),
    'the artifact must record the API version its run id came from - a run id without one '
    + 'is a number whose provenance nobody can reconstruct');
  assert.ok(/--api-version/.test(body), 'the packager should be told the API version explicitly');
});

test('the run id written into the manifest is this run', () => {
  assert.ok(/--run-id/.test(body) && /GITHUB_RUN_ID/.test(body),
    'the manifest must carry github.run_id, which is the same number the pinned dispatch returned to the caller');
});

test('client_ref is optional and validated without rewriting', () => {
  assert.ok(/client_ref:/.test(body), 'the input should exist as optional insurance');
  assert.ok(/required:\s*false/.test(body), 'client_ref must not be required - correlation does not need it');
  assert.ok(/A-Za-z0-9\]\[A-Za-z0-9\._-\]\{0,63\}/.test(body.replace(/\\/g, '')),
    'client_ref should be validated against the same shape the producer enforces');
  assert.ok(/Refused rather than rewritten/i.test(yaml),
    'a sanitised token means the caller polls for a reference the artifact does not carry');
});

// ---------------------------------------------------------------- the artifact

test('the package is produced by the kit, and the workflow cannot assert authorization', () => {
  assert.ok(/bin\/artifact\.mjs["'`\s,]/.test(body) && body.includes('"create"'),
    'the workflow should package with artifact.mjs rather than zipping by hand');
  assert.ok(!/build-authorized|--authorize|--approved/.test(body),
    'the workflow attempts to supply authorization; it is DERIVED by the kit from the corpus (ADR-0032)');
});

test('the package is validated before it is uploaded', () => {
  const validated = lineOf(body, /artifact\.mjs["'`\s,].*validate|"validate"/);
  const uploaded = lineOf(body, /upload-artifact@/);
  assert.ok(validated !== -1, 'nothing validates the package');
  assert.ok(uploaded !== -1, 'nothing uploads the package');
  assert.ok(validated < uploaded, 'the package must be validated before it is handed to anyone');
});

// The review from six points of view, 2026-12-24, F-59: after the collect step had spent credits, any later failure, and the
// job's own time limit, ended the run with nothing uploaded. The collect step ends before the job does, and what it had
// collected is uploaded under a name fetchCorpus takes for no package (dispatch.test.mjs).
test('a run that stops after it collected uploads what it had, in time, under a name that is not a package\'s', () => {
  const [job] = jobsOf(body).filter(({ name }) => name === 'collect');
  const steps = job.body.split(/^ {6}- /m).slice(1);
  const at = (re) => { const found = steps.filter((step) => re.test(step)); assert.equal(found.length, 1, `${found.length} steps match ${re}`); return steps.indexOf(found[0]); };
  const minutes = (text, indent) => Number(text.match(new RegExp(`^ {${indent}}timeout-minutes: (\\d+)$`, 'm'))?.[1]);
  const [collect, whole, keep, upload] = [at(/^name: collect\n/), at(/^ {10}name: \$\{\{ env\.ARTIFACT_NAME \}\}$/m), at(/artifact\.mjs" partial /), at(/^ {10}name: \$\{\{ env\.PARTIAL_NAME \}\}$/m)];
  assert.ok(collect < whole && whole < keep && keep < upload, 'the package comes first, and what is kept without one after it');
  assert.ok(minutes(steps[collect], 8) + 5 <= minutes(job.body, 4), 'the collect step leaves the job no time to keep what it collected');
  assert.match(steps[keep], /^ {8}if: \(failure\(\) \|\| cancelled\(\)\) && steps\.collect\.outcome != 'skipped' && steps\.upload\.outcome != 'success'$/m);
  assert.match(steps[upload], /^ {8}if: \(failure\(\) \|\| cancelled\(\)\) && steps\.partial\.outputs\.kept == 'yes'$/m);
  assert.match(steps[upload], /^ {10}include-hidden-files: true$/m, 'the ledger is a dotfile, which the action leaves out unless told');
  for (const [step, id] of [[collect, 'collect'], [whole, 'upload'], [keep, 'partial'], [upload, 'keep']]) assert.match(steps[step], new RegExp(`^ {8}id: ${id}$`, 'm'));
  assert.match(body, /echo "PARTIAL_NAME=fetchproof-partial-\$suffix"/);
  // The two steps that compare a file with the keys are given them, and no step prints one (above).
  for (const step of [at(/"create",/), keep]) for (const key of ['FIRECRAWL_API_KEY', 'SERPAPI_API_KEY']) assert.ok(steps[step].includes(`${key}: \${{ secrets.${key} }}`), `${key}: ${steps[step].slice(0, 60)}`);
});

test('the upload fails rather than succeeding with nothing', () => {
  assert.ok(/if-no-files-found:\s*error/.test(body),
    'a green run that uploaded no artifact is the worst possible outcome: it looks like success');
});

test('integrity is required, research sufficiency is not', () => {
  // Same defect the live workflow had, found by running it: `preflight` answers "is the
  // research sufficient to build", and a freshly collected project has no closed unknowns,
  // so it fails `discovery-contract/no-unknowns` however perfectly collection worked.
  const wholeVerdict = body.split('\n').filter((l) => /preflight\.mjs/.test(l) && !/--check/.test(l));
  assert.deepEqual(wholeVerdict, [],
    'the workflow requires the whole preflight verdict from a freshly collected project, '
    + `which can never satisfy it:\n  ${wholeVerdict.join('\n  ')}`);
  for (const check of ['provenance', 'corpus-shape', 'citations', 'transport-provenance', 'hygiene']) {
    assert.ok(body.includes(check), `the integrity predicate no longer names ${check}`);
  }
});

test('no workflow spells the vendor package name itself', () => {
  // The defect this file exists to prevent the next of. Both workflows installed
  // `firecrawl@<version>` for weeks and nobody noticed, because the install had never
  // run. Two different packages are in play:
  //
  //   firecrawl-cli  1.23.3  bin: { firecrawl }  the CLI the adapter drives
  //   firecrawl      4.41.0  no bin at all       the JavaScript SDK
  //
  // The pinned spelling failed loudly with ETARGET. `firecrawl@latest` RESOLVES, to the
  // SDK, so surveillance mode would have reported a clean install and then failed with no
  // binary to run - which reads as a compatibility problem rather than the wrong package.
  //
  // ADR-0005 puts vendor knowledge in the adapter. A workflow spelling the package is a
  // second place for it to be wrong, which is precisely what happened.
  const offenders = [];
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
    text.split('\n').forEach((line, i) => {
      if (!/npm (install|i) .*-g/.test(line)) return;
      if (/\$\{?spec\}?/.test(line)) return;               // resolved from the adapter
      offenders.push(`${name}:${i + 1}  ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [],
    `a workflow names the package to install instead of asking lib/firecrawl.mjs:\n  ${offenders.join('\n  ')}`);
});

test('the adapter names the package that actually ships the binary', async () => {
  const { CLI_PACKAGE, cliInstallSpec, TESTED_CLI_VERSION } = await import('../lib/firecrawl.mjs');
  assert.equal(CLI_PACKAGE, 'firecrawl-cli',
    'the npm package called `firecrawl` is the SDK and ships no binary; the CLI is `firecrawl-cli`');
  assert.equal(cliInstallSpec(), `firecrawl-cli@${TESTED_CLI_VERSION}`);
  assert.equal(cliInstallSpec('latest'), 'firecrawl-cli@latest',
    'surveillance mode must survey the CLI, not a different package that happens to resolve');
});

// ---------------------------------------------------------------- cost and blast radius

test('ordinary CI never triggers a paid collection', () => {
  const triggers = body.slice(body.indexOf('\non:'), body.indexOf('\nrun-name:'));
  for (const forbidden of ['push:', 'pull_request:', 'schedule:', 'issue_comment:']) {
    assert.ok(!triggers.includes(forbidden),
      `collect.yml triggers on ${forbidden} - every one of those fires without a person deciding to spend`);
  }
  assert.ok(triggers.includes('workflow_dispatch:'), 'the collector must be manual');
});

test('an unbounded run is refused', () => {
  assert.ok(/max_pages/.test(body), 'there is no page bound');
  assert.ok(/-lt 1 \]\s*\|\|\s*\[ "\$MAX_PAGES" -gt \d+/.test(body),
    'max_pages is not bounded at both ends; a dispatch could ask for an arbitrary spend');
});

test('a paid run is never cancelled mid-flight, nor one that waits for it', () => {
  assert.ok(/cancel-in-progress:\s*false/.test(body),
    'cancelling a paid collection wastes the credits already spent and can tear a scratch ledger');
  // The phase-2 review of the collection, 2026-12-26, F18: by default a third run of one group cancels the second as it waits.
  const grouped = fs.readdirSync(WORKFLOWS).map((name) => [name, executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'))]).filter(([, text]) => /^concurrency:/m.test(text));
  assert.deepEqual(grouped.map(([name]) => name), ['collect.yml', 'live-collection.yml'], 'the workflows whose runs wait for one another');
  for (const [name, text] of grouped) assert.match(text, /^concurrency:\r?\n(?: {2}\S.*\r?\n)* {2}queue: max\r?$/m, name);
});

test('concurrency is per caller, not global', () => {
  const group = (body.match(/^\s*group:.*$/m) ?? [''])[0];
  assert.ok(/client_ref|run_id/.test(group),
    `two callers researching different things should not queue behind each other: ${group.trim()}`);
});

test('collection writes to a scratch project and the repository is checked afterwards', () => {
  assert.ok(/RUNNER_TEMP/.test(body), 'collection must happen outside the checkout');
  assert.ok(/git status --porcelain/.test(body), 'nothing verifies the repository was left alone');
});

// ---------------------------------------------------------------- platform and supply chain

test('the collector runs on both supported platforms', () => {
  assert.ok(/windows-latest/.test(body) && /ubuntu-latest/.test(body),
    'the support policy is Linux and Windows; the collector must offer both');
  assert.ok(/shell:\s*bash/.test(body),
    'one script for both runners needs bash pinned - windows-latest defaults to PowerShell');
});

test('every third-party action is pinned to a commit SHA', () => {
  // Every workflow, not only the collector. This test read collect.yml alone, and
  // replacing all eight action pins in offline-suite.yml and live-collection.yml with
  // mutable tags left the suite green (found 2026-09-28, break-test). offline-suite.yml
  // runs on every pull request with read access to the repository, so a moved tag
  // executes code there first - and its own header states the pin policy this scan did
  // not enforce. Same shape as the injection scan below: the class of defect, across
  // every workflow, because the next workflow added is the one that reintroduces it.
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
    const uses = text.split('\n').map((l) => l.trim())
      .filter((l) => l.startsWith('- uses:') || l.startsWith('uses:'))
      .filter((l) => !/uses:\s*\.\//.test(l));   // local actions are paths, not third-party refs
    if (name === 'collect.yml') {
      assert.ok(uses.length >= 3, `expected the checkout, setup-node and upload actions, found ${uses.length}`);
    }
    for (const line of uses) {
      assert.ok(/@[0-9a-f]{40}\b/.test(line),
        `a tag is mutable, and whoever can move it runs code in this workflow (${name}): ${line}`);
    }
  }
});

test('a credential reachable WITHOUT the environment fails the run', () => {
  // The property that makes "never fall back to repository secrets" enforceable rather
  // than aspirational. A job with no `environment:` can see only repository and
  // organization secrets, so if the key resolves there, it is not kept in the
  // environment - and the question GitHub refuses to answer directly is answered by asking
  // from a context that can only see one scope.
  assert.ok(canaryJob().includes('scope-check'), 'there is no job proving the credential is scoped');
  assert.ok(!/environment:/.test(canaryJob()),
    'the scope canary declares an environment, which defeats it entirely - it must be able to see ONLY the unscoped secrets');
  assert.ok(/secrets\.FIRECRAWL_API_KEY/.test(canaryJob()), 'the canary does not read the credential it is checking');
  assert.ok(/exit 1/.test(canaryJob()), 'the canary reports but does not fail the run');
});

test('the canary runs before anything is spent', () => {
  assert.ok(/needs:\s*scope-check/.test(body),
    'collection does not depend on the scope check, so a run would spend credits with a misplaced credential');
});

test('the canary never prints the credential, only whether it resolved', () => {
  assert.ok(!/echo[^\n]*\$\{?UNSCOPED_KEY/.test(canaryJob()), 'the canary echoes the credential');
  assert.ok(/-n "\$\{UNSCOPED_KEY:-\}"/.test(canaryJob()), 'the canary should test presence, not value');
});

test('the limit that genuinely remains is still stated honestly', () => {
  // Repository versus organization is undecidable from inside a job, and it does not
  // matter: neither is kept in the environment. Saying so is the difference between a
  // documented boundary and an overstated guarantee.
  assert.ok(/undecidable is repository versus organization/i.test(yaml),
    'the workflow should say which distinction it still cannot make, and why that one does not matter');
});

// ---------------------------------------------------------------- the cache path

test('the workflows that hold a key deny every job all cache access', () => {
  // Omitted, `cache-mode` defaults by trigger, and both paid workflows log `Cache mode:
  // write` - a path between runs of a job that can read a credential, which neither uses.
  // `none` at the top covers every job, including one added later; a denied cache step
  // "logs an informational message and continues", so it cannot fail a paid run.
  // docs/decisions/2026-09-26-actions-sept-changes U-4.
  for (const name of ['collect.yml', 'live-collection.yml']) {
    const file = path.join(WORKFLOWS, name);
    // There, or this test fails: it skipped a missing file and guarded nothing (the fresh-eyes review of
    // the test-runner fixes, 2026-11-09, finding 5).
    assert.ok(fs.existsSync(file), `${name} is not there - renamed or removed - so its cache access went unchecked`);
    const text = executable(fs.readFileSync(file, 'utf8'));
    assert.ok(/^cache-mode:\s*none\s*$/m.test(text),
      `${name} does not declare a top-level \`cache-mode: none\`, so its jobs may read and write the Actions cache`);
    const override = text.split('\n').find((line) => /^\s+cache-mode:/.test(line) && !/cache-mode:\s*none\s*$/.test(line));
    assert.ok(override === undefined, `${name} re-opens the cache for one job: ${override && override.trim()}`);
  }
});

// ---------------------------------------------------------------- the token scope

test('every workflow runs with a read-only token, and none runs untrusted code under pull_request_target', () => {
  // `permissions:\n  contents: read` is stated in all three workflows and is the pairing
  // that makes the rest safe: offline-suite checks out and EXECUTES pull-request code, and
  // a fork PR is capped by GitHub whatever this says - a same-repository branch is not, so
  // a dropped `permissions:` block silently hands it the repository default token scope.
  // Nothing caught deleting the block from every workflow (found 2026-09-28, break-test):
  // the policy lived in YAML prose with no test, the same shape as the pins this file now
  // scans for. `pull_request_target` is the same hazard stated as a trigger - it runs the
  // workflow in the base context WITH its secrets and still checks out the PR's code - so
  // no workflow may use it, now or later.
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
    assert.ok(/^permissions:\s*$/m.test(text) && /^ {2}contents:\s*read\s*$/m.test(text),
      `${name} does not pin \`permissions:\n  contents: read\`, so its jobs run with whatever token scope the repository default gives them`);
    const escalation = text.split('\n').find((line) => /^\s*(contents|actions|packages|id-token|pull-requests|secrets):\s*write/.test(line.trim()) || /write-all/.test(line));
    assert.ok(escalation === undefined,
      `${name} widens the token beyond contents: read: ${escalation && escalation.trim()}`);
    // Any spelling of the trigger, not only a block key under `on:`: `on: pull_request_target`
    // and `on: [push, pull_request_target]` are the same trigger and slipped past a scan
    // anchored to two-space indentation (2026-09-28). Comment lines are already stripped.
    assert.ok(!/\bpull_request_target\b/.test(text),
      `${name} uses pull_request_target, which runs with base-branch secrets while checking out pull-request code`);
  }
});

// ---------------------------------------------------------------- limits and cancellation

/** Each job's name and body, read as text: the top-level keys under `jobs:`. */
function jobsOf(text) {
  const after = text.split(/^jobs:\s*$/m)[1] ?? '';
  const parts = after.split(/^ {2}([A-Za-z0-9_-]+):\s*$/m);
  const jobs = [];
  for (let i = 1; i < parts.length; i += 2) jobs.push({ name: parts[i], body: parts[i + 1] });
  return jobs;
}

test('every job in every workflow has its own time limit', () => {
  // All six jobs set timeout-minutes today, and nothing required it: a job added without
  // one runs up to GitHub's default of six hours, and on the collector that is six hours
  // of a paid run nobody is watching (Arena break test 13, residual risk, 2026-09-28).
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const jobs = jobsOf(executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8')));
    assert.ok(jobs.length > 0, `${name}: no jobs were found, so this test would prove nothing`);
    for (const job of jobs) {
      assert.ok(/^ {4}timeout-minutes:\s*(?:\d+|\$\{\{ contains\(matrix\.os, 'windows'\) && \d+ \|\| \d+ \}\})\s*$/m.test(job.body),
        `${name}: job "${job.name}" has no timeout-minutes, so it may run for GitHub's default six hours`);
    }
  }
  // A Windows leg no faster than the two-core PC the gate's own limit was measured on is cancelled with no test failing, so it has that
  // limit until its own time is known. It had 30 minutes, then 90 by a figure the measure had passed (the review from six points of view,
  // 2026-12-24, F-124; the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 19).
  const [, windows, others] = jobsOf(fs.readFileSync(path.join(WORKFLOWS, 'offline-suite.yml'), 'utf8')).find(({ name }) => name === 'platform').body
    .match(/^ {4}timeout-minutes: \$\{\{ contains\(matrix\.os, 'windows'\) && (\d+) \|\| (\d+) \}\}$/m) ?? [];
  assert.ok(Number(windows) >= SUITE_TIMEOUT_MS / 60_000 && Number(others) >= 60, `the platform legs have ${windows} and ${others} minutes, and the gate gives the suite ${SUITE_TIMEOUT_MS / 60_000}`);
});

test('no failure elsewhere can cancel a platform leg, the Windows one included', () => {
  // Windows-only seams - the .cmd transport guard, CRLF on the runtime paths - are
  // verified by the windows-latest leg and nowhere else, so that leg must always run to
  // the end. fail-fast: false keeps one leg's failure from cancelling the others, and no
  // concurrency group may cancel a run in progress. Both hold today and were unpinned.
  for (const name of fs.readdirSync(WORKFLOWS)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = executable(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
    assert.ok(!/cancel-in-progress:\s*true/.test(text), `${name} cancels a run in progress when a newer one starts`);
    for (const job of jobsOf(text)) {
      if (!/^ {4}strategy:\s*$/m.test(job.body) || !/^ {6}matrix:\s*$/m.test(job.body)) continue;
      assert.ok(/^ {6}fail-fast:\s*false\s*$/m.test(job.body),
        `${name}: the matrix of job "${job.name}" does not set fail-fast: false, so one leg's failure cancels the rest`);
    }
  }
  const suite = fs.readFileSync(path.join(WORKFLOWS, 'offline-suite.yml'), 'utf8');
  assert.ok(/windows-latest/.test(executable(suite)), 'the offline suite no longer runs on Windows at all');
});

// ---------------------------------------------------------------- pages fetched by URL
//
// Added 2026-09-27. The dispatcher could only SEARCH: a page it already knew - an API
// response, a changelog post - had to be found by a search that might not surface it,
// or collected by a local run instead. A line of `queries` that is an http(s) URL is now
// a page to fetch. These tests RUN the plan-writing script the way the shell hands it to
// node, because its behaviour - not its text - is the property.

function runPlan(queries, { topic = 'a topic', maxPages = '3', prefer = '' } = {}) {
  const script = scriptHolding(yaml, 'plan written:');
  assert.ok(script, 'the plan-writing script was not found in collect.yml - these tests are vacuous');
  const dir = tempDir('collect-plan-');
  fs.mkdirSync(path.join(dir, 'research'));
  fs.writeFileSync(path.join(dir, 'research', 'plan.json'), JSON.stringify({ depth: 'quick', queries: [], urls: [] }));
  const run = spawnSync(process.execPath, ['-e', script], {
    cwd: dir, encoding: 'utf8',
    env: { PATH: process.env.PATH, TOPIC: topic, MAX_PAGES: maxPages, PREFER: prefer, QUERIES: queries },
  });
  assert.equal(run.status, 0, `the plan script failed: ${run.stderr}`);
  return { plan: JSON.parse(fs.readFileSync(path.join(dir, 'research', 'plan.json'), 'utf8')), log: run.stdout };
}

test('a dispatched line that is a URL is fetched, not searched', () => {
  const url = 'https://api.github.com/repos/o/r/actions/runs/1/artifacts';
  const { plan } = runPlan(`upload-artifact v7 release notes\n${url}`);
  assert.deepEqual(plan.queries.map((q) => q.q), ['upload-artifact v7 release notes']);
  assert.deepEqual(plan.urls.map((u) => u.url), [url]);
  assert.equal(plan.urls[0].type, 'S', 'the collector may not claim a page is primary; the reviewer promotes it');
});

test('a dispatched plan lets a run ask every line it was given, up to the most the kit takes', async () => {
  const { planProblems, MOST_SEARCHES } = await import('../lib/research-run.mjs');
  const { plan } = runPlan(Array.from({ length: 30 }, (_, i) => `question ${i + 1}`).join('\n'));
  assert.equal(plan.queries.length, 30);
  assert.equal(plan.maxSearches, MOST_SEARCHES, 'the scaffold\'s own cap leaves lines of the dispatch unasked');
  assert.deepEqual(planProblems(plan), []);
});

test('URLs alone do not fall back to searching the topic, and nothing at all still does', () => {
  const { plan } = runPlan('https://a.example/one\nhttps://b.example/two');
  assert.deepEqual(plan.queries, [], 'with only URLs, a topic search spends budget on noise');
  assert.equal(plan.urls.length, 2);
  const empty = runPlan('');
  assert.deepEqual(empty.plan.queries.map((q) => q.q), ['a topic'], 'old dispatches keep working');
  assert.deepEqual(empty.plan.urls, []);
});

test('only http(s) is a URL, and the plan line adds no second copy of one', () => {
  // GitHub prints the step's environment - QUERIES included - into the log anyway, so a
  // dispatched URL is as visible as the topic (ADR-0045). What this pins is narrower: the
  // plan-writing line itself prints counts, so it adds no second copy.
  const { plan, log } = runPlan('file:///etc/passwd\nhttps://secret.example/path?token=x');
  assert.deepEqual(plan.urls.map((u) => u.url), ['https://secret.example/path?token=x']);
  assert.deepEqual(plan.queries.map((q) => q.q), ['file:///etc/passwd'], 'anything else is text to search, never a fetch');
  assert.ok(!log.includes('secret.example'), `the plan line printed a URL: ${log}`);
  assert.match(log, /1 url/, 'the log should still say how many pages were asked for');
});


// ADR-0129 (2026-10-02): a local run stops when the account runs out, so the operator
// decides. The hosted collectors have nobody to ask, so each real run passes --fallback.
// A workflow that lost the flag would turn a paid dispatch into a stopped run with nothing
// to read. The dry run passes it too: it spends nothing, and without the flag its log said
// "fallback: none" just above the run that has one (the phase-2 review of the docs, round 5,
// 2026-12-24, finding 7).
test('the unattended collectors pass --fallback on the run that spends, and on its preview', () => {
  for (const name of ['collect.yml', 'live-collection.yml']) {
    const text = fs.readFileSync(path.join(WORKFLOWS, name), 'utf8');
    const runs = text.split('\n').filter((line) => /bin\/research\.mjs"/.test(line) && !/--status/.test(line));
    assert.deepEqual(runs.map((line) => /--dry-run/.test(line)), [true, false], `${name}: a preview and a collecting run of research.mjs`);
    for (const line of runs) assert.match(line, /--fallback/, `${name} runs the collector without --fallback: ${line.trim()}`);
  }
});

// The same review, round 3 (2026-12-23), finding 8: with --fallback, an empty account's one search went to http-keyless and
// its pages to a browser, every check passed, and the live test of the Firecrawl adapter was green without an answer from
// Firecrawl. Its ledger step is run here as the shell hands it to node.
test('the live test fails where the transport it was dispatched for fetched nothing, and passes where one page fell back', () => {
  const script = scriptHolding(fs.readFileSync(path.join(WORKFLOWS, 'live-collection.yml'), 'utf8'), 'the ledger records no successful fetch');
  assert.ok(script, 'the ledger script was not found in live-collection.yml - this test is vacuous');
  const judged = (dispatched, by) => {
    const ledger = path.join(tempDir('live-ledger-'), 'fetches.jsonl');
    fs.writeFileSync(ledger, by.map((transport) => `${JSON.stringify({ op: 'scrape', transport })}\n`).join(''));
    return spawnSync(process.execPath, ['-e', script, ledger], { encoding: 'utf8', env: { PATH: process.env.PATH, TRANSPORT: dispatched } });
  };
  const fallback = judged('firecrawl-cli', ['browser', 'browser']);
  assert.notEqual(fallback.status, 0, `green on pages Firecrawl did not fetch: ${fallback.stdout}`);
  assert.match(fallback.stderr, /firecrawl-cli fetched none of the 2 page/, fallback.stderr);
  for (const [dispatched, by] of [['firecrawl-cli', ['firecrawl-cli', 'browser']], ['http-keyless', ['http-keyless']], ['browser', ['browser']]]) {
    const run = judged(dispatched, by);
    assert.equal(run.status, 0, `${dispatched}, pages by ${by}: ${run.stderr}`);
  }
});

// The same review, round 4 (2026-12-24), finding 18: with TRANSPORT gone from the step, the script above would hold every page to
// "undefined", and no test saw it: the environment is read here from the step that runs the script.
test('the step that asks which transport fetched is given the transport dispatched', () => {
  const steps = executable(fs.readFileSync(path.join(WORKFLOWS, 'live-collection.yml'), 'utf8')).split(/^ {6}- /m);
  const asking = steps.filter((step) => step.includes('process.env.TRANSPORT'));
  assert.equal(asking.length, 1, 'the ledger step was not found in live-collection.yml - this test is vacuous');
  assert.match(asking[0], /^ {8}env:\n(?: {10}.*\n)*? {10}TRANSPORT: \$\{\{ inputs\.transport \}\}$/m, asking[0].slice(0, 300));
});

// The same review and round, finding 14: the live workflow accepted ten pages and collects at --depth quick, which stops at four.
test('the live workflow accepts no more pages than the depth it runs at collects', () => {
  const text = fs.readFileSync(path.join(WORKFLOWS, 'live-collection.yml'), 'utf8');
  const depths = [...executable(text).matchAll(/bin\/research\.mjs".*--depth (\w+)/g)].map((m) => m[1]);
  assert.ok(depths.length >= 2 && new Set(depths).size === 1, `the dry run and the run are at one depth: ${depths}`);
  const most = DEPTH_SCRAPES[depths[0]];
  assert.equal(Number(executable(text).match(/"\$pages" -gt (\d+)/)?.[1]), most, `--depth ${depths[0]} collects at most ${most}`);
  assert.equal(Number(text.match(/ {6}max_pages:\n {8}description: '[^']*\b1 to (\d+)\b/)?.[1]), most, 'the input does not say so');
});

// The phase-2 review of the docs, 2026-12-23, finding 12: the only figure the kit README gave for an artifact's life
// was GitHub's 90 days, while the collector keeps its own for retention-days, and a paid corpus collected then is gone.
test('the kit README says how long the collector keeps its artifact, as collect.yml sets it', () => {
  const days = [...body.matchAll(/^\s*retention-days:\s*(\d+)\s*$/gm)].map((m) => m[1]);
  assert.equal(new Set(days).size, 1, `collect.yml sets ${days.join(', ') || 'no'} retention-days`);
  const readme = fs.readFileSync(path.join(KIT_ROOT, 'README.md'), 'utf8').split(/\s+/).join(' ');
  assert.equal(readme.match(/The collector keeps its artifact (\d+) days/)?.[1], days[0],
    'fetchproof/README.md does not give the figure collect.yml sets');
});
