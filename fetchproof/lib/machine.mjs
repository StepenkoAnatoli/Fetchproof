// machine.mjs - the machine's own state (ADR-0002, ADR-0010, ADR-0012, ADR-0020).
//
// The machine config, the install state, git's core.hooksPath and the hooks folder the install
// replaced, the runtime anchors, and the machine role with the collection policy that follows
// from it. Other modules reach past the project root too, for their own work - git and other
// child processes, the temp folder and the home directory (core.mjs's homeDir and tempBase),
// the network - though this header called this one the only module that did (independent
// audit 2026-11-04, FP-005 (A-6); ADR-0225).
//
// The config is read in THREE states - absent / readable / unreadable - because the old
// `try { parse } catch {}` collapsed "never configured" into "configured, and now
// corrupt", so a hardened machine silently reverted to the fail-open defaults.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from './programs.mjs';
import { fileURLToPath } from 'node:url';
import { PATHS, exists, presence, readText, readFileState, readMachineFile, jsonProblem, writeText, ensureDir, removeFile, readJson, nowIso, parseJson, homeDir, shownPath, isInside, askingGit, envWithout, ownIndex, PATHSPEC_SWITCHES, REPOSITORY_NAMES, repositoryChosenBy } from './core.mjs';

// ---------------------------------------------------------------- anchors (ADR-0012)

/**
 * The single place the kit states a runtime's paths. Every value is a DEFAULT the
 * machine config may override - a hardcoded skill root on a machine whose agent reads
 * another root installs a skill nothing discovers.
 */
export const RUNTIME_ANCHORS = Object.freeze({
  settingsPath: path.join(homeDir(), '.claude', 'settings.json'),
  skillRoots: Object.freeze([path.join(homeDir(), '.claude', 'skills')]),
  projectSkillDir: '.claude/skills',
});

/**
 * The machine's `.agents` root. `FETCHPROOF_HOME` outranks the OS-derived profile
 * result, whichever profile variables produced it — the githooks wrapper has always
 * honoured it, and a module that disagreed with the hook about where the kit lives was
 * a split answer to one question. The kit never monkey-patches `os.homedir()`.
 */
export function agentsHome(env = process.env) {
  return env.FETCHPROOF_HOME
    ? path.dirname(path.resolve(env.FETCHPROOF_HOME))
    : path.join(homeDir(), '.agents');
}

export function kitHome(env = process.env) {
  return env.FETCHPROOF_HOME ? path.resolve(env.FETCHPROOF_HOME) : path.join(homeDir(), '.agents', 'fetchproof');
}

export const KIT_HOME = kitHome();
export const CONFIG_PATH = path.join(homeDir(), '.agents', 'fetchproof.config.json');
export const INSTALL_STATE_PATH = path.join(homeDir(), '.agents', 'fetchproof.install.json');
export const SKILL_NAME = 'research-first';
export const EDIT_GATE_HOOK = 'hooks/edit-gate.mjs';

/** Names the kit used to ship. Recognising an old install requires naming it. */
export const RETIRED_EDIT_GATE_HOOKS = Object.freeze(['hooks/claude-pretooluse.mjs', 'hooks/claude-gate.mjs']);
export const RETIRED_FLAGS = Object.freeze({ '--claude-only': '--edit-only', '--no-claude': '--no-edit-gate' });
export const RETIRED_PROJECT_SKILL_DIRS = Object.freeze(['.agents/skills']);
export const RETIRED_CONFIG_KEYS = Object.freeze({ claudeGate: 'editGate.mode' });
export const RETIRED_ENV_VARS = Object.freeze({ CLAUDE_SETTINGS_PATH: 'FETCHPROOF_EDIT_GATE_SETTINGS' });

/**
 * Does this registered command name that hook file?
 *
 * The kit spells its hook paths with forward slashes and the installer writes a NATIVE
 * path, so on Windows the registration reads `...\hooks\edit-gate.mjs` while every
 * detector looks for `hooks/edit-gate.mjs`. Matching literally made the installer write
 * a second registration beside its own and doctor report `none` for a gate that was
 * installed - so separators are normalised in the one place that knows these names.
 */
export function namesHook(command, hookPath) {
  const normalize = (text) => String(text ?? '').split('\\').join('/');
  return normalize(command).includes(normalize(hookPath));
}

/** Every key the kit reads, with its default; doctor names any other (`unknownKeys`). */
export const DEFAULTS = Object.freeze({
  failOpen: true,
  editGate: Object.freeze({ mode: 'ask', approve: false, settingsPath: '' }),
  evidencePolicy: 'pluralist',
  role: 'collector',
  transport: '',
  searchTransport: '',
  serpapiKey: '',
  searxngUrl: '',
  skillRoots: Object.freeze([]),
  projectSkillDir: '',
  maxAgeDays: 180,
  browserPath: '',
});

/** The two roles an operator may declare; `unknown` is a state the kit resolves to (ADR-0023), never one of them. */
export const ROLES = Object.freeze(['collector', 'builder']);
export const EVIDENCE_POLICIES = Object.freeze(['pluralist', 'strict']);
export const EDIT_GATE_MODES = Object.freeze(['ask', 'hard-block', 'off']);
/** What each typed config key holds, for the finding that names one ill-typed (#310). The
 *  schema lives here, so the key names do: a vendor's key named in doctor's code is the leak
 *  NFR-3 refuses. The two transport keys' names are added where they are known (doctor). */
export const CONFIG_KEY_HOLDS = Object.freeze({
  transport: 'a string (a transport name)', searchTransport: 'a string (a search provider name)',
  serpapiKey: 'a string', searxngUrl: 'a string (a URL)', browserPath: 'a string (a path)',
  projectSkillDir: 'a string (a path)', 'editGate.settingsPath': 'a string (a path)', 'editGate.approve': 'true or false, unquoted',
  skillRoots: 'a list of paths', maxAgeDays: 'a number',
});

// ---------------------------------------------------------------- a value from the environment

/**
 * What to say of a variable that holds a reference nothing filled in, `${NAME}` whole; '' for any other value.
 *
 * Claude Code hands an MCP server the text of a reference whose variable is not set, and gives its programs the `env` of its
 * settings as written, so a token, a key or an address read from the environment can be that text. It was taken for one, ahead
 * of a good value in the next place the kit looks: GitHub was sent `${FETCHPROOF_GITHUB_TOKEN}` and answered 401 (the phase-2
 * review of the docs, round 3, 2026-12-23, finding 15). The reference is quoted only where what it names is spelled as such a
 * variable is, so a token pasted between the braces is not shown.
 */
export function unfilledReference(env, name) {
  const value = String(env[name] ?? '').trim();
  if (!/^\$\{[^{}]*\}$/.test(value)) return '';
  const shown = /^\$\{[A-Z][A-Z0-9_]{0,63}\}$/.test(value) ? `the text ${value}` : 'the text of a reference';
  return `${name} holds ${shown}, which nothing filled in: the variable is not set where the agent was started, or its config does not fill in references`;
}

/** The variable's value, trimmed; '' where it is not set or holds a reference nothing filled in. */
export function readVariable(env, name) {
  return unfilledReference(env, name) ? '' : String(env[name] ?? '').trim();
}

/**
 * The keys and tokens this machine holds where the kit reads one, `[{ name, value }]`: the environment's and the machine
 * config's. For one comparison, `credentialsIn`'s (artifact-validator.mjs; ADR-0301), of a package or a project. A value under
 * 16 characters is left out: no vendor the kit calls issues so short a key, and a stand-in like "test" is a word of
 * ordinary text. The Firecrawl CLI's own login is the CLI's, and is not read.
 */
export function heldKeys(env = process.env) {
  const held = ['FIRECRAWL_API_KEY', 'SERPAPI_API_KEY', 'FETCHPROOF_GITHUB_TOKEN', 'GITHUB_TOKEN'].map((name) => ({ name, value: readVariable(env, name) }));
  held.push({ name: "the machine config's serpapiKey", value: loadConfig(env, { refreshLastGood: false }).serpapiKey.trim() });
  return held.filter(({ value }) => value.length >= 16);
}

// ---------------------------------------------------------------- config, in three states

/**
 * Precedence, highest first (the path-precedence contract):
 *   1. an explicit argument   2. `FETCHPROOF_CONFIG`
 *   3. `FETCHPROOF_HOME`'s `.agents` root   4. the OS profile's `.agents`
 * A higher authority is never silently replaced by a lower one.
 */
export function configPath(env = process.env, explicit = '') {
  if (explicit) return path.resolve(explicit);
  if (env.FETCHPROOF_CONFIG) return resolveConfigVariable(env.FETCHPROOF_CONFIG);
  return path.join(agentsHome(env), 'fetchproof.config.json');
}

/** The repository top level per working directory: one git call per folder, not per read. */
const TOP_LEVELS = new Map();

/**
 * `FETCHPROOF_CONFIG`, resolved to the file the commit hook reads (#367). Used as typed,
 * `fp.json` named another file one directory down and `fp.json/` read as absent, so a declared
 * builder became the collector default. git runs the hook from the repository's top level, so a
 * relative value is resolved there, from any subdirectory, and against the working directory
 * outside a repository; doctor still warns about it, because another repository names another
 * file. Trailing separators of both kinds are dropped first, as the hook drops them.
 */
function resolveConfigVariable(raw) {
  const value = raw.replace(/[\\/]+$/, '') || raw;
  if (path.isAbsolute(value)) return path.resolve(value);
  const cwd = process.cwd();
  if (!TOP_LEVELS.has(cwd)) TOP_LEVELS.set(cwd, repoTopLevel({ cwd }));
  return path.resolve(TOP_LEVELS.get(cwd) ?? cwd, value);
}

function lastGoodPath(file) {
  return `${file}.last-good`;
}

/**
 * The file that is there on a machine set to fail closed: all the commit hook reads of the posture, when it can start neither node nor
 * the kit to ask (ADR-0312). It stands beside the kit's folder, where the hook looks from its own path, and outside it, so an install
 * leaves it (ADR-0002). It says nothing but that it is there.
 */
export function failClosedMark(env = process.env) {
  return path.join(agentsHome(env), 'fetchproof.fail-closed');
}

/** Whether anything is at the mark's name, a link to nothing included: what the hook asks. No, as in sh, where this user may not look. */
export function markedFailClosed(env = process.env) {
  try { return Boolean(fs.lstatSync(failClosedMark(env))); } catch { return false; }
}

const MARK_TEXT = `This machine is set to fail closed: the commit gate blocks a commit it cannot judge.
The commit hook reads that this file is there, and nothing of it. To end it, run install-hooks.mjs --fail-open.
`;

/** Puts the mark there, or takes it out. */
export function markFailClosed(closed, env = process.env) {
  const file = failClosedMark(env);
  if (!closed) { removeFile(file); return; }
  if (markedFailClosed(env)) return;
  ensureDir(path.dirname(file));
  writeText(file, MARK_TEXT);
}

/**
 * Marks a machine whose config says fail-closed, for one edited by hand: the commit gate asks at each commit it is run for, and an install
 * once. The other way it does nothing: a config that says fail-open leaves the mark, for `install-hooks.mjs --fail-open` and doctor's
 * finding. A config that FETCHPROOF_CONFIG names counts for an install alone (`anyConfig`): the variable is one shell's, the mark the
 * machine's. The config is read again once the mark is there: a `--fail-open` that ran in between had taken out a mark that was not there
 * yet, and the one put there since goes too.
 */
export function keepMark(env = process.env, { anyConfig = false } = {}) {
  if ((env.FETCHPROOF_CONFIG && !anyConfig) || markedFailClosed(env)) return;
  const read = () => readMachineConfig(env, { refreshLastGood: false });
  const { state, settings } = read();
  if (settings.failOpen || state !== 'readable') return;
  markFailClosed(true, env);
  if (read().settings.failOpen) markFailClosed(false, env);
}

/**
 * The restrictive state of each POSTURE key, for a value that is present and not of its
 * type (ADR-0121). An operator who typed `"failOpen": "false"` meant to tighten something,
 * and resolving the typo to the default loosened it in silence: fail-open, pluralist, ask.
 * A config that does not parse already fails closed (ADR-0020) and an unknown role refuses
 * to collect (ADR-0023); this is the same rule one level down, per key. Absent keys keep
 * their defaults - absence is not a typo.
 */
const RESTRICTIVE = Object.freeze({ failOpen: false, evidencePolicy: 'strict', 'editGate.mode': 'hard-block' });

const isString = (value) => typeof value === 'string';

function shape(raw) {
  // The keys an operator typed and the kit could not read as typed, in the order read here.
  const illTyped = [];
  const postureKey = (name, value, valid, fallback) => {
    if (value === undefined) return fallback;
    if (valid(value)) return value;
    illTyped.push(name);
    return RESTRICTIVE[name];
  };
  // Every other typed key, present and not of its type, is named the same way (#310, ADR-0180)
  // and takes its default: a path, a transport or a credential has no restrictive value, so the
  // default is the fallback and the finding is the point. They took the default in silence,
  // so `"transport": ["http-keyless"]` ran the probed default and doctor failed the Firecrawl
  // CLI on a machine whose operator had chosen the keyless route.
  const typedKey = (name, value, valid, fallback) => {
    if (value === undefined) return fallback;
    if (valid(value)) return value;
    illTyped.push(name);
    return fallback;
  };
  const settings = {
    failOpen: postureKey('failOpen', raw.failOpen, (v) => typeof v === 'boolean', DEFAULTS.failOpen),
    editGate: {
      mode: DEFAULTS.editGate.mode,
      approve: typedKey('editGate.approve', raw.editGate?.approve, (v) => typeof v === 'boolean', DEFAULTS.editGate.approve),
      // A path the installer hands to the filesystem, so only a non-empty string is one;
      // anything else falls back to the anchor, as every other wrong-typed key here does.
      // It was the one key passed through raw, and `{"editGate":{"settingsPath":42}}` reached
      // `path.dirname` in installEditGate and killed `install-hooks` - the command whose job
      // is to bind the gates - with a raw ERR_INVALID_ARG_TYPE stack (found 2026-10-02,
      // break-test; the sibling of the 2026-10-01 `skillRoots` check). An empty string is a
      // string - the installer writes one - and is the anchor without being named.
      settingsPath: (() => {
        const value = typedKey('editGate.settingsPath', raw.editGate?.settingsPath, isString, DEFAULTS.editGate.settingsPath);
        return value.trim() !== '' ? value : DEFAULTS.editGate.settingsPath;
      })(),
    },
    evidencePolicy: postureKey('evidencePolicy', raw.evidencePolicy, (v) => EVIDENCE_POLICIES.includes(v), DEFAULTS.evidencePolicy),
    // A field that is PRESENT and not a known role reads as `unknown`, not as the
    // default: a misspelling ("collecter", "Builder") is a machine whose operator meant
    // something, and guessing which is how a builder silently becomes a role that may
    // spend credits. Absent stays `collector` (ADR-0010); unknown blocks (ADR-0023).
    role: raw.role === undefined ? DEFAULTS.role : (ROLES.includes(raw.role) ? raw.role : 'unknown'),
    transport: typedKey('transport', raw.transport, isString, DEFAULTS.transport),
    // The SEARCH side is chosen separately from the fetch side (ADR-0027). Absent means
    // "the fetch provider", which is what every machine did before the split.
    searchTransport: typedKey('searchTransport', raw.searchTransport, isString, DEFAULTS.searchTransport),
    // A credential, and the only one this config holds. It lives here or in the
    // environment and never in a repository (SR-1). Read but never rendered: every
    // display path goes through `serpapi.redact()`.
    serpapiKey: typedKey('serpapiKey', raw.serpapiKey, isString, DEFAULTS.serpapiKey),
    // The SearXNG instance the searxng search provider asks (ADR-0104). A URL, not a secret.
    searxngUrl: typedKey('searxngUrl', raw.searxngUrl, isString, DEFAULTS.searxngUrl),
    // Checked as a list of PATHS, not only as an array. Every other key here is
    // type-checked, and this one was not, so `{"skillRoots": [42]}` - or a null left in a
    // hand-edited list - reached `path.join` in skillLocations() and killed `doctor` with a
    // raw ERR_INVALID_ARG_TYPE stack and Node's version footer: the one command whose whole
    // job is to name every problem and print its fix, dead on a config typo it should have
    // named (found 2026-10-01, break-test). An entry that is not a path is dropped, which
    // leaves the defaults in charge when nothing is left. A string (`"/one/path"`) or a list
    // with an entry dropped is named (#310): a root written as a string was never read.
    skillRoots: (() => {
      const isPath = (root) => typeof root === 'string' && root.trim() !== '';
      const list = typedKey('skillRoots', raw.skillRoots, Array.isArray, null);
      if (!list) return [];
      const roots = list.filter(isPath);
      if (roots.length !== list.length) illTyped.push('skillRoots');
      return roots;
    })(),
    projectSkillDir: typedKey('projectSkillDir', raw.projectSkillDir, isString, DEFAULTS.projectSkillDir),
    maxAgeDays: typedKey('maxAgeDays', raw.maxAgeDays, Number.isFinite, DEFAULTS.maxAgeDays),
    // The browser transport's executable (ADR-0088), which its own errors tell the operator
    // to set. It was missing here until 2026-10-11, so it was never read, and every save -
    // `install-hooks --role` among them - rewrote the file without it.
    browserPath: typedKey('browserPath', raw.browserPath, isString, DEFAULTS.browserPath),
  };
  // A retired key is READ before it is dropped: a rename that silently relaxes a gate is
  // the same defect as a rename that silently stops firing one.
  const retired = [];
  if (raw.editGate !== undefined && (raw.editGate === null || typeof raw.editGate !== 'object' || Array.isArray(raw.editGate))) {
    // `"editGate": "hard-block"` - the retired flat `claudeGate` renamed by hand - has no mode
    // to read, and resolved to `ask` with nothing named. It is the mode key ill-typed one level
    // up, so it takes that key's restrictive state and name (ADR-0121, ADR-0180).
    settings.editGate.mode = postureKey('editGate.mode', raw.editGate, () => false, DEFAULTS.editGate.mode);
    if (raw.claudeGate !== undefined) retired.push('claudeGate');
  } else if (raw.editGate?.mode !== undefined) {
    // Present: taken as typed, or resolved to the restrictive mode and named (ADR-0121).
    settings.editGate.mode = postureKey('editGate.mode', raw.editGate.mode, (v) => EDIT_GATE_MODES.includes(v), DEFAULTS.editGate.mode);
    if (raw.claudeGate !== undefined) retired.push('claudeGate');
  } else if (raw.claudeGate !== undefined) {
    // Read as the key that replaced it is: `"claudeGate": "hard_block"` had read as `ask`, with nothing named (Fable's review,
    // 2026-12-24, F-86; ADR-0121).
    settings.editGate.mode = postureKey('editGate.mode', raw.claudeGate, (v) => EDIT_GATE_MODES.includes(v), DEFAULTS.editGate.mode);
    retired.push('claudeGate');
  }
  // A key nothing reads: `failopen` and `evidence_policy` left a machine its operator had made strict on the defaults, and doctor
  // said READY (the review from six points of view, 2026-12-24, F-7; ADR-0180). A name that starts with no letter - `//`, `_note`,
  // `$schema` - is a note in a file that takes no comments.
  const unread = (object, known, inside = []) => Object.keys(object)
    .filter((key) => /^[a-z]/i.test(key) && !Object.hasOwn(known, key)).map((key) => [...inside, key]);
  const nested = raw.editGate && typeof raw.editGate === 'object' && !Array.isArray(raw.editGate) ? raw.editGate : {};
  const unknown = [...unread(raw, { ...DEFAULTS, ...RETIRED_CONFIG_KEYS }), ...unread(nested, DEFAULTS.editGate, ['editGate'])];
  return { settings, retired, illTyped, unknown };
}

/**
 * The key the kit reads that is nearest to `key`, one it does not (`unknownKeys`' form: the name, or `editGate` and the name), or null
 * where none is near: the same letters in any case and with any mark between, one the start of the other, or two letters apart at most.
 */
export function nearestConfigKey(key) {
  const letters = (name) => name.slice(name.lastIndexOf('.') + 1).replace(/[^a-z]/gi, '').toLowerCase();
  const apart = (a, b) => {
    let row = [...b, ''].map((_, i) => i);
    [...a].forEach((x, i) => { row = [...b].reduce((next, y, j) => [...next, Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (x === y ? 0 : 1))], [i + 1]); });
    return row.at(-1);
  };
  const typed = letters(key.at(-1));
  const near = [...Object.keys(DEFAULTS).map((name) => [name]), ...Object.keys(DEFAULTS.editGate).map((name) => ['editGate', name])]
    .map((known) => {
      const name = letters(known.at(-1));
      const starts = Math.min(typed.length, name.length) > 3 && (name.startsWith(typed) || typed.startsWith(name));
      return { known, off: starts && name !== typed ? 1 : apart(typed, name) };
    }).sort((a, b) => a.off - b.off)[0];
  return near.off <= 2 ? near.known : null;
}

/**
 * Returns `{ settings, state, source, error, retiredKeys, illTypedKeys, unknownKeys }`, and on an unreadable
 * config `problem`, what is wrong with the file as a phrase ("does not parse (...)", "is a JSON
 * array, not an object", "cannot be looked at (...)"), and `unseen: true` for the last: the
 * filesystem would not show the name, so whether a config is there is not known. The settings
 * alone cannot say whether fail-closed was configured or is the fallback this machine adopted.
 */
/** What `fs.statSync` says identifies this version of the file, or null when it cannot. */
function fileVersion(file) {
  try {
    const { size, mtimeMs, ctimeMs, ino } = fs.statSync(file);
    return `${size}:${mtimeMs}:${ctimeMs}:${ino}`;
  } catch {
    return null;
  }
}

/**
 * Refresh the last-good snapshot from a config text that parsed (#370). Only when it differs
 * from the snapshot - a read that rewrote it every time made doctor write it 14 times a run -
 * and only when the config is still the version seen before the read. A reader that started
 * before `saveConfig` otherwise wrote the replaced text over the snapshot the save had just
 * written, and a config that broke later was held to the role the operator had replaced.
 */
function refreshSnapshot(file, text, versionBeforeRead) {
  const snapshot = lastGoodPath(file);
  if (readText(snapshot) === text && (process.platform === 'win32' || privateMode(snapshot, file) === modeOf(snapshot))) return;
  if (versionBeforeRead === null || fileVersion(file) !== versionBeforeRead) return;
  writeSnapshot(file, text);
}

/** Best effort: a snapshot this account may not write stays as it is, and the config is saved. In the config's group, whose rights it has. */
function writeSnapshot(file, text) {
  const snapshot = lastGoodPath(file);
  try { writeText(snapshot, text, { mode: privateMode(snapshot, file), like: fs.statSync(file) }); } catch { /* left */ }
}

/**
 * The mode a file that can hold a key is written with: this user's alone where the kit makes it, else the one it has, which the
 * operator may have set. The config's snapshot, given `beside` it, is open to nobody the config is not. A new file took the umask's
 * mode, so a config of 0600 had a copy every account could read, key and all, from the first command that read it (Fable's review,
 * 2026-12-24, F-26 and F-72; ADR-0303). On Windows the folder's permissions decide, and a mode says nothing of who reads.
 */
function privateMode(file, beside = null) {
  return modeOf(file) & (beside === null ? 0o777 : modeOf(beside) | 0o600);
}
const modeOf = (file) => { try { return fs.statSync(file).mode & 0o777; } catch { return 0o600; } };

/**
 * The object the machine file `file` holds, by its `text`: `{ raw }`, or `{ problem }`, what is wrong with it: its encoding, where it stops
 * parsing, or what it parses to. None of the text is repeated, as the config can hold a key (`jsonProblem`).
 */
function objectIn(text, file) {
  let raw;
  try { raw = parseJson(text); } catch { return { problem: jsonProblem(file, text) }; }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { raw } : { problem: `is ${jsonKind(raw)}, not an object` };
}

/** What a parsed config is when it is not an object, for the error that says so. */
function jsonKind(value) {
  if (Array.isArray(value)) return 'a JSON array';
  if (value === null) return 'JSON null';
  return `a JSON ${typeof value}`;
}

/**
 * The fix for a config the filesystem would not show (`unseen`): what stands between this user and the name, or
 * another file. Repairing or deleting it is no fix - it is not known to be there, and through a shell that follows a
 * link node does not, the delete takes the operator's settings and leaves the same read (the phase-2 review of the
 * gates and hooks, round 4, 2026-11-15, finding 4).
 */
export const UNSEEN_CONFIG_FIX = 'make every folder of its path searchable by this user (or the share or the drive reachable, or the link one node follows), or set FETCHPROOF_CONFIG to a file this user can read';

/**
 * The fix for a config that is there and whose reading the system refused or failed (`unread`: this user may not read
 * it, another program holds it, or a link at its name names nothing this user can reach), and for something other
 * than a file at its name (`notFile`, a folder). Neither does not parse: what such a config says is not known, and
 * "repair or delete" took the operator's settings with the delete and left the defaults, fail-open (the phase-2 review
 * of the gates and hooks, round 5, 2026-11-27, finding 10).
 */
export const UNREAD_CONFIG_FIX = 'make it readable by this user (its owner, mode or ACL), let the program holding it finish, or point the link at the config file; or set FETCHPROOF_CONFIG to a file this user can read';
export const NOT_A_FILE_CONFIG_FIX = 'move it out of the way - putting back the config file it replaced, if it replaced one - or set FETCHPROOF_CONFIG to the config file';

/**
 * `refreshLastGood: false` reads the config as every read does and writes nothing: for a read that
 * only judges, the package verdict (ADR-0221). Deriving a package's state had written
 * `<config>.last-good` into the producer's home - a write as a side effect of a read, on a CI
 * runner or a read-only home too (independent audit 2026-11-04, FP-002 (A-2)). Every other read
 * still refreshes the snapshot, as #370 left it, so a config edited by hand is still held when it
 * later breaks.
 */
export function readMachineConfig(env = process.env, { refreshLastGood = true } = {}) {
  const file = configPath(env);
  // Absent is nothing at the name, or a file where a folder of the path should be (`presence`: ENOENT, ENOTDIR). A config
  // the filesystem would not show - behind a folder this user may not search, a link that loops - was read as absent too,
  // the fail-open default, where it is there and cannot be read (the phase-2 review of the gates and hooks, round 3,
  // 2026-11-15, finding 8). It is unreadable: its snapshot answers, else fail-closed, as the hook reads it (ADR-0234).
  const seen = presence(file);
  if (seen.present === false) {
    return { settings: shape({}).settings, state: 'absent', source: file, error: null, retiredKeys: [], illTypedKeys: [], unknownKeys: [] };
  }
  const versionBeforeRead = seen.present ? fileVersion(file) : null;
  // Read once, its answers told apart (`readFileState`, ADR-0252): a reading the system refused or failed - this user
  // may not read the file, another program holds it, a link at the name names nothing this user can reach - and a
  // folder at the name had been the empty text, which "does not parse", and doctor's fix for that deleted settings it
  // could not see (the phase-2 review of the gates and hooks, round 5, 2026-11-27, finding 10). Each is unreadable still,
  // and a report: nothing is thrown out of this reader. A name the look saw and the read finds no file at is one of
  // them, not absent - on Windows a link to nothing, which access answers for itself (the posture-not-mirrored pin).
  const read = seen.present ? readFileState(file) : null;
  const text = read?.text ?? null;
  try {
    if (!seen.present) throw Object.assign(new Error(seen.error.code ?? seen.error.message), { code: 'CONFIG-NOT-SEEN' });
    if (read.absent || read.unreadable) throw Object.assign(new Error(read.unreadable ?? 'cannot be read (ENOENT)'), { code: 'CONFIG-NOT-READ', notFile: Boolean(read.notFile) });
    // JSON that parses to something other than an object is no config the kit can read
    // (#310). It was shaped as `{}` and reported readable - `[1,2]` or `"hello"` was a
    // fail-open collector - while the hook's reader, which wants a `{`, failed it closed.
    const { raw, problem } = objectIn(text ?? '', file);
    if (problem) throw new Error(problem);
    const { settings, retired, illTyped, unknown } = shape(raw);
    if (refreshLastGood) refreshSnapshot(file, text, versionBeforeRead);
    return { settings, state: 'readable', source: file, error: null, retiredKeys: retired, illTypedKeys: illTyped, unknownKeys: unknown };
  } catch (err) {
    // What is wrong with the file, in words that are true of it: JSON that parses is not
    // described as JSON that does not. `unseen`: the filesystem would not show the name at all, so
    // whether a config is there is not known - doctor had said it "exists" (the phase-2 review of the
    // gates and hooks, round 4, 2026-11-15, finding 4).
    // `unread`: the file is there and its reading was refused; `notFile`: something other than a file is at the name.
    const unseen = err.code === 'CONFIG-NOT-SEEN';
    const kind = unseen ? { unseen } : err.code !== 'CONFIG-NOT-READ' ? {} : err.notFile ? { notFile: true } : { unread: true };
    const problem = unseen ? `cannot be looked at (${err.message})` : err.message;
    const snapshot = readJson(lastGoodPath(file), null);
    if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
      const { settings, retired, illTyped, unknown } = shape(snapshot);
      return { settings, state: 'unreadable', resolvedFrom: 'snapshot', source: file, snapshotSource: lastGoodPath(file), error: err.message, problem, ...kind, retiredKeys: retired, illTypedKeys: illTyped, unknownKeys: unknown };
    }
    // Nothing to hold: fail CLOSED, and the ROLE becomes `unknown` rather than the
    // default. The old "every config was previously snapshotted" rationale does not
    // cover a hand-written config, a copied machine, a denied snapshot write, or a
    // missing backup - and on every one of those the default `collector` is the role
    // that may spend credits. An unknown role refuses metered collection until it is
    // resolved (ADR-0023). `failOpen` is still the only knob tightened: the others have
    // no safe restrictive default.
    const { settings } = shape({});
    return {
      settings: { ...settings, failOpen: false, role: 'unknown' },
      state: 'unreadable',
      resolvedFrom: 'fallback-closed',
      source: file,
      error: err.message,
      problem,
      ...kind,
      retiredKeys: [],
      illTypedKeys: [],
      unknownKeys: [],
    };
  }
}

export function loadConfig(env = process.env, { refreshLastGood = true } = {}) {
  return readMachineConfig(env, { refreshLastGood }).settings;
}

/**
 * Writing drops retired keys, so the migration happens through normal use.
 *
 * The config is read once, and one the save could not write back whole is refused, `FILE_UNREADABLE`, with nothing written
 * (`readMachineFile`, ADR-0252). Read as the empty text, a reading another program refused for a moment did not parse, and
 * the save wrote over settings it had not seen (found sweeping ADR-0252's class again, 2026-11-10). And one that is read and
 * does not parse, or is no object, is refused too, `CONFIG-UNREADABLE`, whatever is saved: the save was written from the
 * last-good snapshot, or with none `--role` alone, over what the operator had typed - a builder that was strict and
 * fail-closed, one trailing comma in its config, became a fail-open collector, and nothing was said (Fable's review,
 * 2026-12-24, F-16; ADR-0303).
 *
 * `dryRun` reads and decides as the save does - refusing what it would refuse - and writes nothing: install-hooks'
 * preview answers what its save would (round 5 of the phase-2 review of the locks, 2026-11-13, F3).
 */
export function saveConfig(patch, env = process.env, { dryRun = false } = {}) {
  const file = configPath(env);
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const { text: held, refusal } = readMachineFile(file);
  if (refusal) throw refusal;
  const { raw, problem } = objectIn(held ?? '{}', file);
  if (problem) {
    const kept = exists(lastGoodPath(file)) ? `; ${path.basename(lastGoodPath(file))} beside it holds the last one that parsed` : '';
    throw Object.assign(new Error(`the machine config ${file} ${problem}, and a save would write over what it holds. Nothing was saved: repair it, then run again${kept}.`), { code: 'CONFIG-UNREADABLE' });
  }
  let current = raw;
  // Save declarations, not the resolved role/posture. A typo remains available for
  // doctor to name until the operator patches that field. Only the existing retired
  // spelling is migrated here; it must keep its mode when its old key is dropped. An `editGate` that is no object
  // holds the edit gate at the restrictive mode, whatever the retired key says (`shape`): a save of another key of
  // it writes that mode down, so that `--approve on` does not relax the gate (ADR-0298).
  const flat = current.editGate !== undefined && !object(current.editGate);
  if (!flat && current.editGate?.mode === undefined && current.claudeGate !== undefined) {
    current = { ...current, editGate: { ...current.editGate, mode: shape(current).settings.editGate.mode } };
  }
  const next = {
    ...current,
    ...patch,
  };
  if (patch.editGate !== undefined) {
    next.editGate = { ...(flat ? { mode: RESTRICTIVE['editGate.mode'] } : current.editGate), ...patch.editGate };
  }
  for (const retired of Object.keys(RETIRED_CONFIG_KEYS)) delete next[retired];
  if (dryRun) return next;
  ensureDir(path.dirname(file));
  const text = `${JSON.stringify(next, null, 2)}\n`;
  writeText(file, text, { mode: privateMode(file) });
  writeSnapshot(file, text);
  return next;
}

/** The fail-open / fail-closed answer, carrying where it came from. */
export function posture(env = process.env) {
  const read = readMachineConfig(env);
  return {
    failOpen: read.settings.failOpen,
    configState: read.state,
    configSource: read.source,
    configError: read.error,
    retiredKeys: read.retiredKeys,
    illTypedKeys: read.illTypedKeys,
    resolvedFrom: read.resolvedFrom ?? (read.state === 'absent' ? 'defaults' : 'config'),
    // The code carries the RESOLVED posture, not the state:
    //   0 allow
    //   1 a config that parses says fail-closed (including a held last-good snapshot)
    //   2 unreadable, nothing to hold, and therefore resolved to blocking
    // Two readers of one posture that disagree about what a code means is the drift the
    // pin exists to catch.
    exitCode: read.settings.failOpen ? 0 : (read.resolvedFrom === 'fallback-closed' ? 2 : 1),
  };
}

// ---------------------------------------------------------------- runtime paths

/**
 * The folder CLAUDE_CONFIG_DIR has Claude Code read in place of ~/.claude, or null: "All settings, session history, and plugins are
 * stored under this path" (https://code.claude.com/docs/en/env-vars, read 2026-12-25), so the edit gate's registration in ~/.claude was one
 * nothing read, and doctor passed it (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 31; ADR-0063,
 * amended). A setting of the kit's own still comes first. Not a value that is no full path, which names another folder in every folder.
 */
export function movedRuntimeFolder(env = process.env) {
  return path.isAbsolute(env.CLAUDE_CONFIG_DIR ?? '') ? path.resolve(env.CLAUDE_CONFIG_DIR) : null;
}

export function runtimePaths(env = process.env) {
  const cfg = loadConfig(env);
  const moved = movedRuntimeFolder(env);
  return {
    settingsPath: env.FETCHPROOF_EDIT_GATE_SETTINGS || cfg.editGate.settingsPath || (moved ? path.join(moved, 'settings.json') : RUNTIME_ANCHORS.settingsPath),
    projectSkillDir: cfg.projectSkillDir || RUNTIME_ANCHORS.projectSkillDir,
  };
}

/** The personal skill roots: the machine config's `skillRoots`, else the anchored default. */
export function skillRoots(env = process.env) {
  const cfg = loadConfig(env);
  const moved = movedRuntimeFolder(env);
  return cfg.skillRoots.length ? [...cfg.skillRoots] : moved ? [path.join(moved, 'skills')] : [...RUNTIME_ANCHORS.skillRoots];
}

export function skillLocations(env = process.env) {
  return skillRoots(env).map((root) => path.join(root, SKILL_NAME));
}

/** A retired ENVIRONMENT variable is reported, never honoured - no kit write reaches a shell. */
export function retiredEnvNotes(env = process.env) {
  return Object.entries(RETIRED_ENV_VARS)
    .filter(([name, replacement]) => env[name] && !env[replacement])
    .map(([name, replacement]) => ({ name, replacement, value: env[name] }));
}

// ---------------------------------------------------------------- role and collection policy

export function machineRole(env = process.env) {
  return loadConfig(env).role;
}

/** The single answer to "may this machine collect?". */
export function collectionPolicy(env = process.env) {
  const read = readMachineConfig(env);
  const role = read.settings.role;
  if (role === 'builder') {
    // The collector machine only. It also handed over `install-hooks.mjs --role collector` ready to
    // run, and an agent takes a refusal's remedy for its next step: the command that makes this
    // machine collect (independent audit 2026-11-04, FP-024 (F-6), the half about this refusal;
    // ADR-0225). Declaring the role stays the operator's deliberate act (ADR-0010), named in
    // `install-hooks.mjs --help`.
    return {
      role,
      mayCollect: false,
      reason: 'this machine is declared role=builder, which does not collect',
      remedy: 'collect on the collector machine - this machine\'s role is the operator\'s declaration, not a step of this task',
    };
  }
  if (role === 'unknown') {
    // Not a default and not a guess: the machine's role could not be established, so the
    // metered, credit-spending half of the kit stays shut until somebody says which it is. The remedy is the file's repair: it
    // named `install-hooks.mjs --role collector|builder` too, an agent's next step as above, and pasted into a shell that ran
    // `--role collector` (Fable's review, 2026-12-24, F-30; ADR-0303).
    return {
      role,
      mayCollect: false,
      reason: read.resolvedFrom === 'fallback-closed'
        ? `this machine's role cannot be established: ${read.source} ${read.problem} and ${read.unseen || read.unread ? 'no last-good snapshot beside it can be read' : 'there is no last-good snapshot'}`
        : `this machine's ${read.resolvedFrom === 'snapshot' ? `last-good snapshot (${read.snapshotSource})` : 'config'} names a role the kit does not know ("${readJson(read.snapshotSource ?? read.source, {})?.role ?? 'unreadable value'}")`,
      // A config the filesystem would not show, one this user may not read and a folder at its name are not repaired
      // where they are (doctor's fixes, ADR-0234).
      remedy: `${read.unseen ? UNSEEN_CONFIG_FIX : read.unread ? UNREAD_CONFIG_FIX : read.notFile ? NOT_A_FILE_CONFIG_FIX : `repair ${read.source}`}`
        + ' - its "role", collector or builder, is the operator\'s declaration, not a step of this task',
    };
  }
  return { role, mayCollect: true, reason: '', remedy: '' };
}

export function collectionRefusal(policy) {
  return [
    `refused: ${policy.reason}.`,
    'A page fetched by hand is not evidence in this kit, and re-collecting forges a corpus',
    'instead of reporting a gap. Name the missing fact and let it be collected.',
    `remedy: ${policy.remedy}`,
  ].join('\n');
}

export function evidencePolicy(env = process.env) {
  return loadConfig(env).evidencePolicy;
}

// ---------------------------------------------------------------- git

/**
 * git, with its failure told apart from its answer (#363): `{ ok: true, out }`, or
 * `{ ok: false, missing, status, message }` - `missing` only when git could not be started, and
 * `message` the line git wrote to say why. The readers below fold every failure into null, which
 * is their answer for "unset"; a WRITE cannot, because `core.hooksPath` that git refused to set
 * (a global gitconfig that does not parse: `fatal: bad config line 1`, exit 128) was reported
 * installed, recorded in the install state, and diagnosed by doctor as "git is not on PATH".
 */
export function runGit(args, { cwd = process.cwd(), env = process.env, timeout = 0 } = {}) {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd, env: askingGit([], env), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout }).trim() };
  } catch (err) {
    if (err.code === 'ENOENT') return { ok: false, missing: true, status: null, message: 'git is not on PATH' };
    // git's cause is its `fatal:` or `error:` line; a warning can come first (an unreadable
    // GIT_CONFIG_GLOBAL warns, then fails), so the last line is the fallback, not the first.
    const lines = String(err.stderr ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const message = lines.find((line) => /^(fatal|error):/.test(line)) ?? lines.at(-1) ?? `git exited ${err.status ?? 'abnormally'}`;
    return { ok: false, missing: false, status: err.status ?? null, message };
  }
}

/** A failed `runGit`, in words: git missing, or git that ran and said why it could not. */
export function gitFailure(result) {
  return result.missing ? 'git is not on PATH' : `git cannot run here: ${result.message}`;
}

function git(args, opts = {}) {
  const result = runGit(args, opts);
  return result.ok ? result.out : null;
}

export function gitVersion(opts = {}) {
  return git(['--version'], opts);
}

/** Scope-aware readers: which hooksPath is set where. */
export function hooksPath(scope = 'global', opts = {}) {
  const flag = { global: '--global', local: '--local', system: '--system', worktree: '--worktree' }[scope] ?? '--global';
  return git(['config', flag, '--includes', '--get', 'core.hooksPath'], opts);
}

export function hooksPathEffective(opts = {}) {
  return git(['config', '--get', 'core.hooksPath'], opts);
}

/** A folder in no repository: the root of the drive node is on. The temp folder can lie in one. */
const IN_NO_REPOSITORY = path.parse(process.execPath).root;
const CORE_LINES = ['--show-origin', '-z', '--get-regexp', '^core[.][^.]*$'];
const HOOKS_KEY = 'core.hookspath';   // as git lists it

/**
 * The [core] lines of git's machine-wide files, in the order git reads them: `runGit`'s result with `lines`, each
 * `{ scope, file, key, value }`, the value as typed. A line can stand in the system's file, in ~/.config/git/config, in ~/.gitconfig, or in a
 * file one of these includes, and `git config --global` reads one of the four. Asked in no repository, so that what a conditional
 * include (`includeIf`) says of the one the kit is run in is not taken for the machine's; `here` asks in place. Not by a GIT_DIR that names
 * none: git holds that path against the conditions, and dies where its folder is not there. A git older than 2.26 has no
 * `--show-scope` (129), and gives the one file of each scope.
 */
function machineLines({ env = process.env, ...opts } = {}, { here = false } = {}) {
  const at = here ? { ...opts, env } : { ...opts, cwd: IN_NO_REPOSITORY, env: envWithout(REPOSITORY_NAMES, env) };
  const read = (said, scope) => {
    const lines = [];
    const parts = said.ok ? said.out.split('\0') : [];
    const each = scope ? 2 : 3;
    for (let i = 0; i + each < parts.length; i += each) {
      const [from, origin, text] = [...(scope ? [scope] : []), ...parts.slice(i, i + each)];
      const [key, ...value] = text.split('\n');
      if (from === 'system' || from === 'global') lines.push({ scope: from, file: origin.replace(/^file:/, ''), key, value: value.join('\n') });
    }
    return lines;
  };
  const shown = runGit(['config', '--show-scope', ...CORE_LINES], at);
  if (shown.status !== 129) return { ...shown, ok: shown.ok || shown.status === 1, lines: read(shown) };
  return { ok: true, lines: ['system', 'global'].flatMap((scope) => read(runGit(['config', `--${scope}`, '--includes', ...CORE_LINES], at), scope)) };
}

/**
 * Every core.hooksPath line of the machine's own, in `machineLines`' order and shape: the last is the folder git runs in each repository that
 * sets none. The one reading of the install, the uninstall and doctor. Each read `git config --global` in place: a folder the system's file
 * named, or ~/.config/git/config beside a ~/.gitconfig, was replaced and recorded nowhere, and an install run again in a repository
 * a conditional include covers recorded that repository's folder over the machine's (the phase-2 review of the gates, the config and the
 * install, round 6, 2026-12-25, findings 2 and 4; ADR-0112, amended). Where the machine names none, what git reads in place. `but` picks
 * lines to leave out: what git runs once they are gone.
 */
export function machineHooks(opts = {}, but = () => false) {
  const hooks = (how) => { const { lines, ...said } = machineLines(opts, how); return { ...said, lines: lines.filter((line) => line.key === HOOKS_KEY && !but(line)) }; };
  const machine = hooks();
  return !machine.ok || machine.lines.length ? machine : hooks({ here: true });
}

/**
 * Every hooks folder that a conditional include (`includeIf`) of the machine's own files names, whichever repositories it is for: `{ file,
 * value }`, the file it names and the folder set there, `~` read as git reads it. The files are followed, not the conditions, which only git
 * can judge, and only for the repository it stands in.
 */
export function conditionalHooks({ env = process.env, ...opts } = {}) {
  const at = { ...opts, cwd: IN_NO_REPOSITORY, env: envWithout(REPOSITORY_NAMES, env) };
  const read = (from) => {
    const said = runGit(['config', ...from, '--type=path', '--show-origin', '-z', '--get-regexp', '^(core[.]hookspath|includeif[.].*[.]path)$'], at);
    const parts = said.ok ? said.out.split('\0') : [];
    return Array.from({ length: Math.floor(parts.length / 2) }, (_, i) => {
      const [key, ...value] = parts[2 * i + 1].split('\n');
      return { file: parts[2 * i].replace(/^file:/, ''), key, value: value.join('\n') };
    });
  };
  const included = (lines) => lines.filter(({ key }) => key !== HOOKS_KEY).map(({ file, value }) => path.resolve(path.dirname(file), value));
  const found = [];
  const files = included(read([]));
  for (let i = 0; i < files.length; i += 1) {
    const lines = read(['--file', files[i], '--includes']);
    found.push(...lines.filter(({ key }) => key === HOOKS_KEY).map(({ file, value }) => ({ file: path.normalize(file), value })));
    files.push(...included(lines).filter((file) => !files.includes(file)));
  }
  return found;
}

/**
 * The core.hooksPath line git reads after the one an install writes, and so runs in its place, or null. `git config --global` writes over its
 * file's own line, else at the end of its last [core] section, else at its end, and a file included below that is read later. With
 * `here`, for the repository of `opts.cwd`, which a conditional include may cover. `into` is the file the install writes.
 */
export function hooksReadAfter(opts = {}, how = {}) {
  const into = runGit(['config', '--global', ...CORE_LINES], opts).out?.split('\0')[0].replace(/^file:/, '');
  if (!into) return null;
  const { lines } = machineLines(opts, how);
  const own = lines.findLastIndex(({ file, key }) => file === into && key === HOOKS_KEY);
  const from = own < 0 ? lines.findLastIndex(({ file }) => file === into) : own;
  const later = lines.slice(from + 1).findLast(({ key }) => key === HOOKS_KEY);
  return later ? { ...later, into } : null;
}

/** Sets or unsets `core.hooksPath`, in `file` where one is given; the `runGit` result, so a caller can see that git refused. */
export function setHooksPath(value, { scope = 'global', file, ...opts } = {}) {
  const where = file ? ['--file', file] : [{ global: '--global', local: '--local', system: '--system' }[scope] ?? '--global'];
  if (value === null) return runGit(['config', ...where, '--unset', 'core.hooksPath'], opts);
  return runGit(['config', ...where, 'core.hooksPath', value], opts);
}

/**
 * The hooks folder the kit's install replaced, where the sh hooks can read it (ADR-0112): git
 * runs one hooks folder, and `githooks/hand-on.sh` hands each hook on to this one. The install
 * state keeps it too, as JSON, which sh cannot parse.
 */
export const PREVIOUS_HOOKS_KEY = 'fetchproof.previousHooksPath';

/**
 * The hooks folder the install replaced, or null: what every kit hook hands on to (ADR-0112).
 * Read with `--type=path`, as `hand-on.sh` reads it, so a value typed `~/hooks` resolves to the
 * folder git will run; the raw value made doctor call a working `~/custom-hooks` missing and
 * prescribe the unset that would have removed it (outside audit, 2026-10-03).
 */
export function previousHooksPath(opts = {}) {
  return git(['config', '--global', '--type=path', '--get', PREVIOUS_HOOKS_KEY], opts) || null;
}

/** git's question whether it takes two letter cases of a name for one, as on Windows and macOS: `true` where it does. */
export const ANY_CASE = Object.freeze(['config', '--type=bool', '--get', 'core.ignorecase']);

/**
 * git's question whether the repository whose top is `top` tracks a project at one of `dirs`: its answer names what it tracks of
 * each one's contract and requests. Not any file of research/: a second store laid over a project's folder can keep one private
 * file there, and by that file it was taken for the project's (the phase-2 review of the tests and harness, round 9, 2026-12-24,
 * finding 2; ADR-0296). `anyCase` is what `ANY_CASE` says there: git goes on spelling a folder as it did before a rename in letter
 * case alone (finding 7).
 */
export function tracksQuestion(top, dirs, anyCase) {
  const spelled = (dir, rel) => `:(literal${anyCase ? ',icase' : ''})${path.relative(top, path.join(dir, rel)).split(path.sep).join('/')}`;
  return ['ls-files', '--', ...dirs.flatMap((dir) => [spelled(dir, PATHS.discovery), spelled(dir, 'research/requests')])];
}

/**
 * The environment in which git is asked about the repository of the folder `cwd`: `env`, or, where its shell chooses another
 * repository (`repositoryChosenBy`), `env` without the shell's names. From a shell set up for a dotfiles repository a relative
 * FETCHPROOF_CONFIG was looked for in the folder above the project, so a declared builder was read as a collector and its panel
 * collected, and doctor wrote that repository's core.hooksPath into the project's overrides.log (the phase-2 review of the tests
 * and harness, round 8, 2026-12-24, finding 3; ADR-0296).
 *
 * The names stay where the repository they choose is this folder's: its work tree is this very folder; or, of two whose work
 * trees hold the folder, it is the nearer, as git takes the nearest `.git` above one; or it is the only one, and its last commit
 * has the folder. So a project whose store only the shell names keeps it, in the folder of another repository too, and asked
 * from a folder of its own. Of two, though, the one git finds without the names is the folder's where it alone tracks the project
 * (`tracksQuestion`), as auto-collect's `repositoryOf` has it: a second store laid over a project's folder had its core.hooksPath
 * recorded in the project's overrides.log (round 9, finding 9). The shell's work tree is asked from the temp folder, where a
 * GIT_DIR alone, or a relative path, does not tell it: such names are left out where git finds without them a repository whose
 * top is this folder, or whose last commit has it, and stay where it does not. `asked` says that `env` is such an answer already.
 */
export function askedOf({ cwd = process.cwd(), env = process.env, asked = false } = {}) {
  if (asked || !repositoryChosenBy(env).length) return env;
  const without = envWithout(REPOSITORY_NAMES, env);
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const top = (from, seen) => { const said = git(['rev-parse', '--show-toplevel'], { cwd: from, env: seen }); return said && real(said); };
  const holds = (folder, inner) => folder === inner || isInside(folder, inner);
  const has = (seen) => git(['rev-parse', '--verify', '--quiet', 'HEAD:./'], { cwd, env: seen }) !== null;
  const at = real(cwd);
  const elsewhere = real(os.tmpdir());
  const chosen = top(elsewhere, env);
  const own = top(cwd, without);
  if (!chosen || chosen === elsewhere) return own && (own === at || has(without)) ? without : env;
  if (!holds(chosen, at) || (own ? !holds(own, chosen) : chosen !== at && !has(env))) return without;
  const tracked = (from, seen) => {
    const there = { cwd: from, env: envWithout(PATHSPEC_SWITCHES, seen) };
    return git(tracksQuestion(from, [at, chosen], git(ANY_CASE, there) === 'true'), there);
  };
  return own && tracked(own, without) && !tracked(chosen, ownIndex(env, chosen)) ? without : env;
}

/** The repository's top level from `cwd`, or null outside one: where git runs its hooks from. */
export function repoTopLevel(opts = {}) {
  return git(['rev-parse', '--show-toplevel'], { ...opts, env: askedOf(opts) }) || null;
}

/** Sets git's record of the hooks folder, or takes it out; the `runGit` result, where a record that was not there (5) is taken out. */
export function setPreviousHooksPath(value, opts = {}) {
  if (value !== null) return runGit(['config', '--global', PREVIOUS_HOOKS_KEY, value], opts);
  const gone = runGit(['config', '--global', '--unset-all', PREVIOUS_HOOKS_KEY], opts);
  return gone.status === 5 ? { ok: true, out: '' } : gone;
}

export function isGitRepo(dir) {
  return exists(path.join(dir, '.git'));
}

/**
 * The third override is silent by nature: it disables the hook that would report it.
 *
 * Asked of git from `cwd`, not of the filesystem: git finds the repository by walking up, so a
 * subdirectory - a nested decision project under docs/decisions/, the folder an operator
 * happens to run install-hooks from - is governed by the same local `core.hooksPath` as the
 * root. The probe looked for `.git` beside `cwd` and said `null` anywhere below it (outside
 * audit, 2026-10-03). Outside any repository `git config --local` fails, and that is null.
 *
 * The repository's own is the worktree's too: with extensions.worktreeConfig, which `git sparse-checkout` turns on,
 * `git config --worktree core.hooksPath` sets it for one worktree, where git runs that folder, and the local scope
 * alone was read, so preflight, install-hooks and doctor said nothing of it (the phase-2 review of the gates and hooks,
 * round 3, 2026-11-15, finding 10; ADR-0131). `--worktree` is `--local` where the extension is off (git-config(1)), and
 * a git older than 2.20, which lacks it, fails it and answers null.
 */
export function localHooksPathOverride(cwd = process.cwd(), opts = {}) {
  return repositoryHooksPath(cwd, opts)?.value ?? null;
}

/**
 * The repository's own core.hooksPath where it displaces the machine-wide one, and the scope git holds it in, or null.
 * git reads the system, global, local and worktree scopes in that order, and then a command's `-c`, and the last value
 * wins (git-config(1), FILES and SCOPES); `--show-scope` (git 2.26) names each value's scope. The repository's own is a
 * displacement when the value git reads last, a command's aside, is the local or the worktree scope's and names a
 * folder other than the machine-wide one - `machineWide`, the folder an install is about to set, else what the system
 * and global scopes give - so the unset a remedy prints is the one that removes the value git runs. Both scopes were read
 * apart, the local first, and any value counted: a worktree value naming the gate's own folder was called a displacement
 * while git ran the gate, and where both scopes held one the local was named, though git runs the worktree's (the phase-2
 * review of the gates and hooks, round 4, 2026-11-15, finding 7). An empty value counts: git then runs none of the
 * gate's hooks, and a truthiness test had read it as unset (the same review, finding 9; ADR-0131). A git older than 2.26
 * fails `--show-scope` (129), and the scopes are read one at a time, the local first, as before.
 */
export function repositoryHooksPath(cwd = process.cwd(), { machineWide, ...opts } = {}) {
  const at = { ...opts, cwd, env: askedOf({ ...opts, cwd }), asked: true };
  const shown = runGit(['config', '--show-scope', '-z', '--type=path', '--get-all', 'core.hooksPath'], at);
  let effective = null;
  let wide = null;
  if (shown.ok) {
    // `-z` ends the scope and the value each with a NUL, so an empty value is read as one (git-config(1), --null).
    const parts = shown.out.split('\0');
    const read = [];
    for (let i = 0; i + 1 < parts.length; i += 2) {
      if (parts[i] !== 'command') read.push({ scope: parts[i], value: parts[i + 1] });
    }
    effective = read.at(-1) ?? null;
    wide = read.filter((entry) => entry.scope === 'system' || entry.scope === 'global').at(-1)?.value ?? null;
  } else if (shown.missing || shown.status === 1) {
    return null;
  } else {
    const local = hooksPath('local', at);
    const worktree = local === null ? hooksPath('worktree', at) : null;
    effective = local !== null ? { scope: 'local', value: local } : worktree !== null ? { scope: 'worktree', value: worktree } : null;
    wide = hooksPath('global', at);
  }
  if (!effective || (effective.scope !== 'local' && effective.scope !== 'worktree')) return null;
  const folder = machineWide === undefined ? wide : machineWide;
  if (folder !== null && sameHooksFolder(effective.value, folder, at)) return null;
  return { value: effective.value, scope: effective.scope };
}

/**
 * Whether two core.hooksPath values name one folder: a relative one is read against the top level, where git runs the
 * hooks (githooks(5), DESCRIPTION), and both by real path, case folded on Windows. An empty value names no folder.
 */
export function sameHooksFolder(a, b, opts) {
  if (a === '' || b === '') return a === b;
  let base = null;
  const key = (value) => {
    if (!path.isAbsolute(value)) base ??= repoTopLevel(opts) ?? opts.cwd ?? process.cwd();
    const full = path.resolve(path.isAbsolute(value) ? value : path.join(base, value));
    let real = full;
    try { real = fs.realpathSync.native(full); } catch { /* not there: as written */ }
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  return key(a) === key(b);
}

/** A core.hooksPath value as a line shows it: an empty one, which runs none of the gate's hooks, is named so. */
export function shownHooksPath(value) {
  return value === '' ? '"" (empty, so git runs none of the gate\'s hooks)' : value;
}

// ---------------------------------------------------------------- install state

/**
 * The install state, shaped, or null for none - no file, or one that does not parse to an object.
 *
 * `strict` is for the installer, which writes the state back: one it could not write back whole is
 * refused, `FILE_UNREADABLE` (`readMachineFile`, ADR-0252). Read as no state, a reading another program
 * refused for a moment - deploy writes the state, and install-hooks runs next - was written back without the
 * hooks folder the install replaced, git's record of it unset with it, so the operator's own hooks no longer
 * ran and the uninstall left core.hooksPath unset (found sweeping ADR-0252's class again, 2026-11-10). And one that
 * is there and does not parse to an object is refused too, `INSTALL_STATE_UNPARSED`, for the same loss: a hand edit
 * or a sync's merge left it so, and it was read as none and written back (round 5 of the phase-2 review of the locks,
 * 2026-11-13, F1). An empty file too: the kit never writes one, and a file a fault cut to nothing held a record that
 * git's config may still hold. Doctor's readers report, and read as before.
 */
export function readInstallState(env = process.env, { strict = false } = {}) {
  const file = env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH;
  const raw = strict ? installStateValue(file) : readJson(file, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const state = { ...raw };
  const isPath = (value) => typeof value === 'string' && value.trim().length > 0;
  for (const key of ['kitHome', 'hooksPath', 'previousHooksPath', 'bound', 'deployedFrom']) {
    if (!isPath(state[key])) delete state[key];
  }
  for (const key of ['skills', 'boundSet', 'boundProjects']) {
    if (key in state) state[key] = Array.isArray(state[key]) ? state[key].filter(isPath) : [];
  }
  // `boundProjects` is every research-first folder `--into` bound (#328). `bound` stays the one
  // last bound, a string, because that is what an older kit's install reads and writes: it keeps
  // a key it does not know and rewrites `bound`, so a project bound by an older kit is folded in.
  if (isPath(state.bound) || 'boundProjects' in state) {
    const list = state.boundProjects ?? [];
    state.boundProjects = isPath(state.bound) && !list.some((p) => path.resolve(p) === path.resolve(state.bound)) ? [...list, state.bound] : list;
  }
  if ('installedInto' in state) {
    const paths = (list) => (Array.isArray(list) ? list.filter(isPath) : []);
    state.installedInto = { settings: paths(state.installedInto?.settings), skillRoots: paths(state.installedInto?.skillRoots) };
  }
  if ('skillSetHashes' in state) {
    const hashes = state.skillSetHashes;
    state.skillSetHashes = hashes && typeof hashes === 'object' && !Array.isArray(hashes)
      ? Object.fromEntries(Object.entries(hashes).filter(([, hash]) => typeof hash === 'string')) : {};
  }
  return state;
}

/**
 * The installer's reading of the state: the object it holds, or null for no file; a text that does not parse to
 * an object - an empty one included - is refused, `INSTALL_STATE_UNPARSED`, naming the file and what it records,
 * nothing written to it (`readInstallState`'s `strict`).
 */
function installStateValue(file) {
  const { text, refusal } = readMachineFile(file);
  if (refusal) throw refusal;
  if (text === null) return null;
  const { raw, problem } = objectIn(text, file);
  if (!problem) return raw;
  // Moved aside, the state's projects and skill hashes are forgotten; the hooks folder is not, since git records it too
  // and the installer takes git's record where the state holds none over the kit's own gate. "Which forgets what it
  // records" was so, and the next install unset git's record of the operator's hooks (round 6 of the phase-2 review of
  // the locks, 2026-11-13, F2). The folders too, since the record names them (the last review before the push, 2026-12-27, finding 2).
  const err = new Error(`${shownPath(file)} ${problem}. It is the installer's record - the hooks folder the commit gate replaced and `
    + 'hands on to, the projects bound, the skill hashes - and each install writes it back: read as no record, they would be lost. '
    + 'Nothing was written to it; repair it - or move it aside, which forgets the projects bound and the skill hashes it records, and a '
    + 'skill set that was turned off (install.mjs --skill-set off turns it off again), and the Claude Code folders an install used (run install.mjs '
    + 'and install-hooks.mjs again with CLAUDE_CONFIG_DIR set to each: until then editGate.approve covers it and --uninstall does not name its gate), '
    + `and keeps the hooks folder git records itself (git config --global ${PREVIOUS_HOOKS_KEY}) - then run again.`);
  err.code = 'INSTALL_STATE_UNPARSED';
  err.file = path.resolve(file);
  throw err;
}

/**
 * The install record with this run's settings file and skill roots among those it names (`installedInto`; a record of an older kit names
 * none). CLAUDE_CONFIG_DIR has the kit use one folder today and another, or none, tomorrow, and a hook can run without it: an approval
 * covered the hooks and skills of the folder an install had used, and an uninstall said nothing of the gate it left in another (the
 * phase-2 review of the pages, the skills and the tests, 2026-12-27, findings 4 and 9; ADR-0063, amended).
 */
export function installingInto(state, env = process.env) {
  const { settings = [], skillRoots: roots = [] } = state.installedInto ?? {};
  const named = (before, now) => [...new Set([...before, ...now.map((p) => path.resolve(p))])];
  return { ...state, installedInto: { settings: named(settings, [runtimePaths(env).settingsPath]), skillRoots: named(roots, skillRoots(env)) } };
}

export function writeInstallState(state, env = process.env) {
  const file = env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH;
  ensureDir(path.dirname(file));
  writeText(file, `${JSON.stringify({ ...state, at: nowIso() }, null, 2)}\n`);
  return file;
}

// ---------------------------------------------------------------- editGate.approve (ADR-0298)

/**
 * What `editGate.approve` does in the hook of the kit at `kit`: null where the machine config does not say `true`; '' where the edit gate
 * answers `allow` for an edit it has no objection to; else why it approves nothing, in words. The config beside that kit says so or none
 * does: the environment can name another, and a project's settings can set the environment. An install record that is there and cannot
 * be read approves nothing either: which folders an install used, and no approval may cover (`approvalCovers`), is not known then.
 */
export function editApproval(kit, env = process.env) {
  const read = readMachineConfig(env);
  if (!read.settings.editGate.approve) return null;
  if (read.state !== 'readable') return 'the config that says so cannot be read';
  if (read.settings.editGate.mode === 'off') return 'editGate.mode is off';
  const beside = path.join(path.dirname(kit), path.basename(CONFIG_PATH));
  const [own, named] = [beside, read.source].map((file) => compared(landsAt(file)?.at ?? file));
  if (own !== named) return `it counts only in ${beside}, beside the kit, and the environment names another config`;
  const unread = installRecords(env).find((file) => exists(file) && !recordAt(file));
  return unread ? `the install record ${unread} cannot be read, so what an install used is not known` : '';
}

/** The install records an approval goes by: the one the environment names, as a project's settings can set that, and the default one. */
const installRecords = (env) => [env.FETCHPROOF_INSTALL_STATE, INSTALL_STATE_PATH].filter(Boolean);
const recordAt = (file) => readInstallState({ FETCHPROOF_INSTALL_STATE: file });

/**
 * The names an approval never covers, in any folder and any letter case, with all that is below one. Claude Code's own list: it asks
 * before a write to one even where it accepts edits, and a hook's `allow` skips that question
 * (https://code.claude.com/docs/en/permission-modes, "Protected paths", read 2026-12-24); a worktree below `.claude/worktrees` is a
 * project, by that page and here. Beside them the settings an organisation manages, which the page does not list, and the files that
 * turn both gates off or say what they guard.
 */
const PROTECTED_NAMES = new RegExp(`/(?:${[
  '.claude(?!/worktrees/[^/]+/[^/])', '.claude.json', '.mcp.json', 'remote-settings.json', 'managed-settings.json', 'managed-settings.d', 'managed-mcp.json',
  'research/gate_off', 'research/kit.json', '.git', '.gitconfig', '.config/git', '.gitmodules', '.husky', '.pre-commit-config.yaml', 'lefthook.yml', 'lefthook.yaml',
  '.lefthook.yml', '.lefthook.yaml', '.vscode', '.idea', '.devcontainer', '.devcontainer.json', '.cargo', '.yarn', '.mvn',
  '.bashrc', '.bash_profile', '.bash_login', '.bash_aliases', '.bash_logout', '.profile', '.zshrc', '.zprofile', '.zshenv', '.zlogin', '.zlogout', '.envrc',
  '.npmrc', '.yarnrc', '.yarnrc.yml', '.pnp.cjs', '.pnp.loader.mjs', '.pnpmfile.cjs', 'bunfig.toml', '.bunfig.toml',
  '.bazelrc', '.bazelversion', '.bazeliskrc', 'gradle-wrapper.properties', 'maven-wrapper.properties', '.ripgreprc', 'pyrightconfig.json',
].map((name) => name.split('.').join('[.]')).join('|')})/`);

/** A path as two are compared: one separator, one letter case and one spelling of an accented letter, on every platform. */
const compared = (p) => p.split(path.sep).join('/').normalize('NFC').toLowerCase();

/**
 * Where a write to `file` lands, every link followed, and the folder it lands in; or null where that cannot be told - a link that names
 * nothing, a folder this user may not search, a file with a second name (a hard link), and on Windows a path on no drive letter, whose
 * share can be a folder of this machine, or one that Windows reads as another: a colon in a name, a dot or a space at its end.
 *
 * `unsure` answers of these what can be said - what a link that names nothing would make, the name Windows opens - and null only of a
 * folder this user may not search. It is what a refusal asks, which a link that a clone carries must not pass; an approval asks without.
 */
export function landsAt(file, { unsure = false, links = 40 } = {}) {
  const told = (p) => unsure || process.platform !== 'win32' || /^[a-z]:(?:[/](?:[^/:]*[^/:. ])?)*$/.test(compared(p));
  if (!told(file)) return null;
  const below = [];
  for (let at = unsure ? asWindowsOpens(file) : file; ; at = path.dirname(at)) {
    try {
      fs.lstatSync(at);
    } catch (err) {
      if (err.code !== 'ENOENT' || path.dirname(at) === at) return null;
      below.unshift(path.basename(at));
      continue;
    }
    try {
      const real = fs.realpathSync.native(at);
      const stat = fs.statSync(real);
      if (!told(real) || (!unsure && stat.isFile() && stat.nlink > 1)) return null;
      return { at: path.join(real, ...below), folder: stat.isDirectory() ? real : path.dirname(real) };
    } catch {
      if (!unsure || links === 0) return null;
      // A link that names nothing: a write makes what it names. What is no link is a folder this user may not search.
      try {
        const named = path.resolve(fs.realpathSync.native(path.dirname(at)), fs.readlinkSync(at));
        return landsAt(path.join(named, ...below), { unsure, links: links - 1 });
      } catch { return null; }
    }
  }
}

/** The path Windows opens for `p`: in each name no stream, which begins at a colon, and no dot or space at its end. */
function asWindowsOpens(p) {
  if (process.platform !== 'win32') return p;
  const { root } = path.parse(p);
  return path.join(root, ...p.slice(root.length).split(path.sep).map((name) => name.replace(/:.*$/, '').replace(/[. ]+$/, '')));
}

/**
 * What git reads for the folder `dir`, by its own answer: the hooks folder it runs, each config file, and the folders its config names for
 * hooks, for the hooks a new repository is given and for more config. `top` is the work tree's, null where there is no repository; `ofGit`
 * says the folder is a repository's own, not a work tree. Null where git does not say.
 */
function gitReads(dir, env) {
  const ask = (cwd, args) => runGit(args, { cwd, env: { ...env, LC_ALL: 'C' }, timeout: 5_000 });
  const here = ask(dir, ['rev-parse', '--is-inside-work-tree', '--git-path', 'hooks', '--show-cdup']);
  if (!here.ok && !here.message.includes('not a git repository')) return null;
  const [inWorkTree, hooks = '', up = ''] = here.ok ? here.out.split('\n') : ['true'];
  const top = path.resolve(dir, up);
  const listed = ask(top, ['config', '--list', '--show-origin', '-z']);
  if (!listed.ok) return null;
  const places = hooks ? [path.resolve(dir, hooks)] : [];
  const parts = listed.out.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const file = parts[i].startsWith('file:') ? path.resolve(top, parts[i].slice(5)) : null;
    if (file) places.push(file);
    const [key, value = ''] = parts[i + 1].split('\n');
    if (!value || !/^(?:core[.]hookspath|fetchproof[.]previoushookspath|init[.]templatedir|include(?:if[.].*)?[.]path)$/.test(key)) continue;
    places.push(path.resolve(file && key.startsWith('include') ? path.dirname(file) : top, value.replace(/^~(?=[/])/, homeDir())));
  }
  return { ofGit: inWorkTree !== 'true', top: here.ok ? top : null, places: [...new Set(places)] };
}

/**
 * The homes of a Windows drive that Linux has mounted, as WSL mounts each: the drive itself, its Users folder, and every profile in that. A
 * session started by typing `wsl` in a Windows prompt stands in one, and an approval covered the profile's `.ssh` and Startup folder, or the
 * whole drive (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 5; ADR-0298, amended).
 */
function windowsHomes() {
  let mounts = '';
  try { mounts = fs.readFileSync('/proc/self/mounts', 'utf8'); } catch { /* not Linux */ }
  const inside = (folder) => { try { return fs.readdirSync(folder).map((name) => path.join(folder, name)); } catch { return []; } };
  return mounts.split('\n').map((line) => line.split(' ')).filter(([source, , , options]) => /^[a-z]:/i.test(source) || /\baname=drvfs\b/.test(options))
    .map(([, at]) => at.replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(Number.parseInt(code, 8))))
    .flatMap((drive) => [drive, path.join(drive, 'Users'), ...inside(path.join(drive, 'Users'))]);
}

/**
 * The folders that are no project's: this user's home and every folder above it, as it is spelled and where it leads. Both the home the
 * environment names and the account's own, as a project's settings can set the first; and under WSL the Windows ones (`windowsHomes`).
 */
function homesAndAbove(env) {
  const account = () => { try { return os.userInfo().homedir; } catch { return ''; } };   // this user has no entry
  const upTo = (p) => (path.dirname(p) === p ? [p] : [p, ...upTo(path.dirname(p))]);
  const real = (p) => landsAt(p)?.at ?? p;
  const homes = [env.HOME, homeDir(), account(), ...windowsHomes()].filter((home) => home && path.isAbsolute(home)).map((home) => path.resolve(home));
  return new Set(homes.flatMap((home) => [...upTo(home).map(real), ...upTo(real(home))]).map(compared));
}

/**
 * Whether `editGate.approve` covers a write to `file` (ADR-0298). It covers a project's files alone: where the write lands is below the
 * folder the session works in, or in the work tree of a git repository, and that folder is no home, none above one and no root. And none
 * that can change what the runtime allows or what the gates check: a protected name; a folder that is the user's or this project's
 * `.claude` by another name, or the file one of their settings is a link to; the kit that judges, the deployed one, its config, record and
 * skills; and git's hooks and config, of the file's repository and of the session's - each as spelled and where the write lands. What an
 * install used counts too, by its record (`installingInto`). What cannot be told is not covered.
 */
export function approvalCovers(file, { cwd = process.cwd(), env = process.env } = {}) {
  const spelled = path.resolve(cwd, file);
  const lands = landsAt(spelled);
  if (!lands) return false;
  const names = [spelled, lands.at].map((p) => `${compared(p)}/`);
  if (names.some((name) => PROTECTED_NAMES.test(`/${name}`))) return false;
  const own = gitReads(lands.folder, envWithout(REPOSITORY_NAMES, env));
  if (!own || own.ofGit) return false;
  // A root ends in a separator, so no name is below one here.
  const wide = homesAndAbove(env);
  const ofAProject = (folder) => folder && !wide.has(compared(folder)) && lands.at.startsWith(`${folder}${path.sep}`);
  if (![landsAt(path.resolve(cwd))?.at, own.top].some(ofAProject)) return false;
  const session = gitReads(cwd, env);
  if (!session) return false;
  // The rest of the file's path from `place` on: '/' for the place itself, nothing where it is not below it.
  const from = (place) => [place, landsAt(place)?.at ?? place].map(compared)
    .flatMap((at) => names.filter((name) => name.startsWith(`${at}/`)).map((name) => name.slice(at.length)));
  const records = installRecords(env).map(recordAt).filter(Boolean);
  const used = records.flatMap(({ installedInto }) => installedInto ?? []);
  const registered = used.flatMap(({ settings }) => settings);
  const configured = registered.filter((settings) => path.basename(settings).toLowerCase() === 'settings.json').map((settings) => path.dirname(settings));
  const claude = [path.join(homeDir(), '.claude'), env.CLAUDE_CONFIG_DIR, ...configured, ...[cwd, session.top, env.CLAUDE_PROJECT_DIR].map((dir) => dir && path.join(dir, '.claude'))]
    .filter(Boolean).flatMap((dir) => [dir, path.join(dir, 'settings.json'), path.join(dir, 'settings.local.json')]);
  if (claude.some((place) => from(place).some((rest) => PROTECTED_NAMES.test(`/.claude${rest}`)))) return false;
  const config = configPath(env);
  const kit = [fileURLToPath(new URL('..', import.meta.url)), kitHome(env), ...records.map((record) => record.kitHome), config, lastGoodPath(config),
    ...installRecords(env), runtimePaths(env).settingsPath, ...registered, ...skillRoots(env), ...used.flatMap((places) => places.skillRoots)].filter(Boolean);
  return ![...kit, ...own.places, ...session.places].some((place) => from(path.resolve(cwd, place)).length > 0);
}

export { os, path as nodePath, fs };
