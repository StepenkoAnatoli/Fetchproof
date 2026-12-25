#!/usr/bin/env node
// bin/prior.mjs - register what you expect to find, before you find it.
//
// With no arguments it prints the prior on record, or says there is none. Registering is
// the only thing it refuses to do twice, and the only thing it refuses to do late.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, operatorPath, kitCommand, writeFailure } from '../lib/core.mjs';
import { readLedger } from '../lib/corpus.mjs';
import { readPrior, readPriorSource, registerPrior, unrecordedDetail, MIN_PRIOR, PRIOR_PATH } from '../lib/prior.mjs';
import { heading, printableLine, printableLines, printsAsTyped } from '../lib/render.mjs';
import { isGatedOrRefuse } from '../lib/gate.mjs';
import { GATE_MARKERS } from '../lib/scaffold.mjs';
const { flags, positional } = parseFlags(process.argv.slice(2));
// The prior is the words given, or --file's contents; beside --file, words are stray.
refuseUnknownFlags(flags, ['file', 'help'], flags.file !== undefined ? { takes: 0, beside: '--file' } : { takes: Infinity });
checkFlagValues(flags, { file: 'value' });
const root = process.cwd();

if (flags.help) {
  process.stdout.write(`prior - register what you expect to find, before you collect.

  node fetchproof/bin/prior.mjs                     print the prior on record
  node fetchproof/bin/prior.mjs "<text>"            register one
  node fetchproof/bin/prior.mjs --file <path>       register one from a file

Write two things: what you expect the evidence to say, and what you know you cannot know
yet. At least ${MIN_PRIOR} characters, which is a floor and not a judgement - nothing here
grades the prediction, and a prior that turns out wrong has done its job.

It is stored in ${PRIOR_PATH} and chained into the fetch ledger, so its position before the
first collected page is not editable afterwards, and neither is its text.

One per corpus, and only before the first page is collected. A prediction registered with
the evidence already in hand is not a prediction; write what you now believe in the brief,
where it is labelled as hindsight.
`);
  process.exit(0);
}

// As brief and timeline: outside a project there is nothing to register a prior FOR, and
// registering one wrote research/PRIOR.md and a ledger - which made the folder gated.
if (!isGatedOrRefuse('prior', root, { done: 'Nothing was read or written.' })) {
  process.stderr.write(`prior: ${root} is not a research project - it holds none of ${GATE_MARKERS.join(', ')}. Nothing was written.\n`
    + `Run this from the project folder, or make one: ${kitCommand('new-project.mjs', '<dir> --topic "<topic>"')}\n`);
  process.exit(2);
}

// A positional that was GIVEN is a registration attempt even when it is blank (#355): read as
// "no argument", `prior "$PREDICTION"` with the variable unset printed the prior on record
// and exited 0 having registered nothing. The floor refuses it instead.
let source = positional.length ? positional.join(' ') : null;
if (typeof flags.file === 'string') {
  const read = readPriorSource(operatorPath(root, flags.file), flags.file);
  if (read.refusal) {
    process.stderr.write(`${read.refusal}\n`);
    process.exit(2);
  }
  source = read.text;
}

// Where the prior stands, in the words every reader of it uses: the gate fails both late
// states, so neither may read back as "before anything was collected" (#352, #353). What it quotes of the
// corpus - the names of captures on disk, the ledger's seq - and the prior's own text print through the printable
// family (ADR-0218, amended), as every line that quotes what the kit did not write.
function standing(prior) {
  if (prior.scrapesBefore) return `AFTER ${prior.scrapesBefore} page(s) were collected`;
  if (prior.unrecorded) return `but nothing shows it came first: ${printableLine(unrecordedDetail(prior.unrecorded))}`;
  return 'before anything was collected';
}

if (source === null) {
  const entries = readLedger(root).entries;
  const prior = readPrior(root, { entries });
  if (!prior.present) {
    process.stdout.write(`no prior is registered for this corpus.\n\n`
      + `That is allowed and it is silent at the gate. It also means nothing here can later\n`
      + `show what you expected before you knew - including to you.\n\n`
      + `  ${kitCommand('prior.mjs', '"..."')}\n`);
    process.exit(0);
  }
  const scrapes = entries.filter((e) => e.op === 'scrape').length;
  process.stdout.write(`${heading('prior')}
registered  seq ${printableLine(prior.entry.seq)} of ${entries.length}, ${standing(prior)}
collected   ${scrapes} page(s) since
file        ${PRIOR_PATH}

${printableLines(prior.text.trim())}
`);
  process.exit(prior.precedes ? 0 : 1);
}

try {
  // The position is READ from the ledger, never asserted (#352): the success line said "before
  // any page was collected" as a constant, over an entry the ledger placed after a scrape. It is
  // judged from the ledger the registration read under its lock, with the entry it chained: read
  // back after it, a reading another program refused was no ledger, and a prior on record before
  // every page was "the gate will fail it", exit 1 (round 5 of the phase-2 review of the locks,
  // 2026-11-13, F7).
  const { entry, entries, onDisk } = registerPrior(root, source);
  const prior = readPrior(root, { entries, onDisk });
  if (!prior.precedes) {
    process.stderr.write(`registered at seq ${entry.seq}, ${standing(prior)} - the gate will fail it.\n`);
    process.exit(1);
  }
  process.stdout.write(`registered at seq ${entry.seq}, before any page was collected.\n`
    + `${PRIOR_PATH} is now chained: its text and its position are both fixed.\n\n`
    + `Collect next. Whatever comes back, this is what you thought first.\n`);
  process.exit(0);
} catch (err) {
  // The working folder as it is, as research.mjs prints a refusal (ADR-0218, decision 5, amended 2026-11-13).
  process.stderr.write(`${writeFailure(err, root) ?? printableLines(err.message, { asGiven: printsAsTyped(root) ? [root] : [] })}\n`);
  process.exit(2);
}
