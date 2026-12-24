// ADR-0006: --into binds only a project, and refusal precedes every deployment write.
import { spawnSync } from 'node:child_process';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT, requireSymlink } from './harness.mjs';
import { writeText } from '../lib/core.mjs';
import { deploy, deployedDrift, driftNote } from '../lib/installer.mjs';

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
  writeText(path.join(kitHome, 'README.md'), '# old kit\n');
  writeText(path.join(kitHome, 'bin', 'gate.mjs'), '// old kit\n');
  writeText(path.join(kitHome, 'orphan.txt'), 'must not be pruned on refusal\n');
  // As an older install left them: the personal copy is the deployed kit's own, and no hash of it is recorded.
  for (const skill of [path.join(kitHome, 'skill'), path.join(personal, 'research-first')]) writeText(path.join(skill, 'SKILL.md'), '# old personal skill\n');
  writeText(path.join(into, 'notes.txt'), 'unrelated folder\n');
  // A recorded deployment that still holds a kit file permits mirroring (ADR-0111, #327): an
  // unrelated kit-home refusal must not accidentally hide the missing project guard.
  writeText(state, JSON.stringify({ kitHome, skills: [], bound: '' }) + '\n');
  writeText(config, JSON.stringify({ skillRoots: [personal] }) + '\n');
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, APPDATA: home,
    FETCHPROOF_HOME: kitHome, FETCHPROOF_CONFIG: config, FETCHPROOF_INSTALL_STATE: state,
  };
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
      cwd: f.home, env: f.env, encoding: 'utf8', timeout: 30_000, windowsHide: true,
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
// leaves and names an edited set skill. It has the set's rule now (ADR-0146, amended), and a copy nobody edited is still updated: by the
// deployed kit's own skill where an older install recorded no hash of it, and by the hash from then on.
test('an edited personal research-first is left and named, and one nobody edited is updated, its hash recorded or not', () => {
  const f = { ...fixture(), into: '' };
  const copy = path.join(f.personal, 'research-first');
  const read = () => fs.readFileSync(path.join(copy, 'SKILL.md'), 'utf8');
  const recorded = () => JSON.parse(fs.readFileSync(f.state, 'utf8')).skillSetHashes?.[path.resolve(copy)];
  const edited = '# old personal skill\nmy own line\n';
  writeText(path.join(copy, 'SKILL.md'), edited);
  for (const dryRun of [true, false]) {
    assert.deepEqual(deploy({ ...f, dryRun }).skillConflicts, [copy], `dryRun=${dryRun}: the edited copy is not named`);
    assert.equal(read(), edited, `dryRun=${dryRun}: the edited copy was written over`);
  }
  assert.equal(recorded(), undefined, 'the operator\'s copy was recorded as the kit\'s');
  const drift = deployedDrift(f);
  assert.equal(drift.skills.find((s) => s.location === copy).left, true);
  assert.equal(drift.drifted, 0, 'a copy an install leaves is counted as drift an install would end');
  writeText(path.join(f.from, 'README.md'), '# newer kit\n');
  assert.equal(driftNote(deployedDrift(f)), 'kit: 1 stale (e.g. README.md)', 'or is named beside what one would end');
  // The remedy the words name: the copy moved away, and install again.
  fs.renameSync(copy, `${copy}-mine`);
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# new research-first\n');
  // By the hash alone: the deployed kit's skill is another.
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v2\n');
  writeText(path.join(f.kitHome, 'skill', 'SKILL.md'), '# a kit put there another way\n');
  assert.equal(deployedDrift(f).skills.find((s) => s.location === copy).left, false);
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# research-first v2\n', 'a copy nobody edited was not updated');
  // A copy deployed with a kit that stood elsewhere, no hash recorded: by the home the record names.
  const elsewhere = path.join(f.home, 'the-kit-before');
  writeText(path.join(elsewhere, 'skill', 'SKILL.md'), '# from the kit before\n');
  writeText(path.join(copy, 'SKILL.md'), '# from the kit before\n');
  writeText(f.state, JSON.stringify({ kitHome: elsewhere, skills: [] }));
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# research-first v2\n');
  // And with the record gone, by the kit that is there.
  writeText(path.join(f.from, 'skill', 'SKILL.md'), '# research-first v3\n');
  writeText(f.state, JSON.stringify({ skills: [] }));
  assert.deepEqual(deploy(f).skillConflicts, []);
  assert.equal(read(), '# research-first v3\n');
  // One that cannot be read is no edit, and refuses the deploy before anything is written.
  fs.renameSync(path.join(copy, 'SKILL.md'), path.join(copy, 'SKILL.old.md'));
  fs.mkdirSync(path.join(copy, 'SKILL.md'));
  assert.equal(deployedDrift(f).skills.find((s) => s.location === copy).left, false, 'a copy an install refuses over is said to be left');
  const before = deploymentState(f);
  for (const dryRun of [true, false]) {
    const result = deploy({ ...f, dryRun });
    assert.equal(result.ok, false);
    assert.ok(result.refused.includes(path.join(copy, 'SKILL.md')) && result.refused.includes('No deployment files were changed'), result.refused);
  }
  assert.deepEqual(deploymentState(f), before);
});

test('install says of an edited personal research-first what it says of a set skill, not to bind a project', () => {
  const f = fixture();
  writeText(path.join(f.personal, 'research-first', 'SKILL.md'), '# mine\n');
  const said = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'install.mjs'), '--dry-run'], { cwd: f.home, env: f.env, encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.equal(said.status, 0, said.stderr);
  assert.ok(said.stderr.includes(`would leave ${path.join(f.personal, 'research-first')} as it is: a skill of the same name that is not the kit's, or the kit's `
    + "copy edited since it was deployed. Rename or remove it, then run install again, to get the kit's."), said.stderr);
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

test('a plain reinstall refreshes every bound project and leaves the copies a project edited', () => {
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
  assert.deepEqual(preview.refresh, [bound(one), bound(two)], 'the preview would refresh a copy the project edited');
  assert.deepEqual(preview.dropped, [bound(unbound), bound(gone)]);
  assert.deepEqual(preview.skipped.map((s) => s.dir), [bound(offline)]);
  for (const left of [bound(two, 'demo'), bound(edited)]) assert.ok(preview.skillConflicts.includes(left), `the preview did not name ${left}`);

  const result = deploy({ ...f, into: '' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.refreshed, [bound(one), bound(two)]);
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

  // An explicit --into still replaces the copy the project edited: the operator asked for it.
  assert.equal(deploy({ ...f, into: edited }).ok, true);
  assert.equal(readSkill(edited, 'research-first'), '# research-first v2\n');
  assert.equal(recorded().bound, bound(edited));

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

// An explicit --into a project that cannot be written still throws - after the personal set skills
// were written, and before their hashes reached the state, so from the next kit update on they read
// as copies the operator edited and were never updated again.
test('an --into that throws still records the hashes of what the deploy wrote before it', () => {
  const f = fixture();
  const demo = path.join(f.personal, 'demo', 'SKILL.md');
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  assert.equal(deploy({ ...f, into: '' }).ok, true);
  const [stuck] = projectsIn(f, ['stuck']);
  fs.mkdirSync(path.join(bound(stuck), 'SKILL.md'), { recursive: true });
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v2\n');
  assert.throws(() => deploy({ ...f, into: stuck }), 'an --into that could not be written was reported done');
  assert.equal(fs.readFileSync(demo, 'utf8'), '# demo v2\n');
  const state = JSON.parse(fs.readFileSync(f.state, 'utf8'));
  assert.equal((state.boundProjects ?? []).includes(bound(stuck)), false, 'a binding that failed was recorded');

  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v3\n');
  const next = deploy({ ...f, into: '' });
  assert.equal(next.ok, true);
  assert.equal(next.skillConflicts.includes(path.dirname(demo)), false, 'the kit\'s own copy now reads as somebody else\'s');
  assert.equal(fs.readFileSync(demo, 'utf8'), '# demo v3\n');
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
// first, right after writing it. A file of the folder found through a link is left, with the link.
test('a mirror removes no file through a link that stays inside the folder it mirrors', () => {
  const f = fixture();
  writeText(path.join(f.from, 'skills', 'demo', 'SKILL.md'), '# demo v1\n');
  writeText(path.join(f.from, 'skills', 'demo', 'v2', 'x.md'), '# the kit\'s x\n');
  assert.equal(deploy({ ...f, into: '' }).ok, true);
  const v2 = path.join(f.personal, 'demo', 'v2');
  const latest = path.join(f.personal, 'demo', 'a-latest');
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
