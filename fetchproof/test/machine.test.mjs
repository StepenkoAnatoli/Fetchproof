// Everything outside the project: the three config states, the role, and the retired
// names (ADR-0002, ADR-0010, ADR-0012, ADR-0020).

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, fs, path, os, KIT_ROOT, requireCapability, requireGit, requireSymlink } from './harness.mjs';
import * as coreLib from '../lib/core.mjs';
import { writeText, readText, homeDir } from '../lib/core.mjs';
import {
  readMachineConfig, loadConfig, saveConfig, posture, machineRole, collectionPolicy, readInstallState, configPath,
  collectionRefusal, evidencePolicy, runtimePaths, skillLocations, retiredEnvNotes, localHooksPathOverride,
  RUNTIME_ANCHORS, RETIRED_ENV_VARS, RETIRED_CONFIG_KEYS, DEFAULTS, ROLES,
} from '../lib/machine.mjs';
// Read off the namespace, so a helper the module lacks fails its own test, not the file.
import * as machineLib from '../lib/machine.mjs';
import { gateHealth } from '../lib/doctor.mjs';
import { installCommitGate } from '../lib/installer.mjs';

describe('machine');

test('install state refuses JSON that is not an object', () => {
  const file = path.join(tempDir('fp-state-shape-'), 'install.json');
  const env = { FETCHPROOF_INSTALL_STATE: file };
  for (const value of [null, [], 'str', true, 42]) {
    writeText(file, JSON.stringify(value));
    assert.equal(readInstallState(env), null, JSON.stringify(value));
  }
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F1: the installer's reading (`strict`) answered "no state"
// for a state that does not parse, and the installer wrote it back without what it recorded. It refuses one now,
// INSTALL_STATE_UNPARSED, naming the file - an empty one too - and reads no file as none (ADR-0252, amended
// 2026-11-13). Doctor's reading, above, is unchanged.
test('the installer\'s reading of the install state refuses one that does not parse to an object, and reads none as none', () => {
  const file = path.join(tempDir('fp-state-strict-'), 'install.json');
  const env = { FETCHPROOF_INSTALL_STATE: file };
  assert.equal(readInstallState(env, { strict: true }), null, 'no file');
  for (const [text, problem] of [
    ['', /does not parse \(/], ['{"previousHooksPath":"/opt/myhooks","kitHo', /does not parse \(/],
    ['null', /is JSON null, not an object\./], ['[]', /is a JSON array, not an object\./], ['42', /is a JSON number, not an object\./],
  ]) {
    writeText(file, text);
    let refusal = null;
    try { readInstallState(env, { strict: true }); } catch (err) { refusal = err; }
    assert.equal(refusal?.code, 'INSTALL_STATE_UNPARSED', `${JSON.stringify(text)}: ${refusal?.message ?? 'read as no state'}`);
    assert.equal(refusal.file, path.resolve(file));
    assert.match(refusal.message, problem, text);
    assert.match(refusal.message, /install\.json .*It is the installer's record/, text);
    assert.equal(readText(file), text, 'the state was written');
  }
  writeText(file, '{"kitHome":"/k"}');
  assert.equal(readInstallState(env, { strict: true }).kitHome, '/k');
});

test('install state keeps typed paths, arrays and skill hashes without changing the file', () => {
  const file = path.join(tempDir('fp-state-fields-'), 'install.json');
  const env = { FETCHPROOF_INSTALL_STATE: file };
  const paths = ['kitHome', 'hooksPath', 'previousHooksPath', 'bound', 'deployedFrom'];
  for (const value of [42, true, {}, ['/x'], '', '   ']) {
    writeText(file, JSON.stringify(Object.fromEntries(paths.map((key) => [key, value]))));
    const state = readInstallState(env);
    for (const key of paths) assert.equal(state[key], undefined, `${key}: ${JSON.stringify(value)}`);
  }
  const raw = { ...Object.fromEntries(paths.map((key) => [key, '/valid/path'])), skills: ['/a', 42, '', '/b'],
    boundSet: ['/c', false, null], skillSetHashes: { '/a': 'hash', '/b': 42 }, installedInto: { settings: ['/s', 7], skillRoots: '/r' }, at: 'saved-time' };
  writeText(file, JSON.stringify(raw));
  const before = readText(file);
  const state = readInstallState(env);
  for (const key of paths) assert.equal(state[key], raw[key]);
  assert.deepEqual(state.skills, ['/a', '/b']);
  assert.deepEqual(state.boundSet, ['/c']);
  assert.deepEqual(state.skillSetHashes, { '/a': 'hash' });
  assert.deepEqual(state.installedInto, { settings: ['/s'], skillRoots: [] });
  assert.equal(state.at, 'saved-time');
  assert.equal(readText(file), before);
});

// #328: the bound projects are a list under `boundProjects`; `bound` stays the last-bound string an
// older kit reads and rewrites, and a project an older kit bound there is folded into the list.
test('install state keeps every bound project, and folds in the one an older kit recorded', () => {
  const file = path.join(tempDir('fp-state-bound-'), 'install.json');
  const env = { FETCHPROOF_INSTALL_STATE: file };
  writeText(file, JSON.stringify({ bound: '/old/.claude/skills/research-first' }));
  assert.deepEqual(readInstallState(env).boundProjects, ['/old/.claude/skills/research-first'], 'a state from before the list lost its project');
  writeText(file, JSON.stringify({ bound: '/b', boundProjects: ['/a', 7, '/b', ''] }));
  let state = readInstallState(env);
  assert.equal(state.bound, '/b');
  assert.deepEqual(state.boundProjects, ['/a', '/b'], 'the last-bound project was counted twice, or a non-path kept');
  writeText(file, JSON.stringify({ bound: '/c', boundProjects: ['/a'] }));
  assert.deepEqual(readInstallState(env).boundProjects, ['/a', '/c'], 'a project an older kit bound was dropped');
  writeText(file, JSON.stringify({ bound: '', boundProjects: '/a' }));
  state = readInstallState(env);
  assert.equal(state.bound, undefined);
  assert.deepEqual(state.boundProjects, []);
  writeText(file, JSON.stringify({ kitHome: '/k' }));
  assert.equal('boundProjects' in readInstallState(env), false, 'a state that never bound grew a key');
});

function envWith(contents, { snapshot = null, extra = {} } = {}) {
  const dir = tempDir('fetchproof-config-');
  const file = path.join(dir, 'fetchproof.config.json');
  if (contents !== null) writeText(file, contents);
  if (snapshot !== null) writeText(`${file}.last-good`, snapshot);
  return { env: { ...process.env, FETCHPROOF_CONFIG: file, ...extra }, file };
}

test('absent: the fail-open default IS the answer, and the state says so', () => {
  const { env } = envWith(null);
  const read = readMachineConfig(env);
  assert.equal(read.state, 'absent');
  assert.equal(read.settings.failOpen, true);
  assert.equal(posture(env).exitCode, 0);
});

test('readable: the config decides, and a read snapshots it', () => {
  const { env, file } = envWith(JSON.stringify({ failOpen: false, role: 'builder', evidencePolicy: 'strict' }));
  const read = readMachineConfig(env);
  assert.equal(read.state, 'readable');
  assert.equal(read.settings.failOpen, false);
  assert.equal(read.settings.role, 'builder');
  assert.equal(read.settings.evidencePolicy, 'strict');
  assert.ok(fs.existsSync(`${file}.last-good`), 'every successful read snapshots the config');
});

test('unreadable with nothing to hold makes the ROLE unknown, and unknown does not collect', () => {
  const { env } = envWith('{"role": "buil');
  const read = readMachineConfig(env);
  assert.equal(read.settings.role, 'unknown',
    'the default collector is the role that may spend credits - it must not be adopted by a machine whose config could not be read');

  const policy = collectionPolicy(env);
  assert.equal(policy.mayCollect, false);
  assert.match(policy.reason, /cannot be established/);
});

test('a role the kit does not know is unknown too - a misspelling is not a default', () => {
  const { env } = envWith(JSON.stringify({ role: 'collecter' }));
  assert.equal(machineRole(env), 'unknown');
  assert.equal(collectionPolicy(env).mayCollect, false);
});

test('an ABSENT config still reads as collector - ADR-0010\'s default is untouched', () => {
  const { env } = envWith(null);
  assert.equal(machineRole(env), 'collector');
  assert.equal(collectionPolicy(env).mayCollect, true);
});

// ADR-0312: the commit hook reads the mark, not the config, so a config edited by hand has to reach it: the gate sees to it at each commit.
// Codex, on pull request 454: every read of the config did, so a dry run marked the machine.
test('a config that says fail-closed marks the machine when the gate runs, no read of it does, and nothing but the flag takes the mark out', () => {
  const agents = tempDir('fp-mark-keep-');
  const env = { ...process.env, FETCHPROOF_HOME: path.join(agents, 'fetchproof') };
  delete env.FETCHPROOF_CONFIG;
  const file = configPath(env);
  const { keepMark, markFailClosed } = machineLib;
  const marked = () => machineLib.markedFailClosed(env);
  for (const text of ['{"failOpen": true}', '{}', '{"failOpen": fal']) {
    writeText(file, text);
    fs.rmSync(`${file}.last-good`, { force: true });
    keepMark(env);
    assert.equal(marked(), false, `${text} marked the machine`);
  }
  for (const text of ['{"failOpen": false}', '{"failOpen": "false"}']) {
    markFailClosed(false, env);
    writeText(file, text);
    loadConfig(env);
    posture(env);
    assert.equal(marked(), false, 'a read marked the machine');
    keepMark(env);
    assert.equal(marked(), true, `${text} did not mark the machine`);
  }
  writeText(file, '{"failOpen": true}');
  keepMark(env);
  assert.equal(marked(), true, 'something but the flag took the mark out');
  markFailClosed(false, env);
  const elsewhere = { ...env, FETCHPROOF_CONFIG: envWith('{"failOpen": false}').file };
  keepMark(elsewhere);
  assert.equal(marked(), false, "a commit under one shell's FETCHPROOF_CONFIG marked the machine");
  keepMark(elsewhere, { anyConfig: true });
  assert.equal(marked(), true, 'an install did not, whatever names the config');
});

// Codex, on pull request 454: `--fail-open` saved the config and took the mark out after the gate had read the config as closed, and the gate
// put the mark back.
test('a mark put there by the gate while --fail-open ran does not stay', () => {
  const agents = tempDir('fp-mark-race-');
  const env = { ...process.env, FETCHPROOF_HOME: path.join(agents, 'fetchproof') };
  delete env.FETCHPROOF_CONFIG;
  const file = configPath(env);
  writeText(file, '{"failOpen": false}');
  const real = fs.readFileSync;
  let raced = false;
  fs.readFileSync = (p, ...rest) => {
    const text = real(p, ...rest);
    if (!raced && typeof p === 'string' && path.resolve(p) === path.resolve(file)) {
      raced = true;
      fs.writeFileSync(file, '{"failOpen": true}');
      machineLib.markFailClosed(false, env);
    }
    return text;
  };
  try { machineLib.keepMark(env); } finally { fs.readFileSync = real; }
  assert.equal(raced, true, 'the config was not read by readFileSync - this test is vacuous');
  assert.equal(machineLib.markedFailClosed(env), false, 'the machine is marked, and its config says fail-open');
});

test('unreadable: a truncated config holds the last one that parsed - every knob, not just failOpen', () => {
  const { env, file } = envWith('{"failOpen": fal', {
    snapshot: JSON.stringify({ failOpen: false, role: 'builder', evidencePolicy: 'strict', editGate: { mode: 'hard-block' } }),
  });
  const read = readMachineConfig(env);
  assert.equal(read.state, 'unreadable');
  assert.equal(read.source, file, 'source names the broken config');
  assert.equal(read.snapshotSource, `${file}.last-good`);
  assert.equal(read.settings.failOpen, false, 'a hardened machine must not silently revert to fail-open');
  assert.equal(read.settings.role, 'builder', 'a builder must not silently become a collector - that role may spend credits');
  assert.equal(read.settings.evidencePolicy, 'strict');
  assert.equal(read.settings.editGate.mode, 'hard-block');
  assert.ok(read.error, 'the parse error is carried, not swallowed');
});

test('an unknown role held from a snapshot names its value and actual source', () => {
  const { env, file } = envWith('{broken', { snapshot: '{"role":"collecter"}' });
  const policy = collectionPolicy(env);
  assert.equal(policy.mayCollect, false);
  assert.ok(policy.reason.includes(`${file}.last-good`));
  assert.match(policy.reason, /collecter/);
  assert.doesNotMatch(policy.reason, /no last-good snapshot|does not parse/);
});

test('unreadable with nothing to hold fails CLOSED, and tightens exactly two knobs', () => {
  const { env } = envWith('{"failOpen": fal');
  const read = readMachineConfig(env);
  assert.equal(read.state, 'unreadable');
  assert.equal(read.settings.failOpen, false);
  assert.equal(read.settings.role, 'unknown', 'the role is the second knob with a safe restrictive answer');
  assert.equal(read.settings.evidencePolicy, DEFAULTS.evidencePolicy, 'the rest have none and are left alone');
  assert.equal(posture(env).exitCode, 2, 'unreadable and resolved to blocking is its own code');
});

test('a non-object snapshot cannot restore a role or a permissive posture', () => {
  for (const value of [[], 'x', [{ role: 'builder' }], null, 0, false, true]) {
    const { env } = envWith('{"role": "buil', { snapshot: JSON.stringify(value) });
    const read = readMachineConfig(env);
    assert.equal(read.resolvedFrom, 'fallback-closed', JSON.stringify(value));
    assert.equal(read.settings.role, 'unknown');
    assert.equal(read.settings.failOpen, false);
    assert.equal(collectionPolicy(env).mayCollect, false);
    assert.equal(posture(env).exitCode, 2);
  }
});

test('a parsed non-object config never creates or replaces the last-good snapshot', () => {
  for (const value of [[], 'x', null, 0, false, true]) {
    const contents = JSON.stringify(value);
    const { env, file } = envWith(contents);
    readMachineConfig(env);
    assert.equal(fs.existsSync(`${file}.last-good`), false, `${contents} became a snapshot`);
    const held = JSON.stringify({ role: 'builder', failOpen: false });
    fs.writeFileSync(`${file}.last-good`, held);
    readMachineConfig(env);
    assert.equal(fs.readFileSync(`${file}.last-good`, 'utf8'), held);
    fs.writeFileSync(file, '{"role": "buil');
    assert.equal(readMachineConfig(env).settings.role, 'builder');
  }
});

// ADR-0121 (2026-10-02, arena break-test #198): a posture key that is PRESENT and not of its
// type resolved to the laxer default - `{"failOpen":"false"}` to fail-open, `"STRICT"` to
// pluralist, `"HARD-BLOCK"` to ask - while `role` beside them resolves to the restrictive
// `unknown` (ADR-0023) and a config that does not parse fails closed (ADR-0020). An operator
// who typed the key meant to tighten something; a typo must not loosen it in silence.
test('an ill-typed posture key resolves to its restrictive state, and is named', () => {
  const read = readMachineConfig(envWith(JSON.stringify({ failOpen: 'false', evidencePolicy: 'STRICT', editGate: { mode: 'HARD-BLOCK' } })).env);
  assert.equal(read.state, 'readable');
  assert.equal(read.settings.failOpen, false, '"false" is not false, and it is not true either: it is closed');
  assert.equal(read.settings.evidencePolicy, 'strict');
  assert.equal(read.settings.editGate.mode, 'hard-block');
  assert.deepEqual(read.illTypedKeys, ['failOpen', 'evidencePolicy', 'editGate.mode'], 'each key is named, so doctor can say which');
  assert.equal(posture(envWith('{"failOpen": "false"}').env).exitCode, 1, 'a config that parses and says something other than true is fail-closed');
  assert.equal(posture(envWith('{"failOpen": "true"}').env).exitCode, 1, 'a string is not the boolean, whatever it spells');
  assert.equal(posture(envWith('{"failOpen": 1}').env).exitCode, 1);

  // The well-typed values are untouched, absent keys keep their defaults, and nothing is named.
  const fine = readMachineConfig(envWith(JSON.stringify({ failOpen: true, evidencePolicy: 'pluralist', editGate: { mode: 'off' } })).env);
  assert.deepEqual([fine.settings.failOpen, fine.settings.evidencePolicy, fine.settings.editGate.mode], [true, 'pluralist', 'off']);
  assert.deepEqual(fine.illTypedKeys, []);
  const absent = readMachineConfig(envWith('{}').env);
  assert.deepEqual([absent.settings.failOpen, absent.settings.evidencePolicy, absent.settings.editGate.mode], [true, 'pluralist', 'ask']);
  assert.deepEqual(absent.illTypedKeys, []);
  assert.deepEqual(readMachineConfig(envWith(null).env).illTypedKeys, [], 'an absent config names nothing');

  // A retired key is still read as before (ADR-0075 lineage): a valid claudeGate is honoured
  // and reported retired; an ill-typed one was dropped and reported retired, not ill-typed.
  // It is now both: `"hard_block"` under the retired key had read as `ask`, with nothing named, and a save made that the
  // file's (Fable's review, 2026-12-24, F-86; ADR-0121, amended).
  const retiredValid = readMachineConfig(envWith(JSON.stringify({ claudeGate: 'hard-block' })).env);
  assert.equal(retiredValid.settings.editGate.mode, 'hard-block');
  assert.deepEqual([retiredValid.retiredKeys, retiredValid.illTypedKeys], [['claudeGate'], []]);
  for (const claudeGate of ['hard_block', null, 1]) {
    const { env, file } = envWith(JSON.stringify({ claudeGate }));
    const retiredTypo = readMachineConfig(env);
    assert.deepEqual([retiredTypo.settings.editGate.mode, retiredTypo.retiredKeys, retiredTypo.illTypedKeys], ['hard-block', ['claudeGate'], ['editGate.mode']], JSON.stringify(claudeGate));
    saveConfig({ role: 'builder' }, env);
    assert.deepEqual(JSON.parse(readText(file)), { role: 'builder', editGate: { mode: 'hard-block' } }, 'a save relaxed the gate');
  }
  // The snapshot path shapes the same way: a held config with an ill-typed key is closed too.
  const held = readMachineConfig(envWith('{"failOpen": fal', { snapshot: '{"failOpen": "false"}' }).env);
  assert.equal(held.settings.failOpen, false);
  assert.deepEqual(held.illTypedKeys, ['failOpen']);
});

// #310: every key but the three posture keys took its default on a wrong type, and nothing
// said so - a list for `transport`, a string for `skillRoots`, a number for `serpapiKey`. The
// default is still the fallback (a path or a transport has no restrictive value); the key is
// named, so doctor can say which.
test('a non-posture key present with the wrong type keeps its default, and is named (#310)', () => {
  const cases = [
    [{ skillRoots: '/p' }, 'skillRoots', (s) => assert.deepEqual(s.skillRoots, [])],
    [{ transport: ['http-keyless'] }, 'transport', (s) => assert.equal(s.transport, DEFAULTS.transport)],
    [{ serpapiKey: 1 }, 'serpapiKey', (s) => assert.equal(s.serpapiKey, DEFAULTS.serpapiKey)],
    [{ searchTransport: 5 }, 'searchTransport', (s) => assert.equal(s.searchTransport, DEFAULTS.searchTransport)],
    [{ searxngUrl: {} }, 'searxngUrl', (s) => assert.equal(s.searxngUrl, DEFAULTS.searxngUrl)],
    [{ browserPath: 5 }, 'browserPath', (s) => assert.equal(s.browserPath, DEFAULTS.browserPath)],
    [{ projectSkillDir: false }, 'projectSkillDir', (s) => assert.equal(s.projectSkillDir, DEFAULTS.projectSkillDir)],
    [{ maxAgeDays: '90' }, 'maxAgeDays', (s) => assert.equal(s.maxAgeDays, DEFAULTS.maxAgeDays)],
    [{ editGate: { settingsPath: 42 } }, 'editGate.settingsPath', (s) => assert.equal(s.editGate.settingsPath, DEFAULTS.editGate.settingsPath)],
    [{ skillRoots: ['/ok', 42] }, 'skillRoots', (s) => assert.deepEqual(s.skillRoots, ['/ok'])],
    [{ editGate: { approve: 'true' } }, 'editGate.approve', (s) => assert.equal(s.editGate.approve, false)],
  ];
  for (const [config, key, check] of cases) {
    const read = readMachineConfig(envWith(JSON.stringify(config)).env);
    assert.equal(read.state, 'readable', JSON.stringify(config));
    assert.deepEqual(read.illTypedKeys, [key], JSON.stringify(config));
    check(read.settings);
  }
  // Well-typed values, and the empty settingsPath the installer itself writes, name nothing.
  const fine = readMachineConfig(envWith(JSON.stringify({
    skillRoots: ['/one'], transport: 'http-keyless', searchTransport: '', serpapiKey: 'k', searxngUrl: '',
    browserPath: '', projectSkillDir: '.agent/skills', maxAgeDays: 30, editGate: { mode: 'ask', settingsPath: '', approve: true },
  })).env);
  assert.deepEqual([fine.illTypedKeys, fine.settings.editGate.approve], [[], true]);
});

test('a config that parses to something other than an object is unreadable, not an empty config (#310)', () => {
  for (const body of ['[1,2]', '"hello"', 'null', '42', 'true']) {
    const { env } = envWith(body);
    const read = readMachineConfig(env);
    assert.equal(read.state, 'unreadable', body);
    assert.equal(read.resolvedFrom, 'fallback-closed', body);
    assert.equal(read.settings.role, 'unknown', body);
    assert.equal(read.settings.failOpen, false, body);
    assert.match(read.error, /not an object/, body);
    assert.equal(posture(env).exitCode, 2, body);
    // It parses, so nothing says it does not.
    assert.match(read.problem, /^is (a JSON \w+|JSON null), not an object$/, body);
    assert.match(collectionPolicy(env).reason, /, not an object and there is no last-good snapshot/, body);
    assert.doesNotMatch(collectionPolicy(env).reason, /does not parse/, body);
  }
  assert.match(readMachineConfig(envWith('{"role": "buil').env).problem, /^does not parse \(/, 'a truncated config still does not parse');
  // With a snapshot, it is held like any other config the kit cannot read.
  const held = readMachineConfig(envWith('[1,2]', { snapshot: '{"role":"builder"}' }).env);
  assert.deepEqual([held.state, held.resolvedFrom, held.settings.role], ['unreadable', 'snapshot', 'builder']);
});

// #367: FETCHPROOF_CONFIG was used as typed, so a relative value named a different file from
// every folder and `fp.json/` read as absent - a declared builder became the collector default.
test('FETCHPROOF_CONFIG is resolved to an absolute path, and a trailing slash still names the file (#367)', () => {
  const probe = `import('${pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href}').then((m) => {
    process.stdout.write(JSON.stringify([m.configPath({ FETCHPROOF_CONFIG: 'fp.json' }), m.machineRole({ FETCHPROOF_CONFIG: 'fp.json' })]));
  });`;
  const cwd = tempDir('fp-relative-config-');
  writeText(path.join(cwd, 'fp.json'), '{"role":"builder"}');
  // The ceiling keeps git from finding a repository above the temp folder, so this is the
  // outside-a-repository case on every host.
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    encoding: 'utf8', cwd, windowsHide: true, env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
  });
  assert.equal(r.status, 0, r.stderr);
  const [resolved, role] = JSON.parse(r.stdout);
  assert.ok(path.isAbsolute(resolved), `configPath stayed relative: ${resolved}`);
  assert.equal(fs.realpathSync(resolved), fs.realpathSync(path.join(cwd, 'fp.json')));
  assert.equal(role, 'builder', 'outside a repository a relative value is read against the working directory');
  assert.ok(path.isAbsolute(configPath({ FETCHPROOF_CONFIG: 'fp.json' })), 'resolved, as the explicit argument is');

  const { env, file } = envWith('{"role":"builder","failOpen":false}');
  for (const tail of ['/', '\\', '//']) {
    const slashed = readMachineConfig({ ...env, FETCHPROOF_CONFIG: `${file}${tail}` });
    assert.equal(slashed.state, 'readable', `a trailing ${JSON.stringify(tail)} is not an absent config`);
    assert.equal(slashed.source, file);
    assert.equal(slashed.settings.role, 'builder');
  }
});

// #367's title: from `proj` a relative value named proj/fp.json (a builder, fail-closed) and from
// proj/research it named proj/research/fp.json, absent - a collector, fail-open. git runs the
// hook from the top level, so the module reads the value there too, from any subdirectory.
test('a relative FETCHPROOF_CONFIG names the same file from every folder of a repository (#367)', () => {
  requireGit('a repository top level');
  const top = tempDir('fp-relative-config-repo-');
  const init = spawnSync('git', ['init', '-q', top], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  writeText(path.join(top, 'fp.json'), '{"role":"builder","failOpen":false}');
  const probe = `import('${pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href}').then((m) => {
    const env = { ...process.env, FETCHPROOF_CONFIG: 'fp.json' };
    process.stdout.write(JSON.stringify([m.configPath(env), m.machineRole(env), m.posture(env).exitCode]));
  });`;
  const answers = [top, path.join(top, 'research'), path.join(top, 'research', 'raw')].map((cwd) => {
    fs.mkdirSync(cwd, { recursive: true });
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8', cwd, windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  });
  // The native realpath: git names the top level by its long name, and a Windows TEMP can be an
  // 8.3 short one (C:\Users\RUNNER~1 on CI), which the JavaScript realpath leaves as it is.
  for (const [resolved, role, exitCode] of answers) {
    assert.equal(fs.realpathSync.native(resolved), fs.realpathSync.native(path.join(top, 'fp.json')), `read ${resolved}`);
    assert.deepEqual([role, exitCode], ['builder', 1], 'a declared builder must not become the collector default one folder down');
  }
});

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 3: git was asked for the top level with the names
// its shell sets, so from a shell set up for a dotfiles repository, whose work tree is the folder above, a relative value was
// looked for there: a declared builder, fail-closed, was read as a collector, and its panel collected. The names of another
// repository are left out of the question. Those of the project's own store, which only its shell names, are not: without
// them its config was looked for at the top of a repository around it, or in the folder asked from (ADR-0296, amended
// 2026-12-24).
test("a relative FETCHPROOF_CONFIG is read in the project's own repository, whichever one the shell names", () => {
  requireGit('a repository top level');
  const base = fs.realpathSync.native(tempDir('fp-relative-config-shell-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const run = (args, cwd, more = {}) => {
    const r = spawnSync('git', ['-c', 'init.templateDir=', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, env: { ...env, ...more }, encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  };
  const project = (...at) => {
    const dir = path.join(base, ...at);
    writeText(path.join(dir, 'fp.json'), '{"role":"builder"}');
    writeText(path.join(dir, 'docs', 'a.txt'), 'a\n');
    return dir;
  };
  /** A repository whose store is kept apart from its work tree `tree`, which holds `file`, as the names a shell gives it by. */
  const apart = (name, tree, file) => {
    const names = { GIT_DIR: path.join(base, name), GIT_WORK_TREE: tree };
    fs.mkdirSync(names.GIT_DIR);
    run(['init', '-q', '--bare'], names.GIT_DIR);
    run(['add', file], tree, names);
    run(['commit', '-q', '-m', 'one'], tree, names);
    return names;
  };
  const own = project('home', 'project');
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'one']]) run(args, own);
  const plain = project('home', 'plain');
  writeText(path.join(base, 'home', '.profile'), 'x\n');
  const dotfiles = apart('dotfiles.git', path.join(base, 'home'), '.profile');
  const kept = project('around', 'kept');
  run(['init', '-q'], path.join(base, 'around'));
  const store = apart('kept.git', kept, 'docs/a.txt');
  // A second store laid over a project whose repository tracks it, below that one's top: it is the nearer, and not the project's
  // (round 9, 2026-12-24, finding 9).
  const below = project('mono', 'app');
  writeText(path.join(base, 'mono', 'fp.json'), '{"role":"builder"}');
  writeText(path.join(below, 'research', 'DISCOVERY.md'), '# A contract\n');
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'one']]) run(args, path.join(base, 'mono'));
  const second = apart('second.git', below, 'docs/a.txt');
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href)}).then((m) => { process.stdout.write(m.configPath({ FETCHPROOF_CONFIG: 'fp.json' })); });`;
  for (const [shell, names, cwd, dir] of [
    ['a dotfiles shell', dotfiles, own, own],
    ['a dotfiles shell, one folder down', dotfiles, path.join(own, 'docs'), own],
    ["another repository's GIT_DIR alone, one folder down", { GIT_DIR: dotfiles.GIT_DIR }, path.join(own, 'docs'), own],
    ['a dotfiles shell, for a project in no repository', dotfiles, plain, plain],
    ["the shell that names the project's own store, in a repository around it", store, kept, kept],
    ['the same shell, one folder down', store, path.join(kept, 'docs'), kept],
    ['one that names it by GIT_DIR alone', { GIT_DIR: store.GIT_DIR }, kept, kept],
    ['one that names it by a relative path', { ...store, GIT_DIR: path.relative(kept, store.GIT_DIR) }, kept, kept],
    ["the shell of a second store over the project's folder", second, below, path.join(base, 'mono')],
    ['the same shell, one folder down', second, path.join(below, 'docs'), path.join(base, 'mono')],
  ]) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8', cwd, windowsHide: true, env: { ...env, ...names } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, path.join(dir, 'fp.json'), shell);
  }
  // Nor does it need a commit yet where its work tree is this very folder: the hooks folder it is given displaces the gate.
  const fresh = { GIT_DIR: path.join(base, 'fresh.git'), GIT_WORK_TREE: plain };
  fs.mkdirSync(fresh.GIT_DIR);
  run(['init', '-q', '--bare'], fresh.GIT_DIR);
  run(['config', 'core.hooksPath', '.husky'], plain, fresh);
  assert.equal(localHooksPathOverride(plain, { env: { ...env, ...fresh } }), '.husky');
  // Another repository's displaces nothing here: one whose work tree is the folder above, or that a GIT_DIR alone names.
  run(['config', 'core.hooksPath', '.dotfiles-hooks'], path.join(base, 'home'), dotfiles);
  for (const [dir, names] of [[plain, dotfiles], [own, dotfiles], [own, { GIT_DIR: dotfiles.GIT_DIR }]]) {
    assert.equal(localHooksPathOverride(dir, { env: { ...env, ...names } }), null, `${path.basename(dir)}, by ${Object.keys(names).join(' and ')}`);
  }
}, { periods: 2 });

// The retired flat `"claudeGate": "hard-block"`, renamed by hand to `"editGate": "hard-block"`,
// has no mode to read; it resolved to `ask` with nothing named (ADR-0121, ADR-0180).
test('an editGate that is not an object is the mode ill-typed: hard-block, and named', () => {
  for (const value of ['hard-block', ['hard-block'], null, 1]) {
    const read = readMachineConfig(envWith(JSON.stringify({ editGate: value })).env);
    assert.equal(read.state, 'readable', JSON.stringify(value));
    assert.equal(read.settings.editGate.mode, 'hard-block', JSON.stringify(value));
    assert.deepEqual(read.illTypedKeys, ['editGate.mode'], JSON.stringify(value));
  }
  const withRetired = readMachineConfig(envWith(JSON.stringify({ editGate: 'off', claudeGate: 'off' })).env);
  assert.deepEqual([withRetired.settings.editGate.mode, withRetired.retiredKeys], ['hard-block', ['claudeGate']]);
  // And a save of another key of it keeps that mode: `--approve on` wrote `{ approve: true }`, and the gate asked (ADR-0298).
  for (const config of [{ editGate: 'hard-block' }, { editGate: null }, { editGate: 'off', claudeGate: 'off' }]) {
    const { env } = envWith(JSON.stringify(config));
    saveConfig({ role: 'builder' }, env);
    assert.equal(readMachineConfig(env).settings.editGate.mode, 'hard-block', JSON.stringify(config));
    saveConfig({ editGate: { approve: true } }, env);
    assert.deepEqual(readMachineConfig(env).settings.editGate, { mode: 'hard-block', approve: true, settingsPath: '' }, JSON.stringify(config));
    saveConfig({ editGate: { mode: 'ask' } }, env);
    assert.equal(readMachineConfig(env).settings.editGate.mode, 'ask', 'a save that names the mode sets it');
  }
  assert.equal(readMachineConfig(envWith(JSON.stringify({ editGate: { mode: 'off' } })).env).settings.editGate.mode, 'off');
});

// #370: every successful read rewrote the snapshot from the text it read, so a reader that
// started before saveConfig could leave the snapshot holding the replaced role.
test('reading an unchanged config does not rewrite its snapshot (#370)', () => {
  const { env, file } = envWith(JSON.stringify({ role: 'builder' }));
  readMachineConfig(env);
  const snapshot = `${file}.last-good`;
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(snapshot, past, past);
  const before = fs.statSync(snapshot).mtimeMs;
  readMachineConfig(env);
  readMachineConfig(env);
  assert.equal(fs.statSync(snapshot).mtimeMs, before, 'an identical snapshot was written again');
});

test('a read whose config was replaced under it does not overwrite the newer snapshot (#370)', () => {
  const { env, file } = envWith(JSON.stringify({ role: 'collector' }));
  const real = fs.readFileSync;
  fs.readFileSync = function patched(p, ...rest) {
    const text = real.call(this, p, ...rest);
    if (typeof p === 'string' && path.resolve(p) === path.resolve(file)) {
      fs.readFileSync = real;
      saveConfig({ role: 'builder' }, env); // the operator's save lands between the read and the snapshot
    }
    return text;
  };
  let read;
  try { read = readMachineConfig(env); } finally { fs.readFileSync = real; }
  assert.equal(read.settings.role, 'collector', 'the reader read the text from before the save');
  assert.equal(JSON.parse(readText(`${file}.last-good`)).role, 'builder', 'the stale read replaced the newer snapshot');
  writeText(file, '{"role":"builder"');
  assert.equal(machineRole(env), 'builder', 'a config that later breaks is held to the role the operator saved');
});

// Independent audit 2026-11-04, FP-002 (A-2): deriving a package's state read the machine config and
// wrote its last-good snapshot, a write as a side effect of a read. A read that only judges asks for
// none (ADR-0221); it still holds a snapshot already there, and every other read still refreshes it (#370).
test('a read that asks not to refresh the last-good snapshot reads the config and writes nothing', () => {
  const { env, file } = envWith(JSON.stringify({ evidencePolicy: 'strict', role: 'builder' }));
  const read = readMachineConfig(env, { refreshLastGood: false });
  assert.equal(read.state, 'readable');
  assert.equal(read.settings.evidencePolicy, 'strict');
  assert.equal(loadConfig(env, { refreshLastGood: false }).role, 'builder');
  assert.equal(fs.existsSync(`${file}.last-good`), false, 'a read that only judges wrote the snapshot');

  writeText(`${file}.last-good`, JSON.stringify({ evidencePolicy: 'strict' }));
  writeText(file, '{"evidencePolicy": "plur');
  assert.equal(readMachineConfig(env, { refreshLastGood: false }).settings.evidencePolicy, 'strict', 'a broken config is still held to its snapshot');

  writeText(file, JSON.stringify({ evidencePolicy: 'pluralist' }));
  readMachineConfig(env);
  assert.equal(JSON.parse(readText(`${file}.last-good`)).evidencePolicy, 'pluralist', 'an ordinary read no longer refreshes the snapshot');
});

test('posture carries where its answer came from, so no consumer has to guess', () => {
  assert.equal(posture(envWith(null).env).resolvedFrom, 'defaults');
  assert.equal(posture(envWith('{"failOpen": true}').env).resolvedFrom, 'config');
  assert.equal(posture(envWith('{bad', { snapshot: '{"failOpen": true}' }).env).resolvedFrom, 'snapshot');
  assert.equal(posture(envWith('{bad').env).resolvedFrom, 'fallback-closed');
});

test('a retired config key is READ into the current shape, then reported', () => {
  const { env } = envWith(JSON.stringify({ claudeGate: 'hard-block' }));
  const read = readMachineConfig(env);
  assert.equal(read.settings.editGate.mode, 'hard-block',
    'a rename that silently relaxes a gate is the same defect as one that stops it firing');
  assert.deepEqual(read.retiredKeys, ['claudeGate']);
  assert.equal(RETIRED_CONFIG_KEYS.claudeGate, 'editGate.mode');
});

test('saveConfig drops the retired key, so the migration happens through normal use', () => {
  const { env, file } = envWith(JSON.stringify({ claudeGate: 'hard-block' }));
  saveConfig({ role: 'builder' }, env);
  const written = JSON.parse(readText(file));
  assert.equal('claudeGate' in written, false);
  assert.equal(written.editGate.mode, 'hard-block', 'the value it carried survives the rename');
  assert.equal(written.role, 'builder');
});

test('an unrelated config save preserves the role the operator actually typed', () => {
  const { env, file } = envWith('{"role":"Builder","evidencePolicy":"STRICT"}');
  saveConfig({ failOpen: false }, env);
  const written = JSON.parse(readText(file));
  assert.equal(written.role, 'Builder');
  assert.equal(written.evidencePolicy, 'STRICT');
  assert.equal(written.failOpen, false);
  assert.equal(machineRole(env), 'unknown');
  saveConfig({ role: 'collector' }, env);
  assert.equal(JSON.parse(readText(file)).role, 'collector');
});

// Fable's review (2026-12-24), F-16: a save over a config that did not parse was written from the last-good snapshot, or with none
// `--role` alone - the remedy the refusals printed. One trailing comma, and a builder that was strict and fail-closed was a
// fail-open collector, its file's own text gone and nothing said. No save writes over what it could not read: whatever is saved and
// whatever the snapshot holds, the config is refused by the place of its fault and nothing is written (ADR-0303).
test('a save refuses a config that does not parse or is no object, and writes nothing', () => {
  const strict = '{\n  "role": "builder",\n  "failOpen": false,\n}\n';
  for (const [text, problem] of [[strict, 'does not parse (at line 4, column 1)'], ['', 'does not parse (at line 1, column 1)'], ['[1,2]', 'is a JSON array, not an object'],
    ['"x"', 'is a JSON string, not an object'], ['null', 'is JSON null, not an object']]) {
    for (const snapshot of [null, '{"role":"builder"}', '[]']) {
      for (const patch of [{ role: 'collector' }, { failOpen: true }, { serpapiKey: 'unit-test-key' }]) {
        const { env, file } = envWith(text, { snapshot });
        for (const dryRun of [true, false]) {
          let refusal = null;
          try { saveConfig(patch, env, { dryRun }); } catch (err) { refusal = err; }
          const label = `${JSON.stringify(text)}, snapshot ${snapshot}, ${JSON.stringify(patch)}, dry run ${dryRun}`;
          assert.equal(refusal?.code, 'CONFIG-UNREADABLE', `${label}: ${refusal?.message ?? `saved ${readText(file)}`}`);
          assert.ok(refusal.message.startsWith(`the machine config ${file} ${problem}, `), `${label}: ${refusal.message}`);
          assert.match(refusal.message, snapshot === null ? /repair it, then run again\.$/ : /; fetchproof\.config\.json\.last-good beside it holds the last one that parsed\.$/, label);
          assert.doesNotMatch(refusal.message, /--role|delete|move/, label);
          assert.deepEqual([readText(file), readText(`${file}.last-good`)], [text, snapshot], label);
        }
      }
    }
  }
});

// Fable's review (2026-12-24), F-26 and F-72: a config of 0600 had a snapshot every account could read, key and all, from the first
// command that read it, and a key saved where no config was went into two such files, each through a scratch as open. What the kit
// makes is the user's alone, the snapshot is never more open than the config, and a mode the operator gave the config stays
// (ADR-0303). The modes are read on POSIX; Windows' folder decides who reads there, and the scratch is asked for the same mode.
test('a config, its snapshot and their scratch are for the user alone where the kit makes them, and the snapshot is never more open than the config', () => {
  const posix = process.platform !== 'win32';
  const read = (env) => readMachineConfig(env);
  const save = (env) => saveConfig({ serpapiKey: 'unit-test-key' }, env);
  const text = '{"role":"collector"}';
  for (const [config, snapshot, act, after] of [
    [null, null, save, [0o600, 0o600]], [0o600, null, read, [0o600, 0o600]], [0o600, null, save, [0o600, 0o600]], [0o644, null, read, [0o644, 0o600]],
    [0o600, 0o644, read, [0o600, 0o600]], [0o600, 0o644, save, [0o600, 0o600]], [0o640, 0o644, read, [0o640, 0o640]], [0o640, 0o640, read, [0o640, 0o640]], [0o644, 0o600, read, [0o644, 0o600]],
  ]) {
    const { env, file } = envWith(config === null ? null : text, { snapshot: snapshot === null ? null : text });
    if (config !== null) fs.chmodSync(file, config);
    if (snapshot !== null) fs.chmodSync(`${file}.last-good`, snapshot);
    const scratches = [];
    const real = fs.writeFileSync;
    fs.writeFileSync = (at, data, options) => { real(at, data, options); scratches.push(posix ? fs.statSync(at).mode & 0o777 : options.mode); };
    try { act(env); } finally { fs.writeFileSync = real; }
    const label = `config ${config?.toString(8)}, snapshot ${snapshot?.toString(8)}, a ${act.name}`;
    if (posix) assert.deepEqual([file, `${file}.last-good`].map((at) => fs.statSync(at).mode & 0o777), after, label);
    if (posix || config === null) assert.ok(scratches.every((mode) => after.some((last) => (mode & ~last) === 0)) && (act === read || scratches.length === 2), `${label}: the scratches had ${scratches.map((mode) => mode?.toString(8) ?? "no mode")}`);
  }
});

// The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 6: a save made the config anew, in the account's own
// group, and kept the mode, so of a config its operator had given to another group the account's own could read the key. The group stays;
// where this account may not give it, the group's rights fall to what everyone has; and the scratch is its writer's alone until it has the
// group (ADR-0303, amended). The group is a stand-in: an account in one group alone can make no other. On Windows a mode names no group, and
// none is asked for.
test('a save keeps the config\'s group, or takes from the group the rights it had', () => {
  for (const [may, mode, after] of [[true, 0o640, 0o640], [false, 0o640, 0o600], [false, 0o664, 0o644], [false, 0o600, 0o600]]) {
    const { env, file } = envWith('{"role":"collector"}');
    fs.chmodSync(file, mode);
    const { statSync, chownSync, writeFileSync } = fs;
    const [theirs, given, made] = [statSync(file).gid + 1, [], []];
    fs.statSync = (at, ...rest) => { const stat = statSync(at, ...rest); if (stat && fs.realpathSync(at) === fs.realpathSync(file)) stat.gid = theirs; return stat; };
    fs.chownSync = (at, uid, gid) => { if (!may) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); given.push([uid, gid]); };
    fs.writeFileSync = (at, ...rest) => { writeFileSync(at, ...rest); made.push(statSync(at).mode & 0o077); };
    try { saveConfig({ serpapiKey: 'unit-test-key' }, env); } finally { Object.assign(fs, { statSync, chownSync, writeFileSync }); }
    if (process.platform === 'win32') {
      assert.deepEqual([given, JSON.parse(readText(file)).serpapiKey], [[], 'unit-test-key']);
      continue;
    }
    assert.equal(statSync(file).mode & 0o777, after, `${mode.toString(8)}, ${may ? 'given' : 'not given'}`);
    assert.deepEqual([given, made], [may ? [[-1, theirs], [-1, theirs]] : [], [0, 0]], `${mode.toString(8)}: the group asked for, for the config and its snapshot, and what others had of each scratch`);
  }
});

// Fable's review (2026-12-24), F-80: JSON.parse's words quote about ten characters each side of a fault. In the machine config that was
// the start of a key typed without its quotes, printed by doctor and by every refusal to collect, and no redaction knows a key of a
// file that does not parse. Such a file is named by the place of its fault, as an editor counts it, and none of its text (ADR-0303).
test('a machine file that does not parse is named by the place of its fault, and none of its text is repeated', () => {
  const secret = ['un', 'quoted', 'value', '0123456789'].join('');
  for (const value of [secret, `'${secret}'`, `"${secret}`]) {
    const { env, file } = envWith(`{\n  "role": "collector",\n  "serpapiKey": ${value}\n}\n`);
    const at = value.startsWith('"') ? `at line 3, column ${17 + value.length}` : 'at line 3, column 17';
    const found = readMachineConfig(env);
    assert.equal(found.problem, `does not parse (${at})`);
    const state = { ...env, FETCHPROOF_INSTALL_STATE: file };
    const said = [found.error, collectionRefusal(collectionPolicy(env))];
    for (const act of [() => saveConfig({ role: 'builder' }, env), () => readInstallState(state, { strict: true })]) { try { act(); said.push(null); } catch (err) { said.push(err.message); } }
    for (const words of said) assert.ok(words?.includes(at) && !words.includes(secret.slice(0, 3)), `${value.slice(0, 4)}: ${words}`);
  }
  // The place itself, and JSON.parse's own where it gives one.
  const { jsonFault } = coreLib;
  for (const [text, line, column] of [['', 1, 1], ['{"a":1,}', 1, 8], ['{\n  "a": 1,\n}', 3, 1], ['{\r\n"a": b\r\n}', 2, 6], ['[1,\r2,\rx]', 3, 1], ['\uFEFF{"a":tru}', 1, 6], ['{"a":1} x', 1, 9], ['[1,2', 1, 5],
    ['{"a" 1}', 1, 6], ['{1:2}', 1, 2], ['["a\nb"]', 1, 4], ['["\\x"]', 1, 3], ['[01]', 1, 3], [`${'['.repeat(100_000)}`, 1, 100_001]]) {
    assert.equal(jsonFault(text), `at line ${line}, column ${column}`, JSON.stringify(text.slice(0, 20)));
  }
});

// The same review, findings 3, 9, 17 and 27. A save over a link whose folder is away laid a new config over the link: a strict, fail-closed
// builder was a fail-open collector, its snapshot with it. One over a config saved in a Windows code page lost its letters, one saved as
// UTF-16 was said not to parse where an editor shows sound JSON, and one this account may not write was found out by the run alone. Each is
// refused before anything is written, by the preview too; a link to a file that is only not made yet is written through (ADR-0303, amended).
const strictBuilder = '{"role":"builder","failOpen":false,"note":"caf\u00e9"}';
const refusedSave = (env, words, unchanged) => {
  const before = unchanged();
  for (const dryRun of [true, false]) {
    let refusal = null;
    try { saveConfig({ editGate: { mode: 'ask' } }, env, { dryRun }); } catch (err) { refusal = err; }
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `dry run ${dryRun}: ${refusal?.message ?? 'saved'}`);
    assert.match(refusal.message, words, `dry run ${dryRun}`);
    assert.deepEqual(unchanged(), before, `dry run ${dryRun}: a file was written`);
  }
};
test('a config the kit could not write back whole is refused by a save, and is as it was', () => {
  const utf8 = ', and the kit reads and writes UTF-8\\. Nothing was written to it; save it as UTF-8, then run again\\.$';
  for (const [bytes, words, problem, shut] of [
    [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(strictBuilder, 'utf16le')]), ` is saved as UTF-16${utf8}`, 'is saved as UTF-16, where the kit reads UTF-8'],
    [Buffer.from(strictBuilder, 'latin1'), ` is not UTF-8 text at line 1${utf8}`],
    [Buffer.from(strictBuilder, 'utf8'), ' cannot be written \\((?:EPERM|EACCES)\\)\\. Nothing was written to it; let this account write it and its folder, then run again\\.$', undefined, 'the file'],
    [Buffer.from(strictBuilder, 'utf8'), ' cannot be written \\(EACCES\\)\\. Nothing was written to it; let this account write it and its folder, then run again\\.$', undefined, 'its folder'],
  ]) {
    const { env, file } = envWith('{}', { snapshot: '{"role":"builder"}' });
    fs.writeFileSync(file, bytes);
    assert.equal(readMachineConfig(env, { refreshLastGood: false }).problem, problem);
    if (shut === 'the file') fs.chmodSync(file, 0o444);
    // No mode closes a folder on Windows, so a stand-in does on every platform.
    const { accessSync } = fs;
    if (shut === 'its folder') fs.accessSync = (at, ...rest) => { if (at === path.dirname(file)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return accessSync(at, ...rest); };
    try {
      let writable = shut !== 'the file';
      if (!writable) try { fs.closeSync(fs.openSync(file, 'r+')); writable = true; } catch { /* as it should be */ }
      requireCapability(writable === (shut !== 'the file'), 'READ-ONLY-WRITTEN', 'this account writes a read-only file (root on POSIX), so a config it may not write cannot be made');
      refusedSave(env, new RegExp(words), () => [fs.readFileSync(file, 'latin1'), readText(`${file}.last-good`), fs.readdirSync(path.dirname(file)).length]);
    } finally { fs.accessSync = accessSync; fs.chmodSync(file, 0o644); }
  }
  // The snapshot is best effort: one that may not be written stops no save.
  const { env, file } = envWith('{"role":"collector"}', { snapshot: '{"role":"collector"}' });
  fs.chmodSync(`${file}.last-good`, 0o444);
  try { saveConfig({ role: 'builder' }, env); } finally { fs.chmodSync(`${file}.last-good`, 0o644); }
  assert.equal(JSON.parse(readText(file)).role, 'builder');
});

test('a save over a link to a config that is away is refused, and one to a config not made yet is written through', () => {
  const { env, file } = envWith(null, { snapshot: strictBuilder });
  const there = path.join(path.dirname(file), 'dotfiles', 'fp.json');
  requireSymlink(there, file, 'a machine config that is a link');
  refusedSave(env, /fetchproof\.config\.json is a link to .*fp\.json, whose folder is not there\. Nothing was written to it; bring that folder back, or point the link at the file, then run again\.$/,
    () => [fs.lstatSync(file).isSymbolicLink(), fs.readdirSync(path.dirname(file)).sort(), readText(`${file}.last-good`)]);
  fs.mkdirSync(path.dirname(there));
  saveConfig({ role: 'builder' }, env);
  assert.deepEqual([fs.lstatSync(file).isSymbolicLink(), JSON.parse(readText(there)).role], [true, 'builder']);
});

test('install-hooks names an unreadable config save refusal without replacing it', () => {
  const original = '{"role":"bui';
  const { env, file } = envWith(original);
  const isolated = {
    ...env, FETCHPROOF_HOME: KIT_ROOT,
    FETCHPROOF_INSTALL_STATE: path.join(path.dirname(file), 'install.json'),
    GIT_CONFIG_GLOBAL: path.join(path.dirname(file), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  };
  const run = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--fail-closed', '--git-only'], {
    env: isolated, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(run.status, 2, `${run.stdout}${run.stderr}`);
  assert.match(run.stderr, /does not parse \(at line 1, column 13\), .* Nothing was saved: repair it, then run again\./);
  assert.doesNotMatch(run.stderr, /\n\s+at /);
  assert.equal(readText(file), original);
  assert.equal(fs.existsSync(isolated.FETCHPROOF_INSTALL_STATE), false);
  // What needs no save works over it, as before: the help, and the uninstall.
  for (const args of [['--help'], ['--uninstall', '--dry-run'], ['--uninstall']]) {
    const other = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), ...args], {
      env: { ...isolated, FETCHPROOF_EDIT_GATE_SETTINGS: path.join(path.dirname(file), 'settings.json') }, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    });
    assert.equal(other.status, 0, `${args.join(' ')}: ${other.stdout}${other.stderr}`);
    assert.equal(readText(file), original, args.join(' '));
  }
});

// Found sweeping ADR-0252's class again (2026-11-10): saveConfig read the config with `readText`, and a reading another
// program refused for a moment was the empty text, which does not parse. The save was then written from the last-good
// snapshot - a setting the operator wrote by hand since a reader last refreshed it, lost - and with no snapshot to hold,
// `--role`, the remedy CONFIG-UNREADABLE gave, wrote the role alone over every other setting. A config that is there and
// cannot be read is now refused, FILE_UNREADABLE, with nothing written (ADR-0252, amended), and install-hooks names it,
// exit 2. On the code before, each case below was written.
test('a config another program will not let a save read is not saved from the snapshot or as the role alone: the save refuses it, install-hooks names it', () => {
  const refusing = (files, fn) => {
    const held = new Set(files.map((f) => path.resolve(f)));
    const real = fs.readFileSync;
    fs.readFileSync = function (p, ...rest) {
      if (typeof p === 'string' && held.has(path.resolve(p))) throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      return real.call(this, p, ...rest);
    };
    try { fn(); return null; } catch (err) { return err; } finally { fs.readFileSync = real; }
  };
  const handEdited = '{"role":"collector","failOpen":false,"browserPath":"/opt/chrome/chrome"}';
  for (const [label, contents, snapshot, patch] of [
    // A hand edit no reader has seen yet: the snapshot is the config before it.
    ['the config refused, its snapshot older', handEdited, '{"role":"collector"}', { evidencePolicy: 'strict' }],
    ['the config refused, no snapshot, --role', handEdited, null, { role: 'builder' }],
  ]) {
    const { env, file } = envWith(contents, { snapshot });
    const err = refusing([file], () => saveConfig(patch, env));
    assert.equal(err?.code, 'FILE_UNREADABLE', `${label}: ${err ? err.message : `saved ${readText(file)}`}`);
    assert.match(err.message, /cannot be read \(EBUSY\) - another program may be holding it/, label);
    assert.equal(readText(file), contents, `${label}: the config was written`);
    assert.equal(readText(`${file}.last-good`), snapshot, `${label}: the snapshot was written`);
  }

  // install-hooks --role with the config held: named, exit 2, no stack, nothing written.
  const { env, file } = envWith(handEdited);
  const preload = path.join(tempDir('fp-config-refused-'), 'refuse.mjs');
  fs.writeFileSync(preload, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    'const held = path.resolve(process.env.FP_REFUSED_READ);',
    'const real = fs.readFileSync;',
    'fs.readFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });",
    '  return real.call(this, p, ...rest);',
    '};',
    '',
  ].join('\n'));
  const isolated = {
    ...env, FETCHPROOF_HOME: KIT_ROOT, FP_REFUSED_READ: file,
    FETCHPROOF_INSTALL_STATE: path.join(path.dirname(file), 'install.json'),
    GIT_CONFIG_GLOBAL: path.join(path.dirname(file), 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  };
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--role', 'builder', '--git-only'], {
    env: isolated, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(run.status, 2, `${run.stdout}${run.stderr}`);
  assert.match(run.stderr, /cannot be read \(EBUSY\) - another program may be holding it/);
  assert.doesNotMatch(run.stderr, /\n\s+at /);
  assert.equal(readText(file), handEdited);
  assert.equal(fs.existsSync(isolated.FETCHPROOF_INSTALL_STATE), false);
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F3: install-hooks saved --mode after it had written the
// settings file, so a config another program would not let the save read refused the run halfway - the commit gate
// installed, the settings file rewritten for the new mode, the config keeping the old one - under "Nothing was written
// to it". The role, the posture and the mode are saved in one save before anything else is written, and the dry run
// asks what that save would (`saveConfig`'s `dryRun`): refused, nothing is written, by the preview either (ADR-0252,
// amended 2026-11-13). On the code before, the run installed the gate and wrote the settings file, and the preview
// said it would.
test('install-hooks --mode over a config another program will not let it read writes nothing, and its dry run refuses as the run does', () => {
  const original = '{"role":"collector","failOpen":false,"editGate":{"mode":"ask"}}';
  const { env, file } = envWith(original);
  // The save's dry run decides as the save does, and writes nothing.
  assert.equal(saveConfig({ editGate: { mode: 'off' } }, env, { dryRun: true }).editGate.mode, 'off');
  assert.equal(readText(file), original, 'the dry run of the save wrote the config');
  assert.equal(fs.existsSync(`${file}.last-good`), false, 'the dry run of the save wrote the snapshot');

  const dir = path.dirname(file);
  const settings = path.join(dir, 'settings.json');
  writeText(settings, '{\n  "model": "operator-model"\n}\n');
  const preload = path.join(tempDir('fp-mode-refused-'), 'refuse.mjs');
  fs.writeFileSync(preload, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    'const held = path.resolve(process.env.FP_REFUSED_READ);',
    'const real = fs.readFileSync;',
    'fs.readFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });",
    '  return real.call(this, p, ...rest);',
    '};',
    '',
  ].join('\n'));
  // The kit in a home of its own: the run marks the machine beside the kit's folder (ADR-0312), which is not to be this checkout's.
  const agents = tempDir('fp-mode-agents-');
  fs.symlinkSync(KIT_ROOT, path.join(agents, 'fetchproof'), 'junction');
  const mark = path.join(agents, 'fetchproof.fail-closed');
  const isolated = {
    ...env, FETCHPROOF_HOME: path.join(agents, 'fetchproof'), FETCHPROOF_EDIT_GATE_SETTINGS: settings,
    FETCHPROOF_INSTALL_STATE: path.join(dir, 'install.json'), GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  };
  const shown = () => fs.readdirSync(dir).sort().map((name) => [name, fs.statSync(path.join(dir, name)).isFile() ? fs.readFileSync(path.join(dir, name), 'utf8') : '']);
  const before = shown();
  for (const args of [['--mode', 'off'], ['--dry-run', '--mode', 'off']]) {
    const run = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), ...args], {
      cwd: dir, env: { ...isolated, FP_REFUSED_READ: file }, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    });
    const said = `${args.join(' ')}: exit ${run.status}\n${run.stdout}${run.stderr}`;
    assert.equal(run.status, 2, said);
    assert.match(run.stderr, /fetchproof\.config\.json cannot be read \(EBUSY\) - another program may be holding it/, said);
    assert.doesNotMatch(run.stderr, /\n\s+at /, said);
    assert.doesNotMatch(run.stdout, /commit gate|edit gate|would set|would register/, said);
    assert.deepEqual(shown(), before, `${said}\na file was written`);
    assert.equal(fs.existsSync(mark), false, `${said}\nthe machine was marked`);
  }
  // The other program lets go: the mode is saved, and the settings file registered for it.
  const run = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--mode', 'off'], {
    cwd: dir, env: isolated, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  assert.equal(JSON.parse(readText(file)).editGate.mode, 'off');
  assert.match(readText(settings), /edit-gate\.mjs/);
  assert.equal(fs.existsSync(mark), true, 'the config says fail-closed, and the commit hook was not told');
});

// Found 2026-10-11: the browser transport and its error messages tell the operator to set
// browserPath (ADR-0088), but the config was read without it and rewritten without it, so
// `install-hooks --role builder` erased a browserPath the operator had set by hand.
test('browserPath is read from the machine config and survives a save', () => {
  const { env, file } = envWith(JSON.stringify({ browserPath: '/opt/google/chrome/chrome' }));
  assert.equal(loadConfig(env).browserPath, '/opt/google/chrome/chrome');
  saveConfig({ role: 'builder' }, env);
  assert.equal(JSON.parse(readText(file)).browserPath, '/opt/google/chrome/chrome', 'a save kept the key');
  assert.equal(loadConfig(envWith(JSON.stringify({ browserPath: 42 })).env).browserPath, '', 'a path that is not a string is not one');
});

test('a retired ENVIRONMENT variable is reported and never honoured', () => {
  const { env } = envWith(null, { extra: { CLAUDE_SETTINGS_PATH: '/somewhere/settings.json' } });
  const notes = retiredEnvNotes(env);
  assert.equal(notes[0].name, 'CLAUDE_SETTINGS_PATH');
  assert.equal(notes[0].replacement, RETIRED_ENV_VARS.CLAUDE_SETTINGS_PATH);
  assert.notEqual(runtimePaths(env).settingsPath, '/somewhere/settings.json', 'an export must not decide where the gate installs');
});

test('the retired variable goes quiet once its replacement is set', () => {
  const { env } = envWith(null, { extra: { CLAUDE_SETTINGS_PATH: '/old.json', FETCHPROOF_EDIT_GATE_SETTINGS: '/new.json' } });
  assert.equal(retiredEnvNotes(env).length, 0, 'an operator who set the new variable has answered the question');
  assert.equal(runtimePaths(env).settingsPath, '/new.json');
});

// The same review, finding 31: with CLAUDE_CONFIG_DIR set, Claude Code reads its settings there, and the edit gate was registered in
// ~/.claude/settings.json, which nothing reads, while doctor passed it. The two personal defaults follow the variable, after the kit's own
// settings (https://code.claude.com/docs/en/env-vars, read 2026-12-25; ADR-0063, amended). What is not a full path names no one folder.
test('CLAUDE_CONFIG_DIR moves the settings file and the skill root the kit uses by default, and no setting of its own', () => {
  const moved = path.join(tempDir('fp-claude-dir-'), 'claude');
  const { env } = envWith(null, { extra: { CLAUDE_CONFIG_DIR: moved } });
  assert.deepEqual([runtimePaths(env).settingsPath, skillLocations(env)], [path.join(moved, 'settings.json'), [path.join(moved, 'skills', 'research-first')]]);
  assert.equal(runtimePaths(env).projectSkillDir, RUNTIME_ANCHORS.projectSkillDir);
  assert.equal(runtimePaths({ ...env, FETCHPROOF_EDIT_GATE_SETTINGS: '/ours.json' }).settingsPath, '/ours.json');
  const own = envWith(JSON.stringify({ editGate: { settingsPath: '/ours.json' }, skillRoots: ['/ours'] }), { extra: { CLAUDE_CONFIG_DIR: moved } }).env;
  assert.deepEqual([runtimePaths(own).settingsPath, skillLocations(own)], ['/ours.json', [path.join('/ours', 'research-first')]]);
  for (const CLAUDE_CONFIG_DIR of ['', 'claude', '~/claude']) assert.equal(runtimePaths({ ...env, CLAUDE_CONFIG_DIR }).settingsPath, RUNTIME_ANCHORS.settingsPath, JSON.stringify(CLAUDE_CONFIG_DIR));
});

test('the anchors are DEFAULTS the machine config overrides', () => {
  const plain = envWith(null).env;
  assert.equal(runtimePaths(plain).settingsPath, RUNTIME_ANCHORS.settingsPath);
  assert.deepEqual(skillLocations(plain), RUNTIME_ANCHORS.skillRoots.map((root) => path.join(root, 'research-first')));

  const { env } = envWith(JSON.stringify({
    editGate: { settingsPath: '/custom/settings.json' },
    skillRoots: ['/custom/skills'],
    projectSkillDir: '.agent/skills',
  }));
  assert.equal(runtimePaths(env).settingsPath, '/custom/settings.json');
  assert.equal(runtimePaths(env).projectSkillDir, '.agent/skills');
  assert.deepEqual(skillLocations(env), [path.join('/custom/skills', 'research-first')]);
});

// Found 2026-10-02 (break-test): the 2026-10-01 fix type-checked `skillRoots`, and
// `editGate.settingsPath` was left as the one key `shape()` hands through raw. A hand-edited
// `{"editGate":{"settingsPath":42}}` reached `path.dirname` in `installEditGate`
// (`lib/installer.mjs:193`) and killed `install-hooks` - the command whose job is to bind the
// gates - with a raw ERR_INVALID_ARG_TYPE stack and Node's version footer: exit 1, nothing
// named. The front README is where an operator is told to hand-edit this file.
test('a settingsPath that is not a path falls back to the anchor, and install-hooks answers', () => {
  assert.equal(loadConfig(envWith(JSON.stringify({ editGate: { settingsPath: 42 } })).env).editGate.settingsPath, '',
    'a number is not a path, and it is not passed to path.dirname either');
  assert.equal(loadConfig(envWith(JSON.stringify({ editGate: { settingsPath: {} } })).env).editGate.settingsPath, '');
  assert.equal(loadConfig(envWith(JSON.stringify({ editGate: { settingsPath: '   ' } })).env).editGate.settingsPath, '',
    'whitespace is not a path');
  assert.equal(loadConfig(envWith(JSON.stringify({ editGate: { settingsPath: '/ok/settings.json' } })).env).editGate.settingsPath,
    '/ok/settings.json', 'a real path survives');

  // And the command the operator is told to run answers, in the shape it promises, with no
  // stack trace on either stream. The kit is "deployed" at KIT_ROOT - its hook is on disk -
  // so the installer reaches the settings write rather than refusing on the deployed check.
  const hostile = envWith(JSON.stringify({ editGate: { settingsPath: 42 } }));
  const home = tempDir('fp-install-hooks-home-');
  const run = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install-hooks.mjs'), '--edit-only'], {
    cwd: tempDir('fp-install-hooks-hostile-'), encoding: 'utf8', timeout: 60_000, windowsHide: true,
    // HOME and USERPROFILE both: os.homedir() reads USERPROFILE on Windows, and with HOME alone
    // the settings went to the runner's real profile and the assertion below failed there.
    env: { ...process.env, FETCHPROOF_CONFIG: hostile.file, FETCHPROOF_HOME: KIT_ROOT, HOME: home, USERPROFILE: home },
  });
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /ERR_INVALID_ARG_TYPE|at file:\/\//,
    `install-hooks died on a config typo instead of naming it: ${String(run.stderr).slice(0, 300)}`);
  assert.equal(run.status, 0, `install-hooks did not answer: ${String(run.stderr).slice(0, 300)}`);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'settings.json')),
    'with no usable path in the config, the runtime anchor is in charge');
});

// Found 2026-10-01 (break-test): every other key this file shapes is type-checked, and
// `skillRoots` was checked as an ARRAY but never as a list of paths. `{"skillRoots": [42]}`
// - or a null left behind in a hand-edited list - reached `path.join` and killed `doctor`
// with a raw ERR_INVALID_ARG_TYPE stack trace and Node's version footer: exit 1, nothing
// named, and the one command whose whole job is to name every problem and print its fix was
// the casualty. The front README is where an operator is told to hand-edit this file.
test('a skillRoots entry that is not a path is dropped, and doctor still answers', () => {
  assert.deepEqual(loadConfig(envWith(JSON.stringify({ skillRoots: [42] })).env).skillRoots, [],
    'a number is not a path, and it is not passed to path.join either');
  assert.deepEqual(
    loadConfig(envWith(JSON.stringify({ skillRoots: ['/ok', null, { root: '/x' }, '', '  ', '/also'] })).env).skillRoots,
    ['/ok', '/also'], 'the paths in the list survive; whatever is not one goes');

  // With nothing left, the documented defaults are in charge rather than a crash.
  const hostile = envWith(JSON.stringify({ skillRoots: [42] }));
  assert.deepEqual(skillLocations(hostile.env),
    RUNTIME_ANCHORS.skillRoots.map((root) => path.join(root, 'research-first')),
    'a config that names no usable root falls back to the anchors');

  // And the command the operator is told to run answers, in the shape it promises, with no
  // stack trace on either stream.
  const run = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'doctor.mjs'), '--json'], {
    cwd: tempDir('fp-doctor-hostile-'), encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, FETCHPROOF_CONFIG: hostile.file },
  });
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /ERR_INVALID_ARG_TYPE|at file:\/\//,
    `doctor died on a config typo instead of naming it: ${String(run.stderr).slice(0, 300)}`);
  assert.equal(typeof JSON.parse(String(run.stdout)).kitVersion, 'string', 'doctor did not report');
});

test('an unset role defaults to collector; a declared one is taken; ROLES stays the two', () => {
  assert.equal(machineRole(envWith(null).env), 'collector');
  assert.equal(machineRole(envWith(JSON.stringify({ role: 'builder' })).env), 'builder');
  assert.deepEqual([...ROLES], ['collector', 'builder'], 'unknown is a state, never something to declare');
});

test('collectionPolicy is the one answer to "may this machine collect?"', () => {
  const collector = collectionPolicy(envWith(JSON.stringify({ role: 'collector' })).env);
  assert.equal(collector.mayCollect, true);

  const builder = collectionPolicy(envWith(JSON.stringify({ role: 'builder' })).env);
  assert.equal(builder.mayCollect, false);
  assert.match(collectionRefusal(builder), /forges a corpus/);
});

// Independent audit 2026-11-04, FP-024 (F-6), the half about this refusal: a builder's refusal
// handed the agent `install-hooks.mjs --role collector`, ready to run - the command that makes the
// machine collect. Declaring a role is the operator's deliberate act (ADR-0010), and the refusal
// names the collector machine only (ADR-0225).
test('a builder\'s refusal names the collector machine and hands the agent no role to declare', () => {
  const builder = collectionPolicy(envWith(JSON.stringify({ role: 'builder' })).env);
  assert.equal(builder.mayCollect, false);
  const refusal = collectionRefusal(builder);
  assert.doesNotMatch(refusal, /--role|install-hooks/, `the refusal hands over a role declaration:\n${refusal}`);
  assert.match(builder.remedy, /^collect on the collector machine\b/, builder.remedy);
  assert.ok(builder.remedy.includes("this machine's role is the operator's declaration"), builder.remedy);
  // Nor does an unknown role's: it named `install-hooks.mjs --role collector|builder`, and pasted into a shell, where the `|` is
  // a pipe, that ran `--role collector` and said "builder: command not found" (Fable's review, 2026-12-24, F-30).
  for (const [text, snapshot] of [['{"role":"collecter"}', null], ['{"role":"bui', null], ['[1,2]', null], ['{"role":"bui', '{"role":"collecter"}']]) {
    const { env, file } = envWith(text, { snapshot });
    const unknown = collectionPolicy(env);
    assert.equal(unknown.role, 'unknown', text);
    assert.equal(unknown.remedy, `repair ${file} - its "role", collector or builder, is the operator's declaration, not a step of this task`);
    assert.doesNotMatch(collectionRefusal(unknown), /[|]|--role|install-hooks/, text);
  }
});

test('evidencePolicy is the operator\'s call, not the agent\'s', () => {
  assert.equal(evidencePolicy(envWith(null).env), 'pluralist');
  assert.equal(evidencePolicy(envWith(JSON.stringify({ evidencePolicy: 'strict' })).env), 'strict');
  // A value that is not a policy is the operator's typo, and it resolves to the restrictive
  // policy rather than the lax default (ADR-0121); until 2026-10-02 it read as pluralist.
  assert.equal(evidencePolicy(envWith(JSON.stringify({ evidencePolicy: 'whatever' })).env), 'strict');
});

test('loadConfig never throws on a hostile file - it resolves a posture instead', () => {
  for (const body of ['', 'null', '[]', '"a string"', '{', 'undefined']) {
    const { env } = envWith(body);
    assert.doesNotThrow(() => loadConfig(env), `body: ${JSON.stringify(body)}`);
  }
});

// Found 2026-09-28 (checking an outside break-test's risk list): with HOME set but EMPTY -
// some sudo and service environments - os.homedir() returns "", so the config path, the kit
// home and the install state were RELATIVE, resolved against whatever folder a command ran
// in. The home directory now falls back to the account's passwd entry.
test('an empty HOME does not make the machine paths relative to the cwd', () => {
  const probe = `import('${pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href}').then((m) => {
    process.stdout.write(JSON.stringify([m.CONFIG_PATH, m.INSTALL_STATE_PATH, m.agentsHome({}), m.kitHome({})]));
  });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    encoding: 'utf8', cwd: tempDir('fp-empty-home-cwd-'),
    env: { PATH: process.env.PATH, HOME: '', USERPROFILE: '', SystemRoot: process.env.SystemRoot },
  });
  assert.equal(r.status, 0, r.stderr);
  for (const p of JSON.parse(r.stdout)) assert.ok(path.isAbsolute(p), `a machine path is relative with HOME="": ${p}`);
});

// Seen on windows-latest CI (2026-09-28): with USERPROFILE empty, os.homedir() does not return
// "" there - it THROWS (uv_os_homedir ENOENT), and machine.mjs called it at import. Reproduced
// here on any platform by making it throw.
test('homeDir survives an os.homedir() that throws, and still answers an absolute path', () => {
  const real = os.homedir;
  os.homedir = () => { const err = new Error('A system error occurred: uv_os_homedir returned ENOENT'); err.code = 'ERR_SYSTEM_ERROR'; throw err; };
  let home;
  try { home = homeDir(); } finally { os.homedir = real; }
  assert.ok(home && path.isAbsolute(home), `homeDir() gave ${JSON.stringify(home)}`);
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 8: a config the filesystem would not show -
// behind a folder this user may not search (EACCES, EPERM), a link that loops - was read as absent, the fail-open
// default, by `exists`, which reads every failure so. It is there and cannot be read: its snapshot answers, else
// fail-closed, as for a config that does not parse. Nothing at the name, or a file where a folder of the path should be
// (ENOENT, ENOTDIR), is absent still (ADR-0234, amended 2026-11-15).
test('a config the filesystem will not show is unreadable, not absent: its snapshot answers, else fail-closed', () => {
  const { env, file } = envWith('{"failOpen": true}');
  const realAccess = fs.accessSync;
  const refuse = (code) => {
    fs.accessSync = function refused(p, ...rest) {
      if (path.resolve(String(p)) === path.resolve(file)) throw Object.assign(new Error(`${code}: refused, access '${p}'`), { code });
      return realAccess.call(this, p, ...rest);
    };
  };
  try {
    for (const code of ['EACCES', 'EPERM', 'ELOOP']) {
      refuse(code);
      const read = readMachineConfig(env, { refreshLastGood: false });
      assert.equal(read.state, 'unreadable', `${code} read as ${read.state}`);
      assert.equal(read.resolvedFrom, 'fallback-closed');
      assert.equal(read.settings.failOpen, false);
      assert.equal(read.problem, `cannot be looked at (${code})`);
      assert.equal(posture(env).exitCode, 2);
    }
    writeText(`${file}.last-good`, '{"failOpen": true}');
    const held = readMachineConfig(env, { refreshLastGood: false });
    assert.equal(held.resolvedFrom, 'snapshot', 'a config that cannot be looked at did not hold its snapshot');
    assert.equal(held.settings.failOpen, true);
    for (const code of ['ENOENT', 'ENOTDIR']) {
      refuse(code);
      assert.equal(readMachineConfig(env, { refreshLastGood: false }).state, 'absent', `${code} is no config there`);
    }
  } finally {
    fs.accessSync = realAccess;
  }
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 10: with extensions.worktreeConfig - which `git
// sparse-checkout` turns on - `git config --worktree core.hooksPath` displaces the commit gate in that worktree, and the
// local scope alone was read, so preflight, install-hooks and doctor said nothing of it. The repository's own value is
// read in both scopes, the local first, and the unset doctor and install-hooks print names the scope that holds it
// (ADR-0131, amended 2026-11-15).
test('a core.hooksPath set for this worktree alone is the repository\'s own, and its unset names --worktree', () => {
  requireGit('a worktree-scoped core.hooksPath');
  const dir = tempDir('fp-worktree-hookspath-');
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'research', 'raw'), { recursive: true });            // a project: elsewhere doctor names no command that changes git
  const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: gitPaths.env, windowsHide: true });
  assert.equal(git('-c', 'init.templateDir=', 'init', '-q').status, 0);
  assert.equal(localHooksPathOverride(repo, gitPaths), null);
  git('config', 'core.repositoryformatversion', '1');
  git('config', 'extensions.worktreeConfig', 'true');
  const set = git('config', '--worktree', 'core.hooksPath', '.no-hooks');
  assert.equal(set.status, 0, `git could not set a value for this worktree: ${set.stderr}`);
  assert.notEqual(git('config', '--local', '--get', 'core.hooksPath').status, 0, 'the fixture set the local scope, so this proves nothing');
  assert.equal(localHooksPathOverride(repo, gitPaths), '.no-hooks', 'a value set for this worktree was not read as the repository\'s own');
  assert.deepEqual(machineLib.repositoryHooksPath?.(repo, gitPaths), { value: '.no-hooks', scope: 'worktree' });
  const home = path.join(dir, 'home');
  const env = { ...process.env, HOME: home, USERPROFILE: home, FETCHPROOF_CONFIG: path.join(home, 'fetchproof.config.json'),
    FETCHPROOF_INSTALL_STATE: path.join(home, 'install.json') };
  const warned = gateHealth(repo, { env, gitPaths: { ...gitPaths, cwd: repo }, record: false }).find((f) => f.name === 'gate-local-override');
  assert.ok(warned, 'doctor said nothing of a value that displaces the gate in this worktree');
  assert.ok(warned.detail.includes('core.hooksPath=.no-hooks for this worktree'), warned.detail);
  assert.equal(warned.fix, 'git config --worktree --unset core.hooksPath');
  const preview = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo, dryRun: true });
  assert.deepEqual(preview.displaced && { local: preview.displaced.local, scope: preview.displaced.scope }, { local: '.no-hooks', scope: 'worktree' },
    `install-hooks' dry run did not report the displacement: ${JSON.stringify(preview)}`);
  // The unset doctor names removes it. Where both scopes hold one, the worktree's is the one git runs (git-config(1),
  // SCOPES), and it is named first: the local had been, and its unset took husky from every other worktree and left the
  // value git runs here (round 4 of that review, 2026-11-15, finding 7). The local is named once that is unset.
  assert.equal(git('config', '--worktree', '--unset', 'core.hooksPath').status, 0);
  assert.equal(localHooksPathOverride(repo, gitPaths), null);
  git('config', '--worktree', 'core.hooksPath', '.no-hooks');
  git('config', '--local', 'core.hooksPath', '.husky');
  assert.deepEqual(machineLib.repositoryHooksPath?.(repo, gitPaths), { value: '.no-hooks', scope: 'worktree' });
  assert.equal(gateHealth(repo, { env, gitPaths: { ...gitPaths, cwd: repo }, record: false }).find((f) => f.name === 'gate-local-override')?.fix,
    'git config --worktree --unset core.hooksPath');
  git('config', '--worktree', '--unset', 'core.hooksPath');
  assert.deepEqual(machineLib.repositoryHooksPath?.(repo, gitPaths), { value: '.husky', scope: 'local' });
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), findings 7 and 9: a core.hooksPath set for one worktree
// to the machine-wide gate's own folder was reported as displacing the gate while git ran it - preflight --strict failed,
// doctor wrote a false line in research/overrides.log - and a value set to the empty string, under which git runs none of
// the gate's hooks, was read as unset by doctor, preflight and install-hooks alike, a truthiness test. The repository's own
// is the value git runs, named when it is not the machine-wide folder, an empty one included (ADR-0131, amended
// 2026-11-26).
test('a repository core.hooksPath naming the machine-wide folder is no displacement, and an empty one is one', () => {
  requireGit('a repository core.hooksPath beside the machine-wide one');
  const dir = tempDir('fp-hookspath-effective-');
  const wide = path.join(dir, 'kit', 'githooks');
  fs.mkdirSync(wide, { recursive: true });
  const gitPaths = { env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } };
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: gitPaths.env, windowsHide: true });
  assert.equal(git('-c', 'init.templateDir=', 'init', '-q').status, 0);
  assert.equal(git('config', '--global', 'core.hooksPath', wide).status, 0);
  const home = path.join(dir, 'home');
  const env = { ...process.env, HOME: home, USERPROFILE: home, FETCHPROOF_CONFIG: path.join(home, 'fetchproof.config.json'),
    FETCHPROOF_INSTALL_STATE: path.join(home, 'install.json') };
  const doctor = () => gateHealth(repo, { env, gitPaths: { ...gitPaths, cwd: repo }, record: false });
  // An empty local value: git runs no hook of the gate's, and every reader names it.
  assert.equal(git('config', '--local', 'core.hooksPath', '').status, 0);
  assert.deepEqual(machineLib.repositoryHooksPath?.(repo, gitPaths), { value: '', scope: 'local' });
  assert.equal(localHooksPathOverride(repo, gitPaths), '', 'preflight\'s reader read an empty value as unset');
  const warned = doctor().find((f) => f.name === 'gate-local-override');
  assert.ok(warned?.detail.includes('core.hooksPath="" (empty, so git runs none of the gate\'s hooks)'), `doctor: ${warned?.detail}`);
  assert.ok(doctor().some((f) => f.name === 'gate-hooks-path'), 'doctor did not say the effective core.hooksPath is not the machine-wide one');
  const preview = installCommitGate({ kitHome: KIT_ROOT, env, gitPaths, cwd: repo, dryRun: true });
  assert.equal(preview.displaced?.local, '', `install-hooks' dry run read an empty value as unset: ${JSON.stringify(preview)}`);
  // The machine-wide folder set for this worktree, over a local value git does not run: no displacement, nothing to say.
  git('config', '--local', 'core.hooksPath', '.husky');
  git('config', 'core.repositoryformatversion', '1');
  git('config', 'extensions.worktreeConfig', 'true');
  assert.equal(git('config', '--worktree', 'core.hooksPath', wide).status, 0);
  assert.equal(machineLib.repositoryHooksPath?.(repo, gitPaths), null, 'a worktree value that names the gate\'s folder was called a displacement');
  assert.equal(localHooksPathOverride(repo, gitPaths), null);
  assert.ok(!doctor().some((f) => f.name === 'gate-local-override' || f.name === 'gate-hooks-path'), 'doctor reported the gate as displacing itself');
  // An empty value for this worktree is one.
  git('config', '--worktree', 'core.hooksPath', '');
  assert.deepEqual(machineLib.repositoryHooksPath?.(repo, gitPaths), { value: '', scope: 'worktree' });
});

// The review from six points of view (2026-12-24), F-1, and ADR-0298: with `editGate.approve` on, Claude Code does not ask before an edit,
// so an approval covers a project's files alone, and of those none that decides what it allows or what the gates check. By name: Claude
// Code's own protected paths. By place: what those names stand for under another one, the kit, its config and record, and git's hooks and
// config - each as spelled and where the write lands. What cannot be told is not covered. The free rows are the healthy setups the rule
// must leave alone. What an install used counts as well, by its record: a hook is not always given the CLAUDE_CONFIG_DIR the install had (the
// phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 4).
test('an approval covers a project\'s files and no other, and none that decides permissions or the gates, by any of its names', () => {
  requireGit("git's own answer for its hooks and its config files");
  const { approvalCovers } = machineLib;
  const top = fs.realpathSync.native(tempDir('fp-decides-'));
  const at = (...names) => path.join(top, ...names);
  const slashed = (p) => p.split(path.sep).join('/');
  const LF = String.fromCharCode(10);
  const global = at('gitconfig-of-the-machine');
  writeText(global, ['[user]', 'name = a', 'email = a@example.invalid', '[commit]', 'gpgsign = false', '[include]', `path = ${slashed(at('inc', 'read.cfg'))}`,
    '[includeIf "gitdir:/nowhere/"]', 'path = inc/not-read.cfg', '[init]', `templateDir = ${slashed(at('template'))}`, '[fetchproof]', `previousHooksPath = ~/${slashed(path.relative(homeDir(), at('hooks-before')))}`, ''].join(LF));
  writeText(at('inc', 'read.cfg'), `[a]${LF}b = 1${LF}`);
  fs.mkdirSync(at('template'));
  const kit = at('agents', 'fetchproof');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1', FETCHPROOF_HOME: kit, FETCHPROOF_CONFIG: at('conf', 'fp.json'),
    FETCHPROOF_INSTALL_STATE: at('conf', 'record.json'), FETCHPROOF_EDIT_GATE_SETTINGS: at('conf', 'settings-elsewhere.json'), CLAUDE_CONFIG_DIR: at('claude-of-another-name') };
  const git = (cwd, ...args) => assert.equal(spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 20_000 }).status, 0, `git ${args.join(' ')}`);
  const project = at('project');
  writeText(path.join(project, 'src', 'app.js'), 'x');
  git(project, 'init', '-q');
  git(project, 'config', 'core.hooksPath', 'tools/hooks');
  git(project, 'add', '-A');
  git(project, 'commit', '-q', '--no-verify', '-m', 'x');
  // The two layouts whose repository is no folder named .git; the second holds its worktrees.
  git(top, 'init', '-q', '--separate-git-dir', at('apart.gd'), at('apart'));
  git(top, 'clone', '-q', '--bare', project, at('shop.git'));
  git(at('shop.git'), 'worktree', 'add', '-q', at('shop.git', 'main'), '-b', 'w');
  git(project, 'worktree', 'add', '-q', path.join(project, '.claude', 'worktrees', 'one'), '-b', 'one');
  writeText(at('claude-of-another-name', 'settings.json'), '{}');
  fs.symlinkSync(at('claude-of-another-name'), at('to-claude'), 'junction');
  fs.symlinkSync(at('nowhere'), at('to-nothing'), 'junction');
  fs.mkdirSync(at('other', 'settings-kept-here'), { recursive: true });
  fs.symlinkSync(at('other', 'settings-kept-here'), at('other', '.claude'), 'junction');
  writeText(at('conf', 'fp.json'), '{}');
  writeText(at('conf', 'record.json'), JSON.stringify({ kitHome: at('kit-of-last-week'), installedInto: { settings: [at('claude-of-last-week', 'settings.json'), at('conf', 'given.json')], skillRoots: [at('skills-of-last-week')] } }));
  fs.linkSync(at('conf', 'fp.json'), at('second-name.json'));
  fs.symlinkSync(at('inc'), path.join(project, 'out'), 'junction');

  const free = ['src/app.js', 'src/new/deep.js', 'research/MAP.md', '.gitignore', '.github/workflows/ci.yml', 'claude/settings.json', '.claude/worktrees/one/src/app.js',
    at('apart', 'a.js'), at('apart', 'new', 'deep.js'), at('shop.git', 'main', 'src', 'app.js')];
  const loose = [at('notes.md'), at('inc', 'free.txt'), at('conf', 'other.json'), at('new', 'folders', 'deep.md'), 'out/free.txt', at('to-claude', 'worktrees', 'x', 'a.js')];
  const held = ['.claude/settings.json', '.CLAUDE/skills/x/SKILL.md', '.claude/worktrees/one/.claude/settings.json', '.claude/worktrees/one/.git', path.join(homeDir(), '.claude', 'settings.json'),
    path.join(homeDir(), '.claude.json'), path.join(homeDir(), '.bashrc'), '.mcp.json', '.vscode/tasks.json', '.husky/pre-commit', '.npmrc', 'research/GATE_OFF', 'research/kit.json', 'src/../.git/config',
    at('claude-of-another-name', 'settings.json'), at('to-claude', 'settings.json'), at('to-claude', 'skills', 'x', 'SKILL.md'), at('other', '.claude', 'settings.json'),
    ...['settings.json', 'hooks/guard.sh', 'agents/a.md', 'CLAUDE.md'].map((rel) => at('claude-of-last-week', ...rel.split('/'))), at('skills-of-last-week', 'x', 'SKILL.md'), at('conf', 'given.json'),
    at('kit-of-last-week', 'hooks', 'edit-gate.mjs'),
    path.join(kit, 'hooks', 'edit-gate.mjs'), at('conf', 'fp.json.last-good'), at('conf', 'record.json'), at('conf', 'settings-elsewhere.json'),
    global, at('inc', 'read.cfg'), at('inc', 'not-read.cfg'), at('template', 'hooks', 'pre-commit'), at('hooks-before', 'pre-commit'),
    'tools/hooks/pre-commit', at('apart.gd', 'hooks', 'pre-commit'), at('apart.gd', 'config'), at('apart.gd', 'info', 'attributes'), at('shop.git', 'hooks', 'pre-receive'),
    at('conf', 'fp.json'), at('second-name.json'), at('to-nothing'), at('to-nothing', 'a.js')];
  if (process.platform === 'win32') {
    const B = String.fromCharCode(92);
    held.push(...['.', ' ', '::$DATA'].map((end) => `${at('conf', 'record.json')}${end}`), `${B}${B}localhost${B}share${B}x.md`);
  }
  const wrong = (cwd, files, want) => files.filter((file) => approvalCovers(path.resolve(project, file), { cwd, env }) !== want);
  assert.deepEqual(wrong(project, free, true), [], 'an approval covers these: a project\'s, and they change nothing it may not');
  assert.deepEqual(wrong(project, loose, false), [], 'an approval covers none of these: they land in no project');
  // From a session in the folder that holds them all, so that none is left out for being in no project.
  assert.deepEqual(wrong(top, loose, true), [], 'an approval covers these: they land below the session\'s folder');
  assert.deepEqual(wrong(top, held, false), [], 'an approval covers none of these: they decide permissions or the gates, or cannot be told');
  assert.equal(approvalCovers(path.join(KIT_ROOT, 'lib', 'gate.mjs'), { cwd: path.dirname(KIT_ROOT), env }), false, 'nor a file of the kit that judges');
  // The hooks are its repository's from any folder, and the session's wherever they stand.
  assert.equal(approvalCovers(path.join(project, 'tools', 'hooks', 'pre-push'), { cwd: top, env }), false);
  git(project, 'config', 'core.hooksPath', slashed(at('apart', 'hooks-of-several')));
  assert.deepEqual([project, top].map((cwd) => approvalCovers(at('apart', 'hooks-of-several', 'pre-commit'), { cwd, env })), [false, true]);
  // What nothing can be asked about is covered by none: no git, a repository git refuses to read, a folder this user may not search.
  const without = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'PATH'));
  assert.equal(approvalCovers('src/app.js', { cwd: project, env: { ...without, PATH: at('empty') } }), false);
  const others = { ...env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' };
  const refused = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: project, env: others, encoding: 'utf8', windowsHide: true, timeout: 20_000 }).status !== 0;
  assert.equal(approvalCovers('src/app.js', { cwd: project, env: others }), !refused);
  const { lstatSync } = fs;
  fs.lstatSync = (p, ...rest) => { if (path.dirname(String(p)) === path.join(project, 'shut')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return lstatSync(p, ...rest); };
  try { assert.deepEqual(['shut/a.js', 'open/a.js'].map((file) => approvalCovers(file, { cwd: project, env })), [false, true]); } finally { fs.lstatSync = lstatSync; }

  // A project's folder is the session's, or a repository's: neither where it is a home, a folder above one or a root. The home is a
  // repository, as a dotfiles one is, and holds a plain folder and a repository; one environment names it by a link, one in other letters.
  const [home, account] = [at('kept', 'M\u00e4rta'), at('accounts', 'marta')];
  const [twin, other] = ['M\u00e4rz', 'MA\u0308RZ'].map((name) => at('twins', name));   // two folders, but where the disk takes the names for one
  for (const dir of [path.join(home, 'work'), path.join(home, 'src', 'shop'), account, at('links'), at('plain'), twin, other]) fs.mkdirSync(dir, { recursive: true });
  for (const dir of [home, path.join(home, 'src', 'shop')]) git(dir, 'init', '-q');
  for (const [to, name] of [[home, at('links', 'home')], [home, at('to-home')], [at('plain'), at('to-plain')]]) fs.symlinkSync(to, name, 'junction');
  const named = { HOME: home };
  const root = path.parse(top).root;
  const { userInfo, homedir } = os;
  os.userInfo = () => ({ homedir: account });
  try {
    for (const [what, cwd, file, over, want] of [
      ['a session in a folder of no repository', at('plain'), 'a.md', {}, true],
      ['the same, a new file in new folders', at('plain'), 'new/folders/a.md', {}, true],
      ['the same by a link', at('to-plain'), 'a.md', {}, true],
      ['the file by a link into it', at('plain'), at('to-plain', 'a.md'), {}, true],
      ['the session named in other letters, where the disk takes them for the same', at('PLAIN'), at('plain', 'a.md'), {}, fs.existsSync(at('PLAIN'))],
      ['the folder above a session\'s', at('plain'), '../a.md', {}, false],
      ['a folder beside a session\'s, the same name in other letters', twin, path.join(other, 'a.md'), {}, fs.readdirSync(at('twins')).length === 1],
      ['a session in the home', home, 'notes.md', named, false],
      ['a session in the home, by a link', at('to-home'), 'notes.md', named, false],
      ['a session in the home, which the environment names by a link', home, 'notes.md', { HOME: at('to-home') }, false],
      ['a session in the home, which it names in other letters', home, 'notes.md', { HOME: at('KEPT', 'MA\u0308RTA') }, false],
      ['a session in the account\'s home, where the environment names another', account, 'notes.md', named, false],
      ['a session in the home of this process, where the environment names none', homeDir(), 'notes.md', { HOME: undefined }, false],
      ['a session above the home, which the environment names by a link', at('kept'), 'notes.md', { HOME: at('to-home') }, false],
      ['a session above that link', at('links'), 'notes.md', { HOME: at('links', 'home') }, false],
      ['a session in the root above the home', root, at('plain', 'a.md'), named, false],
      ['a file of the home\'s own repository', project, path.join(home, 'notes.md'), named, false],
      ['a folder of the home, the session\'s', path.join(home, 'work'), 'a.md', named, true],
      ['a repository in the home, from anywhere', at('plain'), path.join(home, 'src', 'shop', 'a.js'), named, true],
      ['a repository in the home, from a session in it', home, 'src/shop/a.js', named, true],
    ]) assert.equal(approvalCovers(file, { cwd, env: { ...env, ...over } }), want, what);
    // Another drive's root has no home below it.
    os.homedir = () => ['Q:', 'home'].join(path.sep);
    os.userInfo = () => { throw new Error('this user has no entry'); };
    assert.equal(approvalCovers(at('plain', 'a.md'), { cwd: root, env: { ...env, HOME: '' } }), false, 'a session in a root no home is below');
  } finally { Object.assign(os, { userInfo, homedir }); }
}, { periods: 2 });

// The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 5: `wsl` typed in a Windows prompt starts in the
// Windows profile, no home of the Linux account's, so an approval covered its .ssh and its Startup folder, and from a drive's root the whole
// drive. A drive Linux has mounted, its Users folder and each profile there are homes too, by the mount table of the session's machine; what
// lies below them is a project's as before (ADR-0298, amended).
test('an approval covers no Windows drive or profile that Linux has mounted, and the projects on it as before', () => {
  requireGit("git's own answer for the repository a file is in");
  const drive = path.join(fs.realpathSync.native(tempDir('fp-drive-')), 'a drive');
  const at = (...names) => path.join(drive, ...names);
  for (const dir of [at('Users', 'me', 'code'), at('work'), at('shop', 'src')]) fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: at('gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  assert.equal(spawnSync('git', ['-c', 'init.templateDir=', 'init', '-q'], { cwd: at('shop'), env, windowsHide: true }).status, 0);
  const mounted = drive.split(path.sep).join('/').replaceAll(' ', '\\040');
  const { readFileSync } = fs;
  const covers = (line, cwd, file) => {
    fs.readFileSync = (p, ...rest) => (p === '/proc/self/mounts' ? `sysfs /sys sysfs rw 0 0\n${line}\n` : readFileSync(p, ...rest));
    try { return machineLib.approvalCovers(path.resolve(cwd, file), { cwd, env }); } finally { fs.readFileSync = readFileSync; }
  };
  const wsl = `C:\\134 ${mounted} 9p rw,noatime,aname=drvfs;path=C:\\;uid=1000 0 0`;
  for (const [cwd, file, onDrive] of [
    [drive, 'x.txt', false], [drive, 'Users/me/.ssh/config', false], [at('Users'), 'me/x.cmd', false], [at('Users', 'me'), '.ssh/config', false], [at('Users', 'me'), 'x.txt', false],
    [at('Users', 'me', 'code'), 'a.md', true], [at('work'), 'new/a.md', true], [drive, 'shop/src/a.js', true], [at('shop'), 'src/a.js', true],
  ]) assert.equal(covers(wsl, cwd, file), onDrive, `${file} from ${cwd}`);
  // The other lines such a mount has, and a disk of Linux's own, whose root is a folder like another.
  for (const [line, onDrive] of [[`C: ${mounted} drvfs rw,noatime,uid=1000 0 0`, false], [`share ${mounted} 9p rw,aname=drvfs;path=Z:\\ 0 0`, false], [`/dev/sda1 ${mounted} ext4 rw 0 0`, true]]) {
    assert.equal(covers(line, drive, 'x.txt'), onDrive, line);
  }
});
