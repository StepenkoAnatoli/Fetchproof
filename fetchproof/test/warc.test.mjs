// ADR-0090: the corpus exported as WARC 1.1, a copy for archive tools.
// Research: docs/decisions/2026-09-28-warc-export.

import { test, describe, assert, makePassingProject, tempDir, corrupt, requireGit, fixtureInitArgs, requireSymlink } from './harness.mjs';
import { PATHS, sha256 } from '../lib/core.mjs';
import { readLedger } from '../lib/corpus.mjs';
import { exportWarc, readWarc } from '../lib/warc.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

describe('warc');

const MANDATORY = ['WARC-Record-ID', 'Content-Length', 'WARC-Date', 'WARC-Type'];

test('a passing corpus exports warcinfo, then a resource and a metadata record per capture', () => {
  const dir = makePassingProject();
  const { bytes, records, skipped } = exportWarc(dir);
  assert.deepEqual(skipped, []);
  const read = readWarc(bytes);
  assert.deepEqual(read.map((r) => r.headers['WARC-Type']), ['warcinfo', 'resource', 'metadata']);
  for (const r of read) {
    assert.equal(r.version, 'WARC/1.1');
    for (const name of MANDATORY) assert.ok(r.headers[name], `${r.headers['WARC-Type']} lacks ${name}`);
    assert.equal(Number(r.headers['Content-Length']), r.block.length);
    assert.equal(r.headers['WARC-Block-Digest'], `sha256:${sha256(r.block)}`);
    assert.match(r.headers['WARC-Record-ID'], /^<urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}>$/);
  }

  const scrape = readLedger(dir).entries.find((e) => e.op === 'scrape');
  const [info, resource, meta] = read;
  assert.match(info.block.toString('utf8'), /^software: fetchproof\r\n/);
  assert.equal(resource.headers['WARC-Target-URI'], scrape.url);
  assert.equal(resource.headers['WARC-Date'], scrape.at);
  assert.equal(resource.headers['Content-Type'], 'text/markdown; charset=utf-8');
  assert.equal(resource.headers['WARC-Warcinfo-ID'], info.headers['WARC-Record-ID']);
  const capture = fs.readFileSync(path.join(dir, scrape.raw), 'utf8');
  assert.ok(capture.endsWith(resource.block.toString('utf8')), 'the block is the capture after its front matter');
  assert.ok(!resource.block.toString('utf8').startsWith('---'), 'front matter is not in the block');

  assert.equal(meta.headers['WARC-Concurrent-To'], resource.headers['WARC-Record-ID']);
  assert.equal(meta.headers['WARC-Target-URI'], scrape.url);
  assert.equal(meta.headers['Content-Type'], 'application/warc-fields');
  const fields = meta.block.toString('utf8');
  assert.match(fields, new RegExp(`capture-sha256: ${scrape.bodySha256}\\r\\n`));
  assert.match(fields, new RegExp(`ledger-seq: ${scrape.seq}\\r\\n`));
  assert.match(fields, /transport: .+\r\n/);
  assert.match(fields, /completeness: .+\r\n/);

  // Each record is its own GZIP member (E-01): every slice inflates to exactly one record.
  assert.equal(records.length, 3);
  let at = 0;
  for (const rec of records) {
    const one = readWarc(zlib.gunzipSync(bytes.subarray(at, at + rec.compressedLength)));
    assert.equal(one.length, 1);
    assert.equal(one[0].headers['WARC-Record-ID'], rec.id);
    at += rec.compressedLength;
  }
  assert.equal(at, bytes.length);
});

test('the same corpus exports the same WARC', () => {
  const dir = makePassingProject();
  assert.ok(exportWarc(dir).bytes.equals(exportWarc(dir).bytes));
});

test('a capture edited after its fetch is not exported, and is named', () => {
  const dir = makePassingProject();
  const scrape = readLedger(dir).entries.find((e) => e.op === 'scrape');
  corrupt(dir, scrape.raw, (t) => `${t}\nedited after fetch\n`);
  const { bytes, skipped } = exportWarc(dir);
  assert.deepEqual(readWarc(bytes).map((r) => r.headers['WARC-Type']), ['warcinfo']);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].file, scrape.raw);
  assert.match(skipped[0].reason, /changed since it was fetched/);
});

test('the CLI writes the file, --out names it, and a non-project is refused', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  let r = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 records \(1 capture\)/);
  assert.equal(readWarc(fs.readFileSync(path.join(dir, 'research-corpus.warc.gz'))).length, 3);

  const out = path.join(tempDir(), 'x.warc.gz');
  r = spawnSync(process.execPath, [bin, '--out', out], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(out));

  r = spawnSync(process.execPath, [bin], { cwd: tempDir(), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a research project/);
  assert.ok(PATHS.ledger);
});

test('a refused write is named in words, and one record is "1 record"', () => {
  // Found 2026-09-29: --out naming a folder reached the top as a Node stack trace.
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const folder = tempDir();
  let r = spawnSync(process.execPath, [bin, '--out', folder], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  // The code is the platform's: EISDIR here, EPERM on Windows (found by the windows-latest
  // leg, 2026-09-29). What the kit promises is the same on both - the file and a reason in words.
  assert.match(r.stderr, /could not write .*: (EISDIR|EPERM) \(/);
  assert.ok(r.stderr.includes(path.basename(folder)), r.stderr);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /node:fs|^\s+at /m);

  // Found 2026-09-30 (break-test, PR #172): a name over the filesystem's 255-byte limit was
  // a Node stack and exit 1, because ENAMETOOLONG was not a named refusal. On every platform
  // since 2026-11-09: this half returned on Windows, taking the length for a MAX_PATH question
  // about the whole path, and there the same name was the same stack - Windows answers a name
  // over 255 UTF-16 units with ENOENT, which was not named either (the fresh-eyes review of the
  // test-runner fixes, 2026-11-09, finding 1). 256 characters is over both limits.
  const long = `${'y'.repeat(248)}.warc.gz`;
  r = spawnSync(process.execPath, [bin, '--out', path.join(dir, long)], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /could not write .*: (ENAMETOOLONG|ENOENT) \([^)]*longer than/);
  assert.ok(r.stderr.includes(long), r.stderr);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /node:fs|^\s+at /m);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.tmp-')), [], 'the refused write left its scratch file');

  const empty = tempDir();
  fs.mkdirSync(path.join(empty, 'research'));
  fs.writeFileSync(path.join(empty, 'research', 'DISCOVERY.md'), '# Discovery Contract\n');
  r = spawnSync(process.execPath, [bin], { cwd: empty, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /wrote 1 record \(0 captures\)/);
});

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 2: on Windows a name holding a character
// Windows refuses answered the ENOENT a long one does, and `--out <folder>/a?b.warc.gz` - or a quoted folder ending in a
// backslash, which cmd hands on ending in a double quote - reached the top as a Node stack and exit 1 (ADR-0267). It is
// named there, and no scratch is left; elsewhere such a name is a name, and written.
test('--out holding a character Windows refuses is named there, and written where it is a name', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const out = tempDir('fp-warc-refused-');
  const names = ['a?b.warc.gz', 'exports"'];
  for (const name of names) {
    const r = spawnSync(process.execPath, [bin, '--out', path.join(out, name)], { cwd: dir, encoding: 'utf8' });
    if (process.platform === 'win32') {
      assert.equal(r.status, 2, `${JSON.stringify(name)}: ${r.stderr}`);
      assert.match(r.stderr, /could not write .*: ENOENT \(a name in the path holds a character Windows does not allow in a name/, r.stderr);
      assert.ok(r.stderr.includes(name), r.stderr);
      assert.doesNotMatch(`${r.stdout}${r.stderr}`, /node:fs|^\s+at /m);
    } else {
      assert.equal(r.status, 0, `${JSON.stringify(name)}: ${r.stderr}`);
    }
  }
  assert.deepEqual(fs.readdirSync(out).sort(), process.platform === 'win32' ? [] : [...names].sort(), 'what the folder holds');
});

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 6: on Windows `--out NUL` - the way to
// discard an output there - wrote a real file named NUL, which cmd's del could not remove, and said "wrote"; so did a
// name ending in a dot or a space (ADR-0267). Refused there by name before anything is written; elsewhere each is a
// name, and written. Round 3 (2026-11-14), finding 1: `--out CONOUT$`, the console's name, said "wrote", and `--out
// NUL:` - a device's name with its colon - ended in a Node stack at the rename (ADR-0267, amended 2026-11-14).
test('--out naming a Windows device, or ending in a dot or a space, is refused there before anything is written', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const out = tempDir('fp-warc-devices-');
  const cases = [['NUL', 'WINDOWS_DEVICE_NAME'], ['CON.warc.gz', 'WINDOWS_DEVICE_NAME'], ['report.', 'WINDOWS_TRAILING_DOT'], ['report ', 'WINDOWS_TRAILING_DOT'],
    ['CONOUT$', 'WINDOWS_DEVICE_NAME'], ['NUL:', 'WINDOWS_DEVICE_NAME']];
  for (const [name, code] of cases) {
    const r = spawnSync(process.execPath, [bin, '--out', path.join(out, name)], { cwd: dir, encoding: 'utf8' });
    if (process.platform === 'win32') {
      assert.equal(r.status, 2, `${JSON.stringify(name)}: ${r.stdout}${r.stderr}`);
      assert.ok(r.stderr.includes(`could not write ${path.join(out, name)}: ${code} (`), r.stderr);
      assert.doesNotMatch(r.stdout, /wrote/, `${JSON.stringify(name)} was reported written`);
    } else {
      assert.equal(r.status, 0, `${JSON.stringify(name)}: ${r.stderr}`);
    }
  }
  assert.deepEqual(fs.readdirSync(out).sort(), process.platform === 'win32' ? [] : cases.map(([name]) => name).sort(), 'what the folder holds');
});

// #330: --out over the ledger, over a cited capture or anywhere in research/raw/ wrote a WARC
// there, said "wrote" and exited 0 - the corpus's provenance gone in place, and the first to
// notice was the commit gate refusing the altered evidence.
test('--out over the ledger, a cited capture or into research/raw/ is refused by name, and nothing changes', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const capture = readLedger(dir).entries.find((e) => e.op === 'scrape').raw;
  const files = [PATHS.ledger, capture].map((rel) => path.join(dir, ...rel.split('/')));
  const before = files.map((f) => sha256(fs.readFileSync(f)));
  const cases = [
    [PATHS.ledger, /research\/raw\/\.fetches\.jsonl is the fetch ledger/],
    [capture, /is the capture E-01 cites/],
    [files[1], /is the capture E-01 cites/],                        // the same file, typed absolute
    [`${PATHS.raw}/x.warc.gz`, /research\/raw\/x\.warc\.gz is inside research\/raw\//],
  ];
  for (const [out, named] of cases) {
    const r = spawnSync(process.execPath, [bin, '--out', out], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 2, `${out}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /^export-warc: refused - /, r.stderr);
    assert.match(r.stderr, named, r.stderr);
    assert.match(r.stderr, /written only by research\.mjs\. Name a path outside research\/raw\/\./, r.stderr);
    assert.equal(r.stdout, '', 'nothing was written, so nothing says "wrote"');
  }
  assert.deepEqual(files.map((f) => sha256(fs.readFileSync(f))), before, 'the ledger and the capture are byte-identical');
  assert.equal(fs.existsSync(path.join(dir, 'research', 'raw', 'x.warc.gz')), false);

  // A capture an evidence row cites is evidence wherever it sits.
  fs.writeFileSync(path.join(dir, 'research', 'kept.md'), 'kept');
  corrupt(dir, PATHS.evidence, (text) => text.replace(capture, 'research/kept.md'));
  const r = spawnSync(process.execPath, [bin, '--out', 'research/kept.md'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, `${r.stdout}${r.stderr}`);
  assert.match(r.stderr, /research\/kept\.md is the capture E-01 cites; a cited capture is evidence/, r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'research', 'kept.md'), 'utf8'), 'kept');
});

// Review of #330: the corpus's own files were not refused (a typo replaced the evidence table
// with a WARC), and only this project's research/raw/ was guarded - from a project nested in
// another, --out ../../../research/raw/.fetches.jsonl landed on the outer ledger.
test('--out over a corpus file, or into an enclosing project\'s research/raw/, is refused too', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const outer = makePassingProject();
  const inner = makePassingProject(path.join(outer, 'docs', 'decisions', 'nested'));
  const files = [PATHS.evidence, PATHS.discovery, PATHS.brief, 'AGENTS.md', PATHS.ledger].map((rel) => path.join(outer, ...rel.split('/')));
  const before = files.map((f) => sha256(fs.readFileSync(f)));
  for (const [cwd, out, named] of [
    [outer, PATHS.evidence, /^export-warc: refused - research\/EVIDENCE\.md is the evidence table \(research\/EVIDENCE\.md\), one of the corpus's own files/],
    [outer, PATHS.discovery, /is the Discovery Contract/],
    [outer, PATHS.brief, /is the brief/],
    [outer, 'AGENTS.md', /is the standing protocol/],
    [inner, '../../../research/raw/.fetches.jsonl', /is the fetch ledger/],
    [outer, 'docs/decisions/nested/research/raw/.fetches.jsonl', /docs\/decisions\/nested\/research\/raw\/\.fetches\.jsonl is the fetch ledger/],
  ]) {
    const r = spawnSync(process.execPath, [bin, '--out', out], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 2, `${out}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, named, r.stderr);
    assert.equal(r.stdout, '');
  }
  assert.deepEqual(files.map((f) => sha256(fs.readFileSync(f))), before, 'the outer corpus is byte-identical');
  assert.ok(fs.existsSync(path.join(inner, ...PATHS.ledger.split('/'))));
});

// The phase-2 review of the CLI output and escaping (2026-11-10), beside F4: the refusal of an --out over the evidence
// printed through printableLine whole, so a path the operator typed with a zero-width space was named
// `research/raw/x\u200b.warc.gz`, which is not the path typed - ADR-0218's decision 5 prints the operator's own folder as
// typed, as the line that says where the export was written does. The path prints as typed now, and the ID of the
// evidence row that cites it, which EVIDENCE.md wrote, escaped (ADR-0218, amended 2026-11-13).
test('a refused --out is named as typed, and the evidence row that cites it escaped', () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const ZWSP = C(0x200b);
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const typed = `${PATHS.raw}/x${ZWSP}.warc.gz`;
  const inside = spawnSync(process.execPath, [bin, '--out', typed], { cwd: dir, encoding: 'utf8' });
  assert.equal(inside.status, 2, `${inside.stdout}${inside.stderr}`);
  assert.ok(inside.stderr.startsWith(`export-warc: refused - ${typed} is inside research/raw/; `), JSON.stringify(inside.stderr));
  // A capture an evidence row cites, outside research/raw/, under an ID holding U+202E.
  const capture = readLedger(dir).entries.find((e) => e.op === 'scrape').raw;
  const kept = `research/kept${ZWSP}.md`;
  fs.writeFileSync(path.join(dir, ...kept.split('/')), 'kept');
  corrupt(dir, PATHS.evidence, (text) => text.replace(capture, kept).replace('| E-01 |', `| E-01${C(0x202e)} |`));
  const cited = spawnSync(process.execPath, [bin, '--out', kept], { cwd: dir, encoding: 'utf8' });
  assert.equal(cited.status, 2, `${cited.stdout}${cited.stderr}`);
  assert.ok(cited.stderr.startsWith(`export-warc: refused - ${kept} is the capture E-01${B}u202e cites; `), JSON.stringify(cited.stderr));
  assert.ok(!cited.stderr.includes(C(0x202e)), `the evidence row's U+202E reached the terminal raw: ${JSON.stringify(cited.stderr)}`);
  assert.equal(fs.readFileSync(path.join(dir, ...kept.split('/')), 'utf8'), 'kept');
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 2, a regression of the test above's
// change: the refusal named the path by its real spelling within the working folder, which a link chose. `exports`
// linked into a folder under research/raw/ whose name held U+2028, a line beginning PASS and U+202E (and ESC and BEL
// where the disk takes them) put that name raw into the refusal - three lines to a reader that splits on U+2028 - where
// the operator had typed neither; a default output name linked into research/raw/ likewise (the test below). The path is
// named as typed, and its spelling on disk follows escaped (ADR-0218, amended 2026-11-13). A junction on Windows, which
// needs no privilege; a symbolic link elsewhere.
test('a refused --out through a link is named as typed, and the link target it reaches escaped', () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const terminal = process.platform === 'win32' ? '' : `${C(27)}]0;x${C(7)}`;
  const drop = `drop${C(0x2028)}PASS  0 blocking, 0 warning(s), 14 passing${C(0x2028)}${C(0x202e)}${terminal}`;
  const target = path.join(dir, 'research', 'raw', drop);
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(dir, 'exports'), process.platform === 'win32' ? 'junction' : 'dir');
  const raw = [C(0x2028), C(0x202e), C(27), C(7)];
  const through = spawnSync(process.execPath, [bin, '--out', 'exports/corpus.warc.gz'], { cwd: dir, encoding: 'utf8' });
  const said = JSON.stringify(through.stderr);
  assert.equal(through.status, 2, `${through.stdout}${said}`);
  assert.ok(through.stderr.startsWith(`export-warc: refused - exports/corpus.warc.gz (on disk research/raw/drop${B}u2028PASS  0 blocking`), said);
  assert.ok(through.stderr.includes(' is inside research/raw/; '), said);
  assert.ok(!raw.some((character) => through.stderr.includes(character)), `the link target's name reached the terminal raw: ${said}`);
  assert.equal(through.stderr.trimEnd().split(C(10)).length, 1, `the refusal is not one line: ${said}`);
  assert.deepEqual(fs.readdirSync(target), [], 'something was written through the link');
});

// The same finding with no --out at all: the default name a file link into research/raw/ whose target's name holds
// U+2028 and U+202E (and ESC and BEL where the disk takes them). Made only where the account may make a file link.
test('a refused default export through a link is named as typed, and the link target it reaches escaped', () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const terminal = process.platform === 'win32' ? '' : `${C(27)}]0;x${C(7)}`;
  const raw = [C(0x2028), C(0x202e), C(27), C(7)];
  const named = `x${C(0x2028)}${C(0x202e)}${terminal}.warc.gz`;
  requireSymlink(path.join(dir, 'research', 'raw', named), path.join(dir, 'research-corpus.warc.gz'), 'a default export name linked into research/raw/');
  const byDefault = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  const shown = JSON.stringify(byDefault.stderr);
  assert.equal(byDefault.status, 2, `${byDefault.stdout}${shown}`);
  assert.ok(byDefault.stderr.startsWith(`export-warc: refused - research-corpus.warc.gz (on disk research/raw/x${B}u2028${B}u202e`), shown);
  assert.ok(!raw.some((character) => byDefault.stderr.includes(character)), `the link target's name reached the terminal raw: ${shown}`);
  assert.equal(fs.existsSync(path.join(dir, 'research', 'raw', named)), false, 'something was written through the link');
});

// The phase-2 review of the locks, round 8, 2026-11-15, outside its task, (a): the default export's name, a link to a
// file outside the project - a clone's, say - was written through, and the file it named replaced by the WARC. A name
// inside the project is a file of the project, judged by the kit's one rule (`leadsOut`, ADR-0270), and refused with
// nothing written. Made only where the account may make a file link.
test('a default export name that links out of the project is refused, and the file it names is left as it was', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const outside = path.join(tempDir('fp-warc-outside-'), 'kept.txt');
  fs.writeFileSync(outside, 'the operator\'s own file\n');
  requireSymlink(outside, path.join(dir, 'research-corpus.warc.gz'), 'a default export name linked out of the project');
  const r = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, `${r.stdout}${r.stderr}`);
  assert.equal(r.stderr, 'export-warc: refused - research-corpus.warc.gz is a link that leads out of the project. The kit reads and '
    + 'writes only the project\'s own files, so nothing was read from it or written to it: replace the link with what it names, '
    + 'or remove it, then run again.\n');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'the operator\'s own file\n', 'the file the link names was written over');
});

test('the default export is ignored by git, in a scaffolded project and in this repository', () => {
  // Declared, not assumed: every assertion below is a `git check-ignore` exit status, and
  // on a host without git they were raw failures instead of the UNSUP this harness reports
  // for a capability it cannot provide (found 2026-09-29, break-test).
  requireGit('whether the default WARC export is git-ignored');
  // Found 2026-09-29 (break-test PR #140, item 3): export-warc with no arguments wrote a
  // 405 KB research-corpus.warc.gz into the project root that `git check-ignore` did not
  // cover - a copy of the corpus, one `git add -A` away from being committed beside it.
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  spawnSync('git', fixtureInitArgs(), { cwd: dir });
  const r = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(spawnSync('git', ['check-ignore', '-q', 'research-corpus.warc.gz'], { cwd: dir }).status, 0,
    'a scaffolded project does not ignore the default export');
  // The repository's own rule is checked in a fresh repository holding a copy of its
  // .gitignore: a ZIP download or `git archive` tree has no .git, and check-ignore there
  // exits 128, which read as "the rule is missing" (found 2026-09-30, break-test).
  const repo = fileURLToPath(new URL('../..', import.meta.url));
  const probe = tempDir();
  spawnSync('git', fixtureInitArgs(), { cwd: probe });
  fs.copyFileSync(path.join(repo, '.gitignore'), path.join(probe, '.gitignore'));
  assert.equal(spawnSync('git', ['check-ignore', '-q', '--no-index', 'research-corpus.warc.gz'], { cwd: probe }).status, 0,
    'the kit repository does not ignore the default export');
});

// Found 2026-09-30 (outside break-test): exportWarc read every ledger-named capture with
// readFileSync, so an entry naming a file outside the project - by ../ or by a link under
// research/raw - packed that file into the archive, and a FIFO there would hang the export.
function exportsNothingOutside({ link }) {
  const dir = makePassingProject();
  const outside = path.join(tempDir('fp-outside-'), 'secret.md');
  fs.writeFileSync(outside, '---\ntitle: s\n---\nTOP_SECRET_OUTSIDE\n');
  const raws = [path.relative(dir, outside).split(path.sep).join('/')];
  if (link) {
    requireSymlink(outside, path.join(dir, 'research', 'raw', 'link.md'), 'an export naming a link that leads out of the project');
    raws.push('research/raw/link.md');
  }
  fs.mkdirSync(path.join(dir, 'research', 'raw', 'dir-as-capture'));
  const lines = [...raws, 'research/raw/dir-as-capture'].map((raw, i) => JSON.stringify({ seq: 90 + i, op: 'scrape', url: `https://x.invalid/${i}`, raw }));
  fs.appendFileSync(path.join(dir, PATHS.ledger), `${lines.join('\n')}\n`);
  const out = exportWarc(dir);
  assert.ok(!zlib.gunzipSync(out.bytes).toString('latin1').includes('TOP_SECRET_OUTSIDE'), 'a file outside the project was exported');
  for (const raw of raws) assert.ok(out.skipped.some((s) => s.file === raw && /outside the project/.test(s.reason)), `${raw} was not named as outside`);
  assert.ok(out.skipped.some((s) => s.file === 'research/raw/dir-as-capture' && /not a regular file/.test(s.reason)));
}

test('an export never reads a capture outside the project or one that is not a regular file', () => exportsNothingOutside({ link: false }));

// The link was made in a try whose catch took a refusal in silence, so a host without symlink rights
// printed ok for the link case without asking it: the class of independent audit 2026-11-04, FP-040
// (C-3), found fixing it. It is a test of its own, which requireSymlink reports as UNSUP on such a host.
test('an export never reads a capture through a link under research/raw that leads out', () => exportsNothingOutside({ link: true }));

// Found 2026-09-30 (break-test, PR #174): the export hashed the capture's bytes, then READ
// THE FILE AGAIN to parse it - so a capture replaced between the two reads (a refresh, a
// concurrent collector) was exported with the replacement's text under the ledger's hash of
// the original. The race is made deterministic here: the file is swapped right after the
// first read of it, and the export must carry what it verified, or nothing.
test('an export carries the bytes it verified, not a second read of the file', () => {
  const dir = makePassingProject();
  const entry = readLedger(dir).entries.find((e) => e.op === 'scrape' && e.raw);
  const abs = path.join(dir, entry.raw);
  const original = fs.readFileSync(abs);
  const replacement = Buffer.from(`${original.toString('utf8').replace(/\n*$/, '')}\nREPLACED_AFTER_VERIFY\n`);
  const realRead = fs.readFileSync;
  let swapped = false;
  fs.readFileSync = function readThenSwap(p, ...rest) {
    const result = realRead.call(fs, p, ...rest);
    // Only after the read whose bytes are HASHED - the one that asks for a Buffer. The corpus
    // reader reads the capture as text first, and a swap there is caught by the hash check,
    // which is not the window this test is about.
    if (!swapped && rest[0] === undefined && path.resolve(String(p)) === path.resolve(abs)) {
      swapped = true;
      fs.writeFileSync(abs, replacement);
    }
    return result;
  };
  let out;
  try { out = exportWarc(dir); } finally { fs.readFileSync = realRead; }
  assert.ok(swapped, 'the export never read the capture, so this proves nothing');
  const text = zlib.gunzipSync(out.bytes).toString('utf8');
  assert.doesNotMatch(text, /REPLACED_AFTER_VERIFY/, 'the export carried text the ledger hash never covered');
});

// Rank 7 of the 2026-10-03 gap audit (docs/review-2026-10-03-gap-audit.md, VERIFIED): the
// resource block is the capture after its front matter, so `capture-sha256` (the whole
// file, the value the ledger holds) cannot verify a block. `body-sha256` names the block.
test('the metadata names the block\'s own hash beside the capture file\'s', () => {
  const dir = makePassingProject();
  const read = readWarc(exportWarc(dir).bytes);
  const [, resource, meta] = read;
  const scrape = readLedger(dir).entries.find((e) => e.op === 'scrape');
  const fields = meta.block.toString('utf8');
  assert.match(fields, new RegExp(`body-sha256: ${sha256(resource.block)}\\r\\n`));
  assert.match(fields, new RegExp(`capture-sha256: ${scrape.bodySha256}\\r\\n`));
  assert.equal(resource.headers['WARC-Block-Digest'], `sha256:${sha256(resource.block)}`);
  assert.notEqual(sha256(resource.block), scrape.bodySha256,
    'the fixture needs the block and the file to differ, or this proves nothing');
});

// WARC 1.1 makes WARC-Date mandatory (C:E-08). An entry the export cannot date must be left
// out and named, never written as a record with an empty WARC-Date.
// Fable's review, 2026-12-24, F-70: one whose time is no time was written with it as its WARC-Date, on the warcinfo record too, and one with no
// hash of its capture was exported unchecked, under the words that a changed capture is left out.
test('a ledger entry with no date that is a UTC time, or no hash of its capture, is left out and named', () => {
  const entry = readLedger(makePassingProject()).entries.find((e) => e.op === 'scrape' && e.raw);
  const { at, bodySha256, raw } = entry;
  for (const [odd, reason] of [[{ bodySha256 }, /no date/], [{ at: `not a date\r\nX-Injected: 1`, bodySha256 }, /no date/], [{ at: '2026-02-30T00:00:00Z', bodySha256 }, /no date/], [{ at }, /no hash/], [{ at, bodySha256: '' }, /no hash/]]) {
    const dir = makePassingProject();
    const whole = readWarc(exportWarc(dir).bytes);
    fs.appendFileSync(path.join(dir, PATHS.ledger), `${JSON.stringify({ seq: 99, op: 'scrape', url: 'https://x.invalid/odd', raw, ...odd })}\n`);
    const out = exportWarc(dir);
    assert.deepEqual(out.skipped.map((s) => [s.seq, s.file, reason.test(s.reason)]), [[99, raw, true]], JSON.stringify([odd, out.skipped]));
    assert.deepEqual(readWarc(out.bytes).map((r) => r.headers['WARC-Date']), whole.map((r) => r.headers['WARC-Date']), JSON.stringify(odd));
  }
});

// Rank 7 of the 2026-10-03 gap audit, restated as rank 15 of the 2026-10-04 gap audit: a
// capture left out used to exit 0, so a caller could not tell a partial export from a whole
// one. A partial export is INCOMPLETE, which README.md maps to 2 (FAIL/REOPEN is 1); the
// file it could write is still written.
test('the CLI exits 2 (INCOMPLETE) when a capture is left out, naming it, and writes what it could', () => {
  const bin = fileURLToPath(new URL('../bin/export-warc.mjs', import.meta.url));
  const dir = makePassingProject();
  const scrape = readLedger(dir).entries.find((e) => e.op === 'scrape');
  fs.appendFileSync(path.join(dir, scrape.raw), '\nchanged after fetch\n');
  const r = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /left out .*changed since it was fetched/);
  assert.equal(readWarc(fs.readFileSync(path.join(dir, 'research-corpus.warc.gz'))).length, 1);
});
