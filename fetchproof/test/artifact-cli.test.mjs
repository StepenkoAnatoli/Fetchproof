// The CLI, run as a process, because the exit code IS the interface.
//
// Every other test in this area imports a function and reads a return value. A caller in
// a workflow reads `$?` and stdout, and those are produced by argument parsing, flag
// handling and `process.exit` - none of which the library tests exercise. A validator
// that returns FAIL and a CLI that exits 0 anyway is a green suite and a broken gate.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, fs, path, cleanup, KIT_ROOT } from './harness.mjs';
import { sha256, PATHS } from '../lib/core.mjs';
import { createArtifact } from '../lib/artifact.mjs';
import { collectedProject, approvedProject, capturePage, printsAKey, seal, basePackage, IDENTITY, withMachineConfig } from './artifact-fixtures.mjs';
import { tempDir, requireCapability, makePassingProject, makeProject, corrupt } from './harness.mjs';
import { openZip } from '../lib/artifact-zip.mjs';
import { deriveState } from '../lib/artifact-state.mjs';
import { whatRemains } from '../lib/dispatch.mjs';

describe('artifact-cli');

const scratch = tempDir('fp-cli-');
const CLI = path.join(KIT_ROOT, 'bin', 'artifact.mjs');

function run(args, options = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8', timeout: 60_000, windowsHide: true, ...options,
  });
  return { code: result.status, out: String(result.stdout ?? ''), err: String(result.stderr ?? '') };
}

function packageTo(name, root, overrides = {}) {
  const built = createArtifact({ root, ...IDENTITY, ...overrides });
  const file = path.join(scratch, `${name}.zip`);
  fs.writeFileSync(file, built.bytes);
  return { file, built };
}

const CREATE_FLAGS = ['--repository', 'example-org/example-project', '--ref', 'main',
  '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'start-research.yml', '--run-id', '35548135379'];

// ---------------------------------------------------------------- exit codes

test('a valid collected package exits 0 and says building is NOT authorized', () => {
  const { file } = packageTo('collected', collectedProject(), { clientRef: 'job-a' });
  const r = run(['validate', '--file', file]);
  assert.equal(r.code, 0, `expected exit 0, got ${r.code}\n${r.out}${r.err}`);
  assert.ok(/PASS/.test(r.out), r.out);
  assert.ok(/NOT authorized/.test(r.out), 'the verdict line must say building is not authorized');
  assert.ok(/does NOT authorize building/.test(r.out),
    'exit 0 on a collected corpus is the most misreadable result this tool produces, so it says so in words');
});

test('a valid approved package exits 0 and says building IS authorized', () => {
  const { file } = packageTo('approved', approvedProject(), { clientRef: 'job-b' });
  const r = run(['validate', '--file', file]);
  assert.equal(r.code, 0, `${r.out}${r.err}`);
  assert.ok(/build AUTHORIZED/.test(r.out), r.out);
});

test('an invalid package exits 1', () => {
  const { payload, manifest } = basePackage(collectedProject());
  const broken = seal(payload, manifest, { breakDigest: true });
  const file = path.join(scratch, 'broken.zip');
  fs.writeFileSync(file, broken);
  const r = run(['validate', '--file', file]);
  assert.equal(r.code, 1, `expected exit 1, got ${r.code}\n${r.out}`);
  assert.ok(/MANIFEST-HASH-MISMATCH/.test(r.out), r.out);
});

test('an unsupported format major exits 2, not 1', () => {
  const { payload, manifest } = basePackage(collectedProject());
  const future = seal(payload, { ...manifest, formatVersion: '3.0.0' });
  const file = path.join(scratch, 'future.zip');
  fs.writeFileSync(file, future);
  const r = run(['validate', '--file', file]);
  assert.equal(r.code, 2, `a newer package is incomplete here, not invalid: got ${r.code}\n${r.out}`);
});

test('a missing file exits 3 - blocked, because no verdict was reached', () => {
  const r = run(['validate', '--file', path.join(scratch, 'nope.zip')]);
  assert.equal(r.code, 3, `${r.out}${r.err}`);
});

// ---------------------------------------------------------------- arguments

test('no command, and a command missing its arguments, print help', () => {
  const bare = run([]);
  assert.ok(/artifact - the portable Fetchproof package/.test(bare.out), bare.out);
  assert.equal(bare.code, 2);

  const noFile = run(['validate']);
  assert.equal(noFile.code, 3);
  assert.ok(/needs --file/.test(noFile.err), noFile.err);

  const noIdentity = run(['create', '--root', '.']);
  assert.equal(noIdentity.code, 3);
  assert.ok(/--repository/.test(noIdentity.err), noIdentity.err);
});

test('--expect-client-ref accepts the matching job and refuses another', () => {
  const { file } = packageTo('correlated', collectedProject(), { clientRef: 'job-c' });
  assert.equal(run(['validate', '--file', file, '--expect-client-ref', 'job-c']).code, 0);

  const wrong = run(['validate', '--file', file, '--expect-client-ref', 'job-d']);
  assert.equal(wrong.code, 1);
  assert.ok(/CLIENT-REF-MISMATCH/.test(wrong.out), wrong.out);
});

test('--build-authorized is REFUSED, not ignored, and says why', () => {
  // Ignoring it was safe and misleading: exit 0 plus a package back is every reason for
  // an integrator to believe the option was understood and honoured. It was not. The
  // refusal removes the wrong belief at the moment it forms.
  const out = path.join(scratch, 'forged.zip');
  const r = run(['create', '--root', collectedProject(), '--output', out,
    '--repository', 'o/r', '--ref', 'main', '--commit', '0'.repeat(40),
    '--workflow', 'w.yml', '--run-id', '7', '--build-authorized', 'true']);

  assert.equal(r.code, 3, `expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
  assert.ok(/unknown option --build-authorized/.test(r.err), r.err);
  assert.ok(/Authorization is derived from the project and cannot be supplied/.test(r.err),
    'the message must say WHY, not only that the spelling is unknown - there is no correct spelling to hunt for');
  assert.ok(!fs.existsSync(out), 'nothing should be written when the arguments are refused');
});

test('every authorization-shaped flag is refused by name', () => {
  for (const flag of ['--build-authorized', '--authorize', '--approved', '--state', '--gate-verdict', '--force-approve']) {
    const r = run(['create', '--root', collectedProject(), '--output', path.join(scratch, 'never.zip'),
      '--repository', 'o/r', '--ref', 'main', '--commit', '0'.repeat(40),
      '--workflow', 'w.yml', '--run-id', '7', flag, 'x']);
    assert.equal(r.code, 3, `${flag} should be refused, got exit ${r.code}`);
    assert.ok(/Authorization is derived/.test(r.err), `${flag} should be refused with the reason: ${r.err}`);
  }
});

test('an ordinary typo is refused too, without the authorization sentence', () => {
  const r = run(['validate', '--file', 'x.zip', '--jsonn']);
  assert.equal(r.code, 3);
  assert.ok(/unknown option --jsonn/.test(r.err), r.err);
  assert.ok(!/Authorization is derived/.test(r.err),
    'a misspelled --json is not an authorization attempt and should not be told about one');
});

// Found 2026-10-11 (#280): parseFlags reads a bare flag as `true`, and create only asked whether
// a required flag was PRESENT. A bare --ref went into the manifest as the string "true", a bare
// --run-id as Number(true) = 1, a bare --output wrote a package literally named "true" - and the
// package re-validated PASS, so nothing downstream could tell invented provenance from real.
test('create refuses a bare --ref, --run-id or --output by name, and writes nothing', () => {
  for (const bare of ['--ref', '--run-id', '--output']) {
    const cwd = tempDir('fp-cli-bare-');
    const args = ['create', '--root', collectedProject(), '--repository', 'o/r', '--commit', '0'.repeat(40), '--workflow', 'w.yml'];
    if (bare !== '--ref') args.push('--ref', 'main');
    if (bare !== '--run-id') args.push('--run-id', '7');
    if (bare !== '--output') args.push('--output', path.join(cwd, 'p.zip'));
    args.push(bare);
    const r = run(args, { cwd });
    assert.equal(r.code, 3, `${bare}: expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
    assert.ok(new RegExp(`^${bare} needs a value`, 'm').test(r.err), `${bare} was not refused by name:\n${r.err}`);
    assert.deepEqual(fs.readdirSync(cwd), [], `${bare}: something was written in the working folder`);
  }
});

// #330: --output over the ledger packaged the ledger, then replaced it with the package, and
// said "re-validated after writing: PASS"; under research/raw/ it left a stray file there.
test('create refuses an --output in research/raw/ by name before the package is built, and writes nothing', () => {
  const root = collectedProject();
  const ledger = path.join(root, 'research', 'raw', '.fetches.jsonl');
  const before = sha256(fs.readFileSync(ledger));
  const identity = ['--client-ref', 'probe', '--repository', 'o/r', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'collect.yml', '--run-id', '1'];
  for (const [output, named] of [['research/raw/.fetches.jsonl', /is the fetch ledger/], ['research/raw/stray.zip', /is inside research\/raw\//]]) {
    const r = run(['create', '--root', '.', '--output', output, ...identity], { cwd: root });
    assert.equal(r.code, 3, `${output}: expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
    assert.match(r.err, /^artifact create: refused - research\/raw\//m, r.err);
    assert.match(r.err, named, r.err);
    assert.match(r.err, /Name a path outside research\/raw\/\./, r.err);
    assert.equal(r.out, '', 'nothing was packaged, so nothing says "wrote"');
  }
  assert.equal(sha256(fs.readFileSync(ledger)), before, 'the ledger is byte-identical');
  assert.equal(fs.existsSync(path.join(root, 'research', 'raw', 'stray.zip')), false);
});

// Review of #330: --output resolves against the working folder, not --root, so packaging a
// nested project from the outer one wrote the package over the OUTER ledger; and the corpus's
// own files (the evidence table) were not refused at all.
test('create refuses an --output on the working folder\'s ledger or corpus files, whatever --root names', () => {
  const outer = collectedProject();
  const inner = makePassingProject(path.join(outer, 'docs', 'decisions', 'nested'));
  const guarded = ['research/raw/.fetches.jsonl', 'research/EVIDENCE.md'].map((rel) => path.join(outer, ...rel.split('/')));
  const before = guarded.map((f) => sha256(fs.readFileSync(f)));
  const identity = ['--client-ref', 'probe', '--repository', 'o/r', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'collect.yml', '--run-id', '1'];
  for (const [output, named] of [['research/raw/.fetches.jsonl', /is the fetch ledger/], ['research/EVIDENCE.md', /is the evidence table/]]) {
    const r = run(['create', '--root', inner, '--output', output, ...identity], { cwd: outer });
    assert.equal(r.code, 3, `${output}: expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
    assert.match(r.err, /^artifact create: refused - research\//m, r.err);
    assert.match(r.err, named, r.err);
    assert.equal(r.out, '');
  }
  assert.deepEqual(guarded.map((f) => sha256(fs.readFileSync(f))), before, 'the outer ledger and evidence table are byte-identical');
});

// The phase-2 review of the CLI output and escaping (2026-11-10), beside F4: the refusal printed through printableLine
// whole, so an --output the operator typed with a zero-width space was named as a path that is not the one typed -
// ADR-0218's decision 5 prints the operator's own folder as typed, as `wrote` does. The path prints as typed now, and the
// ID of the evidence row that cites it, which EVIDENCE.md wrote, escaped (ADR-0218, amended 2026-11-13).
test('create names a refused --output as typed, and the evidence row that cites it escaped', () => {
  const C = (n) => String.fromCharCode(n);
  const ZWSP = C(0x200b);
  const root = collectedProject();
  const identity = ['--client-ref', 'probe', '--repository', 'o/r', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'collect.yml', '--run-id', '1'];
  const typed = `research/raw/stray${ZWSP}.zip`;
  const inside = run(['create', '--root', '.', '--output', typed, ...identity], { cwd: root });
  assert.equal(inside.code, 3, `expected a refusal, got exit ${inside.code}\n${inside.out}${inside.err}`);
  assert.ok(inside.err.startsWith(`artifact create: refused - ${typed} is inside research/raw/; `), JSON.stringify(inside.err));
  const evidence = path.join(root, 'research', 'EVIDENCE.md');
  const capture = /\| (research\/raw\/[^ |]+) \|\s*$/m.exec(fs.readFileSync(evidence, 'utf8'))[1];
  fs.writeFileSync(evidence, fs.readFileSync(evidence, 'utf8').replace('| E-01 |', `| E-01${C(0x202e)} |`));
  const cited = run(['create', '--root', '.', '--output', capture, ...identity], { cwd: root });
  assert.equal(cited.code, 3, `expected a refusal, got exit ${cited.code}\n${cited.out}${cited.err}`);
  assert.ok(cited.err.startsWith(`artifact create: refused - ${capture} is the capture E-01${C(92)}u202e cites; `), JSON.stringify(cited.err));
  assert.ok(!cited.err.includes(C(0x202e)), `the evidence row's U+202E reached the terminal raw: ${JSON.stringify(cited.err)}`);
  assert.equal(fs.existsSync(path.join(root, ...typed.split('/'))), false, 'nothing was written at the refused path');
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 2, a regression of the test above's
// change: the refusal named the path by its real spelling within the working folder, which a link chose, so `exports`
// linked into a folder under research/raw/ whose name held U+2028, a line beginning PASS and U+202E (and ESC and BEL
// where the disk takes them) put that name raw into the refusal. The path is named as typed, and its spelling on disk
// follows escaped (ADR-0218, amended 2026-11-13). A junction on Windows, which needs no privilege; a symbolic link
// elsewhere.
test('create names a refused --output through a link as typed, and the link target it reaches escaped', () => {
  const C = (n) => String.fromCharCode(n);
  const root = collectedProject();
  const identity = ['--client-ref', 'probe', '--repository', 'o/r', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'collect.yml', '--run-id', '1'];
  const terminal = process.platform === 'win32' ? '' : `${C(27)}]0;x${C(7)}`;
  const target = path.join(root, 'research', 'raw', `drop${C(0x2028)}PASS  0 blocking, 0 warning(s), 14 passing${C(0x2028)}${C(0x202e)}${terminal}`);
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(root, 'exports'), process.platform === 'win32' ? 'junction' : 'dir');
  const r = run(['create', '--root', '.', '--output', 'exports/pkg.zip', ...identity], { cwd: root });
  const said = JSON.stringify(r.err);
  assert.equal(r.code, 3, `expected a refusal, got exit ${r.code}\n${r.out}${said}`);
  assert.ok(r.err.startsWith(`artifact create: refused - exports/pkg.zip (on disk research/raw/drop${C(92)}u2028PASS  0 blocking`), said);
  assert.ok(![C(0x2028), C(0x202e), C(27), C(7)].some((character) => r.err.includes(character)), `the link target's name reached the terminal raw: ${said}`);
  assert.equal(r.err.trimEnd().split(C(10)).length, 1, `the refusal is not one line: ${said}`);
  assert.deepEqual(fs.readdirSync(target), [], 'something was written through the link');
});

// The phase-2 review of the locks, round 8, 2026-11-15: the class of the two writers it found outside its task. A package
// named inside the project is a file of the project: with `exports` a link out of it, the package was written into the
// folder the link named. It is judged by the kit's one rule (`leadsOut`, ADR-0270) and refused, and nothing is written
// there. A junction on Windows, which needs no privilege; a symbolic link elsewhere.
test('create refuses an --output inside the project that leads out of it through a link, and writes nothing there', () => {
  const root = collectedProject();
  const identity = ['--client-ref', 'probe', '--repository', 'o/r', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567', '--workflow', 'collect.yml', '--run-id', '1'];
  const away = tempDir('fp-cli-away-');
  fs.symlinkSync(away, path.join(root, 'exports'), process.platform === 'win32' ? 'junction' : 'dir');
  const r = run(['create', '--root', '.', '--output', 'exports/pkg.zip', ...identity], { cwd: root });
  assert.equal(r.code, 3, `expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
  assert.equal(r.err, 'artifact create: refused - exports/pkg.zip leads out of the project through the link exports. The kit '
    + 'reads and writes only the project\'s own files, so nothing was read from it or written to it: make exports a folder of '
    + 'the project, then run again.\n');
  assert.deepEqual(fs.readdirSync(away), [], 'the package was written through the link');
});

// Found 2026-10-11 (#286): a repeated --ref was joined with a comma into the manifest, and
// the package it wrote validated PASS with `"ref": "a,b"`.
test('create refuses a flag given twice by name, and writes nothing', () => {
  const cwd = tempDir('fp-cli-twice-');
  const r = run(['create', '--root', collectedProject(), '--repository', 'o/r', '--commit', '0'.repeat(40), '--workflow', 'w.yml',
    '--run-id', '7', '--output', path.join(cwd, 'p.zip'), '--ref', 'a', '--ref', 'b'], { cwd });
  assert.equal(r.code, 3, `expected a refusal, got exit ${r.code}\n${r.out}${r.err}`);
  assert.ok(/^--ref was given twice/m.test(r.err), `--ref was not refused by name:\n${r.err}`);
  assert.deepEqual(fs.readdirSync(cwd), [], 'something was written in the working folder');
});

test('validate refuses a bare --file by name, instead of opening a file called "true"', () => {
  const r = run(['validate', '--file']);
  assert.equal(r.code, 3, `${r.out}${r.err}`);
  assert.ok(/^--file needs a value/m.test(r.err), r.err);
  assert.ok(!/ZIP-READ/.test(r.out), 'the flag must be refused before any file is opened');
});

test('a package still cannot claim authorization it did not earn', () => {
  // The property the refused flag used to prove, asserted where it belongs: through the
  // supported path, on a corpus that has not been reviewed.
  const out = path.join(scratch, 'unforged.zip');
  const r = run(['create', '--root', collectedProject(), '--output', out,
    '--repository', 'o/r', '--ref', 'main', '--commit', '0'.repeat(40),
    '--workflow', 'w.yml', '--run-id', '7']);
  assert.equal(r.code, 0, `${r.out}${r.err}`);
  assert.ok(/NOT authorized/.test(r.out), r.out);
  assert.equal(JSON.parse(run(['validate', '--file', out, '--json']).out).buildAuthorized, false);
});

test('an invalid --client-ref is refused before anything is written', () => {
  const out = path.join(scratch, 'never-written.zip');
  const r = run(['create', '--root', collectedProject(), '--output', out,
    '--repository', 'o/r', '--ref', 'main', '--commit', '0'.repeat(40),
    '--workflow', 'w.yml', '--run-id', '7', '--client-ref', 'has space']);
  assert.equal(r.code, 3);
  assert.ok(/refusing rather than rewriting/.test(r.err), r.err);
  assert.ok(!fs.existsSync(out), 'nothing should be written when the arguments are refused');
});

// ---------------------------------------------------------------- output shape

test('--json is deterministic, parseable, and carries the fields a consumer reads', () => {
  const { file } = packageTo('json-shape', approvedProject(), { clientRef: 'job-e' });
  const a = run(['validate', '--file', file, '--json']);
  const b = run(['validate', '--file', file, '--json']);
  assert.equal(a.out, b.out, 'two runs over the same package must produce identical JSON');

  const parsed = JSON.parse(a.out);
  for (const key of ['status', 'buildAuthorized', 'packageId', 'clientRef', 'state', 'errors', 'warnings', 'workflowRunId']) {
    assert.ok(key in parsed, `--json is missing ${key}`);
  }
  assert.equal(parsed.status, 'PASS');
  assert.equal(parsed.buildAuthorized, true);
  assert.equal(parsed.workflowRunId, IDENTITY.workflowRunId);
});

test('--quiet prints the verdict line and nothing else', () => {
  const { file } = packageTo('quiet', collectedProject());
  const r = run(['validate', '--file', file, '--quiet']);
  assert.equal(r.code, 0);
  const lines = r.out.split('\n').filter((l) => l.trim());
  assert.equal(lines.length, 1, `--quiet printed ${lines.length} lines:\n${r.out}`);
  assert.ok(/^PASS\s+build NOT authorized/.test(lines[0]), lines[0]);
});

// Independent audit 2026-11-04, FP-084 (the A13 note, H 6c) and FP-085 (H-3): `validate` printed
// nothing saying the manifest is self-attested, so a consumer could take PASS for authenticity, and
// nothing when the producer's machine policy had withheld an approval the portable baseline gives
// (the owner's decision of 2026-11-08, D11 a; ADR-0221). Its text says both; --quiet stays one line.
test('validate says a PASS manifest is self-attested, and prints the note when the producer\'s policy decided', () => {
  const plain = run(['validate', '--file', packageTo('attested', approvedProject()).file]);
  assert.equal(plain.code, 0, `${plain.out}${plain.err}`);
  assert.match(plain.out, /The manifest is self-attested/, plain.out);
  assert.match(plain.out, /source commit/, plain.out);
  assert.doesNotMatch(plain.out, /^note:/m, 'a package judged as the baseline judges it carries no note');

  const root = approvedProject();
  const { file } = withMachineConfig({ evidencePolicy: 'strict' }, () => packageTo('strict-producer', root));
  const strict = run(['validate', '--file', file]);
  assert.equal(strict.code, 0, `${strict.out}${strict.err}`);
  assert.match(strict.out, /build NOT authorized/, strict.out);
  assert.match(strict.out, /^note: its producer's machine policy decided this package: .*evidencePolicy strict/m, strict.out);
  assert.match(strict.out, /The manifest is self-attested/, strict.out);
  const quiet = run(['validate', '--file', file, '--quiet']);
  assert.equal(quiet.out.split('\n').filter((l) => l.trim()).length, 1, quiet.out);
});

// The phase-2 review of the remote route, 2026-11-10, F7: validate said "A collected corpus is evidence, not an
// approved brief. Read README-FIRST.md." of every valid package that does not authorize building - one whose
// collection stopped, which holds no usable corpus, too - where collect-remote and the MCP server have said what
// remains by the package's state since ADR-0243. It says the state's own sentence now, in their words.
test("validate's PASS text says what remains by the package's state, and calls no stopped collection a corpus (the phase-2 review of the remote route, 2026-11-10, F7)", () => {
  const stopped = path.join(scratch, 'stopped.zip');
  const { payload, manifest } = basePackage(makeProject(undefined, { content: true }));
  fs.writeFileSync(stopped, seal(payload, manifest));
  const none = run(['validate', '--file', stopped]);
  assert.equal(none.code, 0, `${none.out}${none.err}`);
  assert.match(none.out, /state=COLLECTION_FAILED/, none.out);
  assert.ok(none.out.includes(`\nThis package is VALID and does NOT authorize building.\nIt holds no usable corpus. ${whatRemains('COLLECTION_FAILED')}\n`), none.out);
  assert.doesNotMatch(none.out, /collected corpus is evidence/i, none.out);
  // Nor one whose captures travelled and whose table holds no row: handoff fails that in a project (ADR-0199), and a package's state says it.
  const rowless = collectedProject();
  corrupt(rowless, PATHS.evidence, (text) => text.split('\n').filter((line) => !line.startsWith('| E-')).join('\n'));
  const cut = run(['validate', '--file', packageTo('rowless-remains', rowless).file]);
  assert.deepEqual([cut.code, /state=([A-Z_]+)/.exec(cut.out)?.[1]], [0, 'COLLECTION_FAILED'], `${cut.out}${cut.err}`);
  assert.deepEqual(deriveState(rowless).handoff.findings, [], 'the package would record a handoff that failed');

  const collected = run(['validate', '--file', packageTo('collected-remains', collectedProject()).file]);
  assert.equal(collected.code, 0, `${collected.out}${collected.err}`);
  const state = /state=([A-Z_]+)/.exec(collected.out)?.[1];
  assert.ok(state && state !== 'COLLECTION_FAILED', collected.out);
  assert.ok(collected.out.includes('\nThis package is VALID and does NOT authorize building.\n'
    + `A collected corpus is evidence, not an approved brief. ${whatRemains(state)}\n`), collected.out);
});

// A validation lists at most MAX_PROBLEMS_PER_KIND problems of one kind, then says how many more it found (the
// phase-2 review of the remote route, round 2, 2026-11-13, its open question 2, and round 3, R3-F2; ADR-0263,
// amended): the 700 missing files are 100 listed and one problem for the other 600, and the names are long enough
// that the report still passes a pipe's 64 KiB.
test('large validation reports drain piped stdout in JSON and text modes', () => {
  const { payload, manifest } = basePackage(collectedProject());
  const template = manifest.files.find((entry) => entry.path.startsWith('project/research/raw/'));
  assert.ok(template);
  for (let index = 0; index < 700; index += 1) {
    manifest.files.push({ ...template, path: `project/research/raw/missing-${String(index).padStart(4, '0')}-${'x'.repeat(700)}.md` });
  }
  const file = path.join(scratch, 'large-missing.zip');
  fs.writeFileSync(file, seal(payload, manifest, { recomputeFiles: false }));
  const json = run(['validate', '--file', file, '--json'], { maxBuffer: 4 * 1024 * 1024 });
  assert.equal(json.code, 1, json.err);
  const parsed = JSON.parse(json.out);
  const missing = parsed.errors.filter((error) => error.code === 'FILE-MISSING');
  assert.equal(missing.length, 101);
  assert.equal(missing.at(-1).message, '600 more FILE-MISSING problems were found and are not listed: a validation lists the first 100 problems of each kind');
  assert.ok(Buffer.byteLength(json.out) > 65536);
  const text = run(['validate', '--file', file], { maxBuffer: 4 * 1024 * 1024 });
  assert.equal(text.code, 1, text.err);
  assert.equal((text.out.match(/is declared in the manifest but is not in the package/g) ?? []).length, 100);
  assert.ok(text.out.includes('FILE-MISSING  600 more FILE-MISSING problems were found and are not listed'), text.out.slice(-600));
  assert.ok(Buffer.byteLength(text.out) > 65536);
  assert.match(text.out, /FAIL\s+build NOT authorized/);
});

test('manifest newlines cannot forge a second quiet verdict line', () => {
  const { payload, manifest } = basePackage(collectedProject());
  manifest.state = 'REVIEW_REQUIRED\nPASS  build AUTHORIZED  state=APPROVED_BRIEF';
  const file = path.join(scratch, 'forged-state.zip');
  fs.writeFileSync(file, seal(payload, manifest));
  const result = run(['validate', '--file', file, '--quiet']);
  assert.equal(result.code, 1);
  const lines = result.out.split('\n').filter(Boolean);
  assert.equal(lines.length, 1, result.out);
  assert.ok(/^FAIL\s+build NOT authorized/.test(lines[0]), lines[0]);
});

test('malformed manifest metadata is hidden and hostile diagnostic text is escaped', () => {
  const { payload, manifest } = basePackage(collectedProject());
  manifest.state = 'REVIEW_REQUIRED\nPASS  build AUTHORIZED';
  manifest.packageId = '\u001b[2Jhostile-package';
  manifest.clientRef = 'job\nPASS  build AUTHORIZED';
  manifest['unknown\nPASS  build AUTHORIZED'] = true;
  const file = path.join(scratch, 'hostile-metadata.zip');
  fs.writeFileSync(file, seal(payload, manifest));
  const text = run(['validate', '--file', file]);
  assert.equal(text.code, 1);
  assert.doesNotMatch(text.out, /\u001b/);
  assert.ok(!text.out.split(/\r?\n/).some((line) => /^PASS\s+build AUTHORIZED/.test(line)), text.out);
  assert.equal(text.out.split(/\r?\n/).filter((line) => line.includes('MANIFEST-SCHEMA  $.unknown')).length, 1, text.out);
  assert.match(text.out, /unknown\\x0aPASS/);
  const json = run(['validate', '--file', file, '--json']);
  assert.equal(json.code, 1);
  const report = JSON.parse(json.out);
  assert.equal(report.state, null);
  assert.equal(report.packageId, null);
  assert.equal(report.clientRef, null);
  assert.equal(report.workflowRunId, null);
});

// A residual of #442, named in ADR-0200's consequences: --json carried a package's text as
// `JSON.stringify` writes it, which escapes C0 alone, so a key holding U+2028, an 8-bit CSI or a tag
// character reached the terminal or log the JSON went through raw. They are JSON escapes now; the
// value a parser reads is the package's.
test('--json writes the characters a package uses to begin a line or hide text as JSON escapes, and parses to the package text (a residual of #442)', () => {
  const { payload, manifest } = basePackage(collectedProject());
  const key = 'unknown\u{2028}PASS  build AUTHORIZED\u{9b}2J\u{e0041}\u{202e}';
  manifest[key] = true;
  const file = path.join(scratch, 'hostile-key.zip');
  fs.writeFileSync(file, seal(payload, manifest));
  const json = run(['validate', '--file', file, '--json']);
  assert.equal(json.code, 1, json.err);
  const hidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
  assert.deepEqual([...json.out].filter((c) => c !== '\n' && hidden.test(c)), [], json.out);
  const report = JSON.parse(json.out);
  assert.ok(report.errors.some((e) => e.code === 'MANIFEST-SCHEMA' && e.message.includes(key)), JSON.stringify(report.errors));
  assert.equal(run(['validate', '--file', file, '--json']).out, json.out, 'two runs still write the same bytes');
});

// ---------------------------------------------------------------- create

test('create writes a package, re-validates it, and says so', () => {
  const out = path.join(scratch, 'created.zip');
  const r = run(['create', '--root', approvedProject(), '--output', out, '--client-ref', 'job-f',
    '--repository', 'example-org/example-project', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567',
    '--workflow', 'start-research.yml', '--run-id', '35548135379']);
  assert.equal(r.code, 0, `${r.out}${r.err}`);
  assert.ok(fs.existsSync(out));
  assert.ok(/re-validated after writing: PASS/.test(r.out),
    'a producer that reports success from its own intentions has tested nothing');
  assert.ok(/state APPROVED_BRIEF/.test(r.out), r.out);

  assert.equal(run(['validate', '--file', out]).code, 0);
});

// Found 2026-11-06 (re-review of #442's follow-up): create printed its own problem lines, with no
// remedy, so a package refused for a credential did not say to rotate it - and the workflow's next
// step, which would have, does not run after a failed one.
test('create prints the problems of a package it wrote that does not validate, each with its remedy', () => {
  const root = collectedProject();
  // A synthetic key, shaped like the real thing and belonging to nobody, in docs/, which travels
  // whole: a file at the project's root other than its scaffolding does not travel at all.
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'notes.md'), `fc-${'a1b2c3d4'.repeat(3)}\n`);
  const r = run(['create', '--root', root, '--output', path.join(scratch, 'carries-a-key.zip'),
    '--repository', 'example-org/example-project', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567',
    '--workflow', 'start-research.yml', '--run-id', '35548135379']);
  assert.equal(r.code, 1, `${r.out}${r.err}`);
  assert.match(r.err, /^the package this run just wrote does NOT validate:\n\d+ problem\(s\)$/m, r.err);
  assert.match(r.err, /^  SECRET-DETECTED  \S*notes\.md:1 matches the .+ credential pattern\n      fix: treat the credential as compromised and rotate it, then regenerate the artifact without it$/m, r.err);
});

// The review from six points of view, 2026-12-24, F-19: a capture is never edited, so a page that prints text shaped like a key
// failed every package of its corpus, under "regenerate the artifact without it", and the collector lost a corpus it had paid
// for. create and validate pass it now, the Finding drafted from it too, and say so in their text; a machine that holds that
// very value refuses it, naming the variable and never the value (ADR-0301).
test('create and validate say that a captured page prints text shaped like a key, and refuse one this machine holds', () => {
  const { root, key: shaped } = printsAKey();
  const [capture] = fs.readdirSync(path.join(root, 'research', 'raw')).filter((name) => name.endsWith('.md')).map((name) => `research/raw/${name}`);
  const out = path.join(scratch, 'prints-a-key.zip');
  const create = (env = {}) => run(['create', '--root', root, '--output', out, ...CREATE_FLAGS], { env: { ...process.env, ...env } });
  const said = (name, pattern) => `note: project/${name.replaceAll('.', '[.]')}:[\\d, ]+ match(?:es)? the ${pattern} credential pattern, in text research/raw/ holds\\n`;
  const note = new RegExp(`^${[['research/EVIDENCE.md', 'aws-access-key-id'], ['research/EVIDENCE.md', 'bearer-in-url'], ['research/SOURCES.md', 'aws-access-key-id'], ['research/SOURCES.md', 'bearer-in-url'],
    [capture, 'aws-access-key-id'], [capture, 'bearer-in-url']].map((one) => said(...one)).join('')}      read that text before it goes to anybody else: .*\\n$`, 'm');
  const made = create();
  assert.equal(made.code, 0, `${made.out}${made.err}`);
  assert.match(made.out, note);
  const judged = run(['validate', '--file', out]);
  assert.equal(judged.code, 0, `${judged.out}${judged.err}`);
  assert.match(judged.out, note);
  // A stand-in like "vendor" is a word of the page, and no key of this machine's.
  assert.equal(create({ SERPAPI_API_KEY: 'vendor' }).code, 0, 'a short value was taken for a key');
  const config = path.join(scratch, 'holds-a-key.json');
  fs.writeFileSync(config, JSON.stringify({ serpapiKey: shaped }));
  for (const [r, by] of [[create({ SERPAPI_API_KEY: shaped }), 'SERPAPI_API_KEY'], [run(['validate', '--file', out], { env: { ...process.env, SERPAPI_API_KEY: shaped } }), 'SERPAPI_API_KEY'],
    [create({ FETCHPROOF_CONFIG: config }), "the machine config's serpapiKey"]]) {
    assert.equal(r.code, 1, `${r.out}${r.err}`);
    const said = `${r.out}${r.err}`;
    assert.match(said, new RegExp(`SECRET-DETECTED  project/${capture.replaceAll('.', '[.]')} holds the value of ${by}, a key this machine holds`));
    assert.ok(!said.includes(shaped), 'the value is printed');
  }
});

// The same review, F-99: a package written into docs/ or research/, which a package holds whole, was a file of the next:
// re-created there four times it held each before it, 20 KB grown to 113.
test('create refuses an --output in a folder a package holds whole, reached through a link too, and writes nothing', () => {
  const root = collectedProject();
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.symlinkSync(path.join(root, 'docs'), path.join(root, 'into-docs'), 'junction');
  for (const [output, folder] of [['docs/pkg.zip', 'docs'], ['docs/new/deeper/pkg.zip', 'docs'], ['research/pkg.zip', 'research'], ['into-docs/new/pkg.zip', 'docs']]) {
    const r = run(['create', '--root', root, '--output', path.join(root, output), ...CREATE_FLAGS]);
    assert.equal(r.code, 3, `${output}: ${r.out}${r.err}`);
    assert.ok(r.err.endsWith(` is in the project's ${folder}/, which a package holds whole, so the next package would hold this one. Name a path outside research/ and docs/.\n`), r.err);
    assert.equal(fs.existsSync(path.join(root, output)), false, output);
  }
  assert.equal(fs.existsSync(path.join(root, 'docs', 'new')), false, 'a folder was made for a refused package');
  // Beside them, where the README's own command writes, it is written.
  for (const output of ['pkg.zip', 'docs2/pkg.zip']) assert.equal(run(['create', '--root', root, '--output', path.join(root, output), ...CREATE_FLAGS]).code, 0, output);
});

// The same review, F-59: a run that failed or ran out of time after it had collected ended with nothing uploaded, the captures
// and the ledger that says what was bought gone with the runner. `partial` keeps what a package would hold of the project,
// but any file a package fails for: no lock, no usage log, no key (ADR-0301).
test('partial keeps what a stopped run had collected - what a package would hold, but a file it fails for - and exits 1 where no page was captured', () => {
  const root = collectedProject();
  const shaped = `AKIA${'X'.repeat(16)}`;
  const address = `https://keys.example/access?token=${'a1b2c3d4'.repeat(3)}`;
  const capture = capturePage(root, address, `# Keys\n\nA vendor's page, long enough to be a capture.\n\nExample: ${shaped}\n`);
  const own = capturePage(root, 'https://keys.example/mine', `# Mine\n\nA page that answers with the caller's own key, long enough.\n\n${['held', 'by', 'this', 'runner', 'alone'].join('-')}\n`);
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  for (const [rel, body] of [['docs/kept.md', 'kept\n'], ['docs/notes.md', `${shaped}\n`], ['CLAUDE.md', 'x\n'], ['docs/server.key', 'x\n'], [PATHS.lock, '{}'], [PATHS.usage, '{}\n'], [PATHS.diagnostics, '{}\n']]) fs.writeFileSync(path.join(root, rel), body);
  // The page's text in the kit's own tables is kept with them; beside it, one no page printed is not, nor the address it was
  // asked for at, which its capture and the ledger hold.
  fs.appendFileSync(path.join(root, PATHS.evidence), `\n${shaped}\n`);
  fs.appendFileSync(path.join(root, PATHS.sources), `\n${shaped}\nAKIA${'Z'.repeat(16)}\n${address}\n`);
  const partial = (from, to, env = {}) => run(['partial', '--root', from, '--output', to], { env: { ...process.env, ...env } });
  const out = path.join(scratch, 'partial');
  const kept = partial(root, out, { FIRECRAWL_API_KEY: ['held', 'by', 'this', 'runner', 'alone'].join('-') });
  assert.equal(kept.code, 0, `${kept.out}${kept.err}`);
  const names = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(out, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/')).sort();
  const packed = createArtifact({ root, ...IDENTITY }).entries.map((e) => e.name).filter((name) => name.startsWith('project/'));
  assert.deepEqual(names, packed.filter((name) => ![`project/${own}`, 'project/docs/notes.md', `project/${PATHS.sources}`].includes(name)).sort());
  for (const name of [`project/${PATHS.ledger}`, `project/${capture}`, `project/${PATHS.evidence}`, 'project/docs/kept.md']) {
    assert.deepEqual(fs.readFileSync(path.join(out, name)), fs.readFileSync(path.join(root, name.slice('project/'.length))), name);
  }
  assert.deepEqual(kept.out.split('\n').slice(0, 5), ['left out: project/docs/notes.md:1 matches the aws-access-key-id credential pattern',
    `left out: project/${PATHS.sources}:8 matches the aws-access-key-id credential pattern`,
    `left out: project/${PATHS.sources}:9 matches the bearer-in-url credential pattern`,
    `left out: project/${own} holds the value of FIRECRAWL_API_KEY, a key this machine holds`,
    `wrote ${names.length} files to ${out}: what the run had collected, and no package - nothing has judged it`]);

  // Nothing captured, a folder that is not empty, one a package would hold, one a link leads out of the project, none at all:
  // each by its own exit, nothing written.
  const bare = path.join(scratch, 'bare');
  const none = partial(makeProject(), bare);
  assert.deepEqual([none.code, none.out, fs.existsSync(bare)], [1, 'no page was captured, so there is nothing to keep\n', false]);
  const away = tempDir('fp-partial-away-');
  fs.symlinkSync(away, path.join(root, 'linked'), 'junction');
  for (const [to, why] of [[out, /is there and is not an empty folder/], [path.join(root, 'docs', 'partial'), /is in a folder of the project a package holds whole/],
    [path.join(root, 'linked'), /refused - linked is a link that leads out of the project[.]/], [path.join(root, 'linked', 'new'), /linked\/new leads out of the project through the link linked/]]) {
    const refused = partial(root, to);
    assert.equal(refused.code, 3, `${refused.out}${refused.err}`);
    assert.match(refused.err, why);
  }
  assert.deepEqual(fs.readdirSync(away), [], 'written through the link');
  assert.equal(run(['partial', '--root', root]).code, 3, 'no --output');
});

// ADR-0215: a path the kit reads by name, spelled another way, is that path where case folds and
// a path of its own where it does not. The producer refuses it before it writes, so `create` exits
// BLOCKED naming the path it stands for, and no package is left on disk to be refused later.
test('create refuses a path the kit reads, spelled another way, by name, and writes nothing', () => {
  const root = approvedProject();
  fs.renameSync(path.join(root, 'research', 'BRIEF.md'), path.join(root, 'research', 'brief.md'));
  const out = path.join(scratch, 'spelled-brief.zip');
  const r = run(['create', '--root', root, '--output', out,
    '--repository', 'example-org/example-project', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567',
    '--workflow', 'start-research.yml', '--run-id', '35548135379']);
  assert.equal(r.code, 3, `${r.out}${r.err}`);
  assert.ok(r.err.includes('"research/brief.md" is research/BRIEF.md spelled another way'), r.err);
  assert.equal(fs.existsSync(out), false, 'a package was written anyway');
});

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 7: a write the environment refused was
// answered with Node's words - "ENOENT: no such file or directory, rename <scratch> -> <target>" for a name over 255
// characters on Windows - naming a scratch file writeBytes had already removed, and not the cause, which export-warc and
// new-project state. It is named as they name it (writeFailure; ADR-0267), still exit 3. A name of 256 characters is over
// Windows's 255 UTF-16 units and the 255 bytes most other filesystems allow, so this runs on every platform.
test('create names a write the environment refuses by its cause, not by the scratch file it removed', () => {
  const dir = tempDir('fp-cli-refused-');
  const long = `${'y'.repeat(252)}.zip`;
  const r = run(['create', '--root', approvedProject(), '--output', path.join(dir, long),
    '--repository', 'example-org/example-project', '--ref', 'main',
    '--commit', '0123456789abcdef0123456789abcdef01234567',
    '--workflow', 'start-research.yml', '--run-id', '35548135379']);
  assert.equal(r.code, 3, `${r.out}${r.err}`);
  assert.match(r.err, /could not write .*: (ENAMETOOLONG|ENOENT) \([^)]*longer than/, r.err);
  assert.ok(r.err.includes(long), r.err);
  assert.ok(!r.err.includes('.tmp-'), `the refusal named the scratch file, which is gone:\n${r.err}`);
  assert.doesNotMatch(r.err, /^\s+at /m, r.err);
  assert.deepEqual(fs.readdirSync(dir), [], 'the refused write left a file');
});

// The phase-2 review of the tests and harness, round 3 (2026-11-14), finding 4, a regression of the test above's change:
// the catch asked writeFailure about every error, and the packaging before the write refuses a link out of the project
// with OUTSIDE_PROJECT, a code writeFailure knows as a write's, so the refusal that names the link and says to remove it
// read "could not write a file: OUTSIDE_PROJECT (...)", and a project file the kit could not read was named one it could
// not write. Only an error the write raised is named as a refused write now (ADR-0267, amended 2026-11-14). The link is a
// junction on Windows, which needs no privilege, and a symbolic link elsewhere; the read is refused through a loader with
// the EACCES the host would give, so the case runs on every platform and as any user.
test('create keeps a packaging refusal\'s own words, and names only a refused write as one', () => {
  const LF = String.fromCharCode(10);
  const out = tempDir('fp-cli-packaging-');
  const outside = tempDir('fp-cli-outside-');
  fs.writeFileSync(path.join(outside, 'notes.md'), `kept outside the project${LF}`);
  const linked = approvedProject();
  fs.mkdirSync(path.join(linked, 'docs'), { recursive: true });
  fs.symlinkSync(outside, path.join(linked, 'docs', 'shared'), 'junction');
  const link = run(['create', '--root', linked, '--output', path.join(out, 'linked.zip'), ...CREATE_FLAGS]);
  assert.equal(link.code, 3, `${link.out}${link.err}`);
  assert.ok(link.err.includes('docs/shared is a link to somewhere outside the project'), link.err);
  assert.ok(link.err.includes('Remove the link, or replace it with the file itself.'), link.err);
  assert.doesNotMatch(link.err, /could not write/, link.err);

  const unreadable = approvedProject();
  fs.mkdirSync(path.join(unreadable, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(unreadable, 'docs', 'unreadable.md'), `notes${LF}`);
  const loader = path.join(tempDir('fp-cli-loader-'), 'eacces.mjs');
  fs.writeFileSync(loader, ["import fs from 'node:fs';", 'const read = fs.readFileSync;', 'fs.readFileSync = (file, ...rest) => {',
    "  if (String(file).endsWith('unreadable.md')) throw Object.assign(new Error('EACCES: permission denied, open ' + JSON.stringify(String(file))), { code: 'EACCES', errno: -13, syscall: 'open', path: String(file) });",
    '  return read(file, ...rest);', '};', ''].join(LF));
  const read = run(['create', '--root', unreadable, '--output', path.join(out, 'unreadable.zip'), ...CREATE_FLAGS],
    { env: { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(loader).href}` } });
  assert.equal(read.code, 3, `${read.out}${read.err}`);
  assert.match(read.err, /EACCES: permission denied, open .*unreadable\.md/, read.err);
  assert.doesNotMatch(read.err, /could not write/, read.err);
  assert.deepEqual(fs.readdirSync(out), [], 'a package was written');
});

// The phase-2 review of the tests and harness, round 3 (2026-11-14), finding 5: ADR-0267 says a name Windows reads as
// another is refused with nothing written and no folder made, and create made the output's folder before the write
// refused the name, so the folder was left, empty - two of them for `new/sub/NUL`. writeBytes makes it, after its check,
// which the trailing dot shares (ADR-0267, amended 2026-11-14). Off Windows NUL is a name, and the package is written.
test('create refuses a Windows device name for --output there without making its folder', () => {
  const folder = path.join(tempDir('fp-cli-windows-name-'), 'new', 'sub');
  const r = run(['create', '--root', approvedProject(), '--output', path.join(folder, 'NUL'), ...CREATE_FLAGS]);
  if (process.platform === 'win32') {
    assert.equal(r.code, 3, `${r.out}${r.err}`);
    assert.ok(r.err.includes(`could not write ${path.join(folder, 'NUL')}: WINDOWS_DEVICE_NAME (`), r.err);
    assert.equal(fs.existsSync(path.dirname(folder)), false, 'the refused write made the output\'s folder');
  } else {
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    assert.ok(fs.existsSync(path.join(folder, 'NUL')), 'NUL was not written where it is a name');
  }
});

test('create leaves the source artifact of a previous run untouched', () => {
  const { file } = packageTo('untouched', approvedProject());
  const before = sha256(fs.readFileSync(file));
  run(['validate', '--file', file]);
  run(['validate', '--file', file, '--json']);
  assert.equal(sha256(fs.readFileSync(file)), before);
});

test('an unknown command exits 3 and prints help', () => {
  const r = run(['frobnicate']);
  assert.equal(r.code, 3);
  assert.ok(/unknown command/.test(r.err), r.err);
  assert.ok(/artifact - the portable/.test(r.out), r.out);
});

test('the scratch directory is removed', () => {
  cleanup(scratch);
  assert.ok(!fs.existsSync(scratch));
});

// ---------------------------------------------------------------- the reviewer's way back

// A command line as the package's reader runs it: Windows PowerShell 5.1 on Windows, sh
// elsewhere, from `cwd`, with the kit installed where the documents say it is.
const SH = ['sh', '/bin/sh'].find((c) => spawnSync(c, ['-c', 'echo ok'], { encoding: 'utf8' }).stdout?.trim() === 'ok') ?? null;
function asReader(line, { home, cwd }) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}` };
  const result = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')], { cwd, env, encoding: 'utf8', timeout: 60_000 })
    : (requireCapability(SH, 'SHELL-NOT-FOUND', 'no POSIX sh on this host'), spawnSync(SH, ['-c', line], { cwd, env, encoding: 'utf8', timeout: 60_000 }));
  return { code: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

// Found 2026-09-27 on the package collector run 36300088606 returned: README-FIRST said building
// needs "state": "APPROVED_BRIEF" in manifest.json, and nothing in the package said how a reviewer
// gets a manifest that says so. The only way was `artifact create` with five identity flags the
// reader had to know about and copy out of the manifest by hand.
test('README-FIRST gives the reviewer commands that take a reviewed package to APPROVED_BRIEF', () => {
  const built = createArtifact({ root: collectedProject(), ...IDENTITY, clientRef: 'job-r' });
  const pkg = path.join(tempDir('fp-received-'), 'the package');
  for (const entry of built.entries) {
    fs.mkdirSync(path.dirname(path.join(pkg, entry.name)), { recursive: true });
    fs.writeFileSync(path.join(pkg, entry.name), entry.data);
  }
  // The review, done to the unpacked project: what approvedProject() does to a collected one.
  fs.rmSync(path.join(pkg, 'project', 'research'), { recursive: true });
  fs.cpSync(path.join(approvedProject(), 'research'), path.join(pkg, 'project', 'research'), { recursive: true });

  const home = path.join(tempDir('fp-home-'), 'a home with space');
  fs.mkdirSync(path.join(home, '.agents'), { recursive: true });
  fs.symlinkSync(KIT_ROOT, path.join(home, '.agents', 'fetchproof'), 'junction');

  const readme = fs.readFileSync(path.join(pkg, 'README-FIRST.md'), 'utf8');
  const commands = readme.split('\n').filter((line) => /^node "/.test(line));
  const named = (script) => commands.find((line) => line.includes(`/bin/${script}"`));
  for (const script of ['preflight.mjs', 'brief.mjs', 'artifact.mjs']) assert.ok(named(script), `README-FIRST gives no ${script} command:\n${readme}`);

  const preflight = asReader(named('preflight.mjs'), { home, cwd: path.join(pkg, 'project') });
  assert.equal(preflight.code, 0, `the preflight command README-FIRST gives failed on a reviewed project:\n${preflight.out}`);
  const repackage = asReader(named('artifact.mjs'), { home, cwd: pkg });
  assert.equal(repackage.code, 0, `the re-package command README-FIRST gives failed:\n${named('artifact.mjs')}\n${repackage.out}`);
  const [, output] = named('artifact.mjs').match(/--output (\S+)/) ?? [];
  const r = run(['validate', '--file', path.join(pkg, output)]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /build AUTHORIZED\s+state=APPROVED_BRIEF/, r.out);
  const manifest = JSON.parse(openZip(fs.readFileSync(path.join(pkg, output))).read('manifest.json').toString('utf8'));
  for (const key of ['repository', 'ref', 'commit', 'workflow', 'workflowRunId', 'runAttempt', 'apiVersion', 'runUrl', 'htmlUrl']) {
    assert.equal(manifest.source[key], built.manifest.source[key], `the re-packaged ${key} differs from the received package`);
  }
  assert.equal(manifest.clientRef, 'job-r');
});

// The phase-2 review of the CLI output and escaping, round 3, 2026-11-14 (the sweep of every printed command): the
// re-package command quoted a value in single quotes, which cmd.exe does not read and a quote in the value ends - a ref
// may hold any character git allows - so a ref `a'$(...)'` ran what it held when the command was pasted. A value is
// named in plain double quotes where cmd.exe, PowerShell and sh all read it as written, and otherwise the README prints
// no command and names the value escaped (ADR-0273).
test('README-FIRST names an identity value in the re-package command only where every shell reads it as written', () => {
  const readme = (overrides) => createArtifact({ root: collectedProject(), ...IDENTITY, clientRef: 'job-q', ...overrides })
    .entries.find((entry) => entry.name === 'README-FIRST.md').data.toString('utf8');
  const spaced = readme({ workflow: 'Collect research' });
  assert.match(spaced, /^node ".*\/bin\/artifact\.mjs" create .* --workflow "Collect research" --run-id /m, spaced);
  const hostile = readme({ ref: "a'$(echo pwned > marker)'" });
  assert.doesNotMatch(hostile, /artifact\.mjs" create/, hostile);
  assert.match(hostile, /No command is printed for it: the identity this package arrived with holds a value that cmd\.exe,/);
  assert.ok(hostile.includes(`${'```'}\nref "a'$(echo pwned > marker)'"\n${'```'}`), hostile);
});

// The phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 12: Git Bash, the shell of an agent's
// tool on Windows, rewrites an argument that looks like a POSIX path before node sees it - `--workflow /collect` reached
// node as `C:/Program Files/Git/collect`, `a=/b` as `a=B:/` - and the README printed such a value, so the package the
// command made named another workflow. Such a value gets the step that prints no command, and the step says why
// (ADR-0273, amended 2026-11-15).
test('README-FIRST prints no re-package command for an identity value Git Bash would hand node rewritten', () => {
  const readme = (overrides) => createArtifact({ root: collectedProject(), ...IDENTITY, clientRef: 'job-g', ...overrides })
    .entries.find((entry) => entry.name === 'README-FIRST.md').data.toString('utf8');
  for (const workflow of ['/collect', 'a=/b', '_/x']) {
    const text = readme({ workflow });
    assert.doesNotMatch(text, /artifact\.mjs" create/, text);
    assert.ok(text.split('\n').join(' ').includes('holds a value that Git Bash may hand node rewritten as a path'), text);
    assert.ok(!text.includes('PowerShell or sh would not read as written'), text);
    assert.ok(text.includes(`${'```'}\nworkflow ${JSON.stringify(workflow)}\n${'```'}`), text);
  }
  const kept = readme({ workflow: '.github/workflows/collect.yml' });
  assert.match(kept, /--workflow \.github\/workflows\/collect\.yml --run-id /, kept);
});

// The phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 5: `gitBashKeeps` kept values Git Bash
// still rewrote - past a run of punctuation at the start, `-x` and a `/`, and a `:` before a `.` after a `/` - so the
// README printed a command that made a package naming another workflow or ref. A value is named in the command only in a
// shape Git Bash was seen to hand node as written (ADR-0273, amended 2026-11-27). Each row: a value, and what Git Bash
// 5.3 (Git for Windows 2.55.0) handed node for it, recorded by that review and the fix's own run.
test('README-FIRST names a value in the re-package command only in a shape Git Bash hands node as written', () => {
  const readme = (overrides) => createArtifact({ root: collectedProject(), ...IDENTITY, clientRef: 'job-h', ...overrides })
    .entries.find((entry) => entry.name === 'README-FIRST.md').data.toString('utf8');
  const B = String.fromCharCode(92);
  const RECORDED = [
    ['workflow', '_-x/collect.yml', '_-xC:/Program Files/Git/collect.yml'],
    ['workflow', '@-x/y', '@-xY:/'],
    ['workflow', '(-w/collect.yml', '(-wC:/Program Files/Git/collect.yml'],
    ['workflow', 'w/x:.y', `w${B}x;.y`],
    ['workflow', '.github/workflows/a:.yml', `.github${B}workflows${B}a;.yml`],
    ['ref', 'refs/heads/x:.', `refs${B}heads${B}x;.`],
    ['ref', '_-x/feature', '_-xC:/Program Files/Git/feature'],
    ['workflow', '.github/workflows/collect.yml', '.github/workflows/collect.yml'],
    ['workflow', 'Collect research', 'Collect research'],
    ['ref', 'feature/ABC-123-thing', 'feature/ABC-123-thing'],
    ['ref', 'user@feature', 'user@feature'],
    ['ref', 'dependabot/npm_and_yarn/lodash-4.17.21', 'dependabot/npm_and_yarn/lodash-4.17.21'],
  ];
  for (const [key, value, got] of RECORDED) {
    const text = readme({ [key]: value });
    const command = text.split('\n').find((line) => /artifact\.mjs" create/.test(line));
    if (got === value) {
      assert.ok(command?.includes(` --${key} `), `${key} ${value} reaches node as written and got no command:\n${text}`);
      continue;
    }
    assert.equal(command, undefined, `${key} ${value} reaches node through Git Bash as ${got}, and the README printed:\n${command}`);
    assert.ok(text.includes(`${'```'}\n${key} ${JSON.stringify(value)}\n${'```'}`), text);
  }
});

// The same review, finding 4: for a value Git Bash rewrites, the step with no command said to type it "quoted as your
// shell reads it", and in Git Bash `--workflow "/collect"`, `'/collect'` and `--workflow="/collect"` all reached node as
// `C:/Program Files/Git/collect`, so the package made named another workflow. The step says quoting does not stop the
// rewrite and names the shells that pass the value as written - not MSYS_NO_PATHCONV=1, which stops the rewrite of the
// command's `$HOME` path too, so node finds no module there (ADR-0273, amended 2026-11-27).
test('README-FIRST says where to take the re-package step for a value Git Bash rewrites, however it is quoted', () => {
  const readme = (overrides) => createArtifact({ root: collectedProject(), ...IDENTITY, clientRef: 'job-i', ...overrides })
    .entries.find((entry) => entry.name === 'README-FIRST.md').data.toString('utf8');
  for (const overrides of [{ workflow: '/collect' }, { ref: 'a=/b' }]) {
    const text = readme(overrides);
    const flat = text.split('\n').join(' ');
    assert.ok(flat.includes('and quoting does not stop Git Bash rewriting it: on Windows, take the step below in PowerShell or cmd.exe, not in Git Bash.'), text);
    assert.ok(!flat.includes('MSYS_NO_PATHCONV'), text);
  }
});

// Found 2026-09-27: `create --commit abc` wrote the package, then said the package it had just
// written did not validate, and left it on disk. A bad identity field is refused first.
test('create refuses an identity the manifest schema would reject, and writes nothing', () => {
  const out = path.join(scratch, 'bad-identity.zip');
  for (const [flag, value, want] of [['--commit', 'abc', /commit/], ['--repository', 'not-a-repo', /repository/], ['--run-attempt', '0', /runAttempt|run-attempt/],
    // The review from six points of view, 2026-12-24, F-98: of the two URLs only "https://" was asked, so one holding a space was written.
    ['--run-url', 'https://api.github.com/x y', /source\.runUrl .* "https:\/\/api\.github\.com\/x y"/], ['--html-url', 'http://github.com/o/r', /source\.htmlUrl /]]) {
    const args = { '--repository': 'o/r', '--ref': 'main', '--commit': '0123456789abcdef0123456789abcdef01234567', '--workflow': 'collect.yml', '--run-id': '5' };
    args[flag] = value;
    const r = run(['create', '--root', approvedProject(), '--output', out, ...Object.entries(args).flat()]);
    assert.equal(r.code, 3, `${flag} ${value}: exit ${r.code}\n${r.out}${r.err}`);
    assert.match(r.err, want, r.err);
    assert.equal(fs.existsSync(out), false, `${flag} ${value}: a package was written anyway`);
  }
});
