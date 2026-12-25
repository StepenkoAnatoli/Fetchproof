#!/usr/bin/env node
// bin/collect-remote.mjs - run the collector on GitHub, bring the artifact home, judge it.
//
// The one command an AI agent or a desktop app needs. It dispatches, learns which run it
// started, waits, downloads, unwraps GitHub's outer ZIP, and validates with the same code
// a human would run. It prints the run id BEFORE it waits, so a caller that dies mid-wait
// can still find its run: on stdout, and with --json, whose stdout is one value at the end,
// on stderr.
//
// THERE IS NO --token FLAG. The token is read from the environment, because a credential
// on a command line is in the shell history, in `ps`, and in any log that echoes its own
// command. Every message this program prints is redacted on the way out.
//
// EXIT CODES
//   0  collected, downloaded and valid   (this does NOT mean you may build)
//   1  the artifact is invalid
//   2  the run failed, or the artifact is incomplete/unsupported - or the watch or the download ended
//      on an answer it could not read, or on a refusal, after which the run may be fine: read the
//      remedy, which names the way back to the run, --run-id <n>, before dispatching another
//      (ADR-0243)
//   3  could not start, could not reach GitHub, or no token - or a dispatch whose answer was
//      lost or cut off, whose run may have started or has: read the remedy before running
//      again, which dispatches, and pays for, another run (ADR-0223, ADR-0243)
//   4  dispatched and still running when the wait ran out - the run id is on stdout, and
//      --run-id <n> picks it up again
//
// 0 DOES NOT AUTHORIZE BUILDING. A collected corpus is evidence with three review
// steps outstanding. Read `buildAuthorized`, which is false for everything the collector
// makes, because a freshly collected corpus has not been reviewed by anybody: true is a
// package something else put on the run.

import '../lib/require-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, flagList, canonicalJson, checkFlagValues, refuseUnknownFlags } from '../lib/core.mjs';
import { requireRuntime, honourEnvProxy } from '../lib/runtime.mjs';
import { heldKeys } from '../lib/machine.mjs';
import { checkClientRef } from '../lib/artifact.mjs';
import { printable, printableFile, printableJson, cleanStrings, renderProblems } from '../lib/render.mjs';
import {
  dispatchCollection, waitForRun, MAX_POLL_RETRIES, fetchCorpus, downloadRemedy, queriesInput, usableOutDir,
  tokenFromEnv, namingToken, redact, DispatchError, API_VERSION, TOKEN_VARS, WAIT_MS, keyShapedInput, whatRemains, noteLines, savedNote,
  PARTIAL_KEPT, NOT_THE_COLLECTORS,
} from '../lib/dispatch.mjs';

const HELP = `collect-remote - run the collector on GitHub Actions and bring the result back.

  node fetchproof/bin/collect-remote.mjs --repository OWNER/REPO --topic "<what to research>"
  node fetchproof/bin/collect-remote.mjs --repository OWNER/REPO --run-id <n>

  --repository OWNER/REPO   required
  --topic "<text>"          required. Visible to anyone who can read the repository.
  --prefer <domains>        optional, comma-separated. Domains that OWN the fact; ranked
                            above pages merely about it. On a shared host, name the path:
                            github.com/actions/upload-artifact, not github.com.
  --query "<text>"          optional, repeatable. The real search queries. Without one the
                            topic is used verbatim, which returns the words and not the
                            subject when the topic is made of common ones. Visible to
                            anyone who can read the repository, like --topic.
  --url "<https://...>"     optional, repeatable. A page you already know, fetched directly
                            instead of searched. Each counts against --max-pages. With only
                            --url and no --query, nothing is searched. Visible to anyone who
                            can read the repository, like --topic: never a signed URL.
  --prior "<text>"          optional. What you EXPECT to find, chained ahead of the first
                            page. Only possible now; refused once collection starts.
  --max-pages <1-25>        default 8. Each page costs at least one credit, a PDF one more
                            for each of its pages. --depth caps it.
  --search-transport <name> auto | serpapi | firecrawl-cli. Default auto: SerpApi and
                            Firecrawl both when the repository has a SerpApi key, else
                            Firecrawl alone. Pin one to compare them.
  --depth probe|quick|normal|deep  default quick. The most pages a run collects:
                            probe 2, quick 4, normal 10, deep 25.
  --client-ref <id>         optional. PUBLIC: it becomes the run and artifact name.
  --runner ubuntu-latest|windows-latest   default ubuntu-latest
  --workflow <file.yml>     default collect.yml
  --ref <branch>            default main
  --out <dir>               where to save the artifact (default .). No file there is
                            replaced.
  --timeout <seconds>       how long to wait (default ${WAIT_MS / 1000})
  --no-wait                 dispatch and exit, printing the run id
  --run-id <n>              pick up a run already dispatched - after --no-wait, a timeout
                            (exit 4) or a lost connection - instead of dispatching another.
                            Waits for it, then downloads and judges it. Takes no --topic.
  --json                    machine-readable result, one value at the end; the run's number
                            goes to stderr as soon as there is one

Whatever of these holds text shaped like a key, ?token=<value> among it, is refused before
the dispatch: a package may not hold such text, so the run would pay and end without one.

The token is read from the environment: ${TOKEN_VARS.join(' or ')}.
There is no --token flag, on purpose.

A fine-grained token needs exactly one permission: Actions -> Read and write, on this
repository only. Nothing else.

Exit: 0 valid, 1 invalid, 2 run failed/incomplete, 3 could not start, 4 still running.
A 3 after a dispatch whose answer was lost or cut off may leave a run started: read
the remedy before running this again, which dispatches, and pays for, another run.
A 2 after the watch or the download ended on an answer it could not read, or on a
refusal, leaves the run as it was, which may be fine: read the remedy - --run-id <n>
picks it up again without dispatching another.
A 0 does not authorize building - read buildAuthorized.
`;

const { flags } = parseFlags(process.argv.slice(2));
if (flags.help) { process.stdout.write(HELP); process.exit(0); }
requireRuntime({ node: true });

const EXIT = Object.freeze({ VALID: 0, INVALID: 1, RUN_FAILED: 2, CANNOT_START: 3, STILL_RUNNING: 4 });
const json = Boolean(flags.json);

// say() prints the kit's own lines, whose line feeds are meant, so a field the network wrote is
// escaped where its line is built - the run's page, its status, a failed poll's error: through say()
// alone they printed raw, and a TLS-inspecting proxy or a captive page answering for api.github.com
// wrote lines that read as a verdict (the fresh-eyes review of #441 and #442, C5-F1; ADR-0218).
function say(text) { if (!json) process.stdout.write(`${redact(text)}\n`); }
// What --json writes is read by a JSON parser, through terminals and logs: each string in it is
// redacted first, as every line a person reads here is, and each character `printable` escapes is
// written as JSON's own escape, so the value parsed is the value sent. It went out as it came,
// neither redacted nor escaped (a residual of #442; ADR-0218).
const machine = (payload) => `${printableJson(canonicalJson(payload))}\n`;
// A refusal's error and its remedy are one line each, printed redacted, then escaped: an error can
// quote what the network sent - the artifact's name, a server's message - and printed redacted only,
// an artifact named with U+2028 wrote a verdict line of its own (re-review of #442, second pass,
// 2026-11-06). `asGiven` is the operator's own text it quotes - the --out folder - which prints as
// typed: escaped, a folder spelled with a joiner was printed as one that does not exist (ADR-0218).
function die(code, payload, { asGiven = [] } = {}) {
  if (json) process.stdout.write(machine(cleanStrings(payload, redact)));
  else {
    const kept = asGiven.map(redact);
    process.stderr.write(`${printable(redact(payload.error ?? 'failed'), { asGiven: kept })}\n`);
    if (payload.remedy) process.stderr.write(`  fix: ${printable(redact(payload.remedy), { asGiven: kept })}\n`);
  }
  process.exit(code);
}

// The caller's own arguments, refused before anything else is asked of them. With --json the
// refusal is the payload every later failure is (#294, 2026-10-11): it had been stderr prose
// with an empty stdout, so a caller parsing stdout got nothing to parse and no remedy.
// The text is redacted on the way out like every other line here: a stray argument is echoed
// by name, and a pasted token is the likeliest stray argument this command will be given.
const BAD_FLAG = 'run with --help for the flags and the values each one takes';
function report(problems, remedy) {
  if (json) die(EXIT.CANNOT_START, { error: redact(problems.join('; ')), code: 'BAD_FLAG', remedy: remedy ?? BAD_FLAG });
  for (const problem of problems) process.stderr.write(`${redact(problem)}\n`);
  if (remedy) { process.stderr.write(`${remedy}\n`); process.stdout.write(HELP); }
}
function refuse(line) {
  report([line], null);
  process.exit(EXIT.CANNOT_START);
}

refuseUnknownFlags(flags, [
  'repository', 'topic', 'max-pages', 'depth', 'client-ref', 'runner', 'workflow', 'ref',
  'search-transport', 'prior', 'prefer', 'query', 'url',
  'out', 'timeout', 'no-wait', 'json', 'help', 'run-id',
], {
  exit: EXIT.CANNOT_START, repeatable: ['query', 'url'], report,
  // The one misspelling worth naming, because the answer is not "spell it correctly".
  note: (f) => (/token|auth|key|secret|pat/i.test(f)
    ? `There is no token flag. Set ${TOKEN_VARS[0]} in the environment instead:\n`
      + 'a credential on a command line reaches the shell history, ps, and any log that echoes its command.'
    : ''),
});

// --run-id picks up a run already dispatched (found 2026-10-01: the remedies and exit 4 pointed at
// this flag, and it did not exist, so the only way back to a run was to pay for another). A topic
// beside it would dispatch a second run, so the two are refused together.
const pickUp = flags['run-id'] !== undefined;
if (pickUp) {
  const id = String(flags['run-id']);
  if (!/^[1-9]\d*$/.test(id)) refuse(`--run-id takes the run's number, as printed by a dispatch: got "${flags['run-id'] === true ? '' : id}"`);
  if (flags.topic !== undefined || flags['no-wait']) {
    refuse(`--run-id picks up a run already dispatched; ${flags.topic !== undefined ? '--topic would dispatch another' : '--no-wait would leave nothing to do'}. Give one or the other.`);
  }
}
const missing = (pickUp ? ['repository'] : ['repository', 'topic']).filter((n) => flags[n] === undefined || flags[n] === true);
if (missing.length) {
  if (json) report([`collect-remote needs ${missing.map((m) => `--${m}`).join(' and ')}`], null);
  process.stderr.write(`collect-remote needs ${missing.map((m) => `--${m}`).join(' and ')}\n\n`);
  process.stdout.write(HELP);
  process.exit(EXIT.CANNOT_START);
}

// Every value the workflow checks is checked here first, against the same ranges and choices
// (collect.yml): `--max-pages 8o` was dispatched as it was and the paid run failed on the
// runner (found 2026-09-29, Arena break test) - on the one flag that bounds spend.
// --out, --workflow and --ref take any string, but not NO string (found 2026-10-11, #270):
// parseFlags reads a bare flag as `true`, so a bare --out became the folder "true" - created
// below before the token was asked for - and a bare --workflow or --ref would have dispatched
// against the literal file or branch "true".
checkFlagValues(flags, {
  'max-pages': { int: true, min: 1, max: 25 },
  // research.mjs's tiers, deep included, as collect.yml offers them: without deep, --max-pages past
  // 10 collected 10 (independent audit 2026-11-04, FP-055 (F-8); ADR-0232).
  depth: { choices: ['probe', 'quick', 'normal', 'deep'] },
  runner: { choices: ['ubuntu-latest', 'windows-latest'] },
  'search-transport': { choices: ['auto', 'serpapi', 'firecrawl-cli'] },
  timeout: { int: true, min: 1 },
  out: {}, workflow: {}, ref: {},
  // A topic blank after trimming, or on two lines, is refused (#293); it travels trimmed.
  repository: {}, topic: { line: true }, 'client-ref': {}, prior: {}, prefer: {},
  // Named so a word after --no-wait or --json is an argument, not their value (#289).
  'run-id': {}, query: {}, url: {},
}, { exit: EXIT.CANNOT_START, report });

// One that begins like an option is a word of its own to the commands an older kit's collector runs: `--file=<path>` as
// the prior registered a file of the runner's in its place (the review from six points of view, 2026-12-24, F-116).
for (const name of ['topic', 'prior']) {
  if (typeof flags[name] === 'string' && flags[name].trim().startsWith('--')) refuse(`--${name} must not begin with --`);
}

const clientReference = checkClientRef(flags['client-ref']);
if (!clientReference.ok) refuse(clientReference.detail);

// The caller's own typo is refused before anything else is asked of them - a missing
// token would otherwise hide it, and a dispatched bad URL would be searched as text.
const queriesValue = queriesInput({ queries: flagList(flags.query), urls: flagList(flags.url) });
if (queriesValue.error) {
  if (json) die(EXIT.CANNOT_START, { error: redact(queriesValue.error), code: 'BAD_FLAG', remedy: '--url takes a page address starting with https://' });
  process.stderr.write(`${redact(queriesValue.error)}\n  fix: --url takes a page address starting with https://\n`);
  process.exit(EXIT.CANNOT_START);
}

const keyed = keyShapedInput([...['topic', 'prior', 'prefer', 'client-ref'].map((name) => [`--${name}`, flags[name]]),
  ...['query', 'url'].flatMap((name) => flagList(flags[name]).map((text, i) => [`--${name} ${i + 1}`, text]))], heldKeys());
if (keyed) die(EXIT.CANNOT_START, { ...keyed, code: 'BAD_FLAG' });

// So is an --out this process cannot write: found after the wait, it cost a paid run.
// `--no-wait` downloads nothing, so it has no folder to check. Checked, not created: the
// download creates it, so a run refused from here on leaves no empty folder behind (#295).
const outDir = path.resolve(String(flags.out ?? '.'));
if (!flags['no-wait']) {
  try { usableOutDir(outDir, { create: false }); } catch (e) {
    die(EXIT.CANNOT_START, { error: `${e.code}: ${e.message}`, code: e.code, remedy: e.remedy }, { asGiven: [outDir] });
  }
}

const { token, from, detail } = tokenFromEnv();
if (!token) die(EXIT.CANNOT_START, { error: detail, remedy: 'create a fine-grained token with Actions: read and write on this repository only' });

// Before the first request: this process fetches, and Node's fetch ignores a proxy unless told.
await honourEnvProxy();

const repository = String(flags.repository);
const workflow = String(flags.workflow ?? 'collect.yml');
const ref = String(flags.ref ?? 'main');
const timeoutMs = flags.timeout === undefined ? undefined : Number(flags.timeout) * 1000;

const inputs = {
  topic: String(flags.topic).trim(),
  max_pages: String(flags['max-pages'] ?? 8),
  depth: String(flags.depth ?? 'quick'),
  runner: String(flags.runner ?? 'ubuntu-latest'),
  search_transport: String(flags['search-transport'] ?? 'auto'),
};
if (flags['client-ref'] !== undefined && flags['client-ref'] !== true) inputs.client_ref = String(flags['client-ref']);
// The prediction travels as an input and is registered ON THE RUNNER, because the runner
// scaffolds its own project: a prior registered here would be chained into a ledger the
// returning corpus never sees. Omitted entirely when absent, so a dispatch without one
// looks exactly like every dispatch before this flag existed.
if (flags.prior !== undefined && flags.prior !== true) inputs.prior = String(flags.prior);
// Both optional, both omitted entirely when absent, so a dispatch without them looks
// exactly like every dispatch before these flags existed. `--query` is repeatable and
// arrives as one newline-separated input, because a workflow_dispatch input is a string.
if (flags.prefer !== undefined && flags.prefer !== true) inputs.prefer = String(flags.prefer);
if (queriesValue.value) inputs.queries = queriesValue.value;

// ---------------------------------------------------------------- dispatch

let started;
if (pickUp) {
  started = { workflowRunId: Number(flags['run-id']), runUrl: null, htmlUrl: null };
} else {
  try {
    started = await dispatchCollection({ repository, workflow, ref, inputs, token });
  } catch (err) {
    const e = err instanceof DispatchError ? err : new DispatchError('UNKNOWN', err.message);
    die(EXIT.CANNOT_START, { error: `${e.code}: ${e.message}`, code: e.code, remedy: namingToken(e.remedy, { from, detail }) });
  }
}

// Printed BEFORE the wait. A caller that dies here can still find its run. A caller that never
// sees this line has no run number, which is not to say that no run started: a dispatch GitHub
// answered whose answer was then lost - NO_RUN_ID, or a TIMEOUT naming its status - started one,
// and its remedy says where to find it (ADR-0223, ADR-0243).
say(`token from ${from}${detail && ` (passed over: ${detail})`}, API version ${API_VERSION}`);
const runLine = `run ${started.workflowRunId}  ${printable(redact(started.htmlUrl ?? ''))}`;
// With --json nothing was printed until the wait was over, so an agent whose shell stopped the command before that held a
// paid run it could not name (the review from six points of view, 2026-12-24, F-55).
if (!json) say(runLine);
else if (!flags['no-wait']) process.stderr.write(`${runLine}\n`);

if (flags['no-wait']) {
  const payload = { workflowRunId: started.workflowRunId, runUrl: started.runUrl, htmlUrl: started.htmlUrl, waited: false };
  if (json) process.stdout.write(machine(cleanStrings(payload, redact)));
  else say('dispatched; not waiting');
  process.exit(EXIT.VALID);
}

// ---------------------------------------------------------------- wait

/** The way back to this run, for a failure that names none: it was dispatched, and may be fine. */
function pickUpAgain() {
  return `the run may be fine - pick it up again without dispatching another: --repository ${repository} --run-id ${started.workflowRunId}`;
}

let run;
try {
  run = await waitForRun({
    repository, runId: started.workflowRunId, token, timeoutMs,
    // A run this command dispatched has the number GitHub answered with: a 404 before a poll read it
    // may be GitHub not showing it yet, and is retried. A number the operator typed may be wrong
    // (a residual of #442; ADR-0232).
    dispatched: !pickUp,
    onStatus: (r) => say(r.status === 'waiting'
      // Worth naming rather than showing as a bare status: it means a protection rule is
      // holding the job - where that is a required reviewer, a person's decision - and not a
      // stall to retry through.
      ? 'status: waiting - a protection rule of its environment holds this run, for one until somebody approves it'
      : `status: ${printable(redact(r.status))}`),
    // A failed poll the watch survives is still worth a line: a silent retry and a hang look alike.
    // Its error can quote a piece of the body V8 could not parse - a proxy's page.
    onRetry: (err, n) => say(`poll failed (${printable(redact(err.message))}) - retrying, ${n} of ${MAX_POLL_RETRIES}`),
  });
} catch (err) {
  const e = err instanceof DispatchError ? err : new DispatchError('UNKNOWN', err.message);
  die(e.code === 'TIMEOUT' ? EXIT.STILL_RUNNING : EXIT.RUN_FAILED,
    { error: `${e.code}: ${e.message}`, code: e.code, remedy: namingToken(e.remedy, { from, detail }) ?? pickUpAgain(), workflowRunId: started.workflowRunId });
}

if (run.conclusion !== 'success') {
  die(EXIT.RUN_FAILED, {
    error: `the run finished ${run.conclusion}`,
    workflowRunId: started.workflowRunId,
    htmlUrl: run.html_url ?? started.htmlUrl,
    remedy: `open the run and read the first failing step; nothing was downloaded. ${PARTIAL_KEPT}`,
  });
}

// ---------------------------------------------------------------- collect the artifact

// ONE implementation of "bring it home and judge it", shared with the MCP server. The
// approved brief is explicit about why: a second copy of this logic is how the vendor
// package name came to be wrong in two workflows at once.
let got;
try {
  got = await fetchCorpus({
    repository, runId: started.workflowRunId, token,
    // The way back a problem of the download names, in this command's words (ADR-0232).
    downloadAgain: `download it again with --run-id ${started.workflowRunId}`,
    outDir, expectedClientRef: inputs.client_ref ?? null, heldKeys: heldKeys(),
  });
} catch (err) {
  const e = err instanceof DispatchError ? err : new DispatchError('UNKNOWN', err.message);
  // The folder is quoted by a refusal about it, and by an error that is not a DispatchError: Node's,
  // when the package's write failed after the folder was checked - a folder at the package's name,
  // the old package held open by a ZIP viewer or a scan - naming the scratch and the target path in
  // it. Escaped there, a folder spelled with a joiner was named as one that does not exist (the
  // re-review of 2fe548f, C15-F1). Over a package already there the write names the folder by its
  // real path (`writeBytes` resolves a target that exists), which is another spelling when --out
  // passes through a junction or a symbolic link, so that one is kept too (the re-review of 545851b,
  // C15b-F2). The network's text does reach such an error: the package's file name, which is the
  // artifact's as GitHub listed it. It stays escaped because only the absolute folder is kept, and a
  // file name, which holds no separator, cannot hold it (C15b-F3).
  let realOut = null;
  try { realOut = fs.realpathSync(outDir); } catch { /* not there: nothing was written into it */ }
  die(EXIT.RUN_FAILED, { error: `${e.code}: ${e.message}`, code: e.code, remedy: namingToken(downloadRemedy(e, pickUpAgain()), { from, detail }), workflowRunId: started.workflowRunId },
    { asGiven: e.code === 'OUT_DIR' || !(err instanceof DispatchError) ? [outDir, realOut].filter(Boolean) : [] });
}
const { file, validation: result } = got;
// The name is the one the artifact was stored under: redacted, then escaped, as the package's
// problems are below (re-review of #442's follow-up). The folder is the operator's own, and prints as
// it is: escaped with the name, a folder spelled with a joiner named one that does not exist (second
// pass).
const saved = savedNote(got);
say(`saved ${printableFile(file, { clean: redact })}${saved && `\nnote: ${printable(redact(saved))}`}`);

// Redacted string by string but `file`, the path this command wrote, which a consumer opens: the
// artifact's name in it is one GitHub shows anyone who can read the repository, and the saved line
// above redacts it for the reader.
const payload = {
  ...cleanStrings({
    ...result,
    // Beside the package's own repository and run, which this field stood in the place of.
    requested: { repository, workflowRunId: started.workflowRunId },
    htmlUrl: run.html_url ?? started.htmlUrl,
    apiVersion: API_VERSION,
  }, redact),
  file,
};

if (json) process.stdout.write(machine(payload));
else {
  // Redacted before it is escaped: an escape ends the word a credential's pattern starts at.
  if (result.errors.length) say(`\n${renderProblems(result.errors, { clean: redact })}`);
  say(`\n${result.status}  build ${result.buildAuthorized ? 'AUTHORIZED' : 'NOT authorized'}  state=${result.state}`);
  if (result.status === 'PASS' && !result.buildAuthorized) {
    // A package whose collection stopped holds no usable corpus, as its README-FIRST says: it was called
    // a COLLECTED CORPUS, the line before "before anything was collected" (found 2026-11-09, while
    // ADR-0232's words were written; ADR-0243).
    say(result.state === 'COLLECTION_FAILED'
      ? '\nThis package holds no usable corpus. It does not authorize building.'
      : '\nThis is a COLLECTED CORPUS, not an approved brief. It does not authorize building.');
    // By the package's state: "Three review steps remain" went to every package (independent audit
    // 2026-11-04, FP-074 (F-11); ADR-0232).
    say(whatRemains(result.state));
  }
  if (result.buildAuthorized) say(`\n${NOT_THE_COLLECTORS}`);
  const notes = noteLines(result.warnings);
  if (notes.length) say(`\n${notes.map((line) => printable(redact(line))).join('\n')}`);
  // PASS is integrity, not authenticity, as validate says: an EVIDENCE.md rewritten with a manifest
  // rewritten to match validates PASS (independent audit 2026-11-04, FP-084; ADR-0221). This command
  // did not say it.
  if (result.status === 'PASS') {
    say('\nThe manifest is self-attested: PASS shows that nothing in this package changed after it was\n'
      + 'written, not who wrote it or from what. Check it against the source commit it names.');
  }
}

process.exit(result.status === 'PASS' ? EXIT.VALID
  : result.status === 'FAIL' ? EXIT.INVALID
    : EXIT.RUN_FAILED);
