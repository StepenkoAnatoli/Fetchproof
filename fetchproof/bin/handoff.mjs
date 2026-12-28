#!/usr/bin/env node
// bin/handoff.mjs - the builder's FIRST command.
//
// It asks the arrival question and names whatever is missing. It cannot repair anything:
// the machine that asks cannot collect the missing bytes.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, kitCommand, exitAfterFlush } from '../lib/core.mjs';
import { verifyHandoff, handoffRemedy, CORPUS_ADD } from '../lib/handoff.mjs';
import { projectOfResearch } from '../lib/gate.mjs';
import { machineRole } from '../lib/machine.mjs';
import { heading, printableLine, printableLines, printableJson, printsAsTyped } from '../lib/render.mjs';

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help', 'json']);
// No flag here takes a value, so a word after one is an argument (#289).
checkFlagValues(flags, {});
const root = process.cwd();

if (flags.help) {
  process.stdout.write(`handoff - did the corpus arrive whole?

  node fetchproof/bin/handoff.mjs [--json]

Checks that research/raw/.fetches.jsonl is present and non-empty, that research/EVIDENCE.md
is here with its table, and with rows where the ledger records captures, that every capture a
row names is on disk, and that the chain verifies. Exit 1 names what is missing, and the
remedy depends on the cause. Run it from the project's root: from inside research/ it names that
root, checks nothing and exits 1.

It checks integrity, not currency: OK means the corpus arrived as it was fetched, not that
the pages still say the same today. The OK line ends with the days the captures were
fetched and the oldest one's age.
`);
  process.exit(0);
}

// From a project's own research/ every check looked for research/ below it, and the answer was that nothing had been collected, or
// had not travelled. The root is named and not gone to: OK would be said of a folder nobody asked about (ADR-0057, amended).
const above = projectOfResearch(root);
if (above) {
  const detail = `this folder is inside the research/ folder of a project, and nothing was checked. Run handoff from the project's root: ${above}`;
  if (flags.json) process.stdout.write(`${printableJson(JSON.stringify({ ok: false, findings: [{ name: 'handoff-wrong-folder', severity: 'fail', detail }], projectRoot: above }, null, 2))}\n`);
  else process.stdout.write(`handoff: ${printableLines(detail, { asGiven: printsAsTyped(above) ? [above] : [] })}\n`);
  await exitAfterFlush(1);
}

const report = verifyHandoff(root);

if (flags.json) {
  process.stdout.write(`${printableJson(JSON.stringify(report, null, 2))}\n`);
  await exitAfterFlush(report.ok ? 0 : 1);
}

if (report.ok) {
  // How old the snapshot is, never whether it is current: this machine cannot fetch to know
  // (ADR-0187).
  const { fetched } = report;
  const age = fetched
    ? `captures fetched ${fetched.from}..${fetched.to} (oldest ${fetched.oldestDays} day${fetched.oldestDays === 1 ? '' : 's'})`
    : 'no capture date on record';
  process.stdout.write(`handoff OK - ${report.entries} ledger entries, ${report.rows} evidence rows, every capture they cite on disk, chain verifies; ${age}.  [role=${machineRole()}]\n`);
  // The corpus arrived whole; whether anyone reviewed the handoff is a separate fact, and
  // phase 2 starts from the brief.
  if (report.brief.state === 'draft') {
    const { todo, hidden } = report.brief;
    const said = [todo.filter((key) => !hidden[key]).join(', '), ...Object.entries(hidden).map(([key, line]) => `${key} hidden by what its line ${line} opens`)];
    if (said[0]) said[0] += ' still TODO';
    process.stdout.write(`\nnote: research/BRIEF.md is a draft - ${said.filter(Boolean).join('; ')}. It is not a reviewed\n`
      + 'handoff: ask whoever ran phase 1 to answer those sections before building on it.\n');
  } else if (report.brief.state === 'template') {
    process.stdout.write('\nnote: research/BRIEF.md has not been drafted - there is no handoff to build from yet.\n');
  }
  process.exit(0);
}

// On a collector, an empty project is not a corpus that failed to arrive: it is one that
// has not been collected yet, on this very machine (the doctor says the same).
if (report.nothingCollected && machineRole() === 'collector') {
  process.stdout.write(`handoff: nothing to hand off yet - nothing has been collected in this project.\n\n`
    + `Collect it here, then commit the corpus and push it, with the files new-project.mjs wrote beside research/:\n`
    + `${[kitCommand('research.mjs'), ...CORPUS_ADD].map((line) => `  ${line}\n`).join('')}`);
  process.exit(1);
}

// A finding quotes the evidence rows and the ledger it checked - a Raw cell, a URL, a capture's name - and the remedy
// names the files it is about, so a finding prints as one line of `printableLine` and the remedy, whose line feeds
// are the kit's, through `printableLines`: an ESC sequence or a vertical tab in a Raw cell reached the
// builder's terminal raw (ADR-0218, amended).
process.stdout.write(`${heading('handoff FAILED')}\n`);
for (const finding of report.findings.filter((f) => f.name !== 'handoff-remedy')) {
  process.stdout.write(`  ${finding.name}  ${printableLine(finding.detail ?? '')}\n`);
}
const remedy = handoffRemedy(report);
if (remedy) process.stdout.write(`\n${printableLines(remedy)}\n`);
await exitAfterFlush(1);
