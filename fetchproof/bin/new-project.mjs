#!/usr/bin/env node
// bin/new-project.mjs - scaffold the canonical project shape (ADR-0001).
//
// Structure is always repaired; content is never clobbered without --force, because
// evidence is irreplaceable.

import '../lib/require-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, kitCommand, refuseUnknownFlags, checkFlagValues, writeFailure, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { scaffoldProject, LAYOUT, GATE_MARKERS, validateProject, UNTITLED_TOPIC, kitSpelling } from '../lib/scaffold.mjs';
import { resolveTopic, keyInTopic } from '../lib/decompose.mjs';
import { escapeLine, unescapeMarkdown } from '../lib/corpus.mjs';
import { KIT_HOME } from '../lib/machine.mjs';
import { printableLine } from '../lib/render.mjs';

const { flags, positional } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help', 'topic', 'force', 'kit', 'layout'], { takes: 1 });
checkFlagValues(flags, { topic: { line: true }, kit: 'value' });

if (flags.help) {
  process.stdout.write(`new-project - write the canonical project shape into a directory.

  node fetchproof/bin/new-project.mjs [dir] --topic "<topic>" [--force]

  --layout   print the ${LAYOUT.length} entries of the canonical shape and exit
  --force    overwrite existing content (structure is always repaired anyway); each
             replaced file is kept as <file>.bak-<date>, your own .gitignore and
             .gitattributes keep every line, and a project whose ledger holds entries
             is refused
  --kit <p>  how the project should SPELL the kit's location. Default: where the kit
             stands at the standard place, '$HOME/.agents/fetchproof', which each reader's
             shell expands on its own machine; elsewhere its full path. Type a spelling
             with $HOME in single quotes, so your shell leaves it as it is.

The four gate markers: ${GATE_MARKERS.join(', ')}
`);
  process.exit(0);
}

if (flags.layout) {
  for (const entry of LAYOUT) {
    process.stdout.write(`${entry.gating ? 'gate ' : '     '}${entry.dir ? 'dir  ' : 'file '}${entry.path}\n`);
  }
  process.exit(0);
}

const dir = path.resolve(positional[0] ?? process.cwd());
// The topic goes into files that are committed: one that holds a key this machine holds is refused before anything is written, as a
// search with it is (Fable's review, 2026-12-24, F-62; ADR-0306, amended).
const held = keyInTopic('--topic', typeof flags.topic === 'string' ? flags.topic : '');
if (held) {
  process.stderr.write(`new-project: ${held.error}.\n`);
  process.exit(2);
}
// `--kit` exists because a scaffolded project can OUTLIVE THE MACHINE THAT MADE IT. The Actions collector scaffolds on a runner, and
// every corpus it returned carried `C:/Users/runneradmin/.agents/fetchproof` in its AGENTS.md - a path that existed on nothing but
// that runner, for the ten minutes it lived. Found by reading a real returned corpus, not by reasoning about the code. Not given, the
// kit is spelled as every machine reads it, where it stands at the standard place (`kitSpelling`).
//
// The topic of a contract already here. Without --force the scaffold keeps every existing
// file, so a different --topic is not applied - and it said only "wrote 0, kept 13", then a
// fresh project's next steps (found 2026-09-27).
const existingTopic = (() => {
  try { return (fs.readFileSync(path.join(dir, 'research', 'DISCOVERY.md'), 'utf8').match(/^# Discovery Contract - (.+)$/m)?.[1] ?? '').trim(); } catch { return ''; }
})();
let result;
try {
  result = scaffoldProject(dir, {
    topic: typeof flags.topic === 'string' ? flags.topic.trim() : UNTITLED_TOPIC,
    kit: typeof flags.kit === 'string' && flags.kit.trim() ? flags.kit.trim() : kitSpelling(KIT_HOME),
    force: Boolean(flags.force),
  });
} catch (err) {
  if (err.code === 'COLLECTED_CORPUS') {
    process.stderr.write(`new-project: ${err.message} Nothing was written.\n`);
    process.exit(2);
  }
  // A file the scaffold reads to decide a write - the ledger --force guards, a .gitignore it merges into, a file
  // --force replaces - that another program will not let it read is refused before anything is written: the kit's
  // own refusal, its message and exit 2 (ADR-0252).
  if (NAMED_RUN_REFUSALS.has(err?.code)) {
    process.stderr.write(`new-project: ${err.message} Nothing was scaffolded.\n`);
    process.exit(2);
  }
  const why = writeFailure(err);
  if (!why) throw err;
  process.stderr.write(`${why} The project may be partly scaffolded; fix that and run this again - files already written are kept.\n`);
  process.exit(2);
}

process.stdout.write(`scaffolded ${result.dir}\n  wrote   ${result.written.length}\n  kept    ${result.skipped.length}\n  repaired ${result.repaired.length}\n`);
// Named, not counted: "kept 1" hid that the kept file was the .gitignore that keeps .env out.
if (result.merged.length) process.stdout.write(`  merged  ${result.merged.join(', ')} - the kit's missing rules were appended to your own file\n`);
if (result.skipped.length && result.skipped.length <= 5) process.stdout.write(`  (kept as they were: ${result.skipped.join(', ')})\n`);
// Named: --force replaced these files' content, and the old content is beside each one.
if (result.backups.length) process.stdout.write(`  kept the replaced content as ${result.backups.join(', ')}\n`);

if (existingTopic && !flags.force) {
  // Named as GitHub shows the heading: the backslash the scaffold writes before a `<` is Markdown's (ADR-0207, amended).
  process.stdout.write(`  already a project about "${printableLine(unescapeMarkdown(existingTopic))}" - existing files were kept\n`);
  const asked = typeof flags.topic === 'string' ? flags.topic.trim() : '';
  // The heading holds the topic as the scaffold writes it into Markdown (`escapeLine`), or as given by a
  // scaffold from before it did: the same topic holding a `<` is not another one.
  if (asked && asked !== existingTopic && escapeLine(asked) !== existingTopic) {
    // --force is refused over a collected corpus (#301), so it is offered only where it would run.
    const collected = (() => {
      try { return fs.readFileSync(path.join(dir, 'research', 'raw', '.fetches.jsonl'), 'utf8').split(/\r?\n/).some((line) => line.trim()); } catch { return false; }
    })();
    process.stdout.write(`  --topic "${asked}" was not applied: a different topic is a different project (a new folder)`
      + `${collected ? '\n' : ',\n  or re-run with --force to overwrite this one\'s files\n'}`);
  }
}

const shape = validateProject(dir);
for (const finding of shape.findings) process.stdout.write(`  ${finding.severity}  ${finding.detail}\n`);

// The next steps name THIS kit by its full path, and the folder to run them from. They
// said "node fetchproof/bin/decompose.mjs", which exists only at the repository root -
// the one place a project must not be - so from a project folder the first command
// crashed with MODULE_NOT_FOUND (found 2026-09-27, following the README on a fresh machine).
// Not the --kit spelling: that is for a project that travels; this is for the person at
// this terminal, now.
// decompose takes the project's own topic (ADR-0056), so the command asks for one only
// while the project has none.
process.stdout.write(`
Next, from ${dir}:
  1. ${resolveTopic(dir).error ? kitCommand('decompose.mjs', '--topic "<what is being researched>"') : kitCommand('decompose.mjs')}   draft the map
  2. write research/DISCOVERY.md's Build intent, and its unknowns FROM that map
  3. write the queries and urls that close them into research/plan.json
  4. ${kitCommand('research.mjs')}   collect
  5. ${kitCommand('preflight.mjs')}   do not build until PASS
`);
process.exit(shape.ok ? 0 : 1);
