#!/usr/bin/env node
// bin/gate.mjs - the CLI adapter over lib/gate.mjs's verdict.
//
// Exit codes: 0 allow, 1 block, 2 internal error. An error thrown while a gated project is
// judged is a block, exit 1, on every machine; 2 is left to a gate that cannot start, to an
// error before it has found a gated project, and to a folder it cannot tell is one when nothing
// it judged blocks, which the hook hands to the machine's posture (ADR-0214, ADR-0235).
// `--posture` answers the machine's posture without making any shell parse JSON:
//   0 allow / 1 a config that parses says fail-closed / 2 unreadable and resolved to blocking.

import fs from 'node:fs';

/** An error in the words a person reads: its message, after its name when that says more than "Error". */
const said = (err) => (err instanceof Error ? `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}` : String(err));

// How `cannotStart` prints its words. Until the kit's own modules have loaded, as they stand: render.mjs, whose printers
// escape, is among what may not have loaded, and the words are Node's and the kit's own - the module that would not
// load, the name an older lib/ lacks. Once they have (below the loader), through printableLine: every later caller
// quotes what the gate did not write - the folder git lists, the cwd, a marker's error, which names the path again, the
// message of an error met while finding projects - and printed raw where the posture decides, a folder's U+202E showed
// in the terminal as another name, where beside a block the same words printed escaped (the phase-2 review of the CLI
// output and escaping, 2026-11-10, F2; ADR-0214, amended 2026-11-13).
let shown = (text) => text;

/** Exit 2: the gate could not judge, and no gated project had been found - the hook's posture decides. */
function cannotStart(why) {
  process.stderr.write(`gate: internal error - ${shown(why)}\n`);
  process.exit(2);
}

// The kit's own modules load here, inside a try, and not by static import. A module that cannot
// load - an install cut short, a file missing or broken - made node exit 1 itself, which the hook
// reads as a block, in every repository on the machine, gated or not: the hook runs in all of
// them. Nothing has been looked at yet, so it is a gate that cannot start, as a missing kit is,
// and exit 2 hands it to the posture (ADR-0214, ADR-0002). So is a Node too old to run them, which
// is told which one the kit needs (`nodeCannotRun`, ADR-0230).
let modules;
try {
  const old = (await import('../lib/node-floor.mjs')).nodeCannotRun();
  if (old) cannotStart(`${old.detail}, so nothing was judged: ${old.fix}`);
  modules = await Promise.all(['../lib/core.mjs', '../lib/gate.mjs', '../lib/machine.mjs', '../lib/timeline.mjs', '../lib/render.mjs']
    .map((name) => import(name)));
} catch (err) {
  cannotStart(`the kit could not load (${said(err)}), so nothing was judged`);
}
// An install cut short can leave this file beside an older lib/ that loads and links but has no
// export this file takes from it - deploy copies the kit file by file, bin/ before lib/. The name
// read undefined, the first call to it threw outside every try, and node's own exit 1 read as a
// block in every repository on the machine, on a fail-open one too (the phase-2 review of the gates
// and hooks, 2026-11-10, F2). So each name is checked as the destructuring below takes it, and one
// that is not there is a kit that cannot load, for the posture (ADR-0214). The remedy names the copy
// the kit was installed from: the deployed kit's own install.mjs and doctor.mjs import names this lib/
// lacks too, so neither ran there (the phase-2 review of the gates and hooks, round 2, 2026-11-13, R5).
modules = modules.map((exports) => new Proxy(exports, {
  get(target, name) {
    if (typeof name === 'string' && !(name in target)) {
      cannotStart(`the kit could not load (its lib/ has no export ${name}, which bin/gate.mjs takes from it - bin/ and lib/ `
        + 'are from two versions, as an install cut short leaves them; run install.mjs again from the copy of the kit you '
        + 'installed it from, as the deployed kit\'s own install.mjs and doctor.mjs may not load beside this lib/ either), '
        + 'so nothing was judged');
    }
    return Reflect.get(target, name);
  },
}));
const [
  { parseFlags, flagList, refuseUnknownFlags, checkFlagValues, kitCommand, PATHS, resolve, exists, isDirectory },
  { evaluate, readStagedPaths, splitPathList, stdinIsReadable, gatedState, unreadableMarker, stagedProjects, trackedContracts, SUITE_RULE, headEvidenceRemoval },
  { posture, keepMark },
  { recordDiagnostic },
  { printableLine, printableJson, printsAsTyped, printsInCommand },
] = modules;
shown = printableLine;

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['gate', 'help', 'json', 'posture', 'quiet', 'staged', 'staged-stdin'], { repeatable: ['staged'] });
checkFlagValues(flags, { gate: { choices: ['commit', 'edit'] }, staged: 'value' });

if (flags.help) {
  process.stdout.write(`gate - the verdict, for a hook.

  node fetchproof/bin/gate.mjs [options]

  --gate commit|edit   which gate is asking (default commit)
  --staged-stdin       read the staged path list from stdin, as DATA on a pipe
  --staged <path>      one staged path (repeatable) - for callers with a short list
  --posture            print this machine's posture and exit with its code
  --json               machine-readable verdict
  --quiet              say nothing when the answer is allow

Without a staged option, a commit invocation reads the actual Git staged list once.
Exit codes: 0 allow, 1 block - an error while a gated project is judged included -
2 internal error before a gated project was found, or a kit that could not load.
--posture exits 0 allow / 1 a config that parses says fail-closed / 2 unreadable and
resolved to blocking - so no shell has to parse JSON.
`);
  process.exit(0);
}

if (flags.posture) {
  const state = posture();
  process.stdout.write(`${state.failOpen ? 'fail-open' : 'fail-closed'} (config ${state.configState})\n`);
  process.exit(state.exitCode);
}

const cwd = process.cwd();
const gate = flags.gate === 'edit' ? 'edit' : 'commit';

// The commit hook runs this in every repository, gated or not, and it is there that the hook will need the mark of a machine whose config
// was edited by hand to fail closed (ADR-0312). What it cannot write, doctor names; the verdict does not wait for it.
if (gate === 'commit') try { keepMark(); } catch { /* doctor: posture-mark */ }

// Short-circuit on the gating predicate first: the edit gate pays node's startup on
// every tool call, and an ungated project must cost as little as possible.
//
// A marker the filesystem would not show - a research/ this user may not search, an I/O error -
// is not "no marker": it had answered "not gated", the allow direction, on a fail-closed machine
// too (independent audit 2026-11-04, FP-033 (A-9)). No project has been found to judge, so it is
// decided as a gate that cannot start is, by the posture (ADR-0214).
const here = gatedState(cwd);
if (here.gated === null) {
  cannotStart(`could not tell whether ${cwd} is a gated project - ${unreadableMarker(here)}; `
    + 'make research/ readable to the user the gate runs as, and the gate can judge it');
}
if (!here.gated && gate === 'edit') notGated();

function notGated() {
  if (flags.json) process.stdout.write(`${JSON.stringify({ verdict: 'not-gated', allow: true })}\n`);
  process.exit(0);
}

// The staged list a caller supplied: undefined when none was, an array otherwise.
function suppliedStaged() {
  if (flags['staged-stdin']) {
    if (!stdinIsReadable()) {
      process.stderr.write('gate: --staged-stdin was given but stdin is a terminal - refusing to guess an empty staged set\n');
      process.exit(2);
    }
    let text = null;
    try {
      text = fs.readFileSync(0, 'utf8');
    } catch (err) {
      // "no paths" and "could not read the paths" must not both mean allow.
      process.stderr.write(`gate: could not read the staged path list from stdin (${err.message})\n`);
      process.exit(2);
    }
    const paths = splitPathList(text);
    if (paths === null) {
      process.stderr.write('gate: the staged path list could not be read\n');
      process.exit(2);
    }
    return paths;
  }
  return flags.staged !== undefined ? flagList(flags.staged) : undefined;
}

const UNLISTED = 'research gate: git could not list the staged paths - staged scope is unknown, so the gate cannot assume an empty commit. Check git diff --cached --name-only --no-renames, or override: git commit --no-verify\n';
const announceSuite = () => process.stderr.write(
  'research gate: the rest of the gate passes; this is the kit\'s own checkout and the commit touches fetchproof/, so the suite runs before the commit is allowed (ADR-0120) ...\n');

// A folder below the top level whose research/ the gate could not look at is not "no project"
// (ADR-0235): a project above it still judges the paths below it, and a block stands; when every
// project judged allows, or none was found, nothing gated has been found for those paths, and the
// posture decides, as for a top level the gate cannot look at (ADR-0214). It had been "not gated",
// on a fail-closed machine too, when git could not list the tracked contracts (a finding of fixing
// FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214).
const unsure = [];
const cannotTell = (group) => `could not tell whether ${group.project} is a gated project - ${unreadableMarker(group)}`;
function undecided() {
  if (!unsure.length) return;
  const one = unsure.length === 1;
  cannotStart(`${unsure.map(cannotTell).join('; ')}; make ${one ? 'its research/' : 'those research/ folders'} readable `
    + `to the user the gate runs as, and the gate can judge ${one ? 'it' : 'them'}`);
}

// What is judged: the cwd when it is a gated project; otherwise (#309) each gated project
// below it that a staged path belongs to - git runs the hook at the repository's top level,
// and a project scaffolded below it was never judged. `project` names it in what is printed.
//
// Below a gated top level such a project is judged too, before it, for the integrity of its evidence alone: an altered
// capture of one was committed under "the gate passes" (Fable's review, 2026-12-24, F-14; ADR-0182, amended). Not under
// the top level's own GATE_OFF, which is the whole repository's.
function projectsToJudge() {
  const top = { root: cwd, project: null, stagedPaths: suppliedStaged() };
  if (here.gated && (gate === 'edit' || exists(resolve(cwd, PATHS.gateOff)))) return [top];
  const staged = top.stagedPaths ?? readStagedPaths(cwd);
  if (here.gated) {
    if (staged === null) process.stderr.write(UNLISTED);
    const below = staged === null ? [] : stagedProjects(cwd, staged, { contracts: trackedContracts(cwd) });
    unsure.push(...below.filter((group) => group.unreadable));
    return [...below.filter((group) => !group.unreadable).map((group) => ({ ...group, top: cwd, integrity: true })), { ...top, stagedPaths: staged }];
  }
  if (staged === null) {
    // Outside a repository there is no staged list to read, and nothing below can be staged: the
    // folder stays ungated, as materializeIndex reads no index where there is no .git. Inside one,
    // "could not list" is not "nothing to judge": a project below that the commit touches, a failing
    // one included, is never found. It exited 0 here, and the hook allowed the commit on a fail-closed
    // machine too (the phase-2 review of the gates and hooks, 2026-11-10, F1). Reading the staged list
    // at an ungated top level is an error before a gated project is found, which the posture decides
    // (ADR-0214, decision 2): exit 2. A repository is a `.git` here, or GIT_DIR, which git exports to
    // its hooks where it keeps the repository apart from the work tree (a bare repository with a work
    // tree, as dotfiles setups keep one): there the gate had just asked git for the list through it, and
    // the folder, with no `.git`, was "not gated", exit 0 with no word, on a fail-closed machine too (the
    // phase-2 review of the gates and hooks, round 2, 2026-11-13, R1).
    if (!fs.existsSync(resolve(cwd, '.git')) && !process.env.GIT_DIR) notGated();
    cannotStart('git could not list the staged paths, so no project below this top level was judged '
      + '(git diff --cached --name-only --no-renames here says why)');
  }
  // No gate marker left on disk here is not "nothing to judge" when the commit takes the evidence
  // HEAD holds for this top level: `rm -rf research && git add -A` (ADR-0184). Asked only when a
  // staged path is under research/raw/, so a commit that stages none pays nothing new. Evidence
  // moved whole below the top (`git mv research packages/x/research`) is judged where it went.
  const taken = headEvidenceRemoval(cwd, { stagedPaths: staged });
  const atTop = taken && !taken.whole ? [{ root: cwd, project: null, stagedPaths: staged }] : [];
  // One git ls-files names every tracked research/DISCOVERY.md, so a repository with no project
  // pays one call and no per-folder disk reads (#309); null falls back to asking the disk.
  const below = stagedProjects(cwd, staged, { contracts: trackedContracts(cwd) });
  unsure.push(...below.filter((group) => group.unreadable));
  const found = [...atTop, ...below.filter((group) => !group.unreadable).map((group) => ({ ...group, top: cwd }))];
  if (!found.length) {
    undecided();
    notGated();
  }
  return found;
}

// Until a gated project is found, an error is a gate that could not do its job in a repository
// that may not use the kit at all - the hook runs in every one on the machine - so it exits 2 and
// the posture decides (ADR-0214, ADR-0002). It had escaped uncaught, and node's own exit 1 read as
// a block, in every repository where it happened.
let judged;
try {
  judged = projectsToJudge();
} catch (error) {
  // A gated top level is one found: its error is the block below.
  if (!here.gated) cannotStart(`the gate failed before it found a project to judge (${said(error)}), so nothing was judged`);
  judged = [{ root: cwd, project: null, error }];
}

const verdicts = [];
for (const one of judged) {
  const { integrity = false } = one;
  let stagedPaths = one.stagedPaths;
  // Acquisition happens inside evaluate after ungated/GATE_OFF checks: a list not read by now is a gated top level's under
  // its GATE_OFF. It does not replace an explicitly supplied stdin/list, and an edit has no staged set to read.
  const listStaged = gate === 'commit' && stagedPaths === undefined
    ? () => {
      stagedPaths = readStagedPaths(one.root);
      if (stagedPaths === null) process.stderr.write(UNLISTED);
      return stagedPaths;
    } : null;
  let verdict;
  try {
    if (one.error) throw one.error;
    // Minutes of silence from a commit hook read as git being broken (the hook says the same of
    // its watchdog), so the suite rule says the suite is running, as it starts it (ADR-0120).
    verdict = evaluate(one.root, { gate, ...(listStaged ? { listStaged } : { stagedPaths }), ...(one.top ? { top: one.top } : {}), integrity, announceSuite });
  } catch (err) {
    // An error while a gated project is judged is a block, exit 1, on every machine (the owner's
    // decision of 2026-11-08, D3; ADR-0214). It exited 2, which the hook hands to the posture, so
    // a fail-open machine - the default - allowed a commit the gate had not judged, with one line
    // on stderr: the permissive answer ADR-0020's own rule 4 forbids (independent audit
    // 2026-11-04, FP-001 (A-1) and P0-1). The edit gate has its own hook; `--gate edit` keeps 2.
    if (gate !== 'commit') {
      process.stderr.write(`${printableLine(`gate: internal error${one.project ? ` in ${one.project}` : ''} - ${said(err)}`)}\n`);
      process.exit(2);
    }
    verdict = {
      verdict: 'block', allow: false, judged: 'nothing', findings: [],
      reason: `the gate failed while it judged this project (${said(err)}), so the commit was not judged`,
      fix: `fix what the error names - a disk or permission fault here, or a defect in the kit (${kitCommand('doctor.mjs')} checks the install) - `
        + 'then commit again; git commit --no-verify overrides, and records nothing - say so in your reply',
    };
  }
  // Of a project whose evidence is whole there is nothing to say or to log: the commit's verdict is the top level's.
  if (integrity && verdict.allow && verdict.verdict !== 'override') continue;
  // Only where research/raw/ already is: the log lives there, and creating that folder makes a
  // directory gated - the hook wrote one into a data folder of a repository without the kit.
  try {
    if (isDirectory(resolve(one.root, PATHS.raw))) recordDiagnostic(one.root, { gate, verdict: verdict.verdict, staged: stagedPaths?.length ?? null });
  } catch { /* a read-only checkout must not break the gate */ }
  verdicts.push({ ...one, verdict });
  // The first block decides, before the top level's verdict, which can run the suite.
  if (integrity && !verdict.allow) break;
}

const blocked = verdicts.filter((v) => !v.verdict.allow);
// A verdict's words, its fix and its findings quote what it judged - a finding's detail the files it read, a reason the
// ledger's seq values and the names of captures being deleted, a project the folder git lists - so each prints
// as one line of `printableLine`, as preflight's table does (ADR-0218, amended). The line that names the project shows
// its folder so too, a zero-width space in it included; the Fix and GATE_OFF lines, which the operator types or copies,
// name it as it is where it can print so (`typed`, below).
const where = (v) => (v.project ? ` in ${printableLine(v.project)}` : '');
// A project's folder as the Fix and GATE_OFF lines name it, the text the operator types or copies: as it is. Escaped, a
// folder spelled with a zero-width space was named as one that is not there, and the printed `cd` did not run (the
// phase-2 review of the CLI output and escaping, 2026-11-10, F4, a regression of ADR-0218's fifth amendment). One holding
// a character that ends a line, drives a terminal, reorders what it shows or is hidden text - a run of tag characters
// spelled a sentence the BLOCKED line showed escaped and these lines carried raw (round 2, 2026-11-13, finding 3) -
// cannot print so (`printsAsTyped`): it is named escaped, and its Fix line says so and prints no command into it, as
// handoff names a capture it cannot quote (ADR-0218, amended 2026-11-13). A folder whose first name is `~` is named from
// `./`: PowerShell reads a path beginning `~` as the home folder, quoted or not, so the GATE_OFF line of a project at
// `~/research/pricing` named a file under the home folder (the phase-2 review of the CLI output and escaping, round 3,
// 2026-11-14, finding 4; ADR-0273).
const typed = (folder) => {
  const shown = printsAsTyped(folder) ? folder : printableLine(folder);
  return shown.startsWith('~') ? `./${shown}` : shown;
};
const NAMED_ESCAPED = 'The folder is named escaped - its name holds a character that ends a line, drives a terminal, reorders '
  + 'what it shows or hides text - so no command into it is printed.';
// The `cd` into a folder is printed only where cmd.exe, PowerShell and sh all read it as the folder (`printsInCommand`):
// bare when it holds letters, digits, `.`, `_`, `-` and `/` alone, else in plain double quotes. It was quoted by sh's
// rules alone (a backslash before `$`, the backtick, `"`), which PowerShell does not have: there the printed `cd` into a
// folder named `p$(...)` ran what the name held, and cmd and PowerShell never reached `cost-$5-tier` (the phase-2 review
// of the CLI output and escaping, round 2, 2026-11-13, finding 1; ADR-0218, amended 2026-11-13). The `cd` is relative to
// the repository's top level, where git runs the hook, and the line says so: from inside the project, where AGENTS.md has
// the agent work and commit, `cd <project>` reached no folder (round 3, 2026-11-14, finding 7; ADR-0273).
const word = (folder) => (/^[A-Za-z0-9._/-]+$/.test(folder) ? folder : `"${folder}"`);
const NO_COMMAND = 'No command into the folder is printed - cmd.exe, PowerShell or sh would read part of its name as something '
  + 'else (a quote, $, %, !, the backtick, a backslash, [ ] * ?, or a leading -, ~ or +) - so change into it yourself.';
// What the gate could not tell is the posture's only when nothing judged blocks; beside a block it is named.
if (!blocked.length) undecided();
for (const group of unsure) process.stderr.write(`research gate: ${printableLine(cannotTell(group))}, so it was not judged\n`);
const unrun = verdicts.at(-1).verdict.unrun ?? 0;
if (unrun && !flags.quiet) process.stderr.write(`research gate: ${unrun} test${unrun === 1 ? '' : 's'} of the suite could not run on this host and ${unrun === 1 ? 'was' : 'were'} not checked here - CI runs them (ADR-0108)\n`);

if (flags.json) {
  // One verdict: the first that blocks, or the commit's. `project` only when it is below the cwd.
  const { verdict, project } = blocked[0] ?? verdicts.find((v) => !v.integrity);
  process.stdout.write(`${printableJson(JSON.stringify({
    ...(project ? { project } : {}),
    verdict: verdict.verdict,
    allow: verdict.allow,
    reason: verdict.reason,
    fix: verdict.fix,
    findings: verdict.findings.map(({ severity, check, rule, detail }) => ({ severity, check, rule, detail })),
  }, null, 2))}\n`);
  process.exit(blocked.length ? 1 : 0);
}

for (const v of verdicts) {
  if (v.verdict.verdict === 'override') process.stdout.write(`research gate: OFF${where(v)} - ${printableLine(v.verdict.reason)}\n`);
  else if (v.verdict.allow && !flags.quiet) process.stdout.write(`research gate: allow${where(v)} - ${printableLine(v.verdict.reason)}\n`);
}
if (!blocked.length) process.exit(0);

for (const v of blocked) {
  const verdict = v.verdict;
  process.stderr.write(`
research gate: BLOCKED${where(v)} - ${printableLine(verdict.reason)}

`);
  // A project below the top level names its files from its own folder, and so do its findings - a raw-spelling finding's
  // `git mv "research/raw/..."` among them - so a line says where their commands run: under a Fix line reading "(from the
  // repository's top level) cd <project> && ...", the `git mv` was run from the top level and found no such file (the
  // phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 11; ADR-0273, amended 2026-11-15).
  const findings = verdict.findings.slice(0, 10);
  if (v.project && findings.length) {
    process.stderr.write(`  Each command a finding names runs from ${typed(v.project)}, the project's folder, not from the repository's top level.\n`);
  }
  for (const finding of findings) {
    process.stderr.write(`  ${finding.severity}  ${finding.check}/${finding.rule}  ${printableLine(finding.detail ?? '')}\n`);
  }
  // A project below the cwd is where its fix runs, and its GATE_OFF is its own (#309). The fix quotes what the gate judged
  // - a restore names the captures - and prints as one line of printableLine; the folder as `typed` names it, and a `cd`
  // into it only where every shell reads it as the folder (`word`).
  const { fix } = verdict;
  const line = printableLine(fix);
  const run = !v.project ? line
    : !printsAsTyped(v.project) ? `(from ${typed(v.project)}) ${line}\n${NAMED_ESCAPED}`
      : !printsInCommand(v.project) ? `(from ${typed(v.project)}) ${line}\n${NO_COMMAND}`
        : /^(node|git) /.test(fix) ? `(from the repository's top level) cd ${word(v.project)} && ${line}` : `(from ${word(v.project)}) ${line}`;
  process.stderr.write(`
Fix: ${run}
`);
}
// A rule block happens only when the gate PASSES, so the phase-1 line would be false there.
const { breach } = blocked[0].verdict;
// The override is a file the operator makes in the project's folder, and the log is beside it: both are named in the
// folder as `typed` names it, as its Fix line does, and from the repository's top level, as its `cd` is - which the line
// says for a project below it (round 3, 2026-11-14, finding 7).
const folder = blocked[0].project ? `${typed(blocked[0].project)}/` : '';
const gateOff = `${folder}${PATHS.gateOff}`;
// A gate that judged nothing - the index unread, the gate stopped by an error - knows nothing of
// phase 1 either, and blocks because a gated project it cannot judge is never let through (ADR-0214).
const why = breach?.rule === SUITE_RULE
  ? 'The research gate passes. This is the suite rule: in the kit\'s own checkout, a commit\ntouching fetchproof/ needs a green suite (ADR-0120). Overrides:'
  : breach
    ? 'The research gate passes. This is the architecture-map rule: the gate needs a known\nstaged path list to check that declared code changes stage docs/ARCHITECTURE.md with them. Overrides:'
    : blocked[0].verdict.judged === 'nothing'
      ? 'The gate could not judge this commit, and a gated project it cannot judge is blocked on\nevery machine, whatever failOpen says (ADR-0214). Overrides:'
      : blocked[0].integrity
        ? 'The verdict on this commit is the top level\'s; of a project below it only the evidence is\njudged, and evidence altered or removed is never committable (ADR-0182, ADR-0093). Overrides:'
        : 'Phase 1 is not done until preflight prints PASS. Overrides:';
process.stderr.write(`
${why}
  git commit --no-verify        the native escape hatch - git skips this hook, so nothing records it; say so in your reply
  ${gateOff.padEnd(29)} turn the gate off for ${blocked[0].project ? 'that project' : 'this repository'}, deliberately - recorded in ${folder}research/overrides.log${blocked[0].project ? ' (both paths from the repository\'s top level)' : ''}
`);
process.exit(1);
