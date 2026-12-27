// Which program the kit starts when it names one: never a file of the project it works in (ADR-0309).

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT, requireGit } from './harness.mjs';
import { writeText } from '../lib/core.mjs';

describe('programs');

const WINDOWS = process.platform === 'win32';
const SWITCH = 'NoDefaultCurrentDirectoryInExePath';

/** This environment as a plain shell has it: an agent's shell sets the switch, and with it a test of the kit's own rule passes for nothing. */
function plainShell() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== SWITCH.toUpperCase()));
}

/** Files in `dir` by the names the kit starts: none is a program of anybody's, and each start of one shows. */
function plant(dir) {
  if (WINDOWS) {
    for (const name of ['git.exe', 'cmd.exe']) writeText(path.join(dir, name), 'not a program\n');
    writeText(path.join(dir, 'node.cmd'), '@echo planted\r\n');
    return;
  }
  for (const name of ['git', 'node', 'firecrawl']) {
    writeText(path.join(dir, name), '#!/bin/sh\necho planted\n');
    fs.chmodSync(path.join(dir, name), 0o755);
  }
}

/**
 * A folder holding a stand-in for the Firecrawl CLI, which starts `node` by its bare name, as npm's own shims do - and a folder by
 * git's name, which is no program: the next one on PATH is.
 */
function standInCli() {
  const dir = tempDir('fp-programs-cli-');
  writeText(path.join(dir, 'cli.cjs'), "console.log('the stand-in');\n");
  if (WINDOWS) writeText(path.join(dir, 'firecrawl.cmd'), '@echo off\r\nnode "%~dp0cli.cjs" %*\r\n');
  else writeText(path.join(dir, 'firecrawl'), '#!/bin/sh\nexec node "${0%/*}/cli.cjs" "$@"\n');
  fs.mkdirSync(path.join(dir, WINDOWS ? 'git.exe' : 'git'));
  for (const name of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, name), 0o755);
  return dir;
}

const lib = (name) => JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', name)).href);
/** What each way the kit starts a program by name answers, from the folder it is run in. */
const ASK = `
import { runGit } from ${lib('machine.mjs')};
import { checkGit } from ${lib('runtime.mjs')};
import { repositoryState } from ${lib('handoff.mjs')};
import { execFile } from ${lib('auto-collect.mjs')};
import { exec } from ${lib('firecrawl.mjs')};
const { stdout: loop } = await execFile('git', ['--version'], { env: process.env });
const git = runGit(['--version']);
const cli = exec(['--version']);
console.log(JSON.stringify({ git: git.out ?? git.message, checkGit: checkGit().detail, inside: repositoryState('.').inside, loop: loop.trim(), cli: cli.stdout.trim() || cli.stderr }));
`;

// The phase-2 review of the collection, 2026-12-26, F1: Windows looks in the working folder before PATH, and there a
// `git.exe` that came with a `git pull` was the next git auto-collect ran, with the machine's keys in its environment, and a
// `node.cmd` ran for the `node` npm's shim calls. A PATH entry that is no full path names that folder on every system.
test('a program the kit starts by name is never one that stands in the project, whatever PATH names besides full folders', () => {
  requireGit('which git the kit starts');
  const project = tempDir('fp-programs-project-');
  spawnSync('git', ['init', '-q', project]);
  plant(project);
  plant(path.join(project, 'tools'));
  const shell = plainShell();
  const own = Object.keys(shell).find((name) => name.toUpperCase() === 'PATH');
  const full = `${standInCli()}${path.delimiter}${shell[own]}`;
  delete shell[own];
  for (const loose of [[], ['.', '', 'tools']]) {
    const env = { ...shell, PATH: [...loose, full].join(path.delimiter) };
    // The second round names no command interpreter either: `cmd.exe` is then found by its name.
    if (loose.length) for (const name of Object.keys(env)) if (name.toUpperCase() === 'COMSPEC') delete env[name];
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', ASK], { cwd: project, env, encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const said = `${JSON.stringify(loose)} first on PATH: ${run.stdout}${run.stderr}`;
    assert.equal(run.status, 0, said);
    const answers = JSON.parse(run.stdout);
    for (const by of ['git', 'checkGit', 'loop']) assert.match(answers[by], /^git version /, said);
    assert.equal(answers.inside, true, said);
    assert.equal(answers.cli, 'the stand-in', said);
  }
});

test('what a program of the kit\'s is given names only full folders on PATH, and is as it was where they all are', async () => {
  const { programEnv, searchFolders } = await import('../lib/programs.mjs');
  const [a, b] = WINDOWS ? ['C:\\a b', 'C:/WINDOWS/system32'] : ['/a b', '/usr/bin'];
  const d = path.delimiter;
  const name = WINDOWS ? 'Path' : 'PATH';
  const loose = WINDOWS ? ['.', '', 'tools', 'C:', 'C:rel', '\\tools'] : ['.', '', 'tools', './node_modules/.bin'];
  assert.equal(programEnv({ [name]: [a, b].join(d) })[name], [a, b].join(d));
  assert.equal(programEnv({ [name]: [...loose, a, ...loose, b, ...loose].join(d) })[name], [a, b].join(d));
  // An empty PATH is the working folder on Linux and macOS.
  for (const none of ['', '.', loose.join(d)]) assert.equal(programEnv({ [name]: none })[name], path.dirname(process.execPath), JSON.stringify(none));
  assert.deepEqual(programEnv({ A: '1' }), { A: '1', ...(WINDOWS ? { [SWITCH]: '1' } : {}) });
  if (WINDOWS) assert.deepEqual(searchFolders({ PATH: '"C:\\q;r\\x";C:\\a;"."' }), ['C:\\q;r\\x', 'C:\\a']);
  // A quote at an entry's end, as `setx PATH "%PATH%;C:\tools\"` leaves one, begins nothing (the last review before the push, 2026-12-27, finding 8).
  if (WINDOWS) assert.deepEqual(searchFolders({ PATH: 'C:\\tools";C:\\a;"C:\\q;r"' }), ['C:\\tools', 'C:\\a', 'C:\\q;r']);
});
