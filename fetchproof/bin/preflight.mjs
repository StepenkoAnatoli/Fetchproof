#!/usr/bin/env node
// bin/preflight.mjs - the verdict, for a person.
//
// The project is the CURRENT WORKING DIRECTORY. This CLI takes no project argument and
// never will: the gate resolves one project from where it stands, and a second root is
// a second thing to be wrong about.

import '../lib/require-node.mjs';
import { parseFlags, flagList, refuseUnknownFlags, checkFlagValues, readText, resolve, PATHS, exitAfterFlush } from '../lib/core.mjs';
import { draftStamp, redraftCommand } from '../lib/brief.mjs';
import { runPreflight, fixCommand } from '../lib/preflight.mjs';
import { CHECKS, CHECK_NAMES } from '../lib/checks.mjs';
import { isGatedOrRefuse } from '../lib/gate.mjs';
import { renderFindings, heading, printableJson } from '../lib/render.mjs';

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['check', 'checks', 'help', 'json', 'quiet', 'show-pass', 'strict'], { repeatable: ['check'] });
checkFlagValues(flags, { check: 'value' });

if (flags.help) {
  process.stdout.write(`preflight - does this project's evidence support a build?

  node fetchproof/bin/preflight.mjs [options]

  --checks           list the check registry and exit
  --check <name>     run one check (repeatable): PARTIAL, never PASS, as only all of them are the verdict
  --strict           promote every warning to a failure
  --json             machine-readable verdict
  --quiet            print only the verdict line
  --show-pass        include passing checks in the table

The project is the current working directory.
`);
  process.exit(0);
}

if (flags.checks) {
  for (const check of CHECKS) process.stdout.write(`${check.name.padEnd(22)}${check.about}\n`);
  process.exit(0);
}

const root = process.cwd();
const only = flagList(flags.check);

let verdict;
try {
  verdict = runPreflight(root, { only, strict: Boolean(flags.strict) });
} catch (err) {
  if (err.code === 'UNKNOWN_CHECK') { process.stderr.write(`${err.message}\n`); process.exit(2); }
  throw err;
}

// A gate marker it cannot look at is not "none of the four": it said so and exited 0, the
// inspection not done, and exits 2 now, naming the folder, the marker and the error (ADR-0235).
if (!isGatedOrRefuse('preflight', root, { done: 'Nothing was judged.' })) {
  // This adapter scope notice is not a research judgment or a registry warning to
  // promote. Exit 0 means inspection completed; pass:false grants no build approval.
  if (flags.json) {
    process.stdout.write(`${JSON.stringify({
      pass: false,
      counts: { pass: 0, warn: 1, fail: 0 },
      evidencePolicy: verdict.evidencePolicy,
      findings: [{
        severity: 'warn', check: 'gate', rule: 'not-gated',
        detail: 'This project holds none of the four gate markers; no research verdict or permission to build was established.',
      }],
    }, null, 2)}\n`);
    await exitAfterFlush(0);
  }
  process.stdout.write('not gated - this project holds none of the four gate markers, so there is nothing to judge.\n');
  process.exit(0);
}

// The findings quote the files they judge, so this JSON is written as ADR-0218 writes a command's JSON: each
// character `printable` escapes as JSON's own escape, every value a parser reads unchanged (ADR-0218, amended).
if (flags.json) {
  process.stdout.write(`${printableJson(JSON.stringify({
    pass: verdict.pass,
    ...(verdict.partial ? { partial: true, checks: verdict.checks } : {}),
    counts: verdict.counts,
    evidencePolicy: verdict.evidencePolicy,
    // A failure a promotion made says so (independent audit 2026-11-04, FP-066 (B-14)): the
    // verdict marks it `promoted` - `strict` for --strict, `evidencePolicy=strict` for the
    // operator's policy - and this map kept only the four fields below, so under either a
    // warning read as a failure of its own. It carries the mark and the severity it was raised
    // from, `warn`, the only one a promotion raises (lib/preflight.mjs, `promote`); a finding
    // nothing promoted keeps its four fields.
    findings: verdict.findings.map(({ severity, check, rule, detail, promoted }) => ({
      severity, check, rule, detail, ...(promoted ? { promoted, promotedFrom: 'warn' } : {}),
    })),
  }, null, 2))}\n`);
  await exitAfterFlush(verdict.failures.length ? 1 : 0);
}

if (!flags.quiet) {
  const table = renderFindings(verdict.findings, { showPass: Boolean(flags['show-pass']) });
  if (table) process.stdout.write(`${table}\n`);
}

// The policy label names what ACTUALLY decided this verdict, not only what the project
// declared. `--strict` and `evidencePolicy=strict` are different settings - the flag
// promotes every warning, the policy promotes only the three POLICY_CHECKS - and printing
// the declared policy either way made a `--strict` run read
// `FAIL ... [evidencePolicy=pluralist]`, which says the pluralist policy failed it. It did
// not; the flag did. Someone reading that line is trying to find out why it is red.
const policyLabel = flags.strict
  ? `--strict, over evidencePolicy=${verdict.evidencePolicy}`
  : `evidencePolicy=${verdict.evidencePolicy}`;
// A part of the checks is named for what it is: a line of it began PASS, which an agent told to wait for one can show
// (Fable's review, 2026-12-24, F-34).
const word = verdict.failures.length ? 'FAIL' : verdict.partial ? 'PARTIAL' : 'PASS';
const part = verdict.partial ? `${verdict.checks.length} of ${CHECKS.length} checks: ${verdict.checks.join(', ')}; ` : '';
const summary = `${word}  ${verdict.counts.fail} blocking, ${verdict.counts.warn} warning(s), ${verdict.counts.pass} passing  [${part}${policyLabel}]`;
process.stdout.write(`${heading('verdict')}\n${summary}\n`);
if (verdict.partial) process.stdout.write(`Not the gate's verdict, as the other checks were not run. For the verdict: ${fixCommand()}\n`);

// The brief says in prose which verdict it was drafted under, and the builder reads it first.
// When that is no longer this verdict, say so here, where the verdict is. A gate that fails now is no reason to redraft:
// closing what fails may leave the brief as current as it was, and a redraft puts its review aside.
const stamp = draftStamp(readText(resolve(root, PATHS.brief)));
if (stamp && !verdict.partial && stamp.gate !== 'unknown' && (stamp.gate === 'pass') !== verdict.pass) {
  process.stdout.write(`\nnote: ${PATHS.brief} was drafted when the gate ${verdict.pass ? `failed, and it passes now - redraft it with ${redraftCommand(stamp)}`
    : 'passed, and it fails now - what it says of the gate does not hold until the failing lines are closed'}\n`);
}

if (verdict.failures.length) {
  process.stdout.write(`\nDo not start building. Each failing line names what is unproven and where.\nRe-run after collecting: ${fixCommand()}\n`);
}
await exitAfterFlush(verdict.failures.length ? 1 : 0);
