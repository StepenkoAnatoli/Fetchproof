#!/usr/bin/env node
// researcher-release - read-only R28–R32 artifact validation and schema conformance.
import '../lib/require-node.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { writeText, writeFailure } from '../lib/core.mjs';
import {
  DEFAULT_SCHEMA_DIR,
  listJsonFiles,
  parseJsonNoDuplicates,
  runSchemaConformance,
  validateRelease,
} from '../lib/release-validator.mjs';
import { validateFiBundle } from '../lib/fi-validator.mjs';

function usage() {
  return [
    'Usage:',
    '  node bin/researcher-release.mjs validate --root <record-root> --package R28|R29|R30|R31|R32|R33',
    '    --registry <artifact-registry.json> --roles <role-roster.json> --pointers <pointer-directory> [--schemas <dir>] [--ledger <ledger.qlog|ledger-dir>] [--genesis <genesis.json>] [--checkpoints <checkpoint-directory>] [--head <head.json>] [--keys <public-keys.json>] [--genesis-hash <sha256>] [--snapshot-max-age-ms <milliseconds>] [--json]',
    '  node bin/researcher-release.mjs conform --root <directory> --schema <schema.json> [--file <record.json>]... [--json]',
    '  node bin/researcher-release.mjs fi-validate --root <approved-root> --workbook <completed.xlsx> --records <sidecar-directory> --manifest <evidence-manifest.json> [--report <report.json>] [--json]',
  ].join('\n');
}

// The flags each subcommand reads, as its usage names them. Any other flag, a word no flag
// takes and a flag given twice (but --file) are usage errors (review of the 2026-10-19 sweep,
// F2): a typo such as `conform --fiel a.json` was stored and never read, so every file under
// the root was judged, and a repeated --schema or --root was replaced by the last, in silence.
const KNOWN_FLAGS = {
  validate: ['root', 'package', 'registry', 'roles', 'pointers', 'schemas', 'ledger', 'genesis', 'checkpoints',
    'head', 'keys', 'genesis-hash', 'snapshot-max-age-ms', 'json'],
  conform: ['root', 'schema', 'file', 'json'],
  'fi-validate': ['root', 'workbook', 'records', 'manifest', 'report', 'json'],
};

function argsAfterCommand(argv) {
  const command = argv[0];
  // An own member only: `constructor` or `toString` found Object.prototype's and threw on
  // `.includes`, a stack and exit 1 (review of the 2026-10-19 sweep's fixes, F4).
  const known = Object.hasOwn(KNOWN_FLAGS, command) ? KNOWN_FLAGS[command] : undefined;
  const result = { command, _: [] };
  const seen = new Set();
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { result._.push(arg); continue; }
    if (known && !known.includes(arg.slice(2))) {
      return { error: `unknown option ${arg} - ${command} takes ${known.map((flag) => `--${flag}`).join(' ')}` };
    }
    if (arg !== '--json' && (argv[i + 1] === undefined || argv[i + 1] === '' || argv[i + 1].startsWith('--'))) {
      return { error: `${arg} needs a value` };
    }
    if (known && arg !== '--file' && seen.has(arg)) return { error: `${arg} was given twice - give it once` };
    seen.add(arg);
    if (arg === '--json') result.json = true;
    else if (arg === '--file') { result.files ??= []; result.files.push(argv[++i]); }
    else result[arg.slice(2).replaceAll('-', '')] = argv[++i];
  }
  if (known && result._.length) {
    return { error: `${command} takes no arguments, and ${result._.map((word) => `"${word}"`).join(', ')} would not be read` };
  }
  return result;
}

function exitFor(status) {
  if (status === 'PASS') return 0;
  if (status === 'FAIL' || status === 'REOPEN') return 1;
  if (status === 'INCOMPLETE') return 2;
  if (status === 'BLOCKED') return 3;
  return 4;
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) { process.stdout.write(`${usage()}\n`); return 0; }
  const parsed = argsAfterCommand(argv);
  if (parsed.error) { console.error(`${parsed.error}\n${usage()}`); return 2; }
  let result;
  if (parsed.command === 'validate') {
    const snapshotMaxAgeMs = parsed.snapshotmaxagems === undefined ? undefined : Number(parsed.snapshotmaxagems);
    if (parsed.snapshotmaxagems !== undefined
      && (!parsed.snapshotmaxagems.trim() || !Number.isFinite(snapshotMaxAgeMs) || snapshotMaxAgeMs < 0)) {
      console.error(`--snapshot-max-age-ms must be a finite non-negative number\n${usage()}`);
      return 2;
    }
    if (!parsed.root || !parsed.package || !parsed.registry || !parsed.roles || !parsed.pointers) {
      console.error(usage());
      return 2;
    }
    let publicKeys = {};
    if (parsed.keys) {
      try { publicKeys = parseJsonNoDuplicates(fs.readFileSync(path.resolve(parsed.keys), 'utf8')); }
      catch (error) {
        result = { status: 'INCOMPLETE', errors: [{ code: 'LEDGER-KEYS-READ', message: error.message, path: parsed.keys, status: 'INCOMPLETE' }] };
      }
    }
    // The validator returns a verdict for any input, so a throw from it is a defect: it is
    // VALIDATE-ERROR, INCOMPLETE, exit 2, with a report, as in path-authority. Uncaught it
    // was a stack, exit 1 - FAIL's code - and nothing on stdout (review of the 2026-10-19 sweep).
    if (!result) {
      try {
        result = validateRelease({
          root: path.resolve(parsed.root),
          package: parsed.package,
          registryPath: path.resolve(parsed.registry),
          rolesPath: path.resolve(parsed.roles),
          pointersDir: path.resolve(parsed.pointers),
          schemaDir: parsed.schemas ? path.resolve(parsed.schemas) : DEFAULT_SCHEMA_DIR,
          ledgerPath: parsed.ledger ? path.resolve(parsed.ledger) : null,
          genesisPath: parsed.genesis ? path.resolve(parsed.genesis) : null,
          checkpointsDir: parsed.checkpoints ? path.resolve(parsed.checkpoints) : null,
          headPath: parsed.head ? path.resolve(parsed.head) : null,
          genesisHash: parsed.genesishash ?? '0'.repeat(64),
          publicKeys,
          snapshotMaxAgeMs,
        });
      } catch (error) {
        result = { status: 'INCOMPLETE', errors: [{ code: 'VALIDATE-ERROR', message: String(error?.message ?? error), path: parsed.root, status: 'INCOMPLETE' }] };
      }
    }
  } else if (parsed.command === 'conform') {
    if (!parsed.schema) { console.error(usage()); return 2; }
    const root = parsed.root ? path.resolve(parsed.root) : process.cwd();
    // A root that is missing or a file is a usage error, named (#342): a file crashed with an
    // ENOTDIR stack and exit 1, FAIL; a missing one was reported as holding no JSON files.
    const refuseRoot = (message) => ({ status: 'INCOMPLETE', files: [], errors: [{ code: 'INPUT-ROOT', message, path: parsed.root, status: 'INCOMPLETE' }] });
    let files = parsed.files?.length ? parsed.files.map((file) => path.resolve(file)) : null;
    if (!files && !fs.existsSync(root)) result = refuseRoot('root does not exist');
    else if (!files) {
      try { files = listJsonFiles(root); } catch (error) {
        if (error.code !== 'NOT-A-DIRECTORY') throw error;
        result = refuseRoot('root must name a directory, not a file');
      }
    }
    if (!result) result = runSchemaConformance({
      files,
      schemaPath: path.resolve(parsed.schema),
    });
  } else if (parsed.command === 'fi-validate') {
    // 2, like `validate` and `conform` above. It returned 4 until 2026-09-20, which meant
    // the SAME mistake - forgetting a required flag - reported a different code depending
    // on which subcommand you typed. 4 is this CLI's "unrecognised status" fallback, so a
    // caller branching on it was being told the validator produced something unknown,
    // when in fact it had never run.
    if (!parsed.root || !parsed.workbook || !parsed.records || !parsed.manifest) { console.error(usage()); return 2; }
    result = validateFiBundle({
      root: path.resolve(parsed.root),
      workbook: path.resolve(parsed.workbook),
      recordsDir: path.resolve(parsed.records),
      manifest: path.resolve(parsed.manifest),
    });
    if (parsed.report) {
      // A report the environment refuses is named and exits 2: uncaught it was a stack trace
      // and exit 1, which is this command's code for FAIL (found 2026-09-30).
      try { writeText(path.resolve(parsed.report), `${JSON.stringify(result, null, 2)}\n`); }   // whole or not at all (ADR-0079)
      catch (err) {
        const why = writeFailure(err);
        if (!why) throw err;
        console.error(why);
        return 2;
      }
    }
  } else {
    console.error(usage());
    return 2;
  }
  if (parsed.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`${result.status} (${result.errors.length} error(s))`);
    for (const error of result.errors) console.log(`- ${error.code}: ${error.message} [${error.path}]`);
  }
  return exitFor(result.status);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());

export { main, usage };
