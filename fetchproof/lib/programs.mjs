// programs.mjs - the one place the kit starts a program from (ADR-0309).
//
// Windows looks for a program named without its folder in the folder it is started in, and only then on PATH. For the kit that
// is the project, and whoever can push to it fills it: a `git.exe` that came with a `git pull` was the next git the kit ran,
// with the machine's keys in its environment, and a `node.cmd` beside it ran for the `node` that npm's `firecrawl.cmd` calls.
// A PATH entry that is no full path - `.`, `node_modules/.bin`, on Linux and macOS an empty one - names that folder on every
// system (the phase-2 review of the collection, 2026-12-26, F1).
//
// So a program is started by its full path, found in the folders PATH names in full, and its environment says the same to what
// it starts in turn. No other module of the kit takes `spawn` or its kin from Node: a test holds that.

import * as node from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';

/** PATH's name in `env`: Windows reads it in any letter case, and takes the first in order where a copy holds two. */
const pathName = (env) => (WINDOWS ? Object.keys(env).sort().find((name) => name.toUpperCase() === 'PATH') ?? 'PATH' : 'PATH');

/** An entry of a PATH without the quotes Windows lets it have. */
const folderOf = (entry) => (WINDOWS ? entry.replaceAll('"', '') : entry);

/** Whether an entry names its folder in full: on Windows with its drive or share, as `\tools` is the drive's the project stands on. */
const inFull = (entry) => path.isAbsolute(folderOf(entry)) && !(WINDOWS && /^[\\/](?![\\/])/.test(folderOf(entry)));

/**
 * The entries of the PATH `value` that name a folder in full, as they stand in it. On Windows one that begins with a quote runs to the next
 * quote, a `;` included, as Node reads it; a quote anywhere else is no such start: one stray at the end of an entry hid every folder after it,
 * git's or the vendor CLI's (the last review before the push, 2026-12-27, finding 8).
 */
const fullEntries = (value, platform = process.platform) => (platform === 'win32' ? value.match(/"[^"]*(?:"[^;]*)?|[^;]+/g) ?? [] : value.split(':')).filter(inFull);

/**
 * The folders a program is looked for in: those PATH names in full. An `env` without a PATH is searched as the system does: by
 * this process's own on Windows, by the usual two elsewhere.
 */
export function searchFolders(env = process.env, platform = process.platform) {
  return fullEntries(String(env[pathName(env)] ?? (WINDOWS ? process.env.PATH : '/usr/bin:/bin') ?? ''), platform).map(folderOf);
}

/**
 * `env` as a program of the kit's is given it. `NoDefaultCurrentDirectoryInExePath` is Windows' own switch, read by cmd.exe,
 * which runs a shim, and by Node for a program it starts. Under it cmd.exe finds nothing by a PATH that begins with `;`, so an
 * empty entry goes there too. A PATH that names no folder in full becomes this node's folder: an empty one means the working
 * folder on Linux and macOS.
 */
export function programEnv(env = process.env) {
  const out = { ...env, ...(WINDOWS ? { NoDefaultCurrentDirectoryInExePath: '1' } : {}) };
  const name = pathName(env);
  if (env[name] !== undefined) out[name] = fullEntries(String(env[name])).join(path.delimiter) || path.dirname(process.execPath);
  return out;
}

/** Whether the system starts the file at `at`: on Windows any that is no folder, a store alias included. */
function starts(at) {
  try {
    const seen = fs[WINDOWS ? 'lstatSync' : 'statSync'](at, { throwIfNoEntry: false });
    if (!seen || seen.isDirectory()) return false;
    if (!WINDOWS) fs.accessSync(at, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The full path of the program `file` names. Node on Windows starts a `.com` or an `.exe` by its bare name, and nothing else. A
 * name found nowhere is given in this node's folder, where it is not either: the start fails with ENOENT, and nothing looks for
 * the name again, as Node 20 does in the working folder whatever the environment says (libuv before 1.48).
 */
function programPath(file, env) {
  if (path.isAbsolute(file)) return file;
  const names = WINDOWS && !path.extname(file) ? [`${file}.com`, `${file}.exe`] : [file];
  for (const folder of searchFolders(env)) {
    const at = names.map((name) => path.join(folder, name)).find(starts);
    if (at) return at;
  }
  return path.join(path.dirname(process.execPath), file);
}

const byFullPath = (start) => (file, args, options = {}) => {
  const env = options.env ?? process.env;
  return start(programPath(file, env), args, { argv0: file, ...options, env: programEnv(env) });
};

/** Node's own, by the rule above. */
export const spawn = byFullPath((...given) => node.spawn(...given));
export const spawnSync = byFullPath((...given) => node.spawnSync(...given));
export const execFileSync = byFullPath((...given) => node.execFileSync(...given));
