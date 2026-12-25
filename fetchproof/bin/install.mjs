#!/usr/bin/env node
// bin/install.mjs - deploy the kit, the skill and the skill set; role-aware next steps.

import '../lib/require-node.mjs';
import path from 'node:path';
import { parseFlags, refuseUnknownFlags, checkFlagValues, writeFailure, spellCommand, tolerateClosedStdout } from '../lib/core.mjs';
import { deploy } from '../lib/installer.mjs';
import { machineRole, configPath, skillLocations, KIT_HOME } from '../lib/machine.mjs';
import { KIT_ROOT } from '../lib/scaffold.mjs';
import { heading, printableLine } from '../lib/render.mjs';

// Before the first write: a reader that leaves early - `| head`, a pager quit - made the next
// write an unhandled 'error' event, a stack and exit 1 over a deploy that SUCCEEDED (found
// 2026-09-30, break-test). A refused stdout is named in words, exit 2, as selftest's is.
tolerateClosedStdout();

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help', 'dry-run', 'into']);
checkFlagValues(flags, { into: 'value' });

if (flags.help) {
  process.stdout.write(`install - copy the kit to ${KIT_HOME}, and the skill and the skill set to the personal skill root(s).

  node fetchproof/bin/install.mjs [--dry-run] [--into <project>]

  --into <project>   also bind the skill and the skill set into that project's skill directory;
                     a later install refreshes every project bound this way

Overwrites by default: a stale deployed copy silently defeats an update. Files a past
version shipped are pruned, because a copy-over deploy never removes anything. A folder
that holds other files and no kit is refused, and nothing in it is touched (ADR-0111).
A skill you edited is left as it is and named; rename or remove its folder, then run
this again, to get the kit's.
`);
  process.exit(0);
}

let result;
try {
  result = deploy({
    from: KIT_ROOT,
    dryRun: Boolean(flags['dry-run']),
    into: typeof flags.into === 'string' ? path.resolve(flags.into) : '',
  });
} catch (err) {
  const why = writeFailure(err);
  if (!why) throw err;
  process.stderr.write(`${why} The deploy stopped part-way; fix that and run this again - it overwrites what is there.\n`);
  process.exit(2);
}

const UNBOUND = 'its project is there and the skill folder is not';
const KEPT = 'kept in the bound projects, in case it is a drive or share that comes back';
// A project's research-first copy is protocol text it chose to edit; --into replaces it on request. A personal one is as a set skill is.
const personal = skillLocations();
const leftBecause = (target) => (path.basename(target) === 'research-first' && !personal.includes(target)
  ? 'this project edited its copy of the skill since the kit wrote it. To take the kit\'s: install --into that project'
  : 'a skill of the same name that is not the kit\'s, or the kit\'s copy edited since it was deployed. Rename or remove it, then run install again, to get the kit\'s.');

if (result.refused) {
  process.stderr.write(`install: refused - ${printableLine(result.refused)}\n`);
  process.exit(2);
}

if (result.dryRun) {
  process.stdout.write(`would deploy ${result.from}\n           -> ${result.to}\nwould prune: ${result.prune.join(', ') || '(nothing)'}\n`);
  for (const target of result.skillConflicts) process.stderr.write(`would leave ${target} as it is: ${leftBecause(target)}\n`);
  for (const dir of result.refresh) process.stdout.write(`would refresh bound project -> ${dir}\n`);
  for (const dir of result.dropped) process.stdout.write(`would drop ${dir} from the bound projects: ${UNBOUND}\n`);
  for (const s of result.skipped) process.stderr.write(`would skip bound project ${s.dir}: ${s.why} - ${KEPT}\n`);
  for (const f of result.failed) process.stderr.write(`could not refresh bound project ${f.dir}: ${f.why} - it stays bound\n`);
  process.exit(0);
}

process.stdout.write(`deployed ${result.files} files -> ${result.to}\n`);
if (result.pruned.length) process.stdout.write(`pruned ${result.pruned.length} retired file(s): ${result.pruned.join(', ')}\n`);
const setNames = new Set(result.skillSet);
for (const location of result.skills.filter((l) => !setNames.has(path.basename(l)))) process.stdout.write(`skill -> ${location}\n`);
const perRoot = new Map();
for (const l of result.skills.filter((s) => setNames.has(path.basename(s)))) perRoot.set(path.dirname(l), (perRoot.get(path.dirname(l)) ?? 0) + 1);
for (const [root, n] of perRoot) process.stdout.write(`skill set (${n} of ${result.skillSet.length}) -> ${root}\n`);
for (const target of result.skillConflicts) process.stderr.write(`left ${target} as it is: ${leftBecause(target)}\n`);
if (result.bound) process.stdout.write(`bound into project -> ${result.bound}${result.boundSet.length ? ` (+ ${result.boundSet.length} set skills beside it)` : ''}\n`);
// Every project bound earlier is refreshed too (ADR-0006, #328); one unbound by hand is forgotten,
// one that cannot be seen or written is kept, and each is said.
for (const dir of result.refreshed) process.stdout.write(`refreshed bound project -> ${dir}\n`);
for (const dir of result.dropped) process.stdout.write(`dropped ${dir} from the bound projects: ${UNBOUND}\n`);
for (const s of result.skipped) process.stderr.write(`skipped bound project ${s.dir}: ${s.why} - ${KEPT}\n`);
for (const f of result.failed) process.stderr.write(`could not refresh bound project ${f.dir}: ${f.why} - it stays bound, and the next install tries again\n`);

// The next steps name the copy just installed, never the download this ran from: the operator
// may delete that as soon as this returns (found 2026-09-27).
const installed = (script, args = '') => spellCommand(path.join(result.to, 'bin', script), args);

const role = machineRole();
process.stdout.write(`${heading(`next steps (role=${role})`)}\n`);
if (role === 'builder') {
  process.stdout.write(`  1. ${installed('handoff.mjs')}     did the corpus arrive whole?
  2. ${installed('preflight.mjs')}  confirm the gate still passes here
  3. ${installed('brief.mjs', '--state')}  authored, both judged sections answered

Read the brief and check the classified MAP, rewritten Findings and current stamped
inputs before building. Authored unstamped briefs keep the existing compatibility
path with currency unknown (ADR-0138). A file's presence or PASS alone is not review.

This machine does not collect. If a fact is missing, name it and let it be collected on
the collector machine.
`);
} else if (role === 'collector') {
  process.stdout.write(`  1. ${installed('install-hooks.mjs')}   install the two gates
  2. firecrawl login; or set "transport": "http-keyless" in ${configPath()}
  3. ${installed('doctor.mjs')}          stop at READY

A per-run research --transport flag does not configure doctor's chosen route.
`);
} else {
  process.stdout.write(`  1. ${installed('doctor.mjs')}  resolve the reported machine-role/config blockers before choosing collector or builder steps
`);
}
