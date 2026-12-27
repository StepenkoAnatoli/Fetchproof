#!/usr/bin/env node
// bin/brief.mjs - draft the phase-1 -> phase-2 handoff, and report the brief's state.

import '../lib/require-node.mjs';
import { parseFlags, PATHS, refuseUnknownFlags, checkFlagValues, kitCommand, writeFailure, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { renderBrief, briefState, JUDGED_SECTIONS, judgedSection } from '../lib/brief.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { isGatedOrRefuse } from '../lib/gate.mjs';
import { GATE_MARKERS } from '../lib/scaffold.mjs';

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['force', 'help', 'state']);
// No flag here takes a value, so a word after one is an argument (#289).
checkFlagValues(flags, {});
const root = process.cwd();
const corpus = readCorpus(root);

if (flags.help) {
  process.stdout.write(`brief - write research/BRIEF.md, the only file phase 2 is required to read.

  node fetchproof/bin/brief.mjs [--force] [--state]

  --state   report the brief's state (template | legacy | draft | authored) beside the
            gate's verdict, and each judged section (answered | still TODO | empty | hidden), and exit
  --force   overwrite a draft or authored brief (the old one is kept as BRIEF.md.bak-<date>)

Writing the brief is part of phase 1 and is not optional: a passing gate with no handoff
means the next agent re-researches everything you just verified.
`);
  process.exit(0);
}

// `--state` said "template (not a research project - no gate)", exit 0, of a research/ it could not
// look at: a gate marker it cannot look at is a refusal on both paths, naming the folder and the
// error (ADR-0235).
const gated = isGatedOrRefuse('brief', root, { done: 'Nothing was read or written.' });

// The verdict `--state` prints beside the brief's state. The brief comes after PASS, yet it
// reads `authored` however the gate stands, and `--state` printed no verdict, so "brief
// authored" could be reported as progress on a project with blocking findings (independent
// audit 2026-11-04, FP-057 (F-10)). The same call as the drafting path below.
function gateReading() {
  if (!gated) return { label: 'not a research project - no gate', fails: false };
  try {
    const verdict = runPreflight(root, { corpus });
    return verdict.pass ? { label: 'gate PASS', fails: false }
      : { label: `gate FAIL, ${verdict.counts.fail} blocking`, fails: true };
  } catch (err) {
    return { label: `gate not judged: ${err.message}`, fails: false };
  }
}

/** How `--state` names a judged section's `status` (ADR-0208). */
const SECTION_WORDS = { answered: 'answered', todo: 'still TODO', empty: 'empty', hidden: 'hidden' };

if (flags.state) {
  const gate = gateReading();
  const text = corpus.brief.text;
  const state = briefState(text);
  process.stdout.write(`${PATHS.brief}: ${state} (${gate.label})\n`);
  const sections = JUDGED_SECTIONS.map((key) => judgedSection(text, key));
  for (const section of sections) process.stdout.write(`  ${section.key.padEnd(16)}${SECTION_WORDS[section.status]}${section.hiddenFrom ? ` from line ${section.hiddenFrom} on` : ''}\n`);
  if (sections.some((section) => section.hiddenFrom)) {
    process.stdout.write('\nA hidden section is in the file, and GitHub shows none of it: it stands in the code block, the comment or the tag that\n'
      + 'the line named opens. End that above the section\'s heading, or take the text out of it.\n');
  }
  if (state === 'draft' && sections.some((section) => section.status === 'empty')) {
    process.stdout.write('\nAn empty section holds nothing the reviewer wrote - only the drafter\'s prompt, or nothing at all.\n'
      + 'Deleting the TODO marker does not answer it: write the answer under its heading.\n');
  }
  if (gate.fails) {
    process.stdout.write(`\nThe gate fails, so phase 2 does not start, whatever the brief says: ${kitCommand('preflight.mjs')} names what is unproven.\n`);
  }
  process.exit(0);
}

// Outside a research project there is nothing to draft a brief from, and writing research/ there
// litters a folder that is not a project - a later new-project in it kept the stray file
// (found 2026-09-28). preflight already says "not gated"; a writer refuses instead.
if (!gated) {
  process.stderr.write(`brief: ${root} is not a research project - it holds none of ${GATE_MARKERS.join(', ')}. Nothing was written.\n`
    + `Run this from the project folder, or make one: ${kitCommand('new-project.mjs', '<dir> --topic "<topic>"')}\n`);
  process.exit(2);
}

const verdict = runPreflight(root, { corpus });
if (!verdict.pass && !flags.force) {
  process.stdout.write(`the gate fails (${verdict.counts.fail} blocking finding(s)) - drafting anyway, but phase 2 does not start until it passes.\n\n`);
}

let result;
try {
  result = renderBrief(root, { force: Boolean(flags.force), corpus, verdict });
} catch (err) {
  // A brief another program will not let this read is the kit's own refusal, its message and exit 2, as
  // research.mjs names it (ADR-0252): re-thrown, it printed a stack under exit 1.
  if (NAMED_RUN_REFUSALS.has(err?.code)) {
    process.stderr.write(`brief: ${err.message}\n`);
    process.exit(2);
  }
  const why = writeFailure(err);
  if (!why) throw err;
  process.stderr.write(`${why} The brief was not changed.\n`);
  process.exit(2);
}
if (!result.written) {
  process.stderr.write(`${result.reason}\n`);
  process.exit(1);
}

if (result.backup) process.stdout.write(`kept the brief it replaced at ${result.backup}\n`);
if (result.replacedUnedited) process.stdout.write('replaced the previous draft, which nobody had edited\n');
process.stdout.write(`wrote ${result.file} (${result.state})\n\nReview the TODO sections - the corpus cannot fill them - then hand this file to the builder.\n`);
