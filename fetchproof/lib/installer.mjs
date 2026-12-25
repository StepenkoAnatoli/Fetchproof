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
  exists, readText, writeText, ensureDir, readJson, today, sha256, sha256File, parseJson, jsonFault, isDirectory, readFileState, fileUnreadable,
  leadsOut, leadsOutRefusal, relative, removeFile,
} from './core.mjs';
import {
  KIT_HOME, EDIT_GATE_HOOK, RETIRED_EDIT_GATE_HOOKS, RETIRED_KIT_FILES, SKILL_NAME,
  hooksPath, setHooksPath, setPreviousHooksPath, PREVIOUS_HOOKS_KEY, repositoryHooksPath, runtimePaths, skillLocations, skillRoots, readInstallState, writeInstallState,
  loadConfig, ROLES, namesHook, repoTopLevel, runGit, gitFailure, INSTALL_STATE_PATH,
} from './machine.mjs';
import { KIT_ROOT, HOOK_MODE, hookExecutability } from './scaffold.mjs';
import { GATE_REST_S } from './gate.mjs';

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
  const previous = hooksPath('global', gitPaths);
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
  const own = repositoryHooksPath(cwd, { ...gitPaths, machineWide: dir });
  const displaced = own ? { cwd, local: own.value, scope: own.scope } : null;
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
  const refusal = globalConfigRefusal(gitPaths);
  if (refusal) return { ok: false, dryRun, reason: `${refusal} - the commit gate cannot install` };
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

  // Checked before the install state is touched: a state recording a gate git never set made a
  // later `--uninstall` say the kit had not set it.
  const set = setHooksPath(dir, { scope: 'global', ...gitPaths });
  if (!set.ok) return { ok: false, reason: set.missing ? gitFailure(set) : `git config --global failed: ${set.message}` };
  const replaced = replacedFolder(previous, state, { own: dir, gitPaths, cwd });
  setPreviousHooksPath(replaced, gitPaths);
  writeInstallState({ ...state, kitHome, hooksPath: dir, previousHooksPath: replaced }, env);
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
 * git, or unset as doctor says of a folder that is gone, came back (Fable's review, 2026-12-24, F-27 and F-87). Where git runs no
 * folder and the state names no gate, git's record is a leftover. A record is kept as typed, and judged as git reads it, `~` its home.
 */
function replacedFolder(running, state, { own, gitPaths, cwd = gitPaths.cwd ?? process.cwd() }) {
  if (!running && !state.hooksPath) return null;
  const base = repoTopLevel({ ...gitPaths, cwd }) ?? cwd;
  // `other` or `missing`; null for no folder, and for a gate of the kit's.
  const theirs = (folder) => {
    if (!folder) return null;
    const read = runGit(['-c', `${PREVIOUS_HOOKS_KEY}=${folder}`, 'config', '--type=path', '--get', PREVIOUS_HOOKS_KEY], gitPaths).out;
    const at = handOnState({ previous: read || folder, base });
    return at.state === 'kit' || [own, state.hooksPath].some((gate) => ownGate(at.previous, gate)) ? null : at.state;
  };
  const inGit = runGit(['config', '--global', '--get', PREVIOUS_HOOKS_KEY], gitPaths).out;
  return [running, inGit].find(theirs) ?? (theirs(state.previousHooksPath) === 'other' ? state.previousHooksPath : null);
}

/** Is git's `core.hooksPath` value this kit's own gate folder, `own`? */
function ownGate(hooks, own) {
  return typeof hooks === 'string' && hooks !== '' && Boolean(own) && path.resolve(hooks) === path.resolve(own);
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
  const read = runGit(['config', '--global', '--includes', '--get', 'core.hooksPath'], gitPaths);
  if (!read.ok && read.status !== 1) return { ok: false, dryRun, reason: `${gitFailure(read)} - the commit gate was not removed, and the install state is unchanged` };
  const current = read.ok ? read.out : null;
  // With no record of the kit's gate in the state - moved aside, or deleted - the gate is still known by its path: this
  // kit's own githooks. Read as "not the kit's", the gate was left in place, exit 0 (round 6 of the phase-2 review of the
  // locks, 2026-11-13, F2).
  const own = path.join(kitHome, 'githooks');
  const ours = state.hooksPath ? current === state.hooksPath : ownGate(current, own);
  if (!ours) {
    // The preview answers before anything is written, on this branch as on the next: a dry
    // run that UNSET the installed gate was found on 2026-10-03 (outside audit) - `--dry-run`
    // was read after the uninstall had run.
    if (dryRun) return { ok: true, dryRun: true, restored: undefined, left: current ?? null };
    writeInstallState({ ...state, hooksPath: null, previousHooksPath: null }, env);
    return { ok: true, restored: undefined, left: current ?? null };
  }
  const previous = replacedFolder(current, state, { own, gitPaths });
  if (dryRun) return { ok: true, dryRun: true, restored: previous };
  const set = setHooksPath(previous, { scope: 'global', ...gitPaths });
  if (!set.ok) {
    return { ok: false, reason: `git config --global failed: ${set.message} - core.hooksPath still names the kit's gate, and the install state is unchanged` };
  }
  setPreviousHooksPath(null, gitPaths);
  writeInstallState({ ...state, hooksPath: null, previousHooksPath: null }, env);
  return { ok: true, restored: previous };
}

// ---------------------------------------------------------------- the edit-time gate

/**
 * The runtime's settings file, read once: `absent`, `readable`, `repairable`, `unfamiliar`, or `unreadable` - a
 * file that is there and cannot be read (`readFileState`, tried again as a held rename is, ADR-0252), with the
 * refusal's words in `reason`. Read as the empty text, a reading another program refused for a moment was `{}`
 * and `readable`: the install wrote the file back holding the kit's hook alone, the operator's other settings and
 * hooks gone and the dated backup written empty, and the uninstall, finding nothing left, deleted it (named not
 * covered by ADR-0252, the sweep of its class, 2026-11-10).
 */
function readSettings(file) {
  const read = readFileState(file, { retry: true });
  if (read.absent) return { state: 'absent', settings: {}, text: '' };
  if (read.text === undefined) return { state: 'unreadable', settings: {}, text: '', reason: fileUnreadable(file, read).message };
  const { text } = read;
  try {
    const parsed = parseJson(text || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return knownHookShape(parsed)
        ? { state: 'readable', settings: parsed, text }
        : { state: 'unfamiliar', settings: {}, text, error: UNFAMILIAR_SHAPE };
    }
    return { state: 'unfamiliar', settings: {}, text };
  } catch {
    // By its place alone: the file's `env` can hold a key, and JSON.parse's words quote what stands there (`jsonFault`).
    const error = `it does not parse (${jsonFault(text)})`;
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

function hookCommand(kitHome) {
  return `node "${path.join(kitHome, ...EDIT_GATE_HOOK.split('/'))}"`;
}

function entriesOf(settings) {
  const pre = settings?.hooks?.PreToolUse;
  return Array.isArray(pre) ? pre : [];
}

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
  return `replaced ${removed.length} registration(s) of the kit's hook at another path, or at a name it no longer has: ${removed.join(', ')}`;
}

/** What the installer left: a hook with the gate's name that it does not know for the kit's. */
const leftNote = (left, file) => (!left.length ? ''
  : `left ${left.length} registration(s) of a hook that has the gate's name and is not known for the kit's: ${left.join(', ')} - if an older kit wrote ${left.length === 1 ? 'it' : 'one'}, take it out of ${file}`);

/** What the edit hook's second line has said in every version, by which a kit in a folder of any name is known. */
const HOOK_MARK = 'the edit-time adapter (ADR-0012';

/**
 * The hook a registered command runs, where it has the name of one the kit ships or shipped: `{ name, file, kits }`; else null.
 * `kits` says it is the kit's: at the deployed kit's path, whatever version stands there, in a folder named `fetchproof`, or by
 * what the file says it is. Any other is somebody's own hook of that name. By its name alone `~/.claude/hooks/edit-gate.mjs`, a
 * user's own, was the kit's, and an install and an uninstall each took it out without a word (Fable's review, 2026-12-24, F-90;
 * ADR-0063, amended).
 */
function namedHook(command, kitHome) {
  const name = [EDIT_GATE_HOOK, ...RETIRED_EDIT_GATE_HOOKS].find((hook) => namesHook(command, hook));
  if (!name) return null;
  const file = registeredPath(command);
  const deployed = namesHook(command, path.join(kitHome, ...name.split('/')));
  const inKitFolder = `/${file.split('\\').join('/')}`.toLowerCase().endsWith(`/fetchproof/${name}`);
  const kits = deployed || inKitFolder || readText(file, '').split('\n').slice(0, 3).join('\n').includes(HOOK_MARK);
  return { name, file, kits, current: deployed && name === EDIT_GATE_HOOK };
}

/** The entries of `PreToolUse` without the kit's hooks, and the hooks taken out and left. An entry goes only where the kit's was all it held. */
function withoutKitHooks(settings, kitHome) {
  const removed = [];
  const left = [];
  const kept = entriesOf(settings).flatMap((entry) => {
    if (!entry.hooks?.length) return [entry];
    const hooks = entry.hooks.filter((hook) => {
      const named = namedHook(String(hook.command ?? ''), kitHome);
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
 * It writes the runtime's settings file and its backup, and nothing else: the mode is saved by its caller, before
 * anything is written (`install-hooks`, with the role and the posture). Saved here after the settings file, a config
 * another program would not let the save read refused the run halfway - the commit gate installed, the settings file
 * rewritten with the new mode's registration, the config keeping the old mode, and "Nothing was written to it" said
 * (round 5 of the phase-2 review of the locks, 2026-11-13, F3; ADR-0252, amended).
 */
export function installEditGate({ kitHome = KIT_HOME, env = process.env, dryRun = false, mode = '', failOpen = undefined } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  if (read.state === 'unfamiliar') {
    return { ok: false, reason: `${file} is in a state the installer does not recognise${read.error ? ` (${read.error})` : ''} - refusing to rewrite it`, error: read.error };
  }
  // Refused before the dry run answers, as the real run refuses it: nothing is written, no backup either (ADR-0252).
  if (read.state === 'unreadable') return { ok: false, dryRun, reason: read.reason };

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
  const { kept, removed: kits, left } = withoutKitHooks(read.settings, kitHome);
  const removed = [...new Set(kits.filter((hook) => !hook.current).map((hook) => hook.file))];
  const notes = { removed, note: retiredRepairNote(removed), left: leftNote(left, file) };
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

  if (exists(file)) {
    const backup = `${file}.bak-${today()}`;
    // Open to nobody the file it copies is not: its `env` can hold a key.
    if (!exists(backup)) writeText(backup, read.text, { mode: fs.statSync(file).mode & 0o777 });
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

export function removeEditGate({ kitHome = KIT_HOME, env = process.env, dryRun = false } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  if (read.state === 'absent') return { ok: true, file, removed: 0 };
  if (read.state === 'unfamiliar') return { ok: false, reason: `${file} does not parse - refusing to rewrite it` };
  // Neither rewritten nor removed: read as `{}`, it held nothing, and the file was deleted (ADR-0252).
  if (read.state === 'unreadable') return { ok: false, dryRun, reason: read.reason };

  const { kept, removed: kits, left: others } = withoutKitHooks(read.settings, kitHome);
  const removed = kits.length;
  const left = leftNote(others, file);
  // Containers the kit's entry leaves empty go too, and a file with nothing left is removed:
  // --uninstall on a machine that had no settings file left {"hooks": {"PreToolUse": []}}
  // behind (found 2026-09-27). An empty settings file and none behave the same.
  if (dryRun) return { ok: true, dryRun: true, file, removed, left };
  const hooks = { ...(read.settings.hooks ?? {}), PreToolUse: kept };
  if (!kept.length) delete hooks.PreToolUse;
  const next = { ...read.settings, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  if (!Object.keys(next).length) {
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
export function settingsState({ env = process.env, kitHome = KIT_HOME } = {}) {
  const file = runtimePaths(env).settingsPath;
  const read = readSettings(file);
  // A report: a settings file it cannot read is answered as before, no registration, and the installer the
  // remedy names refuses it in words that name the file and why (ADR-0252).
  if (read.state === 'absent' || read.state === 'unreadable') return 'none';
  if (read.state === 'unfamiliar') return 'unfamiliar';

  const kits = entriesOf(read.settings).flatMap((e) => (e.hooks ?? []).map((h) => namedHook(String(h.command ?? ''), kitHome))).filter((hook) => hook?.kits);
  const ours = kits.filter((hook) => hook.name === EDIT_GATE_HOOK);
  if (ours.some((hook) => hook.current)) return 'current';
  if (ours.length) return exists(ours[0].file) ? 'foreign' : 'dangling';
  return kits.length ? 'retired' : 'none';
}

/**
 * The hook entry registered for `kitHome`'s edit gate, as the settings file holds it, or null when
 * none names it - what doctor compares with the machine's posture (ADR-0245). A posture changed
 * after the install (`install-hooks --fail-closed --git-only`, a hand edit of the config) leaves a
 * registration the installer would not write now, and nothing else would say so.
 */
export function editGateRegistration({ env = process.env, kitHome = KIT_HOME } = {}) {
  const read = readSettings(runtimePaths(env).settingsPath);
  if (read.state === 'absent' || read.state === 'unfamiliar') return null;
  const expected = path.join(kitHome, ...EDIT_GATE_HOOK.split('/'));
  for (const entry of entriesOf(read.settings)) {
    const hook = (entry.hooks ?? []).find((h) => namesHook(String(h.command ?? ''), expected));
    if (hook) return hook;
  }
  return null;
}

/** The path of the gate's hook, under its name or a retired one, inside a registered command, whether or not it is quoted. */
export function registeredPath(command) {
  const words = String(command).match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? [];
  const word = words.find((text) => [EDIT_GATE_HOOK, ...RETIRED_EDIT_GATE_HOOKS].some((name) => namesHook(text, name)));
  return (word ?? '').replace(/"([^"]*)"|'([^']*)'/g, '$1$2');
}

// ---------------------------------------------------------------- deploy

/**
 * Every file under `root`, relative and POSIX-spelled.
 *
 * Both reads are guarded, and both guards are for a shape that exists on real machines:
 * `readdirSync` on a path that is a FILE (ENOTDIR - a leftover `fetchproof` tarball, an
 * env var pointing at the wrong thing) and `statSync` on an entry that vanished or
 * dangles (ENOENT - a symlink whose target moved, a file deleted between the readdir and
 * the stat). `doctor` is the command an operator runs when something looks broken, so it
 * must name a problem rather than become one; `deployedDrift` reaching it with
 * `FETCHPROOF_HOME` naming a regular file printed a raw ENOTDIR stack trace instead
 * (found 2026-09-29, break-test).
 */
function listTree(root, { limit = Infinity } = {}) {
  const out = [];
  // Each real folder once: a link back to an ancestor otherwise re-lists the tree on every
  // lap until ELOOP ends it, ~40 copies of each file (found 2026-09-29, break-test).
  const seen = new Set();
  const walk = (dir) => {
    let real;
    try { real = fs.realpathSync(dir); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }        // a file, a refusal, a vanished folder
    for (const name of names) {
      if (out.length >= limit) return;                            // the caller asked for a few
      if (name === 'node_modules' || name === '.git' || name === '__pycache__') continue;
      const abs = path.join(dir, name);
      let stat;
      try { stat = fs.statSync(abs); } catch { continue; }        // a dangling symlink, or a race
      if (stat.isDirectory()) { walk(abs); continue; }
      out.push(path.relative(root, abs).split(path.sep).join('/'));
    }
  };
  if (isDirectory(root)) walk(root);
  return out;
}

/**
 * A deploy MIRRORS; it does not merge.
 *
 * `RETIRED_KIT_FILES` was a hand-maintained list of paths the kit used to ship, and it
 * only ever names what somebody remembered to add. Deploying a 26-module kit over a
 * 34-module one left 27 files from the previous implementation sitting in the deployed
 * tree - old modules, an old entrypoint, twelve old test files and five recipes that no
 * longer exist in any source. `decompose --recipes` listed ten recipes, half of them
 * from a kit that was replaced.
 *
 * The deployed tree is meant to BE the kit. So anything the source does not ship is
 * removed, and the list is reported rather than silent - a stale deployed copy silently
 * defeats an update, which is the whole reason ADR-0012 asked for pruning at all.
 *
 * Removed only where it is a file of `to` itself, reached through no link on the way (`reachedPlainly`): a link to a
 * folder inside a bound skill folder had a plain install's mirror remove every file in the folder it named that the kit
 * does not ship - research/'s files, up to the whole working tree (the phase-2 review of the locks, round 9, 2026-11-15,
 * F1). A file found through a link is left, with the link; a link at a name the kit does not ship is removed as a link,
 * never what it names. `deploy` refuses a tree holding a link that leads out of the folder before anything is written
 * (`treeRefusal`); this keeps a link that stays inside it from being gone through either.
 */
function copyTree(from, to, { prune = [], mirror = false } = {}) {
  const written = [];
  const before = mirror ? new Set(listTree(to)) : new Set();
  let realTo = null;
  const reachedPlainly = (rel) => {
    try {
      realTo ??= fs.realpathSync.native(to);
      const parent = fs.realpathSync.native(path.dirname(path.join(to, ...rel.split('/'))));
      return path.relative(parent, path.join(realTo, ...rel.split('/').slice(0, -1))) === '';
    } catch {
      return false;
    }
  };

  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const rel = path.relative(from, abs);
      // `__pycache__` is CPython's byproduct of the conformance runners the suite spawns: not the
      // kit, hidden from git by .gitignore, and until 2026-10-04 deployed anyway, after which
      // `deployedDrift` counted it as a stale file on every machine that ran the suite (break-test
      // pass 4, F1). Skipped in both walks, so neither the mirror nor the drift report sees it.
      if (rel.split(path.sep)[0] === 'node_modules' || name === '.git' || name === '__pycache__') continue;
      if (fs.statSync(abs).isDirectory()) { walk(abs); continue; }
      const target = path.join(to, rel);
      ensureDir(path.dirname(target));
      // The deployer's copy must stay writable. Earlier output can be read-only even when
      // the incoming source is writable; restore write access before copyFileSync opens it.
      // Windows chmod changes write permission only (E-04/E-05 in the break-test corpus).
      const mode = fs.statSync(abs).mode & 0o777;
      if (fs.existsSync(target)) {
        const dest = fs.statSync(target);
        if (dest.isFile() && (dest.mode & 0o200) === 0) fs.chmodSync(target, (dest.mode & 0o777) | 0o200);
      }
      fs.copyFileSync(abs, target);
      // Normalize explicitly: source-mode propagation is measured, not an API guarantee.
      // Preserve ordinary POSIX permission/execute bits and make Windows output writable.
      fs.chmodSync(target, mode | 0o200);
      if (process.platform !== 'win32' && rel.split(path.sep)[0] === 'githooks') fs.chmodSync(target, HOOK_MODE);
      written.push(rel.split(path.sep).join('/'));
    }
  };
  walk(from);

  const pruned = [];
  for (const rel of prune) {
    const target = path.join(to, ...rel.split('/'));
    if (!exists(target) || !reachedPlainly(rel)) continue;
    removeFile(target);
    pruned.push(rel);
  }

  if (mirror) {
    const shipped = new Set(written);
    for (const rel of before) {
      if (shipped.has(rel) || pruned.includes(rel) || !reachedPlainly(rel)) continue;
      removeFile(path.join(to, ...rel.split('/')));
      pruned.push(rel);
    }
    // Directories the pruning emptied are removed too, deepest first.
    for (const dir of [...new Set(pruned.map((rel) => path.dirname(rel)))].filter((d) => d !== '.').sort((a, b) => b.length - a.length)) {
      const abs = path.join(to, ...dir.split('/'));
      try { if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs); } catch { /* not empty, or gone */ }
    }
  }

  return { written, pruned };
}

/**
 * The refusal (`leadsOutRefusal`, `LINK_OUT`) of the first name `copyTree(from, to)` would write into the project at
 * `root` - the folder `to`, then each file - that is no file of that project by the kit's one rule (`leadsOut`, ADR-0270),
 * or that leaves the folder `to` (`treeRefusal`), or null. `copyTree` writes, and makes writable, through whatever link
 * stands at a name: a link at a bound project's .claude/skills/research-first/SKILL.md had the kit's SKILL.md written over
 * the file it named outside the project (the phase-2 review of the locks, round 8, 2026-11-15, outside its task, (b)). A
 * `mirror` copy also removes each file it finds in `to` that the kit does not ship, found through links as `listTree`
 * finds them, so those names are judged too.
 */
function projectTreeRefusal(root, from, to, { mirror = false } = {}) {
  const judged = leadsOut(root, to);
  if (judged) return leadsOutRefusal(root, to, judged);
  return treeRefusal(from, to, { mirror, project: root });
}

/**
 * The refusal (`LINK_OUT`) of the first name `copyTree(from, to)` would write, or a `mirror` copy remove, that is not a file
 * of the folder `to` itself by the kit's one rule (`leadsOut(to, name)`), or null - a link at the name, or on its path below
 * `to`, that leads out of the folder, names nothing or loops. The kit's own files go in a folder the kit owns, so the rule's
 * root there is that folder, not the project around it: a link that stayed in the project passed, and a deploy wrote the
 * kit's SKILL.md over the project's ledger through a link at research-first/SKILL.md, and a plain install's mirror removed
 * every file of research/ through a link at a bound set skill's refs (the phase-2 review of the locks, round 9, 2026-11-15,
 * F1). Of a folder in `project`, a name that leads out of the project is refused in the rule's own words first, and every
 * name is shown as the project names it; of the machine's own folders - the kit's home, the personal skill folders - as it
 * is. A folder that is itself a link is judged by its real path, as a project that lives under a link is.
 */
function treeRefusal(from, to, { mirror = false, project = null } = {}) {
  const shown = (p) => (project === null ? path.resolve(p) : relative(path.resolve(project), path.resolve(p)));
  const named = (rels) => rels.map((rel) => path.join(to, ...rel.split('/')));
  for (const target of [...named(listTree(from)), ...(mirror ? named(listTree(to)) : [])]) {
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

/** Where the kit keeps its skill set (ADR-0146): one directory per skill, beside `skill/`. */
export const SKILL_SET_DIR = 'skills';

/**
 * The skill set's names: each directory under `skills/` that holds a SKILL.md, sorted. A
 * directory without one is not a skill, and a runtime would not discover it either.
 */
export function shippedSkills(from = KIT_ROOT) {
  const dir = path.join(from, SKILL_SET_DIR);
  if (!isDirectory(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => isDirectory(path.join(dir, name)) && exists(path.join(dir, name, 'SKILL.md')))
    .sort();
}

/**
 * Whether a set skill's target folder may be written: it is absent, or its SKILL.md is,
 * byte for byte, the one the kit last deployed there (`skillSetHashes` in the install state)
 * or the one it would deploy now. Any other folder is somebody else's skill that happens to
 * share a name - `brainstorming` is a common one - and the deploy had overwritten its
 * SKILL.md and left its other files mixed with the kit's (found 2026-10-06, review). Such a
 * folder is left as it is and reported.
 *
 * The content decides, never the path alone: a recorded path outlives the kit's copy, and a
 * user who replaced it had his skill overwritten through the record (second review, same
 * day). The hashes accumulate across deploys, so the kit's copy in a project bound earlier is
 * still recognised after an update changed the source.
 */
function setSkillIsKits(target, src, hashes) {
  if (!exists(target)) return true;
  const mine = path.join(target, 'SKILL.md');
  if (!isDirectory(target) || !exists(mine)) return false;
  const current = sha256File(mine);
  return current === hashes[path.resolve(target)] || current === sha256File(path.join(src, 'SKILL.md'));
}

/** The SKILL.md hash the kit last deployed at each set-skill path, from the install state. */
function recordedSetSkills(env, state = readInstallState(env)) {
  const recorded = (state ?? {}).skillSetHashes;
  if (!recorded || typeof recorded !== 'object' || Array.isArray(recorded)) return {};
  return Object.fromEntries(Object.entries(recorded).filter(([, h]) => typeof h === 'string'));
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
 * Whether the research-first copy in a personal skill root, or in a project bound EARLIER (#328), may be
 * refreshed: its SKILL.md is the one the kit last wrote there (`skillSetHashes`), the one it would write now, or
 * a deployed kit's own (`deployedSkills`) - what the install that wrote the copy deployed with it, for a copy
 * written before the kit kept its hash. An edited copy is left as it is, as a set skill is, and reported; the
 * first cut copied over it in every bound project on every plain install, and the personal copy was still written
 * over, edited or not (the review from six points of view, 2026-12-24, F-13; ADR-0146, amended). `--into` a project,
 * an explicit request, still replaces its copy. `{ kits }`, or `{ error }` when the copy cannot be read.
 */
function skillCopyState(dir, src, hashes, deployed) {
  const file = path.join(dir, 'SKILL.md');
  // A SKILL.md the kit cannot read is not an edit: it was reported as one, with `--into` as the
  // remedy, and `--into` then failed on the same file. It is a failure, with the reason.
  // A SKILL.md the project deleted is written again, as a set skill it deleted is.
  const read = readFileState(file, { bytes: true });
  if (read.absent) return { kits: true };
  if (read.unreadable) return { error: read.notFile ? `${file} is not a file` : read.code };   // a folder, a fifo; or refused
  const current = sha256(read.bytes);
  return { kits: current === hashes[path.resolve(dir)] || current === sha256File(path.join(src, 'SKILL.md')) || deployed.includes(current) };
}

/** The research-first SKILL.md of the kit deployed at `kitHome`, and of the one the install state records, by hash: read before a deploy replaces them. */
function deployedSkills(kitHome, state) {
  return [kitHome, state?.kitHome].filter(Boolean).map((home) => sha256File(path.join(home, 'skill', 'SKILL.md')));
}

/**
 * The set-skill targets a deploy would write, split into the kit's and somebody else's.
 * `projectDirs` adds each bound project skill directory, beside its research-first skill.
 */
function setSkillTargets({ from, env, projectDirs = [], state }) {
  const set = shippedSkills(from);
  const recorded = recordedSetSkills(env, state);
  const skill = exists(path.join(from, 'skill'));
  const targets = [];
  for (const root of skill ? skillRoots(env) : []) for (const name of set) targets.push({ name, target: path.join(root, name), bound: false });
  for (const projectDir of skill ? projectDirs : []) for (const name of set) targets.push({ name, target: path.join(projectDir, name), bound: true, projectDir });
  const write = [];
  const conflicts = [];
  for (const t of targets) {
    (setSkillIsKits(t.target, path.join(from, SKILL_SET_DIR, t.name), recorded) ? write : conflicts).push(t);
  }
  return { set, write, conflicts: conflicts.map((t) => t.target) };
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
 * `deploy` is a full mirror (see `copyTree`), so drift is not a heuristic: every file under
 * the source tree should be present at the destination with the same bytes, and nothing
 * else should be there. Reported, never repaired - `doctor` diagnoses and `install.mjs`
 * acts, and a health check that quietly rewrote the thing it was measuring would destroy
 * the evidence of the problem it found.
 */
function compareTree(src, dest) {
  const missing = [];
  const changed = [];
  for (const rel of listTree(src)) {
    const target = path.join(dest, ...rel.split('/'));
    if (!exists(target)) { missing.push(rel); continue; }
    if (sha256File(path.join(src, ...rel.split('/'))) !== sha256File(target)) changed.push(rel);
  }
  const shipped = new Set(listTree(src));
  const extra = listTree(dest).filter((rel) => !shipped.has(rel) && !RETIRED_KIT_FILES.includes(rel));
  return { missing, changed, extra };
}

/**
 * The skill set (ADR-0146) drifts per skill. A root that holds research-first is a root the
 * kit deploys to, so a set skill absent there is missing - an install from before the set.
 * A folder of the same name that is not the kit's is somebody else's skill: not drift.
 */
function setSkillDrift(root, from, recorded) {
  const out = [];
  for (const name of shippedSkills(from)) {
    const location = path.join(root, name);
    const src = path.join(from, SKILL_SET_DIR, name);
    if (!setSkillIsKits(location, src, recorded)) continue;
    // `set`: the kit mirrors a set skill, so a file it no longer ships is drift (orphaned);
    // research-first is copied over, and its extras are not counted.
    out.push(isDirectory(location)
      ? { location, set: true, ...compareTree(src, location) }
      : { location, set: true, missing: listTree(src), changed: [], extra: [] });
  }
  return out;
}

export function deployedDrift({ from = KIT_ROOT, kitHome = KIT_HOME, env = process.env } = {}) {
  // `isDirectory`, not `exists`: a FILE at kitHome is not a deployment, and `exists` is
  // true for one - which sent `listTree` into `readdirSync` on a regular file and took
  // `doctor` down with an ENOTDIR stack trace. Absent means "not deployed here", which is
  // what the operator is told and what `install.mjs` fixes.
  const kit = isDirectory(kitHome) ? compareTree(from, kitHome) : { missing: listTree(from), changed: [], extra: [], absent: true };
  const skillSource = path.join(from, 'skill');
  const state = readInstallState(env);
  const recorded = recordedSetSkills(env, state);
  // `left`: a copy an install leaves as it is, so its difference is no drift an install would end. One that cannot be read refuses it.
  const skills = exists(skillSource)
    ? skillLocations(env).filter((l) => isDirectory(l)).map((location) => ({ location, ...compareTree(skillSource, location),
      left: skillCopyState(location, skillSource, recorded, deployedSkills(kitHome, state)).kits === false }))
    : [];
  for (const root of skillRoots(env)) {
    if (isDirectory(path.join(root, SKILL_NAME))) skills.push(...setSkillDrift(root, from, recorded));
  }

  const total = (d) => d.missing.length + d.changed.length + d.extra.length;
  return {
    kitHome,
    kit,
    skills,
    drifted: total(kit) + skills.filter((s) => !s.left).reduce((n, s) => n + s.missing.length + s.changed.length + (s.set ? s.extra.length : 0), 0),
  };
}

/** One line naming what drifted and what to run, or '' when the deployment matches. */
export function driftNote(drift) {
  if (!drift.drifted) return '';
  const parts = [];
  const say = (n, word) => (n ? `${n} ${word}` : '');
  const kit = [say(drift.kit.missing.length, 'missing'), say(drift.kit.changed.length, 'stale'), say(drift.kit.extra.length, 'orphaned')].filter(Boolean);
  if (kit.length) parts.push(`kit: ${kit.join(', ')}`);
  for (const s of drift.skills.filter((one) => !one.left)) {
    const bits = [say(s.missing.length, 'missing'), say(s.changed.length, 'stale'), say(s.set ? s.extra.length : 0, 'orphaned')].filter(Boolean);
    if (bits.length) parts.push(`skill ${s.location}: ${bits.join(', ')}`);
  }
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
  const projectDir = path.join(root, ...runtimePaths(env).projectSkillDir.split('/'));
  const location = path.join(projectDir, SKILL_NAME);
  const skillSource = path.join(from, 'skill');
  if (!isDirectory(location) || !exists(skillSource)) return [];
  return [{ location, ...compareTree(skillSource, location) }, ...setSkillDrift(projectDir, from, recordedSetSkills(env))];
}

/**
 * Files every kit version has shipped, since the repository's first commit: a folder holding all
 * three is a deployment of some kit. One was not enough - a project of somebody's own with a
 * `lib/core.mjs` was taken for a kit, and its other files were pruned (found 2026-10-01).
 */
const KIT_MARKERS = Object.freeze(['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs']);

/**
 * Why `kitHome` may not be mirrored into, or null when it may (ADR-0111).
 *
 * The mirror removes every file the kit does not ship, and it asked nothing of the folder
 * first: FETCHPROOF_HOME naming a folder of somebody's own files - a typo, a parent folder, a
 * shared tools directory - had them deleted and reported as "retired" (found 2026-10-01,
 * break-test). A folder may be mirrored into when it holds nothing, when it holds a kit, or when
 * the install state says the kit was deployed there and the folder still holds some of it.
 *
 * The record vouches for a deployment that lost a marker, never for a folder that lost all of the
 * kit (#327): the state file is per machine and outlives anything done to the folder, so a kit
 * removed and its path reused for the operator's own files read as "deployed here", and the
 * mirror pruned `notes.txt` as a retired file.
 */
function mirrorRefusal(kitHome, env, state) {
  const isFile = (rel) => { try { return fs.statSync(path.join(kitHome, ...rel.split('/'))).isFile(); } catch { return false; } };
  if (KIT_MARKERS.every(isFile)) return null;
  const recordedValue = state?.kitHome;
  const recorded = typeof recordedValue === 'string' && path.resolve(recordedValue) === path.resolve(kitHome);
  if (recorded && KIT_MARKERS.some(isFile)) return null;
  // A few files are all the refusal names. Listing every one to count them took 1.6 s for /usr
  // (77,000 files), and a home directory holds millions (found 2026-10-01).
  const present = listTree(kitHome, { limit: 4 });
  if (present.length === 0) return null;
  const sample = present.slice(0, 3).join(', ');
  const stale = recorded
    // Not "remove the record": deleting the state file does not make the folder a kit's, and it
    // loses the hooks, bound projects and skill hashes recorded beside the deployment.
    ? `${env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH} records a deployment here, but the folder holds none of the kit's files - move those files out of it, or point FETCHPROOF_HOME at an empty folder. `
    : '';
  return `${kitHome} is not a kit deployment - it holds files the kit does not ship (${sample}${present.length > 3 ? ', ...' : ''}), `
    + 'and a deploy mirrors, removing every file it does not ship. Nothing was changed. '
    + (stale || 'Point FETCHPROOF_HOME at an empty or new folder, or unset it to use the default.');
}

/**
 * Copy the kit to `~/.agents/fetchproof` and the skill to the personal root(s), and to every
 * project bound with `--into`, this run's and earlier ones (`boundProjects`). Overwrites by default - a stale deployed copy silently defeats an update - and prunes
 * kit files a past version shipped, because a copy-over deploy never removes anything.
 * Refuses, touching nothing, a folder that is not a kit deployment (`mirrorRefusal`), and a folder of the machine's it
 * writes - the kit's home, a personal skill folder - holding a link that leads out of it (`treeRefusal`).
 */
export function deploy({ from = KIT_ROOT, kitHome = KIT_HOME, env = process.env, dryRun = false, into = '' } = {}) {
  // ADR-0006: a typo in --into must refuse before the kit mirror, personal skills or
  // installation state are written. The preview judges the same project as the deploy.
  // .git may be a file (a worktree); AGENTS.md is a file and research/ is a directory.
  const projectFile = (name) => { try { return fs.statSync(path.join(into, name)).isFile(); } catch { return false; } };
  if (into && (!isDirectory(into) || !(isDirectory(path.join(into, '.git')) || projectFile('.git')
    || projectFile('AGENTS.md') || isDirectory(path.join(into, 'research'))))) {
    return {
      ok: false, dryRun, from, to: kitHome,
      refused: `${into} is not a project - --into needs a directory containing .git, AGENTS.md, or research/. No deployment files were changed.`,
    };
  }
  // The install state, read once, before anything is written, and written back from this reading at the end. One
  // that is there and cannot be read, or does not parse, refuses the deploy (ADR-0252, amended): it was read five
  // times, each a reading another program could refuse for a moment, and read as none it lost the kit's own
  // deployment for the folder check, the projects bound earlier and the skill hashes, and was written back without
  // them and without the hooks folder the install replaced.
  const { state, refusal: unread } = installState(env);
  if (unread) return { ok: false, dryRun, from, to: kitHome, refused: `${unread} No deployment files were changed.` };
  const refused = mirrorRefusal(kitHome, env, state);
  if (refused) return { ok: false, dryRun, from, to: kitHome, refused };
  const skillSource = path.join(from, 'skill');
  const binding = boundProjects({ env, into, state });
  const projectDirs = exists(skillSource) ? binding.dirs : [];
  // Decided before anything is written, from the state as it was: a set skill goes only where
  // the folder is absent or already the kit's; a same-named folder of somebody else's is left.
  // A personal root, and a project bound earlier, get research-first by the same rule (`skillCopyState`), judged
  // against the deployed kit's copy before the mirror below replaces it. A project whose copy cannot be
  // read is not written at all, and is reported as failed with the reason; a personal copy that cannot be
  // read refuses the deploy, as one that cannot be written does, before anything is written.
  const hashes = recordedSetSkills(env, state);
  const earlier = deployedSkills(kitHome, state);
  const personal = exists(skillSource) ? skillLocations(env).map((dir) => ({ dir, ...skillCopyState(dir, skillSource, hashes, earlier) })) : [];
  const unreadCopy = personal.find((copy) => copy.error);
  if (unreadCopy) return { ok: false, dryRun, from, to: kitHome, refused: `${path.join(unreadCopy.dir, 'SKILL.md')} cannot be read (${unreadCopy.error}), so whether it was edited is not known. No deployment files were changed.` };
  const kitsOwn = personal.filter((copy) => copy.kits).map((copy) => copy.dir);
  const refresh = projectDirs.filter((d) => d !== binding.own).map((d) => path.join(d, SKILL_NAME));
  const judged = new Map(refresh.map((dir) => [dir, skillCopyState(dir, skillSource, hashes, earlier)]));
  const unreadable = refresh.filter((dir) => judged.get(dir).error).map((dir) => ({ dir, why: judged.get(dir).error }));
  const edited = refresh.filter((dir) => !judged.get(dir).error && !judged.get(dir).kits);
  const writable = projectDirs.filter((d) => !judged.get(path.join(d, SKILL_NAME))?.error);
  const { set, write, conflicts: setConflicts } = setSkillTargets({ from, env, projectDirs: writable, state });
  const conflicts = [...personal.filter((copy) => !copy.kits).map((copy) => copy.dir), ...edited, ...setConflicts];
  // And what it writes into the machine's own folders - the kit's home, the personal research-first copies and set skills -
  // by the folder each is (`treeRefusal`): a link inside one that leads out of it refuses the deploy before anything is
  // written, its preview too, as a kit home that is no deployment does (the phase-2 review of the locks, round 9,
  // 2026-11-15, F1's class: the personal set skills are mirrored as a bound project's are).
  const machineTrees = [[from, kitHome, true],
    ...kitsOwn.map((target) => [skillSource, target, false]),
    ...write.filter((w) => !w.bound).map((w) => [path.join(from, SKILL_SET_DIR, w.name), w.target, true])];
  const machineLinked = machineTrees.map(([src, to, mirror]) => treeRefusal(src, to, { mirror })).find(Boolean);
  if (machineLinked) return { ok: false, dryRun, from, to: kitHome, refused: machineLinked.message };
  // What a deploy writes into a project is judged before anything is written (`projectTreeRefusal`, ADR-0270): this
  // run's --into project so refused refuses the deploy, nothing written, as a typo in --into does; a project bound
  // earlier is not written, and is reported as one that cannot be written is - it stays bound.
  const skillDirParts = runtimePaths(env).projectSkillDir.split('/').filter(Boolean);
  const linkedOut = new Map();
  for (const projectDir of writable) {
    const own = projectDir === binding.own;
    const dir = path.join(projectDir, SKILL_NAME);
    const trees = [...(own || !edited.includes(dir) ? [[skillSource, dir, false]] : []),
      ...write.filter((w) => w.bound && w.projectDir === projectDir).map((w) => [path.join(from, SKILL_SET_DIR, w.name), w.target, true])];
    const project = own ? into : path.resolve(projectDir, ...skillDirParts.map(() => '..'));
    const refusal = trees.map(([src, to, mirror]) => projectTreeRefusal(project, src, to, { mirror })).find(Boolean);
    if (refusal) linkedOut.set(projectDir, refusal);
  }
  if (binding.own && linkedOut.has(binding.own)) return { ok: false, dryRun, from, to: kitHome, refused: linkedOut.get(binding.own).message };
  const notWritten = [...linkedOut].map(([projectDir, err]) => ({ dir: path.join(projectDir, SKILL_NAME), why: err.message }));
  // What the deploy below would prune, computed the same way: retired files that are there, and
  // the mirror's extras. It listed every retired name whether or not it existed, and none of the
  // extras (2026-09-29, Arena break test: "would prune" three files on a machine never installed).
  if (dryRun) {
    const shipped = new Set(listTree(from));
    const retired = RETIRED_KIT_FILES.filter((rel) => exists(path.join(kitHome, ...rel.split('/'))));
    const extra = listTree(kitHome).filter((rel) => !shipped.has(rel) && !retired.includes(rel));
    return {
      dryRun: true, from, to: kitHome, prune: [...retired, ...extra], skillConflicts: conflicts,
      refresh: refresh.filter((dir) => judged.get(dir).kits && !linkedOut.has(path.dirname(dir))), failed: [...unreadable, ...notWritten],
      dropped: binding.dropped, skipped: binding.skipped,
    };
  }

  const copied = copyTree(from, kitHome, { prune: RETIRED_KIT_FILES, mirror: true });
  const skills = [];
  const written = [];
  let bound = '';
  const refreshed = [];
  const failed = [...unreadable, ...notWritten];
  const boundSetWritten = [];
  let ownBound = false;
  // Everything after the mirror runs inside try/finally: whatever throws - an explicit `--into` a
  // project that cannot be written - the state is still written with the hashes of what WAS
  // written, then the error goes on. The personal set skills were written, their hashes never
  // reached the state, and from the next kit update on they read as copies the operator edited.
  try {
    for (const target of kitsOwn) {
      copyTree(skillSource, target);
      skills.push(target);
    }
    // Each set skill is a sibling of research-first under the root, never inside it: a runtime
    // discovers subdirectories of a skills root that hold SKILL.md (ADR-0146).
    // Mirrored: the folder is the kit's (`setSkillTargets`), so a reference or script a later kit
    // no longer ships is removed rather than left to steer the skill (ADR-0146 decision 5).
    for (const t of write.filter((w) => !w.bound)) {
      copyTree(path.join(from, SKILL_SET_DIR, t.name), t.target, { mirror: true });
      skills.push(t.target);
      written.push(t.target);
    }

    // This run's `--into` project first, then every project bound before it (#328). A project
    // bound earlier is written inside its own try: one that cannot be written - a read-only mount,
    // a locked file - had thrown out of every later install, `--into` another project included.
    // It is reported, kept in the record, and the deploy goes on. An explicit `--into` still throws.
    const ordered = [...writable.filter((d) => d === binding.own), ...writable.filter((d) => d !== binding.own && !linkedOut.has(d))];
    for (const projectDir of ordered) {
      const dir = path.join(projectDir, SKILL_NAME);
      const own = projectDir === binding.own;
      const bind = () => {
        if (own || !edited.includes(dir)) { copyTree(skillSource, dir); written.push(dir); }
        for (const t of write.filter((w) => w.bound && w.projectDir === projectDir)) {
          copyTree(path.join(from, SKILL_SET_DIR, t.name), t.target, { mirror: true });
          written.push(t.target);
          boundSetWritten.push(t.target);
        }
      };
      if (own) { bind(); bound = dir; ownBound = true; continue; }
      try {
        bind();
        if (!edited.includes(dir)) refreshed.push(dir);
      } catch (err) {
        failed.push({ dir, why: err.code ?? err.message });
      }
    }
  } finally {
    // The hash of what was written, and only of that: research-first in a bound project is judged
    // by it next time, as a set skill is (`skillCopyState`, `setSkillIsKits`). And of a personal copy that
    // was the kit's, written now or not: with the kit replaced and the copy not, nothing else would tell.
    const skillSetHashes = { ...hashes };
    for (const target of [...kitsOwn, ...written]) {
      const hash = sha256File(path.join(target, 'SKILL.md'));
      if (hash) skillSetHashes[path.resolve(target)] = hash;
    }
    // Written from the one reading above (`installState`), never read again.
    // `boundProjects` is the list, in the order bound; `bound` stays the one last bound, the string
    // an older kit reads (it would drop a list, and keeps a key it does not know), and never names
    // a dropped project, which reading the state would otherwise fold back in. An `--into` that
    // failed is not recorded unless it already was. A source without a skill binds nothing, and
    // forgets no project bound by one that had it.
    const next = { ...state, kitHome, deployedFrom: from, skills, skillSetHashes };
    if (exists(skillSource)) {
      const same = (a, b) => path.resolve(a) === path.resolve(b);
      const boundDirs = [
        ...projectDirs.filter((d) => d !== binding.own || ownBound || binding.ownRecorded).map((d) => path.join(d, SKILL_NAME)),
        ...binding.skipped.map((s) => s.dir),
      ];
      const last = bound || (state.bound && boundDirs.some((d) => same(d, state.bound)) ? state.bound : boundDirs.at(-1));
      Object.assign(next, { boundProjects: boundDirs, boundSet: boundSetWritten });
      if (last) next.bound = last; else delete next.bound;
    }
    writeInstallState(next, env);
  }
  // `boundSet` in the result is this run's --into project's, for the line install.mjs prints.
  const boundSet = binding.own ? boundSetWritten.filter((t) => path.dirname(t) === binding.own) : [];
  return {
    ok: true, from, to: kitHome, files: copied.written.length, pruned: copied.pruned, skills, bound, boundSet,
    refreshed, failed, dropped: binding.dropped, skipped: binding.skipped, skillSet: set, skillConflicts: conflicts,
  };
}

export function uninstall({ kitHome = KIT_HOME, env = process.env, gitPaths = {}, dryRun = false } = {}) {
  const commit = removeCommitGate({ kitHome, env, gitPaths, dryRun });
  const edit = removeEditGate({ kitHome, env, dryRun });
  return { commit, edit, dryRun };
}

export { ROLES, readJson };
