// installer.mjs - installs the two gates, records and restores prior state (ADR-0012).
//
// The commit gate is one machine-wide `core.hooksPath`. The edit-time gate is one
// registration in the runtime's settings file - and the installer recognises a
// registration left at a RETIRED hook name, replaces it rather than adding a second,
// and reports the repair. A stale entry beside a new one, or a registration pointing at
// a hook file that no longer exists, is a gate that silently gates nothing.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  exists, readText, writeText, ensureDir, readJson, today, parseJson, jsonProblem, isDirectory, readMachineFile, linkedTo,
  leadsOut, leadsOutRefusal, relative, removeFile, homeDir, ungrouped,
} from './core.mjs';
import {
  KIT_HOME, EDIT_GATE_HOOK, RETIRED_EDIT_GATE_HOOKS, SKILL_NAME,
  RUNTIME_ANCHORS, movedRuntimeFolder, machineHooks, conditionalHooks, hooksReadAfter, setHooksPath, setPreviousHooksPath, PREVIOUS_HOOKS_KEY, repositoryHooksPath, sameHooksFolder, shownHooksPath, runtimePaths, skillRoots, readInstallState, installingInto, writeInstallState,
  loadConfig, ROLES, namesHook, repoTopLevel, runGit, gitFailure, INSTALL_STATE_PATH, askedOf, configPath,
} from './machine.mjs';
import { KIT_ROOT, HOOK_MODE, hookExecutability } from './scaffold.mjs';
import { GATE_REST_S } from './gate.mjs';
import {
  KIT_MARKERS, RECORD, SKILL_SET_DIR, acts, judging, keepChanged, keptIn, listTree, planSkill, planTree, writeRecord, writeTree,
} from './shipped.mjs';

export const MATCHER = 'Edit|Write|MultiEdit|NotebookEdit';

/**
 * The edit hook's `timeout` on a machine whose failures block, in seconds - the unit Claude Code
 * reads it in; unset, a command hook gets 600 (the hooks reference captured in
 * docs/decisions/2026-11-09-edit-hook-on-failure, E-01). The bound the commit hook's watchdog gives
 * the same verdict by default (`GATE_REST_S`), so a project whose commits can be judged can be
 * edited, and doctor's `gate-watchdog` warning, at half that bound while FETCHPROOF_GATE_TIMEOUT is
 * unset, comes before either is reached. Measured on the operator's PC with its CPU loaded by another
 * run: the hook took 0.4 s outside a gated project and at most 5.3 s over this repository's corpora
 * (ADR-0245).
 */
export const EDIT_GATE_TIMEOUT_S = GATE_REST_S;

/** The Claude Code version the hooks reference names for `onFailure` (ADR-0245). */
export const ON_FAILURE_SINCE = 'v2.1.295';

/**
 * The failure fields the edit hook is registered with on a machine: `onFailure: "block"` and
 * `timeout` where a hook that crashes or stalls must not let the edit through - `failOpen` false,
 * the gate not off - and none elsewhere, which leaves Claude Code's own default (the owner's
 * decision of 2026-11-08, D3 a; ADR-0245). Under `editGate.mode: off` the hook allows every call,
 * one it cannot judge included, so a crash there must not block either. By the hooks reference a
 * hook fails when it cannot start, exits other than 0 or 2, times out, or prints JSON that cannot
 * be parsed or validated, and `"block"` then blocks the tool call as exit 2 does.
 */
export function failureFields({ failOpen, mode } = {}) {
  return failOpen === false && mode !== 'off' ? { onFailure: 'block', timeout: EDIT_GATE_TIMEOUT_S } : {};
}

/**
 * Why a settings file that PARSES is still refused. Named so the reason reaches the
 * operator's terminal rather than being inferred from a stack trace (see
 * `knownHookShape`).
 */
const UNFAMILIAR_SHAPE = 'hooks.PreToolUse is not the shape this installer walks';

// ---------------------------------------------------------------- the commit gate

/**
 * The hooks that judge a commit: pre-commit, and pre-merge-commit and pre-applypatch, which run it for the commits of a
 * merge and of git am (ADR-0277). git skips each one it cannot execute (githooks(5)), so the install makes all three
 * executable and doctor asks all three (the phase-2 review of the gates and hooks, round 4, 2026-11-15, finding 10).
 */
export const JUDGING_HOOKS = Object.freeze(['pre-commit', 'pre-merge-commit', 'pre-applypatch']);

export function installCommitGate({ kitHome = KIT_HOME, env = process.env, dryRun = false, gitPaths = {}, cwd = process.cwd() } = {}) {
  const dir = path.join(kitHome, 'githooks');
  const machine = machineHooks({ cwd, ...gitPaths });
  const previous = machine.lines.at(-1)?.value ?? null;
  const hook = path.join(dir, 'pre-commit');
  // The repository the operator stands in, if it is one, may set its own `core.hooksPath` -
  // husky does - and git runs that folder, not the machine-wide one, so the gate installed
  // here would never run HERE. The installer read
  // and wrote only the global path and said "installed" (outside review, 2026-10-02, three
  // rounds); the displacement was found at check time, by doctor or preflight, if at all. It
  // is reported at install time now, and the install still goes through: the gate is machine
  // state, and every other repository gets it (ADR-0131). Not recorded in research/overrides.log
  // from here - the installer is not a check, and doctor records it when it judges the project.
  // With the scope git holds it in, so the unset install-hooks prints is the one that removes it: a value set for one
  // worktree is not the local scope's (the phase-2 review of the gates and hooks, round 3, 2026-11-15, finding 10). Only
  // the value git runs, and not where it names the folder this install sets, which is the gate (round 4, finding 7).
  // A folder a conditional include names for this repository displaces it too, where git reads it after the install's line.
  const own = repositoryHooksPath(cwd, { ...gitPaths, machineWide: dir });
  const covered = own ? null : hooksReadAfter({ ...gitPaths, cwd }, { here: true });
  const displaced = own ? { cwd, local: own.value, scope: own.scope }
    : covered && !ownGate(covered.value, dir, gitPaths) ? { cwd, local: covered.value, scope: covered.scope, file: covered.file } : null;
  // The precondition is checked BEFORE the dry run answers. A dry run is the answer an
  // operator trusts INSTEAD of running the thing, so it has to report the refusal the real
  // run would give rather than preview a hooksPath that would never be set (found
  // 2026-10-01, break-test: `--dry-run` printed "would set core.hooksPath=..." and exited 0
  // on a machine with nothing deployed, while the real run exited 1 and set nothing).
  if (!exists(hook)) return { ok: false, dryRun, reason: `${hook} is not deployed - run bin/install.mjs first` };
  // And git has to be able to write its global config (#363). Every reader above folds a failure
  // into "unset", so with a global gitconfig git cannot parse the install read nothing, set
  // nothing, and said "installed" with exit 0 - the dry run promising the same. Asked of the dry
  // run too, for the reason above.
  const refusal = globalConfigRefusal(gitPaths) || (machine.ok ? '' : gitFailure(machine));
  if (refusal) return { ok: false, dryRun, reason: `${refusal} - the commit gate cannot install` };
  // And git has to read the line this install writes last: a folder a file included below it names is the one git runs, and the install
  // said "installed" over it (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 18).
  const outranked = hooksOutranked({ dir, gitPaths: { cwd, ...gitPaths } });
  if (outranked) return { ok: false, dryRun, reason: `${outranked} - the commit gate was not installed` };
  // The install state is read before anything is written, and one that is there and cannot be read - or does not
  // parse - refuses the install (ADR-0252, amended): read as no state, the hooks folder the install replaced was
  // recorded as none, in the state and in git, and the operator's own hooks no longer ran. Refused for the dry run
  // too, as the real run refuses.
  const { state, refusal: unread } = installState(env);
  if (unread) return { ok: false, dryRun, reason: `${unread} The commit gate was not installed.` };
  // `ok: true` on the preview as well, so the result has one shape whichever way it went and
  // a caller can ask `result.ok` without knowing whether it was a dry run.
  if (dryRun) return { ok: true, dryRun: true, would: dir, previous, displaced };
  if (process.platform !== 'win32') {
    for (const name of JUDGING_HOOKS) { try { fs.chmodSync(path.join(dir, name), HOOK_MODE); } catch { /* best effort */ } }
  }

  // git's record of the replaced folder first, then core.hooksPath: a stop between the two leaves the operator's folder running and
  // recorded. Written the other way round, it left the folder named nowhere, and a record git refused was not seen, so the install said
  // done and the folder's hooks no longer ran (the same review, finding 11). Both checked before the install state is touched: a state
  // recording a gate git never set made a later `--uninstall` say the kit had not set it.
  const replaced = replacedFolder(machine.lines, state, { own: dir, gitPaths, cwd });
  const recorded = runGit(['config', '--global', '--get', PREVIOUS_HOOKS_KEY], gitPaths);
  // Whether a line of the operator's own stands where the gate's goes, for the uninstall; over the kit's own line, what the install before it said.
  const typed = runGit(['config', '--global', '--get', 'core.hooksPath'], gitPaths).out;
  const wroteOver = [dir, state.hooksPath].some((gate) => ownGate(typed, gate, gitPaths)) ? state.wroteOver : typed !== undefined;
  const noted = setPreviousHooksPath(replaced, gitPaths);
  const set = noted.ok ? setHooksPath(dir, { scope: 'global', ...gitPaths }) : noted;
  // Asked again now the line is there: in a [core] section that holds nothing else, which git does not list, it stands higher than foreseen.
  const still = set.ok ? hooksOutranked({ dir, gitPaths: { cwd, ...gitPaths } }) : '';
  if (!set.ok || still) {
    if (still) setHooksPath(null, { scope: 'global', ...gitPaths });
    if (noted.ok) setPreviousHooksPath(recorded.ok ? recorded.out : null, gitPaths);
    return { ok: false, reason: still ? `${still} - the commit gate was not installed` : set.missing ? gitFailure(set) : `git config --global failed: ${set.message}` };
  }
  writeInstallState({ ...state, kitHome, hooksPath: dir, previousHooksPath: replaced, wroteOver }, env);
  return { ok: true, hooksPath: dir, previous, executable: hookExecutability(hook), displaced };
}

/**
 * Why git cannot write its global config, or '' when it can (#363) - asked before an install or an
 * uninstall answers, its dry run included. `git --version` fails on a global config git cannot
 * parse, but runs on one that is a directory (`git config --global --list`: "Permission denied")
 * or whose `.lock` another git holds (only the write fails: "could not lock config file"), and a
 * dry run there promised a gate the real run could not set. A global config that does not exist
 * yet is a fresh machine: git cannot list it, and creates it on the write. Judged by the file's
 * existence, not by git's wording, which is translated.
 */
function globalConfigRefusal(gitPaths = {}) {
  const env = gitPaths.env ?? process.env;
  const version = runGit(['--version'], gitPaths);
  if (!version.ok) return gitFailure(version);
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const files = env.GIT_CONFIG_GLOBAL
    ? [env.GIT_CONFIG_GLOBAL]
    : [path.join(home, '.gitconfig'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'git', 'config')];
  const held = files.find((file) => exists(`${file}.lock`));
  if (held) return `${held}.lock exists - another git is writing the global config, or one stopped part-way; remove the lock once no git is running`;
  const list = runGit(['config', '--global', '--list'], gitPaths);
  if (!list.ok && files.some((file) => exists(file))) return `git cannot read its global config: ${list.message}`;
  return '';
}

/**
 * The install state the installer writes back, read once, before anything is written: `{ state }` (`{}` for
 * none), or `{ refusal }`, the words of `FILE_UNREADABLE`, for a state that is there and cannot be read, and of
 * `INSTALL_STATE_UNPARSED`, for one that is there and does not parse to an object (`readInstallState`'s `strict`,
 * ADR-0252 and its amendment of 2026-11-13). A writer that read such a state as none wrote it back without the
 * hooks folder the install replaced, the projects bound and the skill hashes it records.
 */
function installState(env) {
  try {
    return { state: readInstallState(env, { strict: true }) ?? {}, refusal: '' };
  } catch (err) {
    if (err?.code !== 'FILE_UNREADABLE' && err?.code !== 'INSTALL_STATE_UNPARSED') throw err;
    return { state: null, refusal: err.message };
  }
}

/**
 * The hooks folder a gate of the kit's stands in for, or null: what an install records, in the install state and in git alike, and
 * what an uninstall restores (ADR-0112, amended). It is the folder git runs, `running`, unless that is a gate of the kit's: this one,
 * `own`; the one the state says the kit set; or another copy, which doctor says to unset and the install state brought back, so that
 * its outdated checks blocked commits again (the operator's machine, 2026-10-04; ADR-0141). Then it is the folder that gate hands on
 * to: git's record, which the hooks read (`hand-on.sh`), there or not, as its drive may be away; else the state's, while its folder is
 * there. The state's came first, so a folder set since the last install was forgotten, and a record the operator had corrected in
 * git, or unset as doctor says of a folder that is gone, came back (Fable's review, 2026-12-24, F-27 and F-87). Last, the folder a
 * line under the gate's names, in a file the install does not write over: an older kit recorded none for it (`machineHooks`, whose
 * `lines` these are). An empty value, with which an operator turns such a folder off, is recorded as it is. Where git runs no folder and
 * the state names no gate, git's record is a leftover. A record is kept as typed.
 */
export function replacedFolder(lines, state, { own, gitPaths, cwd = gitPaths.cwd ?? process.cwd() }) {
  const running = lines.at(-1)?.value;
  if (!running && !state.hooksPath) return running ?? null;
  const base = repoTopLevel({ ...gitPaths, cwd }) ?? cwd;
  const whose = (folder) => {
    const at = handOnState({ previous: folder && asGitReads(folder, gitPaths), base });
    return [own, state.hooksPath].some((gate) => ownGate(at.previous, gate, gitPaths)) ? 'kit' : at.state;
  };
  const theirs = (folder) => ['other', 'missing'].includes(whose(folder));
  const inGit = runGit(['config', '--global', '--get', PREVIOUS_HOOKS_KEY], gitPaths).out;
  return [running, inGit].find(theirs) ?? [state.previousHooksPath].find((folder) => whose(folder) === 'other')
    ?? (running === '' || inGit === '' ? '' : [lines.findLast(({ value }) => whose(value) !== 'kit')?.value].find(theirs) ?? null);
}

/** A hooks folder as git reads the value typed for it, `~` its home. */
function asGitReads(folder, gitPaths) {
  return /^[~%]/.test(folder) ? runGit(['-c', `${PREVIOUS_HOOKS_KEY}=${folder}`, 'config', '--type=path', '--get', PREVIOUS_HOOKS_KEY], gitPaths).out || folder : folder;
}

/** Is git's `core.hooksPath` value this kit's own gate folder, `own`, however it is spelled? */
function ownGate(hooks, own, gitPaths = {}) {
  return typeof hooks === 'string' && hooks !== '' && Boolean(own) && sameHooksFolder(asGitReads(hooks, gitPaths), own, gitPaths);
}

/**
 * Why git does not run the gate at `dir` whatever an install sets, or '': another file's folder is read after the install's line
 * (`hooksReadAfter`). The install's refusal, its preview's, and doctor's fix.
 */
export function hooksOutranked({ dir, gitPaths = {} }) {
  const later = hooksReadAfter(gitPaths);
  if (!later || ownGate(later.value, dir, gitPaths)) return '';
  return `${later.file} sets core.hooksPath to ${shownHooksPath(later.value)}, and ${later.into} includes that file below its [core] section, so git runs that folder whatever is set there: `
    + `move the [include] above [core] and run the install again, which records the folder and hands on to it`;
}

/**
 * WHAT the kit's hooks hand on to (ADR-0112): `none` / `missing` / `kit` / `other`.
 *
 * The install records the `core.hooksPath` it replaced, and every hook in githooks/ runs
 * that folder's hook after its own. On the maintainer's machine that folder was the previous
 * implementation's own githooks/ - two gates on every commit, the older one deciding on its
 * own rules, and on 2026-10-03 crashing ("number 0 is not iterable") and failing open after
 * the current gate had allowed. Recognised by the header this kit's pre-commit has carried since
 * the rename (ADR-0186); an older kit's header names the old kit and is not recognised, and that
 * kit's own uninstall removes it (the CHANGELOG's migration step 1). A folder with no pre-commit
 * hands nothing on and is nobody's
 * business. Pure, like doctor's `commitGateState`, for the same reason (ADR-0004). It lives
 * here, beside the install that writes the record, because the installer judges with it too
 * (ADR-0141); doctor re-exports it.
 */
export function handOnState({ previous: recorded, base = process.cwd() } = {}) {
  if (!recorded) return { state: 'none' };
  // A relative folder is git's to resolve, from the repository's top level, where it runs its
  // hooks: doctor resolved `.custom-hooks` against its own working directory and from a
  // subdirectory called a working hand-on missing (outside audit, 2026-10-03).
  const previous = path.isAbsolute(recorded) ? recorded : path.resolve(base, recorded);
  if (!isDirectory(previous)) return { state: 'missing', previous };
  const hook = path.join(previous, 'pre-commit');
  const head = (readText(hook, '') ?? '').split('\n').slice(0, 3).join('\n');
  if (/fetchproof commit gate/.test(head)) return { state: 'kit', previous, hook };
  return { state: 'other', previous, hook: exists(hook) ? hook : null };
}

export function removeCommitGate({ kitHome = KIT_HOME, env = process.env, gitPaths = {}, dryRun = false } = {}) {
  // A state that is there and cannot be read, or does not parse, refuses the uninstall (ADR-0252, amended): read as
  // none, the gate the kit set was "not the kit's", left in place, and the state written back holding nothing else.
  const { state, refusal: unread } = installState(env);
  if (unread) return { ok: false, dryRun, reason: `${unread} The commit gate was not removed.` };
  // Restored only while core.hooksPath is still the kit's own folder. The kit may never
  // have set it (an install refused for want of a deployed hook), or the operator may have
  // changed it since - either way it is theirs, and "restoring" it deleted it
  // (found 2026-09-27: a machine's /opt/myhooks was unset by an uninstall).
  //
  // Read and written only where git can (#363): a global config git could not parse read as
  // "unset", and a held `.lock` failed the unset silently - either way the state was cleared while
  // core.hooksPath still named the kit's gate, and from then on the kit could not remove it.
  const refusal = globalConfigRefusal(gitPaths);
  if (refusal) return { ok: false, dryRun, reason: `${refusal} - the commit gate was not removed, and the install state is unchanged` };
  const read = machineHooks(gitPaths);
  if (!read.ok) return { ok: false, dryRun, reason: `${gitFailure(read)} - the commit gate was not removed, and the install state is unchanged` };
  const current = read.lines.at(-1)?.value;
  // With no record of the kit's gate in the state - moved aside, or deleted - the gate is still known by its path: this
  // kit's own githooks. Read as "not the kit's", the gate was left in place, exit 0 (round 6 of the phase-2 review of the
  // locks, 2026-11-13, F2). And by its line in any of the operator's own files, read last or not: a folder named in a file included
  // below it hid it, and it stayed there for good (the phase-2 review of the gates, the config and the install, round 6, finding 18).
  const own = path.join(kitHome, 'githooks');
  const ours = ({ scope, value }) => scope === 'global' && ownGate(value, state.hooksPath ?? own, gitPaths);
  const gates = read.lines.filter(ours);
  if (!gates.length) {
    // The preview answers before anything is written, on this branch as on the next: a dry
    // run that UNSET the installed gate was found on 2026-10-03 (outside audit) - `--dry-run`
    // was read after the uninstall had run.
    if (dryRun) return { ok: true, dryRun: true, restored: undefined, left: current ?? null };
    writeInstallState({ ...state, hooksPath: null, previousHooksPath: null, wroteOver: undefined }, env);
    return { ok: true, restored: undefined, left: current ?? null };
  }
  const previous = replacedFolder(read.lines, state, { own, gitPaths });
  // The folder takes the gate's place where the install wrote over a line of the operator's own, and else where git does not run it once the
  // gate's line is gone. What a conditional include says of the place this is typed in counts there only where the install is known to have
  // written over none: taken for the machine's, it left the folder set in no other repository, and the uninstall said "restored" (the last
  // review before the push, 2026-12-27, finding 5).
  const others = read.lines.filter((line) => !ours(line));
  const then = (others.length || state.wroteOver !== false ? others : machineHooks(gitPaths, ours).lines).at(-1)?.value;
  const still = then === previous || (then && ownGate(then, asGitReads(previous, gitPaths), gitPaths));
  // An older kit's record does not say whether the install wrote over a line, and that kit took a conditional include's folder for the
  // machine's: set in the gate's place, it ran in every repository. One such an include names is left to it, and the caller says so.
  const include = previous !== null && !still && state.wroteOver === undefined
    ? conditionalHooks(gitPaths).find(({ value }) => sameHooksFolder(value, asGitReads(previous, gitPaths), gitPaths)) : undefined;
  const back = previous === null || include || (still && !state.wroteOver) ? null : previous;
  const answer = include ? { restored: then ?? null, notSet: { folder: previous, file: include.file } } : { restored: previous };
  if (dryRun) return { ok: true, dryRun: true, ...answer };
  for (const { file } of gates) {
    const set = setHooksPath(file === gates.at(-1).file ? back : null, { file, ...gitPaths });
    if (!set.ok) return { ok: false, reason: `git config --global failed: ${set.message} - core.hooksPath still names the kit's gate, and the install state is unchanged` };
  }
  setPreviousHooksPath(null, gitPaths);
  writeInstallState({ ...state, hooksPath: null, previousHooksPath: null, wroteOver: undefined }, env);
  return { ok: true, ...answer };
}

// ---------------------------------------------------------------- the edit-time gate

/**
 * The runtime's settings file, read once: `absent`, `readable`, `repairable`, `unfamiliar` - `error` says why - or `unreadable`, a file that
 * is there and cannot be read (ADR-0252). Read as the empty text, a reading another program refused for a moment was `{}`
 * and `readable`: the install wrote the file back holding the kit's hook alone, the operator's other settings and
 * hooks gone and the dated backup written empty, and the uninstall, finding nothing left, deleted it (named not
 * covered by ADR-0252, the sweep of its class, 2026-11-10). `refusal` says, in any state, why the installer may not write it back
 * whole, or '' (`readMachineFile`): a report reads the file all the same.
 */
function readSettings(file) {
  const read = readMachineFile(file);
  return { refusal: read.refusal?.message ?? '', ...settingsIn(file, read) };
}

function settingsIn(file, { text, refusal }) {
  if (text === null) return { state: refusal ? 'unreadable' : 'absent', settings: {}, text: '' };
  try {
    const parsed = parseJson(text || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return knownHookShape(parsed)
        ? { state: 'readable', settings: parsed, text }
        : { state: 'unfamiliar', settings: {}, text, error: UNFAMILIAR_SHAPE };
    }
    return { state: 'unfamiliar', settings: {}, text, error: 'it holds no JSON object' };
  } catch {
    // By its place alone: the file's `env` can hold a key, and JSON.parse's words quote what stands there (`jsonProblem`).
    const error = `it ${jsonProblem(file, text)}`;
    // One known corruption is repairable: a stray line of prose. Anything else is refused.
    const repaired = text.split(/\r?\n/).filter((line) => !/^[A-Za-z][^"{}[\]:,]*;?-?\s*$/.test(line.trim()) || !line.trim()).join('\n');
    try {
      const parsed = parseJson(repaired || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && knownHookShape(parsed)) {
        return { state: 'repairable', settings: parsed, text, repaired, error };
      }
      return { state: 'unfamiliar', settings: {}, text, error };
    } catch {
      return { state: 'unfamiliar', settings: {}, text, error };
    }
  }
}

/** Why the installer leaves a settings file it does not walk, by `readSettings`' `error`. */
const unwalked = (file, error) => `${file} is in a state the installer does not recognise (${error}) - refusing to rewrite it`;

/** What a settings file that turns every hook off says of the gate (the hooks reference, "Disable or remove hooks"; ADR-0245's capture). */
export const hooksOff = (file) => `${file} sets "disableAllHooks": true, which turns every hook in it off, the gate's too`;

/**
 * The folder a settings file has Claude Code read in place of its own, by CLAUDE_CONFIG_DIR in its `env`, or ''. Claude Code took hooks and
 * skills from that folder alone (2.1.331, run 2026-12-26), so a gate registered in the file that names it ran at no edit, and doctor passed it
 * (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 16; ADR-0063, amended). A value that is no full path names
 * none, as in the environment (`movedRuntimeFolder`).
 */
function namesInstead(settings, file) {
  const folder = typeof settings.env?.CLAUDE_CONFIG_DIR === 'string' ? movedRuntimeFolder(settings.env) : null;
  return folder && !sameFolder(folder, path.dirname(file)) ? folder : '';
}
export const readsInstead = (file, folder) => `${file} sets CLAUDE_CONFIG_DIR to ${folder} in its env, so Claude Code takes its hooks and skills from there and runs none of this file`;
export const installThere = (folder) => `run install.mjs and install-hooks.mjs with CLAUDE_CONFIG_DIR set to ${folder}, and doctor.mjs too`;

/**
 * Takes from each backup beside the settings file the rights the file does not give: its `env` can hold a key, and an older kit's backups were
 * open to every account (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 7).
 */
function closeBackups(file, { mode, gid }) {
  if (process.platform === 'win32') return;
  const folder = path.dirname(file);
  for (const name of fs.readdirSync(folder).filter((each) => each.startsWith(`${path.basename(file)}.bak-`))) {
    try {
      const had = fs.lstatSync(path.join(folder, name));
      const may = had.mode & 0o777 & (had.gid === gid ? mode : ungrouped(mode));
      if (had.isFile() && may !== (had.mode & 0o777)) fs.chmodSync(path.join(folder, name), may);
    } catch { /* another account's: left */ }
  }
}

function hookCommand(kitHome) {
  return `node "${path.join(kitHome, ...EDIT_GATE_HOOK.split('/'))}"`;
}

function entriesOf(settings) {
  const pre = settings?.hooks?.PreToolUse;
  return Array.isArray(pre) ? pre : [];
}

const hooksOf = (settings) => entriesOf(settings).flatMap((entry) => entry.hooks ?? []);

/**
 * Is `hooks.PreToolUse` the shape the installer walks, entry by entry?
 *
 * The settings file belongs to the runtime, not to this kit: a hand edit, a merge, another
 * tool's writer or a truncated sync can leave any node in it a type the walkers below do
 * not expect. `readSettings` only proved the FILE was an object, so `[null]` in
 * `PreToolUse` reached `settingsState` and threw
 *
 *     TypeError: Cannot read properties of null (reading 'hooks')
 *         at installer.mjs:196 in Array.flatMap
 *
 * and `{"hooks": 5}` on one entry threw `(e.hooks ?? []).map is not a function`. Both
 * arrived as a raw stack trace and exit 1 from `install-hooks.mjs`, the command an
 * operator runs precisely because something looks wrong (found 2026-09-30, break-test).
 * `doctor` survived it only because `gateHealth` wraps the call in its own try/catch.
 *
 * REFUSED, not repaired. A shape this module does not walk is a file it must not rewrite:
 * tolerating the bad node and writing `kept` would drop the operator's own entries along
 * with it, which is the silent data loss the `unfamiliar` state already exists to prevent.
 * So the answer is the same one a settings file that does not parse at all gets.
 *
 * An entry with no `hooks` key at all is still the known shape: the walkers read
 * `entry.hooks ?? []` and write `{ ...entry, hooks }`.
 */
const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function knownHookShape(settings) {
  if (settings?.hooks !== undefined && !isPlainObject(settings.hooks)) return false;
  const pre = settings?.hooks?.PreToolUse;
  if (pre === undefined) return true;
  if (!Array.isArray(pre)) return false;
  return pre.every((entry) => isPlainObject(entry)
    && (entry.hooks === undefined
      || (Array.isArray(entry.hooks) && entry.hooks.every(isPlainObject))));
}

/** What the installer replaced beside its own registration, so a rename that changes nothing does not stay silent. */
export function retiredRepairNote(removed) {
  if (!removed.length) return '';
  return `replaced ${removed.length} registration(s) of the kit's hook at another path, at a name it no longer has, or run otherwise than the kit runs it: ${removed.join(', ')}`;
}

/** What the installer left: a hook that has the gate's name, or is given it, and that it does not know for the kit's. */
const leftNote = (left, file) => (!left.length ? ''
  : `left ${left.length} registration(s) that name the gate's hook and are not known for the kit's: ${left.join(', ')} - if an older kit wrote ${left.length === 1 ? 'it' : 'one'}, take it out of ${file}`);

/** What the edit hook's second line has said in every version, by which a kit in a folder of any name is known. */
const HOOK_MARK = 'the edit-time adapter (ADR-0012';

/**
 * The homes a registration of the kit's can name: `kitHome`, and those the install record names, the hooks folder's among them. Asked
 * before a run writes that record over: a kit whose folder was renamed left its old registration behind as somebody's own, and on a
 * fail-closed machine that one blocked every edit (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 16).
 */
export function kitHomes(env = process.env, kitHome = KIT_HOME) {
  const state = readInstallState(env) ?? {};
  return [kitHome, state.kitHome, state.hooksPath && path.dirname(state.hooksPath)].filter(Boolean);
}

/** The folders the kit's own has been called: `research-kit` before it was Fetchproof (ADR-0186). */
const KIT_FOLDERS = ['fetchproof', 'research-kit'];

/** A path as two spellings of it compare: its separators one, and its letter case on Windows. */
const spelled = (p) => { const full = path.resolve(p).split(path.sep).join('/'); return process.platform === 'win32' ? full.toLowerCase() : full; };

/** The names the gate's hook has, and had. */
const GATE_HOOKS = Object.freeze([EDIT_GATE_HOOK, ...RETIRED_EDIT_GATE_HOOKS]);
const namesGate = (text) => GATE_HOOKS.find((hook) => namesHook(text, hook));

/** The words of a registered command, their quotes taken off, and a `~` at a word's start read as the home. */
const wordsOf = (command) => (String(command).match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? [])
  .map((word) => word.replace(/"([^"]*)"|'([^']*)'/g, '$1$2').replace(/^~(?=[\\/])/, () => homeDir()));

/** What runs the script it is given: an interpreter, a shell, or what ends the command before. */
const RUNS = /^(?:(?:node(?:js)?[-.\d]*|bun|deno|run|tsx|(?:ba|da|z)?sh|cmd|powershell|pwsh|env|exec)(?:[.](?:exe|cmd))?|[/]c|\w+=.*|.*[;&|(])$/i;
/** node's options that take the next word: what it loads before the script. */
const LOADS = /^(?:-r|--(?:require|import|loader|experimental-loader|env-file(?:-if-exists)?))$/;

/**
 * The gate's hook, under its name or a retired one, where a registered command runs it, quoted or not; else the program that is given its
 * path, or '' where the command does not name it. A guard of the operator's own, `node ~/hooks/guard.mjs --protect <the hook>`, was taken for the
 * gate's registration: the install put its own in its place, the uninstall removed it, and doctor passed it (the phase-2 review of the
 * gates, the config and the install, round 6, 2026-12-25, finding 10).
 */
export function registeredPath(command) {
  const words = wordsOf(command);
  let program = '';
  for (const [at, word] of words.entries()) {
    if (!namesGate(word)) continue;
    // A shell's `-c` is given a whole command.
    if (/^(?:-[a-z]*c|-command|[/]c)$/i.test(words[at - 1] ?? '') && /\s/.test(word) && !path.isAbsolute(word)) return registeredPath(word);
    let by = at - 1;
    while (by >= 0 && (words[by].startsWith('-') || LOADS.test(words[by - 1] ?? ''))) by -= 1;
    if (by < 0 || RUNS.test(words[by].split(/[\\/](?=[^\\/]+$)/).at(-1))) return word;
    program ||= words[by];
  }
  return program;
}

/**
 * A registered command that names the gate's hook, by what it runs (`registeredPath`): `{ name, file, kits }`; else null.
 * `kits` says it is the kit's: at the deployed kit's path or that of one of the `homes` it had, whatever version stands there, in a folder of
 * the kit's name, or by what the file says it is. Any other is somebody's own. By its name alone `~/.claude/hooks/edit-gate.mjs`, a
 * user's own, was the kit's, and an install and an uninstall each took it out without a word (Fable's review, 2026-12-24, F-90;
 * ADR-0063, amended). `plain` is the command the kit writes, and `gone` a file that is not there. On Windows a path that begins with one slash
 * is not judged - `/c/Users/...` is Git Bash's name of a file, and `/protect` an option - and a program may be named without its `.exe`: doctor
 * said of a guard that ran that it is not there, and to take it out (the last review before the push, 2026-12-27, finding 7).
 */
function namedHook(command, homes) {
  if (!namesGate(command)) return null;
  const file = registeredPath(command);
  const name = namesGate(file);
  const at = (home) => Boolean(name) && spelled(file) === spelled(path.join(home, ...name.split('/')));
  const kits = Boolean(name) && (homes.some(at) || KIT_FOLDERS.some((folder) => `/${spelled(file)}`.toLowerCase().endsWith(`/${folder}/${name}`))
    || readText(file, '').split('\n').slice(0, 3).join('\n').includes(HOOK_MARK));
  const current = at(homes[0]) && name === EDIT_GATE_HOOK;
  const [first, ...rest] = wordsOf(command);
  const windows = process.platform === 'win32';
  const judged = path.isAbsolute(file) && !/[$%]/.test(file) && !(windows && /^[\\/](?![\\/])/.test(file));
  return { name, file, kits, current, plain: current && first === 'node' && rest.length === 1, gone: judged && !exists(file) && !(windows && exists(`${file}.exe`)) };
}

/** The entries of `PreToolUse` without the kit's hooks, and the hooks taken out and left. An entry goes only where the kit's was all it held. */
function withoutKitHooks(settings, homes) {
  const removed = [];
  const left = [];
  const kept = entriesOf(settings).flatMap((entry) => {
    if (!entry.hooks?.length) return [entry];
    const hooks = entry.hooks.filter((hook) => {
      const named = namedHook(String(hook.command ?? ''), homes);
      if (named) (named.kits ? removed : left).push(named);
      return !named?.kits;
    });
    return hooks.length ? [{ ...entry, hooks }] : [];
  });
  return { kept, removed, left: left.map(({ file }) => file) };
}

/**
 * `failOpen` and `mode` are the posture this install leaves the machine in, when the caller knows it
 * better than the config does: `install-hooks --dry-run --fail-closed` saves nothing, and its
 * preview must still show the registration the real run writes. Unset, the config decides.
 *
 * It writes the runtime's settings file and its backup, before them the install record, which names that file (`installingInto`), and
 * nothing else: the mode is saved by its caller, before
 * anything is written (`install-hooks`, with the role and the posture). Saved here after the settings file, a config
 * another program would not let the save read refused the run halfway - the commit gate installed, the settings file
 * rewritten with the new mode's registration, the config keeping the old mode, and "Nothing was written to it" said
 * (round 5 of the phase-2 review of the locks, 2026-11-13, F3; ADR-0252, amended).
 */
export function installEditGate({ kitHome = KIT_HOME, env = process.env, dryRun = false, mode = '', failOpen = undefined, homes = kitHomes(env, kitHome) } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  // Refused before the dry run answers, as the real run refuses it: nothing is written, no backup either (ADR-0252).
  if (read.refusal) return { ok: false, dryRun, reason: read.refusal };
  if (read.state === 'unfamiliar') return { ok: false, dryRun, reason: unwalked(file, read.error), error: read.error };
  const { state, refusal: unread } = installState(env);
  if (unread) return { ok: false, dryRun, reason: `${unread} The edit gate was not installed.` };

  // The hook must exist before anything names it: a registration pointing at a missing
  // file makes every Edit run a hook that crashes (found 2026-09-27, kit not deployed). The
  // commit gate refused in that state; this half registered anyway.
  //
  // The check covers the DRY RUN too (found 2026-10-01, break-test). It used to read
  // `!dryRun && !exists(hook)`, which let `--dry-run` promise a registration the real run
  // would refuse - and a dry run is the answer an operator trusts instead of running it.
  const hook = path.join(kitHome, ...EDIT_GATE_HOOK.split('/'));
  if (!exists(hook)) return { ok: false, dryRun, reason: `${hook} is not deployed - run bin/install.mjs first` };

  const command = hookCommand(kitHome);
  const { kept, removed: kits, left } = withoutKitHooks(read.settings, homes);
  const removed = [...new Set(kits.filter((hook) => !hook.plain).map((hook) => hook.file))];
  const instead = namesInstead(read.settings, file);
  const off = instead ? `${readsInstead(file, instead)} - ${installThere(instead)}` : read.settings.disableAllHooks === true ? hooksOff(file) : '';
  const notes = { removed, note: retiredRepairNote(removed), left: leftNote(left, file), off };
  // A fail-closed machine's registration carries `onFailure` and `timeout`; any other keeps the
  // two keys it always had (ADR-0245). Rewritten whole on every install, so a re-install after
  // the posture changed leaves the registration the new posture asks for, and doctor names one
  // that does not match.
  const config = loadConfig(env);
  const registration = {
    type: 'command',
    command,
    ...failureFields({ failOpen: failOpen ?? config.failOpen, mode: mode || config.editGate.mode }),
  };
  kept.push({ matcher: MATCHER, hooks: [registration] });

  const next = { ...read.settings, hooks: { ...(read.settings.hooks ?? {}), PreToolUse: kept } };
  if (dryRun) return { ok: true, dryRun: true, file, would: command, registration, ...notes, repaired: read.state === 'repairable' };

  writeInstallState({ ...installingInto(state, env), kitHome: state.kitHome ?? kitHome }, env);
  if (read.state !== 'absent') {
    const was = fs.statSync(file);
    const backup = `${file}.bak-${today()}`;
    if (!exists(backup)) writeText(backup, read.text, { like: was });
    closeBackups(file, was);
  }
  ensureDir(path.dirname(file));
  writeText(file, `${JSON.stringify(next, null, 2)}\n`);

  return {
    ok: true,
    file,
    command,
    registration,
    ...notes,
    repairedSettings: read.state === 'repairable',
  };
}

export function removeEditGate({ kitHome = KIT_HOME, env = process.env, dryRun = false, homes = kitHomes(env, kitHome) } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  if (read.state === 'absent') return { ok: true, file, removed: 0 };
  if (read.state === 'unfamiliar') return { ok: false, dryRun, reason: read.refusal || unwalked(file, read.error) };

  const { kept, removed: kits, left: others } = withoutKitHooks(read.settings, homes);
  const removed = kits.length;
  const left = leftNote(others, file);
  // Neither rewritten nor removed: read as `{}`, it held nothing, and the file was deleted (ADR-0252). One that holds no hook of the kit's
  // is not written at all, so one that may not be is no refusal.
  if (read.refusal && (removed || read.state === 'unreadable')) return { ok: false, dryRun, reason: read.refusal };
  // Containers the kit's entry leaves empty go too, and a file with nothing left is removed:
  // --uninstall on a machine that had no settings file left {"hooks": {"PreToolUse": []}}
  // behind (found 2026-09-27). An empty settings file and none behave the same.
  if (dryRun || !removed) return { ok: true, dryRun, file, removed, left };
  const hooks = { ...(read.settings.hooks ?? {}), PreToolUse: kept };
  if (!kept.length) delete hooks.PreToolUse;
  const next = { ...read.settings, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  // Through a link it is written instead: removed, the link went and the file it names kept the registration.
  if (!Object.keys(next).length && linkedTo(file) === path.resolve(file)) {
    removeFile(file);
    return { ok: true, file, removed, left, deleted: true };
  }
  writeText(file, `${JSON.stringify(next, null, 2)}\n`);
  return { ok: true, file, removed, left };
}

/**
 * `current` / `foreign` / `dangling` / `retired` / `unfamiliar` / `none`.
 *
 * Matching the hook's NAME is not enough. This machine had a registration reading
 *
 *     node "C:/Users/PC/Desktop/FreeBuff/Deep-Research-Agent-main/fetchproof/hooks/edit-gate.mjs"
 *
 * which names `hooks/edit-gate.mjs` and so read as `current` - while the gate that
 * actually ran belonged to a different checkout of a different implementation, one whose
 * commit gate crashed. ADR-0012 sec 4 says no registration may point at a hook file that
 * no longer exists, "a gate that silently gates nothing"; pointing at a hook that exists
 * but is not the deployed kit's is the same failure wearing a working file.
 *
 *   foreign  - the kit's hook, in another tree of the kit
 *   dangling - the kit's hook, and nothing on disk there
 *
 * The kit's, as the installer knows it (`namedHook`): a user's own hook of the same name is no registration of this gate.
 */
export function settingsState(given) {
  return settingsReport(given).state;
}

/**
 * What doctor says of the settings file: `state` (`settingsState`), `error`, why the installer does not walk an `unfamiliar` one, `off`, whether it
 * turns every hook off, `instead`, the folder it has Claude Code read in place of its own, and `gone`, each hook registered under the gate's
 * name whose file is not there, but for the deployed kit's own and the one a `dangling` state says.
 */
export function settingsReport({ env = process.env, kitHome = KIT_HOME } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  const named = hooksOf(read.settings).map((hook) => namedHook(String(hook.command ?? ''), kitHomes(env, kitHome))).filter(Boolean);
  const kits = named.filter((hook) => hook.kits);
  const ours = kits.filter((hook) => hook.name === EDIT_GATE_HOOK);
  // A settings file it cannot read is answered as before, no registration, and the installer the remedy names refuses it in words
  // that name the file and why (ADR-0252).
  const state = read.state === 'unfamiliar' ? 'unfamiliar' : ours.some((hook) => hook.current) ? 'current'
    : ours.length ? (exists(ours[0].file) ? 'foreign' : 'dangling') : kits.length ? 'retired' : 'none';
  return { state, error: read.error ?? '', off: read.settings.disableAllHooks === true, instead: namesInstead(read.settings, file), gone: state === 'dangling' ? [] : named.filter((hook) => hook.gone && !hook.current).map((hook) => hook.file) };
}

/** What of the kit's stands in ~/.claude while CLAUDE_CONFIG_DIR has Claude Code read another folder. */
export function leftInOldFolder({ env = process.env, kitHome = KIT_HOME } = {}) {
  if (!movedRuntimeFolder(env)) return [];
  const { settingsPath, skillRoots: roots } = RUNTIME_ANCHORS;
  const same = (a, b) => spelled(a) === spelled(b);
  const hooks = !same(settingsPath, runtimePaths(env).settingsPath) && registersKit(settingsPath, kitHomes(env, kitHome));
  const skills = roots.map((root) => path.join(root, SKILL_NAME)).filter((skill) => isDirectory(skill) && !skillRoots(env).some((root) => same(root, path.dirname(skill))));
  return [...(hooks ? [settingsPath] : []), ...skills];
}

/** Whether a settings file registers an edit hook of the kit's. */
const registersKit = (file, homes) => hooksOf(readSettings(file).settings).some((hook) => namedHook(String(hook.command ?? ''), homes)?.kits);

/**
 * The settings files that register an edit gate of the kit's beside the one a run of the uninstaller reads: those the install record names
 * (`installingInto`) and the default one; each with the environment in which the same command takes it out. An uninstall under
 * CLAUDE_CONFIG_DIR took out one of two registrations and said nothing of the other, whose hook README then has the operator delete, and on
 * a fail-closed machine that one blocked every edit of the other account (the phase-2 review of the pages, the skills and the tests,
 * 2026-12-27, finding 9; ADR-0063, amended).
 */
function registeredElsewhere({ env, homes }) {
  const files = [...(readInstallState(env)?.installedInto?.settings ?? []), RUNTIME_ANCHORS.settingsPath];
  const reads = (settings, file) => sameFolder(runtimePaths(settings).settingsPath, file);
  return files.filter((file, i) => !reads(env, file) && files.findIndex((one) => sameFolder(one, file)) === i && registersKit(file, homes)).map((file) => {
    const folder = path.dirname(file);
    return { file, how: reads({ ...env, CLAUDE_CONFIG_DIR: '' }, file) ? 'without CLAUDE_CONFIG_DIR' : reads({ ...env, CLAUDE_CONFIG_DIR: folder }, file) ? `with CLAUDE_CONFIG_DIR set to ${folder}`
      : `with FETCHPROOF_EDIT_GATE_SETTINGS set to ${file}` };
  });
}

/**
 * The hook entry registered for `kitHome`'s edit gate, as the settings file holds it, or null when
 * none names it - what doctor compares with the machine's posture (ADR-0245). A posture changed
 * after the install (`install-hooks --fail-closed --git-only`, a hand edit of the config) leaves a
 * registration the installer would not write now, and nothing else would say so.
 */
export function editGateRegistration({ env = process.env, kitHome = KIT_HOME } = {}) {
  return hooksOf(readSettings(runtimePaths(env).settingsPath).settings).find((hook) => namedHook(String(hook.command ?? ''), [kitHome])?.current) ?? null;
}

// ---------------------------------------------------------------- deploy

/**
 * The refusal (`leadsOutRefusal`, `LINK_OUT`) of the first name of `rels` in the folder `to` of the project at `root` that is no file of
 * that project by the kit's one rule (`leadsOut`, ADR-0270), or that leaves the folder `to` (`treeRefusal`), or null. A deploy writes,
 * and makes writable, through whatever link stands at a name: a link at a bound project's .claude/skills/research-first/SKILL.md had the
 * kit's SKILL.md written over the file it named outside the project (the phase-2 review of the locks, round 8, 2026-11-15, outside its
 * task, (b)).
 */
function projectTreeRefusal(root, to, rels) {
  const judged = leadsOut(root, to);
  if (judged) return leadsOutRefusal(root, to, judged);
  return treeRefusal(to, rels, { project: root });
}

/**
 * The refusal (`LINK_OUT`) of the first name of `rels` in the folder `to`, which a deploy would write there or may remove, that is not a
 * file of the folder `to` itself by the kit's one rule (`leadsOut(to, name)`), or null - a link at the name, or on its path below
 * `to`, that leads out of the folder, names nothing or loops. The kit's own files go in a folder the kit owns, so the rule's
 * root there is that folder, not the project around it: a link that stayed in the project passed, and a deploy wrote the
 * kit's SKILL.md over the project's ledger through a link at research-first/SKILL.md, and a plain install's mirror removed
 * every file of research/ through a link at a bound set skill's refs (the phase-2 review of the locks, round 9, 2026-11-15,
 * F1). Of a folder in `project`, a name that leads out of the project is refused in the rule's own words first, and every
 * name is shown as the project names it; of the machine's own folders - the kit's home, the personal skill folders - as it
 * is. A folder that is itself a link is judged by its real path, as a project that lives under a link is.
 */
function treeRefusal(to, rels, { project = null } = {}) {
  const shown = (p) => (project === null ? path.resolve(p) : relative(path.resolve(project), path.resolve(p)));
  for (const target of rels.map((rel) => path.join(to, ...rel.split('/')))) {
    const out = project === null ? null : leadsOut(project, target);
    if (out) return leadsOutRefusal(project, target, out);
    const judged = leadsOut(to, target);
    if (!judged) continue;
    const folder = shown(to);
    const link = judged.link ? shown(judged.link) : '';
    const self = Boolean(link) && link === shown(target);
    const which = {
      dangling: 'names nothing', loop: 'leads back to itself', unresolved: 'the system gives no real path for',
    }[judged.problem];
    const what = !which
      ? (self ? `is a link that leads out of ${folder}` : link ? `leads out of ${folder} through the link ${link}` : `is not a file of ${folder} by its real path`)
      : judged.problem === 'unresolved'
        ? (self ? `is a link ${which}` : `lies through ${link ? `the link ${link}` : 'a link on its path'}, which ${which}`)
        : (self ? `is a link that ${which}` : `lies through ${link ? `the link ${link}` : 'a link on its path'}, which ${which}`);
    const fix = self ? 'remove the link, or put a file in its place'
      : link ? `remove the link ${link}, or put a folder in its place` : `make each folder on its path a folder of ${folder}`;
    const err = new Error(`${shown(target)} ${what}. A deploy writes and removes only the kit's own files in ${folder}, so `
      + `nothing was written or removed: ${fix}, then run again.`);
    err.code = 'LINK_OUT';
    err.file = path.resolve(target);
    err.link = judged.link ?? null;
    err.problem = judged.problem;
    return err;
  }
  return null;
}

/**
 * The skill set's names: each directory under `skills/` that holds a SKILL.md, sorted. A
 * directory without one is not a skill, and a runtime would not discover it either. Not
 * research-first: an install puts it there where the personal folder is a link to a kit's.
 */
export function shippedSkills(from = KIT_ROOT) {
  const dir = path.join(from, SKILL_SET_DIR);
  if (!isDirectory(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name !== SKILL_NAME && isDirectory(path.join(dir, name)) && exists(path.join(dir, name, 'SKILL.md')))
    .sort();
}

/**
 * The project skill directories a deploy binds (#328): this run's `--into`, and every one the
 * install state records. ADR-0006 says re-running install.mjs updates all of them; a plain re-run
 * updated the personal root only, and the state held one bound project - the last - so a kit
 * update never reached a project bound earlier, whose copy a cloud session there reads.
 *
 * A recorded research-first folder is dropped when the kit can see it is gone: the skill folder is
 * not there (ENOENT) and either the project is (unbound by hand) or the folder that held the
 * project is (the project deleted - #328 drops it). Anything else - the folder that held it gone
 * too, which is what an unmounted drive or an offline share looks like, a refusal to look
 * (EACCES), a file where the folder was - is `skipped`: kept in the record, not written, and said.
 * The installer refuses what it can positively identify, not what it merely fails to find
 * (`replacedFolder`, above): a first cut dropped every project it could not see, for good, and a second
 * kept a deleted project for good.
 */
function boundProjects({ env, into, state }) {
  const skillDir = runtimePaths(env).projectSkillDir.split('/');
  const own = into ? path.join(into, ...skillDir) : '';
  const same = (a, b) => path.resolve(a) === path.resolve(b);
  const dirs = [];
  const dropped = [];
  const skipped = [];
  for (const recorded of state?.boundProjects ?? []) {
    const dir = path.dirname(recorded);
    if (dirs.some((d) => same(d, dir)) || skipped.some((s) => same(path.dirname(s.dir), dir)) || dropped.some((d) => same(d, recorded))) continue;
    if (own && same(dir, own)) { dirs.push(own); continue; }
    // 'dir', 'other', or the error code that seeing it gave.
    const look = (p) => { try { return fs.statSync(p).isDirectory() ? 'dir' : 'other'; } catch (err) { return err.code ?? 'unreadable'; } };
    const seen = look(recorded);
    const project = path.resolve(recorded, ...skillDir.map(() => '..'), '..');
    const holder = seen === 'ENOENT' ? look(project) : '';
    if (seen === 'dir') dirs.push(dir);
    else if (seen === 'ENOENT' && (holder === 'dir' || (holder === 'ENOENT' && look(path.dirname(project)) === 'dir'))) dropped.push(recorded);
    else if (seen === 'ENOENT') skipped.push({ dir: recorded, why: holder === 'ENOENT' ? `${path.dirname(project)} is not reachable` : `${project}: ${holder === 'other' ? 'not a folder' : holder}` });
    else skipped.push({ dir: recorded, why: seen === 'other' ? 'not a folder' : seen });
  }
  const ownRecorded = Boolean(own) && dirs.some((d) => same(d, own));
  if (own && !ownRecorded) dirs.push(own);
  return { own, ownRecorded, dirs, dropped, skipped };
}

/**
 * The plans of the skills an install puts in the folder of skills `dir`: research-first, and each of the set beside it, never inside it,
 * since a runtime discovers the subdirectories of a skills root that hold SKILL.md (ADR-0146). The set is left out where the machine
 * does without it (`skillSet` in the install state, `install.mjs --skill-set off`); the run that says so takes it out (`takeOut`).
 */
function planSkills(dir, { from, kitHome, state, skillSet = state?.skillSet, takeOut = false }) {
  if (!exists(path.join(from, 'skill'))) return [];
  const folder = { from, state, atHand: [...new Set([kitHome, state?.kitHome].filter(Boolean))] };
  const set = skillSet === 'off' && !takeOut ? [] : shippedSkills(from);
  return [planSkill(dir, SKILL_NAME, folder), ...set.map((name) => planSkill(dir, name, { ...folder, ships: !takeOut }))];
}

/** Why a file the plans need cannot be read, or ''. What was changed in it is not known then, so nothing is written there. */
function unreadBy(plans) {
  const { file, why } = plans.flatMap((plan) => plan.unread)[0] ?? {};
  return file ? `${file} cannot be read (${why.notFile ? 'not a file' : why.code ?? why.unreadable})` : '';
}

/**
 * The first refusal of a name an install would write, or may remove, in a folder of skills, its record's included, or null. Of a skill left
 * as `linked` nothing is written, so there only a link that leads out of the project is refused.
 */
function linkedOut({ dir, plans, own = false, project = null }) {
  const judged = (to, rels) => (project === null ? treeRefusal(to, rels) : projectTreeRefusal(project, to, rels));
  const linked = (plan) => plan.does === 'linked';
  const refusals = plans.filter((plan) => acts(plan) || (linked(plan) ? project !== null : own && plan.name === SKILL_NAME))
    .map((plan) => judged(plan.to, linked(plan) ? [] : [...listTree(plan.source), ...(plan.name === SKILL_NAME ? [] : listTree(plan.to))]));
  return [...refusals, plans.some(acts) ? judged(dir, [RECORD]) : null].find(Boolean) ?? null;
}

/**
 * What is deployed, against what would be deployed now.
 *
 * `doctor` used to report `deploy` from the install STATE alone - "an install was recorded,
 * on this date" - and print READY over it. Recorded is not current. Measured on this
 * repository on 2026-09-22, that check passed while the deployed kit was missing **eighteen
 * lib modules**, `bin/prior.mjs` among them, and the deployed skill still described a
 * protocol without the step shipped that morning.
 *
 * That is the worst shape a health check can take: green, specific, and about the wrong
 * question. An agent invoking the skill runs the DEPLOYED copy, so a stale deployment means
 * every fix since the last install exists only in the repository - which is exactly the
 * failure the operator's standing rule is about, one level further out than usual, because
 * here the shipped path is the deployment itself.
 *
 * It is what an install would do, by the plan the install goes by (`planTree`): files `missing`, `changed`, and `extra`, the kit's that it
 * ships no more. A file an install leaves is no drift, and nor is a skill it leaves whole, `left`, `newer` or `linked`. Reported, never
 * repaired - `doctor` diagnoses and `install.mjs` acts, and a health check that quietly rewrote the thing it was measuring would destroy
 * the evidence of the problem it found.
 */
export function deployedDrift({ from = KIT_ROOT, kitHome = KIT_HOME, env = process.env } = {}) {
  const state = readInstallState(env);
  const home = drifted(planTree({ from, to: kitHome }));
  // `isDirectory`, not `exists`: a FILE at kitHome is not a deployment, and `exists` is
  // true for one - which sent `listTree` into `readdirSync` on a regular file and took
  // `doctor` down with an ENOTDIR stack trace. Absent means "not deployed here", which is
  // what the operator is told and what `install.mjs` fixes.
  const kit = { ...home, changed: [...home.changed, ...home.edited], ...(isDirectory(kitHome) ? {} : { absent: true }) };
  // A root that holds research-first is a root the kit deploys to, so a set skill absent there is missing - an install from before the
  // set. A folder of the same name that is not the kit's is somebody else's skill: not drift.
  const skills = skillRoots(env).filter((root) => isDirectory(path.join(root, SKILL_NAME)))
    .flatMap((root) => planSkills(root, { from, kitHome, state })).filter((plan) => plan.name === SKILL_NAME || plan.does !== 'theirs').map(drifted);
  const total = (d) => d.missing.length + d.changed.length + d.extra.length;
  return { kitHome, kit, skills, drifted: [kit, ...skills.filter((s) => s.writes)].reduce((n, d) => n + total(d), 0) };
}

/** A plan as drift. A file that cannot be read counts as changed: an install refuses over it. */
function drifted(plan) {
  return {
    location: plan.to, set: Boolean(plan.name) && plan.name !== SKILL_NAME,
    writes: plan.does === 'write', left: plan.does === 'theirs', newer: plan.does === 'newer', linked: plan.does === 'linked',
    missing: plan.missing, changed: [...plan.changed, ...plan.unread.map(({ file }) => relative(plan.to, file))], extra: plan.retired, edited: plan.edited,
  };
}

/** One line naming what drifted and what to run, or '' when the deployment matches. */
export function driftNote(drift) {
  if (!drift.drifted) return '';
  const say = (d) => [[d.missing, 'missing'], [d.changed, 'stale'], [d.extra, 'orphaned']]
    .filter(([files]) => files.length).map(([files, word]) => `${files.length} ${word}`).join(', ');
  const parts = [['kit', drift.kit], ...drift.skills.filter((s) => s.writes).map((s) => [`skill ${s.location}`, s])]
    .filter(([, d]) => say(d)).map(([what, d]) => `${what}: ${say(d)}`);
  const sample = [...drift.kit.missing, ...drift.kit.changed].slice(0, 3);
  return `${parts.join('; ')}${sample.length ? ` (e.g. ${sample.join(', ')})` : ''}`;
}

/**
 * The skills `install --into` bound into the project at `root`, measured against `from` as
 * `deployedDrift` measures a personal root (#328), or [] when the project binds none. doctor had
 * checked only the personal roots, so inside a bound project it said `pass` while the project's
 * copy - committed there, and the protocol a cloud session in it reads - differed. Reported,
 * never repaired, for the reason `deployedDrift` gives.
 */
export function boundDrift({ from = KIT_ROOT, root = process.cwd(), env = process.env } = {}) {
  const dir = path.join(root, ...runtimePaths(env).projectSkillDir.split('/'));
  if (!isDirectory(path.join(dir, SKILL_NAME))) return [];
  return planSkills(dir, { from, kitHome: KIT_HOME, state: readInstallState(env) })
    .filter((plan) => plan.name === SKILL_NAME || plan.does !== 'theirs').map(drifted);
}

/**
 * Why the kit may not be written into `kitHome`, or null when it may (ADR-0111).
 *
 * FETCHPROOF_HOME naming a folder of somebody's own files - a typo, a parent folder, a shared
 * tools directory - had them deleted and reported as "retired" (found 2026-10-01, break-test).
 * The kit goes into a folder that holds nothing, that holds a kit, or of which the install state
 * says the kit was deployed there and which still holds some of it; and into one that holds the
 * kit's files alone, a first install that stopped part-way. That one was refused, for files "the
 * kit does not ship" that it did, and running the install again was the remedy it had been given
 * (Fable's review, 2026-12-24, F-28). The file it stopped in, cut short, is as the kit never wrote
 * it: one such, which the folder's own record names, is let through, and is kept and replaced as a
 * changed one is (the phase-2 review of the install, 2026-12-25, finding 19).
 *
 * The record vouches for a deployment that lost a marker, never for a folder that lost all of the
 * kit (#327): the state file is per machine and outlives anything done to the folder, so a kit
 * removed and its path reused for the operator's own files read as "deployed here", and the
 * mirror pruned `notes.txt` as a retired file.
 */
function mirrorRefusal(from, kitHome, env, state) {
  const isFile = (rel) => { try { return fs.statSync(path.join(kitHome, ...rel.split('/'))).isFile(); } catch { return false; } };
  if (KIT_MARKERS.every(isFile)) return null;
  const recordedValue = state?.kitHome;
  const recorded = typeof recordedValue === 'string' && path.resolve(recordedValue) === path.resolve(kitHome);
  if (recorded && KIT_MARKERS.some(isFile)) return null;
  // A few files are all the refusal names. Listing every one to count them took 1.6 s for /usr
  // (77,000 files), and a home directory holds millions (found 2026-10-01).
  const { judge, entry } = judging({ from, to: kitHome });
  const kits = (rel) => ['same', 'changed', 'retired'].includes(judge(rel, exists(path.join(from, ...rel.split('/')))));
  const theirs = listTree(kitHome, { limit: 4, only: (rel) => !kits(rel) });
  if (theirs.length === 0 || (theirs.length === 1 && Object.hasOwn(entry.files, theirs[0]))) return null;
  const sample = theirs.slice(0, 3).join(', ');
  const stale = recorded
    // Not "remove the record": deleting the state file does not make the folder a kit's, and it
    // loses the hooks and bound projects recorded beside the deployment.
    ? `${env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH} records a deployment here, but the folder holds none of the kit's files - move those files out of it, or point FETCHPROOF_HOME at an empty folder. `
    : '';
  return `${kitHome} is not a kit deployment - it holds files the kit did not write (${sample}${theirs.length > 3 ? ', ...' : ''}). Nothing was changed. `
    + (stale || 'Move them out of it, or point FETCHPROOF_HOME at an empty or new folder, or unset it to use the default.');
}

/**
 * Why an install may not write into the kit's home where that is somebody's checkout, or null when it may. A maintainer who runs the
 * hooks from a working tree points FETCHPROOF_HOME at it, and an install from another clone took back his edits and removed the files he
 * had not committed (Fable's review, 2026-12-24, F-32). A checkout is a folder git tracks files in, and his work there is a file the kit
 * ships that is neither as the kit wrote it nor as the last commit has it. A home folder under git that holds the kit is one too: there
 * what an install wrote and nobody committed is still the kit's, so the next install goes on.
 */
function checkoutRefusal(plan, env) {
  const at = { cwd: plan.to, env };
  if (!plan.edited.length || !repoTopLevel(at)) return null;
  const ask = (...args) => runGit(['--no-optional-locks', ...args, '--', '.'], { ...at, env: askedOf(at) });
  const tracked = ask('ls-files', '-z');
  if (!tracked.ok || !tracked.out) return null;
  const inGit = new Set(tracked.out.split('\0'));
  const differs = ask('diff', '--name-only', '--relative', '--no-renames', '--no-ext-diff', '-z', 'HEAD');
  const uncommitted = differs.ok ? new Set(differs.out.split('\0')) : null;
  const his = plan.edited.filter((rel) => !inGit.has(rel) || !uncommitted || uncommitted.has(rel));
  return his.length === 0 ? null
    : `${plan.to} is a git checkout, and this install would write over ${his.length} file(s) there that were changed since the kit wrote them and are not committed: ${his.join(', ')}. `
      + 'Nothing was changed. Commit them or move them out of it first, or point FETCHPROOF_HOME at a folder of its own.';
}

/** Whether two paths name one folder, or one file, by real path. */
function sameFolder(a, b) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  return path.relative(real(a), real(b)) === '';
}

/**
 * Copy the kit to `~/.agents/fetchproof` and the skill to the personal root(s), and to every
 * project bound with `--into`, this run's and earlier ones (`boundProjects`). Overwrites what the kit wrote - a stale deployed copy
 * silently defeats an update - and removes what it wrote and ships no more, because a copy-over deploy never removes anything. A file the
 * kit did not write, or that was changed since, is left and named; one changed in the kit's home is kept beside it first (`shipped.mjs`).
 * Refuses, touching nothing, a folder that is not a kit deployment (`mirrorRefusal`), a checkout holding work an install would undo
 * (`checkoutRefusal`), and a folder of the machine's it writes - the kit's home, a personal skill folder - holding a link that leads out
 * of it (`treeRefusal`). `skillSet` is `on` or `off` where this run is told, else what the install state remembers.
 */
export function deploy({ from = KIT_ROOT, kitHome = KIT_HOME, env = process.env, dryRun = false, into = '', skillSet = '' } = {}) {
  const refuse = (refused) => ({ ok: false, dryRun, from, to: kitHome, refused });
  // ADR-0006: a typo in --into must refuse before the kit mirror, personal skills or
  // installation state are written. The preview judges the same project as the deploy.
  // .git may be a file (a worktree); AGENTS.md is a file and research/ is a directory.
  const projectFile = (name) => { try { return fs.statSync(path.join(into, name)).isFile(); } catch { return false; } };
  if (into && (!isDirectory(into) || !(isDirectory(path.join(into, '.git')) || projectFile('.git')
    || projectFile('AGENTS.md') || isDirectory(path.join(into, 'research'))))) {
    return refuse(`${into} is not a project - --into needs a directory containing .git, AGENTS.md, or research/. No deployment files were changed.`);
  }
  // The install state, read once, before anything is written, and written back from this reading at the end. One
  // that is there and cannot be read, or does not parse, refuses the deploy (ADR-0252, amended): it was read five
  // times, each a reading another program could refuse for a moment, and read as none it lost the kit's own
  // deployment for the folder check, the projects bound earlier and the skill hashes, and was written back without
  // them and without the hooks folder the install replaced.
  const { state, refusal: unread } = installState(env);
  if (unread) return refuse(`${unread} No deployment files were changed.`);
  const notKits = mirrorRefusal(from, kitHome, env, state);
  if (notKits) return refuse(notKits);

  // Every folder is planned before anything is written, against the kit deployed until now, by whose record a copy without one can be told.
  // Run from the deployed kit itself, an install has nothing to write in its home.
  const home = sameFolder(from, kitHome) ? null : planTree({ from, to: kitHome });
  const off = (skillSet || state.skillSet) === 'off';
  const planned = (dir) => ({ dir, plans: planSkills(dir, { from, kitHome, state, skillSet: off ? 'off' : 'on', takeOut: skillSet === 'off' }) });
  const roots = skillRoots(env).map(planned);
  const binding = boundProjects({ env, into, state });
  const up = runtimePaths(env).projectSkillDir.split('/').filter(Boolean).map(() => '..');
  const projects = !exists(path.join(from, 'skill')) ? [] : binding.dirs
    .map((dir) => ({ ...planned(dir), own: dir === binding.own, project: dir === binding.own ? into : path.resolve(dir, ...up) }));

  // What stands in the way refuses the deploy where it is the machine's own folder or this run's --into project, nothing written. A project
  // bound earlier is not written at all then, is reported as one that cannot be written is, and stays bound.
  const failed = [];
  const blocks = (folder) => unreadBy(folder.plans.filter((plan) => !plan.name || acts(plan)));
  const blocked = [...(home ? [{ plans: [home] }] : []), ...roots, ...projects.filter((folder) => folder.own)].map(blocks).find(Boolean);
  if (blocked) return refuse(`${blocked}, so whether it was changed since the kit wrote it is not known. No deployment files were changed.`);
  const checkout = home && checkoutRefusal(home, env);
  if (checkout) return refuse(checkout);
  const linked = (home && treeRefusal(kitHome, [...listTree(from), ...listTree(kitHome), RECORD]))
    ?? [...roots, ...projects.filter((folder) => folder.own)].map(linkedOut).find(Boolean);
  if (linked) return refuse(linked.message);
  for (const folder of projects.filter(({ own }) => !own)) {
    const why = blocks(folder) || linkedOut(folder)?.message;
    if (why) { failed.push({ dir: path.join(folder.dir, SKILL_NAME), why }); folder.plans = []; }
  }

  // What the preview says is what the deploy does, by the same plans; once of a folder planned twice, as a home folder that is bound is.
  const everywhere = [...new Map([...roots, ...projects].flatMap(({ plans }) => plans.map((plan) => [plan.to, plan]))).values()];
  const leftAs = (word) => {
    const dirs = {};
    for (const plan of everywhere) if (plan.does === word) (dirs[path.dirname(plan.to)] ??= []).push(plan.name);
    return Object.entries(dirs).map(([dir, names]) => ({ dir, names }));
  };
  // A project something is written into is named by its research-first, or by its folder of skills where that one is left and skills of the
  // set alone are written, of which nothing was said (the phase-2 review of the install, 2026-12-25, finding 36).
  const names = ({ plans }) => plans.filter((plan) => plan.does === 'write').map((plan) => plan.name);
  const written = (folder) => (names(folder).includes(SKILL_NAME) ? path.join(folder.dir, SKILL_NAME) : names(folder).length ? folder.dir : '');
  const mine = projects.filter(({ own }) => own);
  const says = {
    from, to: kitHome, failed, dropped: binding.dropped, skipped: binding.skipped, skillSetOff: off,
    kept: home?.edited.length ? { dir: keptIn(kitHome), files: [...home.edited] } : null,
    left: [home, ...everywhere.filter((plan) => plan.does === 'write')].filter(Boolean)
      .map((plan) => ({ dir: plan.to, files: [...(plan.name ? plan.edited : []), ...plan.others] })).filter(({ files }) => files.length),
    newer: leftAs('newer'), linked: leftAs('linked'),
    skillConflicts: everywhere.filter((plan) => plan.does === 'theirs').map((plan) => plan.to),
    takenOut: everywhere.filter((plan) => plan.does === 'take out').map((plan) => plan.to),
    // This run's --into project and the skills of the set written there; and each project whose record is new, to be committed with the skills.
    bound: mine.map(written).join(''), boundSet: mine.flatMap(names).filter((name) => name !== SKILL_NAME),
    newRecords: projects.filter((folder) => written(folder) && !exists(path.join(folder.dir, RECORD))).map(written),
  };
  if (dryRun) return { dryRun: true, prune: home?.retired ?? [], refresh: projects.filter(({ own }) => !own).map(written).filter(Boolean), ...says };

  if (home) {
    if (says.kept) keepChanged(home, says.kept.dir);
    writeRecord(kitHome, [home]);
    writeTree(home);
  }
  const skills = [];
  const boundSet = [];
  const refreshed = [];
  const takenOut = new Set();
  let ownBound = false;
  const carryOut = ({ dir, plans }, wrote) => {
    if (plans.some((plan) => plan.does === 'write')) writeRecord(dir, plans);
    for (const plan of plans.filter(acts)) {
      writeTree(plan);
      if (plan.does === 'write') wrote(plan); else takenOut.add(plan.to);
    }
    if (plans.some((plan) => plan.does === 'take out')) writeRecord(dir, []);
  };
  // Everything after the kit's home runs inside try/finally: whatever throws - an explicit `--into` a project that cannot be written - the
  // state is still written, then the error goes on. What was written until then is in the record of each folder.
  try {
    for (const folder of roots) carryOut(folder, (plan) => skills.push(plan.to));
    // This run's `--into` project first, then every project bound before it (#328). A project
    // bound earlier is written inside its own try: one that cannot be written - a read-only mount,
    // a locked file - had thrown out of every later install, `--into` another project included.
    // It is reported, kept in the record, and the deploy goes on. An explicit `--into` still throws.
    for (const folder of [...projects.filter(({ own }) => own), ...projects.filter(({ own }) => !own)]) {
      const wrote = (plan) => { if (plan.name !== SKILL_NAME) boundSet.push(plan.to); };
      if (folder.own) { carryOut(folder, wrote); ownBound = true; continue; }
      try {
        carryOut(folder, wrote);
        if (written(folder)) refreshed.push(written(folder));
      } catch (err) {
        failed.push({ dir: path.join(folder.dir, SKILL_NAME), why: err.code ?? err.message });
      }
    }
  } finally {
    // Written from the one reading above (`installState`), never read again. `skillSetHashes` is how an older kit knew each SKILL.md it
    // had written: a folder of skills with a record says that itself, and only the others keep theirs here.
    // `boundProjects` is the list, in the order bound; `bound` stays the one last bound, the string
    // an older kit reads (it would drop a list, and keeps a key it does not know), and never names
    // a dropped project, which reading the state would otherwise fold back in. An `--into` that
    // failed is not recorded unless it already was. A source without a skill binds nothing, and
    // forgets no project bound by one that had it.
    const hashes = Object.entries(state.skillSetHashes ?? {}).filter(([folder]) => !exists(path.join(path.dirname(folder), RECORD)));
    const next = {
      ...installingInto(state, env), kitHome, deployedFrom: from, skills, skillSet: off ? 'off' : undefined, skillSetHashes: hashes.length ? Object.fromEntries(hashes) : undefined,
    };
    if (exists(path.join(from, 'skill'))) {
      const same = (a, b) => path.resolve(a) === path.resolve(b);
      const boundDirs = [
        ...projects.filter(({ own }) => !own || ownBound || binding.ownRecorded).map(({ dir }) => path.join(dir, SKILL_NAME)),
        ...binding.skipped.map((s) => s.dir),
      ];
      const last = ownBound ? path.join(binding.own, SKILL_NAME) : (state.bound && boundDirs.some((d) => same(d, state.bound)) ? state.bound : boundDirs.at(-1));
      Object.assign(next, { boundProjects: boundDirs, boundSet });
      if (last) next.bound = last; else delete next.bound;
    }
    writeInstallState(next, env);
  }
  // What was taken out is what is gone: a file another program holds stops one project part-way, and the preview's list said it was done.
  return {
    ok: true, files: home ? home.missing.length + home.same.length + home.changed.length : 0, pruned: home?.retired ?? [], skills, refreshed,
    skillSet: shippedSkills(from), ...says, takenOut: [...takenOut],
  };
}

/**
 * The machine config of the kit under its old name, where nothing has taken its place, or ''. An upgrade over the rename that skipped the
 * CHANGELOG's steps ran on the defaults without a word: a builder that would collect, and both gates softer than the operator had set them
 * (Fable's review, 2026-12-24, F-24). To rename it is the one remedy: a command that set role, posture and mode again was printed too, and
 * the new config it made held nothing of the evidence policy, the transport and the addresses, and ended this warning for good (the phase-2
 * review of the machine config, 2026-12-25, finding 22).
 */
export function oldNameConfig(env = process.env) {
  const now = configPath(env);
  const file = path.join(path.dirname(now), 'research-kit.config.json');
  return !exists(now) && exists(file) ? file : '';
}

export function uninstall({ kitHome = KIT_HOME, env = process.env, gitPaths = {}, dryRun = false } = {}) {
  const homes = kitHomes(env, kitHome);   // before the commit gate's half writes the record over
  const commit = removeCommitGate({ kitHome, env, gitPaths, dryRun });
  const edit = removeEditGate({ kitHome, env, dryRun, homes });
  return { commit, edit, elsewhere: registeredElsewhere({ env, homes }), dryRun };
}

export { ROLES, readJson };
