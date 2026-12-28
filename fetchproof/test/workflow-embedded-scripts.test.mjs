// The JavaScript embedded in workflow YAML must actually be JavaScript.
//
// WHY THIS FILE EXISTS, precisely.
//
// The first live collection died on this line:
//
//   console.log(`::warning::client_ref "${value}" is PUBLIC: it is this run's name ...`)
//
// Every `node -e '...'` block in a workflow is a SINGLE-QUOTED SHELL STRING. A single
// quote inside it ends the string, so the apostrophe in "run's" handed node a truncated
// program and the step failed with `Unterminated template`. It cost no credits only
// because it happened to sit before the credential check.
//
// The existing workflow tests could not have caught it. They assert properties of the
// YAML as TEXT - that a string is present, that an input is not interpolated - and this
// defect is invisible at that level: the text was exactly what was intended. The bug is
// in what the shell does to the text before node sees it.
//
// So this file does the one thing text assertions cannot: it extracts each embedded
// script the way the shell would deliver it, and parses it. A syntax error here is a step
// that will fail on a runner, found offline instead of after an approval.

import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { test, describe, assert, fs, path, KIT_ROOT, requireCapability, gitsOwnShell, tempDir, makeProject } from './harness.mjs';
import { collectedProject, printsAKey } from './artifact-fixtures.mjs';
import { writeText } from '../lib/core.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { verifyHandoff } from '../lib/handoff.mjs';
import { validateArtifact } from '../lib/artifact-validator.mjs';

describe('workflow-embedded-scripts');

const WORKFLOWS = path.join(path.resolve(KIT_ROOT, '..'), '.github', 'workflows');

/**
 * Every `node -e '<script>'` block, as the shell would hand it over.
 *
 * The opening line ends with `node -e '` and the block ends at a line whose only
 * non-whitespace character is the closing quote. Deliberately simple: a parser clever
 * enough to handle the escaped-quote dance would be able to parse the very thing this
 * test exists to forbid.
 */
export function embeddedScripts(text, file) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/node\s+-e\s+'\s*$/.test(lines[i])) continue;
    const start = i + 1;
    let end = -1;
    for (let j = start; j < lines.length; j += 1) {
      if (lines[j].trim() === "'" || /^\s*'\s*\S/.test(lines[j])) { end = j; break; }
    }
    assert.ok(end !== -1, `${file}:${i + 1} opens an embedded script that is never closed`);
    out.push({ file, line: start + 1, body: lines.slice(start, end).join('\n') });
    i = end;
  }
  return out;
}

const all = fs.readdirSync(WORKFLOWS)
  .filter((n) => n.endsWith('.yml') || n.endsWith('.yaml'))
  .flatMap((n) => embeddedScripts(fs.readFileSync(path.join(WORKFLOWS, n), 'utf8'), n));

test('there are embedded scripts to check, so this file is not vacuously green', () => {
  assert.ok(all.length >= 5, `expected several embedded scripts across the workflows, found ${all.length}`);
});

test('no embedded script contains an apostrophe, which would end its shell string', () => {
  // The rule in its simplest form, and the one that actually failed. It covers comments
  // too: a possessive in a comment breaks the script exactly as one in a string does,
  // and that is the version a reviewer is least likely to notice.
  const offenders = all
    .flatMap((script) => script.body.split('\n').map((text, offset) => ({
      file: script.file,
      // The script's first line, plus how far into it this line sits. Spelled out because
      // the first attempt collapsed both into one `line` field and printed `:NaN` - a
      // guard that cannot say WHERE is half a guard, and nobody trusts the other half.
      at: script.line + offset,
      text,
    })))
    .filter(({ text }) => text.includes("'"))
    .map(({ file, at, text }) => `${file}:${at}  ${text.trim()}`);

  assert.deepEqual(offenders, [],
    'an apostrophe inside `node -e \'...\'` ends the shell string early and hands node a '
    + 'truncated program. Rewrite the wording; do not try to escape it:\n  ' + offenders.join('\n  '));
});

test('every embedded script parses as JavaScript', () => {
  // The stronger check, and the one that survives a future quoting style this test does
  // not anticipate. `new vm.Script` compiles without running: no side effects, no network,
  // nothing from the workflow executes here.
  const broken = [];
  for (const script of all) {
    try {
      new vm.Script(script.body, { filename: `${script.file}:${script.line}` });
    } catch (err) {
      broken.push(`${script.file}:${script.line}  ${err.message}`);
    }
  }
  assert.deepEqual(broken, [],
    'an embedded script does not compile, so the step will fail on a runner:\n  ' + broken.join('\n  '));
});

test('the regression that produced this file is pinned', () => {
  // The exact shape, asserted directly rather than only through the general rule above,
  // so that weakening the general rule cannot silently un-fix this.
  const collect = fs.readFileSync(path.join(WORKFLOWS, 'collect.yml'), 'utf8');
  const warning = collect.split('\n').find((l) => l.includes('::warning::client_ref'));
  assert.ok(warning, 'the client_ref warning is gone; it was the point of the change that introduced this bug');
  assert.ok(!warning.includes("'"),
    `the client_ref warning carries an apostrophe again, which is what broke the first live run: ${warning.trim()}`);
});

test('the extractor finds a deliberately broken script, so the check is not asleep', () => {
  // A test whose subject is another test. `embeddedScripts` returning nothing would make
  // every assertion above pass for the worst possible reason, and that failure is silent.
  const fixture = [
    '      - name: made up',
    "        run: |",
    "          node -e '",
    '            const x = "unterminated',
    "          '",
  ].join('\n');
  const found = embeddedScripts(fixture, 'fixture.yml');
  assert.equal(found.length, 1, 'the extractor did not find an obvious embedded script');
  assert.throws(() => new vm.Script(found[0].body), 'a broken script compiled cleanly, so the parse check proves nothing');
});

test('no workflow uses the GitHub Actions falsy-ternary footgun', () => {
  // `${{ cond && '' || value }}` does NOT mean "empty when cond". In GitHub Actions the
  // empty string is falsy, so the true-branch collapses and the expression yields the
  // THIRD operand. collect.yml used it to blank an 'auto' input and instead passed the
  // literal string "auto" into FETCHPROOF_SEARCH_TRANSPORT, so every DEFAULT dispatch
  // died with `unknown search provider "auto"`.
  //
  // It survived review because the comparison runs that exercised the feature all pinned
  // an explicit provider. The default path - the one almost every real dispatch takes -
  // was never run until a research collection tried it.
  // COMMENT LINES ARE SKIPPED, and finding that out is why this comment exists: the first
  // version of this guard flagged the sentence above, which describes the footgun in order
  // to warn about it. A check that cannot tell a value from prose about the value reports
  // the documentation as the defect.
  const dir = path.join(KIT_ROOT, '..', '.github', 'workflows');
  const offenders = [];
  // A .yaml workflow too, which GitHub runs as it runs a .yml one: it was never read here (the phase-2 review of the
  // tests and harness, round 2, 2026-11-13, finding 4).
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))) {
    const lines = fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.trim().startsWith('#')) return;
      for (const m of line.matchAll(/\$\{\{[^}]*&&\s*''\s*\|\|[^}]*\}\}/g)) {
        offenders.push(`${file}:${i + 1}: ${m[0].trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, [],
    'a ternary whose true-branch is the empty string yields its third operand instead');
});

// ---------------------------------------------------------------- the shell around them
//
// Added 2026-09-28 (Arena break test 13, residual risk). The `node -e` scripts above are
// parsed; the bash each `run:` block IS was not, so a shell typo - an unclosed `if`, a
// stray quote - failed only when a runner reached that step, which on the collector is
// after the approval and possibly after the credits. Every run block in this repository
// runs under bash (Git Bash on Windows, offline-suite.yml says why), so `bash -n` parses
// each one offline. `${{ ... }}` is GitHub's, substituted before bash sees the text, so
// it is replaced by a plain word first.

/** Every `run:` block, dedented, as bash will receive it once GitHub has substituted it. */
export function runBlocks(text, file) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(lines[i]);
    if (!m || lines[i].trim().startsWith('#')) continue;
    const keyIndent = m[1].length + (lines[i].trim().startsWith('-') ? 2 : 0);
    const at = i + 1;   // the `run:` line itself, before i moves past the block
    let body;
    if (/^[|>][-+]?\s*$/.test(m[2])) {
      const block = [];
      let j = i + 1;
      for (; j < lines.length; j += 1) {
        const line = lines[j];
        if (line.trim() !== '' && line.length - line.trimStart().length <= keyIndent) break;
        block.push(line);
      }
      const indent = Math.min(...block.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
      body = block.map((l) => l.slice(Number.isFinite(indent) ? indent : 0)).join('\n');
      i = j - 1;
    } else {
      body = m[2];
    }
    out.push({ file, line: at, body: body.replace(/\$\{\{[\s\S]*?\}\}/g, 'GH_EXPR') });
  }
  return out;
}

const BASH = gitsOwnShell('bash');

function bashSyntax(body) {
  const r = spawnSync(BASH, ['-n'], { input: body, encoding: 'utf8', timeout: 20_000, windowsHide: true });
  return r.status === 0 ? null : (r.stderr || `bash -n exited ${r.status}`).trim();
}

const runs = fs.readdirSync(WORKFLOWS)
  .filter((n) => n.endsWith('.yml') || n.endsWith('.yaml'))
  .flatMap((n) => runBlocks(fs.readFileSync(path.join(WORKFLOWS, n), 'utf8'), n));

test('every run block in every workflow is valid bash', () => {
  // A real installed Git Bash must not be reported as unavailable just because its
  // executable is absent from PATH. Exercise the workflows with it below.
  const installed = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files\\Git\\usr\\bin\\bash.exe']
    .find((candidate) => spawnSync(candidate, ['-c', 'echo ok'], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true,
    }).stdout?.trim() === 'ok');
  if (installed) assert.ok(BASH, 'working installed Git Bash was lost by interpreter detection');
  requireCapability(BASH, 'BASH-NOT-FOUND', 'no bash on this host to parse the workflow run blocks with');
  assert.ok(runs.length >= 40, `expected the workflows' run blocks, found ${runs.length}`);
  const broken = runs.map((r) => ({ ...r, error: bashSyntax(r.body) })).filter((r) => r.error)
    .map((r) => `${r.file}:${r.line}  ${r.error.split('\n')[0]}`);
  assert.deepEqual(broken, [], 'these run blocks will fail on the runner before doing anything:\n  ' + broken.join('\n  '));
});

/** The one run block of `file` that holds `phrase`, run as the runner does with `env` beside this machine's: `{ status, out }`. */
function ranBlock(file, phrase, env) {
  requireCapability(BASH, 'BASH-NOT-FOUND', 'no bash on this host to run the step with');
  const found = runs.filter((r) => r.file === file && r.body.includes(phrase));
  assert.equal(found.length, 1, `${file}: ${found.length} run blocks hold ${phrase}`);
  const r = spawnSync(BASH, ['-c', found[0].body], { encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter), ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// The review from six points of view, 2026-12-24, F-117: past the range bash's own test reads, both comparisons are an error and
// neither is true, so 99999999999999999999 passed "refuse an unbounded run".
test('the page bound refuses a number past the range of the shell\'s own test, in both collectors', () => {
  for (const [file, most] of [['collect.yml', 25], ['live-collection.yml', 4]]) {
    for (const [value, status] of [['1', 0], [String(most), 0], ['0', 1], [String(most + 1), 1], ['99', 1], ['100', 1], ['99999999999999999999', 1], ['', 1], ['-1', 1], ['1e1', 1]]) {
      const r = ranBlock(file, '-lt 1 ]', { MAX_PAGES: value });
      assert.equal(r.status, status, `${file}, max_pages ${JSON.stringify(value)}: ${r.out}`);
    }
  }
});

// The same review, F-116: the prior reached prior.mjs as a word of its own, so one that begins `--file=` named a file of the
// runner's, whose text was registered in its place and travelled in the package, and `--help` registered nothing, exit 0.
test('a dispatched prior that begins like an option is registered as the text it is, and reads no file', () => {
  const said = 'the runner\'s own words, which no dispatch may read into a package, and long enough to be a prior of their own';
  const file = path.join(tempDir('fp-prior-file-'), 'of-the-runner.txt');
  writeText(file, said);
  for (const [prior, registered] of [
    [`--file=${file}`, null],
    ['--help me name what I expect: the vendor states a limit, it is per minute, and it differs between the plans I looked at', true],
  ]) {
    const root = makeProject();
    const r = ranBlock('collect.yml', 'bin/prior.mjs', { SCRATCH: root, KIT: KIT_ROOT, PRIOR: prior });
    const at = path.join(root, 'research', 'PRIOR.md');
    const text = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : '';
    assert.ok(!text.includes(said), `${prior}: the file's text was registered`);
    // Registered as its own text, or refused as one too short to be a prior: never a run that goes on without it.
    if (registered || r.status === 0) assert.ok(text.includes(prior), `${prior}: exit ${r.status}, registered ${JSON.stringify(text)}\n${r.out}`);
  }
});

// The same review, F-59: any step that failed after the collection ended the run with nothing uploaded. The step that keeps
// what it had collected, run over a collected project, over one with no page, and where the run stopped before it had a kit.
test('the collector\'s partial step keeps a collected project\'s files for the upload behind it, and nothing where no page was captured', () => {
  const ran = (root, over = {}) => {
    const temp = tempDir('fp-partial-step-');
    const output = path.join(temp, 'output');
    writeText(output, '');
    const r = ranBlock('collect.yml', ' partial --root ', { SCRATCH: root, KIT: KIT_ROOT, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, ...over });
    return { ...r, said: fs.readFileSync(output, 'utf8'), kept: path.join(temp, 'partial') };
  };
  const kept = ran(collectedProject());
  assert.deepEqual([kept.status, kept.said], [0, 'kept=yes\n'], kept.out);
  for (const rel of ['research/raw/.fetches.jsonl', 'research/EVIDENCE.md', 'AGENTS.md']) assert.ok(fs.existsSync(path.join(kept.kept, 'project', rel)), rel);
  for (const [what, r] of [['no page', ran(makeProject())], ['no kit', ran(makeProject(), { KIT: '' })]]) {
    assert.deepEqual([r.status, r.said, fs.existsSync(r.kept)], [0, '', false], `${what}: ${r.out}`);
  }
});

// The same review, F-19: the step that packages the corpus refused one whose page prints an example key - for its capture, then for
// the Finding the collector drafts from it - so nothing of a paid run was uploaded. Each step between the collection and the
// upload passes over what the collector makes of such a page: the package step as the runner runs it, and what the steps
// before and after it ask, asked here.
test('a corpus whose page prints a key passes every step of the collector between the collection and the upload', () => {
  const { root, key } = printsAKey();
  const [step] = runs.filter((r) => r.file === 'collect.yml' && r.body.includes('bin/handoff.mjs'));
  const checks = step.body.match(/for check in ([a-z -]+);/)[1].split(' ');
  assert.equal(checks.length, 5, step.body);
  assert.ok(verifyHandoff(root).ok, JSON.stringify(verifyHandoff(root).findings));
  assert.deepEqual(runPreflight(root, { env: {} }).findings.filter((f) => f.severity === 'fail' && checks.includes(f.check)), []);
  const file = path.join(tempDir('fp-collector-steps-'), 'corpus.zip');
  const env = { SCRATCH: root, KIT: KIT_ROOT, ARTIFACT_PATH: file, CLIENT_REF: '', GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_SHA: '0'.repeat(40), GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1' };
  const r = ranBlock('collect.yml', '"create",', env);
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes('in text research/raw/ holds') && !r.out.includes(key), r.out);
  assert.equal(validateArtifact({ file }).status, 'PASS');
});

// The phase-2 review of the docs, round 5, 2026-12-24, finding 9: a dispatch whose only search found nothing failed in the integrity step, which
// said that the corpus "did not arrive whole", under handoff's advice to collect here, commit and push. A ledger that holds an entry, a failed
// page's too, goes on to handoff as before: that run is packaged as COLLECTION_FAILED, with its reasons.
test('the collector\'s integrity step says that a run collected no page, and still fails; what the ledger holds goes to handoff', () => {
  requireCapability(BASH, 'BASH-NOT-FOUND', 'no bash on this host to run the step with');
  const [step] = runs.filter((r) => r.file === 'collect.yml' && r.body.includes('bin/handoff.mjs'));
  const dir = tempDir('fp-integrity-');
  const kit = path.join(dir, 'kit');
  for (const [name, code] of [['handoff.mjs', 1], ['preflight.mjs', 0]]) writeText(path.join(kit, 'bin', name), `console.log('asked ${name}'); process.exit(${code});\n`);
  const ran = (ledger) => {
    const scratch = fs.mkdtempSync(path.join(dir, 'run-'));
    if (ledger !== null) writeText(path.join(scratch, 'research', 'raw', '.fetches.jsonl'), ledger);
    const env = { ...process.env, PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter), SCRATCH: scratch, KIT: kit };
    const r = spawnSync(BASH, ['-c', step.body], { encoding: 'utf8', timeout: 60_000, windowsHide: true, env });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  for (const ledger of [null, '']) {
    const r = ran(ledger);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /^::error::the run collected no page: the collect step's log says /m);
    assert.doesNotMatch(r.out, /asked|did not arrive whole/, r.out);
  }
  const failed = ran('{"op":"fail"}\n');
  assert.equal(failed.status, 1, failed.out);
  assert.match(failed.out, /asked handoff\.mjs[\s\S]*did not arrive whole/, failed.out);
  assert.doesNotMatch(failed.out, /collected no page/, failed.out);
});

// ADR-0301, amended 2026-12-28: the two clients refuse such text before they dispatch, and GitHub's own page asked nothing.
test('the collector refuses an input that holds text shaped like a key before the inputs reach a step, and prints none of it', () => {
  const file = 'collect.yml';
  const [script] = all.filter((one) => one.file === file && one.body.includes('keyShapedInput'));
  const key = `ghp_${'a1B2'.repeat(9)}`;
  const asked = (inputs) => {
    const event = path.join(tempDir('fp-event-'), 'event.json');
    fs.writeFileSync(event, JSON.stringify({ inputs }));
    const r = spawnSync(process.execPath, ['-e', script.body], { cwd: path.resolve(KIT_ROOT, '..'), encoding: 'utf8', timeout: 60_000, windowsHide: true, env: { ...process.env, GITHUB_EVENT_PATH: event } });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const clean = { topic: 'Access keys and their limits', prior: 'I expect a limit.', prefer: 'docs.github.com', client_ref: 'job-1', queries: 'rate limits\r\nhttps://keys.example/access?page=2' };
  assert.deepEqual(asked(clean).status, 0, asked(clean).out);
  assert.equal(asked({ topic: 'a topic alone' }).status, 0);
  for (const [name, inputs] of [
    ...['topic', 'prior', 'prefer', 'client_ref'].map((input) => [input, { [input]: `x ${key}` }]),
    ['queries, line 1,', { queries: `why does ${key} fail` }], ['queries, line 2,', { queries: `rate limits\nhttps://a.example/x?token=${key}` }],
  ]) {
    const r = asked({ ...clean, ...inputs });
    assert.equal(r.status, 1, `${name}: ${r.out}`);
    assert.ok(new RegExp(`^::error::${name} `, 'm').test(r.out) && !r.out.includes(key), `${name}: ${r.out}`);
  }
  const steps = fs.readFileSync(path.join(WORKFLOWS, file), 'utf8').split(/^ {6}- /m);
  const at = steps.findIndex((step) => step.includes('keyShapedInput'));
  assert.doesNotMatch(steps[at], /\binputs\.\w+ *\}\}/, 'the step\'s own environment would print the text');
  const first = steps.findIndex((step) => /inputs\.(?:topic|prior|prefer|queries|client_ref) *\}\}/.test(step.replace(/^ *#.*$/gm, '')) && /^name: /.test(step));
  assert.ok(at > 0 && at < first, `step ${at} asks, and step ${first} is the first given one of them`);
});

test('the run-block check catches a real shell syntax error, so it is not vacuously green', () => {
  requireCapability(BASH, 'BASH-NOT-FOUND', 'no bash on this host to parse the workflow run blocks with');
  const yaml = [
    'jobs:', '  x:', '    steps:',
    '      - name: fine', '        run: |', '          echo "${{ inputs.value }}"', '          if [ -n "$A" ]; then echo a; fi',
    '      - name: broken', '        run: |', '          if [ -n "$A" ]; then', '            echo never closed',
  ].join('\n');
  const blocks = runBlocks(yaml, 'probe.yml');
  assert.equal(blocks.length, 2);
  assert.equal(bashSyntax(blocks[0].body), null, `a valid block was refused: ${bashSyntax(blocks[0].body)}`);
  assert.notEqual(bashSyntax(blocks[1].body), null, 'an unclosed if was accepted');
});
