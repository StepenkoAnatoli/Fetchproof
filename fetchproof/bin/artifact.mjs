#!/usr/bin/env node
// bin/artifact.mjs - create a portable artifact, or judge one.
//
// EXIT CODES ARE THE INTERFACE. A script reads them; a human reads the table.
//
//   0  the package is valid          (validate) / written and re-validated (create)
//   1  the package is invalid
//   2  incomplete, or a format major this build does not implement
//   3  validation was blocked and reached no verdict
//
// 0 DOES NOT MEAN "YOU MAY BUILD". It means the package is internally consistent. The
// permission question has its own field, printed on its own line and present in --json as
// `buildAuthorized`. Conflating them is the mistake this whole format exists to prevent,
// so the CLI refuses to imply otherwise: a valid collected corpus exits 0 and says
// "building is NOT authorized" in the same breath.

import '../lib/require-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, canonicalJson, checkFlagValues, repeatedFlags, exitAfterFlush, writeFailure, isInside, leadsOut, leadsOutRefusal, exists, isDirectory, listFiles } from '../lib/core.mjs';
import { requireRuntime } from '../lib/runtime.mjs';
import { validateArtifact } from '../lib/artifact-validator.mjs';
import { writeArtifact, writePartial, packedFolder, packageName, checkClientRef, GITHUB_API_VERSION } from '../lib/artifact.mjs';
import { heldKeys } from '../lib/machine.mjs';
import { evidenceAt } from '../lib/corpus.mjs';
import { printable, printableLine, printableJson, printsAsTyped, renderProblems } from '../lib/render.mjs';
import { whatRemains, noteLines } from '../lib/artifact-state.mjs';

const HELP = `artifact - the portable Fetchproof package.

  node fetchproof/bin/artifact.mjs validate --file <package.zip> [options]
  node fetchproof/bin/artifact.mjs create   --root <project> [options]
  node fetchproof/bin/artifact.mjs partial  --root <project> --output <folder>

validate
  --file <zip>              the package to judge          (required)
  --expect-client-ref <id>  refuse a package from a different job
  --json                    machine-readable result
  --quiet                   print only the verdict line

create
  --root <dir>              the project to package        (default .)
  --output <zip>            where to write it             (default a derived name)
  --client-ref <id>         optional caller correlation, [A-Za-z0-9][A-Za-z0-9._-]{0,63}
  --repository <owner/repo> required
  --ref <branch>            required
  --commit <sha40>          required
  --workflow <file.yml>     required
  --run-id <n>              the workflow_run_id the dispatch returned   (required)
  --run-attempt <n>         default 1
  --run-url <url>           default derived from repository and run id
  --html-url <url>          default derived from repository and run id
  --api-version <date>      default ${GITHUB_API_VERSION}

partial                     keep what a stopped run had collected: the files a package would
                            hold of the project, but any a package fails for. It is no
                            package, and nothing judges it. Exits 1 if no page was captured.
  --root <dir>              the project                   (default .)
  --output <dir>            a folder that is new or empty (required)

There is no --build-authorized. Authorization is DERIVED from the project's own gate and
review state; a caller supplies identity, never permission.

Exit: 0 valid, 1 invalid, 2 incomplete/unsupported, 3 blocked.
A 0 does not authorize building - read buildAuthorized.
`;

const { flags, positional } = parseFlags(process.argv.slice(2));
const command = positional[0] ?? '';

requireRuntime({ node: true });

const EXIT = Object.freeze({ PASS: 0, FAIL: 1, INCOMPLETE: 2, BLOCKED: 3 });

/**
 * Every flag each command understands. An unknown one is REFUSED, not ignored.
 *
 * `parseFlags` collects whatever it is given, so an unrecognised flag would otherwise sit
 * in the object and be silently skipped. For most typos that is merely unhelpful. For an
 * authorization-shaped flag it is actively misleading: an integrator who writes
 * `--build-authorized true`, sees exit 0 and gets a package back has every reason to
 * believe the option was understood and honoured. It was not, and the package is
 * unauthorized - but they learn that from a field they had no reason to re-read.
 *
 * Refusing costs one line and removes the wrong belief at the moment it forms.
 */
const KNOWN_FLAGS = Object.freeze({
  validate: ['file', 'expect-client-ref', 'json', 'quiet', 'help'],
  create: [
    'root', 'output', 'client-ref', 'repository', 'ref', 'commit', 'workflow',
    'run-id', 'run-attempt', 'run-url', 'html-url', 'api-version', 'help',
  ],
  partial: ['root', 'output', 'help'],
});

/**
 * Flags that do not exist and must never exist. Named individually so the refusal can say
 * WHY rather than only that the spelling is wrong - "unknown option" invites a reader to
 * hunt for the correct spelling of a thing that has no correct spelling.
 */
const REFUSED_FOREVER = Object.freeze([
  'build-authorized', 'buildauthorized', 'authorize', 'authorized',
  'state', 'kind', 'gate-verdict', 'verdict', 'approved', 'force-approve',
]);

// Help before any subcommand is chosen. With no subcommand, a flag no command knows is
// named first: printing only the help left the reader to spot the typo themselves.
if (flags.help || !command) {
  if (!command) {
    const known = new Set(['help', ...Object.values(KNOWN_FLAGS).flat()]);
    for (const flag of Object.keys(flags).filter((f) => !known.has(f))) process.stderr.write(`unknown option --${flag}\n`);
  }
  process.stdout.write(HELP);
  await exitAfterFlush(flags.help ? 0 : 2);
}

async function refuseUnknownFlags(name) {
  const known = new Set(KNOWN_FLAGS[name] ?? []);
  const unknown = Object.keys(flags).filter((flag) => !known.has(flag));
  // A flag given twice is refused too (#286): parseFlags collects the repeat into an array,
  // and `create --ref a --ref b` wrote a manifest whose ref was "a,b" - and it validated PASS.
  const repeated = repeatedFlags(flags);
  for (const problem of repeated) process.stderr.write(`${problem}\n`);
  if (!unknown.length) {
    if (repeated.length) await exitAfterFlush(EXIT.BLOCKED);
    return;
  }

  for (const flag of unknown) {
    process.stderr.write(`unknown option --${flag}\n`);
    if (REFUSED_FOREVER.includes(flag.toLowerCase())) {
      process.stderr.write('Authorization is derived from the project and cannot be supplied.\n');
    }
  }
  process.stdout.write(HELP);
  await exitAfterFlush(EXIT.BLOCKED);
}

function printNotes(warnings) {
  const notes = noteLines(warnings);
  if (notes.length) process.stdout.write(`\n${notes.map((line) => printable(line)).join('\n')}\n`);
}

function printResult(result, { json = false, quiet = false } = {}) {
  if (json) {
    // Canonical, so two runs over the same package produce byte-identical output and a
    // consumer can diff or hash it. A package's text in it - a problem quoting a name or a
    // key - is written with each character `printable` escapes as JSON's own escape: the value
    // parsed is the package's, and a terminal or log the JSON passes through meets no line
    // separator, control or hidden character the package wrote (ADR-0218).
    process.stdout.write(`${printableJson(canonicalJson(result))}\n`);
    return;
  }
  const line = `${printable(result.status)}  build ${result.buildAuthorized ? 'AUTHORIZED' : 'NOT authorized'}  state=${printable(result.state ?? '(unknown)')}`;
  if (!quiet) {
    process.stdout.write(`\npackage  ${printable(result.packageId ?? '(unreadable)')}\n`);
    if (result.clientRef) process.stdout.write(`client   ${printable(result.clientRef)}\n`);
    if (result.workflowRunId) process.stdout.write(`run      ${printable(result.workflowRunId)}\n`);
    if (result.errors.length) process.stdout.write(`\n${renderProblems(result.errors)}\n`);
    if (result.status === 'PASS' && !result.buildAuthorized) {
      // By the package's state, in collect-remote's and the MCP server's words (`whatRemains`; ADR-0243):
      // a package whose collection stopped was called a collected corpus here, where they and its own
      // README-FIRST say it holds no usable corpus (the phase-2 review of the remote route, 2026-11-10, F7).
      const what = result.state === 'COLLECTION_FAILED' ? 'It holds no usable corpus.' : 'A collected corpus is evidence, not an approved brief.';
      process.stdout.write(`\nThis package is VALID and does NOT authorize building.\n${what} ${whatRemains(result.state)}\n`);
    }
    // The warnings printed here (`noteLines`; ADR-0221, ADR-0301): that the package's verdict is its
    // producer's, which a reader of this text could not otherwise tell (independent audit 2026-11-04,
    // FP-085 (H-3)), and that a page it holds prints text shaped like a credential.
    printNotes(result.warnings);
    // A consumer can read PASS as authenticity, and it is integrity: an EVIDENCE.md rewritten with
    // a manifest rewritten to match validates PASS (independent audit 2026-11-04, FP-084).
    if (result.status === 'PASS') {
      process.stdout.write('\nThe manifest is self-attested: PASS shows that nothing in this package changed after it was\n'
        + 'written, not who wrote it or from what. Check it against the source commit it names.\n');
    }
  }
  process.stdout.write(`\n${line}\n`);
}

// A flag given no value is refused by name before anything is read or written (found
// 2026-10-11, #280): parseFlags reads a bare flag as `true`, and the "needs" checks below
// only ask whether a flag is PRESENT. A bare --ref went into the manifest as "true", a bare
// --run-id as Number(true) = 1, a bare --output wrote a package named "true" - and it
// re-validated PASS, so nothing downstream could tell invented provenance from real.
const VALUE_FLAGS = Object.freeze({
  validate: { file: {}, 'expect-client-ref': {} },
  create: {
    root: {}, output: {}, 'client-ref': {}, repository: {}, ref: {}, commit: {}, workflow: {},
    'run-id': { int: true, min: 1 }, 'run-attempt': { int: true, min: 1 },
    'run-url': {}, 'html-url': {}, 'api-version': {},
  },
  partial: { root: {}, output: {} },
});

if (command === 'validate') {
  await refuseUnknownFlags('validate');
  checkFlagValues(flags, VALUE_FLAGS.validate, { exit: EXIT.BLOCKED });
  if (!flags.file) { process.stderr.write('validate needs --file <package.zip>\n\n'); process.stdout.write(HELP); await exitAfterFlush(EXIT.BLOCKED); }
  const result = validateArtifact({
    file: String(flags.file),
    expectedClientRef: flags['expect-client-ref'] === undefined ? null : String(flags['expect-client-ref']),
    heldKeys: heldKeys(),
  });
  printResult(result, { json: Boolean(flags.json), quiet: Boolean(flags.quiet) });
  await exitAfterFlush(EXIT[result.status] ?? EXIT.BLOCKED);
}

if (command === 'create') {
  await refuseUnknownFlags('create');
  checkFlagValues(flags, VALUE_FLAGS.create, { exit: EXIT.BLOCKED });
  const required = ['repository', 'ref', 'commit', 'workflow', 'run-id'];
  const missing = required.filter((name) => flags[name] === undefined);
  if (missing.length) {
    process.stderr.write(`create needs ${missing.map((m) => `--${m}`).join(', ')}\n\n`);
    process.stdout.write(HELP);
    await exitAfterFlush(EXIT.BLOCKED);
  }
  const refCheck = checkClientRef(flags['client-ref'] === undefined ? null : String(flags['client-ref']));
  if (!refCheck.ok) { process.stderr.write(`${refCheck.detail}\n`); await exitAfterFlush(EXIT.BLOCKED); }

  const runId = Number(flags['run-id']);
  const root = path.resolve(String(flags.root ?? '.'));
  const output = String(flags.output ?? packageName({ clientRef: refCheck.value, workflowRunId: runId }));
  // Over the ledger it is about to package, a cited capture or anything in research/raw/ is
  // refused before the package is built (#330): the collect workflow spells --output out. The
  // refusal names the --output path as the operator typed it, as `wrote` does (ADR-0218, decision
  // 5), and the evidence rows' IDs it quotes through printableLine (`quote`; ADR-0218, amended
  // 2026-11-13).
  const refusal = evidenceAt(root, path.resolve(output), { quote: printableLine });
  if (refusal) { process.stderr.write(`artifact create: refused - ${refusal}\n`); await exitAfterFlush(EXIT.BLOCKED); }
  // A package named inside the project is a file of the project, judged by the kit's one rule before it is built
  // (`leadsOut`, ADR-0270): a link at its name, or on the way to it, was written through to the file it named outside the
  // project (the phase-2 review of the locks, round 8, 2026-11-15: the class of the two writers it found outside its task).
  // One named outside the project is the operator's, written where it is.
  const linked = isInside(root, path.resolve(output)) ? leadsOut(root, path.resolve(output)) : null;
  if (linked) { process.stderr.write(`artifact create: refused - ${leadsOutRefusal(root, path.resolve(output), linked).message}\n`); await exitAfterFlush(EXIT.BLOCKED); }
  const packed = packedFolder(root, output);
  if (packed) {
    process.stderr.write(`artifact create: refused - ${output} is in the project's ${packed}/, which a package holds whole, so the next package would hold this one. Name a path outside research/ and docs/.\n`);
    await exitAfterFlush(EXIT.BLOCKED);
  }

  let written;
  try {
    written = writeArtifact(output, {
      root,
      clientRef: refCheck.value,
      repository: String(flags.repository),
      ref: String(flags.ref),
      commit: String(flags.commit),
      workflow: String(flags.workflow),
      workflowRunId: runId,
      runAttempt: flags['run-attempt'] === undefined ? 1 : Number(flags['run-attempt']),
      runUrl: flags['run-url'] === undefined ? null : String(flags['run-url']),
      htmlUrl: flags['html-url'] === undefined ? null : String(flags['html-url']),
      apiVersion: String(flags['api-version'] ?? GITHUB_API_VERSION),
      heldKeys: heldKeys(),
    });
  } catch (err) {
    // A write the environment refused is named as the other writers name one (`writeFailure`): Node's words named the
    // scratch file writeBytes had already removed, and not the cause - for a name over 255 characters on Windows, the
    // length (the phase-2 review of the tests and harness, round 2, 2026-11-13, finding 7; ADR-0267). The operator's
    // path in it prints as typed where it can (ADR-0218, amended 2026-11-13); any other error, by its message, escaped.
    // Only an error a write raised is asked: writeBytes gives its target to its own refusals and to every error of the
    // scratch file and the rename it rethrows, and the folder it makes fails a mkdir. The packaging before the write
    // reads the whole project and refuses with codes of its own, one of them OUTSIDE_PROJECT, which writeFailure knows
    // as a write's: a link out of the project lost its name and its remedy to "could not write a file", and a file the
    // kit could not read was named one it could not write (round 3, 2026-11-14, finding 4; ADR-0267, amended 2026-11-14).
    const refused = (err?.target !== undefined || err?.syscall === 'mkdir') ? writeFailure(err) : null;
    const said = refused === null ? printableLine(err.message) : (printsAsTyped(refused) ? refused : printableLine(refused));
    process.stderr.write(`could not package ${root}: ${said}\n`);
    await exitAfterFlush(EXIT.BLOCKED);
  }

  const size = fs.statSync(written.file).size;
  process.stdout.write(`wrote ${written.file} (${size} bytes, ${written.manifest.files.length} declared files)\n`);
  process.stdout.write(`state ${written.manifest.state}, gate ${written.manifest.gate.verdict}, build ${written.manifest.buildAuthorized ? 'AUTHORIZED' : 'NOT authorized'}\n`);

  // The producer's only claim of correctness, and it is made by the consumer's code.
  if (written.validation.status !== 'PASS') {
    process.stderr.write(`\nthe package this run just wrote does NOT validate:\n${renderProblems(written.validation.errors)}\n`);
    await exitAfterFlush(EXIT[written.validation.status] ?? EXIT.BLOCKED);
  }
  process.stdout.write('re-validated after writing: PASS\n');
  printNotes(written.validation.warnings);
  await exitAfterFlush(EXIT.PASS);
}

if (command === 'partial') {
  await refuseUnknownFlags('partial');
  checkFlagValues(flags, VALUE_FLAGS.partial, { exit: EXIT.BLOCKED });
  if (!flags.output) { process.stderr.write('partial needs --output <folder>\n\n'); process.stdout.write(HELP); await exitAfterFlush(EXIT.BLOCKED); }
  const root = path.resolve(String(flags.root ?? '.'));
  const output = path.resolve(String(flags.output));
  if (exists(output) && !(isDirectory(output) && listFiles(output).length === 0)) {
    process.stderr.write(`artifact partial: refused - ${output} is there and is not an empty folder. Name a new one.\n`);
    await exitAfterFlush(EXIT.BLOCKED);
  }
  // As `create` judges its file: one inside the project that a link leads out of it is refused, one outside is the operator's.
  const linked = isInside(root, output) ? leadsOut(root, output) : null;
  if (linked) { process.stderr.write(`artifact partial: refused - ${leadsOutRefusal(root, output, linked).message}\n`); await exitAfterFlush(EXIT.BLOCKED); }
  if (packedFolder(root, path.join(output, 'project'))) {
    process.stderr.write(`artifact partial: refused - ${output} is in a folder of the project a package holds whole. Name a path outside research/ and docs/.\n`);
    await exitAfterFlush(EXIT.BLOCKED);
  }
  let result;
  try { result = writePartial(output, { root, heldKeys: heldKeys() }); } catch (err) {
    process.stderr.write(`could not keep what ${root} holds: ${printableLine(err.message)}\n`);
    await exitAfterFlush(EXIT.BLOCKED);
  }
  for (const why of result.left) process.stdout.write(`left out: ${printableLine(why)}\n`);
  if (!result.kept.length) {
    process.stdout.write('no page was captured, so there is nothing to keep\n');
    await exitAfterFlush(EXIT.FAIL);
  }
  process.stdout.write(`wrote ${result.kept.length} files to ${output}: what the run had collected, and no package - nothing has judged it\n`);
  await exitAfterFlush(EXIT.PASS);
}

process.stderr.write(`unknown command ${JSON.stringify(command)}\n\n`);
process.stdout.write(HELP);
await exitAfterFlush(EXIT.BLOCKED);
