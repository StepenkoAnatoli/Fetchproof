#!/usr/bin/env node
// bin/audit.mjs - render, list, resolve, and bundle audits.
//
// It PRINTS what lib/audit.mjs returns. It used to walk the raw index itself with a
// second sort, which made the reader below it dead code and the ordering unsettleable.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, PATHS, kitCommand, writeFailure, exitAfterFlush, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { writeAudit, listVersions, resolveVersion, zipAudit, readAuditFile, manifestRefusal } from '../lib/audit.mjs';
import { heading, printableLines, printableLine, printsAsTyped, printsInCommand } from '../lib/render.mjs';
import { isGatedOrRefuse } from '../lib/gate.mjs';
import { GATE_MARKERS } from '../lib/scaffold.mjs';
const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['force', 'help', 'list', 'show', 'topic', 'version', 'zip']);
checkFlagValues(flags, { topic: 'value', show: 'value', version: 'value' });
// A flag that only means something beside another is refused alone: `audit --version v9`
// rendered a new audit and never mentioned v9, and --topic without --zip was dropped the
// same way (found 2026-09-27).
if (flags.version !== undefined && flags.show === undefined) {
  process.stderr.write('--version only works with --show <topic>: audit --show <topic> --version <v>\n');
  process.exit(2);
}
if (flags.topic !== undefined && !flags.zip) {
  process.stderr.write('--topic only works with --zip: audit --zip --topic <topic>\n');
  process.exit(2);
}
const root = process.cwd();
// What this command reads from research/audits/ - an audit's text, the manifest's topics, slugs and file names -
// travels with the corpus and holds a page's text and a request's words: it is printed escaped, so a page's ESC
// sequence, U+2028 or U+0085 prints as an escape, not as a terminal's command or a line of its making, and the
// contract's joiners print as typed (found while fixing the re-review of 2fe548f, C15-F2; ADR-0218, amended). An
// audit `--show` prints is a document, its line ends kept (`printableLines`); every other line prints one field or a
// sentence naming them - a topic, a slug, a version, a date, the bundle's name, a refusal - and a line feed or a
// carriage return in one is escaped too (`printableLine`): `--list` printed a topic holding them as lines beginning
// PASS, and `--zip` printed the bundle's name raw (the re-review of 90d6b4e, C41-F2).
const shown = printableLine;
const shownFile = printableLines;

if (flags.help) {
  process.stdout.write(`audit - the immutable, pasteable snapshot of one research pass.

  node fetchproof/bin/audit.mjs [options]

  (no flags)            render a new version if the corpus changed
  --list                list the topics and versions the manifest holds
  --show <topic>        print one topic's latest audit
  --version <v>         with --show, print that version
  --zip [--topic <s>]   bundle a topic's latest audits into one .zip attachment
  --force               render even when unchanged: the version keeps its date and its files

An audit renders only when the gate passes: a snapshot of an unproven corpus is a
snapshot of a claim nobody checked.
`);
  process.exit(0);
}

// Every branch below reads research/, and --list said "no audits yet" over a research/ it could not
// look at: a gate marker it cannot look at is a refusal, naming the folder and the error (ADR-0235).
const gated = isGatedOrRefuse('audit', root, { done: 'Nothing was read or written.' });

if (flags.zip) {
  // --zip refuses these rather than ignoring them: they promise a regenerate or a
  // question, and packaging does neither.
  for (const flag of ['force', 'list', 'show']) {
    if (flags[flag]) {
      process.stderr.write(`--zip cannot be combined with --${flag}: packaging neither regenerates nor asks\n`);
      process.exit(2);
    }
  }
  let result;
  try {
    result = zipAudit(root, { topic: typeof flags.topic === 'string' ? flags.topic : '' });
  } catch (err) {
    const why = writeFailure(err, root);
    if (!why) throw err;
    process.stderr.write(`${shown(why)}\n`);
    process.exit(2);
  }
  if (!result.ok) {
    process.stderr.write(`${shown(result.reason)}\n`);
    if (result.known?.length) process.stderr.write(`known topics: ${shown(result.known.join(', '))}\n`);
    if (result.fix) process.stderr.write(`${shown(result.fix)}\n`);
    process.exit(result.exit);
  }
  process.stdout.write(`${shown(result.file)}  (${result.count} file(s), ${result.bytes} bytes)\n`);
  process.exit(0);
}

// A manifest that is there and cannot be read is not "no audits yet" (F-122); --zip judged it above.
const unread = flags.list || typeof flags.show === 'string' ? manifestRefusal(root) : null;
if (unread) {
  process.stderr.write(`${shown(unread.reason)}\n${unread.fix ? `${shown(unread.fix)}\n` : ''}`);
  process.exit(unread.exit);
}

if (flags.list) {
  const { topics } = listVersions(root);
  if (!topics.length) { process.stdout.write('no audits yet\n'); process.exit(0); }
  for (const topic of topics) {
    process.stdout.write(`${shown(`${topic.slug}  latest v${topic.latest}  [${topic.versions.map((v) => `v${v}`).join(' ')}]  ${topic.topic}`)}\n`);
  }
  await exitAfterFlush(0);
}

if (typeof flags.show === 'string') {
  const { known } = listVersions(root);
  const slug = known.includes(flags.show) ? flags.show : known.find((k) => k.startsWith(flags.show));
  if (!slug) {
    process.stderr.write(`no audits for "${flags.show}". Known topics: ${shown(known.join(', ')) || '(none)'}\n`);
    process.exit(1);
  }
  const held = resolveVersion(root, slug, typeof flags.version === 'string' ? flags.version : null);
  if (!held) { process.stderr.write(`no such version for "${shown(slug)}"\n`); process.exit(1); }
  if (!held.main) { process.stderr.write(`the manifest records no audit file for "${shown(slug)}" v${shown(held.version)}\n`); process.exit(1); }
  const read = readAuditFile(root, held.main);
  // A link at the audit, or on its path, is named with its own step on a line of its own, as --zip prints it
  // (`readAuditFile`'s `fix`, ADR-0270), not with a repair of the manifest (the phase-2 review of the locks, round 8,
  // 2026-11-15, F8).
  const step = read.fix ? `\n${shown(read.fix)}` : read.outside ? `. Repair ${PATHS.audits}/index.json` : '';
  if (read.text === null) { process.stderr.write(`${shown(read.reason)}${read.outside ? ' - refusing to show it' : ''}${step}\n`); process.exit(1); }
  process.stdout.write(shownFile(read.text));
  await exitAfterFlush(0);
}

// Outside a research project there is no corpus to snapshot, and the render path would
// quote a preflight verdict that says the gate FAILS - a verdict for a folder with nothing
// to judge, where gate.mjs and preflight.mjs both say "not gated" and exit 0
// (found 2026-09-30, break-test). A writer refuses instead, in the words the other
// writers use.
if (!gated) {
  process.stderr.write(`audit: ${root} is not a research project - it holds none of ${GATE_MARKERS.join(', ')}. Nothing was written.\n`
    + `Run this from the project folder, or make one: ${kitCommand('new-project.mjs', '<dir> --topic "<topic>"')}\n`);
  process.exit(2);
}

// Read BEFORE the write, so the note below can tell a continuation of a chain from a new
// one. The slug comes from the map's topic line - the line phase 0 asks the operator to own -
// so refining a topic starts a chain of its own, and that used to happen in silence: the run
// printed `v0.1` and the next `audit.mjs --zip` refused with "several topics hold audits and
// none was named", which is the exact command the line below it had just recommended
// (found 2026-09-30, break-test).
const held = listVersions(root).known;

let result;
try {
  result = writeAudit(root, { force: Boolean(flags.force) });
} catch (err) {
  // The kit's own refusals - a manifest or an audit another program will not let the render read, a held lock - are
  // its message and exit 2, with nothing written (ADR-0252): re-thrown, they printed a stack under exit 1.
  if (NAMED_RUN_REFUSALS.has(err?.code)) {
    // The working folder as it is, as research.mjs prints a refusal (ADR-0218, decision 5, amended 2026-11-13).
    process.stderr.write(`audit: ${printableLine(err.message, { asGiven: printsAsTyped(root) ? [root] : [] })}\n`);
    process.exit(2);
  }
  const why = writeFailure(err, root);
  if (!why) throw err;
  process.stderr.write(`${shown(why)}\n`);
  process.exit(2);
}
// A name the manifest made that would leave research/audits, or a link there, is refused before anything is written,
// as `--zip` refuses one (ADR-0250) - and so is an audit already at its name holding other bytes, `IMMUTABLE_AUDIT`,
// which reached this command as a stack (ADR-0250, amended).
if (result.refused) {
  process.stderr.write(`${shown(result.reason)}\n${shown(result.fix)}\n`);
  process.exit(1);
}
if (!result.written) {
  process.stdout.write(`${shown(result.reason)}\n`);
  process.exit(result.verdict && !result.verdict.pass ? 1 : 0);
}

const version = shown(result.version);
process.stdout.write(`${heading(`audit v${version}`)}\n`);
process.stdout.write(`${shown(result.main)}\n`);
for (const file of result.subtopics) process.stdout.write(`${shown(file)}\n`);
if (result.continued) {
  process.stdout.write(`\ncontinuing ${shown(result.continued.as)} as v${version}: the slug spelling changed, the topic did not\n`
    + `  (it would be ${shown(result.continued.from)} today; audits keep the name they were first written under)\n`);
}
const others = held.filter((slug) => slug !== result.slug);
if (!held.includes(result.slug) && others.length) {
  process.stdout.write(`\nThis started a NEW topic, \`${shown(result.slug)}\` - the map's topic line decides the\n`
    + `slug, and it does not match the one audits are already held under: ${shown(others.join(', '))}.\n`
    + 'Audits are never rewritten, so both chains stay; `audit.mjs --list` shows them, and\n'
    + '`--zip` needs to be told which one.\n');
}
// The slug is a name the render wrote under, so it is spelled in the family's alphabet - lower-case letters, digits,
// hyphens and dots - and the command below runs nothing else when pasted (`auditTarget`'s 'alphabet'): a clone's continued
// key `x$(whoami)` was printed here as it was (the peer's re-review of 5e8af0b, 2026-11-13, C64-F6). It is named in the
// command only where every shell reads it as written (`printsInCommand`, ADR-0273): a key of that alphabet may begin with
// a hyphen, and `--topic --x` gives --topic no value; such a key, or an empty one, is named in words.
const unnamed = others.length > 0 && !printsInCommand(result.slug);
const topicFlag = !others.length ? '' : unnamed ? ' --topic <key>' : ` --topic ${shown(result.slug)}`;
process.stdout.write(`\nOne attachment instead of ${result.subtopics.length + 1} pastes:\n  ${kitCommand('audit.mjs', `--zip${topicFlag}`)}\n`
  + `${unnamed ? `  <key> being this topic's key as --list shows it, "${shown(result.slug)}": no command names it, as a shell or the kit's flags would read it otherwise\n` : ''}`);
