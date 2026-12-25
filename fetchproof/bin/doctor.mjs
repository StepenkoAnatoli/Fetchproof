#!/usr/bin/env node
// bin/doctor.mjs - name every problem and print the exact fix.
//
// It describes WHEREVER IT IS RUN. A clean report from the wrong directory is a clean
// report about the wrong project.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, writeFailure, exitAfterFlush, KIT_VERSION, kitCommand, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { runDoctor } from '../lib/doctor.mjs';
import { repairLedgerTail } from '../lib/provenance.mjs';
import { renderTable, heading, printableLine, printableLines, printableJson, printsAsTyped } from '../lib/render.mjs';

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['fix-arity', 'help', 'json']);
// No flag here takes a value, so a word after one is an argument (#289).
checkFlagValues(flags, {});
const root = process.cwd();

if (flags.help) {
  process.stdout.write(`doctor - machine + project + gate + chain health, in one report.

  node fetchproof/bin/doctor.mjs [--json] [--fix-arity]

  --fix-arity   finish the ledger's last line, and only that: drop it when it is partial,
                or add the newline a whole one lacks

Run it, fix what it says, run it again. Stop at READY.
`);
  process.exit(0);
}

// Whether the repair refused a chain broken before its tail: exit 1, after the report when --json asks for one.
let brokenBeforeTail = false;
if (flags['fix-arity']) {
  // With --json, stdout is the report's JSON alone: the repair's own lines go to stderr, where a person still reads them.
  // They went to stdout before the JSON, so stdout did not parse (the phase-2 review of the CLI output, 2026-11-10, F3;
  // ADR-0227, amended).
  const say = (text) => (flags.json ? process.stderr : process.stdout).write(text);
  let repair;
  try {
    repair = repairLedgerTail(root);
  } catch (err) {
    // The kit's own refusals - a ledger another program will not let the repair read, a held lock - are its message
    // and exit 2, as research.mjs answers them (ADR-0252): re-thrown, they printed a stack under exit 1. Printed through
    // `printableLines`, as research.mjs prints them: a held lock's refusal quotes what the lock file holds, another
    // host's words, and runs to several lines of the kit's own (the sweep of the phase-2 review of the CLI output,
    // 2026-11-10, F1's class; ADR-0218, amended).
    const why = NAMED_RUN_REFUSALS.has(err?.code) ? err.message : writeFailure(err);
    if (!why) throw err;
    // The working folder as it is, as research.mjs prints a refusal: the lock refusals' commands name the lock by its path,
    // and escaped, a folder spelled with a zero-width space was named as one that is not there (the phase-2 review of the
    // CLI output and escaping, round 2, 2026-11-13, finding 4; ADR-0218, amended 2026-11-13).
    process.stderr.write(`${printableLines(why, { asGiven: printsAsTyped(root) ? [root] : [] })} No repair was made.\n`);
    process.exit(2);
  }
  say(!repair.repaired
    ? `no repair made: ${repair.reason}\n`
    : repair.reason === 'newline-added'
      ? `repaired: added the newline the ledger lacked after its last entry, line ${repair.line}\n`
      : `repaired: dropped the torn tail at line ${repair.line}\n`);
  // What the repair did not touch is named as such: a capture that no longer matches its hash, or
  // is gone, is not the tail's doing, and the report below still fails it (independent audit
  // 2026-11-04, FP-017 (E-3)).
  const left = repair.remaining ?? [];
  if (left.length) {
    const named = (p) => `${p.rule}${p.kind ? `/${p.kind}` : ''}: ${p.detail}${p.file && !p.detail.includes(p.file) ? ` (${p.file})` : ''}`;
    // The chain's details name what the ledger holds - a capture's name, a seq value - so they print as one line of
    // `printableLine`, as every line of doctor that quotes what the kit did not write (ADR-0218, amended).
    say(`remaining, not repaired here: ${printableLine(left.slice(0, 3).map(named).join('; '))}`
      + `${left.length > 3 ? `; and ${left.length - 3} more - ${kitCommand('preflight.mjs')} names each` : ''}\n`);
  }
  if (!repair.repaired && repair.reason === 'chain-broken-before-tail') {
    const [first, ...more] = repair.problems ?? [];
    const where = first
      ? ` (line ${first.line}${first.rule === 'ledger-unparsed' ? ' does not parse' : `: ${first.detail}`}${more.length ? `, and ${more.length} more` : ''})`
      : '';
    process.stderr.write(`the chain is broken before its tail${printableLine(where)} - this is not a torn write, and no repair may invent a link\n`);
    if (!flags.json) process.exit(1);
    brokenBeforeTail = true;
  }
}

const report = { kitVersion: KIT_VERSION, ...runDoctor(root) };

if (flags.json) {
  process.stdout.write(`${printableJson(JSON.stringify(report, null, 2))}\n`);
  await exitAfterFlush(report.ok && !brokenBeforeTail ? 0 : 1);
}

const order = { critical: 0, fail: 1, warn: 2, info: 3, pass: 4 };
const rows = [...report.findings].sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

process.stdout.write(`${heading(`doctor - ${root}`)}\n`);
process.stdout.write(`${renderTable(rows, [
  { header: '', value: (r) => r.severity },
  { header: 'check', value: (r) => r.name },
  // A finding's detail quotes what it judged - a Raw cell, a capture's name, a machine config V8 could not parse, a line
  // of overrides.log, git's words - so its first line prints as one line of `printableLine`, and the handoff section
  // below, whose line feeds are the kit's, through `printableLines` (ADR-0218, amended).
  { header: 'detail', value: (r) => printableLine(String(r.detail).split('\n')[0]) },
])}\n`);

const fixes = rows.filter((r) => r.fix);
if (fixes.length) {
  process.stdout.write(`${heading('fixes')}\n`);
  for (const row of fixes) process.stdout.write(`  ${row.name}\n    ${row.fix}\n`);
}

const remedy = report.findings.find((r) => r.name === 'handoff-remedy');
if (remedy) process.stdout.write(`${heading('handoff')}\n${printableLines(remedy.detail)}\n`);

process.stdout.write(`\n${report.ok ? 'READY' : `${report.blocking.length} blocker(s)`}  [role=${report.role}, kit ${KIT_VERSION}]\n`);
await exitAfterFlush(report.ok ? 0 : 1);
