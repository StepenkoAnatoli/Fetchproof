// A refused contract read is not proof that the file is absent.
import { test, describe, assert, fs, tempDir, makePassingProject, corrupt } from './harness.mjs';
import { PATHS, resolve, writeText } from '../lib/core.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { runCheck } from '../lib/checks.mjs';
import { runPreflight } from '../lib/preflight.mjs';

describe('contract-read-diagnostic');

test('discovery-contract: a missing or refused contract read gets a truthful failure', () => {
  const absent = readCorpus(tempDir('contract-absent-'));
  const root = tempDir('contract-refused-');
  const contract = resolve(root, PATHS.discovery);
  writeText(contract, '# Contract fixture\n');
  const read = fs.readFileSync;
  let refused = 0;
  let unreadable;
  try {
    fs.readFileSync = function (file, ...args) {
      if (String(file) === contract) {
        refused += 1;
        const error = new Error('EACCES: synthetic contract read refusal');
        error.code = 'EACCES';
        throw error;
      }
      return read.call(this, file, ...args);
    };
    unreadable = readCorpus(root);
  } finally {
    fs.readFileSync = read;
  }
  assert.equal(refused, 1, 'the real corpus reader must reach the refused file read');
  assert.equal(fs.statSync(contract).isFile(), true, 'the unreadable fixture is present');
  for (const corpus of [absent, unreadable]) {
    assert.equal(corpus.discovery.present, false);
    const findings = runCheck('discovery-contract', corpus);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].severity, 'fail');
    assert.equal(findings[0].check, 'discovery-contract');
    assert.equal(findings[0].rule, 'contract-missing');
    assert.match(findings[0].detail, /research\/DISCOVERY\.md is missing or could not be read/);
    assert.match(findings[0].detail, /fails harder, not open/);
  }
});

// Independent audit 2026-11-04, F01's residual (ADR-0206): the contract was read to the end of
// its first unknowns table, so an OPEN unknown in a second one below it, which GitHub shows, was never
// judged and nothing was named: preflight printed PASS. The second table is now a hygiene failure that
// names both header lines; it is still not read, as the remedy is to move its rows into the first.
test('discovery-contract: a second unknowns table GitHub shows fails the gate, naming both header lines', () => {
  const dir = makePassingProject();
  assert.equal(runPreflight(dir, { env: {} }).pass, true, 'the fixture passes before the second table is written');
  corrupt(dir, PATHS.discovery, (text) => `${text}\n## Unknowns found later\n\n| ID | Unknown | Why it blocks the build | Status | Evidence |\n`
    + '|---|---|---|---|---|\n| U-2 | A later blocking question? | It decides the design | OPEN | |\n');
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'CLOSED']], 'the second table is not read');
  const named = runCheck('hygiene', corpus).filter((f) => f.rule === 'table-split');
  assert.deepEqual(named.map((f) => [f.severity, f.detail]), [['fail', 'research/DISCOVERY.md:16 `| ID | Unknown | Why it blocks the build` heads '
    + 'a second table with the columns of the table at line 10 that the checks read, and GitHub shows both, but no check reads this one - move '
    + 'its rows into the table at line 10 and remove this header, or put the table in an HTML comment if it is a copy kept for the record']]);
  assert.equal(runPreflight(dir, { env: {} }).pass, false, 'an OPEN unknown GitHub shows in a second table passed preflight');
});
