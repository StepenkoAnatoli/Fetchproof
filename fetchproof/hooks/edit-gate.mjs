#!/usr/bin/env node
// hooks/edit-gate.mjs - the edit-time adapter (ADR-0012, E-05 semantics).
//
// Reads the runtime's PreToolUse payload on stdin and emits a permissionDecision, and beside
// an ask the reason as additionalContext (ADR-0222). The wire keys (`hookEventName`,
// `hookSpecificOutput`, `permissionDecision`, `additionalContext`) are the RUNTIME's
// protocol, not the kit's vocabulary: the kit does not get to rename them.
//
// Where it has no objection it prints nothing and exits 0, and the runtime's own permissions decide
// (`noObjection`, ADR-0298).
//
// It exits 0 and emits the wrapper rather than exiting 2. Exit 2 routes the same as
// deny with stderr as the reason, but a hook whose JSON fails schema validation used to
// be treated as a non-blocking error before v2.1.214 - emitting the wrapper is the
// correct side of that fix. `hard-block` stays behind editGate.mode.

import '../lib/require-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from '../lib/programs.mjs';
import { evaluate, isGated, gatedState, unreadableMarker, projectBelowTopState, isPhaseOneEdit, stdinIsReadable } from '../lib/gate.mjs';
import { loadConfig, editApproval, approvalCovers, landsAt } from '../lib/machine.mjs';
import { PATHS, REPOSITORY_NAMES, askingGit, parseJson, jsonFault } from '../lib/core.mjs';
import { printableLine, printableJson, printsAsTyped } from '../lib/render.mjs';

// An ask hands its reason to the agent too. By the kit's capture of the Claude Code hooks
// reference (research/raw/2026-09-20-hooks-reference-claude-code-docs-claude-20106b0f.md, the
// root corpus's E-23), `permissionDecisionReason` reaches the user and not the agent for an
// allow or an ask, and the agent only for a deny (:1596): in the default mode the agent learned
// the operator's answer and never which checks failed or the fix (independent audit 2026-11-04,
// FP-020 (F-1)). `additionalContext` is a PreToolUse field the same page adds to the agent's
// context beside the tool result (:1598, :900), so every ask carries the reason the operator is
// shown, word for word, after one sentence of fact - the page advises facts in that field, not
// instructions (:910). That the runtime honours it beside an ask is the document's word, not a
// live run. An allow carries none - this hook judges every edit in every repository on the
// machine - and neither does a deny, whose reason the agent reads already.
const ASKED = 'The Fetchproof edit gate asked the operator to approve this call rather than allowing it, '
  + 'and showed the operator this reason:';

// The JSON is written through printableJson (ADR-0218, decision 1): a reason names the folder judged as it is (below),
// which may hold a character `printable` escapes, and the JSON's text carries it as JSON's own escape, the value the
// runtime parses unchanged.
function emit(decision, reason) {
  process.stdout.write(`${printableJson(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
      ...(decision === 'ask' ? { additionalContext: `${ASKED}\n\n${reason}` } : {}),
    },
  }))}\n`);
  process.exit(0);
}

// No objection: "Exit code 0 with no output means the hook has no decision to report, so the tool call continues through the
// normal permission flow" (docs/decisions/2026-11-09-edit-hook-on-failure/research/raw/2026-11-09-hooks-reference-claude-code-docs-claude-20106b0f.md:460,
// and the live page on 2026-12-24). It answered `allow` instead, which skips the operator's permission prompt: with the kit installed,
// Claude Code no longer asked before an edit in any folder, its own settings and this gate's files among them (the review from six
// points of view, 2026-12-24, F-1; ADR-0298).
const noObjection = () => process.exit(0);

// Started from a terminal, with nothing piped in, there is no payload: reading would wait for an
// end of file that never comes (break-test PR #185, 2026-10-01 - alive with no output ten seconds
// later on a held pty). The same question bin/gate.mjs asks; a terminal carries nothing to judge.
if (!stdinIsReadable()) {
  process.stderr.write('edit gate: stdin is a terminal, so there is no payload to judge - allowing\n');
  noObjection();
}

// The machine's posture decides what a gate does when it cannot judge (ADR-0020), and the edit
// gate had allowed both such cases - a payload it could not read, an error inside the verdict -
// whatever the posture, `failOpen: false` included (independent audit 2026-11-04, FP-006). A
// fail-open machine still allows them with a note; a fail-closed one answers as a failing verdict
// does, in the configured mode.
const failOpen = () => loadConfig().failOpen !== false;
const failClosed = (why) => {
  const mode = loadConfig().editGate.mode;
  if (mode === 'off') noObjection();
  emit(mode === 'hard-block' ? 'deny' : 'ask', `Research gate: ${why}, and this machine is fail-closed `
    + '(failOpen: false), so the edit is not allowed unjudged.');
}

let payload = {};
try {
  // By its place alone: the payload holds the edit's text, which can hold a key, and JSON.parse's words quote it (ADR-0303).
  const sent = fs.readFileSync(0, 'utf8') || '{}';
  try { payload = parseJson(sent); } catch { throw new SyntaxError(`it stops being JSON ${jsonFault(sent)}`); }
  // JSON that parses to something other than an object is no payload either: the hook cannot tell
  // which file the call edits, so it is answered as one that does not parse. It was read as {} and
  // judged by the cwd - "not a gated project" in an ungated folder, under hard-block on a fail-closed
  // machine too (the phase-2 review of the gates and hooks, 2026-11-10, F8).
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const kind = payload === null ? 'JSON null' : Array.isArray(payload) ? 'a JSON array' : `a JSON ${typeof payload}`;
    throw new TypeError(`it parses to ${kind}, not to an object`);
  }
} catch (err) {
  // A payload shape that changes upstream must not block the operator's work on a fail-open
  // machine. A fail-closed one does not allow it unjudged anywhere: with no payload the hook
  // cannot tell which file the call edits, and research/raw/ and GATE_OFF are denied even on a
  // passing gate, in whichever project the file is.
  if (failOpen()) {
    process.stderr.write(`edit gate: unparsed payload (${printableLine(err.message)}) - allowing\n`);
    noObjection();
  }
  process.stderr.write(`edit gate: unparsed payload (${printableLine(err.message)}) - not allowing (failOpen: false)\n`);
  failClosed(`the edit gate could not read this call's payload (${printableLine(err.message)}), so it cannot tell which file the call edits`);
}

// Valid JSON that is not an object (`null`, a number, an array) is no payload, and only a
// string is a path: either had crashed the hook with a raw stack on every Edit (2026-09-29,
// Arena break test). The first is answered above, as a payload that does not parse is.
const pathOf = (value) => (typeof value === 'string' && value ? value : '');
const cwd = path.resolve(pathOf(payload.cwd) || pathOf(payload.project_dir) || process.cwd());

// A directory is judged within the repository it is in: that top level is where git runs the
// commit gate. Looking only at the cwd found no markers in src/ and allowed every edit there as
// "not a gated project" (found 2026-09-27). Not a search: git names the one repository this
// directory belongs to, and outside a repository the cwd is all there is.
//
// The question is about THIS directory, so git answers it from the directory alone. GIT_DIR,
// GIT_WORK_TREE and their kin override the cwd in every git child, and an editor process can
// carry them from wherever it was started: git then named another repository, whose top level
// is no ancestor of the cwd, and the hook allowed code as "not a gated project" - the gate
// failing open (found 2026-09-28, Arena break test 6). GIT_CEILING_DIRECTORIES is kept: it is
// the operator's own limit on discovery, not another repository's name. Nor is git's answer
// taken from where GIT_REDIRECT_STDERR sends it: under `2>&1` "not a git repository" was read as
// no reason at all, a repository git would not name, and a Write into a gated project that is in
// no repository was denied on a fail-closed machine (the phase-2 review of the tests and harness,
// round 7, 2026-12-23, finding 8; ADR-0296).
// The repository top level `dir` is in, spelled as `dir` spells it, or null outside one. git
// names the top level by its real path (macOS: /private/tmp for /tmp; Windows: the long name
// where the cwd may carry an 8.3 one, C:\Users\RUNNER~1). Walk up from `dir` to the same
// directory instead, so the root keeps the spelling the targets use. The native realpath is
// the one that expands 8.3 names, and Windows compares without case.
//
// A git that answers and will not name the repository - one it refuses to work in, such as one another account owns
// ("detected dubious ownership": a WSL or network share, an admin share), or one it cannot read - is kept apart from
// "not a git repository", in `refused`, with the first line it said: such a folder had read as outside every
// repository, and a file there outside the cwd's project as no project's (the phase-2 review of the gates and hooks,
// round 3, 2026-11-15, finding 7). Asked in the C locale, so git says it in its own words in any language. A folder with
// no work tree - a repository's .git, a bare repository - is no refusal: git names the repository there and has no top
// level to give ("this operation must be run in a work tree", builtin/rev-parse.c), so it reads as before, outside every
// work tree; read as refused, a Write into another repository's .git or a bare mirror below a passing gated project was
// denied on a fail-closed machine, and allowed from inside it (the same review, round 4, finding 6; ADR-0214).
//
// That answer is no work tree only where git also says the folder is inside the repository's own folder
// (`--is-inside-git-dir`): git gives it in the work tree of a repository whose config says core.bare=true too, a work
// tree git will not work in, and read as none there a Write of code, of a capture or of research/GATE_OFF from a cwd
// outside the project was allowed as no project's (round 5, 2026-11-27, finding 2). And under safe.bareRepository=explicit
// git will not use a bare repository it finds ("cannot use bare repository", setup.c), which is no work tree where its
// config names none (core.worktree): read as refused, a Write into a bare mirror below a passing gated project was denied
// from outside it again (the same review, finding 6). A gitdir that names its work tree by core.worktree stays refused.
const askGit = (dir, args) => execFileSync('git', args, { cwd: dir, env: { ...askingGit(REPOSITORY_NAMES), LC_ALL: 'C' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 });
function noWorkTree(dir, said) {
  if (said.includes('must be run in a work tree')) {
    try { return askGit(dir, ['rev-parse', '--is-inside-git-dir']).trim() === 'true'; } catch { return false; }
  }
  const bare = /cannot use bare repository '(.*)' \(safe\.bareRepository/.exec(said);
  if (!bare) return false;
  try {
    askGit(dir, ['config', '--file', path.join(bare[1], 'config'), '--get', 'core.worktree']);
    return false;
  } catch (error) {
    return error?.status === 1;
  }
}
const refused = new Map();
function repositoryTop(dir) {
  try {
    const top = askGit(dir, ['rev-parse', '--show-toplevel']).trim();
    const real = (p) => {
      try { return fs.realpathSync.native(p); } catch { /* fall through */ }
      try { return fs.realpathSync(p); } catch { return path.resolve(p); }
    };
    const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    const target = real(top);
    for (let d = dir; ; d = path.dirname(d)) {
      if (same(real(d), target)) return d;
      if (path.dirname(d) === d) break;
    }
  } catch (error) {
    const said = String(error?.stderr ?? '').trim();
    if (typeof error?.status === 'number' && !said.includes('not a git repository') && !noWorkTree(dir, said)) {
      refused.set(dir, said.split('\n')[0].trim() || `an exit of ${error.status} from git`);
    }
  }
  return null;
}
const within = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

// A marker the filesystem would not show - a research/ this user may not search (EACCES, EPERM),
// an I/O error - is not "no marker": isGated answers null, and the edit gate cannot tell whether
// the project is gated. It had answered "not a gated project", the allow direction, on a
// fail-closed machine too (independent audit 2026-11-04, FP-033 (A-9)). The posture decides, as for
// every call the edit gate cannot judge (ADR-0214). Asked of the folder that would judge a call -
// the cwd's project, a file's repository top level - not of every folder above the file, so an
// unreadable research/ outside the repository decides nothing.
function gated(dir) {
  const state = gatedState(dir);
  return state.gated !== null ? state.gated : cannotTell(dir, state);
}
function cannotTell(dir, state, said = null) {
  const why = printableLine(said ?? `the edit gate could not tell whether ${dir} is a gated project (${unreadableMarker(state)})`);
  if (failOpen()) {
    process.stderr.write(`edit gate: ${why} - allowing\n`);
    noObjection();
  }
  process.stderr.write(`edit gate: ${why} - not allowing (failOpen: false)\n`);
  return failClosed(why);
}

// A call that names no file is judged by the cwd: the cwd when it is gated, else its repository's
// top level when that is (ADR-0053); outside a repository the cwd is all there is.
function projectRoot(dir) {
  if (gated(dir)) return dir;
  const top = repositoryTop(dir);
  return top && gated(top) ? top : dir;
}

// A file is judged by ITS project (#309, ADR-0182), the one the commit gate judges it by: its
// repository's top level when that is gated - the commit gate then asks a project below it for its
// integrity alone - and otherwise its nearest ancestor below the top that is a kit project
// (`isProjectBelowTop`: research/DISCOVERY.md and research/raw/, where one of the four markers
// had made a data folder in a repository without the kit gated). Judging by the cwd made the
// verdict depend on where the agent stood: from a monorepo's top level a Write to
// packages/a/src/app.js was "not a gated project", and from inside a failing project a Write to
// ~/.bashrc asked "the build is not ready". Never a search (ADR-0017): only the file's own
// ancestors are asked about, bounded by its repository - outside one, by the cwd's project -
// and git is asked only once some ancestor is gated at all.
//
// `guards` are EVERY project above the file within that bound, nearest first (`guardsOf`): the
// research/raw/ and GATE_OFF refusals hold for each of them, not only the one that judges. One
// allowed Write of research/research/plan.json had made research/ the nearest "project", and every
// later write to the real research/raw/ and research/GATE_OFF asked instead of being denied (review
// of #309, 2026-10-18). null: the file belongs to no project.
//
// A folder below the top level whose research/ could not be looked at had read as no project, and
// with none above it the edit was "not a gated project", on a fail-closed machine too (a finding of
// fixing FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214). It may be the project that
// judges the file, so it is `unsure` (ADR-0235): the farthest such folder below the nearest project -
// for a file inside a research/ that cannot be read, every folder between is unreadable because that
// one is. The walk still goes on to a project above it, whose verdict stands; below a gated top
// level, which judges alone (ADR-0182), it decides nothing.
//
// A bound whose own research/ could not be looked at judges nothing: the posture decides what the
// file would be (ADR-0214, decision 4) - after the guards of the readable projects below it, which
// hold whatever the verdict. They had been skipped, the posture asked as soon as the bound was met,
// and a capture typed into packages/a/research/raw/ below such a top level was allowed with a note on
// a fail-open machine (the phase-2 review of the gates and hooks, 2026-11-10, F3). Such a target
// carries `guards` and the bound as `unsure`, and no `root`. The bound is among the guards: a write
// into its own research/raw/ or of its research/GATE_OFF lands in a folder that is a gate marker, so
// the bound is a gated project or becomes one, and those two had gone on to the posture, allowed with
// a note on a fail-open machine (the phase-2 review of the gates and hooks, round 2, 2026-11-13, R4).
function projectsOf(file) {
  const ancestors = ancestorsOf(file);
  // A folder whose markers could not be looked at (null) may be the one that judges the file, so
  // it does not end the walk here; whether it decides anything is asked of the bound below.
  if (!ancestors.some((d) => isGated(d) !== false)) return null;
  const existing = existingAbove(file);
  const repository = repositoryTop(existing);
  const bound = repository ?? cwdBound(file);
  const guards = guardsOf(file, existing, repository, bound);
  if (bound === false) return { guards, unsure: { dir: cwd, state: gatedState(cwd) } };
  if (!bound) {
    // In a repository git would not name (`refused`), outside the cwd's project, the file had belonged to no project and
    // was allowed as "not a gated project". What it would be is the posture's, as for a bound that cannot be looked at
    // (ADR-0214, amended 2026-11-15).
    const why = refused.get(existing);
    return why ? { guards, unsure: { dir: guards[0] ?? existing, state: null,
      why: `the repository ${existing} is in is one git would not name - ${why} - so the edit gate could not tell which project judges this file` } } : { guards };
  }
  const top = gatedState(bound);
  if (top.gated === null) return { guards, unsure: { dir: bound, state: top } };
  if (top.gated) return { root: bound, guards, unsure: null };
  let unsure = null;
  for (const d of ancestors) {
    if (d === bound || !within(bound, d)) continue;
    const state = projectBelowTopState(d);
    if (state.project) return { root: d, guards, unsure };
    if (state.project === null) unsure = { dir: d, state };
  }
  return { guards, unsure };
}
function ancestorsOf(file) {
  const ancestors = [];
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    ancestors.push(d);
    if (path.dirname(d) === d) return ancestors;
  }
}
function existingAbove(file) {
  let existing = path.dirname(file);
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  return existing;
}
// Every folder above the file that is a kit project, nearest first: `bound`, the folder that judges, by any of the four markers;
// any other as a project below a top level (ADR-0182). In a repository, none above its top level. In none, the project a file is
// in guards it from wherever the session stands: `new-project` makes one without git, and a capture typed into its research/raw/
// from a folder beside it was no project's (Fable's review, 2026-12-24, F-82; ADR-0182, amended). Where git would not name the
// repository and no bound is known, each by any marker.
function guardsOf(file, existing = existingAbove(file), repository = repositoryTop(existing), bound = repository ?? (within(cwd, file) ? cwd : null)) {
  const byMarker = (d) => (bound ? path.relative(bound, d) === '' : refused.has(existing));
  return ancestorsOf(file).filter((d) => (!repository || within(repository, d))
    && (projectBelowTopState(d).project || (byMarker(d) && isGated(d) !== false)));
}
let cwdProject;
const cwdRoot = () => (cwdProject ??= projectRoot(cwd));
// Outside a repository the cwd's project bounds the walk; a cwd whose own markers could not be looked
// at is that bound, unknown, as a repository's top level can be. A file outside such a cwd stays the
// posture's, as it was when the cwd's project was asked first: `false`, and the caller carries the cwd
// as `unsure` - after the guards of the call's other targets, which the posture had come before.
//
// By its real path too: a file can be named so from a session that reached the folder by a link, a subst drive or a short name
// (C:\Users\RUNNER~1), and `judgedWhereItLands` asks of one. It was no project's then, so code of a failing project got no question, and
// `editGate.approve` approved nothing there (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 1; ADR-0298).
function cwdBound(file) {
  if (gatedState(cwd).gated !== null) return [cwdRoot(), lands(cwdRoot())].find((root) => within(root, file)) ?? null;
  return within(cwd, file) ? cwd : false;
}

// The files this call edits, each with the project that judges it. Every target must be phase-1
// work to pass unjudged; a call that names no file is judged by the cwd, as it always was.
const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
const targets = [input.file_path, input.notebook_path].filter((t) => typeof t === 'string' && t)
  .map((t) => path.resolve(cwd, t));
// `at` is where a write to the file lands. The two refusals below compared the path as it was spelled, and a link in the
// project, which a clone can carry, or a name Windows reads as another led past them: `research/TODO.md`, a link to a GATE_OFF
// not there yet, was phase-1 work (Fable's review, 2026-12-24, F-81; ADR-0182, amended). So they hold for both paths, and for
// every project above either; git is asked of the second only where it is such a place's.
const lands = (p) => landsAt(p, { unsure: true })?.at ?? p;
// In any letter case, on every platform: Windows and macOS open a name in any, and so does Linux on a Windows drive (WSL), where a
// Write of research/gate_off turned both gates off (the phase-2 review of the gates, the config and the install, round 6,
// 2026-12-25, finding 30).
const holds = (place, file) => within(place.toLowerCase(), file.toLowerCase());
const placed = targets.map((file) => {
  const at = lands(file);
  const refusedAt = at !== file && ancestorsOf(at).some((d) => [PATHS.raw, PATHS.gateOff].some((rel) => holds(path.resolve(d, rel), at)));
  const found = projectsOf(file);
  return { ...found, file, at, guards: [...(found?.guards ?? []), ...(refusedAt ? guardsOf(at) : [])] };
});
const judged = targets.length
  ? placed.filter((t) => t.root)
  : (isGated(cwdRoot()) ? [{ file: null, root: cwdRoot(), guards: [] }] : []);
// A folder a target may belong to and the gate could not look at: a deny or an ask from the
// projects found still stands, and an allow is the posture's to give (ADR-0235).
const unsure = placed.find((t) => t.unsure)?.unsure ?? null;
// A call of a tool the kit registers this hook for (`MATCHER` in lib/installer.mjs) that names no
// file is judged by the cwd, and what that does not allow stands; what it allows is the posture's,
// since the hook cannot tell which file the call edits, and research/raw/ and GATE_OFF are denied
// whatever the verdict. It was allowed whenever the cwd allowed it, "not a gated project" in an
// ungated folder, on a fail-closed machine too (the phase-2 review of the gates and hooks,
// 2026-11-10, F8). Another tool's call names no file of its own, and is judged by the cwd as before.
// A payload that names no tool - `tool_name` absent, empty or not text, as an upstream rename of the
// payload's keys or an empty stdin leaves it - is no other tool's call: it cannot say it edits no
// file, so it is answered as a file tool's call naming no file is. It was "another tool's call", and
// its cwd's allow was the answer, "not a gated project" under hard-block on a fail-closed machine for
// a Write the same call names under Claude Code's keys is denied (the phase-2 review of the gates and
// hooks, round 2, 2026-11-13, R2).
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const namesTool = typeof payload.tool_name === 'string' && payload.tool_name !== '';
const unnamed = !targets.length && (!namesTool || FILE_TOOLS.includes(payload.tool_name));
function cannotName() {
  const why = namesTool
    ? `this ${payload.tool_name} call names no file (no tool_input.file_path or notebook_path), so the edit gate cannot tell which file it edits`
    : 'this call names no tool and no file (no tool_name, no tool_input.file_path or notebook_path), so the edit gate cannot tell which file it edits';
  if (failOpen()) {
    process.stderr.write(`edit gate: ${why} - allowing\n`);
    noObjection();
  }
  process.stderr.write(`edit gate: ${why} - not allowing (failOpen: false)\n`);
  return failClosed(why);
}
// `editGate.approve` (ADR-0298) answers `allow` for a call whose every file was judged here and is one an approval covers: a project's,
// and none that decides permissions or the gates. Not in a project whose own switch is off, and not where any of it cannot be told.
// The kit is the one this hook's registration names, as it is spelled there.
function approves() {
  try {
    return targets.length > 0 && editApproval(path.resolve(process.argv[1], '..', '..')) === '' && !placed.some((t) => t.guards.some(offSwitched))
      && targets.every((file) => approvalCovers(file, { cwd })) && placed.every(judgedWhereItLands);
  } catch { return false; }
}
// Judged by the project it is in where the write lands, asked again: not one below a project that judged nothing (a folder new-project made,
// before `git init`, from its src/), one a link leads to in another project, one that is phase-1 work by a link's name alone, nor one git named
// a repository for only the second time it was asked (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25,
// finding 28; ADR-0298, amended). It is asked for an approval alone: without one the verdict stands as it was.
function judgedWhereItLands(t) {
  if (!t.root && t.guards.length) return false;
  if (t.root && isPhaseOneEdit(t.root, t.file) && !isPhaseOneEdit(lands(t.root), t.at)) return false;
  const there = projectsOf(t.at);
  return !there?.unsure && (there?.root ? lands(there.root) : '') === (t.root ? lands(t.root) : '');
}
const allow = (reason) => {
  if (unsure) cannotTell(unsure.dir, unsure.state, unsure.why);
  if (unnamed) cannotName();
  if (approves()) emit('allow', reason);
  noObjection();
};

// research/raw/ is written by the collector and nothing else: captures and the ledger are
// fetched, never typed (AGENTS.md), and a ledger line forged with a correct hash and chain
// link would pass preflight. So an edit there is denied whatever the verdict - only the
// two deliberate off-switches, editGate.mode=off and research/GATE_OFF, let it through. Asked of
// every target before anything allows, a target no project judges included: below a bound the
// gate could not look at, the projects found still guard it (`projectsOf`).
const offSwitched = (root) => loadConfig().editGate.mode === 'off' || fs.existsSync(path.resolve(root, PATHS.gateOff));
function refuse(rel, words) {
  const inIt = (place, t) => holds(place, t.file) || holds(place, t.at);
  const t = placed.find((one) => one.guards.some((g) => !offSwitched(g) && [path.resolve(g, rel), lands(path.resolve(g, rel))].some((place) => inIt(place, one))));
  if (t) emit('deny', `${words}${t.guards.some((g) => holds(path.resolve(g, rel), t.file)) ? '' : ` A write to ${printableLine(t.file)} lands there.`}`);
}
refuse(PATHS.raw, `${PATHS.raw}/ holds fetched evidence: captures and the hash-chained ledger are written only by `
  + `research.mjs, never by hand. Collect the page with research.mjs (it records the fetch), and put `
  + `your reading of it in ${PATHS.evidence}.`);
// GATE_OFF is an operator override, not phase-1 research. Creating it through Write
// had disabled both gates before any failing verdict was judged (2026-10-10 audit).
// Descendants count too: creating GATE_OFF/note creates the directory that existsSync
// accepts as the override. Keep the same deliberate off-switches as the raw guard.
refuse(PATHS.gateOff, `${PATHS.gateOff} is an operator override that disables both gates, not phase-1 research. `
  + 'Ask the operator to choose an override; close the unknowns with fetched evidence to pass the gate.');

if (!judged.length) allow('not a gated project');
const owed = judged.filter((t) => !t.file || !isPhaseOneEdit(t.root, t.file));
if (!owed.length) {
  allow('phase-1 work: research/ and the project\'s own scaffolding are what phase 1 edits');
}

let verdict;
let judgedBy;
try {
  // One verdict per project the edit touches; the first that does not allow decides.
  for (const root of new Set(owed.map((t) => t.root))) {
    verdict = evaluate(root, { gate: 'edit' });
    judgedBy = root;
    if (!verdict.allow) break;
  }
} catch (err) {
  if (failOpen()) {
    process.stderr.write(`edit gate: internal error (${printableLine(err.message)}) - allowing\n`);
    noObjection();
  }
  process.stderr.write(`edit gate: internal error (${printableLine(err.message)}) - not allowing (failOpen: false)\n`);
  failClosed(`the edit gate failed (${printableLine(err.message)}) and could not judge this call`);
}

// The verdict's reason prints as one line of `printableLine` wherever this hook hands it on - an allow's, the one below - as
// it does on the commit gate's lines (ADR-0218, amended).
if (verdict.allow) allow(printableLine(verdict.reason));

const mode = loadConfig().editGate.mode;
if (mode === 'off') noObjection();

// Named when it is not where the agent stands: the verdict, and its fix, are that project's. The reason, its fix and its
// findings quote what the gate judged - a finding's detail the files it read - and the runtime shows them to the operator
// and hands them to the agent as they are, so each prints as one line of `printableLine` (ADR-0218, amended). The folder
// is where the fix is run, so it is named as it is: escaped, a folder spelled with a zero-width space was named as one
// that is not there (the phase-2 review of the CLI output and escaping, 2026-11-10, F4's neighbour). One holding a
// character that ends a line, drives a terminal, reorders what it shows or is hidden text cannot be named so
// (`printsAsTyped`), and is named escaped, saying so (ADR-0218, amended 2026-11-13): a run of tag characters in the
// folder's name, ASCII no one sees, stood raw in the reason the operator is shown and the context the agent is handed
// (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 3).
const judgedAt = (dir) => (printsAsTyped(dir) ? dir : `${printableLine(dir)} (named escaped: the folder's name holds a character `
  + 'that ends a line, drives a terminal, reorders what it shows or hides text)');
const lines = [
  'Research gate: the build is not ready.',
  ...(path.resolve(judgedBy) !== cwd ? [`Judged by the project at ${judgedAt(judgedBy)}, which this edit belongs to; run its fix there.`] : []),
  '',
  printableLine(verdict.reason),
  '',
  ...verdict.findings.slice(0, 5).map((f) => `  ${f.check}/${f.rule}: ${printableLine(f.detail ?? '')}`),
  '',
  `Close the unknown with fetched evidence, then: ${printableLine(verdict.fix)}`,
];
emit(mode === 'hard-block' ? 'deny' : 'ask', lines.join('\n'));
