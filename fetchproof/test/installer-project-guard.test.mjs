// ADR-0006: --into binds only a project, and refusal precedes every deployment write.
// ADR-0305: a file the kit did not write, or that was changed since, is left and named in every folder an install writes.
import { spawnSync } from 'node:child_process';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT, makeProject, makePassingProject, requireGit, requireSymlink, fixtureCommitArgs, fixtureInitArgs } from './harness.mjs';
import { readText, sha256, today, writeText } from '../lib/core.mjs';
import { evaluate, SCAFFOLDING } from '../lib/gate.mjs';
import { boundDrift, deploy, deployedDrift, driftNote, shippedSkills } from '../lib/installer.mjs';
import { RECORD, SKILLS_REVISION } from '../lib/shipped.mjs';

describe('installer project guard');

function fixture() {
  const home = tempDir('fp-project-guard-');
  const from = path.join(home, 'source');
  const kitHome = path.join(home, 'deployed-kit');
  const personal = path.join(home, 'personal-skills');
  const into = path.join(home, 'unrelated-folder');
  const state = path.join(home, 'install-state.json');
  const config = path.join(home, 'config.json');
  writeText(path.join(from, 'README.md'), '# new kit\n');
  writeText(path.join(from, 'bin', 'selftest.mjs'), '// fixture runner\n');
  writeText(path.join(from, 'skill', 'SKILL.md'), '# new research-first\n');
  // The files every kit ships (ADR-0111), so a deployment of this source is a kit folder.
  for (const rel of ['lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs']) writeText(path.join(from, ...rel.split('/')), '// fixture kit\n');
  writeText(path.join(into, 'notes.txt'), 'unrelated folder\n');
  writeText(config, JSON.stringify({ skillRoots: [personal] }) + '\n');
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, APPDATA: home,
    FETCHPROOF_HOME: kitHome, FETCHPROOF_CONFIG: config, FETCHPROOF_INSTALL_STATE: state,
  };
  // An older version of the kit is installed, one file of which this one ships no more.
  const old = path.join(home, 'old-source');
  for (const rel of ['README.md', 'lib/core.mjs', 'bin/gate.mjs', 'bin/preflight.mjs', 'orphan.txt']) writeText(path.join(old, ...rel.split('/')), `// old kit, ${rel}\n`);
  writeText(path.join(old, 'skill', 'SKILL.md'), '# old personal skill\n');
  assert.equal(deploy({ from: old, kitHome, env }).ok, true);
  return { from, kitHome, personal, into, state, home, env };
}

function tree(file) {
  if (!fs.existsSync(file)) return null;
  if (fs.statSync(file).isFile()) return fs.readFileSync(file).toString('hex');
  return Object.fromEntries(fs.readdirSync(file).sort().map((name) => [name, tree(path.join(file, name))]));
}

function deploymentState(f) {
  // Config reads have their own last-good snapshot policy; this assertion concerns
  // the kit, personal/project skills and installation state owned by deployment.
  return { kit: tree(f.kitHome), personal: tree(f.personal), project: tree(f.into), state: tree(f.state) };
}

for (const dryRun of [false, true]) {
  test(`${dryRun ? 'preview' : 'deploy'} refuses an unrelated project before copying, pruning or recording`, () => {
    const f = fixture();
    const before = deploymentState(f);
    const result = deploy({ ...f, dryRun });
    assert.equal(result.ok, false, 'a folder without a project marker was accepted');
    assert.equal(result.dryRun, dryRun);
    assert.match(result.refused, /not a project/);
    assert.ok(result.refused.includes(f.into), 'the refusal did not name the project path');
    assert.deepEqual(deploymentState(f), before, 'refusal changed deployment or project state');
  });

  test(`install ${dryRun ? '--dry-run ' : ''}--into reports refusal with exit 2 and leaves deployments intact`, () => {
    const f = fixture();
    const before = deploymentState(f);
    const args = [path.join(KIT_ROOT, 'bin', 'install.mjs'), '--into', f.into];
    if (dryRun) args.push('--dry-run');
    const result = spawnSync(process.execPath, args, {
      cwd: f.home, env: f.env, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    });
    assert.equal(result.status, 2, result.stderr || result.stdout);
    assert.match(result.stderr, /install: refused/);
    assert.match(result.stderr, /not a project/);
    assert.ok(result.stderr.includes(f.into), 'the CLI refusal did not name the project path');
    assert.doesNotMatch(result.stdout, /(?:would deploy|deployed \d+ files)/);
    assert.deepEqual(deploymentState(f), before, 'CLI refusal changed deployment or project state');
  });
}

test('missing, file and malformed-marker project paths are refused on the real run and preview', () => {
  for (const kind of ['missing', 'file', 'agents-directory', 'research-file']) {
    for (const dryRun of [false, true]) {
      const f = fixture();
      f.into = path.join(f.home, `project-${kind}`);
      if (kind === 'file') writeText(f.into, 'a file is not a project directory\n');
      if (kind === 'agents-directory') fs.mkdirSync(path.join(f.into, 'AGENTS.md'), { recursive: true });
      if (kind === 'research-file') writeText(path.join(f.into, 'research'), 'a file is not a research directory\n');
      const before = deploymentState(f);
      const result = deploy({ ...f, dryRun });
      assert.equal(result.ok, false, `${kind} target was accepted`);
      assert.match(result.refused, /not a project/);
      assert.deepEqual(deploymentState(f), before);
    }
  }
});

test('each ADR-0006 marker permits binding, including a .git file, and no --into still deploys', () => {
  for (const marker of ['git-directory', 'git-file', 'agents', 'research', 'none']) {
    const f = fixture();
    if (marker === 'git-directory') fs.mkdirSync(path.join(f.into, '.git'));
    if (marker === 'git-file') {
      fs.mkdirSync(path.join(f.home, 'git-metadata'));
      writeText(path.join(f.into, '.git'), 'gitdir: ../git-metadata\n');
    }
    if (marker === 'agents') writeText(path.join(f.into, 'AGENTS.md'), '# project\n');
    if (marker === 'research') fs.mkdirSync(path.join(f.into, 'research'));
    if (marker === 'none') f.into = '';
    const preview = deploy({ ...f, dryRun: true });
    assert.equal(preview.refused, undefined, `${marker} was refused by the preview`);
    const result = deploy(f);
    assert.equal(result.ok, true, `${marker} was refused by the deploy`);
    assert.equal(fs.readFileSync(path.join(f.kitHome, 'README.md'), 'utf8'), '# new kit\n');
    assert.equal(fs.existsSync(path.join(f.kitHome, 'orphan.txt')), false, 'valid deployment no longer mirrors');
    assert.equal(fs.readFileSync(path.join(f.personal, 'research-first', 'SKILL.md'), 'utf8'), '# new research-first\n');
    if (marker === 'none') assert.equal(result.bound, '');
    else {
      assert.equal(result.bound, path.join(f.into, '.claude', 'skills', 'research-first'));
      assert.equal(fs.readFileSync(path.join(result.bound, 'SKILL.md'), 'utf8'), '# new research-first\n');
    }
  }
});

// The review from six points of view (2026-12-24), F-13: an install wrote over an edited personal research-first without a word, where it
// leaves and names an edited set skill. It has the set's rule now (ADR-0146, amended), and a copy nobody edited is still updated: by its
// folder's record, and where an older kit wrote it, which kept none, by the hash that kit's install state holds, or by the record of the
// deployed kit (ADR-0305). Not by what lies in that kit: one change made there and in the copy had it written over without a word (the
// phase-2 review of the install, 2026-12-25, finding 8).
test('an edited personal research-first is left and named, and one nobody edited is updated, its folder\'s record there or not', () => {
  const f = { ...fixture(), into: '' };
  const copy = path.join(f.personal, 'research-first');
  const read = () => fs.readFileSync(path.join(copy, 'SKILL.md'), 'utf8');
  const edited = '# old personal skill\nmy own line\n';
  writeText(path.join(copy, 'SKILL.md'), edited);
  for (const [change, from, dryRun] of [['there alone', f.from, true], ['in the deployed kit too', f.kitHome, false], ['in the deployed kit too', f.from, true], ['in the deployed kit too', f.from, false]]) {
    if (change !== 'there alone') writeText(path.join(f.kitHome, 'skill', 'SKILL.md'), edited);
    assert.deepEqual(deploy({ ...f, from, dryRun }).skillConflicts, [copy], `${change}, from ${path.basename(from)}, dryRun=${dryRun}: the edited copy is not named`);
    assert.equal(read(), edited, `${change}, from ${path.basename(from)}, dryRun=${dryRun}: the edited copy was written over`);
  }
  const drift = deployedDrift(f);
  assert.equal(drift.skills.find((s) => s.location === copy).left, true);
  assert.equal(drift.drifted, 0, 'a copy an install leaves is counted as drift an install would end');
  writeText(path.join(f.from, 'README.md'), '# newer kit\n');
  assert.equal(driftNote(deployedDrift(f)), 'kit: 1 stale (e.g. README.md)', 'or is named beside what one would end');
  // The remedy the words name: the copy moved away, and install again.
  fs.renameSync(copy, `${copy}-mine`);
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# new research-first\n');
  // By the record alone: the deployed kit's skill is another.
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.kitHome, 'skill', 'SKILL.md'), '# a kit put there another way\n');
  assert.equal(deployedDrift(f).skills.find((s) => s.location === copy).left, false);
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# research-first v2\n', 'a copy nobody edited was not updated');
  // Written by an older kit, so with no record: by the hash the install state holds, by the kit the state names, and by the one deployed.
  const [before, elsewhere] = [path.join(f.home, 'source-before'), path.join(f.home, 'the-kit-before')];
  fs.cpSync(f.from, before, { recursive: true });
  writeText(path.join(before, 'skill', 'SKILL.md'), '# from the kit before\n');
  const away = { ...f.env, FETCHPROOF_INSTALL_STATE: path.join(f.home, 'away.json'), FETCHPROOF_CONFIG: path.join(f.home, 'away-config.json') };
  writeText(away.FETCHPROOF_CONFIG, JSON.stringify({ skillRoots: [path.join(f.home, 'away-skills')] }));
  assert.equal(deploy({ from: before, kitHome: elsewhere, env: away }).ok, true);
  const known = [
    ['# hashed by an older kit\n', (text) => ({ skillSetHashes: { [path.resolve(copy)]: sha256(text) } })],
    ['# from the kit before\n', () => ({ kitHome: elsewhere })],
    ['# research-first v2\n', () => ({})],
  ];
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v3\n');
  for (const [text, state] of known) {
    writeText(path.join(f.kitHome, 'skill', 'SKILL.md'), '# research-first v2\n');
    writeText(path.join(copy, 'SKILL.md'), text);
    fs.rmSync(path.join(f.personal, RECORD), { force: true });
    writeText(f.state, JSON.stringify({ skills: [], ...state(text) }));
    assert.deepEqual(deploy(f).skillConflicts, [], `${text.trim()}: a copy an older kit wrote is called edited`);
    assert.equal(read(), '# research-first v3\n');
    assert.equal(JSON.parse(fs.readFileSync(f.state, 'utf8')).skillSetHashes, undefined, 'what the kit wrote is recorded in two places');
  }
  // One that cannot be read is no edit, and refuses the deploy before anything is written.
  fs.renameSync(path.join(copy, 'SKILL.md'), path.join(copy, 'SKILL.old.md'));
  fs.mkdirSync(path.join(copy, 'SKILL.md'));
  assert.equal(deployedDrift(f).skills.find((s) => s.location === copy).left, false, 'a copy an install refuses over is said to be left');
  const now = deploymentState(f);
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, dryRun });
    assert.equal(result.ok, false);
    assert.ok(result.refused.includes(path.join(copy, 'SKILL.md')) && result.refused.includes('No deployment files were changed'), result.refused);
  }
  assert.deepEqual(deploymentState(f), now);
});

// Of a project a run told to take the set out does not reach it says what does take it out there, since no later install does; and it names
// each project it writes into, one whose research-first is left too, and the record that is new there, which a commit of what git tracks
// leaves out (the phase-2 review of the install, 2026-12-25, findings 24, 26 and 36). It says when to commit that too, as README does: the
// commit gate refuses it while the project's research is open (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 10).
test('install says of an edited personal research-first what it says of a set skill, not to bind a project, and names each file it would keep or leave', () => {
  const f = fixture();
  const [older, edited] = projectsIn(f, ['older', 'edited']);
  const gone = path.join(f.home, 'drive', 'project-gone');
  for (const project of [older, edited]) writeText(path.join(bound(project), 'SKILL.md'), '# an older kit\'s\n');
  writeText(f.state, JSON.stringify({ ...JSON.parse(fs.readFileSync(f.state, 'utf8')), boundProjects: [bound(gone), bound(older)], skillSetHashes: { [path.resolve(bound(older))]: sha256('# an older kit\'s\n') } }));
  writeText(path.join(f.personal, 'research-first', 'SKILL.md'), '# mine\n');
  writeText(path.join(f.personal, 'gap-audit', 'SKILL.md'), '# mine too\n');
  writeText(path.join(f.kitHome, 'lib', 'core.mjs'), '// mine\n');
  writeText(path.join(f.kitHome, 'notes.txt'), 'mine\n');
  const preview = (...args) => {
    const said = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install.mjs'), '--dry-run', ...args],
      { cwd: f.home, env: f.env, encoding: 'utf8', timeout: 60_000, windowsHide: true });
    assert.equal(said.status, 0, said.stderr);
    return said;
  };
  const said = preview('--skill-set', 'off');
  const why = "as it is: a skill of the same name that is not the kit's, or the kit's copy edited since it was deployed.";
  for (const line of [
    `would leave ${path.join(f.personal, 'research-first')} ${why} Rename or remove it, then run install again, to get the kit's.`,
    `would leave ${path.join(f.personal, 'gap-audit')} ${why} Remove it yourself if you do not want it.`,
    `would copy 1 file(s) changed since the kit wrote them to ${path.resolve(f.kitHome)}.bak-${today()}, and would replace them: lib/core.mjs`,
    `would leave 1 file(s) in ${f.kitHome} as they are: the kit did not write them, or they were changed since: notes.txt`,
    `would skip bound project ${bound(gone)}: ${path.dirname(gone)} is not reachable - kept in the bound projects, in case it is a drive or share that comes back; only install.mjs --skill-set off, run again, takes the set out there`,
  ]) assert.ok(said.stderr.split('\n').includes(line), `${line}\n--- in\n${said.stderr}`);
  const commit = `; commit its new ${RECORD} with the skills, in a research project once its gate passes: until then the commit gate takes only research/ and the scaffold's files`;
  const bind = preview('--into', edited);
  for (const line of [
    `would bind into project -> ${path.dirname(bound(edited))} (${shippedSkills(KIT_ROOT).length} set skills; research-first was left)${commit}`,
    `would refresh bound project -> ${bound(older)}${commit}`,
  ]) assert.ok(bind.stdout.split('\n').includes(line), `${line}\n--- in\n${bind.stdout}`);
  // The gate's own answer to that commit, in a project whose gate fails and in one whose gate passes: what the line says of it, and README.
  const skills = ['research-first/SKILL.md', RECORD].map((name) => `.claude/skills/${name}`);
  const takes = (project, ...stagedPaths) => evaluate(project, { gate: 'commit', stagedPaths, env: f.env, record: false }).allow;
  assert.deepEqual([takes(makeProject(), ...skills), takes(makeProject(), 'research/MAP.md', ...SCAFFOLDING), takes(makePassingProject(), ...skills)], [false, true, true]);
  const readme = readText(path.join(KIT_ROOT, '..', 'README.md')).replace(/\s+/g, ' ').replaceAll('`', '');
  assert.ok(readme.includes(`Commit ${RECORD} with them${commit.split('with the skills')[1]}`), 'README says when to commit them otherwise than the install does');
});

// #328: ADR-0006 says re-running install.mjs updates every bound copy. A plain re-run updated the
// personal root only, and the install state remembered one bound project - the last.
const bound = (project, name = 'research-first') => path.join(project, '.claude', 'skills', name);
const readSkill = (project, name) => fs.readFileSync(path.join(bound(project, name), 'SKILL.md'), 'utf8');
function projectsIn(f, names) {
  return names.map((name) => {
    const dir = path.join(f.home, `project-${name}`);
    writeText(path.join(dir, 'AGENTS.md'), '# a project\n');
    return dir;
  });
}

test('a plain reinstall refreshes every bound project and leaves the copies a project edited, and so does --into', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  const [one, two, edited, unbound, gone] = projectsIn(f, ['one', 'two', 'edited', 'unbound', 'gone']);
  const drive = path.join(f.home, 'drive');
  const offline = path.join(drive, 'project-offline');
  writeText(path.join(offline, 'AGENTS.md'), '# a project on a drive\n');
  const recorded = () => JSON.parse(fs.readFileSync(f.state, 'utf8'));
  for (const into of [one, two, edited, unbound, gone, offline]) assert.equal(deploy({ ...f, into }).ok, true);
  assert.deepEqual(recorded().boundProjects, [one, two, edited, unbound, gone, offline].map((p) => bound(p)), 'the state forgot all but the last bound project');
  assert.equal(recorded().bound, bound(offline), '`bound` is no longer the last-bound path an older kit reads');

  // The kit moves on. Project two edited its copy of a set skill and "edited" its research-first;
  // "unbound" removed its skill folder by hand; "gone" was deleted from a folder that is still
  // there; "offline" sits on a drive that is not there at all - unmounted, or a share offline.
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  writeText(path.join(bound(two, 'demo'), 'SKILL.md'), '# demo, as project two wrote it\n');
  writeText(path.join(bound(edited), 'SKILL.md'), '# research-first, as this project wrote it\n');
  fs.rmSync(bound(unbound), { recursive: true, force: true });
  fs.rmSync(gone, { recursive: true, force: true });
  fs.rmSync(drive, { recursive: true, force: true });

  const preview = deploy({ ...f, into: '', dryRun: true });
  // Project "edited" is named by its folder of skills: its set is brought up to date, and its research-first left (finding 36).
  const refreshed = [bound(one), bound(two), path.dirname(bound(edited))];
  assert.deepEqual(preview.refresh, refreshed, 'the preview would refresh a copy the project edited');
  assert.deepEqual(preview.dropped, [bound(unbound), bound(gone)]);
  assert.deepEqual(preview.skipped.map((s) => s.dir), [bound(offline)]);
  for (const left of [bound(two, 'demo'), bound(edited)]) assert.ok(preview.skillConflicts.includes(left), `the preview did not name ${left}`);

  const result = deploy({ ...f, into: '' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.refreshed, refreshed);
  assert.deepEqual(result.dropped, [bound(unbound), bound(gone)], 'a project removed from disk was not dropped (#328)');
  assert.deepEqual(result.skipped.map((s) => s.dir), [bound(offline)]);
  assert.match(result.skipped[0].why, /not reachable/);
  assert.deepEqual(result.failed, []);
  for (const project of [one, two]) assert.equal(readSkill(project, 'research-first'), '# research-first v2\n', `${project} was not refreshed`);
  assert.equal(readSkill(edited, 'research-first'), '# research-first, as this project wrote it\n', 'a research-first the project edited was overwritten');
  assert.equal(readSkill(one, 'demo'), '# demo v2\n');
  assert.equal(readSkill(two, 'demo'), '# demo, as project two wrote it\n', 'a set skill the project edited was overwritten');
  for (const left of [bound(two, 'demo'), bound(edited)]) assert.ok(result.skillConflicts.includes(left));
  assert.equal(fs.existsSync(gone), false, 'a project that is not there was written again');
  assert.equal(fs.existsSync(drive), false, 'a drive that is not there was written to');
  assert.equal(fs.existsSync(bound(unbound)), false, 'a project unbound by hand was bound again');
  assert.deepEqual(recorded().boundProjects, [one, two, edited, offline].map((p) => bound(p)), 'a dropped project was kept, or one it could not reach was dropped');
  assert.equal(recorded().bound, bound(offline));

  // An explicit --into leaves the copy the project edited too, and names it (ADR-0305); it writes the kit's where that is moved away.
  const again = deploy({ ...f, into: edited });
  assert.deepEqual([again.ok, again.bound, again.skillConflicts.includes(bound(edited))], [true, path.dirname(bound(edited)), true]);
  assert.equal(readSkill(edited, 'research-first'), '# research-first, as this project wrote it\n', '--into wrote over the copy the project edited');
  assert.equal(recorded().bound, bound(edited));
  fs.renameSync(bound(edited), `${bound(edited)}-ours`);
  assert.equal(deploy({ ...f, into: edited }).bound, bound(edited));
  assert.equal(readSkill(edited, 'research-first'), '# research-first v2\n');

  // The CLI says what it refreshed, dropped and skipped (it deploys this repository's kit).
  fs.rmSync(bound(two), { recursive: true, force: true });
  const cli = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install.mjs')], {
    cwd: f.home, env: f.env, encoding: 'utf8', timeout: 60_000, windowsHide: true,
  });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  assert.ok(cli.stdout.includes(`refreshed bound project -> ${bound(one)}`), cli.stdout);
  assert.ok(cli.stdout.includes(`dropped ${bound(two)} from the bound projects`), cli.stdout);
  assert.ok(cli.stderr.includes(`skipped bound project ${bound(offline)}`), cli.stderr);
});

// A bound project that cannot be written - a read-only mount, a locked file - threw out of every
// later install, `--into` another project included, after the kit and the personal skills had been
// rewritten and before the state was.
test('a bound project that cannot be written is reported, and the deploy and the state go on', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v1\n');
  const [stuck, other, later] = projectsIn(f, ['stuck', 'other', 'later']);
  for (const into of [stuck, other]) assert.equal(deploy({ ...f, into }).ok, true);
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v2\n');
  // A folder where the kit writes a file: refused on every platform, as a locked file is.
  fs.rmSync(path.join(bound(stuck), 'references', 'guide.md'));
  fs.mkdirSync(path.join(bound(stuck), 'references', 'guide.md'));

  for (const into of ['', later]) {
    const result = deploy({ ...f, into });
    assert.equal(result.ok, true, `into=${into || '(none)'}: a project that cannot be written stopped the deploy`);
    assert.deepEqual(result.failed.map((x) => x.dir), [bound(stuck)]);
    assert.ok(result.failed[0].why, 'the failure does not say why');
    assert.ok(result.refreshed.includes(bound(other)), 'the project after it was not refreshed');
    assert.equal(readSkill(other, 'research-first'), '# research-first v2\n');
    assert.equal(fs.readFileSync(path.join(f.personal, 'research-first', 'SKILL.md'), 'utf8'), '# research-first v2\n');
    const state = JSON.parse(fs.readFileSync(f.state, 'utf8'));
    assert.ok(state.boundProjects.includes(bound(stuck)), 'a project that could not be written was dropped from the record');
    if (into) assert.equal(state.bound, bound(later), 'the state was not written after the failure');
  }
  assert.equal(readSkill(later, 'research-first'), '# research-first v2\n', '--into a new project did not bind it');
});

// A bound copy whose SKILL.md cannot be READ was reported as one the project edited, with `install
// --into that project` as the remedy - which then failed on the same file. It is a failure, with why.
test('a bound copy the kit cannot read is reported as failed with the reason, not as edited', () => {
  const f = fixture();
  const [unreadable, other] = projectsIn(f, ['unreadable', 'other']);
  for (const into of [unreadable, other]) assert.equal(deploy({ ...f, into }).ok, true);
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  // A folder where SKILL.md was: unreadable as a file on every platform, as a locked one is.
  fs.rmSync(path.join(bound(unreadable), 'SKILL.md'));
  fs.mkdirSync(path.join(bound(unreadable), 'SKILL.md'));
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, into: '', dryRun });
    assert.deepEqual(result.failed.map((x) => x.dir), [bound(unreadable)], `dryRun=${dryRun}`);
    assert.match(result.failed[0].why, /not a file/);
    assert.equal(result.skillConflicts.includes(bound(unreadable)), false, 'an unreadable copy was reported as an edit');
  }
  assert.equal(readSkill(other, 'research-first'), '# research-first v2\n');
  assert.ok(JSON.parse(fs.readFileSync(f.state, 'utf8')).boundProjects.includes(bound(unreadable)));
});

/** `fs.copyFileSync` refused for each target `refuses` holds for, as a full disk or a file another program holds refuses it, while `run` runs. */
function copyRefused(refuses, run) {
  const real = fs.copyFileSync;
  fs.copyFileSync = (from, to, ...rest) => {
    if (refuses(String(to))) throw Object.assign(new Error(`EACCES: permission denied, copyfile '${from}' -> '${to}'`), { code: 'EACCES' });
    return real(from, to, ...rest);
  };
  try { return run(); } finally { fs.copyFileSync = real; }
}

// An explicit --into a project that cannot be written still throws - after the personal set skills
// were written, and before their hashes reached the state, so from the next kit update on they read
// as copies the operator edited and were never updated again. What stands in the way before anything is written - a folder where the kit
// writes a file - refuses the deploy.
test('an --into that throws leaves what the deploy wrote before it known as the kit\'s, and one that cannot be read is refused first', () => {
  const f = fixture();
  const demo = path.join(f.personal, 'demo', 'SKILL.md');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  assert.equal(deploy({ ...f, into: '' }).ok, true);
  const [stuck] = projectsIn(f, ['stuck']);
  fs.mkdirSync(path.join(bound(stuck), 'SKILL.md'), { recursive: true });
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  const before = deploymentState(f);
  for (const dryRun of [true, false]) assert.match(deploy({ ...f, into: stuck, dryRun }).refused, /SKILL\.md cannot be read \(not a file\)/);
  assert.deepEqual(deploymentState(f), before, 'a refused --into wrote something');
  fs.rmdirSync(path.join(bound(stuck), 'SKILL.md'));
  // Its SKILL.md is written, and the file after it is refused.
  writeText(path.join(f.from, 'skill', 'references', 'a.md'), 'a\n');
  assert.throws(() => copyRefused((to) => to.startsWith(path.join(bound(stuck), 'references')), () => deploy({ ...f, into: stuck })), { code: 'EACCES' }, 'an --into that could not be written was reported done');
  assert.equal(fs.readFileSync(demo, 'utf8'), '# demo v2\n');
  const state = JSON.parse(fs.readFileSync(f.state, 'utf8'));
  assert.equal((state.boundProjects ?? []).includes(bound(stuck)), false, 'a binding that failed was recorded');

  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v3\n');
  const next = deploy({ ...f, into: '' });
  assert.deepEqual([next.ok, next.skillConflicts], [true, []], 'the kit\'s own copy now reads as somebody else\'s');
  assert.equal(fs.readFileSync(demo, 'utf8'), '# demo v3\n');
  // Nor does what was written of the project's copy, to a kit on another machine, which has the record alone to go by (ADR-0305).
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v3\n');
  assert.deepEqual([deploy({ ...fixture(), from: f.from, into: stuck }).skillConflicts, readSkill(stuck, 'research-first')], [[], '# research-first v3\n']);
});

// Fable's review, 2026-12-24, F-31, F-28, F-32 and F-39 (ADR-0305): one rule for every folder an install writes. A file the kit did not
// write, or that was changed since, is left and named, by the preview too; in the kit's own home a changed one is copied beside it first.

// F-31: a set skill was the kit's by its SKILL.md alone, so an install removed the files the operator had put in it, and wrote over the ones
// he had changed, and said nothing. Nor with the same change made in the deployed kit (the phase-2 review of the install, 2026-12-25, finding 8).
for (const inHome of [false, true]) test(`in a skill of the kit's, personal or bound, what the operator put there or changed${inHome ? ', in the deployed kit too,' : ''} stays and is named, and the rest is brought up to date`, () => {
  const f = fixture();
  const [project] = projectsIn(f, ['own-files']);
  const demo = (rel) => path.join(f.from, 'skills', 'demo', ...rel.split('/'));
  for (const rel of ['SKILL.md', 'references/kept.md', 'references/retired.md']) writeText(demo(rel), `${rel} v1\n`);
  assert.equal(deploy({ ...f, into: project }).ok, true);
  const copies = [path.join(f.personal, 'demo'), bound(project, 'demo')];
  const home = path.join(f.kitHome, 'skills', 'demo');
  for (const copy of inHome ? [...copies, home] : copies) {
    writeText(path.join(copy, 'evals', 'evals.json'), '{}\n');
    writeText(path.join(copy, 'references', 'kept.md'), 'changed here\n');
  }
  writeText(demo('SKILL.md'), 'SKILL.md v2\n');
  writeText(demo('references/kept.md'), 'references/kept.md v2\n');
  fs.rmSync(demo('references/retired.md'));
  for (const dryRun of [true, false]) {
    const { left, skillConflicts } = deploy({ ...f, into: '', dryRun });
    const [ofHome, inCopies] = [left.filter(({ dir }) => dir === f.kitHome), left.filter(({ dir }) => dir !== f.kitHome)];
    assert.deepEqual([inCopies, skillConflicts], [copies.map((dir) => ({ dir, files: ['references/kept.md', 'evals/evals.json'] })), []], `dryRun=${dryRun}`);
    assert.deepEqual(ofHome, inHome ? [{ dir: f.kitHome, files: ['skills/demo/evals/evals.json'] }] : [], `dryRun=${dryRun}`);
  }
  for (const copy of copies) {
    assert.deepEqual(['SKILL.md', 'references/kept.md', 'references/retired.md', 'evals/evals.json'].map((rel) => {
      try { return fs.readFileSync(path.join(copy, ...rel.split('/')), 'utf8'); } catch { return null; }
    }), ['SKILL.md v2\n', 'changed here\n', null, '{}\n'], copy);
  }
  assert.equal(deployedDrift(f).drifted, 0, 'what an install leaves is counted as drift one would end');
  // One of the set whose SKILL.md is gone, or whose every file is, is a skill turned off: it is left whole, by each later install too.
  fs.rmSync(path.join(copies[0], 'SKILL.md'));
  fs.rmSync(copies[1], { recursive: true });
  fs.mkdirSync(copies[1]);
  for (let n = 0; n < 2; n += 1) {
    assert.deepEqual([deploy({ ...f, into: '' }).skillConflicts, copies.map((dir) => fs.existsSync(path.join(dir, 'SKILL.md')))], [copies, [false, false]]);
  }
});

// What githooks/pre-applypatch held from 2026-10-21 to 2026-11-10: one version of the ones `lib/shipped-files.json` lists.
const OLD_HOOK = `${['#!/bin/sh', '# fetchproof: hand this hook on to what git would have run without the kit (ADR-0112).',
  '# Every hook name git knows has a copy of this file; hand-on.sh beside it does the work.', 'lib="$(dirname "$0")/hand-on.sh"',
  '[ -f "$lib" ] || exit 0', '. "$lib"', 'hand_on "${0##*/}" "$@"'].join('\n')}\n`;

// F-28: a first install that stopped part-way was refused the second time, for files "the kit does not ship" that it did, by the command its
// own words said to run again. It was refused still where it was killed in the middle of a file (the phase-2 review of the install,
// 2026-12-25, finding 19): the one file cut short, which the record there names, is kept and replaced as a changed one is.
test('a first install that stopped part-way runs again, an older kit\'s too, and one file that is not the kit\'s refuses it', () => {
  const f = { ...fixture(), into: '' };
  fs.rmSync(f.state);
  const first = { ...f, kitHome: path.join(f.home, 'first', 'fetchproof') };
  assert.throws(() => copyRefused((to) => to === path.join(first.kitHome, 'lib', 'core.mjs'), () => deploy(first)), { code: 'EACCES' });
  assert.ok(fs.existsSync(path.join(first.kitHome, 'README.md')), 'the first install wrote nothing, so this checks nothing');
  const cut = (rel) => writeText(path.join(first.kitHome, ...rel.split('/')), '//');
  cut('bin/gate.mjs');
  cut('README.md');
  assert.match(deploy({ ...first, dryRun: true }).refused ?? '', /holds files the kit did not write/, 'two files that are not as the kit wrote them are taken for one cut short');
  fs.rmSync(path.join(first.kitHome, 'bin'), { recursive: true });
  // What a kill leaves of the record is no file of anybody's.
  writeText(path.join(first.kitHome, `.${RECORD}.tmp-1-0a1b2c3d`), '{');
  const again = deploy(first);
  assert.deepEqual([again.ok, again.left, again.kept?.files], [true, [], ['README.md']], again.refused);
  assert.equal(fs.readFileSync(path.join(first.kitHome, 'README.md'), 'utf8'), '# new kit\n');
  // One an older kit began holds no record of it.
  for (const [name, text, ok] of [['older', OLD_HOOK, true], ['theirs', `${OLD_HOOK}# mine\n`, false]]) {
    const kitHome = path.join(f.home, name, 'fetchproof');
    writeText(path.join(kitHome, 'githooks', 'pre-applypatch'), text);
    const result = deploy({ ...f, kitHome });
    assert.equal(result.ok, ok, `${name}: ${result.refused}`);
    if (ok) continue;
    assert.ok(result.refused.includes('it holds files the kit did not write (githooks/pre-applypatch)') && result.refused.includes('Move them out of it'), result.refused);
    assert.deepEqual(tree(kitHome), { githooks: { 'pre-applypatch': Buffer.from(text).toString('hex') } });
  }
});

test('in the kit\'s home a file changed since is copied beside the home before it is replaced, and one the kit did not write stays', () => {
  const f = { ...fixture(), into: '' };
  writeText(path.join(f.kitHome, 'lib', 'core.mjs'), '// mine\n');
  writeText(path.join(f.kitHome, 'notes', 'todo.txt'), 'mine\n');
  const kept = `${path.resolve(f.kitHome)}.bak-${today()}`;
  // An install run from there does not take what was changed for what the kit wrote.
  assert.equal(deploy({ ...f, from: f.kitHome }).ok, true);
  const before = tree(f.kitHome);
  const preview = deploy({ ...f, dryRun: true });
  assert.deepEqual([preview.kept, preview.left, preview.prune], [{ dir: kept, files: ['lib/core.mjs'] }, [{ dir: f.kitHome, files: ['notes/todo.txt'] }], ['orphan.txt']]);
  assert.ok(deployedDrift(f).kit.changed.includes('lib/core.mjs'), 'an install would replace the file, and doctor does not say that it differs');
  // No copy, no replacement: nothing in the home is written before the copy is there.
  assert.throws(() => copyRefused((to) => to.startsWith(kept), () => deploy(f)), { code: 'EACCES' });
  assert.deepEqual(tree(f.kitHome), before, 'the home was written with no copy kept');
  const result = deploy(f);
  assert.deepEqual([result.kept, result.left, result.pruned], [{ dir: `${kept}-2`, files: ['lib/core.mjs'] }, preview.left, preview.prune]);
  assert.deepEqual(tree(result.kept.dir), { lib: { 'core.mjs': Buffer.from('// mine\n').toString('hex') } });
  assert.equal(fs.readFileSync(path.join(f.kitHome, 'lib', 'core.mjs'), 'utf8'), '// fixture kit\n');
  assert.equal(fs.readFileSync(path.join(f.kitHome, 'notes', 'todo.txt'), 'utf8'), 'mine\n');
  assert.deepEqual([deploy(f).kept, deployedDrift(f).drifted], [null, 0]);
  // An update that stops part-way leaves files of two versions there, and the next kit knows both for the kit's.
  for (const rel of ['README.md', 'lib/core.mjs']) writeText(path.join(f.from, ...rel.split('/')), `// v3, ${rel}\n`);
  assert.throws(() => copyRefused((to) => to === path.join(f.kitHome, 'lib', 'core.mjs'), () => deploy(f)), { code: 'EACCES' });
  assert.equal(fs.readFileSync(path.join(f.kitHome, 'README.md'), 'utf8'), '// v3, README.md\n', 'nothing was written before the refusal, so this checks nothing');
  writeText(path.join(f.from, 'README.md'), '// v4, README.md\n');
  assert.deepEqual([deploy(f).kept, deployedDrift(f).drifted], [null, 0]);
});

// F-32: with FETCHPROOF_HOME naming a working tree of the kit, an install from another clone took back its edits and removed the files not
// committed. A repository above the home that does not hold it - a home folder under git - is no such tree.
test('an install into a kit home that is a git checkout is refused whole while it would undo what is not committed there', () => {
  requireGit('a kit home that is a checkout');
  const f = { ...fixture(), into: '' };
  const git = (cwd, ...args) => {
    const r = spawnSync('git', args, { cwd, env: { ...f.env, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
  };
  const commit = () => { git(f.kitHome, 'add', '-A'); git(f.kitHome, '-c', 'user.name=n', '-c', 'user.email=n@example.invalid', ...fixtureCommitArgs('the kit')); };
  git(f.home, ...fixtureInitArgs());
  writeText(path.join(f.kitHome, 'README.md'), '# mine\n');
  assert.deepEqual(deploy({ ...f, dryRun: true }).kept?.files, ['README.md'], 'a home folder under git stops the update of a kit it does not hold');
  git(f.kitHome, ...fixtureInitArgs());
  commit();
  writeText(path.join(f.from, 'lib', 'new.mjs'), '// new in this kit\n');
  writeText(path.join(f.kitHome, 'lib', 'core.mjs'), '// my edit\n');
  writeText(path.join(f.kitHome, 'lib', 'new.mjs'), '// my own, not committed\n');
  writeText(path.join(f.kitHome, 'lib', 'my-wip.mjs'), '// wip\n');
  const before = deploymentState(f);
  for (const dryRun of [true, false]) {
    const { ok, refused } = deploy({ ...f, dryRun });
    assert.equal(ok, false, `dryRun=${dryRun}: an install into a checkout with work in it went on`);
    assert.ok(refused.includes('would write over 2 file(s) there that were changed since the kit wrote them and are not committed: ')
      && refused.includes('lib/core.mjs') && refused.includes('lib/new.mjs') && !refused.includes('my-wip'), refused);
  }
  assert.deepEqual(deploymentState(f), before);
  commit();
  assert.equal(deploy(f).ok, true, 'a checkout with nothing to lose is refused');
  assert.equal(fs.readFileSync(path.join(f.kitHome, 'lib', 'my-wip.mjs'), 'utf8'), '// wip\n');
  // What that install wrote is not committed, and is the kit's: the next update goes on.
  writeText(path.join(f.from, 'lib', 'new.mjs'), '// a newer kit\'s\n');
  assert.deepEqual([deploy(f).ok, fs.readFileSync(path.join(f.kitHome, 'lib', 'new.mjs'), 'utf8')], [true, '// a newer kit\'s\n']);
});

// A project's skills travel with it, between machines whose kits differ, and neither machine has the other's install state: the record beside
// them says what they were. A hash does not say which of two versions came first, so the record says that too.
test('a project shared by two machines: the newer kit updates the older one\'s copies, and the older one leaves the newer one\'s and says so', () => {
  const [older, newer] = [fixture(), fixture()];
  const [project] = projectsIn(older, ['shared']);
  for (const [f, version] of [[older, 'v1'], [newer, 'v2']]) for (const rel of ['skill/SKILL.md', 'skills/demo/SKILL.md']) writeText(path.join(f.from, ...rel.split('/')), `${rel} ${version}\n`);
  assert.equal(deploy({ ...older, into: project }).ok, true);
  const dir = path.dirname(bound(project));
  const record = () => fs.readFileSync(path.join(dir, RECORD), 'utf8');
  assert.equal(record().includes(older.home) || record().includes(path.basename(older.home)), false, 'a file that is committed names a folder of the operator\'s');
  // git writes CR LF into a work tree on Windows.
  for (const name of ['research-first', 'demo']) writeText(path.join(bound(project, name), 'SKILL.md'), readSkill(project, name).replace('\n', '\r\n'));
  const updated = deploy({ ...newer, into: project });
  assert.deepEqual([updated.skillConflicts, updated.newer, readSkill(project, 'demo')], [[], [], 'skills/demo/SKILL.md v2\n'], 'the copies another machine\'s kit wrote read as edited');
  // A kit whose skills changed writes a higher number.
  const said = JSON.parse(record());
  for (const skill of Object.values(said.skills)) skill.revision += 1;
  writeText(path.join(dir, RECORD), JSON.stringify(said));
  for (const dryRun of [true, false]) {
    const result = deploy({ ...older, into: project, dryRun });
    assert.deepEqual([result.newer, result.skillConflicts], [[{ dir, names: ['research-first', 'demo'] }], []], `dryRun=${dryRun}`);
  }
  assert.equal(readSkill(project, 'demo'), 'skills/demo/SKILL.md v2\n', 'an older kit replaced a newer one\'s copy');
  assert.deepEqual(boundDrift({ from: older.from, root: project, env: older.env }).map((s) => s.newer), [true, true]);
  // The older kit's copy of one, taken as its words say, is of the older kit's revision: with the newer one's kept, each kit between the two
  // left it as written by a newer kit (the phase-2 review of the install, 2026-12-25, finding 25).
  fs.rmSync(bound(project, 'demo'), { recursive: true });
  assert.equal(deploy({ ...older, into: project }).ok, true);
  assert.deepEqual([readSkill(project, 'demo'), ...['demo', 'research-first'].map((name) => JSON.parse(record()).skills[name].revision)],
    ['skills/demo/SKILL.md v1\n', SKILLS_REVISION, SKILLS_REVISION + 1]);
  // An edit is an edit to both.
  writeText(path.join(bound(project, 'demo'), 'SKILL.md'), 'as the project wrote it\n');
  for (const f of [older, newer]) assert.deepEqual(deploy({ ...f, into: project }).skillConflicts, [bound(project, 'demo')]);
});

// F-39: the install put 24 general skills beside research-first, with no way to decline them.
test('--skill-set off takes the set out of the personal and the bound folders, leaves what was changed, and is remembered until on', () => {
  const f = fixture();
  const [project] = projectsIn(f, ['without-the-set']);
  for (const name of ['demo', 'other']) for (const rel of ['SKILL.md', 'references/more.md']) writeText(path.join(f.from, 'skills', name, ...rel.split('/')), `${name} ${rel}\n`);
  assert.equal(deploy({ ...f, into: project }).ok, true);
  writeText(path.join(f.personal, 'other', 'references', 'more.md'), 'mine\n');
  writeText(path.join(f.personal, 'someone-elses', 'SKILL.md'), 'not the kit\'s\n');
  const names = (dir) => fs.readdirSync(dir).filter((name) => name !== RECORD).sort();
  const takenOut = [path.join(f.personal, 'demo'), bound(project, 'demo'), bound(project, 'other')];
  // A program that stands in the folder of one keeps that folder there, on Windows; no file of it, and it is no skill of anybody's.
  const rmdir = fs.rmdirSync;
  fs.rmdirSync = (dir) => { if (dir === takenOut[0]) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); rmdir(dir); };
  try {
    for (const dryRun of [true, false]) {
      const result = deploy({ ...f, into: '', dryRun, skillSet: 'off' });
      assert.deepEqual([result.takenOut, result.skillConflicts], [takenOut, [path.join(f.personal, 'other')]], `dryRun=${dryRun}`);
      assert.equal(fs.readdirSync(takenOut[0]).length, dryRun ? 2 : 0);
    }
  } finally { fs.rmdirSync = rmdir; }
  assert.deepEqual([names(f.personal), names(path.dirname(bound(project)))], [['demo', 'other', 'research-first', 'someone-elses'], ['research-first']]);
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  const plain = deploy({ ...f, into: '' });
  assert.deepEqual([plain.skillSetOff, plain.takenOut, plain.skillConflicts, plain.refreshed], [true, [], [], [bound(project)]], 'a later install does not remember it');
  assert.deepEqual([deployedDrift(f).drifted, names(path.dirname(bound(project)))], [0, ['research-first']]);
  const on = deploy({ ...f, into: '', skillSet: 'on' });
  assert.deepEqual([on.skillSetOff, on.left, on.skillConflicts], [false, [{ dir: path.join(f.personal, 'other'), files: ['references/more.md'] }], []]);
  assert.equal(fs.readdirSync(takenOut[0]).length, 2, 'the folder that stayed was not filled again');
  assert.deepEqual(names(path.dirname(bound(project))), ['demo', 'other', 'research-first']);
  assert.equal(JSON.parse(fs.readFileSync(f.state, 'utf8')).skillSet, undefined);
  // A home folder that is bound as a project has one folder of skills for both: each skill is said once.
  writeText(f.env.FETCHPROOF_CONFIG, JSON.stringify({ skillRoots: [path.dirname(bound(project))] }));
  assert.deepEqual(deploy({ ...f, into: '', dryRun: true, skillSet: 'off' }).takenOut, [bound(project, 'demo'), bound(project, 'other')]);
});

// The phase-2 review of the install, 2026-12-25, finding 24: of a project whose skill another program held the list and the words said that all
// of the set was taken out. What is said is what is gone; the flag given again takes the rest.
test('--skill-set off names as taken out what is gone, not what a project still holds, and given again it takes that out too', () => {
  const f = fixture();
  const [project] = projectsIn(f, ['held']);
  for (const name of ['demo', 'other']) writeText(path.join(f.from, 'skills', name, 'SKILL.md'), `${name}\n`);
  assert.equal(deploy({ ...f, into: project }).ok, true);
  const held = path.join(bound(project, 'other'), 'SKILL.md');
  const unlink = fs.unlinkSync;
  fs.unlinkSync = (file) => { if (file === held) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); unlink(file); };
  try {
    const { takenOut, failed } = deploy({ ...f, into: '', skillSet: 'off' });
    assert.deepEqual([takenOut, failed], [[path.join(f.personal, 'demo'), path.join(f.personal, 'other'), bound(project, 'demo')], [{ dir: bound(project), why: 'EBUSY' }]]);
  } finally { fs.unlinkSync = unlink; }
  assert.ok(fs.existsSync(held), 'the file was not held, so this checks nothing');
  assert.deepEqual(deploy({ ...f, into: '', skillSet: 'off' }).takenOut, [bound(project, 'other')]);
});

// Finding 33 of the same review: an install that a full disk, or a kill, stopped at a skill of the set left its folder with no SKILL.md, or
// with nothing, and each later one took that for a skill somebody had turned off.
test('a skill of the set that an install could not begin, or stopped in, is written whole by the next one', () => {
  for (const stopped of ['SKILL.md', 'LICENSE.txt']) {
    const f = { ...fixture(), into: '' };
    for (const rel of ['LICENSE.txt', 'SKILL.md', 'references/a.md']) writeText(path.join(f.from, 'skills', 'demo', ...rel.split('/')), `${rel}\n`);
    const demo = path.join(f.personal, 'demo');
    assert.throws(() => copyRefused((to) => to === path.join(demo, stopped), () => deploy(f)), { code: 'EACCES' });
    const again = deploy(f);
    assert.deepEqual([again.ok, again.skillConflicts, tree(demo)], [true, [], tree(path.join(f.from, 'skills', 'demo'))], `stopped at ${stopped}`);
  }
});

// Finding 20 of the same review: on a disk that ignores letter case a file whose name differed in that alone was taken for one the kit ships
// no more, removed, and not written again, and the install ended in a Node stack.
test('a file whose name differs from the kit\'s in letter case alone is there afterwards under the kit\'s name', () => {
  const made = fixture();
  const f = { ...made, into: '', kitHome: path.join(made.home, 'KIT') }; // in capitals, as a folder is whose name asks the disk about small letters
  const demo = (rel) => path.join(f.from, 'skills', 'demo', ...rel.split('/'));
  for (const rel of ['SKILL.md', 'references/one.md', 'references/two.md']) writeText(demo(rel), `${rel}\n`);
  assert.equal(deploy(f).ok, true);
  const rename = (dir, from, to) => { fs.renameSync(path.join(dir, from), path.join(dir, 'between')); fs.renameSync(path.join(dir, 'between'), path.join(dir, to)); };
  const copy = path.join(f.personal, 'demo');
  // The next kit names two so, one of them with another text; and the operator one of the home's.
  rename(demo('references'), 'one.md', 'One.md');
  rename(demo('references'), 'two.md', 'Two.md');
  writeText(demo('references/Two.md'), 'another text\n');
  rename(f.kitHome, 'README.md', 'Readme.md');
  const one = fs.existsSync(path.join(f.kitHome, 'README.md'));
  const result = deploy(f);
  assert.deepEqual([result.ok, result.kept, result.skillConflicts], [true, null, []]);
  for (const folder of [copy, path.join(f.kitHome, 'skills', 'demo')]) assert.deepEqual(tree(folder), tree(path.join(f.from, 'skills', 'demo')), folder);
  assert.ok(fs.readdirSync(f.kitHome).includes('README.md'));
  // One the operator changed as well is one file there, and is said once; a disk that tells the two names apart holds the kit's and his.
  if (!one) fs.rmSync(path.join(f.kitHome, 'Readme.md'));
  rename(f.kitHome, 'README.md', 'Readme.md');
  fs.appendFileSync(path.join(f.kitHome, 'Readme.md'), 'mine\n');
  const { kept, left } = deploy({ ...f, dryRun: true });
  assert.deepEqual([kept?.files ?? null, left], one ? [['README.md'], []] : [null, [{ dir: f.kitHome, files: ['Readme.md'] }]]);
  // A set skill's own SKILL.md: on a disk that tells the two names apart the skill is one turned off, and is left.
  rename(copy, 'SKILL.md', 'skill.md');
  assert.deepEqual([deploy(f).skillConflicts, fs.readdirSync(copy).sort()], one ? [[], ['SKILL.md', 'references']] : [[copy], ['references', 'skill.md']]);
});

/** A link to the folder `target` at `at`: a junction on Windows, which needs no privilege. */
function folderLink(target, at) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
}

// Finding 1 of the same review: `--skill-set off` took a skill out through a link, so the files of the checkout the skill is made from were
// removed, work not committed among them, and the words said that skills were taken out of the personal folder. Nor is anything written there.
test('nothing is written or removed through a skill that is a link, nor in a folder of skills that is a kit\'s own, and the skills there are named', () => {
  const skills = (dir) => Object.fromEntries(Object.entries(tree(dir)).filter(([name]) => ![RECORD, 'research-first'].includes(name)));
  const whole = (f, to) => { fs.rmSync(f.personal, { recursive: true }); folderLink(to, f.personal); return { behind: to, dir: f.personal, names: ['demo', 'other'] }; };
  const scenes = {
    'a skill linked to the source it is made from': (f) => {
      folderLink(path.join(f.from, 'skills', 'demo'), path.join(f.personal, 'demo'));
      return { behind: path.join(f.from, 'skills'), dir: f.personal, names: ['demo'] };
    },
    'one linked to an older kit\'s copy': (f) => {
      deploy(f);
      const elsewhere = path.join(f.home, 'elsewhere');
      fs.mkdirSync(elsewhere);
      fs.renameSync(path.join(f.personal, 'demo'), path.join(elsewhere, 'demo'));
      folderLink(path.join(elsewhere, 'demo'), path.join(f.personal, 'demo'));
      writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), 'demo v2\n');
      return { behind: elsewhere, dir: f.personal, names: ['demo'] };
    },
    'one in a project, linked to another folder of it': (f) => {
      [f.into] = projectsIn(f, ['links-inside']);
      fs.cpSync(path.join(f.from, 'skills', 'demo'), path.join(f.into, 'skills', 'demo'), { recursive: true });
      folderLink(path.join(f.into, 'skills', 'demo'), bound(f.into, 'demo'));
      return { behind: path.join(f.into, 'skills'), dir: path.dirname(bound(f.into)), names: ['demo'] };
    },
    'the whole folder, linked to the source': (f) => whole(f, path.join(f.from, 'skills')),
    'the whole folder, linked to the deployed kit': (f) => { deploy(f); return whole(f, path.join(f.kitHome, 'skills')); },
  };
  const made = () => {
    const f = { ...fixture(), into: '' };
    for (const name of ['demo', 'other']) writeText(path.join(f.from, 'skills', name, 'SKILL.md'), `${name}\n`);
    return f;
  };
  for (const [what, scene] of Object.entries(scenes)) {
    const f = made();
    const { behind, dir, names } = scene(f);
    const before = skills(behind);
    for (const skillSet of ['', 'off']) for (const dryRun of [true, false]) {
      const result = deploy({ ...f, skillSet, dryRun });
      const at = `${what}, skillSet=${skillSet}, dryRun=${dryRun}`;
      assert.deepEqual([result.refused, result.linked, result.skillConflicts, result.failed], [undefined, [{ dir, names }], [], []], at);
      assert.equal(result.takenOut.some((to) => path.dirname(to) === dir && names.includes(path.basename(to))), false, at);
      assert.deepEqual(skills(behind), before, at);
      if (!skillSet && !dryRun) assert.equal(deployedDrift(f).drifted, 0, `${at}: what an install leaves is counted as drift`);
    }
    // research-first is written into such a folder as before, and is no skill of the set to the kit that finds it in its own.
    assert.equal(fs.readFileSync(path.join(f.personal, 'research-first', 'SKILL.md'), 'utf8'), '# new research-first\n', what);
    assert.deepEqual(shippedSkills(f.from), ['demo', 'other'], what);
  }
  // A folder of the operator's own that the personal one links to is no kit's: there the set comes and goes as in any other.
  const f = made();
  const { behind } = whole(f, path.join(f.home, 'dotfiles'));
  fs.mkdirSync(behind);
  assert.deepEqual([deploy(f).linked, Object.keys(skills(behind))], [[], ['demo', 'other']]);
  assert.deepEqual([deploy({ ...f, skillSet: 'off' }).takenOut.length, Object.keys(skills(behind))], [2, []]);
  // And a skill of somebody's own that a project links to, from outside it too, is his, and stops nothing.
  const [project] = projectsIn(f, ['links-out']);
  writeText(path.join(f.home, 'mine', 'demo', 'SKILL.md'), 'mine\n');
  folderLink(path.join(f.home, 'mine', 'demo'), bound(project, 'demo'));
  for (const into of [project, '']) {
    const result = deploy({ ...f, into, skillSet: 'on' });
    assert.deepEqual([result.refused, result.skillConflicts, result.linked, result.failed], [undefined, [bound(project, 'demo')], [], []], into);
  }
});

// The phase-2 review of the locks, round 8, 2026-11-15, outside its task, (b): deploy wrote the kit's SKILL.md through a
// link at a project's .claude/skills/research-first/SKILL.md, over the file it named outside the project. What a deploy
// writes into a project is judged by the kit's one rule before anything is written (`leadsOut`, ADR-0270): this run's
// --into project so linked refuses the deploy and its preview, as a typo in --into does, with nothing written anywhere.
// Made only where the account may make a file link.
test('deploy --into a project whose research-first SKILL.md links out of it is refused, its preview too, and nothing is written', () => {
  const f = fixture();
  const [project] = projectsIn(f, ['linked']);
  const outside = path.join(f.home, 'outside', 'notes.md');
  writeText(outside, '# the operator\'s own notes\n');
  fs.mkdirSync(bound(project), { recursive: true });
  requireSymlink(outside, path.join(bound(project), 'SKILL.md'), 'a research-first SKILL.md linked out of the project');
  f.into = project;
  const now = () => ({ ...deploymentState(f), outside: tree(path.dirname(outside)) });
  const before = now();
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, dryRun });
    assert.equal(result.ok, false, `dryRun=${dryRun}: --into a project whose SKILL.md links out of it was not refused`);
    assert.equal(result.refused, '.claude/skills/research-first/SKILL.md is a link that leads out of the project. The kit reads '
      + 'and writes only the project\'s own files, so nothing was read from it or written to it: replace the link with what it '
      + 'names, or remove it, then run again.');
    assert.deepEqual(now(), before, `dryRun=${dryRun}: the refusal wrote something`);
  }
});

// The same finding for a project bound earlier, and its class in the mirror: a bound project whose research-first folder
// is a link to a folder outside it - holding what the kit wrote, so the kit would refresh it - had the kit written there,
// and a set skill the kit mirrors, holding a link to a folder outside, had each file there the kit does not ship removed.
// Such a project is not written at all, and is reported as one that cannot be written is: failed, named, still bound.
// Junctions on Windows, which need no privilege; symbolic links elsewhere.
test('a project bound earlier whose skill folder links out of it, or holds a link a mirror would empty, is not written and is named as failed', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  const [kept, linked, mirrored] = projectsIn(f, ['kept', 'linked', 'mirrored']);
  for (const into of [kept, linked, mirrored]) assert.equal(deploy({ ...f, into }).ok, true);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  const awayLinked = path.join(f.home, 'away-linked');
  writeText(path.join(awayLinked, 'SKILL.md'), '# new research-first\n');
  fs.rmSync(bound(linked), { recursive: true, force: true });
  fs.symlinkSync(awayLinked, bound(linked), kind);
  const awayMirrored = path.join(f.home, 'away-mirrored');
  writeText(path.join(awayMirrored, 'mine.md'), '# the operator\'s own\n');
  fs.symlinkSync(awayMirrored, path.join(bound(mirrored, 'demo'), 'notes'), kind);
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  const outside = () => ({ linked: tree(awayLinked), mirrored: tree(awayMirrored) });
  const before = outside();
  const words = (shown, what, fix) => `${shown} ${what}. The kit reads and writes only the project's own files, so nothing was read from it or written to it: ${fix}.`;
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, into: '', dryRun });
    assert.deepEqual(result.failed, [
      { dir: bound(linked), why: words('.claude/skills/research-first', 'is a link that leads out of the project', 'replace the link with what it names, or remove it, then run again') },
      { dir: bound(mirrored), why: words('.claude/skills/demo/notes/mine.md', 'leads out of the project through the link .claude/skills/demo/notes', 'make .claude/skills/demo/notes a folder of the project, then run again') },
    ], `dryRun=${dryRun}`);
    assert.deepEqual(outside(), before, `dryRun=${dryRun}: a file outside the projects was written or removed`);
  }
  assert.equal(readSkill(kept, 'research-first'), '# research-first v2\n', 'the project beside them was not refreshed');
  assert.equal(readSkill(mirrored, 'research-first'), '# new research-first\n', 'a project not written had a part written');
  assert.equal(readSkill(mirrored, 'demo'), '# demo v1\n', 'a project not written had a part written');
  const state = JSON.parse(fs.readFileSync(f.state, 'utf8'));
  for (const project of [linked, mirrored]) assert.ok(state.boundProjects.includes(bound(project)), `${project} was dropped from the record`);
});

// The phase-2 review of the locks, round 9, 2026-11-15, F1 (medium): what a deploy writes into a project was judged by the
// project's rule alone, which keeps a link that stays in the project, so a link inside a bound skill folder that named
// another file or folder of the same project was written and removed through - the kit's SKILL.md over the ledger, and
// a plain install's mirror removing research/'s files, up to the whole working tree. The kit's files go in a folder the
// kit owns, and each name a deploy writes or removes there is judged by that folder (`treeRefusal`, ADR-0270, amended).
// A project's own files beside its skills: the ledger, the evidence, code not yet committed.
function projectFiles(project) {
  writeText(path.join(project, 'research', 'raw', '.fetches.jsonl'), '{"seq":1}\n');
  writeText(path.join(project, 'research', 'EVIDENCE.md'), '# the project\'s evidence\n');
  writeText(path.join(project, 'src', 'app.js'), '// the project\'s code, not yet committed\n');
  return () => ({ research: tree(path.join(project, 'research')), src: tree(path.join(project, 'src')) });
}
const folderWords = (shown, what, folder, fix) => `${shown} ${what}. A deploy writes and removes only the kit's own files in `
  + `${folder}, so nothing was written or removed: ${fix}, then run again.`;

// `install --into` a project whose research-first SKILL.md is a relative link to its own ledger passed its preview and
// wrote the kit's SKILL.md over the ledger. Made only where the account may make a file link.
test('deploy --into a project whose research-first SKILL.md links to the project\'s ledger is refused, its preview too, and the ledger is as it was', () => {
  const f = fixture();
  const [project] = projectsIn(f, ['ledger-linked']);
  const filesOf = projectFiles(project);
  fs.mkdirSync(bound(project), { recursive: true });
  requireSymlink(path.join('..', '..', '..', 'research', 'raw', '.fetches.jsonl'), path.join(bound(project), 'SKILL.md'), 'a research-first SKILL.md linked to the project\'s ledger');
  const now = () => ({ ...deploymentState(f), files: filesOf() });
  const before = now();
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, into: project, dryRun });
    assert.equal(result.ok, false, `dryRun=${dryRun}: --into a project whose SKILL.md links to its ledger was not refused`);
    assert.equal(result.refused, folderWords('.claude/skills/research-first/SKILL.md', 'is a link that leads out of .claude/skills/research-first',
      '.claude/skills/research-first', 'remove the link, or put a file in its place'));
    assert.deepEqual(now(), before, `dryRun=${dryRun}: the refusal wrote something`);
  }
});

// A project bound earlier whose skill folder holds a link to another folder of the same project: a set skill's `refs`
// naming research/, or the project itself, had a plain install's mirror remove each file there the kit does not ship -
// the ledger and the evidence, and with the project itself every file but .git and the skill's SKILL.md, code not yet
// committed too; research-first's `references` naming research/ had the kit's guide written there. Such a project is not
// written, and is named as failed, as one that cannot be written is; its files are as they were. Junctions on Windows,
// which need no privilege; directory links elsewhere.
test('a project bound earlier whose skill folder holds a link to another folder of the project is not written, is named as failed, and its files are as they were', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v1\n');
  const [kept, research, whole, written] = projectsIn(f, ['kept', 'research', 'whole', 'written']);
  for (const into of [kept, research, whole, written]) assert.equal(deploy({ ...f, into }).ok, true);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  const filesOf = [research, whole, written].map((project) => projectFiles(project));
  fs.symlinkSync(path.join(research, 'research'), path.join(bound(research, 'demo'), 'refs'), kind);
  fs.symlinkSync(whole, path.join(bound(whole, 'demo'), 'refs'), kind);
  fs.rmSync(path.join(bound(written), 'references'), { recursive: true, force: true });
  fs.symlinkSync(path.join(written, 'research'), path.join(bound(written), 'references'), kind);
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v2\n');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  const now = () => ({ files: filesOf.map((of) => of()), agents: fs.readFileSync(path.join(whole, 'AGENTS.md'), 'utf8') });
  const before = now();
  const through = (folder, link) => (why) => folderWords(why.slice(0, why.indexOf(' ')), `leads out of ${folder} through the link ${link}`,
    folder, `remove the link ${link}, or put a folder in its place`);
  const refs = through('.claude/skills/demo', '.claude/skills/demo/refs');
  const references = through('.claude/skills/research-first', '.claude/skills/research-first/references');
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, into: '', dryRun });
    assert.deepEqual(result.failed.map((x) => x.dir), [bound(research), bound(whole), bound(written)], `dryRun=${dryRun}`);
    const [one, two, three] = result.failed.map((x) => x.why);
    assert.ok(one.startsWith('.claude/skills/demo/refs/') && two.startsWith('.claude/skills/demo/refs/'), `dryRun=${dryRun}: ${one} / ${two}`);
    assert.deepEqual([one, two, three], [refs(one), refs(two), references(three)], `dryRun=${dryRun}`);
    assert.equal(three.slice(0, three.indexOf(' ')), '.claude/skills/research-first/references/guide.md');
    assert.deepEqual(now(), before, `dryRun=${dryRun}: a file of a project was written or removed`);
  }
  assert.equal(readSkill(kept, 'demo'), '# demo v2\n', 'the project beside them was not refreshed');
  assert.equal(readSkill(kept, 'research-first'), '# research-first v2\n', 'the project beside them was not refreshed');
  for (const project of [research, whole]) assert.equal(readSkill(project, 'demo'), '# demo v1\n', 'a project not written had a part written');
  assert.equal(readSkill(written, 'research-first'), '# new research-first\n', 'a project not written had a part written');
  const state = JSON.parse(fs.readFileSync(f.state, 'utf8'));
  for (const project of [research, whole, written]) assert.ok(state.boundProjects.includes(bound(project)), `${project} was dropped from the record`);
});

// And a bound set skill's references/notes.md, a relative link to the project's ledger: the skill's SKILL.md still the
// kit's, the folder was mirrored, and the next plain install returned ok, failed [] and no conflict, the kit's notes
// written over the ledger. Made only where the account may make a file link.
test('a project bound earlier whose set skill holds a file link to the project\'s ledger is not written, and the ledger is as it was', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  writeText(path.join(f.from, 'skills', 'demo', 'references', 'notes.md'), '# the kit\'s notes v1\n');
  const [project] = projectsIn(f, ['notes-linked']);
  assert.equal(deploy({ ...f, into: project }).ok, true);
  const filesOf = projectFiles(project);
  const notes = path.join(bound(project, 'demo'), 'references', 'notes.md');
  fs.rmSync(notes);
  requireSymlink(path.join('..', '..', '..', '..', 'research', 'raw', '.fetches.jsonl'), notes, 'a set skill\'s notes linked to the project\'s ledger');
  writeText(path.join(f.from, 'skills', 'demo', 'references', 'notes.md'), '# the kit\'s notes v2\n');
  const before = filesOf();
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, into: '', dryRun });
    assert.deepEqual(result.failed, [{ dir: bound(project), why: folderWords('.claude/skills/demo/references/notes.md',
      'is a link that leads out of .claude/skills/demo', '.claude/skills/demo', 'remove the link, or put a file in its place') }], `dryRun=${dryRun}`);
    assert.deepEqual(filesOf(), before, `dryRun=${dryRun}: the ledger was written`);
  }
});

// The same finding's class in the machine's own folders a deploy writes: the kit's home, mirrored; a personal
// research-first copy, written; a personal set skill, mirrored. A link inside one that led out of it had a plain install
// remove the operator's files in the folder it named, or write the kit's there. It refuses the deploy before anything is
// written, the preview too, as a kit home that is no deployment does; the operator's files are as they were.
test('a link inside the kit\'s home or a personal skill folder that leads out of it refuses the deploy before anything is written, its preview too', () => {
  for (const place of ['kit home', 'research-first', 'set skill']) {
    const f = fixture();
    writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
    writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v1\n');
    assert.equal(deploy({ ...f, into: '' }).ok, true);
    const mine = path.join(f.home, 'operator-notes');
    writeText(path.join(mine, 'my-notes.md'), '# the operator\'s own notes\n');
    const folder = { 'kit home': f.kitHome, 'research-first': path.join(f.personal, 'research-first'), 'set skill': path.join(f.personal, 'demo') }[place];
    const link = path.join(folder, place === 'research-first' ? 'references' : 'notes');
    fs.rmSync(link, { recursive: true, force: true });
    fs.symlinkSync(mine, link, process.platform === 'win32' ? 'junction' : 'dir');
    writeText(path.join(f.from, 'README.md'), '# new kit v2\n');
    writeText(path.join(f.from, 'skill', 'references', 'guide.md'), '# guide v2\n');
    writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
    const now = () => ({ ...deploymentState(f), mine: tree(mine) });
    const before = now();
    const file = path.join(link, place === 'research-first' ? 'guide.md' : 'my-notes.md');
    const [shownFile, shownFolder, shownLink] = [file, folder, link].map((p) => path.resolve(p));
    for (const dryRun of [true, false]) {
      const result = deploy({ ...f, into: '', dryRun });
      assert.equal(result.ok, false, `${place}, dryRun=${dryRun}: a folder holding a link out of it was written`);
      assert.equal(result.refused, folderWords(shownFile, `leads out of ${shownFolder} through the link ${shownLink}`, shownFolder,
        `remove the link ${shownLink}, or put a folder in its place`), `${place}, dryRun=${dryRun}`);
      assert.deepEqual(now(), before, `${place}, dryRun=${dryRun}: the refusal wrote or removed something`);
    }
  }
});

// And a mirror removes nothing through a link that stays inside the folder it mirrors, which the judgement lets stand:
// such a link named another folder of the skill, and the mirror removed the kit's own file there, found through the link
// first, right after writing it. A file of the folder found through a link is left, with the link - one the kit wrote at that
// name once, which it would remove, too (ADR-0305).
test('a mirror removes no file through a link that stays inside the folder it mirrors', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  for (const dir of ['a-latest', 'v2']) writeText(path.join(f.from, 'skills', 'demo', dir, 'x.md'), '# the kit\'s x\n');
  assert.equal(deploy({ ...f, into: '' }).ok, true);
  const v2 = path.join(f.personal, 'demo', 'v2');
  const latest = path.join(f.personal, 'demo', 'a-latest');
  for (const dir of [latest, path.join(f.from, 'skills', 'demo', 'a-latest')]) fs.rmSync(dir, { recursive: true });
  fs.symlinkSync(v2, latest, process.platform === 'win32' ? 'junction' : 'dir');
  const result = deploy({ ...f, into: '' });
  assert.equal(result.ok, true, result.refused);
  assert.ok(fs.existsSync(path.join(v2, 'x.md')), 'the mirror removed the kit\'s own file through a link inside the folder');
  assert.equal(fs.readFileSync(path.join(v2, 'x.md'), 'utf8'), '# the kit\'s x\n');
  assert.ok(fs.lstatSync(latest).isSymbolicLink(), 'the link inside the folder was removed');
});

// The phase-2 review of the locks, round 10, 2026-11-27, F2: a project bound by the share spelling of its own drive, its
// set skill holding a junction to a folder on another volume - or, for some seconds after any such look through the
// share, any junction - was judged by the system's answer, which names such a junction by its own name: the deploy's
// judgement passed it, and a plain install's mirror removed the files there the kit does not ship, the operator's own.
// Such a link is not known now (`blindLink`, ADR-0270, amended 2026-11-27): the project is not written, it is named as
// failed, and the files the link names are as they were, its preview too. The system's answer is made here as SMB gives
// it, each name at the link or under it named as it is spelled; the junction leads to a folder of the suite's own. On
// Windows where the share answers; elsewhere, and where it does not, the project's own spelling, where the link leads out
// by its real path and the project is named as failed the same way. The share is spelled by the system's own name for the
// folder: Windows CI hands out its temp folder by a short name (`RUNNER~1`), and under a root so spelled the reason is
// the other one, so this test was red there (found beside round 6 of the review of the tests and harness, 2026-12-23).
test('a project bound by the share spelling of its drive whose set skill holds a link the system names by its own name is not written, is named as failed, and the files the link names are kept', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  const [project] = projectsIn(f, ['share-bound']);
  const BS = String.fromCharCode(92);
  const native = fs.realpathSync.native;
  const named = native(project);
  const share = process.platform === 'win32'
    ? [`${BS}${BS}localhost`, `${named[0]}${String.fromCharCode(36)}`, named.slice(3)].join(BS) : '';
  const into = share && fs.existsSync(share) ? share : project;
  assert.equal(deploy({ ...f, into }).ok, true);
  const mine = path.join(f.home, 'operator-notes');
  writeText(path.join(mine, 'my-notes.md'), '# the operator\'s own notes\n');
  // Made by the drive's spelling, which may make a junction where the share's may not; judged by the share's.
  const made = path.join(bound(project, 'demo'), 'refs');
  fs.symlinkSync(mine, made, process.platform === 'win32' ? 'junction' : 'dir');
  const refs = path.join(bound(into, 'demo'), 'refs');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  const before = tree(mine);
  const atOrUnder = (p) => {
    const rel = path.relative(refs, path.resolve(String(p)));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  if (into === share) fs.realpathSync.native = (p, ...rest) => (atOrUnder(p) ? path.resolve(String(p)) : native(p, ...rest));
  const words = (what, fix) => `.claude/skills/demo/refs/my-notes.md ${what}. The kit reads and writes only the project's own files, so nothing was `
    + `read from it or written to it: ${fix}, then run again.`;
  const why = into === share
    ? words('cannot be judged - the system gives no real path for the link .claude/skills/demo/refs, so where it leads is not known',
      'replace the link .claude/skills/demo/refs with what it names, or open the project by its drive path')
    : words('leads out of the project through the link .claude/skills/demo/refs', 'make .claude/skills/demo/refs a folder of the project');
  try {
    for (const dryRun of [true, false]) {
      const result = deploy({ ...f, into: '', dryRun });
      assert.deepEqual(result.failed, [{ dir: bound(into), why }], `dryRun=${dryRun}, from ${into}`);
      assert.deepEqual(tree(mine), before, `dryRun=${dryRun}: a file the link names was removed or written`);
    }
  } finally {
    fs.realpathSync.native = native;
    // Removed here, so no removal of the scratch folders walks through it.
    try { const s = fs.lstatSync(made); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(made); else fs.unlinkSync(made); } catch { /* gone */ }
  }
  assert.equal(readSkill(into, 'demo'), '# demo v1\n', 'a project not written had a part written');
  assert.ok(JSON.parse(fs.readFileSync(f.state, 'utf8')).boundProjects.includes(bound(into)), 'the project was dropped from the record');
});
