// The verdict: which findings block, which warn, and whether the answer is PASS.
// Severity policy is the OPERATOR's machine config, not the agent's pick.

import { spawnSync } from 'node:child_process';
import { test, describe, assert, makePassingProject, corrupt, rechained, tempDir, fs, path, KIT_ROOT } from './harness.mjs';
import { PATHS, resolve, writeText } from '../lib/core.mjs';
import { runPreflight, verdictContext, readGateState, fixCommand } from '../lib/preflight.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { CHECK_NAMES } from '../lib/checks.mjs';

describe('preflight');

function envWith(config) {
  const dir = tempDir('fetchproof-policy-');
  const file = path.join(dir, 'fetchproof.config.json');
  writeText(file, JSON.stringify(config));
  return { ...process.env, FETCHPROOF_CONFIG: file };
}

test('a corpus that deserves it passes, with every check reporting', () => {
  const verdict = runPreflight(makePassingProject());
  assert.equal(verdict.pass, true);
  assert.equal(verdict.counts.fail, 0);

  // EVERY check reports - that is the invariant, and it is what stops a check being
  // silently skipped. It used to be asserted as "every check reports a PASS", which was
  // true only while no check had anything to say about the fixture. `corroboration` does:
  // the fixture's single unknown rests on a single row, which is precisely the shape it
  // exists to report. Renaming the fixture or padding it with a second source to keep the
  // old wording would have been tuning the world to fit the assertion.
  assert.equal(new Set(verdict.findings.map((f) => f.check)).size, CHECK_NAMES.length,
    'each check must report, even when it has nothing to say');

  // And the one thing it does have to say is named, rather than left as a count nobody
  // would notice changing.
  assert.deepEqual(verdict.warnings.map((f) => `${f.check}/${f.rule}`), ['corroboration/single-source'],
    'the fixture is single-sourced on purpose; any other warning here is a regression');
});

// Independent audit 2026-11-04, its harness cases S02, S03, S04 and S21 and its open question 9: a
// truncated plan.json failed the gate, and one holding an array or not there at all passed it; a map
// that was not there passed with one warning, and so did a map whose table was out of the reader's
// sight. The plan's loss and an unread map now fail; a map that is not there keeps its warning
// (ADR-0233; the owner's decision of 2026-11-08, D5 b, for the map).
test('the verdict on the audit\'s harness cases: a plan missing or holding an array fails as a truncated one does, and only a map not there passes', () => {
  const cases = [
    ['S02 plan.json truncated', (dir) => writeText(resolve(dir, PATHS.plan), '{"topic": "Fixture topic", "queries": ['), ['corpus-shape/plan-unparsed']],
    ['S03 plan.json an array', (dir) => writeText(resolve(dir, PATHS.plan), '[]\n'), ['corpus-shape/plan-unparsed']],
    ['S04 plan.json missing', (dir) => fs.rmSync(resolve(dir, PATHS.plan)), ['corpus-shape/plan-missing']],
    ['S21 MAP.md missing', (dir) => fs.rmSync(resolve(dir, PATHS.map)), []],
    ['MAP.md kept in an HTML comment', (dir) => corrupt(dir, PATHS.map, (text) => `${text.replace('| ID |', '<!--\n| ID |')}-->\n`), ['subtopic-coverage/map-unparsed']],
  ];
  for (const [label, change, failing] of cases) {
    const dir = makePassingProject();
    change(dir);
    const verdict = runPreflight(dir);
    assert.deepEqual(verdict.failures.map((f) => `${f.check}/${f.rule}`), failing, label);
    assert.equal(verdict.pass, failing.length === 0, label);
  }
  const unmapped = makePassingProject();
  fs.rmSync(resolve(unmapped, PATHS.map));
  assert.deepEqual(runPreflight(unmapped).warnings.map((f) => `${f.check}/${f.rule}`), ['subtopic-coverage/no-coverage-claim', 'corroboration/single-source'],
    'a project with no map is told, once, that it makes no coverage claim');
});

// Independent audit 2026-11-04, FP-038 (B-9) and FP-037 (B-7), on its harness cases: a | in the
// contract's Evidence failed the gate as a bad status naming an Evidence fragment (T7b), and one in a
// DISMISSED row's Covered by did the same in the map; `e-01` failed as citing nothing, with no word of
// the typo (T13); and U-1's ID written with a non-breaking hyphen failed once for the typo and five
// times more, once for each subtopic citing U-1 (T10). ADR-0244.
test('the verdict on the audit\'s row-cell cases: a | in Evidence or Covered by passes with its warning, a near-miss citation is named, and a near-miss ID fails once', () => {
  const cases = [
    ['T7b a | in Evidence', PATHS.discovery, (text) => text.replace('E-01: 10 requests per minute', 'E-01 (pricing page | 10 requests per minute'), []],
    ['a | in Covered by', PATHS.map, (text) => text.replace('| DISMISSED | public docs, personal', '| DISMISSED | public docs | personal'), []],
    ['T13 e-01', PATHS.discovery, (text) => text.replace('E-01:', 'e-01:'), ['unknown-closure/no-evidence']],
    ['T10 U-1 with a non-breaking hyphen', PATHS.discovery, (text) => text.replace('| U-1 |', `| U${String.fromCharCode(0x2011)}1 |`),
      ['discovery-contract/no-unknowns', 'hygiene/malformed-id']],
  ];
  for (const [label, rel, change, failing] of cases) {
    const dir = makePassingProject();
    corrupt(dir, rel, change);
    const verdict = runPreflight(dir);
    assert.deepEqual(verdict.failures.map((f) => `${f.check}/${f.rule}`), failing, label);
    if (!failing.length) assert.ok(verdict.warnings.some((f) => f.rule === 'table-arity'), `${label}: the split row was not named`);
  }
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('E-01:', 'e-01:'));
  assert.match(runPreflight(dir).failures[0].detail, /`e-01` in its Evidence cell is not read as a citation: write E-01/);
});

// The reader gate's first batch of random pages (ADR-0239; rendered 2026-11-09): GitHub shows a row's
// first cells and drops the rest, so a | left of Status shows a fragment of the row as its Status,
// while the gate read the Status as written and passed with a warning (since 2026-09-27). The row now
// fails once, as hygiene's table-split naming the line, both Statuses and the remedy; a | right of
// Status still passes with its warning (the test above). ADR-0244.
test('the verdict on a row with more cells than its header: a | left of Status fails once, naming the Status GitHub shows', () => {
  const cases = [
    ['a | in Unknown', PATHS.discovery, (text) => text.replace('| What does the free tier allow? |', '| What does the free | tier allow? |'),
      /^research\/DISCOVERY\.md:\d+ row `U-1` .*its Status is `Sets the collector's budget` on GitHub and `CLOSED` as the kit reads it - write the \| as \\\|$/],
    ['a | in the map\'s Why it matters', PATHS.map, (text) => text.replace('| Decides the collection design |', '| Decides the | collection design |'),
      /^research\/MAP\.md:\d+ row `D-1` .*its Status is `collection design` on GitHub and `COVERED` as the kit reads it/],
  ];
  for (const [label, rel, change, words] of cases) {
    const dir = makePassingProject();
    corrupt(dir, rel, change);
    const verdict = runPreflight(dir);
    assert.deepEqual(verdict.failures.map((f) => `${f.check}/${f.rule}`), ['hygiene/table-split'], label);
    assert.match(verdict.failures[0].detail, words, label);
    assert.deepEqual(verdict.warnings.map((f) => `${f.check}/${f.rule}`), ['corroboration/single-source'], `${label}: the row was named twice`);
  }
});

test('the verdict names what blocks, and prints one fix', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.failures.length);
  assert.match(fixCommand(), /preflight\.mjs/);
});

test('--strict promotes every warning to a failure', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, `${PATHS.raw}/2026-01-01-orphan-x-00000000.md`), '---\nurl: https://x.invalid/orphan\nretrieved: 2026-01-01\n---\n\nbody\n');

  const relaxed = runPreflight(dir);
  assert.equal(relaxed.pass, true);
  assert.ok(relaxed.counts.warn > 0);

  const strict = runPreflight(dir, { strict: true });
  assert.equal(strict.pass, false);
  assert.ok(strict.failures.every((f) => f.promoted === 'strict' || f.severity === 'fail'));
});

// Independent audit 2026-11-04, FP-066 (B-14): `--json` mapped each finding to its severity, check, rule
// and detail, and dropped the `promoted` mark the verdict sets, so under --strict or evidencePolicy=strict
// a warning a promotion made a failure read as a failure of its own. Such a finding carries the mark and
// the severity it was raised from; a finding nothing promoted keeps its four fields.
test('preflight --json names a failure a promotion made, and the warning it was', () => {
  const dir = makePassingProject();
  const home = tempDir('fetchproof-promoted-home-');
  const json = (args, config) => {
    const file = path.join(home, `${config.evidencePolicy}.json`);
    writeText(file, JSON.stringify(config));
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'preflight.mjs'), '--json', ...args], {
      cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 60_000,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: file },
    });
    const verdict = JSON.parse(r.stdout);
    for (const finding of verdict.findings) {
      assert.deepEqual(Object.keys(finding), finding.promoted
        ? ['severity', 'check', 'rule', 'detail', 'promoted', 'promotedFrom'] : ['severity', 'check', 'rule', 'detail'], JSON.stringify(finding));
    }
    return { status: r.status, single: verdict.findings.find((f) => f.check === 'corroboration' && f.rule === 'single-source') };
  };
  // The fixture's one warning (the first test above), which nothing promotes here.
  const plain = json([], { evidencePolicy: 'pluralist' });
  assert.deepEqual([plain.status, plain.single?.severity, plain.single?.promoted], [0, 'warn', undefined]);
  for (const [args, policy, promoted] of [[['--strict'], 'pluralist', 'strict'], [[], 'strict', 'evidencePolicy=strict']]) {
    const { status, single } = json(args, { evidencePolicy: policy });
    assert.equal(status, 1, `${args.join(' ')} over evidencePolicy=${policy} passed`);
    assert.deepEqual(single && [single.severity, single.promoted, single.promotedFrom], ['fail', promoted, 'warn'], JSON.stringify(single));
  }
});

test('evidencePolicy=strict fails transport and completeness findings; pluralist warns', () => {
  const dir = makePassingProject();
  // Chained again: the edit alone would break the entry hash, and then the failure under
  // test would be the wrong one.
  rechained(dir, () => ({ transport: 'agent page fetch' }));

  const pluralist = runPreflight(dir, { env: envWith({ evidencePolicy: 'pluralist' }) });
  assert.equal(pluralist.pass, true, 'the pluralist operator gets a warning');
  assert.ok(pluralist.warnings.some((f) => f.check === 'transport-provenance'));

  const strict = runPreflight(dir, { env: envWith({ evidencePolicy: 'strict' }) });
  assert.equal(strict.pass, false, 'the strict operator gets a failure');
  assert.ok(strict.failures.some((f) => f.check === 'transport-provenance' && f.promoted === 'evidencePolicy=strict'));
});

test('the evidence policy hardens evidence checks, and leaves hygiene alone', () => {
  // Rewritten 2026-09-21, when `corroboration` joined the policy set and this test went
  // red. It had inferred "hygiene is not hardened" from the WHOLE verdict passing, which
  // was always a proxy: any other policy check firing on the fixture breaks it, and one
  // did - the fixture project has a single unknown resting on a single row, which is
  // exactly what corroboration exists to report.
  //
  // So it now isolates the claim instead of inferring it.
  const dir = makePassingProject();
  writeText(resolve(dir, `${PATHS.raw}/2026-01-01-orphan-x-00000000.md`), '---\nurl: https://x.invalid/orphan\nretrieved: 2026-01-01\n---\n\nbody\n');

  const strictEnv = envWith({ evidencePolicy: 'strict' });
  const hygieneOnly = runPreflight(dir, { env: strictEnv, only: ['hygiene'] });
  assert.deepEqual(hygieneOnly.failures, [], 'an uncited capture is untidy, not unproven - hygiene is not an evidence-policy check');
  assert.ok(hygieneOnly.warnings.length > 0, 'and it should still have said something');

  // The mirror: a check that IS in the policy set does harden, on the same project.
  const corroborationOnly = runPreflight(dir, { env: strictEnv, only: ['corroboration'] });
  assert.ok(corroborationOnly.failures.length, 'a single-sourced unknown must fail under evidencePolicy=strict');
  assert.ok(corroborationOnly.failures.some((f) => f.promoted === 'evidencePolicy=strict'),
    'and the promotion must be attributed, so a reader can tell a policy failure from a rule failure');

  // And under the default policy, neither of them blocks.
  const pluralist = runPreflight(dir, { env: envWith({ evidencePolicy: 'pluralist' }) });
  assert.equal(pluralist.pass, true, 'adding a check must not break every corpus that was passing');
});

test('--check runs a subset, and an unknown name is an error naming the registry', () => {
  const dir = makePassingProject();
  const one = runPreflight(dir, { only: ['citations'] });
  assert.deepEqual([...new Set(one.findings.map((f) => f.check))], ['citations']);
  assert.throws(() => runPreflight(dir, { only: ['nope'] }), /Known checks/);
});

// Fable's review, 2026-12-24, F-34: `--check hygiene` printed "PASS  0 blocking ..." and `"pass": true` of a project whose
// capture was edited, to an agent told not to build before it sees a PASS.
test('a run of some of the checks is PARTIAL: no line of it begins PASS, its JSON holds no pass, and it still exits by what it found', () => {
  const dir = makePassingProject();
  const [capture] = readCorpus(dir).captures.byFile.keys();
  corrupt(dir, capture, (text) => text.replace('10 requests', '900 requests'));
  const env = envWith({ evidencePolicy: 'pluralist' });
  const run = (...args) => {
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'preflight.mjs'), ...args], { cwd: dir, encoding: 'utf8', windowsHide: true, env });
    return { status: r.status, out: r.stdout, json: args.includes('--json') && JSON.parse(r.stdout) };
  };
  for (const args of [[], ['--quiet'], ['--show-pass']]) {
    const { status, out } = run('--check', 'hygiene', ...args);
    assert.equal(status, 0, out);
    assert.match(out, /^PARTIAL {2}0 blocking, 0 warning\(s\), 1 passing {2}\[1 of \d+ checks: hygiene; evidencePolicy=pluralist\]\nNot the gate's verdict, .* node .*preflight\.mjs"?\n$/m);
    assert.doesNotMatch(out, /^\W*PASS/m);
  }
  const { json } = run('--check', 'hygiene', '--json');
  assert.deepEqual([json.pass, json.partial, json.checks, json.counts.fail], [false, true, ['hygiene'], 0]);
  const failing = run('--check', 'hygiene', '--check', 'provenance');
  assert.deepEqual([failing.status, /^FAIL {2}1 blocking, .*\[2 of \d+ checks: provenance, hygiene; /m.test(failing.out)], [1, true], failing.out);
  // Every check asked for by name is the verdict.
  const whole = run('--json');
  assert.deepEqual(run('--json', ...CHECK_NAMES.flatMap((name) => ['--check', name])), whole);
  assert.deepEqual([whole.status, whole.json.partial], [1, undefined]);
});

test('verdictContext reads the corpus, the gate state and the policy TOGETHER', () => {
  const dir = makePassingProject();
  const context = verdictContext(dir);
  assert.equal(context.root, dir);
  assert.ok(context.corpus.chain, 'the chain is verified as part of the context');
  assert.equal(context.gate.gateOff, false);
  assert.equal(context.evidencePolicy, 'pluralist');
});

test("an injected corpus takes its gate state from the SNAPSHOT'S root, never the cwd", () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.gateOff), 'off\n');
  const corpus = readCorpus(dir);

  const context = verdictContext(dir, { corpus });
  assert.equal(context.gate.gateOff, true);
  assert.equal(context.root, dir);
  assert.notEqual(context.root, process.cwd(), 'the same snapshot cannot yield a different verdict elsewhere');
});

// Independent audit 2026-11-04, FP-061 (A-13) and its open question 31: the commit gate, which judges a copy of the index, had the
// gate state read of the copy, threw it away and read it again of the repository, two `git config` for each verdict.
test('the gate state is read once, of the folder the caller names, where the corpus is a copy of it', () => {
  const repository = makePassingProject();
  const copy = makePassingProject();
  writeText(resolve(repository, PATHS.gateOff), '');
  const context = verdictContext(repository, { corpus: readCorpus(copy), gateRoot: repository });
  assert.equal(context.root, copy, 'the corpus judged is the copy');
  assert.equal(context.gate.gateOff, true, 'the gate state is the copy\'s, not the repository\'s');
  const gate = fs.readFileSync(path.join(KIT_ROOT, 'lib', 'gate.mjs'), 'utf8');
  assert.match(gate, /verdictContext\(root, \{ corpus: snapshot, env, gateRoot: root \}\)/);
  assert.doesNotMatch(gate, /\breadGateState\(/, 'the commit gate reads the gate state a second time');
});

test('readGateState sees GATE_OFF', () => {
  const dir = makePassingProject();
  assert.equal(readGateState(dir).gateOff, false);
  writeText(resolve(dir, PATHS.gateOff), '');
  assert.equal(readGateState(dir).gateOff, true);
});

test('runPreflight accepts a pre-read corpus, so a caller does not pay twice', () => {
  const dir = makePassingProject();
  const corpus = readCorpus(dir);
  const first = runPreflight(dir, { corpus });
  const second = runPreflight(dir, { corpus });
  assert.deepEqual(
    first.findings.map((f) => `${f.check}/${f.rule}/${f.severity}`),
    second.findings.map((f) => `${f.check}/${f.rule}/${f.severity}`),
  );
});

test('the maxAgeDays that judges staleness is the operator\'s, not a constant', () => {
  // Thirty days before TODAY: a fixed date outgrows any "generous" window on its own
  // (2026-01-01 against 3650 days did, on a forward clock; found 2026-09-30, break-test).
  const dir = makePassingProject(undefined, { date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10) });
  const generous = runPreflight(dir, { env: envWith({ maxAgeDays: 365 }) });
  assert.equal(generous.warnings.some((f) => f.rule === 'stale-evidence'), false);

  const tight = runPreflight(dir, { env: envWith({ maxAgeDays: 7 }) });
  assert.ok(tight.warnings.some((f) => f.rule === 'stale-evidence'));
});

test('a gated project with no contract fails harder than an ungated one', () => {
  const dir = makePassingProject();
  fs.rmSync(resolve(dir, PATHS.discovery));
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.failures.some((f) => f.rule === 'contract-missing'));
});

// The modules under lib/, bin/ and hooks/ that call `name(` on a line that is not a comment,
// `skip` (where it is defined) aside; and the first line of a file that starts with `start`.
const LF = String.fromCharCode(10);
const REPO = path.resolve(KIT_ROOT, '..');
function callersOf(name, skip) {
  const call = new RegExp(`[^.A-Za-z0-9_$]${name}[(]`);
  const found = [];
  for (const dir of ['lib', 'bin', 'hooks']) {
    for (const file of fs.readdirSync(path.join(KIT_ROOT, dir)).filter((f) => f.endsWith('.mjs'))) {
      if (`${dir}/${file}` === skip) continue;
      const code = fs.readFileSync(path.join(KIT_ROOT, dir, file), 'utf8').split(LF)
        .filter((line) => !['//', '*', '/*'].some((mark) => line.trimStart().startsWith(mark)));
      if (code.some((line) => call.test(` ${line}`))) found.push(`${dir}/${file}`);
    }
  }
  return found;
}
const lineOf = (file, start) => fs.readFileSync(file, 'utf8').split(LF).find((line) => line.startsWith(start)) ?? '';

// Independent audit 2026-11-04, FP-004 (A-5): this module's header, CONTEXT.md and the map gave
// runPreflight three callers - the commit gate, the edit gate, the CLI - while six modules called
// it. ADR-0225 corrected the map; the header and CONTEXT.md still said three. Wherever the count is
// stated, it is the number of modules that call it, read from the source.
test('every count of runPreflight\'s callers is the number of modules that call it', () => {
  const callers = callersOf('runPreflight', 'lib/preflight.mjs');
  assert.ok(callers.length >= 2, `found ${callers.length} callers - this test is looking in the wrong place`);
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const repo = REPO;
  const places = {
    'lib/preflight.mjs, its header': fs.readFileSync(path.join(KIT_ROOT, 'lib', 'preflight.mjs'), 'utf8').split(LF + LF)[0],
    'CONTEXT.md, its preflight row': lineOf(path.join(repo, 'CONTEXT.md'), '| **preflight** |'),
    'docs/ARCHITECTURE.md, its preflight.mjs row': lineOf(path.join(repo, 'docs', 'ARCHITECTURE.md'), '| `preflight.mjs` |'),
  };
  for (const [where, text] of Object.entries(places)) {
    const said = text.match(/one function, ([a-z0-9]+) callers/i);
    assert.ok(said, `${where} states no count of callers this test reads - this test is vacuous there`);
    assert.equal(words[said[1].toLowerCase()] ?? Number(said[1]), callers.length,
      `${where} says ${said[1]} callers; ${callers.length} modules call runPreflight: ${callers.join(', ')}`);
  }
});

// Independent audit 2026-11-04, FP-004 (A-5), as above: CONTEXT.md gave the gate verdict,
// `evaluate()`, "all three callers", while two modules call it - one for each gate - and it named
// neither.
test('CONTEXT.md\'s gate verdict names every module that calls evaluate', () => {
  const callers = callersOf('evaluate', 'lib/gate.mjs');
  assert.ok(callers.length >= 1, 'found no caller of evaluate - this test is looking in the wrong place');
  const row = lineOf(path.join(REPO, 'CONTEXT.md'), '| **gate verdict** |');
  assert.ok(row, 'CONTEXT.md has no gate verdict row - this test is vacuous');
  for (const caller of callers) assert.ok(row.includes(caller), `CONTEXT.md's gate verdict does not name ${caller}: ${row}`);
});
