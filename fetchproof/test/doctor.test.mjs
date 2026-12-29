// Diagnostics and install/repair. Both run against disposable fixtures: explicit
// config and settings paths, an injected probe, and no host state consulted.

import childProcess, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { test, describe, assert, makePassingProject, makeProject, corrupt, tempDir, fs, path, KIT_ROOT, requireCapability, requireGit, requireSymlink, fixtureInitArgs } from './harness.mjs';
import { TESTED_CLI_VERSION, resolveProgramPath } from '../lib/firecrawl.mjs';
import * as firecrawlLib from '../lib/firecrawl.mjs';
import { probeFirecrawl } from '../lib/transport.mjs';
import { PATHS, resolve, readText, writeText, readJson, sha256 } from '../lib/core.mjs';
import { RECORD, SKILLS_REVISION } from '../lib/shipped.mjs';
import { runDoctor, machineHealth, gateHealth, editGateState, scanForSecrets } from '../lib/doctor.mjs';
import * as doctorLib from '../lib/doctor.mjs';
import { installEditGate, removeEditGate, installCommitGate, removeCommitGate, settingsState, retiredRepairNote, MATCHER } from '../lib/installer.mjs';
import * as installerLib from '../lib/installer.mjs';
import { DEFAULTS, saveConfig, EDIT_GATE_HOOK, RETIRED_EDIT_GATE_HOOKS, KIT_HOME, hooksPath, previousHooksPath, collectionPolicy, posture } from '../lib/machine.mjs';
import { GATE_REST_S } from '../lib/gate.mjs';
import { printsAKey } from './artifact-fixtures.mjs';

describe('doctor');

const ABSENT = () => ({ installed: false, authenticated: false, version: null, credits: null });
const READY = () => ({ installed: true, authenticated: true, version: '1.4.0', credits: 940 });
const KEYLESS = () => ({ installed: true, authenticated: false, version: '1.4.0', credits: null });

function machine({ config = {}, settings = undefined } = {}) {
  const dir = tempDir('fetchproof-machine-');
  const configFile = path.join(dir, 'fetchproof.config.json');
  const settingsFile = path.join(dir, 'settings.json');
  if (settings !== undefined) writeText(settingsFile, typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2));
  writeText(configFile, JSON.stringify({ ...config, editGate: { settingsPath: settingsFile, ...(config.editGate ?? {}) } }));
  return { dir, configFile, settingsFile, env: { ...process.env, FETCHPROOF_CONFIG: configFile, FETCHPROOF_INSTALL_STATE: path.join(dir, 'install.json') } };
}

const find = (findings, name) => findings.find((f) => f.name === name);

test('included global hooks are recorded, preserved and restored by the commit-gate install', () => {
  requireGit('global include-based hooks');
  for (const conditional of [false, true]) {
    const { dir, env } = machine();
    const repo = path.join(dir, 'repo');
    fs.mkdirSync(repo);
    const globalFile = path.join(dir, 'gitconfig');
    const gitPaths = { cwd: repo, env: { ...env, GIT_CONFIG_GLOBAL: globalFile, GIT_CONFIG_NOSYSTEM: '1' } };
    const initialized = spawnSync('git', fixtureInitArgs(repo), { env: gitPaths.env, encoding: 'utf8', windowsHide: true });
    assert.equal(initialized.status, 0, initialized.stderr);
    const old = path.join(dir, 'included-hooks');
    writeText(path.join(old, 'pre-commit'), '#!/bin/sh\n# somebody else\n');
    const included = path.join(dir, 'included.gitconfig');
    writeText(included, `[core]\n hooksPath = ${JSON.stringify(old.replace(/\\/g, '/'))}\n`);
    const gitTopLevel = spawnSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: repo, env: gitPaths.env, encoding: 'utf8', windowsHide: true,
    });
    assert.equal(gitTopLevel.status, 0, gitTopLevel.stderr);
    const heading = conditional
      ? `[includeIf "gitdir:${gitTopLevel.stdout.trim().replace(/\\/g, '/')}/"]`
      : '[include]';
    writeText(globalFile, `${heading}\n path = ${JSON.stringify(included.replace(/\\/g, '/'))}\n`);
    assert.equal(hooksPath('global', gitPaths), old.replace(/\\/g, '/'), conditional ? 'conditional include at Git’s resolved worktree path' : 'ordinary include');
    const preview = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo, dryRun: true });
    assert.equal(preview.previous, old.replace(/\\/g, '/'));
    const installed = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo });
    assert.equal(installed.ok, true);
    assert.equal(installed.previous, old.replace(/\\/g, '/'));
    assert.equal(previousHooksPath(gitPaths), old.replace(/\\/g, '/'));
    const state = readJson(env.FETCHPROOF_INSTALL_STATE);
    assert.equal(state.previousHooksPath, old.replace(/\\/g, '/'));
    const removed = removeCommitGate({ env, gitPaths });
    assert.equal(removed.restored, old.replace(/\\/g, '/'));
    assert.equal(hooksPath('global', gitPaths), old.replace(/\\/g, '/'));
  }
});

// The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), findings 2 and 4: an install asked `git config --global`, in
// place, which reads one of the four files a machine names its hooks folder in. A folder the system's file named, or ~/.config/git/config
// beside a ~/.gitconfig, was replaced and recorded nowhere, so its hooks ran in no repository; and run again in a repository a conditional
// include covers, the install recorded that one's folder over the machine's. One reading answers the install, the uninstall and doctor now:
// the folder git runs in a repository that sets none (ADR-0112, amended). A file ~/.gitconfig includes is the test before this one.
test('the hooks folder git runs is the one an install records and an uninstall gives back, whichever of the machine\'s files names it', () => {
  requireGit('the files a machine names its hooks folder in');
  const project = makeProject();
  const gate = path.join(KIT_ROOT, 'githooks');
  for (const named of ['home', 'xdg', 'system']) {
    const { dir, env } = machine({ settings: {} });
    const at = (...names) => path.join(dir, ...names).split(path.sep).join('/');
    const [theirs, works] = ['theirs', 'works'].map((name) => { writeText(path.join(dir, name, 'pre-commit'), '#!/bin/sh\n# husky\n'); return at(name); });
    const files = { system: at('system.gitconfig'), xdg: at('home', '.config', 'git', 'config'), home: at('home', '.gitconfig') };
    const work = path.join(dir, 'work');
    fs.mkdirSync(work);
    const folder = (value) => `[core]\n\thooksPath = ${value}\n`;
    writeText(at('works.gitconfig'), folder(works));
    writeText(files.system, '');
    writeText(files.home, `${named === 'home' ? folder(theirs) : ''}[includeIf "gitdir:${fs.realpathSync.native(work).split(path.sep).join('/')}/"]\n\tpath = ${at('works.gitconfig')}\n[user]\n\tname = a\n`);
    if (named !== 'home') writeText(files[named], folder(theirs));
    const gitPaths = { cwd: dir, env: { ...process.env, HOME: at('home'), GIT_CONFIG_SYSTEM: files.system, GIT_CONFIG_NOSYSTEM: '0' } };
    const git = (cwd, ...args) => spawnSync('git', args, { cwd, env: gitPaths.env, encoding: 'utf8', windowsHide: true }).stdout.trim();
    git(work, ...fixtureInitArgs());
    const runs = git(dir, 'config', 'core.hooksPath');
    requireCapability(named !== 'system' || runs === theirs, 'GIT-CONFIG-SYSTEM', 'this git is older than 2.32 and does not read GIT_CONFIG_SYSTEM, so no system file can be made for it');
    assert.deepEqual([runs, git(work, 'config', 'core.hooksPath')], [theirs, works], `${named}: the premise: git runs the folder, and in the repository the conditional include covers that one's`);
    const recorded = () => [git(dir, 'config', '--global', '--get', 'fetchproof.previousHooksPath'), readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath];
    const doctor = (root, name) => find(gateHealth(root, { env, gitPaths, record: false }), name)?.detail;
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: work, dryRun: true }).previous, theirs, named);
    for (const cwd of [dir, work]) {
      const done = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd });
      assert.equal(done.ok, true, done.reason);
      assert.deepEqual(recorded(), [theirs, theirs], `${named}, installed in ${path.basename(cwd)}`);
      // Below the gate's line the conditional include still wins in its own repository, and the install says which file does it.
      assert.equal(done.displaced?.file, named === 'home' && cwd === work ? at('works.gitconfig') : undefined, `${named}, installed in ${path.basename(cwd)}`);
    }
    if (named === 'home') {
      assert.equal(doctor(work, 'gate-hooks-path'), `effective core.hooksPath here is ${works}, not the machine-wide ${gate} - ${at('works.gitconfig')} sets it for this repository, where the gate does not run, and an install does not change that`);
    }
    assert.equal(git(dir, 'config', 'core.hooksPath'), gate);
    // As an older kit left it: the gate installed, and the folder recorded nowhere. Doctor says so, and the next install mends it.
    if (named === 'xdg') {
      assert.equal(doctor(project, 'gate-hand-on'), undefined);
      git(dir, 'config', '--global', '--unset', 'fetchproof.previousHooksPath');
      writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT, hooksPath: gate, previousHooksPath: null }));
      assert.equal(doctor(project, 'gate-hand-on'), `git's config names ${theirs} beside the gate, and no install recorded it - its hooks run in no repository`);
      assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: work }).ok, true);
      assert.deepEqual(recorded(), [theirs, theirs], "over an older kit's install");
    }
    assert.equal(removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths: { ...gitPaths, cwd: work } }).restored, theirs, named);
    assert.deepEqual([git(dir, 'config', 'core.hooksPath'), git(dir, 'config', '--file', files.home, '--get', 'core.hooksPath')], [theirs, named === 'home' ? theirs : ''],
      `${named}: git runs the folder again, and the file that names it is the one that did`);
  }
}, { periods: 3 });

// The last review before the push, 2026-12-27, finding 5: typed in a repository that a conditional include covers, the uninstall took what that
// include names for the machine's, said that it had restored the operator's folder, and left it set in no other repository, with both records
// of it cleared. So too of a gate that an older kit installed, whose record does not say what the install wrote over; and a folder that only
// the include names is not set for the machine. Nor is an empty value, which turns the machine's folder off, written over that include. And his
// own line goes back though a shared file names the same folder: an include that it had overruled won without it.
test('an uninstall typed in a repository that a conditional include covers leaves the hooks folder set where it was, there and elsewhere', () => {
  requireGit('the files a machine names its hooks folder in');
  for (const [name, elsewhere, files, older] of [
    ['his own line too', 'theirs', ({ own, works }) => own + works('theirs')], ['his own line, the gate an older kit\'s', 'theirs', ({ own, works }) => own + works('others'), true],
    ['the include alone', '', ({ works }) => works('theirs')], ['turned off in a shared file', '', ({ shared, works }) => shared('') + works('theirs')],
    ['his own line below the include it overrules', 'theirs', ({ own, shared, works }) => shared('theirs') + works('others') + own],
  ]) {
    const { dir, env } = machine();
    const at = (...names) => path.join(dir, ...names).split(path.sep).join('/');
    const gitPaths = { cwd: at('work'), env: { ...process.env, GIT_CONFIG_GLOBAL: at('gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
    for (const folder of ['theirs', 'others', 'work']) fs.mkdirSync(at(folder));
    const line = (folder) => `[core]\n\thooksPath =${folder && ` ${at(folder)}`}\n`;
    const reads = (file, when = '') => (folder) => { writeText(at(file), line(folder)); return `[include${when}]\n\tpath = ${at(file)}\n`; };
    writeText(at('gitconfig'), files({ own: line('theirs'), shared: reads('shared'), works: reads('works', `If "gitdir:${fs.realpathSync.native(at('work')).split(path.sep).join('/')}/"`) }));
    const git = (cwd, ...args) => spawnSync('git', args, { cwd, env: gitPaths.env, encoding: 'utf8', windowsHide: true }).stdout.trim();
    git(at('work'), ...fixtureInitArgs());
    const runs = () => [dir, at('work')].map((cwd) => git(cwd, 'config', 'core.hooksPath'));
    const before = runs();
    assert.deepEqual(before, [elsewhere && at('theirs'), at(older ? 'others' : 'theirs')], `${name}: the premise`);
    for (const time of ['first', 'again']) assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: at('work') }).ok, true, `${name}, ${time}`);
    if (older) writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ ...readJson(env.FETCHPROOF_INSTALL_STATE), wroteOver: undefined }));
    assert.equal(removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).restored, name.startsWith('turned off') ? '' : at('theirs'), name);
    assert.deepEqual(runs(), before, name);
  }
}, { periods: 2 });

// Found 2026-12-27 by the lead, reproduced 2026-12-28 with the kit of 74b9885 installed first: that kit, typed in a repository a conditional
// include covers, recorded the include's folder as the machine's, and the uninstall set it in ~/.gitconfig, for every repository. The two
// records are the same where he had such a line of his own too, so there it is left to the include as well, and said (ADR-0112, amended).
test('an uninstall over an older kit\'s record sets no hooks folder for the machine that a conditional include names', () => {
  requireGit('the files a machine names its hooks folder in');
  const { env, dir } = machine();
  const at = (...names) => path.join(dir, ...names).split(path.sep).join('/');
  const gitconfig = at('home', '.gitconfig');
  const gitPaths = { cwd: dir, env: { ...process.env, HOME: at('home'), USERPROFILE: at('home'), GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1' } };
  const gate = path.join(KIT_ROOT, 'githooks');
  const line = (folder) => `[core]\n\thooksPath = ${folder}\n`;
  const include = (file, when = 'gitdir:/nowhere/') => `[includeIf "${when}"]\n\tpath = ${file}\n`;
  for (const folder of ['theirs', 'home/hooks', 'other']) fs.mkdirSync(at(folder), { recursive: true });
  for (const [name, recorded, files, kept] of [
    ['by its full path', at('theirs'), { works: line(at('theirs')) }, 'works'],
    ['by a file beside the one that names it, the folder by ~', at('home', 'hooks'), { works: line('~/hooks') }, 'works'],
    ['through a second conditional include', at('theirs'), { works: include('second', 'onbranch:main'), second: line(at('theirs')) }, 'second'],
    ['through an include in the file', at('theirs'), { works: '[include]\n\tpath = second\n', second: line(at('theirs')) }, 'second'],
    ['another folder in the include', at('theirs'), { works: line(at('other')) }, null],
    ['a file that is not there', at('theirs'), {}, null],
    ['two files that name each other', at('theirs'), { works: include('second'), second: include('works') }, null],
  ]) {
    for (const file of ['works', 'second']) fs.rmSync(at('home', file), { force: true });
    for (const [file, text] of Object.entries(files)) writeText(at('home', file), text);
    const user = include('works') + '[user]\n\tname = a\n';
    writeText(gitconfig, user + line(gate.split(path.sep).join('/')));
    writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT, hooksPath: gate, previousHooksPath: recorded }));
    const expected = kept ? { restored: null, notSet: { folder: recorded, file: path.join(dir, 'home', kept) } } : { restored: recorded };
    assert.deepEqual(removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths, dryRun: true }), { ok: true, dryRun: true, ...expected }, `${name}, dry run`);
    assert.ok(readText(gitconfig).includes('githooks'), `${name}: a dry run changes nothing`);
    assert.deepEqual(removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths }), { ok: true, ...expected }, name);
    assert.equal(hooksPath('global', gitPaths), kept ? null : recorded, name);
    assert.ok(readText(gitconfig).startsWith(user), `${name}: the include stands`);
    assert.equal(readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath, null, name);
  }
});

// The same review, finding 18: a file included below the [core] section an install writes in is read after its line, so git ran the folder that
// file names; the install said "installed", doctor's fix was that install, and an uninstall left the gate's line there for good. The install and
// its preview refuse, in words that name both files and the one step, which doctor gives as its fix, and the uninstall finds the line wherever it
// stands (ADR-0112, amended).
test('an install refuses where a file included below its own line names another hooks folder, and the step it names ends that', () => {
  requireGit("the order of git's include and [core] sections");
  const { dir, env } = machine({ settings: {} });
  const at = (...names) => path.join(dir, ...names).split(path.sep).join('/');
  const file = at('gitconfig');
  const gitPaths = { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1' } };
  writeText(path.join(dir, 'theirs', 'pre-commit'), '#!/bin/sh\n# husky\n');
  writeText(at('included'), `[core]\n\thooksPath = ${at('theirs')}\n`);
  const [core, include] = ['[core]\n\tautocrlf = false\n', `[include]\n\tpath = ${at('included')}\n`];
  const own = () => spawnSync('git', ['config', '--file', file, '--get', 'core.hooksPath'], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  writeText(file, core + include);
  const step = `${at('included')} sets core.hooksPath to ${at('theirs')}, and ${file} includes that file below its [core] section, so git runs that folder whatever is set there: `
    + 'move the [include] above [core] and run the install again, which records the folder and hands on to it';
  for (const dryRun of [true, false]) {
    const refused = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun });
    assert.deepEqual([refused.ok, refused.reason], [false, `${step} - the commit gate was not installed`], `dryRun=${dryRun}`);
    assert.deepEqual([readText(file), fs.existsSync(env.FETCHPROOF_INSTALL_STATE)], [core + include, false]);
  }
  assert.equal(find(gateHealth(makeProject(), { env, gitPaths, record: false }), 'gate-commit').fix, step);
  writeText(file, include + core);
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
  assert.equal(previousHooksPath(gitPaths), at('theirs'));
  // An older kit's gate under such a folder.
  writeText(file, `[core]\n\thooksPath = ${path.join(KIT_ROOT, 'githooks').split(path.sep).join('/')}\n${include}`);
  const removed = removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths });
  assert.deepEqual([removed.ok, removed.restored, own()], [true, at('theirs'), '']);
});

// The same review, finding 11: core.hooksPath was written before the kit's record of the folder it replaces, and a record git refused was not
// seen, so a run that stopped between the two left the operator's folder named nowhere. The record goes first, and what git refuses leaves
// both as they were (ADR-0112, amended).
test('an install git stops halfway leaves the operator\'s hooks folder running, and says so', () => {
  requireGit("git's own refusal of a write");
  for (const key of ['fetchproof.previousHooksPath', 'core.hooksPath']) {
    const { dir, env } = machine();
    const gitPaths = { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
    writeText(gitPaths.env.GIT_CONFIG_GLOBAL, '[core]\n\thooksPath = /opt/myhooks\n');
    const { execFileSync } = childProcess;
    childProcess.execFileSync = (exe, args, options) => {
      if (args.includes('--global') && args.at(-2) === key) throw Object.assign(new Error('refused'), { status: 4, stderr: 'error: could not write config file' });
      return execFileSync(exe, args, options);
    };
    syncBuiltinESMExports();
    let result;
    try { result = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }); } finally { childProcess.execFileSync = execFileSync; syncBuiltinESMExports(); }
    assert.deepEqual([result.ok, result.reason], [false, 'git config --global failed: error: could not write config file'], key);
    assert.deepEqual([hooksPath('global', gitPaths), previousHooksPath(gitPaths), fs.existsSync(env.FETCHPROOF_INSTALL_STATE)], ['/opt/myhooks', null, false], key);
  }
});

test('malformed install records produce a named deploy warning and valid CLI JSON', () => {
  const root = makePassingProject();
  const { dir, env } = machine({});
  const gitEnv = { ...env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeText(gitEnv.GIT_CONFIG_GLOBAL, `[core]\n hooksPath = ${JSON.stringify(path.join(KIT_ROOT, 'githooks').replace(/\\/g, '/'))}\n`);
  for (const record of [{ kitHome: 42 }, { kitHome: {} }, { kitHome: true }, { kitHome: ['/x'] }, { kitHome: '' }, [], 'str']) {
    writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify(record));
    const report = runDoctor(root, { env: gitEnv, gitPaths: { env: gitEnv }, probe: READY, record: false });
    const warning = find(report.findings, 'deploy');
    assert.equal(warning.severity, 'warn');
    assert.ok(warning.detail.includes(env.FETCHPROOF_INSTALL_STATE));
    assert.match(warning.detail, /not readable/);
  }
  writeText(env.FETCHPROOF_INSTALL_STATE, '{"kitHome":42}');
  const result = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'doctor.mjs'), '--json'], {
    cwd: root, env: gitEnv, encoding: 'utf8', windowsHide: true,
  });
  assert.doesNotMatch(result.stderr, /ERR_INVALID_ARG_TYPE|TypeError/);
  const report = JSON.parse(result.stdout);
  assert.ok(report.findings.some((finding) => finding.name === 'deploy' && finding.severity === 'warn'));
});

// A no-hit result describes inspected files. Reaching the count at the final file is
// different from returning at that count while another path remains uninspected.
test('secret cap: coverage distinguishes a complete boundary from an uninspected path', () => {
  const complete = tempDir('fp-secret-cap-complete-');
  writeText(path.join(complete, 'one.txt'), 'ordinary fixture text\n');
  writeText(path.join(complete, 'two.txt'), 'another ordinary fixture\n');
  const all = scanForSecrets(complete, { maxFiles: 2 });
  assert.equal(all.scanned, 2);
  assert.deepEqual(all.hits, []);
  assert.doesNotMatch(all.coverage, /incomplete|stopped at/i,
    'reaching the limit on the final file must not invent an omitted path');

  const capped = tempDir('fp-secret-cap-extra-');
  for (const name of ['one.txt', 'two.txt', 'three.txt']) writeText(path.join(capped, name), 'ordinary fixture text\n');
  const part = scanForSecrets(capped, { maxFiles: 2 });
  assert.equal(part.scanned, 2);
  assert.deepEqual(part.hits, []);
  assert.match(part.coverage, /incomplete/i, 'a bounded no-hit scan must identify omitted coverage');
  assert.match(part.coverage, /stopped at.*2.*file cap/i);
  assert.equal(all.capped, false);
  assert.equal(part.capped, true);
});

// Every candidate file has the same content, so these default-cap fixtures require no
// filesystem enumeration order. They exercise runDoctor's real scanner and finding path.
test('secret cap: doctor warns when its clean scan stops at the default file cap', () => {
  const dir = tempDir('fp-secret-cap-doctor-clean-');
  for (let i = 0; i < 2001; i += 1) writeText(path.join(dir, `entry-${i}.txt`), 'ordinary fixture text\n');
  const { env } = machine({ config: { role: 'collector' } });
  const report = runDoctor(dir, { env, probe: READY, record: false });
  const scan = find(report.findings, 'secret-scan');
  assert.equal(scan?.severity, 'warn', 'a capped no-hit scan must not report PASS');
  assert.match(scan.detail, /incomplete/i);
  assert.match(scan.detail, /stopped at.*2000.*file cap/i);
  assert.doesNotMatch(scan.detail, /no secrets|repository.*clear|whole.*clear/i);
});

test('secret cap: doctor retains critical hits alongside incomplete coverage', () => {
  const dir = tempDir('fp-secret-cap-doctor-hit-');
  const sentinel = `fc-${'Z'.repeat(24)}`; // synthetic pattern fixture, never a credential
  for (let i = 0; i < 2001; i += 1) writeText(path.join(dir, `entry-${i}.txt`), `${sentinel}\n`);
  const { env } = machine({ config: { role: 'collector' } });
  const report = runDoctor(dir, { env, probe: READY, record: false });
  const hits = report.findings.filter((finding) => finding.name === 'secret');
  assert.equal(hits.length, 2000, 'the default cap remains 2000 inspected text files');
  assert.ok(hits.every((hit) => hit.severity === 'critical'), 'incomplete coverage must not weaken actual hits');
  assert.ok(hits.every((hit) => /firecrawl-key/.test(hit.detail)));
  const scan = find(report.findings, 'secret-scan');
  assert.equal(scan?.severity, 'warn', 'incomplete coverage must remain visible when a hit was found');
  assert.match(scan.detail, /incomplete/i);
  assert.equal(report.ok, false, 'actual detected keys still block doctor readiness');
  assert.equal(report.blocking.filter((finding) => finding.name === 'secret').length, 2000);
});

// The review from six points of view, 2026-12-24, F-19, in doctor's own scan: it named the first line of a pattern in a file and
// no other, so an example key that stays in a file hid the operator's own further down, on every run.
const RULE_6 = 'the key never belongs in this repository (Rule 6)';
test('the secret scan names every line of a pattern in a file, in one finding', () => {
  const dir = makeProject();
  const { env } = machine();
  const key = `AKIA${'Q'.repeat(16)}`;
  for (const [body, where] of [[`one\n${key}\n`, '2 matches'], [`${key}\n\n${key} ${key}\n`, '1, 3 match'], [`${key}\n`.repeat(12), '1, 2, 3, 4, 5, 6, 7, 8, 9, 10 (12 lines in all) match']]) {
    writeText(path.join(dir, 'notes.md'), body);
    const report = runDoctor(dir, { env, probe: READY, record: false });
    assert.deepEqual(report.findings.filter((x) => x.name === 'secret').map((x) => [x.severity, x.detail]), [['critical', `notes.md:${where} aws-access-key-id - ${RULE_6}`]]);
  }
});

// The same: what the kit drafts from a page that prints an example key was critical, "a committed key is a leaked key", in a corpus
// whose package passes. It is the package's warning, by the package's own judgment, in each project of the repository by that
// project's captures (ADR-0030). A key this machine holds, and what no captured page prints, stay critical: the address a page was
// asked for at, which may carry the operator's own token, among them.
test('doctor says a page\'s text in the files the kit writes as the package says it, and any other key stays critical', () => {
  const { root, key } = printsAKey({ at: `https://keys.example/access?token=${'e5f6a7b8'.repeat(3)}` });
  const nested = 'docs/decisions/2026-12-25-keys/';
  fs.cpSync(path.join(root, 'research'), path.join(root, nested, 'research'), { recursive: true });
  const { env } = machine();
  const secrets = (over = {}) => {
    const report = runDoctor(root, { env: { ...env, FIRECRAWL_API_KEY: '', ...over }, probe: READY, record: false });
    const found = report.findings.filter((x) => x.name === 'secret');
    assert.deepEqual(report.blocking.filter((x) => x.name === 'secret'), found.filter((x) => x.severity === 'critical'));
    assert.equal(find(report.findings, 'secret-scan'), undefined, 'a scan that found text of a key\'s shape says "no match"');
    return found.map((x) => [x.severity, x.detail, x.fix]).sort();
  };
  const fix = 'read that text before it goes to anybody else: a page may print such a string as an example, or have one in its address. research/raw/ is never edited, so if it is a credential in use, revoke it where it was issued';
  const warned = (project, file, line, pattern) => ['warn', `${project}research/${file}:${line} matches the ${pattern} credential pattern, in text ${project}research/raw/ holds`, fix];
  const critical = (where) => ['critical', `${where} - ${RULE_6}`, 'move it to the CLI config or the environment, then rotate it: a committed key is a leaked key'];
  const rows = [['EVIDENCE.md', 14], ['SOURCES.md', 8]];
  const printed = (project) => rows.flatMap(([file, line]) => ['aws-access-key-id', 'bearer-in-url'].map((pattern) => warned(project, file, line, pattern)));
  const asked = (project) => rows.map(([file, line]) => critical(`${project}research/${file}:${line} matches bearer-in-url`));
  assert.deepEqual(secrets(), [nested, ''].flatMap((project) => [...printed(project), ...asked(project)]).sort());

  // Beside it a key no other file holds, and three that stand only in what is no captured page of this project: the machine's own
  // log, a link to a file elsewhere, and the other project's capture. And the page's key in a person's file.
  const keys = (over) => secrets(over).filter(([severity, detail]) => severity === 'critical' && detail.includes('aws-access-key-id'));
  const capture = (text) => `---\nurl: https://keys.example/other\n---\n\n${text}\n`;
  const away = path.join(tempDir('fp-linked-'), 'notes.md');
  const own = ['Z', 0, 1, 2].map((c) => `AKIA${String(c).repeat(16)}`);
  [path.join(root, PATHS.usage), away, path.join(root, nested, PATHS.raw, 'other.md')].forEach((file, i) => fs.writeFileSync(file, capture(own[i + 1])));
  fs.symlinkSync(away, path.join(root, PATHS.raw, 'linked.md'), 'junction');
  fs.appendFileSync(path.join(root, PATHS.evidence), `\n${own.join('\n')}\n`);
  writeText(path.join(root, 'research', 'notes.md'), `${key}\n`);
  assert.deepEqual(keys(), [critical('research/EVIDENCE.md:16, 17, 18, 19 match aws-access-key-id'), critical('research/notes.md:1 matches aws-access-key-id')]);
  // Held by this machine, the page's key is the operator's own wherever a capture prints it.
  assert.deepEqual(keys({ FIRECRAWL_API_KEY: key }), [critical(`${nested}research/EVIDENCE.md:14 matches aws-access-key-id`), critical(`${nested}research/SOURCES.md:8 matches aws-access-key-id`),
    critical('research/EVIDENCE.md:14, 16, 17, 18, 19 match aws-access-key-id'), critical('research/SOURCES.md:8 matches aws-access-key-id'), critical('research/notes.md:1 matches aws-access-key-id')].sort());
});

// Found 2026-10-02 (break-test pass 3, a fake CLI reporting v2.0.0): doctor printed
// `pass firecrawl-cli 2.0.0` while research.mjs refused that CLI before spending - the
// health check and the run disagreed about the one dependency outside the repository.
test('doctor judges the CLI version the way the run does: an unsupported major fails, a newer minor passes and says so', () => {
  const { env } = machine({ config: { role: 'collector' } });
  const unsupported = find(machineHealth({ env, probe: () => ({ installed: true, authenticated: true, version: '2.0.0', credits: 940 }) }), 'firecrawl-cli');
  assert.equal(unsupported.severity, 'fail', JSON.stringify(unsupported));
  assert.match(unsupported.detail, /major 2/);
  assert.match(unsupported.fix, /1\.x|http-keyless/);
  const newer = find(machineHealth({ env, probe: () => ({ installed: true, authenticated: true, version: '1.99.0', credits: 940 }) }), 'firecrawl-cli');
  assert.equal(newer.severity, 'pass', JSON.stringify(newer));
  assert.match(newer.detail, /tested against/);
  const builder = find(machineHealth({ env: { ...machine({ config: { role: 'builder' } }).env }, probe: () => ({ installed: true, authenticated: true, version: '2.0.0', credits: 940 }) }), 'firecrawl-cli');
  assert.equal(builder.severity, 'info', 'a builder does not collect, so an unsupported CLI there is information');
});

test('a healthy collector reports its credential state as a pass', () => {
  const { env } = machine({ config: { role: 'collector' } });
  const findings = machineHealth({ env, probe: READY });
  assert.equal(find(findings, 'firecrawl-cli').severity, 'pass');
  assert.equal(find(findings, 'firecrawl-auth').severity, 'pass');
  assert.match(find(findings, 'firecrawl-auth').detail, /940 credits/);
});

test('a collector without a key is a FAIL - a collector that cannot collect is broken', () => {
  const { env } = machine({ config: { role: 'collector' } });
  const findings = machineHealth({ env, probe: KEYLESS });
  assert.equal(find(findings, 'firecrawl-auth').severity, 'fail');
  assert.match(find(findings, 'firecrawl-auth').fix, /firecrawl login/);
  // Found 2026-09-29 walking a newcomer's first run: the only fix named was `firecrawl login`,
  // though a no-account route exists and install.mjs itself offers it. The fix names both,
  // and the keyless one as the setting that makes this check pass (ADR-0095), not a per-run flag.
  assert.match(find(findings, 'firecrawl-auth').fix, /"transport": "http-keyless"/);
  assert.match(find(findings, 'firecrawl-auth').fix, /fetchproof\.config\.json/);
});

// Found 2026-09-27: without the CLI, doctor said "install the Firecrawl CLI" and nothing said how
// - not doctor, not the README - and the package name is the trap the collector workflow once
// fell into (an npm package named `firecrawl` installs no `firecrawl` binary). The exact
// command is the one the workflows use.
test('a collector without the Firecrawl CLI is told the exact install command', () => {
  const { env } = machine({ config: { role: 'collector' } });
  const cli = find(machineHealth({ env, probe: ABSENT }), 'firecrawl-cli');
  assert.equal(cli.severity, 'fail');
  assert.match(cli.fix, new RegExp(`npm install -g firecrawl-cli@${TESTED_CLI_VERSION.replace(/\./g, '\\.')}`), cli.fix);
  assert.match(cli.fix, /http-keyless/, 'the keyless route must still be offered');
});

test('on a BUILDER the same state is informational - a gate that is always red is one nobody reads', () => {
  const { env } = machine({ config: { role: 'builder' } });
  const findings = machineHealth({ env, probe: ABSENT });
  assert.equal(find(findings, 'firecrawl-cli').severity, 'pass');
  assert.match(find(findings, 'firecrawl-cli').detail, /expected on a builder/);
  assert.match(find(findings, 'machine-role').detail, /must NOT collect/);
});

// The phase-2 review of the docs, round 4, 2026-12-24, finding 17: SerpAPI or SearXNG chosen by name, with no key or address, was `pass`,
// and every run with it was then refused. Information, not a fail: a builder machine, which does not collect, stays READY.
test('a search provider chosen by name that cannot run is no pass, and its line says what is missing', () => {
  const unset = { FETCHPROOF_SEARCH_TRANSPORT: '', SERPAPI_API_KEY: '', SEARXNG_URL: '' };
  for (const role of ['collector', 'builder']) {
    for (const [provider, variable, value] of [['serpapi', 'SERPAPI_API_KEY', 'fp-fake-search-key'], ['searxng', 'SEARXNG_URL', 'https://searx.example.com']]) {
      const { env } = machine({ config: { role, searchTransport: provider } });
      const lacking = machineHealth({ env: { ...env, ...unset }, probe: READY });
      const line = find(lacking, 'search-transport');
      assert.equal(line.severity, 'info', `${provider} on a ${role}: ${line.detail}`);
      assert.ok(line.detail.startsWith(`${provider} was selected by machine config, but no `) && line.detail.includes(`Set ${variable}`), line.detail);
      assert.match(line.detail, / Until then research\.mjs and decompose\.mjs refuse to run with it, before anything is spent\.$/);
      assert.deepEqual(lacking.filter((f) => ['fail', 'critical'].includes(f.severity)).map((f) => f.name), [], `${provider} on a ${role}`);
      const set = find(machineHealth({ env: { ...env, ...unset, [variable]: value }, probe: READY }), 'search-transport');
      assert.deepEqual([set.severity, set.detail], ['pass', `${provider} (machine config)`]);
    }
  }
});

// Round 5 of that review, 2026-12-24, finding 12: two such states still passed - the Firecrawl CLI named for the searches where it is
// absent or logged out, and an instance whose address is no web address - and beside a keyless fetch the CLI's own lines said that
// "this collector does not need it". A CLI whose status check was stopped is not known to be logged out. A plan of pages alone is
// collected in both states, so the line speaks of a plan that has queries.
test('searches set to a Firecrawl CLI that cannot search are no pass, and no line says the CLI is not needed', () => {
  const unset = { FETCHPROOF_TRANSPORT: '', FETCHPROOF_SEARCH_TRANSPORT: '', SERPAPI_API_KEY: '', SEARXNG_URL: '' };
  const refusing = / Until then decompose\.mjs, and research\.mjs with a plan that has queries, refuse to run with it, before anything is spent\.$/;
  const STOPPED = () => ({ installed: true, authenticated: false, stopped: true, error: 'no answer', version: '1.4.0', credits: null });
  const health = (config, probe) => {
    const all = machineHealth({ env: { ...machine({ config }).env, ...unset }, probe });
    assert.deepEqual(all.filter((f) => ['fail', 'critical'].includes(f.severity)).map((f) => f.name), [], JSON.stringify(config));
    return { line: find(all, 'search-transport'), cli: all.filter((f) => ['firecrawl-cli', 'firecrawl-auth'].includes(f.name)) };
  };
  for (const role of ['collector', 'builder']) {
    const pinned = { role, transport: 'http-keyless', searchTransport: 'firecrawl-cli' };
    for (const [probe, missing] of [[ABSENT, /the Firecrawl CLI is not on PATH\. Install it with npm install -g firecrawl-cli@/], [KEYLESS, /the Firecrawl CLI does not say that it is logged in\b.*firecrawl login/]]) {
      const { line, cli } = health(pinned, probe);
      assert.equal(line.severity, 'info', `${role}: ${line.detail}`);
      assert.ok(line.detail.startsWith('firecrawl-cli was selected by machine config, but ') && missing.test(line.detail) && refusing.test(line.detail), line.detail);
      if (role === 'collector') assert.match(cli.at(-1).detail, /http-keyless was chosen to fetch, but searches are set to firecrawl-cli$/);
      assert.equal(cli.at(-1).severity, role === 'collector' ? 'info' : 'pass', cli.at(-1).detail);
      for (const f of cli) assert.doesNotMatch(f.detail, /does not need it/, role);
    }
    assert.equal(health(pinned, READY).line.severity, 'pass', role);
    // One that did not answer is unknown, and nothing is spent on an unknown state (Fable's review, 2026-12-24, F-129).
    const unknown = health(pinned, STOPPED).line;
    assert.equal(unknown.severity, 'info', `${role}: ${unknown.detail}`);
    assert.match(unknown.detail, refusing);
    const typed = health({ role, transport: 'http-keyless', searchTransport: 'searxng', searxngUrl: 'localhost:8080' }, ABSENT);
    assert.equal(typed.line.severity, 'info', typed.line.detail);
    assert.match(typed.line.detail, /^searxng was selected by machine config, but SEARXNG_URL\/searxngUrl must be an http\(s\) URL; got "localhost:8080"\./);
    assert.match(typed.line.detail, refusing);
  }
  // Neither side is on it: said, as ADR-0095 has it.
  assert.match(health({ role: 'collector', transport: 'http-keyless' }, ABSENT).cli[0].detail, /this collector does not need it$/);
});

test('the role and its consequence are reported on every run', () => {
  const { env } = machine({ config: { role: 'collector' } });
  assert.match(find(machineHealth({ env, probe: READY }), 'machine-role').detail, /collector - this machine may collect/);
});

test('an unreadable machine config is a blocking CRITICAL that names the resolved posture', () => {
  const { env, configFile } = machine({});
  writeText(configFile, '{"serpapiKey": unquoted0123');
  const findings = machineHealth({ env, probe: READY });
  const finding = find(findings, 'machine-config');
  assert.equal(finding.severity, 'critical');
  assert.match(finding.detail, /does not parse \(at line 1, column 16\)/);
  assert.match(finding.detail, /fail-CLOSED/);
  // None of the file's text: JSON.parse's words quoted the start of the key (Fable's review, 2026-12-24, F-80). And no fix that
  // loses it, or that a shell reads as two commands (F-16, F-30).
  assert.ok(findings.every((f) => !`${f.detail} ${f.fix ?? ''}`.includes('unq')), JSON.stringify(findings));
  assert.equal(finding.fix, `repair ${configFile}`);
  assert.doesNotMatch(find(findings, 'machine-role').fix, /[|]|--role/);
});

// #310: JSON that parses to a non-object is unreadable, and doctor does not say it does not parse.
test('a config that is JSON but not an object is CRITICAL, worded as what it is', () => {
  const { env, configFile } = machine({});
  writeText(configFile, '[1,2]');
  const finding = find(machineHealth({ env, probe: READY }), 'machine-config');
  assert.equal(finding.severity, 'critical');
  assert.ok(finding.detail.startsWith(`${configFile} exists and is a JSON array, not an object.`), finding.detail);
  assert.doesNotMatch(finding.detail, /does not parse/);
  assert.match(finding.detail, /fail-CLOSED, role unknown/);
});

test('a held config names the broken file and distinguishes its snapshot from fallback', () => {
  for (const failOpen of [false, true]) {
    const { env, configFile } = machine({ config: { failOpen, role: 'builder' } });
    machineHealth({ env, probe: READY }); // Save the last readable config.
    writeText(configFile, '{broken');
    const finding = find(machineHealth({ env, probe: READY }), 'machine-config');
    assert.equal(finding.severity, 'critical');
    assert.ok(finding.detail.startsWith(`${configFile} exists and does not parse`));
    assert.ok(finding.detail.includes(`${configFile}.last-good`));
    assert.match(finding.detail, /held from/);
    assert.match(finding.detail, failOpen ? /fail-open/ : /fail-CLOSED/);
    assert.match(finding.detail, /builder/);
    assert.doesNotMatch(finding.detail, /nothing to hold|no last-good snapshot/);
  }
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 4, a regression of round 3's not-seen read: a
// config the filesystem would not show - behind a folder this user may not search, a link node cannot follow, a share
// that cannot be reached - read "<file> exists and cannot be looked at", and the fix "repair or delete the config file"
// ended nothing; through a shell that follows the link, the delete took the operator's settings. Such a config is not
// known to be there: doctor says so, and names what stands in the way and FETCHPROOF_CONFIG (ADR-0234, amended
// 2026-11-26). access(2)'s refusal is stood in for, as in machine.test.mjs.
test('a config the filesystem will not show is not said to exist, and its fix deletes nothing', () => {
  const { env, configFile } = machine({ config: { failOpen: true, role: 'builder' } });
  const realAccess = fs.accessSync;
  fs.accessSync = function refused(p, ...rest) {
    if (path.resolve(String(p)) === path.resolve(configFile)) throw Object.assign(new Error(`EACCES: refused, access '${p}'`), { code: 'EACCES' });
    return realAccess.call(this, p, ...rest);
  };
  let findings;
  let policy;
  try {
    findings = machineHealth({ env, probe: READY });
    policy = collectionPolicy(env);
  } finally {
    fs.accessSync = realAccess;
  }
  const finding = find(findings, 'machine-config');
  assert.equal(finding.severity, 'critical');
  assert.ok(finding.detail.startsWith(`${configFile} cannot be looked at (EACCES)`), finding.detail);
  assert.ok(!finding.detail.includes('exists') && finding.detail.includes('whether a config is there is not known'), finding.detail);
  assert.ok(!/delete|repair/.test(finding.fix) && finding.fix.includes('FETCHPROOF_CONFIG') && finding.fix.includes('searchable by this user'), finding.fix);
  assert.ok(policy.reason.includes('no last-good snapshot beside it can be read') && !policy.remedy.includes('repair the config'), `${policy.reason} / ${policy.remedy}`);
  assert.ok(policy.remedy.includes('FETCHPROOF_CONFIG'), policy.remedy);
});

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 10: a config this user may not read - a deny
// ACE, its owner or mode, another program holding it (EBUSY, the commonest on Windows) - was read as the empty text, and
// doctor said it "exists and does not parse (Unexpected end of JSON input)", with the fix "repair or delete the config
// file": the delete took settings nobody had seen and left the defaults, fail-open. A folder at the config's name read the
// same. Each is said as what it is, its fix deletes nothing, and the posture stays fail-closed (ADR-0234, amended
// 2026-11-27; the reports stay reports, ADR-0252). The refused reading is stood in for, as the tests above stand in theirs.
test('a config this user may not read, or a folder at its name, is not said to not parse, and its fix deletes nothing', () => {
  for (const code of ['EPERM', 'EBUSY']) {
    const { env, configFile } = machine({ config: { failOpen: true, role: 'builder' } });
    const real = fs.readFileSync;
    fs.readFileSync = function refused(p, ...rest) {
      if (path.resolve(String(p)) === path.resolve(configFile)) throw Object.assign(new Error(`${code}: refused, open '${p}'`), { code });
      return real.call(this, p, ...rest);
    };
    let findings;
    let policy;
    let exit;
    try {
      findings = machineHealth({ env, probe: READY });
      policy = collectionPolicy(env);
      exit = posture(env).exitCode;
    } finally {
      fs.readFileSync = real;
    }
    const finding = find(findings, 'machine-config');
    assert.equal(finding.severity, 'critical');
    assert.ok(finding.detail.startsWith(`${configFile} cannot be read (${code})`), finding.detail);
    assert.ok(!/does not parse|exists/.test(finding.detail), finding.detail);
    assert.ok(!/delete|repair/.test(finding.fix) && finding.fix.includes('readable by this user'), finding.fix);
    assert.equal(exit, 2, `${code}: a config this user may not read is no fail-open default`);
    assert.ok(!policy.remedy.includes('repair the config') && policy.reason.includes(`cannot be read (${code})`), `${policy.reason} / ${policy.remedy}`);
  }
  const { env, configFile } = machine({});
  fs.rmSync(configFile);
  fs.mkdirSync(configFile);
  const finding = find(machineHealth({ env, probe: READY }), 'machine-config');
  assert.ok(finding.detail.startsWith(`${configFile} is a directory, where the config file should be.`), finding.detail);
  assert.ok(!/delete|repair|does not parse/.test(`${finding.detail} ${finding.fix}`), `${finding.detail} / ${finding.fix}`);
  assert.equal(posture(env).exitCode, 2, 'a folder where the config should be is no fail-open default');
});

// The same finding, its neighbours: a name the look sees and the read finds no file at - on Windows a link to nothing,
// which access answers for itself - and one whose look meets a loop of links were configs that "exist and do not
// parse"; the fix's first draft read the first as absent, the fail-open default, where the hook reads it as unreadable
// (hook.test.mjs, the posture-not-mirrored pin). Each is unreadable, said as what it is, and its fix deletes nothing
// (ADR-0234, amended 2026-11-27). Stood in for, as the test above stands in its refusals.
test('a config name the read finds no file at, or a loop at, is unreadable, not absent, and not said to not parse', () => {
  for (const [call, code, said] of [['readFileSync', 'ENOENT', 'cannot be read (ENOENT)'], ['statSync', 'ELOOP', 'cannot be looked at (ELOOP)']]) {
    const { env, configFile } = machine({ config: { failOpen: true, role: 'builder' } });
    const real = fs[call];
    fs[call] = function stoodIn(p, ...rest) {
      if (path.resolve(String(p)) === path.resolve(configFile)) throw Object.assign(new Error(`${code}: stood in, '${p}'`), { code });
      return real.call(this, p, ...rest);
    };
    let finding;
    let exit;
    try {
      finding = find(machineHealth({ env, probe: READY }), 'machine-config');
      exit = posture(env).exitCode;
    } finally {
      fs[call] = real;
    }
    assert.equal(exit, 2, `${code}: a config name the read finds nothing readable at is no fail-open default`);
    assert.ok(finding.detail.startsWith(`${configFile} ${said}:`), finding.detail);
    assert.ok(!/does not parse|exists/.test(finding.detail) && finding.detail.includes('a link that names nothing this user can reach'), finding.detail);
    assert.ok(!/delete|repair/.test(finding.fix) && finding.fix.includes('point the link at the config file'), finding.fix);
  }
});

test('a retired config key and a retired env var are both reported', () => {
  const { env, configFile } = machine({});
  writeText(configFile, JSON.stringify({ claudeGate: 'hard-block' }));
  const findings = machineHealth({ env: { ...env, CLAUDE_SETTINGS_PATH: '/old.json' }, probe: READY });
  assert.match(find(findings, 'config-retired-key').detail, /claudeGate/);
  assert.match(find(findings, 'env-retired').detail, /NOT honoured/);
});

// ADR-0121: an ill-typed posture key resolves to the restrictive state, and doctor names the
// key and the state it resolved to, so the operator who typed it learns what their typo did.
test('an ill-typed posture key is named by doctor, with the state it resolved to', () => {
  const { env, configFile } = machine({});
  writeText(configFile, JSON.stringify({ failOpen: 'false', evidencePolicy: 'STRICT' }));
  const findings = machineHealth({ env, probe: READY });
  const named = findings.filter((f) => f.name === 'config-ill-typed');
  assert.equal(named.length, 2, JSON.stringify(findings.map((f) => f.name)));
  assert.match(named[0].detail, /"failOpen".*fail-closed/);
  assert.match(named[1].detail, /"evidencePolicy".*strict/);
  assert.match(find(findings, 'machine-config').detail, /fail-closed/, 'the posture line reports the resolved posture');
});

// #310: the same finding for every key read with a type test, worded for what the key holds.
test('a non-posture key with the wrong type is named by doctor, with what it should hold', () => {
  const { env, configFile } = machine({});
  writeText(configFile, JSON.stringify({ skillRoots: '/one/path', transport: ['http-keyless'] }));
  const named = machineHealth({ env, probe: READY }).filter((f) => f.name === 'config-ill-typed');
  assert.equal(named.length, 2, JSON.stringify(named));
  const about = (key) => named.find((f) => f.detail.startsWith(`"${key}"`))?.detail ?? '';
  assert.match(about('skillRoots'), /"skillRoots" is present and not a list of paths/);
  assert.match(about('transport'), /"transport" is present and not a string \(one of firecrawl-cli, http-keyless, browser\)/);
  assert.match(about('transport'), /default/);
  assert.ok(named.every((f) => f.fix.includes(configFile)));
});

// The review from six points of view (2026-12-24), F-7: `failopen` and three more misspelled keys left a machine its operator had made
// strict on the defaults, and doctor said READY (ADR-0180, amended). Every key the defaults hold and a retired one is known, whatever
// the kit saves; a name that starts with no letter is a note.
test('doctor names each config key the kit does not read, with the nearest one it does', () => {
  const { env, configFile } = machine({});
  const named = (config) => {
    writeText(configFile, JSON.stringify(config));
    return machineHealth({ env, probe: READY }).filter((f) => f.name === 'config-unknown-key');
  };
  const says = (key, near) => `${key} is not a key the kit reads, so what it says is not used${near ? ` - ${near} is one` : ''}`;
  const findings = named({ failopen: false, evidence_policy: 'strict', maxAge: 7, trasnport: 'browser', theme: 'dark', 'editGate.mode': 'off',
    editGate: { Mode: 'hard-block', aprove: true } });
  assert.deepEqual(findings.map((f) => f.detail), [says('"failopen"', '"failOpen"'), says('"evidence_policy"', '"evidencePolicy"'), says('"maxAge"', '"maxAgeDays"'),
    says('"trasnport"', '"transport"'), says('"theme"', ''), says('"editGate.mode"', '"mode" in "editGate"'),
    says('"Mode" in "editGate"', '"mode" in "editGate"'), says('"aprove" in "editGate"', '"approve" in "editGate"')]);
  assert.ok(findings.every((f) => f.severity === 'warn' && f.fix.includes(configFile)), 'a misspelled key fails nothing, and its fix names the file');
  assert.deepEqual(named({ ...DEFAULTS, claudeGate: 'ask', '//': 'x', _note: 'x', $schema: 'x' }), []);
  // What install-hooks and the panel save is known too.
  saveConfig({ role: 'builder', failOpen: true, serpapiKey: 'x', editGate: { mode: 'ask', approve: false } }, env);
  assert.deepEqual(named(readJson(configFile)), []);
});

// #367: a relative FETCHPROOF_CONFIG names a different file from every folder, and git runs
// the commit hook from the repository top level - doctor prints the file it read and warns.
test('doctor names the absolute config file and warns about a relative FETCHPROOF_CONFIG', () => {
  const cwd = tempDir('fp-doctor-relative-config-');
  writeText(path.join(cwd, 'fp.json'), '{"role":"builder"}');
  const probe = `import('${new URL('../lib/doctor.mjs', import.meta.url).href}').then((d) => {
    const findings = d.machineHealth({ env: { ...process.env, FETCHPROOF_CONFIG: 'fp.json' }, probe: () => ({ installed: true, authenticated: true, version: '1.4.0', credits: 1 }) });
    process.stdout.write(JSON.stringify(findings.filter((f) => f.name === 'machine-config' || f.name === 'machine-role')));
  });`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
  });
  assert.equal(run.status, 0, run.stderr);
  const findings = JSON.parse(run.stdout);
  const config = findings.filter((f) => f.name === 'machine-config');
  assert.equal(config[0].severity, 'pass');
  assert.ok(config[0].detail.includes(fs.realpathSync(path.join(cwd, 'fp.json'))) || config[0].detail.includes(path.join(cwd, 'fp.json')),
    `the line names the resolved file: ${config[0].detail}`);
  const warning = config.find((f) => f.severity === 'warn');
  assert.ok(warning, `no warning for a relative FETCHPROOF_CONFIG: ${run.stdout}`);
  assert.match(warning.detail, /FETCHPROOF_CONFIG="fp\.json" is relative/);
  assert.match(warning.fix, /absolute path/);
  assert.match(findings.find((f) => f.name === 'machine-role').detail, /builder/);

  const { env } = machine({});
  assert.equal(machineHealth({ env, probe: READY }).filter((f) => f.name === 'machine-config').length, 1,
    'an absolute path is warned about nothing');
});

// #290: the one posture value read from the environment gets ADR-0121's rule - a value the
// transports cannot read resolves to the refusal, and doctor says which value and to what.
test('an unreadable FETCHPROOF_ALLOW_INTERNAL_REDIRECTS is named by doctor, with the refusal it resolved to', () => {
  const { env } = machine({});
  const ill = (value) => machineHealth({ env: { ...env, ...(value === undefined ? {} : { FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: value }) }, probe: READY })
    .filter((f) => f.name === 'config-ill-typed');
  const named = ill('yes');
  assert.equal(named.length, 1, JSON.stringify(named));
  assert.match(named[0].detail, /FETCHPROOF_ALLOW_INTERNAL_REDIRECTS="yes" is not a value the kit reads \(1 or 0\) - resolved to 0 \(refuse\)/);
  for (const value of ['1', '0', undefined]) assert.deepEqual(ill(value), [], `${value} is a value the kit reads`);
});

test('doctor reports the gate, the chain, the shape and the verdict from ONE snapshot', () => {
  const dir = makePassingProject();
  const { env } = machine({});
  const report = runDoctor(dir, { env, probe: READY, record: false });

  assert.equal(find(report.findings, 'project-gated').severity, 'pass');
  assert.equal(find(report.findings, 'preflight').severity, 'pass');
  assert.match(find(report.findings, 'ledger-chain').detail, /chain verifies/);
  assert.equal(find(report.findings, 'overrides').detail, 'none recorded');
});

// Found 2026-10-02 (break-test pass 3, F7b): a line appended to the DEPLOYED lib/core.mjs,
// then `node ~/.agents/fetchproof/bin/doctor.mjs` - the copy an agent runs - printed
// `pass deploy ... matches this tree`. It did: a tree compared with itself always matches.
// The deploy check measures the deployment against the tree doctor runs from, so run from
// the deployment it measures nothing, and said it had.
test('doctor run from the deployed kit itself says the deploy was not measured, never that it matches', () => {
  const dir = makePassingProject();
  const { env } = machine({});
  writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT, at: '2026-10-02T00:00:00.000Z' }));
  const self = find(runDoctor(dir, { env, probe: READY, record: false }).findings, 'deploy');
  assert.equal(self.severity, 'info', JSON.stringify(self));
  assert.match(self.detail, /running from the deployed kit itself/);
  assert.doesNotMatch(self.detail, /matches this tree/);
  assert.match(self.detail, /bin[\\/]doctor\.mjs/, 'it names the command that does measure');

  const elsewhere = tempDir('fetchproof-deployed-elsewhere-');
  writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: elsewhere, at: '2026-10-02T00:00:00.000Z' }));
  const other = find(runDoctor(dir, { env, probe: READY, record: false }).findings, 'deploy');
  assert.doesNotMatch(other.detail, /running from the deployed kit itself/, 'a deployment elsewhere is measured as before');
});

test('a failing verdict and a broken chain are both blockers, each named', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  corrupt(dir, PATHS.ledger, (text) => text.replace('"seq":1', '"seq":5'));

  const { env } = machine({});
  const report = runDoctor(dir, { env, probe: READY, record: false });
  assert.equal(report.ok, false);
  assert.equal(find(report.findings, 'preflight').severity, 'fail');
  assert.equal(find(report.findings, 'ledger-chain').severity, 'fail');
});

test('on a collector, an unhanded corpus is information - not a pass that says it failed to arrive', () => {
  // Found 2026-09-26 in a live-collection log, on a freshly scaffolded collector project:
  //   pass  handoff-ledger-missing  research/raw/.fetches.jsonl is not in this checkout -
  //                                 the corpus arrived without its ledger
  // Nothing had arrived - nothing had been collected yet - and a PASS whose detail
  // describes a failure is a line a reader must argue with.
  const dir = makeProject();
  const collector = runDoctor(dir, { env: machine({ config: { role: 'collector' } }).env, probe: READY, record: false });
  const mine = find(collector.findings, 'handoff-ledger-missing');
  assert.ok(mine, 'the collector no longer reports the missing ledger at all');
  assert.equal(mine.severity, 'info');
  assert.ok(!/arrived/.test(mine.detail), `a collector is told its corpus "arrived": ${mine.detail}`);
  assert.match(mine.detail, /builder/, 'the collector is not told why the finding exists');

  const builder = runDoctor(dir, { env: machine({ config: { role: 'builder' } }).env, probe: READY, record: false });
  const theirs = find(builder.findings, 'handoff-ledger-missing');
  assert.equal(theirs.severity, 'fail', 'on a builder it is still a blocker');
  assert.match(theirs.detail, /arrived without its ledger/);
});

test('doctor counts each override by kind', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.overrides), [
    '2026-09-17T00:00:00.000Z\tGATE_OFF\tcommit gate',
    '2026-09-17T00:01:00.000Z\tGATE_OFF\tedit gate',
    '2026-09-17T00:02:00.000Z\tlocal-hooks-path\t.husky',
  ].join('\n'));

  const { env } = machine({});
  const finding = find(runDoctor(dir, { env, probe: READY, record: false }).findings, 'overrides');
  assert.match(finding.detail, /GATE_OFF x2/);
  assert.match(finding.detail, /local-hooks-path x1/);
});

// Independent audit 2026-11-04, FP-018 (E-4): doctor appended a `local-hooks-path` line for a
// repository-local core.hooksPath on every run - three runs, three lines - and preflight counted the
// lines as overrides. It records a value when the log's last such line names another, or there is none:
// a standing configuration once, and each change of it once (ADR-0236); the lines already there stay
// (ADR-0081). Run through `gateHealth`, the part of `runDoctor` that records, with `record` as doctor
// passes it. On the code before, three runs left three lines.
test('doctor records a repository-local core.hooksPath once, and again only when its value changes', () => {
  requireGit('a repository-local core.hooksPath');
  const dir = makePassingProject();
  const { dir: machineDir, env: machineEnv } = machine({});
  const env = { ...machineEnv, GIT_CONFIG_GLOBAL: path.join(machineDir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: dir, env }).status, 0);
  const setLocal = (value) => assert.equal(spawnSync('git', ['config', '--local', 'core.hooksPath', value], { cwd: dir, env }).status, 0);
  const run = () => gateHealth(dir, { env, gitPaths: { env, cwd: dir }, record: true });
  const recorded = () => (readText(resolve(dir, PATHS.overrides)) ?? '').split('\n').filter(Boolean)
    .map((line) => line.split(String.fromCharCode(9)).slice(1).join(' '));

  setLocal('.husky');
  for (let i = 0; i < 3; i += 1) {
    assert.ok(run().some((f) => f.name === 'gate-local-override'), 'the displacement is still warned about on every run');
  }
  assert.deepEqual(recorded(), ['local-hooks-path .husky'], 'three runs over one standing value');
  assert.equal(find(runDoctor(dir, { env, gitPaths: { env, cwd: dir }, probe: READY, record: false }).findings, 'overrides').detail,
    'local-hooks-path x1');

  setLocal('.lefthook');
  run();
  run();
  setLocal('.husky');
  run();
  assert.deepEqual(recorded(), ['local-hooks-path .husky', 'local-hooks-path .lefthook', 'local-hooks-path .husky'],
    'each change of the value is recorded once');
});

// Fable's review, 2026-12-24, F-88 and F-89: on a builder an empty folder had two blockers, for a corpus nobody had promised it, and a
// repository that sets its own hooks folder, as husky does, got a research/overrides.log of the kit's and the command that turns it off.
test('in a folder that is no project doctor names no blocker of a project\'s, writes no record and gives no command that changes git', () => {
  requireGit('a repository-local core.hooksPath');
  const { dir, env: machineEnv } = machine({ config: { role: 'builder' } });
  const env = { ...machineEnv, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const root = tempDir('fp-no-project-');
  for (const args of [fixtureInitArgs(), ['config', '--local', 'core.hooksPath', '.husky']]) {
    assert.equal(spawnSync('git', args, { cwd: root, env, windowsHide: true }).status, 0);
  }
  const ask = () => runDoctor(root, { env, gitPaths: { env, cwd: root }, probe: READY }).findings.filter((f) => /^(?:handoff|gate-local)/.test(f.name));
  assert.deepEqual(ask().map((f) => [f.severity, f.name, f.fix]), [['info', 'gate-local-override', undefined], ['info', 'handoff', undefined]]);
  assert.deepEqual(fs.readdirSync(root), ['.git'], 'doctor wrote into a folder that is no project');
  // A clone whose research/ did not travel has no gate marker, and the AGENTS.md new-project wrote: there it is all said.
  fs.copyFileSync(path.join(KIT_ROOT, 'template', 'AGENTS.md'), path.join(root, 'AGENTS.md'));
  const project = ask();
  assert.equal(find(project, 'gate-local-override').fix, 'git config --local --unset core.hooksPath');
  assert.equal(find(project, 'handoff-ledger-missing').severity, 'fail');
  assert.match(readText(resolve(root, PATHS.overrides)) ?? '', /local-hooks-path/);
  // One with an AGENTS.md of its own keeps it, and is known by the .gitignore new-project wrote: READY was said of such a clone with no
  // corpus (the phase-2 review of the install, 2026-12-25, finding 23). One of its own alone makes no project.
  fs.rmSync(path.join(root, 'research'), { recursive: true });
  writeText(path.join(root, 'AGENTS.md'), '# Rules of ours\n');
  writeText(path.join(root, '.gitignore'), 'node_modules/\n');
  assert.deepEqual(ask().map((f) => f.severity), ['info', 'info']);
  fs.appendFileSync(path.join(root, '.gitignore'), fs.readFileSync(path.join(KIT_ROOT, 'template', '.gitignore'), 'utf8').replaceAll('\n', '\r\n'));
  assert.equal(find(ask(), 'handoff-ledger-missing').severity, 'fail');
});

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 3: doctor asked git about the project with the
// names its shell sets, so from a shell set up for a dotfiles repository with a hooks folder of its own it wrote that folder
// into this project's research/overrides.log, which preflight counts from then on, and printed an unset that would take the
// setting from the dotfiles repository. It asks about the project's own repository now, and its gate section is the one a clean
// shell gets - for a project below its repository's top level too, whose contract it had looked for in the other one's index.
// A store of the project's own that only the shell names is still asked: its core.hooksPath does displace the gate there
// (ADR-0296, amended 2026-12-24).
test("doctor's gate section is of the project's own repository, whichever one the shell names", () => {
  requireGit("a repository's core.hooksPath");
  const { dir: machineDir, env: machineEnv } = machine({ settings: {} });
  writeText(machineEnv.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT }));
  const env = { ...machineEnv, GIT_CONFIG_GLOBAL: path.join(machineDir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeText(env.GIT_CONFIG_GLOBAL, `[core]\n hooksPath = ${JSON.stringify(path.join(KIT_ROOT, 'githooks').split(path.sep).join('/'))}\n`);
  const git = (cwd, more, ...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, env: { ...env, ...more }, encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  };
  const home = tempDir('fp-doctor-home-');
  const top = path.join(home, 'repo');
  const below = makeProject(path.join(top, 'packages', 'a'), { content: true });
  git(top, {}, ...fixtureInitArgs());
  git(top, {}, 'add', '-A');
  const store = tempDir('fp-doctor-dotfiles-');
  git(store, {}, ...fixtureInitArgs('--bare'));
  const dotfiles = { GIT_DIR: store, GIT_WORK_TREE: home };
  git(home, dotfiles, 'config', 'core.hooksPath', '.config/git-hooks');
  const section = (root, more) => gateHealth(root, { env, gitPaths: { env: { ...env, ...more }, cwd: root }, record: true });
  const clean = section(below, {});
  assert.match(find(clean, 'gate-commit').detail, /judges the staged paths under this project by this project's gate/, 'the fixture is not a project the gate judges below its top level');
  assert.deepEqual(section(below, dotfiles), clean, 'from the dotfiles shell');
  // Nor is a second store laid over the project's very folder the project's, while the repository around it tracks the project; and an
  // index git lent the editor of a commit, gone since, is no index of the shell's (round 9, 2026-12-24, findings 9 and 1).
  const second = { GIT_DIR: tempDir('fp-doctor-second-'), GIT_WORK_TREE: below };
  git(second.GIT_DIR, {}, ...fixtureInitArgs('--bare'));
  git(below, second, 'config', 'core.hooksPath', '.private-hooks');
  assert.deepEqual(section(below, second), clean, "from the shell of a second store over the project's folder");
  assert.deepEqual(section(below, { GIT_INDEX_FILE: path.join(top, '.git', 'next-index-1.lock') }), clean, "from the terminal of a commit's editor");
  assert.equal(readText(resolve(below, PATHS.overrides)), null, "another repository's setting was recorded in this project's log");

  // The project's own store, moved out of the repository and named by the shell alone, with a hooks folder of its own.
  const own = path.join(tempDir('fp-doctor-store-'), 'store.git');
  git(top, {}, '-c', 'core.hooksPath=', 'commit', '-q', '-m', 'one');
  git(top, {}, 'config', 'core.hooksPath', '.husky');
  fs.renameSync(path.join(top, '.git'), own);
  const said = section(below, { GIT_DIR: own, GIT_WORK_TREE: top });
  assert.match(find(said, 'gate-local-override')?.detail ?? '', /this repository sets core\.hooksPath=\.husky/, JSON.stringify(said));
  assert.match(find(said, 'gate-commit')?.detail ?? '', /this project is below the repository root/, JSON.stringify(said));
}, { periods: 2 });

// Independent audit 2026-11-04, FP-050 (E-7): a line of research/overrides.log with no tab was an
// override of kind `undefined`, and doctor printed "GATE_OFF x1, undefined x1". It counts records only,
// and names the line that is none, as preflight does (ADR-0236).
test('doctor counts no line of the override log that is no record, and names it', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.overrides), `${['2026-09-17T00:00:00.000Z', 'GATE_OFF', 'commit gate'].join(String.fromCharCode(9))}\ngarbage\n`);
  const { env } = machine({});
  const findings = runDoctor(dir, { env, probe: READY, record: false }).findings;
  assert.equal(find(findings, 'overrides').detail, 'GATE_OFF x1');
  const named = find(findings, 'overrides-malformed');
  assert.ok(named, `doctor does not name the line that is no record: ${JSON.stringify(findings.filter((f) => f.name.startsWith('overrides')))}`);
  assert.equal(named.severity, 'warn');
  assert.match(named.detail, /^1 line of research\/overrides\.log is not an override record .*: line 2\./, named.detail);
});

// Found 2026-11-09 while the override log's wording was corrected after the independent audit of
// 2026-11-04, FP-083 (H-2): AGENTS.md and CONTEXT.md said doctor AND preflight log a repository-local
// core.hooksPath in research/overrides.log - so did the archived ADR-0007 and ADR-0131's context, which
// ADR-0236 corrects. Only doctor records it; preflight warns, `gate-integrity/local-hooks-path`, and
// writes nothing. The two docs name what the code does, and if another module starts to record it,
// this says which docs to change. On the code before, both said preflight logs it.
test('AGENTS.md and CONTEXT.md name doctor alone as what records a repository-local core.hooksPath, as the code does', () => {
  const LF = String.fromCharCode(10);
  const recorders = [];
  for (const sub of ['lib', 'bin', 'hooks']) {
    for (const file of fs.readdirSync(path.join(KIT_ROOT, sub)).filter((name) => name.endsWith('.mjs'))) {
      const code = fs.readFileSync(path.join(KIT_ROOT, sub, file), 'utf8').split(LF)
        .filter((line) => !['//', '*', '/*'].some((mark) => line.trimStart().startsWith(mark)));
      if (code.some((line) => line.includes('recordOverride(') && line.includes('\'local-hooks-path\''))) recorders.push(`${sub}/${file}`);
    }
  }
  assert.deepEqual(recorders, ['lib/doctor.mjs'], 'the modules that record a local hooksPath changed: say which in AGENTS.md and CONTEXT.md, then here');
  const repo = path.resolve(KIT_ROOT, '..');
  const agents = fs.readFileSync(path.join(repo, 'AGENTS.md'), 'utf8').replace(/\s+/g, ' ');
  const passage = agents.slice(agents.indexOf('There are exactly three'), agents.indexOf('fails harder'));
  const row = fs.readFileSync(path.join(repo, 'CONTEXT.md'), 'utf8').split(LF).find((line) => line.startsWith('| **override** |')) ?? '';
  for (const [where, text] of [['AGENTS.md, its three overrides', passage], ['CONTEXT.md, its override row', row]]) {
    assert.ok(text.includes('core.hooksPath'), `${where} was not found - this test is vacuous there`);
    for (const clause of text.split(/[,;.()]| - /)) {
      if (/preflight/i.test(clause)) {
        assert.doesNotMatch(clause, /\b(log|logs|logged|record|records|recorded) it\b/, `${where} says preflight records it: ${clause.trim()}`);
      }
    }
    assert.match(text, /doctor(\.mjs.)? records it/, `${where} does not say doctor records it`);
  }
});

test('an ungated project is reported as such rather than judged', () => {
  const dir = tempDir('fetchproof-plain-');
  const { env } = machine({});
  const report = runDoctor(dir, { env, probe: READY, record: false });
  assert.equal(find(report.findings, 'project-gated').severity, 'warn');
  assert.equal(find(report.findings, 'preflight'), undefined, 'there is nothing to judge');
});

/**
 * Run `fn` while access(2) and stat(2) fail with EACCES for every path inside `folder`: what a
 * research/ this user may not search gives on POSIX, made where any platform can make it.
 */
function withUnreadable(folder, fn) {
  const inside = `${path.resolve(folder)}${path.sep}`;
  const real = { accessSync: fs.accessSync, statSync: fs.statSync };
  for (const name of Object.keys(real)) {
    fs[name] = function unreadable(target, ...rest) {
      if (path.resolve(String(target)).startsWith(inside)) throw Object.assign(new Error(`EACCES: synthetic, ${name} '${target}'`), { code: 'EACCES' });
      return real[name].call(this, target, ...rest);
    };
  }
  try { return fn(); } finally { Object.assign(fs, real); }
}

// A finding of fixing FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214: doctor read a
// research/ it could not look at as no marker and said "no gate marker here - this project is not
// gated", READY - the command the commit hook's fail-open line names - with "none recorded" and "does
// not exist yet" about the folder it had not read. It says it could not look, names the marker and the
// error, claims nothing of research/, and is not READY (ADR-0235).
test('doctor says it could not look at a research/ the filesystem will not show, names the marker, and is not READY', () => {
  const dir = makePassingProject();
  const { env } = machine({});
  const report = withUnreadable(path.join(dir, 'research'), () => runDoctor(dir, { env, probe: READY, record: false }));
  const gated = find(report.findings, 'project-gated');
  assert.equal(gated.severity, 'fail', `${gated.severity}: ${gated.detail}`);
  assert.match(gated.detail, /could not tell whether this project is gated - research\/DISCOVERY\.md: EACCES/);
  assert.doesNotMatch(gated.detail, /no gate marker/);
  assert.match(gated.fix, /readable/);
  assert.equal(report.ok, false, 'READY over a project doctor could not look at');
  assert.equal(find(report.findings, 'overrides'), undefined, `"none recorded" of a log it could not read: ${JSON.stringify(find(report.findings, 'overrides'))}`);
  assert.equal(report.findings.filter((x) => x.name.startsWith('handoff')).length, 0, 'no handoff finding is about a folder it could not read');
});

test('doctor is read-only about the corpus', () => {
  const dir = makePassingProject();
  const before = readText(resolve(dir, PATHS.ledger));
  const { env } = machine({});
  runDoctor(dir, { env, probe: READY, record: false });
  assert.equal(readText(resolve(dir, PATHS.ledger)), before);
});

// Independent audit 2026-11-04, FP-082 (H-1), with FP-016 (E-2): the hook's watchdog, 120 s by
// default, kills a gate that overruns it and the posture decides the commit, so on a default,
// fail-open machine a corpus whose verdict had outgrown it - 25,033 entries took preflight 131 s -
// had every commit allowed with one line on stderr, and doctor neither timed the verdict nor said
// so. The clock is injected: the rule is tested, never this machine's speed (FP-042's flake class).
test('doctor warns when the verdict takes half the commit hook\'s watchdog or more, and says what the posture then does', () => {
  const dir = makePassingProject();
  const env = { ...machine({}).env };
  delete env.FETCHPROOF_GATE_TIMEOUT;
  const took = (ms) => { let calls = 0; return () => (calls++ === 0 ? 0 : ms); };
  const timed = (root, ms) => find(runDoctor(root, { env, probe: READY, record: false, clock: took(ms) }).findings, 'gate-watchdog');

  const warned = timed(dir, 61_000);
  assert.equal(warned?.severity, 'warn', 'a verdict of 61 s under the default 120 s watchdog was not warned about');
  assert.match(warned.detail, /took 61\.0 s here, half or more of the 120 s the commit hook's watchdog gives the gate \(its default; FETCHPROOF_GATE_TIMEOUT is not set\)/);
  assert.match(warned.detail, /on this fail-open machine the commit is then allowed, unjudged/);
  assert.match(warned.fix, /FETCHPROOF_GATE_TIMEOUT=180 git commit/, 'the fix names twice the time, rounded up to a minute');
  assert.equal(timed(tempDir('fetchproof-plain-'), 3_600_000), undefined, 'an ungated folder has no verdict for the gate to time');
  // The default clock is real time: no verdict runs in half a millisecond.
  const real = find(runDoctor(dir, { env: { ...env, FETCHPROOF_GATE_TIMEOUT: '0.001' }, probe: READY, record: false }).findings, 'gate-watchdog');
  assert.equal(real?.severity, 'warn', 'doctor did not time the verdict it ran');

  // The rule: half the hook's budget, read in the hook's grammar; 0 runs the gate unwatched.
  const { gateWatchdog } = doctorLib;
  assert.equal(gateWatchdog(59_000, env), null, 'under half the watchdog is not a warning');
  assert.equal(gateWatchdog(61_000, { ...env, FETCHPROOF_GATE_TIMEOUT: '600' }), null);
  assert.match(gateWatchdog(61_000, { ...env, FETCHPROOF_GATE_TIMEOUT: '100' })?.detail ?? '', /of the 100 s .*\(FETCHPROOF_GATE_TIMEOUT\)/);
  assert.match(gateWatchdog(61_000, { ...env, FETCHPROOF_GATE_TIMEOUT: '2m' })?.detail ?? '', /of the 120 s .*\(FETCHPROOF_GATE_TIMEOUT\)/);
  assert.equal(gateWatchdog(3_600_000, { ...env, FETCHPROOF_GATE_TIMEOUT: '0' }), null, 'a watchdog of 0 kills nothing');
  assert.match(gateWatchdog(61_000, { ...env, FETCHPROOF_GATE_TIMEOUT: '2 minutes' })?.detail ?? '',
    /of the 120 s .*\(its default; FETCHPROOF_GATE_TIMEOUT is not a duration the hook reads\)/);
  const closed = { ...machine({ config: { failOpen: false } }).env };
  delete closed.FETCHPROOF_GATE_TIMEOUT;
  assert.match(gateWatchdog(61_000, closed)?.detail ?? '', /on this fail-closed machine the commit is then blocked/);
});

/**
 * `doctor --fix-arity` in a project, on a machine of its own. PATH holds node's and git's folders
 * only, so the report doctor runs after a repair does not probe this host's Firecrawl CLI - seconds
 * here, and a call on the operator's account - and nothing asserted below reads that report.
 */
function fixArity(root, ...more) {
  const { dir, env } = machine({ config: { role: 'collector' } });
  const git = resolveProgramPath('git');
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'PATH'));
  own.PATH = [path.dirname(process.execPath), ...(git ? [path.dirname(git)] : [])].join(path.delimiter);
  return spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'doctor.mjs'), '--fix-arity', ...more], {
    cwd: root, env: { ...own, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' },
    encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
}

// Independent audit 2026-11-04, FP-017 (E-3): with the captures checked out with CRLF line endings
// - core.autocrlf and no `.gitattributes` pin, the common case on Windows - every capture fails
// body-unmodified/line-endings, and `doctor --fix-arity` answered a genuine torn tail with "no repair
// made: chain-broken-before-tail", exit 1, while preflight and handoff sent the operator back to it.
// It drops the tail, and names what it left as not repaired here; the refusal it keeps for a chain
// that does not link without its tail says where it breaks.
test('doctor --fix-arity drops a torn tail beside a CRLF checkout and names what it left', () => {
  const root = makePassingProject();
  const file = resolve(root, PATHS.ledger);
  const whole = fs.readFileSync(file, 'utf8');
  const capture = JSON.parse(whole.split('\n')[0]).raw;
  corrupt(root, capture, (text) => text.replace(/\n/g, '\r\n'));
  fs.appendFileSync(file, '{"seq":2,"at":"2026-11-0');
  const result = fixArity(root);
  const said = `${result.stdout}${result.stderr}`;
  assert.match(result.stdout, /^repaired: dropped the torn tail at line 2$/m, said);
  assert.doesNotMatch(said, /chain-broken-before-tail|invent a link/, said);
  assert.equal(fs.readFileSync(file, 'utf8'), whole, 'the repair must remove the torn append and nothing else');
  const left = result.stdout.split('\n').find((line) => line.startsWith('remaining, not repaired here: ')) ?? '';
  assert.ok(left.includes(`body-unmodified/line-endings: ${capture} differs only by CRLF line endings`), said);

  // The first entry edited after the fact, then a torn tail: the chain does not link without it.
  const broken = makePassingProject();
  corrupt(broken, PATHS.ledger, (text) => `${text.replace('"url":"https://example.invalid/docs/limits"', '"url":"https://example.invalid/rewritten"')}{"seq":2,"at":"2026-11-0`);
  const before = fs.readFileSync(resolve(broken, PATHS.ledger), 'utf8');
  assert.match(before, /"url":"https:\/\/example\.invalid\/rewritten"/, 'the fixture did not edit the first entry');
  const refused = fixArity(broken);
  assert.equal(refused.status, 1, `${refused.stdout}${refused.stderr}`);
  assert.match(refused.stderr, /^the chain is broken before its tail \(line 1: entrySha256 does not recompute for seq 1\) - /m, refused.stderr);
  assert.equal(fs.readFileSync(resolve(broken, PATHS.ledger), 'utf8'), before, 'a refused repair leaves the ledger as it was');
});

// Found 2026-11-09, beside the independent audit 2026-11-04's FP-017 (E-3): a whole last entry with
// no newline after it was refused by every append with "Repair it first: doctor --fix-arity", and
// the repair answered "no repair made: tail-parses" (ADR-0227).
test('doctor --fix-arity ends a whole last entry that lacks only its newline, and says so', () => {
  const root = makePassingProject();
  const file = resolve(root, PATHS.ledger);
  const whole = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, whole.slice(0, -1));
  const result = fixArity(root);
  const said = `${result.stdout}${result.stderr}`;
  assert.match(result.stdout, /^repaired: added the newline the ledger lacked after its last entry, line 1$/m, said);
  assert.equal(fs.readFileSync(file, 'utf8'), whole, 'the newline, and nothing else, was written');
});

// The phase-2 review of the CLI output (2026-11-10), F3: `doctor --fix-arity --json` wrote the repair's lines on stdout
// before the JSON, so stdout did not parse, and a chain broken before its tail left only "no repair made" there. With
// --json stdout is the report's JSON alone, the repair's lines on stderr, and the exit is the one without it (ADR-0227,
// amended).
test("doctor --fix-arity --json prints the report alone on stdout, the repair's lines on stderr", () => {
  const LF = String.fromCharCode(10);
  const root = makePassingProject();
  const file = resolve(root, PATHS.ledger);
  const whole = fs.readFileSync(file, 'utf8');
  fs.appendFileSync(file, '{"seq":2,"at":"2026-11-0');
  const result = fixArity(root, '--json');
  const said = `exit ${result.status}${LF}${result.stdout}${result.stderr}`;
  const report = JSON.parse(result.stdout);
  assert.equal(typeof report.ok, 'boolean', said);
  assert.match(result.stderr, /^repaired: dropped the torn tail at line 2$/m, said);
  assert.equal(fs.readFileSync(file, 'utf8'), whole, 'the repair must remove the torn append and nothing else');
  assert.equal(result.status, report.ok ? 0 : 1, said);

  // A chain broken before its tail: the refusal on stderr, the report on stdout, exit 1 as without --json.
  const broken = makePassingProject();
  corrupt(broken, PATHS.ledger, (text) => `${text.replace('"url":"https://example.invalid/docs/limits"', '"url":"https://example.invalid/rewritten"')}{"seq":2,"at":"2026-11-0`);
  const refused = fixArity(broken, '--json');
  const told = `exit ${refused.status}${LF}${refused.stdout}${refused.stderr}`;
  assert.equal(refused.status, 1, told);
  assert.equal(JSON.parse(refused.stdout).ok, false, told);
  assert.match(refused.stderr, /^no repair made: chain-broken-before-tail$/m, told);
  assert.match(refused.stderr, /^the chain is broken before its tail [(]line 1: entrySha256 does not recompute for seq 1[)] - /m, told);
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 4, a regression of the sweep that made
// `doctor --fix-arity` print a named refusal through `printableLines`: the command that removes a lock it cannot take named
// the project's folder escaped, so in a folder spelled with a zero-width space, or an emoji's U+FE0F as one an emoji
// picker named, the printed `rmdir` reached no file and the lock stayed. The folder prints as it is (ADR-0218, decision 5,
// amended 2026-11-13).
test('doctor --fix-arity names a lock it cannot take, in a folder spelled with a hidden character, by its path on disk', () => {
  const C = (n) => String.fromCodePoint(n);
  const remove = process.platform === 'win32' ? 'rmdir' : 'rm -r';
  for (const spelled of [`proj${C(0x200b)}x`, `notes ${C(0x2764)}${C(0xfe0f)} research`]) {
    const root = makePassingProject(path.join(tempDir('fp-arity-folder-'), spelled));
    const lock = resolve(root, PATHS.lock);
    fs.mkdirSync(lock);
    const result = fixArity(root);
    const said = JSON.stringify(`exit ${result.status}: ${result.stderr}`);
    assert.equal(result.status, 2, said);
    const [, named] = result.stderr.match(new RegExp(`remove it by hand: ${remove} "([^"]+)"`)) ?? [];
    assert.equal(named, lock, said);
    assert.ok(fs.statSync(named).isDirectory(), `the path the printed command names is not there: ${said}`);
  }
});

// --- the edit-time gate ------------------------------------------------------------

test('installEditGate writes exactly one registration, pointing at the current hook', () => {
  const { env, settingsFile } = machine({ settings: {} });
  const result = installEditGate({ kitHome: KIT_ROOT, env });
  assert.equal(result.ok, true, result.reason);

  const settings = readJson(settingsFile);
  const hooks = settings.hooks.PreToolUse;
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].matcher, MATCHER);
  assert.match(hooks[0].hooks[0].command, new RegExp(EDIT_GATE_HOOK.replace('/', '[\\\\/]')));
  // Asked with the kitHome it was installed against - the state is about WHICH kit the
  // registration points at, so the question has to name one.
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'current');
});

test('a registration at a RETIRED name is REPLACED, not doubled, and the repair is reported', () => {
  const { env, settingsFile } = machine({
    settings: {
      hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "/old/fetchproof/${RETIRED_EDIT_GATE_HOOKS[0]}"` }] }] },
    },
  });
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'retired', 'an un-upgraded machine reads as repairable, not healthy or broken');

  const result = installEditGate({ kitHome: KIT_ROOT, env });
  const hooks = readJson(settingsFile).hooks.PreToolUse;
  assert.equal(hooks.length, 1, 'a stale entry must never be left beside a new one');
  assert.doesNotMatch(hooks[0].hooks[0].command, new RegExp(RETIRED_EDIT_GATE_HOOKS[0].replace('/', '[\\\\/]')));
  assert.match(result.note, /replaced 1 registration/);
  assert.match(retiredRepairNote(['a', 'b']), /replaced 2 registration/);
});

test('installing twice leaves one registration, not two', () => {
  const { env, settingsFile } = machine({ settings: {} });
  installEditGate({ kitHome: KIT_ROOT, env });
  installEditGate({ kitHome: KIT_ROOT, env });
  assert.equal(readJson(settingsFile).hooks.PreToolUse.length, 1);
});

test("the operator's OTHER hooks and unknown keys survive the write", () => {
  const { env, settingsFile } = machine({
    settings: {
      model: '<unknown-model>',
      env: { PROVIDER_API_KEY: 'x', PROVIDER_BASE_URL: 'y' },
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node /theirs.mjs' }] }] },
    },
  });
  installEditGate({ kitHome: KIT_ROOT, env });

  const settings = readJson(settingsFile);
  assert.equal(settings.model, '<unknown-model>');
  assert.deepEqual(settings.env, { PROVIDER_API_KEY: 'x', PROVIDER_BASE_URL: 'y' });
  assert.equal(settings.hooks.PreToolUse.length, 2, "the operator's own hook is not ours to remove");
  assert.ok(settings.hooks.PreToolUse.some((e) => e.matcher === 'Bash'));
});

test('a settings file the installer does not recognise is REFUSED, never rewritten', () => {
  // Its `env` can hold a key, so the refusal names the place of the fault and none of the text (Fable's review, 2026-12-24, F-80).
  for (const [text, at] of [['[[[ not settings at all', 'at line 1, column 5'], ['{\n  "env": { "PROVIDER_API_KEY": unquoted0123 }\n}\n', 'at line 2, column 32']]) {
    const { env, settingsFile } = machine({ settings: text });
    const result = installEditGate({ kitHome: KIT_ROOT, env });
    assert.equal(result.ok, false);
    assert.ok(result.reason.startsWith(`${settingsFile} is in a state the installer does not recognise (it does not parse (${at})) - `), result.reason);
    assert.doesNotMatch(JSON.stringify(result), /unq|not settings/);
    assert.equal(readText(settingsFile), text, 'the file is untouched');
  }
});

// Fable's review (2026-12-24), F-90: every hook named hooks/edit-gate.mjs was taken for the kit's. A user's own, in ~/.claude/hooks, was
// taken out by an install and by an uninstall with nothing printed, and an entry that lists no hook went with it. Out goes the kit's
// alone - at the deployed path, in a folder named fetchproof whatever its letter case, or by what the file says it is - each one
// that is not this install's own is named, and so is one that is left (ADR-0063, amended).
test("the installer takes out the kit's own edit hook alone, wherever it is registered, and names what it takes out and what it leaves", () => {
  const { dir, env, settingsFile } = machine();
  const own = path.join(dir, '.claude', 'hooks', 'edit-gate.mjs');
  writeText(own, '#!/usr/bin/env node\n// a formatter of the operator\'s own\n');
  const elsewhere = path.join(dir, 'a checkout', EDIT_GATE_HOOK);
  writeText(elsewhere, readText(path.join(KIT_ROOT, EDIT_GATE_HOOK)));
  const gone = `/gone/Fetchproof/${RETIRED_EDIT_GATE_HOOKS[1]}`;
  const run = (command) => ({ type: 'command', command });
  const theirs = [{ matcher: 'Write', hooks: [run(`node "${own}"`), run('node /theirs.mjs')] }, { matcher: 'Edit' }];
  const only = (PreToolUse) => writeText(settingsFile, JSON.stringify({ hooks: { PreToolUse } }));
  only(theirs);
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'none', "a hook of the operator's own read as this gate");
  only([...theirs, { matcher: MATCHER, hooks: [run(`node "${elsewhere}"`), run(`node '${gone}'`)] }]);
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'foreign');
  if (process.platform !== 'win32') fs.chmodSync(settingsFile, 0o600);
  const entries = () => readJson(settingsFile).hooks.PreToolUse;
  for (const [label, act] of [['a dry run', () => installEditGate({ kitHome: KIT_ROOT, env, dryRun: true })], ['the install', () => installEditGate({ kitHome: KIT_ROOT, env })]]) {
    const result = act();
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.note, `replaced 2 registration(s) of the kit's hook at another path, at a name it no longer has, or run otherwise than the kit runs it: ${elsewhere}, ${gone}`, label);
    assert.ok(result.left.startsWith(`left 1 registration(s) that name the gate's hook and are not known for the kit's: ${own} - `) && result.left.endsWith(`take it out of ${settingsFile}`), `${label}: ${result.left}`);
  }
  assert.deepEqual(entries().slice(0, 2), theirs);
  assert.equal(entries().length, 3);
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'current');
  // The copy it keeps of the file is as closed as the file: its `env` can hold a key.
  const backup = fs.readdirSync(dir).find((name) => name.startsWith('settings.json.bak-'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, backup)).mode & 0o777, 0o600);
  const again = installEditGate({ kitHome: KIT_ROOT, env });
  assert.deepEqual([again.note, entries().length], ['', 3], 'an install over itself');
  const removed = removeEditGate({ kitHome: KIT_ROOT, env });
  assert.deepEqual([removed.removed, removed.left.includes(own), entries()], [1, true, theirs]);
  // And the command prints both, installing and uninstalling.
  only([...theirs, { matcher: MATCHER, hooks: [run(`node "${elsewhere}"`)] }]);
  const left = "\\n {2}left 1 registration\\(s\\) that name the gate's hook";
  for (const [flag, before] of [['--edit-only', "\\n {2}replaced 1 registration\\(s\\) of the kit's hook at another path.*"], ['--uninstall', 'edit gate: would remove 1 registration\\(s\\)']]) {
    const cli = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), flag, '--dry-run'], {
      cwd: dir, env: { ...env, HOME: dir, USERPROFILE: dir, FETCHPROOF_HOME: KIT_ROOT, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    });
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    assert.match(cli.stdout, new RegExp(before + left), flag);
  }
});

// Found 2026-09-30, break-test. The settings file belongs to the RUNTIME, so the shape of
// `hooks.PreToolUse` is not the kit's to guarantee - and a node of the wrong type threw out
// of the walkers rather than being refused:
//
//   {"hooks": {"PreToolUse": [null]}}                       -> TypeError: Cannot read properties of null (reading 'hooks')
//   {"hooks": {"PreToolUse": [{"matcher":"Edit","hooks":5}]}} -> TypeError: (e.hooks ?? []).map is not a function
//
// Both reached `install-hooks.mjs` as a raw stack trace and exit 1 - the command an operator
// runs because something already looks wrong. `doctor` only survived because `gateHealth`
// wraps the call in its own try/catch.
test('a PreToolUse node of the wrong type is REFUSED by name, not thrown at', () => {
  const shapes = [
    { hooks: null },
    { hooks: [] },
    { hooks: 7 },
    { hooks: 'none' },
    { hooks: { PreToolUse: [null] } },
    { hooks: { PreToolUse: [7] } },
    { hooks: { PreToolUse: ['x'] } },
    { hooks: { PreToolUse: [[]] } },
    { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: 5 }] } },
    { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: {} }] } },
    { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: 'x' }] } },
    { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [null] }] } },
    { hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [[]] }] } },
    { hooks: { PreToolUse: 7 } },
  ];
  for (const settings of shapes) {
    assert.equal(editGateState(settings), 'none', `editGateState threw or misreported for ${JSON.stringify(settings)}`);
    const { env, settingsFile } = machine({ settings });
    const before = readText(settingsFile);
    assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'unfamiliar',
      `settingsState threw or answered something else for ${JSON.stringify(settings)}`);
    const result = installEditGate({ kitHome: KIT_ROOT, env });
    assert.equal(result.ok, false, `installEditGate accepted ${JSON.stringify(settings)}`);
    assert.match(result.reason, /does not recognise/);
    assert.equal(readText(settingsFile), before, 'the file is untouched');
    const removed = removeEditGate({ env });
    assert.equal(removed.ok, false, `removeEditGate accepted ${JSON.stringify(settings)}`);
    assert.equal(readText(settingsFile), before, 'the file is untouched');
  }
});

// The shapes the walkers DO handle, asserted beside the refusals so a guard that refused
// everything would fail here rather than passing vacuously. An entry with no `hooks` key
// and an empty list are both the documented shape. The two entries that carry no hooks were
// dropped by the write; they are the operator's, and stay (Fable's review, 2026-12-24, F-90).
test('the shapes the installer does walk still install, and the operator keeps their entries', () => {
  const { env, settingsFile } = machine({
    settings: {
      model: 'keep-me',
      hooks: {
        PreToolUse: [
          { matcher: 'Bash', hooks: [{ type: 'command', command: 'node /theirs.mjs' }] },
          { matcher: 'Edit' },
          { matcher: 'Write', hooks: [] },
        ],
      },
    },
  });
  const result = installEditGate({ kitHome: KIT_ROOT, env });
  assert.equal(result.ok, true, result.reason);
  const hooks = readJson(settingsFile).hooks.PreToolUse;
  assert.deepEqual(hooks.slice(0, 3), [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node /theirs.mjs' }] }, { matcher: 'Edit' }, { matcher: 'Write', hooks: [] }]);
  assert.equal(hooks.length, 4);
  assert.equal(readJson(settingsFile).model, 'keep-me');
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'current');
});

// And each backup beside it, an older kit's too, is no more open than the file: those kits made them readable by every account, and the
// file's `env` can hold a key (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 7; ADR-0303, amended).
test('a backup is written before the settings file is changed', () => {
  const { env, settingsFile } = machine({ settings: { model: 'keep-me' } });
  const older = `${settingsFile}.bak-2026-01-01`;
  writeText(older, '{"model":"older"}');
  fs.chmodSync(older, 0o644);
  fs.chmodSync(settingsFile, 0o600);
  installEditGate({ kitHome: KIT_ROOT, env });
  const backups = fs.readdirSync(path.dirname(settingsFile)).filter((n) => n.includes('settings.json.bak-')).map((n) => path.join(path.dirname(settingsFile), n));
  assert.deepEqual([backups.length, backups.includes(older), readText(older)], [2, true, '{"model":"older"}']);
  assert.match(readText(backups.find((n) => n !== older)), /keep-me/);
  if (process.platform !== 'win32') assert.deepEqual(backups.map((n) => fs.statSync(n).mode & 0o777), [0o600, 0o600]);
});

// The same review, findings 9, 17 and 27: a settings file or an install record saved in a Windows code page was written back with its letters
// lost, in the backup too; one saved as UTF-16 was called broken JSON; and one this account may not write was found out halfway, its preview
// having promised the install. Each is refused by one rule now, before anything is written, by the preview as by the run (ADR-0303, amended).
test('a settings file or install record the kit could not write back whole is refused before anything is written, a dry run too', () => {
  requireGit('the commit gate, whose install writes the record');
  const hook = { type: 'command', command: `node "${path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')}"` };
  const text = JSON.stringify({ note: 'caf\u00e9', hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [hook] }] } });
  for (const [what, put, words] of [
    ['UTF-16', (file) => fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])), / is saved as UTF-16, and the kit reads and writes UTF-8\. Nothing was written to it; save it as UTF-8, then run again\./],
    ['a Windows code page', (file) => fs.writeFileSync(file, Buffer.from(text, 'latin1')), / is not UTF-8 text at line 1, and the kit reads and writes UTF-8\. Nothing was written to it; save it as UTF-8, then run again\./],
    ['read-only', (file) => { fs.writeFileSync(file, text); fs.chmodSync(file, 0o444); }, / cannot be written \((?:EPERM|EACCES)\)\. Nothing was written to it; let this account write it and its folder, then run again\./],
  ]) {
    const { dir, env, settingsFile } = machine();
    const record = env.FETCHPROOF_INSTALL_STATE;
    const gitPaths = { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
    writeText(gitPaths.env.GIT_CONFIG_GLOBAL, `[core]\n\thooksPath = ${path.join(KIT_ROOT, 'githooks').split(path.sep).join('/')}\n`);
    // Not the config's own snapshot, which each reading of it brings up to date (#370).
    const shown = () => fs.readdirSync(dir).filter((name) => !name.endsWith('.last-good')).sort().map((name) => [name, fs.readFileSync(path.join(dir, name), 'latin1')]);
    try {
      for (const file of [settingsFile, record]) put(file);
      let writable = what !== 'read-only';
      if (!writable) try { fs.closeSync(fs.openSync(record, 'r+')); writable = true; } catch { /* as it should be */ }
      requireCapability(writable === (what !== 'read-only'), 'READ-ONLY-WRITTEN', 'this account writes a read-only file (root on POSIX), so a file it may not write cannot be made');
      const before = shown();
      for (const [act, run] of [['install the edit gate', installEditGate], ['remove the edit gate', removeEditGate], ['install the commit gate', installCommitGate], ['remove the commit gate', removeCommitGate]]) {
        for (const dryRun of [true, false]) {
          const refused = run({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun });
          assert.equal(refused.ok, false, `${what}, ${act}, dry run ${dryRun}: ${JSON.stringify(refused)}`);
          assert.match(refused.reason, words, `${what}, ${act}, dry run ${dryRun}`);
          assert.deepEqual(shown(), before, `${what}, ${act}, dry run ${dryRun}: a file was written`);
        }
      }
    } finally { for (const file of [settingsFile, record]) fs.chmodSync(file, 0o644); }
  }
  // An uninstall that finds no hook of the kit's in the file has nothing to write there, so it asks for nothing.
  const { env, settingsFile } = machine();
  const theirs = Buffer.from('{"note":"caf\u00e9"}', 'latin1');
  fs.writeFileSync(settingsFile, theirs);
  assert.deepEqual([removeEditGate({ kitHome: KIT_ROOT, env }).ok, fs.readFileSync(settingsFile)], [true, theirs]);
});

// The same review, findings 3, 12 and 21: where the settings file is a link, a folder it leads into that is away ended the install in Node's stack
// after the commit gate was set, and an uninstall that left nothing in the file removed the link, and the file it names kept the hook. A link to a
// file that is only not made yet is written through, as before (ADR-0303, amended).
test('a linked settings file is refused where the folder it leads into is away, written through where only the file is, and an uninstall keeps the link', () => {
  const { dir, env, settingsFile } = machine();
  const there = path.join(dir, 'dotfiles', 'settings.json');
  requireSymlink(there, settingsFile, 'a settings file that is a link');
  const words = `${settingsFile} is a link to ${there}, whose folder is not there. Nothing was written to it; bring that folder back, or point the link at the file, then run again.`;
  for (const run of [installEditGate, removeEditGate]) {
    for (const dryRun of [true, false]) {
      const refused = run({ kitHome: KIT_ROOT, env, dryRun });
      assert.deepEqual([refused.ok, refused.reason], [false, words], `${run.name}, dry run ${dryRun}`);
    }
  }
  fs.mkdirSync(path.dirname(there));
  assert.equal(installEditGate({ kitHome: KIT_ROOT, env, dryRun: true }).ok, true);
  const installed = installEditGate({ kitHome: KIT_ROOT, env });
  assert.equal(installed.ok, true, installed.reason);
  assert.equal(readJson(there).hooks.PreToolUse.length, 1);
  assert.equal(removeEditGate({ kitHome: KIT_ROOT, env }).removed, 1);
  assert.deepEqual([fs.lstatSync(settingsFile).isSymbolicLink(), readJson(there)], [true, {}]);
});

// The same review, findings 10 and 16. A guard of the operator's own that is given the gate's hook was taken for the gate's registration: the
// install put its own in its place, the uninstall took it out, and doctor passed it. And a kit whose folder was moved left its registration
// behind: a second one beside the new kit's, which on a fail-closed machine blocked every edit while doctor said pass. The record names the
// home the kit had, and a folder of the kit's name before it was Fetchproof counts too; one no record knows is left, and doctor names it
// (ADR-0063, amended).
test('an install leaves a guard that is given the gate\'s hook, and replaces the registration of a kit whose folder was moved', () => {
  const { dir, env, settingsFile } = machine();
  const run = (command) => ({ type: 'command', command });
  const own = `node "${path.join(KIT_ROOT, EDIT_GATE_HOOK)}"`;
  const guard = run(`node "${path.join(dir, 'guard.mjs')}" --protect "${path.join(KIT_ROOT, EDIT_GATE_HOOK)}"`);
  const only = (...hooks) => writeText(settingsFile, JSON.stringify({ hooks: { PreToolUse: [{ matcher: MATCHER, hooks }] } }));
  const commands = () => readJson(settingsFile).hooks.PreToolUse.flatMap((entry) => entry.hooks.map((hook) => hook.command));
  const project = makeProject();
  const edits = () => gateHealth(project, { env, gitPaths: { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } }, record: false })
    .filter((finding) => finding.name === 'gate-edit').map((finding) => [finding.severity, finding.detail]);
  only(guard);
  assert.equal(settingsState({ env, kitHome: KIT_ROOT }), 'none');
  const installed = installEditGate({ kitHome: KIT_ROOT, env });
  assert.deepEqual([commands(), installed.note], [[guard.command, own], '']);
  assert.ok(installed.left.includes(path.join(dir, 'guard.mjs')), installed.left);
  removeEditGate({ kitHome: KIT_ROOT, env });
  assert.deepEqual(commands(), [guard.command], "the uninstall took out the operator's own");

  const before = path.join(dir, 'before', 'evidence-kit');
  for (const [record, left, home = before] of [[{ kitHome: before }, false], [{ hooksPath: path.join(before, 'githooks') }, false], [{}, false, path.join(dir, 'before', 'research-kit')], [{}, true]]) {
    writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify(record));
    const old = run(`node "${path.join(home, EDIT_GATE_HOOK)}"`);
    only(old);
    const result = installEditGate({ kitHome: KIT_ROOT, env });
    assert.deepEqual(commands(), left ? [old.command, own] : [own], `${home}, ${JSON.stringify(record)}`);
    assert.equal(result.note.includes(home), !left, result.note);
  }
  const [, gone] = edits();
  assert.deepEqual(gone, ['fail', `${settingsFile} registers ${path.join(before, EDIT_GATE_HOOK)}, which is not there: it fails at every edit, and with onFailure "block" it blocks each one`]);
  only(run(own));
  assert.equal(edits().length, 1);
  // Guards that run under Git Bash on Windows: by its `/c/...` path, by a name without `.exe`, and with an option that begins with a slash. doctor
  // said of each that it is not there and to take it out (the last review before the push, 2026-12-27, finding 7). Elsewhere the last two do name
  // a file that is not there.
  const windows = process.platform === 'win32';
  const gate = `"${path.join(KIT_ROOT, EDIT_GATE_HOOK)}"`;
  for (const name of ['guard.mjs', 'guard.exe']) writeText(path.join(dir, name), '');
  const inBash = windows ? `/${dir[0].toLowerCase()}${dir.slice(2).split(path.sep).join('/')}` : dir;
  for (const [command, found] of [[`node "${inBash}/guard.mjs" --protect ${gate}`, 1], [`"${path.join(dir, 'guard')}" ${gate}`, windows ? 1 : 2],
    [`"${path.join(dir, 'guard.exe')}" /protect ${gate}`, windows ? 1 : 2], [`"${path.join(dir, 'none')}" ${gate}`, 2]]) {
    only(run(own), run(command));
    assert.equal(edits().length, found, command);
  }
});

test('--dry-run writes nothing and says what it would do', () => {
  const { env, settingsFile } = machine({ settings: {} });
  const before = readText(settingsFile);
  const result = installEditGate({ kitHome: KIT_ROOT, env, dryRun: true });
  assert.equal(result.dryRun, true);
  assert.match(result.would, /edit-gate\.mjs/);
  assert.equal(readText(settingsFile), before);
});

// Found 2026-10-01 (break-test): on a machine where the kit was NOT deployed - a fresh
// contributor, a new CI box - `install-hooks --dry-run` printed "would set core.hooksPath=..."
// and "would register in .../settings.json: ..." and exited 0, while the real run exited 1 and
// installed neither gate. A dry run is the answer an operator trusts INSTEAD of running the
// thing, so it has to answer the question the real run answers. Both halves short-circuited
// past their own precondition: installCommitGate returned the dry-run answer before the
// `!exists(hook)` check, and installEditGate wrote that check as `!dryRun && !exists(hook)`.
// This is the sibling the 2026-09-29 `install --dry-run` prune fix was never swept to.
test('a dry run reports the refusal the real run would give, not a promise it would break', () => {
  const { env } = machine();
  // A kitHome that holds nothing: no githooks/pre-commit, no hooks/edit-gate.mjs.
  const kitHome = tempDir('fetchproof-notdeployed-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(kitHome, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };

  const realCommit = installCommitGate({ kitHome, env, gitPaths });
  assert.equal(realCommit.ok, false, 'the real run is expected to refuse when nothing is deployed');
  const dryCommit = installCommitGate({ kitHome, env, gitPaths, dryRun: true });
  assert.equal(dryCommit.ok, false, 'a dry run promised a core.hooksPath the real run refuses to set');
  assert.match(String(dryCommit.reason), /not deployed/, 'the dry run did not name the same cause the real run names');

  const realEdit = installEditGate({ kitHome, env });
  assert.equal(realEdit.ok, false, 'the real run is expected to refuse when nothing is deployed');
  const dryEdit = installEditGate({ kitHome, env, dryRun: true });
  assert.equal(dryEdit.ok, false, 'a dry run promised an edit-gate registration the real run refuses to write');
  assert.match(String(dryEdit.reason), /not deployed/, 'the dry run did not name the same cause the real run names');

  // And the promise still happens when the kit IS deployed - the check is the precondition,
  // not a ban on dry runs. `ok: true` is asserted as well: a preview that carried no `ok` key
  // made a caller testing `!result.ok` first print `commit gate: undefined` and exit 1 on a
  // machine where everything was fine.
  const ok = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, dryRun: true });
  assert.equal(ok.ok, true, 'a preview must carry ok:true, so one shape answers every caller');
  assert.equal(ok.dryRun, true, 'a dry run against a deployed kit must still preview');
  assert.match(ok.would, /githooks/);
  const okEdit = installEditGate({ kitHome: KIT_ROOT, env, dryRun: true });
  assert.equal(okEdit.ok, true, 'a preview must carry ok:true, so one shape answers every caller');
  assert.equal(okEdit.dryRun, true);
});

test('removeEditGate takes out a retired entry too', () => {
  const { env, settingsFile } = machine({
    settings: { hooks: { PreToolUse: [
      { matcher: MATCHER, hooks: [{ type: 'command', command: `node "/old/fetchproof/${RETIRED_EDIT_GATE_HOOKS[0]}"` }] },
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'node /theirs.mjs' }] },
    ] } },
  });
  const result = removeEditGate({ env });
  assert.equal(result.removed, 1);
  const hooks = readJson(settingsFile).hooks.PreToolUse;
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].matcher, 'Bash');
});

// Found 2026-09-27: install then --uninstall on a machine with no settings file left
// {"hooks": {"PreToolUse": []}} behind - not the pre-install state --uninstall promises.
test('uninstalling the edit gate leaves no empty hook containers, and no file it made empty', () => {
  const { env, settingsFile } = machine();
  installEditGate({ kitHome: KIT_ROOT, env });
  removeEditGate({ env });
  assert.equal(fs.existsSync(settingsFile), false, `left behind: ${fs.existsSync(settingsFile) ? readText(settingsFile) : ''}`);

  const theirs = machine({ settings: { model: 'x', hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'node /theirs.mjs' }] }] } } });
  installEditGate({ kitHome: KIT_ROOT, env: theirs.env });
  removeEditGate({ env: theirs.env });
  assert.deepEqual(readJson(theirs.settingsFile), { model: 'x', hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'node /theirs.mjs' }] }] } },
    'everything the operator had is kept, and only the empty list the kit made is gone');
});

test('a settings file saved with a byte-order mark is read, not refused as unfamiliar', () => {
  const { env, settingsFile } = machine({ settings: `\uFEFF${JSON.stringify({ model: 'x' })}` });
  const result = installEditGate({ kitHome: KIT_ROOT, env });
  assert.equal(result.ok, true, result.reason);
  assert.equal(readJson(settingsFile).model, 'x', 'the operator\'s key was lost');
});

/** Run `fn` with every reading of `file` refused as another program holding it refuses one: `{ result, refused }`. */
function withReadingsRefused(file, fn) {
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (typeof p === 'string' && path.resolve(p) === path.resolve(file)) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  try {
    const result = fn();
    return { result, refused };
  } finally { fs.readFileSync = real; }
}

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10): the edit-time gate's installer read the
// runtime's settings file with a reader that answered the empty text for a reading another program refused for a
// moment - `{}`, and readable. The install wrote the file back holding the kit's hook alone, the operator's model, env
// and hooks gone, beside a dated backup written empty; the uninstall, finding nothing left in it, deleted the file. A
// settings file that is there and cannot be read is now refused by both, a dry run too, in words that name it and why,
// with nothing written or removed (ADR-0252, amended). On the code before, all four went through.
test('a settings file another program will not let the installer read is neither rewritten nor removed: install and uninstall refuse it, a dry run too', () => {
  const theirs = { model: 'keep-me', env: { A: '1' }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node /theirs.mjs' }] }] } };
  for (const [label, run] of [
    ['install', (env) => installEditGate({ kitHome: KIT_ROOT, env })],
    ['install --dry-run', (env) => installEditGate({ kitHome: KIT_ROOT, env, dryRun: true })],
    ['uninstall', (env) => removeEditGate({ env })],
    ['uninstall --dry-run', (env) => removeEditGate({ env, dryRun: true })],
  ]) {
    const { dir, env, settingsFile } = machine({ settings: theirs });
    const before = fs.readFileSync(settingsFile, 'utf8');
    const { result, refused } = withReadingsRefused(settingsFile, () => run(env));
    assert.ok(refused >= 1, `${label}: the premise: no reading of the settings file was refused`);
    assert.equal(fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : '(removed)', before,
      `${label}: the settings file was rewritten or removed after a reading another program refused`);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith('settings.json')), ['settings.json'], `${label}: a backup was written beside it`);
    assert.equal(result.ok, false, `${label}: ${JSON.stringify(result)}`);
    assert.match(result.reason, /settings\.json cannot be read \(EBUSY\) - another program may be holding it/, label);
  }
  // The other program lets go: the install keeps every setting and hook the operator had.
  const { env, settingsFile } = machine({ settings: theirs });
  assert.equal(installEditGate({ kitHome: KIT_ROOT, env }).ok, true);
  assert.equal(readJson(settingsFile).model, 'keep-me');
  assert.deepEqual(readJson(settingsFile).hooks.PreToolUse.map((entry) => entry.matcher), ['Bash', MATCHER]);
});

// The same review, finding 32: `"disableAllHooks": true` in the settings file turns every hook in it off, and doctor passed the gate's
// registration there. It warns, and an install says so in its own line (ADR-0063, amended). And one whose `env` sets CLAUDE_CONFIG_DIR to
// another folder: Claude Code reads that folder in its place, so the gate ran at no edit (the phase-2 review of the pages, the skills and the
// tests, 2026-12-27, finding 16).
test('a settings file that turns every hook off, or has Claude Code read another folder, is said by the install, and is no pass in doctor', () => {
  const { dir, env, settingsFile } = machine({ settings: { disableAllHooks: true } });
  const off = `${settingsFile} sets "disableAllHooks": true, which turns every hook in it off, the gate's too`;
  const doctor = () => find(gateHealth(makeProject(), { env, gitPaths: { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } }, record: false }), 'gate-edit');
  assert.deepEqual([true, false].map((dryRun) => installEditGate({ kitHome: KIT_ROOT, env, dryRun }).off), [off, off]);
  const hooks = { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "${path.join(KIT_HOME, EDIT_GATE_HOOK)}"` }] }] };
  writeText(settingsFile, JSON.stringify({ disableAllHooks: true, hooks }));
  const { severity, detail, fix } = doctor();
  assert.deepEqual([severity, detail, fix], ['warn', `${off}: no edit is judged`, `take "disableAllHooks" out of ${settingsFile}`]);
  writeText(settingsFile, JSON.stringify({ disableAllHooks: false, hooks }));
  assert.equal(doctor().severity, 'pass');
  assert.equal(installEditGate({ kitHome: KIT_ROOT, env, dryRun: true }).off, '');
  const other = path.join(dir, 'account-b');
  const instead = `${settingsFile} sets CLAUDE_CONFIG_DIR to ${other} in its env, so Claude Code takes its hooks and skills from there and runs none of this file`;
  const there = `run install.mjs and install-hooks.mjs with CLAUDE_CONFIG_DIR set to ${other}, and doctor.mjs too`;
  for (const registered of [{ hooks }, {}]) {
    writeText(settingsFile, JSON.stringify({ env: { CLAUDE_CONFIG_DIR: other }, ...registered }));
    const said = doctor();
    assert.deepEqual([said.severity, said.detail, said.fix], ['warn', instead, there]);
    assert.equal(installEditGate({ kitHome: KIT_ROOT, env, dryRun: true }).off, `${instead} - ${there}`);
  }
  // Its own folder, by a link too, and a value that is no full path, which the kit passes over in the environment too.
  const link = path.join(tempDir('fp-own-folder-'), 'claude');
  fs.symlinkSync(dir, link, 'junction');
  for (const CLAUDE_CONFIG_DIR of [dir, link, 'account-b', '~/account-b', '', 7]) {
    writeText(settingsFile, JSON.stringify({ env: { CLAUDE_CONFIG_DIR }, hooks }));
    assert.deepEqual([doctor().severity, installEditGate({ kitHome: KIT_ROOT, env, dryRun: true }).off], ['pass', ''], String(CLAUDE_CONFIG_DIR));
  }
});

test('gateHealth reports the edit gate in three states', () => {
  assert.equal(editGateState(null), 'none');
  assert.equal(editGateState({}), 'none');
  assert.equal(editGateState({ hooks: { PreToolUse: [{ hooks: [{ command: `node ${EDIT_GATE_HOOK}` }] }] } }), 'current');
  assert.equal(editGateState({ hooks: { PreToolUse: [{ hooks: [{ command: `node ${RETIRED_EDIT_GATE_HOOKS[0]}` }] }] } }), 'retired');
});

// --- what the edit hook's registration does when the hook fails (ADR-0245) ---------
//
// Independent audit 2026-11-04, section 11, P0-3 (for F-4; its improvement research, P-2), as the owner
// decided it on 2026-11-08 (D3 a): the installer wrote `{ type, command }` on every machine, so by the Claude
// Code hooks reference (docs/decisions/2026-11-09-edit-hook-on-failure, E-01) an edit hook that
// crashed, could not start or stalled let the edit through, on a fail-closed machine too. Where
// `failOpen` is false the registration carries `onFailure: "block"` and a timeout; elsewhere it keeps
// its two keys, so the posture still decides a default machine's failures (ADR-0020).
const registeredHooks = (settingsFile) => readJson(settingsFile).hooks.PreToolUse.flatMap((e) => e.hooks);

test('installEditGate registers onFailure "block" and a timeout where failOpen is false, and nothing more elsewhere', () => {
  assert.equal(installerLib.EDIT_GATE_TIMEOUT_S, GATE_REST_S, 'the timeout is the bound the commit hook gives the same verdict');
  const closed = machine({ config: { failOpen: false }, settings: {} });
  const result = installEditGate({ kitHome: KIT_ROOT, env: closed.env });
  assert.equal(result.ok, true, result.reason);
  const [hook, ...more] = registeredHooks(closed.settingsFile);
  assert.equal(more.length, 0);
  assert.deepEqual(Object.keys(hook).sort(), ['command', 'onFailure', 'timeout', 'type']);
  assert.equal(hook.onFailure, 'block');
  assert.equal(hook.timeout, GATE_REST_S);
  assert.deepEqual(result.registration, hook, 'the result names the registration it wrote');

  // hard-block blocks too. Under `off` the hook allows every call, one it cannot judge included,
  // so a crash there must not block; a fail-open machine, configured or by default, keeps two keys.
  for (const [config, blocks] of [
    [{ failOpen: false, editGate: { mode: 'hard-block' } }, true],
    [{ failOpen: false, editGate: { mode: 'off' } }, false],
    [{ failOpen: true }, false],
    [{}, false],
  ]) {
    const m = machine({ config, settings: {} });
    assert.equal(installEditGate({ kitHome: KIT_ROOT, env: m.env }).ok, true);
    const [h] = registeredHooks(m.settingsFile);
    if (blocks) assert.deepEqual([h.onFailure, h.timeout], ['block', GATE_REST_S], JSON.stringify(config));
    else assert.deepEqual(Object.keys(h).sort(), ['command', 'type'], `${JSON.stringify(config)}: ${JSON.stringify(h)}`);
  }
});

test('a re-install after the posture changed rewrites the registration, and a dry run previews the posture it is given', () => {
  const m = machine({ settings: {} });
  installEditGate({ kitHome: KIT_ROOT, env: m.env });
  assert.deepEqual(Object.keys(registeredHooks(m.settingsFile)[0]).sort(), ['command', 'type']);

  // The config made fail-closed after the install, as `install-hooks --fail-closed --git-only` or a
  // hand edit leaves it: the preview names the registration the real run then writes.
  writeText(m.configFile, JSON.stringify({ ...readJson(m.configFile), failOpen: false }));
  const before = readText(m.settingsFile);
  const preview = installEditGate({ kitHome: KIT_ROOT, env: m.env, dryRun: true });
  assert.equal(preview.registration?.onFailure, 'block', JSON.stringify(preview));
  assert.equal(readText(m.settingsFile), before, 'a dry run wrote the settings file');
  installEditGate({ kitHome: KIT_ROOT, env: m.env });
  let hooks = registeredHooks(m.settingsFile);
  assert.equal(hooks.length, 1, 'the registration is replaced, never doubled');
  assert.deepEqual([hooks[0].onFailure, hooks[0].timeout], ['block', GATE_REST_S]);

  // `install-hooks --dry-run --fail-open` saves no posture: the one it hands over decides the preview,
  // and the real run with it takes both keys out.
  const open = installEditGate({ kitHome: KIT_ROOT, env: m.env, dryRun: true, failOpen: true });
  assert.deepEqual(Object.keys(open.registration ?? {}).sort(), ['command', 'type']);
  installEditGate({ kitHome: KIT_ROOT, env: m.env, failOpen: true });
  hooks = registeredHooks(m.settingsFile);
  assert.equal(hooks.length, 1);
  assert.deepEqual(Object.keys(hooks[0]).sort(), ['command', 'type']);
});

test('doctor shows the edit hook\'s failure fields, and warns when they are not what the posture asks', () => {
  const root = makeProject();
  const command = `node "${path.join(KIT_HOME, 'hooks', 'edit-gate.mjs')}"`;
  const gateEdit = (config, fields) => {
    const m = machine({ config, settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command, ...fields }] }] } } });
    const gitEnv = { ...m.env, GIT_CONFIG_GLOBAL: path.join(m.dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
    return find(gateHealth(root, { env: gitEnv, gitPaths: { env: gitEnv, cwd: root }, record: false }), 'gate-edit');
  };
  const block = { onFailure: 'block', timeout: GATE_REST_S };

  // As install-hooks writes it on a fail-closed machine: shown, with the version the field needs.
  const closed = gateEdit({ failOpen: false }, block);
  assert.equal(closed.severity, 'pass', closed.detail);
  assert.match(closed.detail, /with onFailure "block" and a timeout of 120 s: on this fail-closed machine a hook that fails, or runs past 120 s, blocks the edit/);
  assert.match(closed.detail, /Claude Code v2\.1\.295 or later/);
  assert.match(closed.detail, /what an older Claude Code does with it is unverified/);

  // Fail-closed set after the install: a hook that crashes or stalls lets the edit through.
  const stale = gateEdit({ failOpen: false }, {});
  assert.equal(stale.severity, 'warn', stale.detail);
  assert.match(stale.detail, /with no onFailure and no timeout: a hook that fails or times out lets the edit through, which this fail-closed machine does not allow/);
  assert.match(stale.fix, /install-hooks\.mjs.*--edit-only/);
  assert.match(stale.fix, /v2\.1\.295/);
  // "continue", written by hand, is the same answer.
  assert.equal(gateEdit({ failOpen: false }, { onFailure: 'continue', timeout: GATE_REST_S }).severity, 'warn');

  // Blocking, but without the kit's timeout: Claude Code's 600 s holds a stalled hook's edit.
  const untimed = gateEdit({ failOpen: false }, { onFailure: 'block' });
  assert.equal(untimed.severity, 'warn', untimed.detail);
  assert.match(untimed.detail, /waits its default 600 s/);
  assert.match(untimed.fix, /--edit-only/);

  // Fail-open, by config or by default, or the gate off: a registration that blocks is the stale one,
  // and the two keys alone pass.
  for (const config of [{}, { failOpen: true }, { failOpen: false, editGate: { mode: 'off' } }]) {
    const blocking = gateEdit(config, block);
    assert.equal(blocking.severity, 'warn', `${JSON.stringify(config)}: ${blocking.detail}`);
    assert.match(blocking.detail, /a hook that fails or times out blocks the edit, though (this machine is fail-open|editGate\.mode is off)/);
    assert.match(blocking.fix, /--edit-only/);
    const plain = gateEdit(config, {});
    assert.equal(plain.severity, 'pass', `${JSON.stringify(config)}: ${plain.detail}`);
    assert.match(plain.detail, /with no onFailure and no timeout: on this fail-(open|closed) machine.* lets the edit through/);
  }
});

// The review from six points of view (2026-12-24), F-1 (ADR-0298): where editGate.approve is on, Claude Code does not ask before an edit
// the gate has no objection to, so doctor says that it is, or why it approves nothing. With no gate registered it approves nothing, and
// doctor said it did beside "not registered" (the phase-2 review of the gates, the config and the install, round 6, 2026-12-25, finding 39).
test('doctor says when the edit gate approves edits, and when a config that says so approves nothing', () => {
  const root = makeProject();
  const registered = { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "${path.join(KIT_HOME, EDIT_GATE_HOOK)}"` }] }] } };
  const line = (config, change = () => ({}), settings = registered) => {
    const m = machine({ config, settings });
    const env = { ...m.env, FETCHPROOF_HOME: path.join(m.dir, 'fetchproof'), GIT_CONFIG_GLOBAL: path.join(m.dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', ...change(m) };
    return find(gateHealth(root, { env, gitPaths: { env, cwd: root }, record: false }), 'gate-edit-approve') ?? null;
  };
  const on = line({ editGate: { approve: true } });
  assert.equal(on.severity, 'info');
  assert.match(on.detail, /^editGate\.approve is on: Claude Code does not ask before an edit the gate has no objection to, below the folder it works in or in a git repository, but for a file that decides permissions or the gates/);
  assert.deepEqual([line({}), line({ editGate: { approve: false } }), line({ editGate: { approve: 'true' } })], [null, null, null]);
  const nothing = 'editGate.approve is on and approves nothing: ';
  assert.equal(line({ editGate: { approve: true } }, undefined, {}).detail, `${nothing}no edit gate of this kit is registered`);
  assert.equal(line({ editGate: { approve: true, mode: 'off' } }).detail, `${nothing}editGate.mode is off`);
  // The config beside the kit alone: a project's settings can set the environment, which names any other.
  const own = path.join(root, 'fp.json');
  writeText(own, JSON.stringify({ editGate: { approve: true } }));
  let beside = '';
  assert.equal(line({}, (m) => { beside = m.configFile; return { FETCHPROOF_CONFIG: own }; }).detail,
    `${nothing}it counts only in ${beside}, beside the kit, and the environment names another config`);
  // The snapshot of a config that no longer parses holds the posture, not this.
  assert.equal(line({}, (m) => {
    writeText(`${m.configFile}.last-good`, JSON.stringify({ editGate: { approve: true } }));
    writeText(m.configFile, '{ "editGate": { "approve": true }');
    return {};
  }).detail, `${nothing}the config that says so cannot be read`);
  // Nor is it known what an install used, which no approval covers, where its record cannot be read (ADR-0298, amended 2026-12-27).
  let record = '';
  assert.equal(line({ editGate: { approve: true } }, (m) => { record = m.env.FETCHPROOF_INSTALL_STATE; writeText(record, '{ "installedInto": '); return {}; }).detail,
    `${nothing}the install record ${record} cannot be read, so what an install used is not known`);
});

// The phase-2 review of the gates and hooks (2026-11-10), F5: a fail-closed machine that registered the edit hook
// before ADR-0245 and updates the kit keeps the registration it had - install.mjs deploys the kit and leaves the
// runtime's settings alone; only install-hooks writes them - and doctor's warning gave a cause that had not
// happened: "the posture changed after the install, or the registration was edited". The registration every kit
// before ADR-0245 wrote, `{ type, command }`, is named as that, with the update that keeps it, beside the fix.
test('doctor names a registration an older kit wrote, which an update keeps, as a cause on a fail-closed machine', () => {
  const root = makeProject();
  const command = `node "${path.join(KIT_HOME, 'hooks', 'edit-gate.mjs')}"`;
  const gateEdit = (config, fields) => {
    const m = machine({ config, settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command, ...fields }] }] } } });
    const gitEnv = { ...m.env, GIT_CONFIG_GLOBAL: path.join(m.dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
    return find(gateHealth(root, { env: gitEnv, gitPaths: { env: gitEnv, cwd: root }, record: false }), 'gate-edit');
  };
  const older = gateEdit({ failOpen: false }, {});
  assert.equal(older.severity, 'warn', older.detail);
  assert.ok(older.detail.includes('it was registered before the kit wrote onFailure for a fail-closed machine (ADR-0245)'), older.detail);
  assert.ok(older.detail.includes('install.mjs'), `the update that keeps it is not named: ${older.detail}`);
  assert.ok(older.detail.includes('the posture changed after the install'), `the other causes are gone: ${older.detail}`);
  assert.ok(older.fix.includes('--edit-only'), older.fix);
  // A field no kit wrote - "continue", set by hand - is not an older kit's registration.
  const edited = gateEdit({ failOpen: false }, { onFailure: 'continue', timeout: GATE_REST_S });
  assert.equal(edited.severity, 'warn', edited.detail);
  assert.ok(!edited.detail.includes('registered before the kit wrote onFailure'), edited.detail);
});

test('gateHealth names an absent commit gate and the command that installs it', () => {
  const dir = makeProject();
  // With a git that reads no config of this host, the answer is one. The test took any severity there is, and looked at the fix
  // of a warning alone, so a doctor that passed an absent gate kept it green (Fable's review, 2026-12-24, F-128).
  const m = machine({ settings: {} });
  const env = { ...m.env, GIT_CONFIG_GLOBAL: path.join(m.dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const commit = find(gateHealth(dir, { env, gitPaths: { env, cwd: dir }, record: false }), 'gate-commit');
  assert.equal(commit.severity, 'warn', commit.detail);
  assert.match(commit.fix, /install-hooks\.mjs/);
});

// #309 (2026-10-13): from a project below its repository's root, doctor said "gate-commit pass"
// - true of the machine, and false of the project, which the commit gate (run by git at the top
// level) never judged. It now says where the gate runs and whether that root judges this project.
test('gateHealth from a project below the repository root says where the commit gate runs', () => {
  requireGit('a project below the repository root');
  const { dir, env } = machine({ settings: {} });
  writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT }));
  const gitEnv = { ...env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeText(gitEnv.GIT_CONFIG_GLOBAL, `[core]\n hooksPath = ${JSON.stringify(path.join(KIT_ROOT, 'githooks').replace(/\\/g, '/'))}\n`);
  const top = tempDir('fp-doctor-mono-');
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: top, env: gitEnv }).status, 0);
  const project = makeProject(path.join(top, 'packages', 'a'), { content: true });
  const commitFinding = (root) => find(gateHealth(root, { env: gitEnv, gitPaths: { env: gitEnv, cwd: root }, record: false }), 'gate-commit');

  const atRoot = commitFinding(top);
  assert.equal(atRoot.severity, 'pass', atRoot.detail);
  assert.doesNotMatch(atRoot.detail, /below the repository root/, 'the top level is where the hook runs');

  // A scaffold nobody has committed: the commit gate finds a project below the root by its
  // tracked or staged contract, so doctor must not promise it is judged (second review of #309).
  const uncommitted = commitFinding(project);
  assert.equal(uncommitted.severity, 'warn', uncommitted.detail);
  assert.match(uncommitted.detail, /not tracked or staged/);
  assert.match(uncommitted.fix, /git add research\/DISCOVERY\.md/);
  assert.equal(spawnSync('git', ['add', 'packages/a/research/DISCOVERY.md'], { cwd: top, env: gitEnv }).status, 0);

  const nested = commitFinding(project);
  assert.equal(nested.severity, 'pass', nested.detail);
  assert.match(nested.detail, /below the repository root/);
  assert.match(nested.detail, /judges the staged paths under this project/);
  assert.ok(nested.detail.includes(path.basename(top)), `the top level is not named: ${nested.detail}`);

  // Below the root a project needs research/DISCOVERY.md with research/raw/ or the contract
  // new-project writes (ADR-0182): without raw/, the rendered contract still makes it one.
  fs.rmSync(path.join(project, 'research', 'raw'), { recursive: true, force: true });
  assert.equal(commitFinding(project).severity, 'pass', 'a clone whose repository ignores raw/ is still a project');
  const contract = path.join(project, 'research', 'DISCOVERY.md');
  const rendered = fs.readFileSync(contract, 'utf8');
  fs.writeFileSync(contract, '# Notes\n');
  const unmarked = commitFinding(project);
  assert.equal(unmarked.severity, 'warn', unmarked.detail);
  assert.match(unmarked.detail, /not recognised there/);
  fs.writeFileSync(contract, rendered);
  fs.mkdirSync(path.join(project, 'research', 'raw'));

  // A gated top level is judged on its own verdict, and this project's gate is never asked.
  fs.mkdirSync(path.join(top, 'research', 'raw'), { recursive: true });
  const shadowed = commitFinding(project);
  assert.equal(shadowed.severity, 'warn', shadowed.detail);
  assert.match(shadowed.detail, /itself a gated project/);
  assert.ok(shadowed.detail.includes(path.basename(top)), shadowed.detail);
});

// The same finding below the root: a root whose research/ the commit gate cannot look at hands every
// commit there to the machine's posture (ADR-0214), and doctor, from a project below it, said "pass ...
// it judges the staged paths under this project by this project's gate" (ADR-0235).
test('gateHealth from a project below a root whose gate markers it cannot look at says the posture decides there', () => {
  requireGit('a project below the repository root');
  const { dir, env } = machine({ settings: {} });
  writeText(env.FETCHPROOF_INSTALL_STATE, JSON.stringify({ kitHome: KIT_ROOT }));
  const gitEnv = { ...env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeText(gitEnv.GIT_CONFIG_GLOBAL, `[core]\n hooksPath = ${JSON.stringify(path.join(KIT_ROOT, 'githooks').replace(/\\/g, '/'))}\n`);
  // By the system's own name, as doctor asks of it: under the short name Windows CI hands out (`RUNNER~1`) the folder made
  // unreadable below was not the one it looks at (found beside round 6 of the review of the tests and harness, 2026-12-23).
  const top = fs.realpathSync.native(tempDir('fp-doctor-mono-unreadable-'));
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: top, env: gitEnv }).status, 0);
  const project = makeProject(path.join(top, 'packages', 'a'), { content: true });
  assert.equal(spawnSync('git', ['add', 'packages/a/research/DISCOVERY.md'], { cwd: top, env: gitEnv }).status, 0);
  fs.mkdirSync(path.join(top, 'research', 'raw'), { recursive: true });
  const finding = withUnreadable(path.join(top, 'research'),
    () => find(gateHealth(project, { env: gitEnv, gitPaths: { env: gitEnv, cwd: project }, record: false }), 'gate-commit'));
  assert.equal(finding.severity, 'warn', finding.detail);
  assert.match(finding.detail, /cannot tell whether that root is gated \(research\/DISCOVERY\.md: EACCES/, finding.detail);
  assert.match(finding.detail, /machine's posture/);
  assert.doesNotMatch(finding.detail, /judges the staged paths under this project/);
  assert.match(finding.fix, /readable/);
});

// --- what do the hooks hand on to? ---------------------------------------------------

// Found 2026-10-03 on the maintainer's machine: after "research gate: allow" every commit
// printed "gate error: number 0 is not iterable" and "allowing this commit (fail-open)" -
// wording that exists only in old versions of this kit. The hooks hand on to the folder the
// install replaced (ADR-0112), and that folder was the previous implementation's own
// githooks/: two gates on every commit, the older one deciding on its own rules and failing
// open. doctor said nothing; it reports it now, with the one-line remedy (ADR-0134).
test('handOnState: the folder the install replaced is none, missing, another copy of this kit, or somebody else\'s hooks', async () => {
  const { handOnState } = await import('../lib/doctor.mjs');
  assert.equal(handOnState({ previous: null }).state, 'none');
  assert.equal(handOnState({ previous: path.join(tempDir('fp-gone-'), 'nowhere') }).state, 'missing');
  const old = tempDir('fp-old-kit-');
  writeText(path.join(old, 'pre-commit'), '#!/bin/sh\n# fetchproof commit gate - POSIX sh wrapper around bin/gate.mjs.\nexit 0\n');
  assert.equal(handOnState({ previous: old }).state, 'kit');
  const husky = tempDir('fp-husky-hooks-');
  writeText(path.join(husky, 'pre-commit'), '#!/bin/sh\n# husky\n');
  assert.equal(handOnState({ previous: husky }).state, 'other');
  assert.equal(handOnState({ previous: tempDir('fp-empty-hooks-') }).state, 'other', 'a folder with no pre-commit hands nothing on, and is nobody\'s business');
});

test('doctor warns when the hooks folder the install replaced is another copy of this kit\'s gate', () => {
  requireGit('the recorded previous hooks folder');
  const { env } = machine({ settings: {} });
  const dir = tempDir('fp-handon-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const old = path.join(dir, 'old-kit-githooks');
  writeText(path.join(old, 'pre-commit'), '#!/bin/sh\n# fetchproof commit gate - POSIX sh wrapper around bin/gate.mjs.\n');
  spawnSync('git', ['config', '--global', 'fetchproof.previousHooksPath', old], { env: gitPaths.env });
  const project = makeProject();
  const warned = gateHealth(project, { env, gitPaths: { ...gitPaths, cwd: project }, record: false });
  const finding = find(warned, 'gate-hand-on');
  assert.ok(finding, `no gate-hand-on finding: ${JSON.stringify(warned.map((x) => x.name))}`);
  assert.equal(finding.severity, 'warn');
  assert.match(finding.detail, /another copy of this kit/);
  assert.match(finding.fix, /--unset fetchproof\.previousHooksPath/);

  spawnSync('git', ['config', '--global', '--unset', 'fetchproof.previousHooksPath'], { env: gitPaths.env });
  assert.equal(find(gateHealth(project, { env, gitPaths: { ...gitPaths, cwd: project }, record: false }), 'gate-hand-on'), undefined,
    'with nothing recorded there is nothing to say');
});

// Found 2026-10-03 (outside audit, second round): the hooks read the recorded folder with
// `git config --type=path`, which expands a leading `~`; the doctor reader took the raw value,
// so `~/custom-hooks` with a legitimate pre-commit in it was reported "no longer exists" with
// an unset as the remedy - advice that would have removed a working hand-on.
test('a previous hooks folder recorded as ~/... is read the way the hooks read it', () => {
  requireGit('a home-relative previous hooks folder');
  const { env } = machine({ settings: {} });
  const dir = tempDir('fp-handon-tilde-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const name = `fp-custom-hooks-${process.pid}-${Date.now()}`;
  const home = process.env.HOME;
  const hooks = path.join(home, name);
  writeText(path.join(hooks, 'pre-commit'), '#!/bin/sh\n# husky\n');
  spawnSync('git', ['config', '--global', 'fetchproof.previousHooksPath', `~/${name}`], { env: gitPaths.env });
  const project = makeProject();
  try {
    const findings = gateHealth(project, { env, gitPaths: { ...gitPaths, cwd: project }, record: false });
    assert.equal(find(findings, 'gate-hand-on'), undefined,
      `a working hand-on was reported: ${JSON.stringify(find(findings, 'gate-hand-on'))}`);
    // And the kit case names the folder as git resolves it, not as it was typed.
    writeText(path.join(hooks, 'pre-commit'), '#!/bin/sh\n# fetchproof commit gate - POSIX sh wrapper around bin/gate.mjs.\n');
    const warned = find(gateHealth(project, { env, gitPaths: { ...gitPaths, cwd: project }, record: false }), 'gate-hand-on');
    assert.ok(warned, 'a second kit was not reported');
    // Expanded, not as typed: git spells the home its own way (on the Windows runner a
    // forward-slash 8.3 path), so the folder's NAME is asserted and the `~` is asserted gone.
    assert.ok(warned.detail.includes(name), `the finding does not name the folder: ${warned.detail}`);
    assert.doesNotMatch(warned.detail, /~\//, `the finding carries the typed ~ instead of the resolved folder: ${warned.detail}`);
  } finally {
    fs.rmSync(hooks, { recursive: true, force: true });
  }
});

// Found 2026-10-03 (outside audit, fourth round): a previous hooks folder recorded as a RELATIVE
// path (`.custom-hooks`) is run by git from the repository's top level, and a commit from a
// subdirectory ran it; doctor resolved it against its own working directory and from `nested/`
// called it missing, with the unset as remedy.
test('a relative previous hooks folder is resolved from the repository top level, wherever doctor runs', () => {
  requireGit('a relative previous hooks folder');
  const { env } = machine({ settings: {} });
  const dir = tempDir('fp-handon-relative-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: repo, env: gitPaths.env }).status, 0);
  writeText(path.join(repo, '.custom-hooks', 'pre-commit'), '#!/bin/sh\n# husky\n');
  spawnSync('git', ['config', '--global', 'fetchproof.previousHooksPath', '.custom-hooks'], { env: gitPaths.env });
  const nested = path.join(repo, 'nested');
  fs.mkdirSync(nested);
  const findings = gateHealth(nested, { env, gitPaths: { ...gitPaths, cwd: nested }, record: false });
  assert.equal(find(findings, 'gate-hand-on'), undefined, `a working relative hand-on was reported: ${JSON.stringify(find(findings, 'gate-hand-on'))}`);
  writeText(path.join(repo, '.custom-hooks', 'pre-commit'), '#!/bin/sh\n# fetchproof commit gate - POSIX sh wrapper around bin/gate.mjs.\n');
  const warned = find(gateHealth(nested, { env, gitPaths: { ...gitPaths, cwd: nested }, record: false }), 'gate-hand-on');
  assert.ok(warned, 'a second kit at a relative path was not reported');
  assert.match(warned.detail, /another copy of this kit/);
});

// --- whose pre-commit is it? ------------------------------------------------------

test('a pre-commit in SOMEBODY ELSE\'S tree is foreign, not current', async () => {
  // The edit gate has checked this since a registration on this machine named our hook in
  // a different checkout of a different implementation. The commit gate was left asking
  // only whether SOME executable pre-commit existed at core.hooksPath - and that setting is
  // a single machine-wide value that any other program or script can set, so the
  // substitution is if anything likelier here than there.
  const { commitGateState } = await import('../lib/doctor.mjs');
  const kitHome = tempDir('fetchproof-home-');
  const foreign = tempDir('fetchproof-husky-');
  writeText(path.join(kitHome, 'githooks', 'pre-commit'), '#!/bin/sh\n# ours\n');
  writeText(path.join(foreign, 'pre-commit'), '#!/bin/sh\n# husky\n');
  // Executable, or on Linux `current` is never reachable. Windows returns ok for any file
  // that exists, which is exactly why the first version of this test passed locally and
  // failed in CI - the platform decided whether the assertion meant anything.
  fs.chmodSync(path.join(kitHome, 'githooks', 'pre-commit'), 0o755);
  fs.chmodSync(path.join(foreign, 'pre-commit'), 0o755);

  const ours = commitGateState({ hooksPath: path.join(kitHome, 'githooks'), kitHome });
  assert.equal(ours.state, 'current');

  const theirs = commitGateState({ hooksPath: foreign, kitHome });
  assert.equal(theirs.state, 'foreign', 'an executable hook from another tree must not read as the kit\'s gate');
  assert.equal(theirs.expected, path.join(kitHome, 'githooks'), 'and it must say which path it expected');
});

test('OUR hooksPath with no pre-commit in it is unusable, not foreign', async () => {
  // The two failures want different fixes, so they must not collapse into one word.
  const { commitGateState } = await import('../lib/doctor.mjs');
  const kitHome = tempDir('fetchproof-home2-');
  const state = commitGateState({ hooksPath: path.join(kitHome, 'githooks'), kitHome });
  assert.equal(state.state, 'unusable');
  assert.equal(state.mode.reason, 'missing');
});

test('ownership is decided before executability, so the fix is never chmod on a stranger\'s hook', async () => {
  // The ordering the first version got wrong: mode first meant a foreign hook that happened
  // to be non-executable reported `unusable`, carrying `chmod +x` as the remedy - repairing
  // somebody else's gate, and leaving this one exactly as absent. Whose it is survives;
  // whether it runs matters only once it is ours.
  const { commitGateState } = await import('../lib/doctor.mjs');
  const kitHome = tempDir('fetchproof-home3-');
  const foreign = tempDir('fetchproof-husky3-');
  writeText(path.join(foreign, 'pre-commit'), '#!/bin/sh\n# husky, and not executable\n');
  try { fs.chmodSync(path.join(foreign, 'pre-commit'), 0o644); } catch { /* windows */ }

  assert.equal(commitGateState({ hooksPath: foreign, kitHome }).state, 'foreign');
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 10: pre-merge-commit and pre-applypatch run the
// gate for a merge's commit and for git am's (ADR-0277), and git skips a hook it cannot execute as it skips pre-commit;
// doctor asked pre-commit alone, so with every hook 0644 its `chmod +x .../pre-commit` made it say "current" while merges
// and git am went unjudged. All three are asked, and the fix names each one git would skip. The modes are stood in for as
// a POSIX host reads them, so the rule is checked on every host.
test('doctor asks pre-merge-commit and pre-applypatch for their executable bit too, and its fix names each', async () => {
  const { commitGateState } = await import('../lib/doctor.mjs');
  const kitHome = tempDir('fetchproof-home-modes-');
  const dir = path.join(kitHome, 'githooks');
  for (const name of ['pre-commit', 'pre-merge-commit', 'pre-applypatch']) writeText(path.join(dir, name), '#!/bin/sh\n');
  const asked = (modes) => {
    const realStat = fs.statSync;
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    fs.statSync = function stat(p, ...rest) {
      const st = realStat.call(this, p, ...rest);
      const name = path.basename(String(p));
      if (!st || path.resolve(path.dirname(String(p))) !== path.resolve(dir) || !(name in modes)) return st;
      return new Proxy(st, { get: (target, key) => (key === 'mode' ? (target.mode & ~0o777) | modes[name] : Reflect.get(target, key)) });
    };
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
    try {
      return commitGateState({ hooksPath: dir, kitHome });
    } finally {
      fs.statSync = realStat;
      Object.defineProperty(process, 'platform', platform);
    }
  };
  const two = asked({ 'pre-commit': 0o755, 'pre-merge-commit': 0o644, 'pre-applypatch': 0o644 });
  assert.equal(two.state, 'unusable', 'doctor said current with the hooks of a merge and of git am not executable');
  assert.deepEqual((two.unusable ?? []).map((m) => path.basename(m.file)), ['pre-merge-commit', 'pre-applypatch']);
  const each = String(two.fix ?? '').split(' && ');
  assert.ok(each.length === 2 && each[0].startsWith('chmod +x ') && each[0].includes(path.join(dir, 'pre-merge-commit'))
    && each[1].startsWith('chmod +x ') && each[1].includes(path.join(dir, 'pre-applypatch')), `the fix: ${two.fix}`);
  const all = asked({ 'pre-commit': 0o644, 'pre-merge-commit': 0o644, 'pre-applypatch': 0o644 });
  assert.equal((all.unusable ?? []).length, 3, 'doctor named fewer hooks than git would skip');
  assert.equal(asked({ 'pre-commit': 0o755, 'pre-merge-commit': 0o755, 'pre-applypatch': 0o700 }).state, 'current');
});

// ADR-0312: the commit hook reads the mark and every command the config, so doctor names a machine where they differ, and how to end it.
test('doctor warns where the mark the commit hook reads and the config differ, either way, and is silent where they agree', () => {
  for (const [failOpen, marked, said, fix] of [
    [true, true, /says fail-open, and the commit hook still blocks/, /install-hooks\.mjs"? --fail-open/],
    [false, false, /says fail-closed, and the commit hook does not know/, /install-hooks\.mjs"? --fail-closed/],
    [true, false], [false, true],
  ]) {
    const { dir, env } = machine({ config: { failOpen } });
    const at = { ...env, FETCHPROOF_HOME: path.join(dir, 'fetchproof') };
    if (marked) writeText(path.join(dir, 'fetchproof.fail-closed'), '');
    const finding = find(machineHealth({ env: at, probe: READY }), 'posture-mark');
    if (!said) { assert.equal(finding, undefined, JSON.stringify(finding)); continue; }
    assert.equal(finding?.severity, 'warn', `failOpen ${failOpen}, marked ${marked}: ${JSON.stringify(finding)}`);
    assert.match(finding.detail, said);
    assert.match(finding.fix, fix);
  }
});

// The same finding, the install's half: install-hooks made pre-commit executable alone, so the hooks of a merge and of git
// am stayed as a backup restore left them. It makes all three executable (installer.mjs, JUDGING_HOOKS). Real modes:
// Windows has no executable bit to set, and git runs a hook there whatever its mode, so there the install says so and
// doctor asks for no chmod (the phase-2 review of the tests and harness, round 6, 2026-12-23, finding 1: this was UNSUP there).
test('install-hooks makes all three judging hooks executable', () => {
  requireGit('an install of the commit gate');
  const { env } = machine();
  const kitHome = tempDir('fetchproof-home-chmod-');
  const names = ['pre-commit', 'pre-merge-commit', 'pre-applypatch'];
  for (const name of names) {
    fs.mkdirSync(path.join(kitHome, 'githooks'), { recursive: true });
    fs.copyFileSync(path.join(KIT_ROOT, 'githooks', name), path.join(kitHome, 'githooks', name));
    fs.chmodSync(path.join(kitHome, 'githooks', name), 0o644);
  }
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(kitHome, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const installed = installCommitGate({ kitHome, env, gitPaths, cwd: kitHome });
  assert.equal(installed.ok, true, installed.reason);
  if (process.platform === 'win32') {
    assert.equal(installed.executable.reason, 'no-executable-bit-on-this-platform');
    assert.equal(doctorLib.commitGateState({ hooksPath: installed.hooksPath, kitHome }).state, 'current', 'doctor called hooks git runs unusable');
    return;
  }
  for (const name of names) {
    assert.ok(fs.statSync(path.join(kitHome, 'githooks', name)).mode & 0o111, `${name} was left without its executable bit`);
  }
});

// --- deploy mirrors, it does not merge --------------------------------------------

/** An earlier version of the kit, installed at `target`: the files every version has shipped, and `files`, `{ rel: text }`. */
async function installEarlier(target, files, env) {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-earlier-');
  const shipped = Object.fromEntries(['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs'].map((rel) => [rel, '// an earlier kit\n']));
  for (const [rel, text] of Object.entries({ ...shipped, ...files })) writeText(path.join(source, ...rel.split('/')), text);
  assert.equal(deploy({ from: source, kitHome: target, env }).ok, true);
}

test('deploy MIRRORS: a file the source no longer ships is removed from the deployed tree', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src-');
  const target = tempDir('fetchproof-dst-');

  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  writeText(path.join(source, 'recipes', 'kept.md'), '# kept\n');

  // The deployed tree still holds a previous version's files.
  const env = { ...process.env, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json'), FETCHPROOF_INSTALL_STATE: path.join(tempDir(), 'install.json') };
  await installEarlier(target, {
    'lib/release-validator.mjs': 'export const old = true;\n',
    'recipes/retired-recipe.md': '# from a kit that was replaced\n',
    'schemas/old/old.schema.json': '{}\n',
  }, env);
  const result = deploy({ from: source, kitHome: target, env });

  assert.equal(fs.existsSync(path.join(target, 'lib', 'release-validator.mjs')), false,
    'a module from the previous implementation must not survive an update');
  assert.equal(fs.existsSync(path.join(target, 'recipes', 'retired-recipe.md')), false,
    'decompose --recipes listed ten recipes, half from a kit that no longer existed');
  assert.equal(fs.existsSync(path.join(target, 'schemas')), false, 'and an emptied directory goes too');
  assert.equal(readText(path.join(target, 'lib', 'core.mjs')), 'export const a = 1;\n', 'what IS shipped is updated');
  assert.ok(fs.existsSync(path.join(target, 'recipes', 'kept.md')));

  assert.ok(result.pruned.includes('lib/release-validator.mjs'), 'and the pruning is reported, not silent');
  assert.ok(result.pruned.includes('recipes/retired-recipe.md'));
});

// Found 2026-09-29 (Arena break test): `install --dry-run` on a machine with no prior install
// said "would prune" three retired files that were not there, and never named a stale file a
// real deploy's mirror would remove. A preview names what the deploy would actually do. The three
// went whatever they held, though no version of the kit was ever committed with a file at those
// names: one of the operator's own there was removed as a file the kit wrote (the phase-2 review
// of the install, 2026-12-25, finding 13).
test('deploy --dry-run names exactly what a real deploy would prune, and nothing else', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src-');
  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  const env = { ...process.env, FETCHPROOF_INSTALL_STATE: path.join(tempDir(), 'install.json') };

  const fresh = path.join(tempDir('fetchproof-dst-'), 'never-installed');
  assert.deepEqual(deploy({ from: source, kitHome: fresh, env, dryRun: true }).prune, [],
    'nothing is deployed there, so nothing would be pruned');

  const stale = tempDir('fetchproof-dst-');
  await installEarlier(stale, { 'lib/gone.mjs': 'old\n' }, env);
  const mine = path.join(stale, 'lib', 'cli.mjs');
  writeText(mine, 'my own\n');
  const preview = deploy({ from: source, kitHome: stale, env, dryRun: true }).prune.sort();
  assert.ok(fs.existsSync(path.join(stale, 'lib', 'gone.mjs')), 'a dry run removes nothing');
  const real = deploy({ from: source, kitHome: stale, env }).pruned.sort();
  assert.deepEqual(preview, real, 'the preview and the deploy disagree about what is pruned');
  assert.ok(real.includes('lib/gone.mjs') && !real.includes('lib/cli.mjs'), `${real}`);
  assert.equal(fs.readFileSync(mine, 'utf8'), 'my own\n');
});

// Found 2026-10-01 (break-test, PR #182): the mirror removes whatever the kit does not ship, and
// it asked nothing of the folder first. FETCHPROOF_HOME pointed at a folder of somebody's own
// files - a typo, a parent folder, a shared tools directory - had them deleted (3 of 4 in the
// report). A folder that is not a kit deployment is refused, and nothing in it is touched.
test('deploy refuses to mirror into a folder of other files, and touches nothing there', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src-');
  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  writeText(path.join(source, 'README.md'), '# kit\n');
  const env = { ...process.env, FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-state-'), 'install.json') };

  const theirs = tempDir('fetchproof-theirs-');
  const files = ['notes.txt', 'README.md', 'photos/cat.jpg', 'lib/util.js'];
  for (const rel of files) writeText(path.join(theirs, ...rel.split('/')), `${rel}\n`);

  for (const dryRun of [true, false]) {
    const result = deploy({ from: source, kitHome: theirs, env, dryRun });
    assert.equal(result.ok, false, `dryRun=${dryRun}: a folder of other files was mirrored into`);
    assert.match(result.refused, /not a kit deployment/);
    assert.match(result.refused, new RegExp(theirs.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')), 'the refusal names the folder');
  }
  for (const rel of files) assert.equal(readText(path.join(theirs, ...rel.split('/'))), `${rel}\n`, `${rel} was changed or deleted`);
  assert.equal(fs.existsSync(path.join(theirs, 'lib', 'core.mjs')), false, 'the kit was written into it anyway');

  // A project of somebody's own that happens to have a lib/core.mjs is not a kit: one common file
  // name took a project for a deployment, and its src/app.js was pruned (found 2026-10-01).
  const project = tempDir('fetchproof-project-');
  writeText(path.join(project, 'lib', 'core.mjs'), 'export const theirs = 1;\n');
  writeText(path.join(project, 'src', 'app.js'), 'app\n');
  assert.equal(deploy({ from: source, kitHome: project, env, dryRun: true }).ok, false, 'a project with a lib/core.mjs was taken for a kit');
  assert.equal(deploy({ from: source, kitHome: project, env }).ok, false);
  assert.equal(readText(path.join(project, 'src', 'app.js')), 'app\n');
  assert.equal(readText(path.join(project, 'lib', 'core.mjs')), 'export const theirs = 1;\n');

  // An empty folder, an absent one and an earlier deployment are all still deployed into.
  for (const target of [tempDir('fetchproof-empty-'), path.join(tempDir('fetchproof-new-'), 'kit')]) {
    assert.equal(deploy({ from: source, kitHome: target, env }).ok, true, `${target} was refused`);
  }
  const earlier = tempDir('fetchproof-old-');
  await installEarlier(earlier, { 'lib/gone.mjs': 'old\n' }, env);
  assert.equal(deploy({ from: source, kitHome: earlier, env }).ok, true, 'an earlier deployment was refused');
  assert.equal(fs.existsSync(path.join(earlier, 'lib', 'gone.mjs')), false, 'and is still mirrored');
});

// Found 2026-10-01: the refusal listed every file under the folder to count them - 1.6 s for /usr
// (77,000 files) here, and a home directory holds millions. It needs only a few to name.
test('refusing a folder reads only as much of it as the refusal names', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src-');
  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  const env = { ...process.env, FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-state-'), 'install.json') };
  const theirs = tempDir('fetchproof-theirs-');
  for (let i = 0; i < 40; i += 1) writeText(path.join(theirs, `folder-${i}`, 'file.txt'), `${i}\n`);

  const real = fs.readdirSync;
  let reads = 0;
  fs.readdirSync = (...args) => { reads += 1; return real(...args); };
  let result;
  try { result = deploy({ from: source, kitHome: theirs, env, dryRun: true }); } finally { fs.readdirSync = real; }
  assert.equal(result.ok, false);
  assert.ok(reads <= 5, `a refusal read ${reads} folders of the 41 there, to name a few files`);
});

test('install names a refused folder and exits 2', () => {
  const theirs = tempDir('fetchproof-theirs-');
  writeText(path.join(theirs, 'notes.txt'), 'mine\n');
  // Every machine path the installer could reach is a temp one, the skill roots included, so a
  // deploy that is NOT refused writes nowhere real.
  const state = tempDir('fetchproof-state-');
  const skills = path.join(state, 'skills');
  writeText(path.join(state, 'config.json'), `${JSON.stringify({ skillRoots: [skills] })}\n`);
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install.mjs')], {
    encoding: 'utf8',
    env: { ...process.env, FETCHPROOF_HOME: theirs, FETCHPROOF_CONFIG: path.join(state, 'config.json'), FETCHPROOF_INSTALL_STATE: path.join(state, 'install.json') },
  });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /not a kit deployment/);
  assert.equal(readText(path.join(theirs, 'notes.txt')), 'mine\n');
  assert.equal(fs.existsSync(skills), false, 'a refused deploy still installed the skill');
});

// #327: the install state's record of a deployment let the mirror into a folder that had lost
// all of the kit and gained the operator's own files - `notes.txt` was pruned as "retired". The
// record vouches only for a folder that still holds some of the kit.
test('a stale install record does not vouch for a reused folder that holds none of the kit', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src-');
  for (const rel of ['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs', 'README.md']) writeText(path.join(source, ...rel.split('/')), `// ${rel}\n`);
  const home = tempDir('fetchproof-stale-home-');
  const state = path.join(home, 'install.json');
  const env = { ...process.env, HOME: home, USERPROFILE: home, FETCHPROOF_CONFIG: path.join(home, 'absent.json'), FETCHPROOF_INSTALL_STATE: state };

  const reused = path.join(home, 'fetchproof');
  assert.equal(deploy({ from: source, kitHome: reused, env }).ok, true);
  fs.rmSync(reused, { recursive: true, force: true });
  writeText(path.join(reused, 'notes.txt'), 'secret\n');
  for (const dryRun of [true, false]) {
    const result = deploy({ from: source, kitHome: reused, env, dryRun });
    assert.equal(result.ok, false, `dryRun=${dryRun}: the stale record let the mirror into the operator's folder`);
    assert.match(result.refused, /not a kit deployment/);
    assert.match(result.refused, /records a deployment here, but the folder holds none of the kit's files - move those files out of it, or point FETCHPROOF_HOME at an empty folder/);
    // Deleting the record would not make the folder a kit's, and loses the hooks and bindings it holds.
    assert.doesNotMatch(result.refused, /remove the record/);
    assert.ok(result.refused.includes(state), 'the refusal does not name the stale record');
  }
  assert.equal(readText(path.join(reused, 'notes.txt')), 'secret\n', 'the operator\'s file was pruned');
  assert.equal(fs.existsSync(path.join(reused, 'lib', 'core.mjs')), false, 'the kit was written into it anyway');

  // A recorded deployment that lost a marker but kept the rest of the kit keeps ADR-0111's allowance.
  const damaged = path.join(home, 'damaged-kit');
  assert.equal(deploy({ from: source, kitHome: damaged, env }).ok, true);
  fs.rmSync(path.join(damaged, 'bin', 'gate.mjs'));
  writeText(path.join(damaged, 'lib', 'left-behind.mjs'), 'old\n');
  const repaired = deploy({ from: source, kitHome: damaged, env });
  assert.equal(repaired.ok, true, repaired.refused);
  assert.ok(fs.existsSync(path.join(damaged, 'bin', 'gate.mjs')), 'the lost marker was not restored');
  // A file the kit did not write is no file it retired (ADR-0305).
  assert.deepEqual([repaired.pruned, repaired.left], [[], [{ dir: damaged, files: ['lib/left-behind.mjs'] }]]);
});

test('deploy does NOT mirror a skill root - it holds other people\'s skills too', async () => {
  const { deploy } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-src2-');
  writeText(path.join(source, 'skill', 'SKILL.md'), '# research-first\n');
  const skillRoot = tempDir('fetchproof-skills-');
  writeText(path.join(skillRoot, 'someone-elses-skill', 'SKILL.md'), '# not ours\n');

  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: (() => {
      const f = path.join(tempDir('fetchproof-cfg-'), 'c.json');
      writeText(f, JSON.stringify({ skillRoots: [skillRoot] }));
      return f;
    })(),
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-state-'), 'install.json'),
  };
  deploy({ from: source, kitHome: tempDir('fetchproof-dst2-'), env });

  assert.ok(fs.existsSync(path.join(skillRoot, 'someone-elses-skill', 'SKILL.md')),
    'mirroring a shared skill root would delete skills the kit never owned');
});

// --- recorded is not current -------------------------------------------------------

/** A source tree and a deployment of it, with the drift the caller asks for. */
async function deployed({ stale = false, missing = false, orphan = false, skillStale = false } = {}) {
  const { deploy, deployedDrift } = await import('../lib/installer.mjs');
  const source = tempDir('fetchproof-drift-src-');
  const target = tempDir('fetchproof-drift-dst-');
  const skillRoot = tempDir('fetchproof-drift-skills-');
  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  writeText(path.join(source, 'bin', 'prior.mjs'), '// the step shipped this morning\n');
  writeText(path.join(source, 'skill', 'SKILL.md'), '# research-first\n\n3. Register your prior.\n');

  const cfg = path.join(tempDir('fetchproof-drift-cfg-'), 'c.json');
  writeText(cfg, JSON.stringify({ skillRoots: [skillRoot] }));
  const env = {
    ...process.env,
    FETCHPROOF_CONFIG: cfg,
    // Beside the deployment, never inside it - INSTALL_STATE_PATH is a SIBLING of
    // kitHome, and a fixture that put it within would report it as an orphan forever.
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-drift-state-'), 'install.json'),
  };
  if (orphan) writeText(path.join(source, 'lib', 'left-behind.mjs'), 'export const old = 1;\n');
  deploy({ from: source, kitHome: target, env });

  // Now the source moves on, or the deployment is damaged, which is the same thing.
  if (stale) writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 2;\n');
  if (missing) writeText(path.join(source, 'lib', 'brand-new.mjs'), 'export const b = 1;\n');
  if (orphan) fs.rmSync(path.join(source, 'lib', 'left-behind.mjs'));
  if (skillStale) writeText(path.join(source, 'skill', 'SKILL.md'), '# research-first\n\n3. Register your prior.\n4. Collect.\n');

  return { source, target, env, drift: () => deployedDrift({ from: source, kitHome: target, env }) };
}

test('a deployment that matches its source reports no drift', async () => {
  const { drift } = await deployed();
  assert.equal(drift().drifted, 0);
});

test('doctor sees a deployment that is merely RECORDED, not current', async () => {
  // The defect this replaces, measured on the real machine on 2026-09-22: the check read
  // the install STATE and stopped - "kit deployed <date>", pass, READY - while the deployed
  // kit was missing 119 files and carrying 38 stale ones, including a skill that described
  // a protocol without the step shipped that morning.
  //
  // An agent invoking the skill runs the DEPLOYED copy. So a health check that confirms an
  // install happened, and never that it matches, reports a machine as ready while every fix
  // since that install exists only in the repository.
  const { drift } = await deployed({ stale: true, missing: true });
  const d = drift();
  assert.ok(d.kit.changed.includes('lib/core.mjs'), 'a file whose bytes moved on is stale');
  assert.ok(d.kit.missing.includes('lib/brand-new.mjs'), 'a file added since the install is missing');
  assert.equal(d.drifted, 2);
});

test('a file the deployment kept and the source no longer ships is reported as orphaned', async () => {
  const { drift, target } = await deployed({ orphan: true });
  // One the kit never wrote is the operator's: an install leaves it, so it is no drift (ADR-0305).
  writeText(path.join(target, 'lib', 'mine.mjs'), 'export const mine = 1;\n');
  const d = drift();
  assert.deepEqual(d.kit.extra, ['lib/left-behind.mjs']);
  assert.equal(d.drifted, 1);
});

test('a stale SKILL is reported on its own, because that is what an agent reads', async () => {
  // The skill drifts independently of the kit: it is copied to a different root, and it is
  // the file that tells an agent what the protocol IS. A current kit under a stale skill is
  // a machine that has the fix and will not use it.
  const { drift } = await deployed({ skillStale: true });
  const d = drift();
  // The kit deployment CONTAINS skill/, so a moved SKILL.md legitimately shows in both.
  // What matters is that the skill root is reported on its own, by location.
  assert.deepEqual(d.kit.changed, ['skill/SKILL.md']);
  assert.equal(d.skills.length, 1);
  assert.deepEqual(d.skills[0].changed, ['SKILL.md']);
  assert.ok(d.drifted > 0, 'a stale skill alone is still drift');
});

test('the drift note names what moved and what to run', async () => {
  const { driftNote } = await import('../lib/installer.mjs');
  const { drift } = await deployed({ stale: true, missing: true });
  const note = driftNote(drift());
  assert.match(note, /1 missing/);
  assert.match(note, /1 stale/);
  assert.match(note, /lib\/(brand-new|core)\.mjs/, 'a count without an example is not actionable');
  assert.equal(driftNote({ drifted: 0 }), '', 'silence when it matches');
});

test('the drift check reports and never repairs', async () => {
  // A health check that quietly rewrote what it was measuring would erase the evidence of
  // the problem it just found, and `doctor` is documented read-only apart from one override
  // log. Pinned structurally rather than by phrasing.
  const { drift, target } = await deployed({ stale: true, missing: true });
  drift();
  assert.equal(fs.existsSync(path.join(target, 'lib', 'brand-new.mjs')), false,
    'deployedDrift installed the missing file instead of reporting it');
  assert.equal(readText(path.join(target, 'lib', 'core.mjs')), 'export const a = 1;\n',
    'deployedDrift overwrote the stale file instead of reporting it');
});

// #328: run inside a project bound with `install --into`, doctor checked only the personal root
// and said pass while the project's copy - the protocol a cloud session there reads - differed.
test('doctor inside a bound project compares the project\'s copy and names it when it differs', async () => {
  const { shippedSkills } = await import('../lib/installer.mjs');
  const { dir, env } = machine();
  const gitEnv = { ...env, HOME: dir, USERPROFILE: dir, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const project = tempDir('fetchproof-bound-project-');
  writeText(path.join(project, 'AGENTS.md'), '# a project\n');
  const skills = path.join(project, '.claude', 'skills');
  const bind = () => {
    fs.cpSync(path.join(KIT_ROOT, 'skill'), path.join(skills, 'research-first'), { recursive: true });
    for (const name of shippedSkills(KIT_ROOT)) fs.cpSync(path.join(KIT_ROOT, 'skills', name), path.join(skills, name), { recursive: true });
  };
  const projectSkill = (report) => report.findings.filter((x) => x.name === 'skill').find((x) => x.detail.includes(project));

  bind();
  const ask = () => projectSkill(runDoctor(project, { env: gitEnv, gitPaths: { env: gitEnv }, probe: READY, record: false }));
  assert.equal(ask()?.severity, 'pass', 'a bound copy that matches this tree was not reported');

  // Another version of the kit's, by the record a kit keeps beside the skills it wrote (ADR-0305): an older one an install would update,
  // and one of a newer kit, which it would leave. Then one the project edited since, which it would leave too.
  const says = [
    [{ revision: SKILLS_REVISION, text: 'another version\n' }, /, and STALE: /, /install\.mjs.* --into \.$/],
    [{ revision: SKILLS_REVISION + 1, text: 'another version\n' }, /was written by a newer kit than this one/, /^update the kit on this machine$/],
    [{ revision: SKILLS_REVISION, text: 'another version, edited here\n' }, /was edited since the kit wrote it/, /^to take the kit's, rename or remove .+install\.mjs.* --into \.$/],
  ];
  for (const [{ revision, text }, detail, fix] of says) {
    writeText(path.join(skills, 'research-first', 'SKILL.md'), text);
    writeText(path.join(skills, RECORD), JSON.stringify({ skills: { 'research-first': { revision, files: { 'SKILL.md': sha256('another version\n').slice(0, 12) } } } }));
    const found = ask();
    assert.equal(found?.severity, 'warn', 'the project\'s differing copy was not looked at');
    assert.ok(found.detail.includes(path.join(skills, 'research-first')), 'the stale copy is not named by path');
    assert.match(found.detail, detail);
    assert.match(found.fix, fix);
  }

  // One reached through a link, where an install writes nothing, is no stale one either (the phase-2 review of the install, 2026-12-25,
  // finding 1); with this tree's text there is nothing to say of it.
  const elsewhere = path.join(project, '.agents', 'research-first');
  const linkIn = (folder) => fs.symlinkSync(elsewhere, path.join(folder, 'research-first'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.rmSync(path.join(skills, 'research-first'), { recursive: true });
  writeText(path.join(elsewhere, 'SKILL.md'), 'another version\n');
  linkIn(skills);
  const other = ask();
  assert.equal(other.severity, 'warn');
  assert.match(other.detail, /is reached through a link, where an install writes nothing, and differs from this tree/);
  assert.match(other.fix, /^to take the kit's, remove the link, then .+install\.mjs.* --into \.$/);
  writeText(path.join(elsewhere, 'SKILL.md'), readText(path.join(KIT_ROOT, 'skill', 'SKILL.md')));
  const skillsWith = (root) => {
    writeText(path.join(dir, 'fetchproof.config.json'), JSON.stringify({ skillRoots: [root] }));
    return runDoctor(project, { env: gitEnv, gitPaths: { env: gitEnv }, probe: READY, record: false }).findings.filter((x) => x.name === 'skill');
  };
  const linked = path.join(dir, 'linked');
  fs.mkdirSync(linked);
  linkIn(linked);
  assert.deepEqual(skillsWith(linked).map((x) => [x.severity, x.detail.startsWith(path.join(linked, 'research-first'))]), [['pass', true], ['pass', false]]);

  // An edited personal copy is one an install leaves, not a stale one it would refresh (the review from six points of view, 2026-12-24, F-13).
  const personal = path.join(dir, 'personal');
  writeText(path.join(personal, 'research-first', 'SKILL.md'), '# mine\n');
  const mine = skillsWith(personal).find((x) => x.detail.startsWith(path.join(personal, 'research-first')));
  assert.equal(mine.severity, 'warn');
  assert.match(mine.detail, /was edited since the kit wrote it, or is not the kit's: an install leaves it as it is/);
  assert.match(mine.fix, /rename or remove .+install\.mjs/);

  // A project that binds nothing gets no project finding at all.
  const unbound = tempDir('fetchproof-unbound-project-');
  const plain = runDoctor(unbound, { env: gitEnv, gitPaths: { env: gitEnv }, probe: READY, record: false });
  assert.equal(plain.findings.some((x) => x.name === 'skill' && x.detail.includes(unbound)), false, 'a project that binds nothing was reported');
});

// --- a registration must point at the DEPLOYED kit, not merely name the hook ------

test('a registration naming our hook in SOMEBODY ELSE\'S tree is foreign, not current', () => {
  const foreignKit = path.join(tempDir('fetchproof-foreign-'), 'fetchproof');
  writeText(path.join(foreignKit, 'hooks', 'edit-gate.mjs'), '// another checkout entirely\n');
  const { env } = machine({
    settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "${path.join(foreignKit, 'hooks', 'edit-gate.mjs')}"` }] }] } },
  });

  assert.equal(settingsState({ env, kitHome: tempDir('fetchproof-deployed-') }), 'foreign',
    'this machine had exactly this: the gate that ran belonged to a different implementation');
});

test('a registration pointing at a hook that is not on disk is dangling', () => {
  const { env } = machine({
    settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: 'node "/gone/fetchproof/hooks/edit-gate.mjs"' }] }] } },
  });
  assert.equal(settingsState({ env, kitHome: tempDir('fetchproof-deployed2-') }), 'dangling',
    'ADR-0012: no registration may point at a hook file that no longer exists');
});

test('a registration pointing at the deployed kit is current', () => {
  const kitHome = tempDir('fetchproof-deployed3-');
  writeText(path.join(kitHome, 'hooks', 'edit-gate.mjs'), '// the deployed kit\n');
  const { env } = machine({
    settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "${path.join(kitHome, 'hooks', 'edit-gate.mjs')}"` }] }] } },
  });
  assert.equal(settingsState({ env, kitHome }), 'current');
});

test('doctor reports foreign and dangling as BLOCKERS, with the repair', async () => {
  const { runDoctor } = await import('../lib/doctor.mjs');
  const foreignKit = path.join(tempDir('fetchproof-foreign2-'), 'fetchproof');
  writeText(path.join(foreignKit, 'hooks', 'edit-gate.mjs'), '// elsewhere\n');
  const { env } = machine({
    settings: { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: `node "${path.join(foreignKit, 'hooks', 'edit-gate.mjs')}"` }] }] } },
  });

  const report = runDoctor(makePassingProject(), { env, probe: READY, record: false });
  const finding = find(report.findings, 'gate-edit');
  assert.equal(finding.severity, 'fail', 'green here means the operator believes a gate is installed that is not this one');
  assert.match(finding.detail, /OUTSIDE the deployed kit/);
  assert.match(finding.fix, /--edit-only/);
});

test('registeredPath reads the path out of a command, quoted or bare', async () => {
  const { registeredPath } = await import('../lib/installer.mjs');
  assert.equal(registeredPath('node "C:/a b/fetchproof/hooks/edit-gate.mjs"'), 'C:/a b/fetchproof/hooks/edit-gate.mjs');
  assert.equal(registeredPath('node /opt/kit/hooks/edit-gate.mjs'), '/opt/kit/hooks/edit-gate.mjs');
  assert.equal(registeredPath('node /opt/kit/hooks/other.mjs'), '');
  // The hook's own path, whatever stands before it, and under a retired name too.
  assert.equal(registeredPath('"C:/Program Files/nodejs/node.exe" "C:/a b/fetchproof/hooks/edit-gate.mjs" --x'), 'C:/a b/fetchproof/hooks/edit-gate.mjs');
  assert.equal(registeredPath(`node '/opt/kit/${RETIRED_EDIT_GATE_HOOKS[0]}'`), `/opt/kit/${RETIRED_EDIT_GATE_HOOKS[0]}`);
  // Where the command runs it, whatever it is run by, and else the program it is given to (the phase-2 review of the gates, the config and
  // the install, round 6, 2026-12-25, finding 10; ADR-0063, amended).
  const hook = '/opt/kit/hooks/edit-gate.mjs';
  for (const command of [hook, `FOO=1 node ${hook}`, `env FOO=1 /usr/bin/node --no-warnings ${hook}`, `node --import /opt/pre.mjs ${hook}`, `cd /opt && node ${hook}`, `sh -c 'node ${hook}'`, `cmd /c node ${hook}`,
    `bun run ${hook}`, `exec node ${hook} --x`, `/usr/bin/node-22 ${hook}`]) assert.equal(registeredPath(command), hook, command);
  for (const command of [`node /opt/guard.mjs --protect ${hook}`, `/opt/guard.mjs ${hook}`, `node --require /opt/pre.cjs /opt/guard.mjs ${hook}`]) assert.match(registeredPath(command), /^\/opt\/guard\.mjs$/, command);
});

// ---------------------------------------------------------------- the Node this machine runs
//
// docs/decisions/2026-09-27-node-support. The kit's requests on Node's fetch - keyless pages,
// SerpAPI searches, remote collection - use a configured proxy only on a Node with
// NODE_USE_ENV_PROXY: 22.21+ on the 22 line, 24.0+ after, never 23 (E-02, E-04). Measured: on
// 22.20.0 the fetch went around the proxy and got HTTP 403. Nothing told the operator; the
// error named no proxy.

const nodeFindings = (nodeVersion, extraEnv = {}, execArgv = []) => {
  const { env } = machine({ config: { role: 'collector' } });
  const scrubbed = { ...env };
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) delete scrubbed[key];
  return machineHealth({ env: { ...scrubbed, ...extraEnv }, probe: READY, nodeVersion, execArgv });
};

test('doctor warns when an explicit startup choice leaves the configured proxy off', () => {
  const configured = { HTTPS_PROXY: 'http://proxy.example:8080' };
  const proxyFinding = (env, execArgv = []) => find(nodeFindings('24.21.0', { ...configured, ...env }, execArgv), 'proxy');
  for (const value of ['0', 'true', 'yes', '', 'garbage']) {
    const finding = proxyFinding({ NODE_USE_ENV_PROXY: value });
    assert.equal(finding.severity, 'warn');
    assert.match(finding.detail, /NODE_USE_ENV_PROXY.*requests go direct/);
    assert.match(finding.fix, /unset NODE_USE_ENV_PROXY or set it to 1/);
  }
  assert.equal(proxyFinding({ NODE_USE_ENV_PROXY: '1' }).severity, 'pass');
  assert.equal(proxyFinding({ NODE_OPTIONS: '--use-env-proxy' }).severity, 'pass');
  assert.equal(proxyFinding({ NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: '--no-use-env-proxy' }).severity, 'warn');
  assert.equal(proxyFinding({ NODE_OPTIONS: '--no-use-env-proxy' }, ['--use-env-proxy']).severity, 'pass');
  assert.equal(proxyFinding({ NODE_OPTIONS: '--use-env-proxy' }, ['--no-use-env-proxy']).severity, 'warn');
});

test('behind a proxy, a Node that cannot use it is named, with the version to move to', () => {
  const old = find(nodeFindings('22.20.0', { HTTPS_PROXY: 'http://proxy.example:8080' }), 'proxy');
  assert.ok(old, 'a proxy is configured and doctor says nothing about whether Node can use it');
  assert.equal(old.severity, 'warn', 'the Firecrawl CLI has its own proxy handling; this is the fallback');
  assert.match(old.detail, /22\.20\.0/);
  // The floor the node finding beside it states: "Node 22.21 or later on the 22 line" took in 22.21.0
  // to 22.22.0, which send through a proxy and fail that finding (the phase-2 review of the
  // transports, round 2, 2026-11-14, F12).
  assert.match(old.fix, /22\.22\.1 or newer on the 22 line, Node 24\.13\.1 or newer on the 24 line, or Node 26/, `the operator is not told the version that fixes it: ${old.fix}`);
  assert.doesNotMatch(old.fix, /22\.21/, old.fix);
  assert.match(old.detail, /search requests/, 'the finding must name every path the proxy carries, not only the keyless one');
  assert.match(old.detail, /remote collection/);
  assert.equal(find(nodeFindings('23.11.1', { https_proxy: 'http://p:1' }), 'proxy').severity, 'warn', '23 never had the flag');
  for (const ok of ['22.21.0', '22.23.3', '24.0.0', '26.10.0']) {
    assert.equal(find(nodeFindings(ok, { https_proxy: 'http://p:1' }), 'proxy').severity, 'pass', `${ok} honours the proxy`);
  }
  assert.equal(find(nodeFindings('22.20.0'), 'proxy'), undefined, 'no proxy, nothing to say');
  // A value Node cannot parse crashes every fetch once the flag is on, so the kit leaves it off
  // and doctor says so - on every Node, since no version can use it (ADR-0047).
  const bad = find(nodeFindings('24.21.0', { HTTPS_PROXY: 'proxy.example:8080' }), 'proxy');
  assert.equal(bad.severity, 'warn', 'a proxy value Node cannot use was reported as working');
  assert.match(bad.detail, /cannot use/);
  assert.match(bad.fix, /http:\/\/proxy\.example:8080/);
  assert.equal(find(nodeFindings('24.21.0', { https_proxy: 'http://ok:1', HTTPS_PROXY: 'proxy.example:8080' }), 'proxy').severity, 'pass',
    'the lowercase variable wins when both are set (E-03), so the malformed one is never read');
  const secret = find(nodeFindings('24.21.0', { HTTPS_PROXY: 'user:hunter2@proxy.example:8080' }), 'proxy');
  assert.equal(`${secret.detail} ${secret.fix}`.includes('hunter2'), false, 'doctor printed a proxy password');
  for (const value of ['http://proxy.example:8080/path', 'http://proxy.example:8080?x=1', 'http://proxy.example:8080#fragment']) {
    const finding = find(nodeFindings('24.21.0', { HTTPS_PROXY: value }), 'proxy');
    assert.equal(finding.severity, 'warn', 'a non-origin proxy URL was reported as working');
    assert.match(finding.detail, /cannot use.*direct/);
    assert.match(finding.fix, /http:\/\/host:port/);
  }
});

// Independent audit 2026-11-04, U02: doctor named the first set of HTTPS_PROXY, https_proxy,
// HTTP_PROXY, http_proxy as the proxy carrying every request. HTTPS_PROXY=" " beside a working
// https_proxy was named as the proxy in use, and HTTPS_PROXY alone as carrying http:// requests,
// which Node's fetch sends direct. It now names what Node's fetch reads for each kind of request,
// which the browser route reads too (ADR-0213).
test('doctor names the proxy variable Node reads for each kind of request', () => {
  const finding = (env) => find(nodeFindings('24.21.0', env), 'proxy');
  const masked = finding({ HTTPS_PROXY: ' ', https_proxy: 'http://proxy.example:8080' });
  assert.equal(masked.severity, 'pass');
  assert.ok(masked.detail.startsWith('https_proxy is set'), `doctor named a variable Node never reads: ${masked.detail}`);
  assert.ok(!masked.detail.includes('HTTPS_PROXY'), masked.detail);
  const httpsOnly = finding({ HTTPS_PROXY: 'http://proxy.example:8080' }).detail;
  assert.ok(httpsOnly.includes('https requests through it') && httpsOnly.includes('http:// requests go direct'),
    `HTTPS_PROXY alone was reported as carrying http:// requests: ${httpsOnly}`);
  const split = finding({ HTTPS_PROXY: 'http://a.example:8080', HTTP_PROXY: 'http://b.example:3128' }).detail;
  assert.ok(split.startsWith('HTTPS_PROXY is set for https requests and HTTP_PROXY for http:// ones'), split);
  assert.equal(finding({ HTTP_PROXY: 'http://b.example:3128' }).detail, "HTTP_PROXY is set, and node 24.21.0 sends the kit's requests through it");
  const old = find(nodeFindings('22.20.0', { HTTPS_PROXY: ' ', https_proxy: 'http://proxy.example:8080' }), 'proxy');
  assert.ok(old.detail.startsWith('https_proxy is set, but'), `an old Node's warning named a variable Node would not read: ${old.detail}`);
});

// The fresh-eyes review of the transport fixes (2026-11-09), F3: with the browser route chosen and
// an https:// proxy, the proxy finding passed - Node's fetch can use that proxy - and doctor said
// READY, while the browser route's guard refused every render at its start (ADR-0198). The finding
// now warns in the refusal's own words, read from the environment as the guard child reads it; with
// NO_PROXY=* the guard reads no proxy, and another transport has no guard (ADR-0246).
test('with the browser route chosen, doctor warns of a proxy its guard refuses, in the refusal\'s words', () => {
  // The operator's own NO_PROXY is not this test's.
  const proxyFindings = (env) => nodeFindings('24.21.0', { no_proxy: undefined, NO_PROXY: undefined, ...env }).filter((x) => x.name === 'proxy');
  const [node, refused, ...more] = proxyFindings({ FETCHPROOF_TRANSPORT: 'browser', HTTPS_PROXY: 'https://user:s3cret@proxy.corp:8443' });
  assert.equal(node.severity, 'pass', 'Node\'s fetch can use an https:// proxy, and the line that says so stands');
  assert.ok(refused, 'doctor said nothing of the renders the browser route refuses');
  assert.equal(refused.severity, 'warn');
  assert.match(refused.detail, /^the browser transport \(FETCHPROOF_TRANSPORT\) refuses every render behind this proxy: the configured proxy https:\/\/proxy\.corp:8443 is not a plain-HTTP proxy/, refused.detail);
  assert.match(refused.detail, /It was read from HTTPS_PROXY, the first of https_proxy, HTTPS_PROXY, http_proxy, HTTP_PROXY that is set/);
  assert.match(refused.fix, /another transport/);
  assert.ok(!`${refused.detail} ${refused.fix}`.includes('s3cret'), 'doctor printed the proxy\'s password');
  assert.deepEqual(more, []);
  // An http proxy the guard cannot speak to beside a plain-HTTP https one, chosen in the machine
  // config: named by its variable, beside Node's own warning about it.
  const { env: configured } = machine({ config: { role: 'collector', transport: 'browser' } });
  const socks = machineHealth({ env: { ...configured, FETCHPROOF_TRANSPORT: undefined, no_proxy: undefined, NO_PROXY: undefined, HTTPS_PROXY: 'http://proxy.corp:3128', https_proxy: undefined, HTTP_PROXY: 'socks5://proxy.corp:1080', http_proxy: undefined },
    probe: READY, nodeVersion: '24.21.0', execArgv: [] }).filter((x) => x.name === 'proxy');
  assert.deepEqual(socks.map((x) => x.severity), ['warn', 'warn'], JSON.stringify(socks));
  assert.match(socks[1].detail, /^the browser transport \(machine config\) refuses every render behind this proxy: the configured proxy socks5:\/\/proxy\.corp:1080 .* It was read from HTTP_PROXY/, socks[1].detail);
  // Nothing to say where the guard would start the render, or where it does not run.
  for (const env of [
    { FETCHPROOF_TRANSPORT: 'browser', HTTPS_PROXY: 'https://proxy.corp:8443', NO_PROXY: '*' },
    { FETCHPROOF_TRANSPORT: 'browser', HTTPS_PROXY: 'http://proxy.corp:3128' },
    { FETCHPROOF_TRANSPORT: 'browser', HTTPS_PROXY: 'proxy.corp:3128' },
    { FETCHPROOF_TRANSPORT: 'http-keyless', HTTPS_PROXY: 'https://proxy.corp:8443' },
  ]) {
    const said = proxyFindings(env);
    assert.ok(said.length && said.every((x) => !x.detail.startsWith('the browser transport')), `${JSON.stringify(env)}: ${JSON.stringify(said)}`);
  }
});

// The phase-2 review of the transports, round 2 (2026-11-14), F1 and F2: a proxy value with a carriage
// return or a line feed in it, or a % in its user name or password that begins no escape, passed -
// "node sends the kit's requests through it" - while Node refused it and every keyless fetch died, the
// first quoting the password into the ledger. Each warns now, by its cause, with the remedy for that
// cause and never the password.
// A line end is the http pair's here: the https pair's is the next test's (round 3, F8). And the requests that go direct
// are named: the browser route's guard reads past a line end, and used the proxy "the kit's requests" went around.
test('doctor warns of a proxy value Node refuses, by its cause, with that cause\'s remedy and never the password', () => {
  const password = 'plain-fake-pass';
  const CR = String.fromCharCode(13);
  for (const [name, value, why, fix] of [
    ['HTTP_PROXY', `http://fpuser:${password}@proxy.corp:3128${CR}`, /\(it holds a carriage return or a line feed, which Node refuses in a proxy URL\)/,
      /^remove the carriage return or line feed from HTTP_PROXY/],
    ['HTTPS_PROXY', 'http://fpuser:50%off@proxy.corp:3128', /\(its user name or password holds a % that begins no percent-escape, which Node cannot decode\)/,
      /^write each % in the user name or password of HTTPS_PROXY as %25$/],
  ]) {
    const finding = find(nodeFindings('24.21.0', { [name]: value }), 'proxy');
    assert.equal(finding.severity, 'warn', `${JSON.stringify(value)} was reported as working: ${finding.detail}`);
    assert.ok(finding.detail.startsWith(`${name} is set to a value Node cannot use as a proxy `), finding.detail);
    assert.match(finding.detail, why, finding.detail);
    assert.ok(finding.detail.endsWith(' - keyless pages, search requests and remote collection go direct'), finding.detail);
    assert.match(finding.fix, fix, finding.fix);
    assert.ok(!`${finding.detail} ${finding.fix}`.includes(password), 'doctor printed the proxy password');
  }
});

// The phase-2 review of the transports, round 3 (2026-11-15), F8: a line end in HTTPS_PROXY was "a value Node cannot use as
// a proxy - the kit's requests go direct", and the kit left the proxy off, while Node's fetch reads the https pair past
// one and used it: the keyless route went direct around a proxy that worked. The fetching children use it now; only a
// command that sets up its own proxy - remote collection - is refused it by Node, and doctor says that.
// Round 4 of that review (2026-11-26), F6, a regression of the fix: "Node refuses it where a command sets up its own proxy"
// is untrue on 22.22.1 on and 24.13.x, where a command's setup is the kit's restart under the switch, which reads past the
// line end - the kit leaves the value off there by its own reading - and "remote collection goes direct" is untrue under
// the operator's own switch, where no command sets a proxy up and remote collection uses it. Said per who leaves it off.
test('a line end in HTTPS_PROXY is named as sending remote collection direct, and pages and searches as not affected', () => {
  const password = 'plain-fake-pass';
  const [CR, LF] = [String.fromCharCode(13), String.fromCharCode(10)];
  const said = (name) => `${name} holds a carriage return or a line feed - keyless pages and search requests are not affected, Node's fetch `
    + 'reading the value without it, but a command that sets up its own proxy leaves it off (Node refuses it there from 24.14 on the 24 line, and on 26), '
    + 'so remote collection goes direct';
  for (const nodeVersion of ['24.21.0', '24.13.1', '22.22.1']) {
    for (const [name, end] of [['HTTPS_PROXY', CR], ['https_proxy', LF], ['HTTPS_PROXY', `${CR}${LF}`]]) {
      const finding = find(nodeFindings(nodeVersion, { [name]: `http://fpuser:${password}@proxy.corp:3128${end}` }), 'proxy');
      assert.equal(finding.severity, 'warn', finding.detail);
      assert.equal(finding.detail, said(name), `${nodeVersion}: ${finding.detail}`);
      assert.doesNotMatch(finding.detail, /Node refuses it where/, 'Node does not refuse it where a command restarts under the switch');
      assert.match(finding.fix, new RegExp(`^remove the carriage return or line feed from ${name} `), finding.fix);
      assert.ok(!`${finding.detail} ${finding.fix}`.includes(password), 'doctor printed the proxy password');
    }
  }
  // Under the operator's own switch no command sets a proxy up: remote collection uses the value, and the finding passes.
  for (const [env, execArgv] of [[{ NODE_USE_ENV_PROXY: '1' }, []], [{ NODE_OPTIONS: '--use-env-proxy' }, []], [{}, ['--use-env-proxy']]]) {
    const finding = find(nodeFindings('24.21.0', { HTTPS_PROXY: `http://proxy.corp:3128${CR}`, ...env }, execArgv), 'proxy');
    assert.equal(finding.severity, 'pass', `${JSON.stringify(env)} ${execArgv}: ${finding.detail}`);
    assert.match(finding.detail, /^HTTPS_PROXY is set, and node 24\.21\.0 sends the kit's https requests through it/, finding.detail);
    assert.doesNotMatch(finding.detail, /remote collection goes direct/, finding.detail);
  }
  // A Node that cannot use a proxy at all, or a startup choice that leaves it off, is said first, as before.
  assert.match(find(nodeFindings('22.20.0', { HTTPS_PROXY: `http://proxy.corp:3128${CR}` }), 'proxy').detail, /^HTTPS_PROXY is set, but node 22\.20\.0 cannot send requests through it/);
  assert.match(find(nodeFindings('24.21.0', { HTTPS_PROXY: `http://proxy.corp:3128${CR}`, NODE_USE_ENV_PROXY: '0' }), 'proxy').detail, /^NODE_USE_ENV_PROXY is set to a value other than 1/);
});

// The same review, round 4, F9: a line end beside another cause - no scheme, a raw % in the credential, a path - was warned
// of as the line end alone, with its removal as the fix; the fetching children read the https pair past a line end, so
// with it removed the keyless route was still left off, and only the next run named the cause. The why is the cause the
// value is left off for, as each reader reads it, and the fix names every step at once.
test('a proxy value with a line end beside another cause is warned of by that cause, and the fix names every step', () => {
  const CR = String.fromCharCode(13);
  const lineEnd = (name) => `remove the carriage return or line feed from ${name} - a file with Windows line endings, or a pasted line, leaves one`;
  for (const [value, why, fix] of [
    [`proxy.corp:3128${CR}`, 'it takes an http:// or https:// URL', 'write HTTPS_PROXY as http://proxy.corp:3128'],
    [`http://fpuser:50%off@proxy.corp:3128${CR}`, 'its user name or password holds a % that begins no percent-escape, which Node cannot decode',
      'write each % in the user name or password of HTTPS_PROXY as %25'],
    [`http://proxy.corp:3128/x${CR}`, 'it takes an http:// or https:// URL', 'write HTTPS_PROXY as http://host:port'],
  ]) {
    const finding = find(nodeFindings('24.21.0', { HTTPS_PROXY: value }), 'proxy');
    assert.equal(finding.severity, 'warn');
    assert.equal(finding.detail, `HTTPS_PROXY is set to a value Node cannot use as a proxy (${why}) - keyless pages, search requests and remote collection go direct`);
    assert.equal(finding.fix, `${fix}, and ${lineEnd('HTTPS_PROXY')}`);
    assert.ok(!finding.fix.includes('50%off'), 'doctor printed the password');
  }
  // In the http pair the line end is a cause for every reader, and is named beside the other.
  const http = find(nodeFindings('24.21.0', { HTTP_PROXY: `proxy.corp:3128${CR}` }), 'proxy');
  assert.equal(http.detail, 'HTTP_PROXY is set to a value Node cannot use as a proxy (it takes an http:// or https:// URL, and it holds a carriage return '
    + 'or a line feed, which Node refuses in a proxy URL) - keyless pages, search requests and remote collection go direct');
  assert.equal(http.fix, `write HTTP_PROXY as http://proxy.corp:3128, and ${lineEnd('HTTP_PROXY')}`);
});

// The same review, round 4, F5: a SOCKS proxy was "a value Node cannot use as a proxy (it takes an http:// or https:// URL)",
// with the fix "write HTTPS_PROXY as http://host:port" - an HTTP proxy the network may not have - though Node's fetch reads a
// socks5:// one from 24.14.1 on the 24 line and on 26, as experimental. The kit leaves it off by its own choice, and says so.
test('a SOCKS proxy is named as one the kit leaves off, not as one Node cannot use, and no http:// spelling is made up for it', () => {
  for (const value of ['socks5://fpuser:plain-fake-pass@127.0.0.1:1080', 'socks://127.0.0.1:1080', 'socks5h://127.0.0.1:1080', 'socks4://127.0.0.1:1080']) {
    for (const name of ['HTTPS_PROXY', 'HTTP_PROXY']) {
      const finding = find(nodeFindings('24.21.0', { [name]: value }), 'proxy');
      assert.equal(finding.severity, 'warn', `${value}: ${finding.detail}`);
      assert.equal(finding.detail, `${name} names a SOCKS proxy, which the kit leaves off (Node's fetch reads a socks5:// one from 24.14.1 on the 24 line `
        + 'and on 26, and calls that support experimental) - keyless pages, search requests and remote collection go direct');
      assert.equal(finding.fix, `name an http:// or https:// proxy in ${name} if the network has one - the kit sends its requests through no other kind`);
      assert.ok(!`${finding.detail} ${finding.fix}`.includes('plain-fake-pass'), 'doctor printed the password');
    }
  }
});

// The same review, F10, a regression of the fix for F3 of the fresh-eyes review: with the browser
// route chosen, the guard's refusal of a % that begins no escape was given the remedy for a scheme -
// "name the proxy's http:// address in that variable", an address it already was - and named no
// variable. The remedy is for the refusal's own cause, in the variable the guard read.
test('the browser route\'s proxy warning gives the remedy for the refusal\'s cause, in the variable it was read from', () => {
  const browserWarning = (env) => nodeFindings('24.21.0', { FETCHPROOF_TRANSPORT: 'browser', no_proxy: undefined, NO_PROXY: undefined, ...env })
    .filter((x) => x.name === 'proxy').find((x) => x.detail.startsWith('the browser transport'));
  const percent = browserWarning({ HTTPS_PROXY: 'http://u:50%off@proxy.corp:3128' });
  assert.ok(percent, 'the browser route\'s refusal went unsaid');
  assert.match(percent.fix, /^write each % in the user name or password of HTTPS_PROXY as %25, or collect with another transport/, percent.fix);
  assert.doesNotMatch(percent.fix, /http:\/\/ address|that variable/, percent.fix);
  // The scheme the guard cannot speak to keeps the http:// remedy, named with its variable.
  const tls = browserWarning({ HTTPS_PROXY: 'https://proxy.corp:8443' });
  assert.match(tls.fix, /^name the proxy's http:\/\/ address in HTTPS_PROXY if it has one, or collect with another transport/, tls.fix);
});

// The phase-2 review of the transports, round 3 (2026-11-15), F11: a scheme-less proxy whose password holds a raw % -
// `fpuser:50%off@proxy.corp:3128` - was told only "write HTTPS_PROXY as http://host:port", Node's remedy for the value's
// shape and not the guard's cause: written with its credential the guard refused it again, and only then named %25;
// written as the template, the credential was gone. The %25 remedy is given always, the http:// form beside it with the
// credential's place kept.
test('the browser route\'s warning for a scheme-less proxy with a raw % in its credential names %25, and keeps the credential\'s place', () => {
  const browserWarning = (env) => nodeFindings('24.21.0', { FETCHPROOF_TRANSPORT: 'browser', no_proxy: undefined, NO_PROXY: undefined, ...env })
    .filter((x) => x.name === 'proxy').find((x) => x.detail.startsWith('the browser transport'));
  const bare = browserWarning({ HTTPS_PROXY: 'fpuser:50%off@proxy.corp:3128' });
  assert.ok(bare, 'the browser route\'s refusal went unsaid');
  assert.match(bare.fix, /^write each % in the user name or password of HTTPS_PROXY as %25, and write HTTPS_PROXY as http:\/\/user:password@host:port, or collect with another transport/, bare.fix);
  assert.ok(!`${bare.detail} ${bare.fix}`.includes('50%off'), 'doctor printed the password');
});

// The same review, F4: a `firecrawl --status` stopped at its 120 s deadline - an API that accepts and
// stalls - read as "not authenticated", with `firecrawl login` as the fix, for a CLI that was logged
// in; and the run then labelled it anonymous. The stop reaches doctor now, named in its own words,
// and the transport line fails as the run refuses.
test('a Firecrawl status check stopped at its deadline is named so, never "not authenticated" with firecrawl login', () => {
  const bin = path.join(tempDir('fp-doctor-fc-'), process.platform === 'win32' ? 'firecrawl.exe' : 'firecrawl');
  fs.writeFileSync(bin, '');
  fs.chmodSync(bin, 0o755);
  const stalled = () => ({ status: null, signal: 'SIGTERM', error: Object.assign(new Error('spawnSync firecrawl ETIMEDOUT'), { code: 'ETIMEDOUT' }), stdout: '', stderr: '' });
  const status = () => firecrawlLib.status({ execFn: (argv, opts) => firecrawlLib.exec(argv, { ...opts, env: { PATH: path.dirname(bin) }, spawn: stalled }) });
  const probe = () => probeFirecrawl({ cache: false, cliVersion: () => TESTED_CLI_VERSION, status });
  const collector = machineHealth({ env: machine({ config: { role: 'collector' } }).env, probe });
  const auth = find(collector, 'firecrawl-auth');
  assert.equal(auth.severity, 'fail');
  assert.match(auth.detail, /^the CLI did not say whether it is logged in: the Firecrawl CLI gave no answer within 120s/, auth.detail);
  assert.doesNotMatch(`${auth.detail} ${auth.fix}`, /not authenticated|firecrawl login/, `${auth.detail} | ${auth.fix}`);
  assert.match(auth.fix, /firecrawl --status/, auth.fix);
  const transport = find(collector, 'transport');
  assert.equal(transport.severity, 'fail');
  assert.match(transport.detail, /did not say whether it is logged in/, transport.detail);
  assert.doesNotMatch(transport.detail, /anonymous/, transport.detail);
  // A builder does not collect: told, not failed.
  const builder = machineHealth({ env: machine({ config: { role: 'builder' } }).env, probe });
  assert.equal(find(builder, 'firecrawl-auth').severity, 'pass');
  assert.equal(find(builder, 'transport').severity, 'info');
});

// Fable's review, 2026-12-24, F-24: the kit's config was renamed with the kit, and an upgrade that skipped the CHANGELOG's steps made a
// builder a collector, and both gates softer than their operator had set them, without a word. The fix is the rename: a command that set
// role, posture and mode again was given here, and what it made held none of the other settings and ended this warning (the phase-2 review
// of the machine config, 2026-12-25, finding 22).
test('a machine config under the kit\'s old name is named, and the fix is to rename it, whatever it says', () => {
  const { dir, env: given } = machine();
  const env = { ...given, FETCHPROOF_CONFIG: path.join(dir, 'config', 'fetchproof.config.json') };
  const old = path.join(dir, 'config', 'research-kit.config.json');
  const said = () => machineHealth({ env, probe: READY }).filter((f) => f.name === 'machine-config' && f.severity !== 'pass');
  assert.deepEqual(said(), []);
  for (const config of [{ role: 'builder', failOpen: false, editGate: { mode: 'hard-block' }, evidencePolicy: 'strict' }, { role: 'collector' }]) {
    writeText(old, JSON.stringify(config));
    const [found, ...more] = said();
    assert.deepEqual([found?.severity, found?.fix, more], ['warn', `rename it to ${env.FETCHPROOF_CONFIG}`, []]);
    assert.ok(found.detail.startsWith(`${old} is this kit's configuration under its old name, and nothing reads it`), found.detail);
    assert.doesNotMatch(found.detail, /set its role/);
  }
  // Renamed, there is nothing to say.
  fs.renameSync(old, env.FETCHPROOF_CONFIG);
  assert.deepEqual(said(), []);
});

test('doctor reports the Node line: supported, odd and short-lived, or below the floor', () => {
  assert.equal(find(nodeFindings('24.21.0'), 'node').severity, 'pass');
  const odd = find(nodeFindings('25.9.0'), 'node');
  assert.equal(odd.severity, 'warn', 'an odd line below 27 is never LTS and ends after six months');
  assert.match(`${odd.detail} ${odd.fix}`, /24|26/);
  assert.equal(find(nodeFindings('27.0.0'), 'node').severity, 'pass', 'from 27 every line goes LTS');
  assert.equal(find(nodeFindings('21.7.3'), 'node').severity, 'fail', 'below the floor the kit does not run');
  // Found 2026-10-11 (#282, ADR-0159): 22.13.0 through 22.22.0 decode windows-1252 as Latin-1
  // (nodejs/node#60888), so a page's euro signs and curly quotes are captured as C1 controls
  // with no warning, and the suite's G7 tests go red. Measured: 22.12.0 right, 22.13.0 and
  // 22.21.0 and 22.22.0 wrong, 22.22.1 and 22.22.3 and 22.23.0 and 22.23.3 right.
  for (const bad of ['22.13.0', '22.21.0', '22.22.0']) {
    const line = find(nodeFindings(bad), 'node');
    assert.equal(line.severity, 'fail', `${bad} decodes windows-1252 as Latin-1 and was reported as ${line.severity}`);
    assert.match(line.detail, /windows-1252/, `${bad}: the finding must name the defect`);
    assert.match(line.fix, /22\.22\.1/, `${bad}: the fix must name the first good 22.x`);
  }
  for (const ok of ['22.22.1', '22.23.3']) {
    assert.equal(find(nodeFindings(ok), 'node').severity, 'pass', `${ok} decodes windows-1252 correctly`);
  }
  // The phase-2 review of the transports, round 3 (2026-11-15), F2: 24.0.0 to 24.13.0 carry the same defect (Node's
  // changelogs: nodejs/node#55275 in 23.4.0, nodejs/node#60893 in 24.13.1), and doctor said pass.
  for (const bad of ['24.0.0', '24.6.0', '24.13.0']) {
    const line = find(nodeFindings(bad), 'node');
    assert.equal(line.severity, 'fail', `${bad} decodes windows-1252 as Latin-1 and was reported as ${line.severity}`);
    assert.match(line.detail, /windows-1252/, `${bad}: the finding must name the defect`);
    assert.match(line.fix, /24\.13\.1/, `${bad}: the fix must name the first good 24.x`);
  }
  assert.equal(find(nodeFindings('24.13.1'), 'node').severity, 'pass', '24.13.1 decodes windows-1252 correctly');
  // The review of #442, finding 1: a 22 before 22.13.0 passed, so doctor said READY on 22.0.0 to
  // 22.12.0, below the "Node 22.22.1+ or 24+" the READMEs stated - 22.0 and 22.1 among them, which
  // lack zlib.crc32. Each fails now and names that floor, and so does 21, which was told "22 or
  // newer" (ADR-0230); the floor is "Node 22.22.1+ or 24.13.1+" since the same review, F2.
  for (const old of ['22.0.0', '22.1.0', '22.12.0', '21.7.3']) {
    const line = find(nodeFindings(old), 'node');
    assert.equal(line.severity, 'fail', `${old} is below the floor the READMEs state and was reported as ${line.severity}`);
    assert.ok(line.detail.includes('Node 22.22.1+ or 24.13.1+'), `${old}: the finding does not name the floor the READMEs state: ${line.detail}`);
  }
});

// #363: with a global gitconfig git cannot parse, `git config --global` exits 128 and writes
// nothing, and the install said "core.hooksPath=..." with exit 0 and an install state recording
// a gate that was never set; doctor then named the broken file "git is not on PATH".
test('a global gitconfig git cannot read is a refused install, and doctor names it rather than a missing git', () => {
  requireGit('a global gitconfig that does not parse');
  const { dir, env } = machine();
  const globalFile = path.join(dir, 'gitconfig');
  writeText(globalFile, '[core\n');
  const gitEnv = { ...env, HOME: dir, USERPROFILE: dir, GIT_CONFIG_GLOBAL: globalFile, GIT_CONFIG_NOSYSTEM: '1' };
  const gitPaths = { env: gitEnv };

  for (const dryRun of [true, false]) {
    const result = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun });
    assert.equal(result.ok, false, `dryRun=${dryRun}: the commit gate was reported installed while git config failed`);
    assert.match(String(result.reason), /bad config/, 'the refusal does not carry git\'s own message');
  }
  assert.equal(fs.existsSync(env.FETCHPROOF_INSTALL_STATE), false, 'the install state records a gate git never set');
  assert.equal(readText(globalFile), '[core\n');

  const broken = find(machineHealth({ env: gitEnv, gitPaths, probe: READY }), 'git');
  assert.equal(broken.severity, 'fail');
  assert.doesNotMatch(broken.detail, /not on PATH/, 'a git that ran and failed on its config was called missing');
  assert.match(broken.detail, /bad config/);

  // A git that cannot be started at all is still "not on PATH".
  const noPath = Object.fromEntries(Object.entries(gitEnv).filter(([key]) => key.toUpperCase() !== 'PATH'));
  noPath.PATH = path.join(dir, 'no-git-here');
  const missing = find(machineHealth({ env: noPath, gitPaths: { env: noPath }, probe: READY }), 'git');
  assert.equal(missing.severity, 'fail');
  assert.match(missing.detail, /not on PATH/);
});

// #363, second review: `git --version` runs where only the write fails - a global config that is a
// directory, or whose `.lock` another git holds - so the dry run still promised the gate.
test('the commit gate\'s dry run refuses where git cannot write its global config, and a fresh machine still installs', () => {
  requireGit('a global gitconfig git cannot write');
  for (const kind of ['directory', 'lock', 'fresh']) {
    const { dir, env } = machine();
    const globalFile = path.join(dir, 'gitconfig');
    if (kind === 'directory') fs.mkdirSync(globalFile);
    if (kind === 'lock') { writeText(globalFile, '[user]\n\tname = t\n'); writeText(`${globalFile}.lock`, ''); }
    const gitPaths = { env: { ...env, HOME: dir, USERPROFILE: dir, GIT_CONFIG_GLOBAL: globalFile, GIT_CONFIG_NOSYSTEM: '1' } };
    for (const dryRun of [true, false]) {
      const result = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun });
      if (kind === 'fresh') { assert.equal(result.ok, true, `fresh dryRun=${dryRun}: ${result.reason}`); continue; }
      assert.equal(result.ok, false, `${kind} dryRun=${dryRun}: the commit gate was promised where git cannot write`);
      assert.match(String(result.reason), kind === 'lock' ? /\.lock exists/ : /cannot read its global config/);
    }
    if (kind !== 'fresh') assert.equal(fs.existsSync(env.FETCHPROOF_INSTALL_STATE), false, `${kind}: the install state was written`);
  }
});

// #363, second review: uninstall ignored git refusing the write. With the global config's lock held,
// or the config unparseable, it cleared the state while core.hooksPath still named the kit's gate,
// and from then on the kit could not remove its own gate.
test('uninstall refuses where git cannot write, and keeps the state that lets it try again', () => {
  requireGit('a global gitconfig git cannot write');
  const { dir, env, configFile } = machine();
  const globalFile = path.join(dir, 'gitconfig');
  const gitEnv = { ...env, HOME: dir, USERPROFILE: dir, GIT_CONFIG_GLOBAL: globalFile, GIT_CONFIG_NOSYSTEM: '1' };
  const gitPaths = { env: gitEnv };
  const kitHooks = path.join(KIT_ROOT, 'githooks');
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
  const recorded = () => readJson(env.FETCHPROOF_INSTALL_STATE).hooksPath;

  writeText(`${globalFile}.lock`, '');
  const locked = removeCommitGate({ env, gitPaths });
  assert.equal(locked.ok, false, 'an uninstall git could not write was reported done');
  assert.match(locked.reason, /\.lock exists/);
  assert.equal(recorded(), kitHooks, 'the state forgot the gate that is still installed');
  const cli = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--uninstall'], {
    cwd: dir, env: { ...gitEnv, FETCHPROOF_CONFIG: configFile }, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(cli.status, 1, cli.stdout + cli.stderr);
  assert.match(cli.stderr, /commit gate: .*\.lock exists/);
  fs.rmSync(`${globalFile}.lock`);

  const good = readText(globalFile);
  writeText(globalFile, '[core\n');
  const broken = removeCommitGate({ env, gitPaths });
  assert.equal(broken.ok, false, 'an unparseable config read as "unset", and the state was cleared');
  assert.equal(recorded(), kitHooks);
  writeText(globalFile, good);

  assert.equal(hooksPath('global', gitPaths), kitHooks, 'the refused uninstalls changed core.hooksPath');
  const removed = removeCommitGate({ env, gitPaths });
  assert.equal(removed.ok, true, removed.reason);
  assert.equal(hooksPath('global', gitPaths), null);
  assert.equal(recorded() ?? null, null);
});

// Found 2026-09-27: a machine had core.hooksPath=/opt/myhooks. install-hooks refused the
// commit gate (kit not deployed) and left it alone; --uninstall then "restored" it to unset,
// deleting a setting the kit had never changed.
test('uninstall restores core.hooksPath only while it is still the kit\'s own', () => {
  const { dir, env } = machine();
  const gitConfig = path.join(dir, 'gitconfig');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' } };
  const get = () => spawnSync('git', ['config', '--global', '--get', 'core.hooksPath'], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  const set = (value) => spawnSync('git', ['config', '--global', 'core.hooksPath', value], { env: gitPaths.env });
  requireCapability(spawnSync('git', ['--version']).status === 0, 'no-git', 'git is not installed');

  set('/opt/myhooks');
  removeCommitGate({ env, gitPaths });
  assert.equal(get(), '/opt/myhooks', 'uninstall removed a hooks path the kit never set');

  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).ok, true);
  set('/opt/changed-since');
  removeCommitGate({ env, gitPaths });
  assert.equal(get(), '/opt/changed-since', 'uninstall overwrote a hooks path the operator changed after install');

  const again = machine();
  const cfg2 = path.join(again.dir, 'gitconfig');
  const paths2 = { env: { ...process.env, GIT_CONFIG_GLOBAL: cfg2, GIT_CONFIG_NOSYSTEM: '1' } };
  spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/myhooks'], { env: paths2.env });
  installCommitGate({ kitHome: KIT_ROOT, env: again.env, gitPaths: paths2 });
  removeCommitGate({ env: again.env, gitPaths: paths2 });
  assert.equal(spawnSync('git', ['config', '--global', '--get', 'core.hooksPath'], { env: paths2.env, encoding: 'utf8' }).stdout.trim(),
    '/opt/myhooks', 'a normal install and uninstall no longer restores the previous path');
});

// Found 2026-10-01: the install replaced a global hooks folder and kept its name only in a JSON
// state file the sh hooks cannot read. It is recorded in git's own config now, where they can.
test('install-hooks records the hooks folder it replaced where the hooks can read it, and uninstall clears it', () => {
  requireCapability(spawnSync('git', ['--version']).status === 0, 'no-git', 'git is not installed');
  const { dir, env } = machine();
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const get = (key) => spawnSync('git', ['config', '--global', '--get', key], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/myhooks'], { env: gitPaths.env });

  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).ok, true);
  assert.equal(get('fetchproof.previousHooksPath'), '/opt/myhooks', 'the replaced folder was not recorded where the hooks look');
  // Installing again must not record the kit's own folder as the one it replaced: the hooks would hand on to themselves.
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).ok, true);
  assert.equal(get('fetchproof.previousHooksPath'), '/opt/myhooks');
  removeCommitGate({ env, gitPaths });
  assert.equal(get('fetchproof.previousHooksPath'), '', 'uninstall left the record behind');
  assert.equal(get('core.hooksPath'), '/opt/myhooks');
  // A folder set since the last install is the one the next replaces: it said "(was /opt/others)" and recorded the first again, so
  // the hooks went on handing on to that one and the uninstall restored it (Fable's review, 2026-12-24, F-27; ADR-0112, amended).
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).ok, true);
  spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/others'], { env: gitPaths.env });
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths }).previous, '/opt/others');
  assert.deepEqual([get('fetchproof.previousHooksPath'), readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath], ['/opt/others', '/opt/others']);
  removeCommitGate({ env, gitPaths });
  assert.equal(get('core.hooksPath'), '/opt/others');

  const fresh = machine();
  const freshPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(fresh.dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env: fresh.env, gitPaths: freshPaths }).ok, true);
  assert.equal(spawnSync('git', ['config', '--global', '--get', 'fetchproof.previousHooksPath'], { env: freshPaths.env, encoding: 'utf8' }).stdout.trim(), '',
    'a machine with no hooks folder before the kit got a record of one');
});

// Fable's review (2026-12-24), F-87: of a replaced hooks folder that is gone doctor says to unset git's record, and the next install wrote
// it back from the install state: the warning returned, and an uninstall restored the folder that is gone. What the operator had
// corrected in git was written over the same way. Git's record, which the hooks read, counts first; the state's while its folder is
// there. A folder that is only away is dropped by neither (ADR-0112, amended).
test("an install keeps git's record of the hooks folder it replaced, and writes back none that is gone", () => {
  requireGit('the recorded previous hooks folder');
  const { dir, env } = machine({ settings: {} });
  const gitPaths = { cwd: dir, env: { ...process.env, HOME: dir, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const git = (...args) => spawnSync('git', ['config', '--global', ...args], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  const key = 'fetchproof.previousHooksPath';
  const recorded = (kitHome = KIT_ROOT) => {
    const done = installCommitGate({ kitHome, env, gitPaths, cwd: dir });
    assert.equal(done.ok, true, done.reason);
    return [git('--get', key), readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath];
  };
  const project = makeProject();
  const warning = () => find(gateHealth(project, { env, gitPaths: { ...gitPaths, cwd: project }, record: false }), 'gate-hand-on');
  const folder = (name) => { writeText(path.join(dir, name, 'pre-commit'), '#!/bin/sh\n# husky\n'); return path.join(dir, name).split(path.sep).join('/'); };
  const [first, second] = [folder('first'), folder('second')];
  git('core.hooksPath', first);
  assert.deepEqual(recorded(), [first, first]);
  fs.renameSync(first, `${first}.away`);
  assert.deepEqual(recorded(), [first, first], 'a folder that is only away was dropped');
  assert.match(warning().detail, /^the hooks folder the install replaced, .*first, is not there - the hooks hand on to nothing until it is$/);
  fs.renameSync(`${first}.away`, first);
  git(key, second);
  const restored = () => removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths, dryRun: true }).restored;
  assert.equal(restored(), second, "an uninstall restores the folder before the operator's correction");
  assert.deepEqual(recorded(), [second, second], "the operator's correction was written over");
  // Gone for good: doctor's own step, and it lasts.
  fs.renameSync(second, `${second}.gone`);
  const step = warning().fix.match(/: git (config --global --unset \S+)$/)?.[1].split(' ');
  assert.equal(spawnSync('git', step, { env: gitPaths.env }).status, 0);
  assert.equal(restored(), null, 'an uninstall before the next install restores a folder that is gone');
  assert.deepEqual([recorded(), warning()], [['', null], undefined], 'the next install wrote back a folder that is gone');
  removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths });
  assert.equal(git('--get', 'core.hooksPath'), '');
  // With no gate installed a record in git is a leftover: git runs no hooks folder, so this install replaces none.
  git(key, folder('left'));
  assert.deepEqual(recorded(), ['', null]);
  // The kit moved, and its old home is gone: the hooks folder there is the kit's own, not one it replaced. And a folder is kept as it
  // was typed, and looked for where git reads it.
  const old = path.join(dir, 'old', 'fetchproof');
  writeText(path.join(old, 'githooks', 'pre-commit'), readText(path.join(KIT_ROOT, 'githooks', 'pre-commit')));
  folder('third');
  git('core.hooksPath', '~/third');
  assert.deepEqual(recorded(old), ['~/third', '~/third']);
  fs.rmSync(old, { recursive: true });
  assert.deepEqual(recorded(), ['~/third', '~/third'], "the kit's old home was recorded as the folder replaced");
  git('--unset', key);
  assert.deepEqual(recorded(), ['~/third', '~/third'], 'a folder that is there was not written back');
});

// Found sweeping ADR-0252's class again (2026-11-10): the installer read its install state with a reader that answered
// "no state" for a reading another program refused for a moment - and deploy writes the state, and install-hooks runs
// next. A re-install recorded no hooks folder replaced, in the state and in git, so the operator's own hooks no longer
// ran, and the uninstall left core.hooksPath unset where it had been theirs; the uninstall alone left the kit's gate in
// place and the state written back holding nothing else; a deploy wrote the state back without the hooks folder. A
// state that is there and cannot be read now refuses the install, the uninstall and the deploy, dry runs too, with
// nothing written (ADR-0252, amended). On the code before, each went through.
test('an install state another program will not let the installer read is never written back: install, uninstall and deploy refuse it, and the hooks folder it records is kept', async () => {
  requireGit('the recorded previous hooks folder');
  const { deploy } = await import('../lib/installer.mjs');
  const { dir, env } = machine();
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const get = (key) => spawnSync('git', ['config', '--global', '--get', key], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/myhooks'], { env: gitPaths.env });
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
  const stateFile = env.FETCHPROOF_INSTALL_STATE;
  const state = fs.readFileSync(stateFile, 'utf8');
  const kitHooks = path.join(KIT_ROOT, 'githooks');
  assert.equal(JSON.parse(state).previousHooksPath, '/opt/myhooks', 'the premise: the hooks folder the install replaced is recorded');
  const source = tempDir('fetchproof-src-');
  writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
  const target = tempDir('fetchproof-dst-');
  await installEarlier(target, { 'lib/core.mjs': 'export const a = 0;\n' }, machine().env);
  const deployed = () => fs.readdirSync(target, { recursive: true }).sort().map((rel) => [rel, fs.statSync(path.join(target, rel)).isFile() ? fs.readFileSync(path.join(target, rel), 'utf8') : '']);
  const kept = deployed();
  const hooks = get('core.hooksPath');
  assert.equal(path.resolve(hooks), path.resolve(kitHooks), 'the premise: the kit\'s gate is installed');
  for (const [label, run] of [
    ['install', () => installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir })],
    ['install --dry-run', () => installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun: true })],
    ['uninstall', () => removeCommitGate({ env, gitPaths })],
    ['uninstall --dry-run', () => removeCommitGate({ env, gitPaths, dryRun: true })],
    ['deploy', () => deploy({ from: source, kitHome: target, env })],
    ['deploy --dry-run', () => deploy({ from: source, kitHome: target, env, dryRun: true })],
  ]) {
    const { result, refused } = withReadingsRefused(stateFile, run);
    assert.ok(refused >= 1, `${label}: the premise: no reading of the install state was refused`);
    assert.equal(fs.readFileSync(stateFile, 'utf8'), state, `${label}: the install state was written back after a reading another program refused`);
    assert.equal(get('fetchproof.previousHooksPath'), '/opt/myhooks', `${label}: git's record of the hooks folder the install replaced was changed`);
    assert.equal(get('core.hooksPath'), hooks, `${label}: core.hooksPath was changed`);
    assert.deepEqual(deployed(), kept, `${label}: the deployed kit was changed`);
    assert.equal(result.ok, false, `${label}: ${JSON.stringify(result)}`);
    assert.match(result.reason ?? result.refused, /install\.json cannot be read \(EBUSY\) - another program may be holding it/, label);
  }
  // The other program lets go: a deploy and an uninstall keep the hooks folder, and the uninstall restores it.
  assert.equal(deploy({ from: source, kitHome: target, env }).ok, true);
  assert.equal(readJson(stateFile).previousHooksPath, '/opt/myhooks', 'the deploy wrote the state back without the hooks folder');
  assert.equal(removeCommitGate({ env, gitPaths }).ok, true);
  assert.equal(get('core.hooksPath'), '/opt/myhooks', 'the uninstall did not restore the operator\'s hooks folder');
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F1: an install state that is there and does not parse - a
// hand edit, a sync's merge, a file a fault cut short or to nothing - was read as no state and written back, as the
// reading another program refused was before the test above: a re-install recorded no hooks folder replaced, in the
// state and in git, and the uninstall left the kit's gate in place. Install, uninstall and deploy refuse it now, dry
// runs too, naming the file and what it records; nothing is written (ADR-0252, amended 2026-11-13). On the code
// before, each went through. Round 6 of the phase-2 review of the locks (2026-11-13), F2: the words say what moving the
// state aside forgets and what it keeps, git's own record of the hooks folder (the test after this one). It forgets that the skill set was
// turned off too, which was not said, and the next install wrote all of it (the phase-2 review of the machine config, 2026-12-25, finding 35).
test('an install state that does not parse is never written back: install, uninstall and deploy refuse it, naming the file', async () => {
  requireGit('the recorded previous hooks folder');
  const { deploy } = await import('../lib/installer.mjs');
  for (const [kind, text, problem] of [
    ['cut short', '{"previousHooksPath": "/opt/myhooks", "kitHo', /install\.json does not parse \(/],
    ['empty', '', /install\.json does not parse \(/],
    ['an array', '[]', /install\.json is a JSON array, not an object\./],
  ]) {
    const { dir, env } = machine();
    const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
    const get = (key) => spawnSync('git', ['config', '--global', '--get', key], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
    spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/myhooks'], { env: gitPaths.env });
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    const stateFile = env.FETCHPROOF_INSTALL_STATE;
    assert.equal(readJson(stateFile).previousHooksPath, '/opt/myhooks', `${kind}: the premise: the hooks folder the install replaced is recorded`);
    fs.writeFileSync(stateFile, text);
    const hooks = get('core.hooksPath');
    const runs = [
      ['install', () => installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir })],
      ['install --dry-run', () => installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir, dryRun: true })],
      ['uninstall', () => removeCommitGate({ env, gitPaths })],
      ['uninstall --dry-run', () => removeCommitGate({ env, gitPaths, dryRun: true })],
    ];
    let deployed = () => [];
    let kept = [];
    if (kind === 'cut short') {
      const source = tempDir('fetchproof-src-');
      writeText(path.join(source, 'lib', 'core.mjs'), 'export const a = 1;\n');
      const target = tempDir('fetchproof-dst-');
      await installEarlier(target, { 'lib/core.mjs': 'export const a = 0;\n' }, machine().env);
      deployed = () => fs.readdirSync(target, { recursive: true }).sort().map((rel) => [rel, fs.statSync(path.join(target, rel)).isFile() ? fs.readFileSync(path.join(target, rel), 'utf8') : '']);
      kept = deployed();
      runs.push(['deploy', () => deploy({ from: source, kitHome: target, env })], ['deploy --dry-run', () => deploy({ from: source, kitHome: target, env, dryRun: true })]);
    }
    for (const [label, run] of runs) {
      const result = run();
      assert.equal(fs.readFileSync(stateFile, 'utf8'), text, `${kind}, ${label}: the install state was written back`);
      assert.equal(get('fetchproof.previousHooksPath'), '/opt/myhooks', `${kind}, ${label}: git's record of the hooks folder the install replaced was changed`);
      assert.equal(get('core.hooksPath'), hooks, `${kind}, ${label}: core.hooksPath was changed`);
      assert.deepEqual(deployed(), kept, `${kind}, ${label}: the deployed kit was changed`);
      assert.equal(result.ok, false, `${kind}, ${label}: ${JSON.stringify(result)}`);
      const words = result.reason ?? result.refused;
      assert.match(words, problem, `${kind}, ${label}`);
      assert.match(words, /It is the installer's record - the hooks folder the commit gate replaced and hands on to, the projects bound, the skill hashes - /, `${kind}, ${label}`);
      assert.ok(words.includes('Nothing was written to it; repair it - or move it aside, which forgets the projects bound and the skill hashes it records, '
        + 'and a skill set that was turned off (install.mjs --skill-set off turns it off again), and the Claude Code folders an install used (run install.mjs and install-hooks.mjs again '
        + 'with CLAUDE_CONFIG_DIR set to each: until then editGate.approve covers it and --uninstall does not name its gate), and keeps the hooks folder git records itself (git config --global fetchproof.previousHooksPath) - then run again.'), `${kind}, ${label}: ${words}`);
    }
  }
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F2: the refusal above offered "move it aside, which forgets what
// it records" as the remedy that works for a state cut to nothing - and moved aside, the next install took core.hooksPath,
// the kit's own gate, for the folder it replaced, recorded none, and unset git's record of the operator's hooks folder; an
// uninstall left the kit's gate in place. Where the state records no gate and core.hooksPath is the kit's own, the folder
// replaced is the one git records, which the hooks hand on to: the install keeps it, and the uninstall restores it. The
// words say what moving the state aside forgets, and what it keeps (ADR-0252, amended 2026-11-13). On the code before,
// the words said it forgot everything, git's record was unset, and the uninstall left the gate.
test("an install state moved aside as its refusal offers keeps git's record of the operator's hooks folder: the install hands on to it, and the uninstall restores it", () => {
  requireGit('the recorded previous hooks folder');
  for (const next of ['install', 'uninstall']) {
    const { dir, env } = machine();
    const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
    const get = (key) => spawnSync('git', ['config', '--global', '--get', key], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
    spawnSync('git', ['config', '--global', 'core.hooksPath', '/opt/myhooks'], { env: gitPaths.env });
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    const stateFile = env.FETCHPROOF_INSTALL_STATE;
    fs.writeFileSync(stateFile, '');
    const refused = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir });
    assert.equal(refused.ok, false, `${next}: the premise: a state cut to nothing was not refused`);
    // Moved aside, as the words offer.
    fs.renameSync(stateFile, `${stateFile}.aside`);
    if (next === 'install') {
      assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
      assert.equal(get('fetchproof.previousHooksPath'), '/opt/myhooks', "the install unset git's record of the operator's hooks folder");
      assert.equal(readJson(stateFile).previousHooksPath, '/opt/myhooks', 'the install recorded no hooks folder replaced');
    }
    // The uninstall of the kit whose gate it is (the command gives the install and the uninstall the same kit home).
    const removed = removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths });
    assert.equal(removed.ok, true, `${next}: ${removed.reason}`);
    assert.equal(get('core.hooksPath'), '/opt/myhooks', `${next}: the uninstall did not restore the operator's hooks folder`);
    // And the refusal's words say what moving the state aside forgets, and what it keeps.
    for (const words of ['move it aside, which forgets the projects bound and the skill hashes it records, and a skill set that was turned off',
      'and keeps the hooks folder git records itself (git config --global fetchproof.previousHooksPath) - then run again.']) {
      assert.ok((refused.reason ?? '').includes(words), `${next}: ${refused.reason}`);
    }
  }
});

// Found 2026-10-04 on the operator's machine: doctor's remedy for a hand-on to another copy of
// the kit's gate (ADR-0134) is `git config --global --unset fetchproof.previousHooksPath`, and
// it lasted one session. The installer kept the folder in the install state as well, and the
// next `install-hooks` run - every kit update runs one - wrote it back into git config, so the
// previous implementation's githooks/ decided on every commit again, on its outdated checks.
// The installer judges what it records with doctor's own classifier now (ADR-0141): a folder
// holding this kit's gate is never a hand-on, on a first install or a re-install, and the state
// file agrees with git config once the install has run.
test('install-hooks does not record, or resurrect, a hand-on to another copy of the kit\'s gate', async () => {
  requireGit('the recorded previous hooks folder');
  const { writeInstallState } = await import('../lib/machine.mjs');
  const kitHeader = '#!/bin/sh\n# fetchproof commit gate - POSIX sh wrapper around bin/gate.mjs.\nexit 0\n';
  const paths = (dir) => ({ env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } });
  const get = (gitPaths, key) => spawnSync('git', ['config', '--global', '--get', key], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  const set = (gitPaths, key, value) => spawnSync('git', ['config', '--global', key, value], { env: gitPaths.env });

  // The operator's machine: an older installer recorded the old kit's folder in both places,
  // and the operator applied doctor's remedy to git config.
  {
    const { dir, env } = machine();
    const gitPaths = paths(dir);
    const old = path.join(dir, 'old-kit-githooks');
    writeText(path.join(old, 'pre-commit'), kitHeader);
    set(gitPaths, 'core.hooksPath', path.join(KIT_ROOT, 'githooks'));
    set(gitPaths, 'fetchproof.previousHooksPath', old);
    writeInstallState({ kitHome: KIT_ROOT, hooksPath: path.join(KIT_ROOT, 'githooks'), previousHooksPath: old }, env);
    spawnSync('git', ['config', '--global', '--unset', 'fetchproof.previousHooksPath'], { env: gitPaths.env });
    assert.equal(removeCommitGate({ kitHome: KIT_ROOT, env, gitPaths, dryRun: true }).restored, null, 'an uninstall restores the old kit\'s gate');

    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    assert.equal(get(gitPaths, 'fetchproof.previousHooksPath'), '', 'the next install wrote the old kit\'s folder back into git config');
    assert.equal(readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath, null, 'the install state still names the old kit\'s folder, to resurrect it next time');
  }

  // A first install over the old kit's gate: not recorded in the first place.
  {
    const { dir, env } = machine();
    const gitPaths = paths(dir);
    const old = path.join(dir, 'old-kit-githooks');
    writeText(path.join(old, 'pre-commit'), kitHeader);
    set(gitPaths, 'core.hooksPath', old);
    const result = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir });
    assert.equal(result.ok, true);
    assert.equal(result.previous, old, 'the result still says what core.hooksPath was');
    assert.equal(get(gitPaths, 'fetchproof.previousHooksPath'), '', 'a first install recorded the old kit\'s gate as the hand-on');
    assert.equal(readJson(env.FETCHPROOF_INSTALL_STATE).previousHooksPath, null);
  }

  // Somebody else's hooks are still the designed case (ADR-0112): recorded, kept across a
  // re-install, and written into git config from a state file that predates the key.
  {
    const { dir, env } = machine();
    const gitPaths = paths(dir);
    const husky = path.join(dir, 'husky-hooks');
    writeText(path.join(husky, 'pre-commit'), '#!/bin/sh\n# husky\n');
    set(gitPaths, 'core.hooksPath', husky);
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    assert.equal(get(gitPaths, 'fetchproof.previousHooksPath'), husky);
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    assert.equal(get(gitPaths, 'fetchproof.previousHooksPath'), husky, 'a re-install dropped a hand-on to somebody else\'s hooks');
    spawnSync('git', ['config', '--global', '--unset', 'fetchproof.previousHooksPath'], { env: gitPaths.env });
    assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).ok, true);
    assert.equal(get(gitPaths, 'fetchproof.previousHooksPath'), husky, 'the record of a replaced husky folder no longer reaches git config');
  }
});

// Found 2026-10-02 (outside review, three rounds): a repository-local `core.hooksPath` - what
// husky sets - displaces the machine-wide gate in
// that repository, silently, and the installer never looked: it read and wrote the global
// path and said "installed" while standing in a repository where the gate would not run.
// Detection lived only at check time, in doctor and preflight. The install reports it now,
// at the moment the operator is reading, and still installs: the gate is machine state and
// every other repository gets it (ADR-0131).
test('install-hooks reports a repository-local core.hooksPath that displaces the gate where it is run', () => {
  requireGit('a repository-local core.hooksPath');
  const { env } = machine();
  const dir = tempDir('fetchproof-displaced-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const repo = path.join(dir, 'husky-project');
  fs.mkdirSync(repo);
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: repo, env: gitPaths.env }).status, 0);
  spawnSync('git', ['config', '--local', 'core.hooksPath', '.husky'], { cwd: repo, env: gitPaths.env });

  const preview = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo, dryRun: true });
  assert.equal(preview.ok, true);
  assert.equal(preview.displaced?.local, '.husky', `the dry run did not report the displacement: ${JSON.stringify(preview)}`);

  const result = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo });
  assert.equal(result.ok, true, 'the install must still go through: the gate is machine state');
  assert.equal(result.displaced?.local, '.husky', `the install did not report the displacement: ${JSON.stringify(result)}`);
  assert.equal(path.resolve(result.displaced.cwd), path.resolve(repo));
  const global = spawnSync('git', ['config', '--global', '--get', 'core.hooksPath'], { env: gitPaths.env, encoding: 'utf8' }).stdout.trim();
  assert.match(global, /githooks$/, 'the machine-wide path was not set');

  // From a SUBDIRECTORY of that repository the same local path displaces the gate - git finds
  // the repository by walking up - and the probe looked only for `.git` beside it, so it said
  // `null` there (outside audit, 2026-10-03). A nested decision project (docs/decisions/*) is
  // exactly such a subdirectory, so doctor's local-override warning was missing there too.
  const nested = path.join(repo, 'docs', 'decisions', 'one');
  fs.mkdirSync(nested, { recursive: true });
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: nested }).displaced?.local, '.husky',
    'a subdirectory of the repository did not report the displacement');
  const warned = gateHealth(nested, { env, gitPaths: { ...gitPaths, cwd: nested }, record: false });
  assert.ok(warned.some((f) => f.name === 'gate-local-override' && /\.husky/.test(f.detail)),
    `doctor in a subdirectory did not warn: ${JSON.stringify(warned.map((f) => [f.name, f.detail]))}`);

  const clean = path.join(dir, 'plain-project');
  fs.mkdirSync(clean);
  assert.equal(spawnSync('git', fixtureInitArgs(), { cwd: clean, env: gitPaths.env }).status, 0);
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: clean }).displaced, null, 'a repository without a local path was reported as displaced');
  assert.equal(installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: dir }).displaced, null, 'a folder that is not a repository was reported as displaced');

  // The CLI says it, on stderr, with the remedy, and still exits 0: the install succeeded.
  const home = path.join(tempDir('fp-home-'), 'home');
  fs.mkdirSync(path.join(home, '.agents'), { recursive: true });
  fs.symlinkSync(KIT_ROOT, path.join(home, '.agents', 'fetchproof'), 'junction');
  const inRepo = (cwd = repo) => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--git-only', '--dry-run'], {
    cwd, encoding: 'utf8', timeout: 60_000,
    env: { ...gitPaths.env, HOME: home, USERPROFILE: home, FETCHPROOF_CONFIG: env.FETCHPROOF_CONFIG, FETCHPROOF_INSTALL_STATE: env.FETCHPROOF_INSTALL_STATE },
  });
  // Where the folder is no project of the kit's there is nothing to gate, and that command turns the repository's own hooks off (with F-89, 2026-12-25).
  const other = inRepo();
  assert.match(other.stderr, /this repository sets core\.hooksPath=\.husky.* on this machine$/m, `the CLI did not say it: ${other.stderr}`);
  assert.doesNotMatch(other.stderr, /--unset/, 'a repository with nothing to gate was given the command that turns its hooks off');
  writeText(path.join(repo, 'research', 'plan.json'), '{}\n');
  const cli = inRepo();
  assert.equal(cli.status, 0, `${cli.stdout}\n${cli.stderr}`);
  assert.match(cli.stdout, /would set core\.hooksPath=/);
  assert.match(cli.stderr, /this repository sets core\.hooksPath=\.husky/, `the CLI did not say it: ${cli.stderr}`);
  assert.match(cli.stderr, /displaces/);
  assert.match(cli.stderr, /git config --local --unset core\.hooksPath/, 'the remedy was not named');
  // Below the project's top too, where git runs the same hooks: neither said there how to gate the project, and doctor said the folder was
  // none's (the phase-2 review of the machine config, 2026-12-25, finding 34). A record is written in a project's own folder alone.
  assert.match(inRepo(nested).stderr, /git config --local --unset core\.hooksPath/, 'the remedy was not named below the project\'s top');
  const below = gateHealth(nested, { env, gitPaths: { ...gitPaths, cwd: nested }, record: true }).find((f) => f.name === 'gate-local-override');
  assert.deepEqual([below.severity, below.fix, fs.readdirSync(nested)], ['warn', 'git config --local --unset core.hooksPath', []]);
}, { periods: 2 });

// Found 2026-09-27: with the kit not deployed, install-hooks refused the commit gate but
// registered the edit gate anyway, as `node <kit>/hooks/edit-gate.mjs` - a file that did not
// exist - so every Edit would have run a hook that crashed with MODULE_NOT_FOUND.
test('the edit gate is not registered when its hook is not deployed', () => {
  const { env, settingsFile } = machine({ settings: { model: 'x' } });
  const result = installEditGate({ kitHome: tempDir('fetchproof-undeployed-'), env });
  assert.equal(result.ok, false, 'a hook that does not exist was registered');
  assert.match(result.reason, /install\.mjs/);
  assert.deepEqual(readJson(settingsFile), { model: 'x' }, 'the settings file was changed');
});

// ADR-0095. Found 2026-09-29 (break-test PR #140, risk 6): a collector that works keyless was
// reported "3 blockers" because the Firecrawl CLI is absent. Absent by the operator's CHOICE
// is configuration, not breakage; absent with nothing chosen is still the silent degradation
// this check exists to catch.
test('a collector that CHOSE a keyless or browser transport is not broken for lacking the CLI', () => {
  for (const transport of ['http-keyless', 'browser']) {
    const { env } = machine({ config: { role: 'collector', transport } });
    const cli = find(machineHealth({ env, probe: ABSENT }), 'firecrawl-cli');
    assert.equal(cli.severity, 'pass', `${transport}: ${cli.detail}`);
    assert.match(cli.detail, new RegExp(`${transport} was chosen`));
    assert.equal(cli.fix, undefined, 'a pass prints no fix');
  }
  const byEnv = machine({ config: { role: 'collector' } });
  const cli = find(machineHealth({ env: { ...byEnv.env, FETCHPROOF_TRANSPORT: 'http-keyless' }, probe: ABSENT }), 'firecrawl-cli');
  assert.equal(cli.severity, 'pass', 'FETCHPROOF_TRANSPORT is a choice too');

  const { env } = machine({ config: { role: 'collector' } });
  assert.equal(find(machineHealth({ env, probe: ABSENT }), 'firecrawl-cli').severity, 'fail', 'nothing chosen is still broken');
  const firecrawl = machine({ config: { role: 'collector', transport: 'firecrawl-cli' } });
  assert.equal(find(machineHealth({ env: firecrawl.env, probe: ABSENT }), 'firecrawl-cli').severity, 'fail', 'choosing Firecrawl and lacking it is broken');
});
