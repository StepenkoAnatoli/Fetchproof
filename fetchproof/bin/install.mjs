#!/usr/bin/env node
// bin/install.mjs - deploy the kit, the skill and the skill set; role-aware next steps.

import '../lib/require-node.mjs';
import path from 'node:path';
import { parseFlags, refuseUnknownFlags, checkFlagValues, writeFailure, spellCommand, tolerateClosedStdout } from '../lib/core.mjs';
import { deploy, oldNameConfig } from '../lib/installer.mjs';
import { machineRole, configPath, skillLocations, posture, markFailClosed, KIT_HOME } from '../lib/machine.mjs';
import { KIT_ROOT } from '../lib/scaffold.mjs';
import { RECORD } from '../lib/shipped.mjs';
import { heading, printableLine } from '../lib/render.mjs';

// Before the first write: a reader that leaves early - `| head`, a pager quit - made the next
// write an unhandled 'error' event, a stack and exit 1 over a deploy that SUCCEEDED (found
// 2026-09-30, break-test). A refused stdout is named in words, exit 2, as selftest's is.
tolerateClosedStdout();

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help', 'dry-run', 'into', 'skill-set']);
checkFlagValues(flags, { into: 'value', 'skill-set': { choices: ['on', 'off'] } });

if (flags.help) {
  process.stdout.write(`install - copy the kit to ${KIT_HOME}, and the skill and the skill set to the personal skill root(s).

  node fetchproof/bin/install.mjs [--dry-run] [--into <project>] [--skill-set <on|off>]

  --into <project>      also bind the skill and the skill set into that project's skill directory;
                        a later install refreshes every project bound this way
  --skill-set <on|off>  off: take the skill set out of the personal skill root(s) and the bound
                        projects, and install it no more until on is given; research-first stays

What the kit wrote is brought up to date: a stale deployed copy silently defeats an update, and
a file a past version shipped is removed. A file the kit did not write, or that was changed
since, is left as it is and named; so is a skill whose folder is a link. One changed in the
kit's own home is first copied to a dated folder beside it, then replaced. To get the kit's copy
of a skill or a file that was left, rename or remove yours and run this again. A folder that
holds other files and no kit is refused, and nothing in it is touched (ADR-0111, ADR-0305).
`);
  process.exit(0);
}

let result;
try {
  result = deploy({
    from: KIT_ROOT,
    dryRun: Boolean(flags['dry-run']),
    into: typeof flags.into === 'string' ? path.resolve(flags.into) : '',
    skillSet: flags['skill-set'],
  });
} catch (err) {
  const why = writeFailure(err);
  if (!why) throw err;
  process.stderr.write(`${why} The deploy stopped part-way; fix that and run this again.\n`);
  process.exit(2);
}

const UNBOUND = 'its project is there and the skill folder is not';
// A later install takes no skill out, so a run told to that could not do it in a project says what does.
const finish = flags['skill-set'] === 'off' ? '; only install.mjs --skill-set off, run again, takes the set out there' : '';
const KEPT = `kept in the bound projects, in case it is a drive or share that comes back${finish}`;

if (result.refused) {
  process.stderr.write(`install: refused - ${printableLine(result.refused)}\n`);
  process.exit(2);
}

// What is left, kept or taken out, said by the preview in the words the deploy says it in. The names may be another's, so they print as one line.
const did = (doing, done) => (result.dryRun ? `would ${doing}` : done);
const some = (names) => `${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;
const tell = (line) => process.stderr.write(`${printableLine(line)}\n`);
const personal = skillLocations();
// A project whose research-first is gone is unbound, so a plain install does not write it there again.
const again = (target) => (path.basename(target) === 'research-first' && !personal.includes(target) ? 'run install again with --into that project' : 'run install again');
const sayKept = () => {
  if (!result.kept) return;
  const { dir, files } = result.kept;
  tell(`${did('copy', 'copied')} ${files.length} file(s) changed since the kit wrote them to ${dir}, and ${did('replace', 'replaced')} them: ${files.join(', ')}`);
};
const sayTakenOut = () => {
  for (const dir of new Set(result.takenOut.map((target) => path.dirname(target)))) {
    process.stdout.write(`${did('take', 'took')} ${result.takenOut.filter((target) => path.dirname(target) === dir).length} skill(s) of the set out of ${dir}\n`);
  }
};
const sayLeft = () => {
  for (const target of result.skillConflicts) {
    const unwanted = result.skillSetOff && path.basename(target) !== 'research-first';
    tell(`${did('leave', 'left')} ${target} as it is: a skill of the same name that is not the kit's, or the kit's copy edited since it was deployed. ${
      unwanted ? 'Remove it yourself if you do not want it.' : `Rename or remove it, then ${again(target)}, to get the kit's.`}`);
  }
  for (const { dir, files } of result.left) {
    tell(`${did('leave', 'left')} ${files.length} file(s) in ${dir} as they are: the kit did not write them, or they were changed since: ${some(files)}`);
  }
  for (const { dir, names } of result.newer) {
    tell(`${did('leave', 'left')} ${some(names)} in ${dir} as they are: a newer kit wrote them, as the record there says. Update the kit on this machine; or remove them, then ${again(path.join(dir, names[0]))}, to get this kit's.`);
  }
  for (const { dir, names } of result.linked) {
    tell(`${did('leave', 'left')} ${some(names)} in ${dir} as they are: an install writes and removes nothing through a link, nor in a kit's own folder. Remove the link to be without them; to get the kit's copy, ${again(path.join(dir, names[0]))} after that.`);
  }
};
// A project is named by its research-first, or by its folder of skills where that one was left. A record that is new there is said: a commit of
// what git tracks leaves it out, and another machine's install then takes skills nobody edited for edited ones. And when: the commit gate
// refused that commit in a project in phase 1 (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 10; ADR-0048).
const ONCE_IT_PASSES = "in a research project once its gate passes: until then the commit gate takes only research/ and the scaffold's files";
const project = (at, set = 0) => {
  const skills = path.basename(at) === 'research-first' ? (set ? ` (+ ${set} set skills beside it)` : '') : ` (${set || 'its'} set skills; research-first was left)`;
  return `${at}${skills}${result.newRecords.includes(at) ? `; commit its new ${RECORD} with the skills, ${ONCE_IT_PASSES}` : ''}\n`;
};

if (result.dryRun) {
  process.stdout.write(`would deploy ${result.from}\n           -> ${result.to}\nwould prune: ${result.prune.join(', ') || '(nothing)'}\n`);
  sayKept();
  sayTakenOut();
  sayLeft();
  if (result.bound) process.stdout.write(`would bind into project -> ${project(result.bound, result.boundSet.length)}`);
  for (const at of result.refresh) process.stdout.write(`would refresh bound project -> ${project(at)}`);
  for (const dir of result.dropped) process.stdout.write(`would drop ${dir} from the bound projects: ${UNBOUND}\n`);
  for (const s of result.skipped) process.stderr.write(`would skip bound project ${s.dir}: ${s.why} - ${KEPT}\n`);
  for (const f of result.failed) process.stderr.write(`could not refresh bound project ${f.dir}: ${f.why} - it stays bound${finish}\n`);
  process.exit(0);
}

process.stdout.write(result.files ? `deployed ${result.files} files -> ${result.to}\n` : `the kit is in its home already, and this install runs from there: ${result.to}\n`);
if (result.pruned.length) process.stdout.write(`pruned ${result.pruned.length} file(s) the kit wrote and ships no more: ${result.pruned.join(', ')}\n`);
sayKept();
const setNames = new Set(result.skillSet);
for (const location of result.skills.filter((l) => !setNames.has(path.basename(l)))) process.stdout.write(`skill -> ${location}\n`);
const perRoot = new Map();
for (const l of result.skills.filter((s) => setNames.has(path.basename(s)))) perRoot.set(path.dirname(l), (perRoot.get(path.dirname(l)) ?? 0) + 1);
for (const [root, n] of perRoot) process.stdout.write(`skill set (${n} of ${result.skillSet.length}) -> ${root}\n`);
sayTakenOut();
if (result.skillSetOff) process.stdout.write('skill set: off, as install.mjs --skill-set off said; --skill-set on installs it\n');
sayLeft();
if (result.bound) process.stdout.write(`bound into project -> ${project(result.bound, result.boundSet.length)}`);
// Every project bound earlier is refreshed too (ADR-0006, #328); one unbound by hand is forgotten,
// one that cannot be seen or written is kept, and each is said.
for (const at of result.refreshed) process.stdout.write(`refreshed bound project -> ${project(at)}`);
for (const dir of result.dropped) process.stdout.write(`dropped ${dir} from the bound projects: ${UNBOUND}\n`);
for (const s of result.skipped) process.stderr.write(`skipped bound project ${s.dir}: ${s.why} - ${KEPT}\n`);
for (const f of result.failed) process.stderr.write(`could not refresh bound project ${f.dir}: ${f.why} - it stays bound${finish || ', and the next install tries again'}\n`);

// The next steps name the copy just installed, never the download this ran from: the operator
// may delete that as soon as this returns (found 2026-09-27).
const installed = (script, args = '') => spellCommand(path.join(result.to, 'bin', script), args);

// A machine set to fail closed by an older kit has no mark yet, which is all this kit's commit hook reads (ADR-0312).
if (posture().exitCode === 1) {
  try { markFailClosed(true); } catch (err) {
    process.stderr.write(`the commit hook will not block a commit the gate cannot judge: ${printableLine(writeFailure(err) || err.message)} - run ${installed('install-hooks.mjs', '--fail-closed')}\n`);
    process.exitCode = 1;
  }
}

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

// An upgrade over the rename that skipped its steps lost the role, the posture and the edit gate's mode without a word (F-24).
const old = oldNameConfig();
if (old) {
  process.stdout.write(`
${old} is this kit's configuration under its old name. Nothing reads it, so this machine
runs on the defaults. Rename it to ${path.basename(configPath())}; the steps under "the kit is renamed Fetchproof" in the
repository's CHANGELOG.md say what else to move.
`);
}
