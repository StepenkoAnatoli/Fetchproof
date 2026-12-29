#!/usr/bin/env node
// bin/install-hooks.mjs - install, repair, or remove the two gates; declare the role.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, readMachineFile, writeFailure, kitCommand, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { inProject } from '../lib/gate.mjs';
import { installCommitGate, installEditGate, uninstall, settingsState, kitHomes, ON_FAILURE_SINCE } from '../lib/installer.mjs';
import { saveConfig, loadConfig, machineRole, ROLES, EDIT_GATE_MODES, editApproval, kitHome, posture, repoTopLevel, runtimePaths, shownHooksPath, markFailClosed, keepMark, INSTALL_STATE_PATH } from '../lib/machine.mjs';
import { printableLine } from '../lib/render.mjs';

const { flags } = parseFlags(process.argv.slice(2));
// An unknown flag is refused before anything runs: `install-hooks --unistall` installed the gates
// and `new-project --topc` scaffolded an "Untitled topic" (found 2026-09-27).
refuseUnknownFlags(flags, ['help', 'dry-run', 'git-only', 'edit-only', 'mode', 'approve', 'role', 'fail-closed', 'fail-open', 'uninstall']);
checkFlagValues(flags, { mode: { choices: EDIT_GATE_MODES }, approve: { choices: ['on', 'off'] }, role: { choices: ROLES } });

if (flags.help) {
  process.stdout.write(`install-hooks - the commit gate, the edit-time gate, and this machine's role.

  node fetchproof/bin/install-hooks.mjs [options]

  --dry-run            show what would change; write nothing
  --git-only           install the commit gate alone
  --edit-only          install the edit-time gate alone
  --mode <m>           edit-time gate mode: ${EDIT_GATE_MODES.join(' | ')}
  --approve <on|off>   on: Claude Code does not ask you before an edit the gate has no objection
                       to, below the folder it works in or in a git repository, but for a file
                       that decides permissions or the gates; off, the default: the gate says
                       nothing and Claude Code's own permissions decide
  --role <r>           declare this machine: ${ROLES.join(' | ')}
  --fail-closed        write "failOpen": false to the machine config; the commit hook then
                       blocks a commit the gate cannot judge, too
  --fail-open          restore the default
  --uninstall          remove the two gates, and set core.hooksPath back to what it was. The kit,
                       its skills, the machine config and the install record stay

The role is machine state, not project state: the same clone keeps one shape on both
boxes. A builder must not collect, and its collection CLIs refuse before any adapter.

When it cannot start the gate, the commit hook asks one thing of the posture: whether the file
fetchproof.fail-closed is beside the kit's folder. --fail-closed puts it there and --fail-open takes
it out. A config you edit by hand to "failOpen": false puts it there too, at the next commit.
`);
  process.exit(0);
}

// Two flags of which one would be dropped are refused as an unknown flag is, before anything runs: `--git-only --mode
// hard-block` saved no mode, `--fail-open --fail-closed` said both and saved the first, `--edit-only --git-only` installed
// neither gate, and `--uninstall --git-only` removed both, each with exit 0 (Fable's review, 2026-12-24, F-84; ADR-0063, amended).
const clashes = [['git-only', 'edit-only'], ['git-only', 'mode'], ['fail-open', 'fail-closed'], ['uninstall', 'git-only'], ['uninstall', 'edit-only'], ['uninstall', 'mode']]
  .filter((pair) => pair.every((name) => flags[name] !== undefined));
if (clashes.length) {
  for (const [one, other] of clashes) process.stderr.write(`--${one} and --${other} cannot be given together: one of them would not be done - give the one you mean\n`);
  process.exit(2);
}

try {
  // Read FIRST. Until 2026-10-03 it was read after the role, the posture and the uninstall had
  // run, so `--dry-run --role builder --fail-closed` saved both and `--dry-run --uninstall`
  // removed the installed commit gate (outside audit). A preview writes nothing, on any path.
  const dryRun = Boolean(flags['dry-run']);
  const would = dryRun ? 'would ' : '';
  const wantCommit = !flags['edit-only'];
  const wantEdit = !flags['git-only'];

  // What this run saves to the machine config - the role, the posture and the edit gate's mode and approval - is saved in ONE save,
  // before anything else is written, so a config another program will not let the save read refuses the run with
  // nothing written, as its words say. Saved one by one, and the mode only after the settings file, a refused save
  // left the commit gate installed and the settings file rewritten for a mode the config did not hold, or the role
  // saved, under "Nothing was written to it" (round 5 of the phase-2 review of the locks, 2026-11-13, F3; ADR-0252,
  // amended). The mode is saved where the edit gate is installed, as before. A dry run reads the config as the save
  // would, so it refuses what the save would refuse, and writes nothing.
  const role = flags.role === undefined ? undefined : String(flags.role);
  if (role !== undefined && !ROLES.includes(role)) {
    process.stderr.write(`unknown role "${role}". Known roles: ${ROLES.join(', ')}\n`);
    process.exit(2);
  }
  const failOpen = flags['fail-open'] ? true : (flags['fail-closed'] ? false : undefined);
  const mode = flags.mode ?? '';
  const editGate = { ...(mode ? { mode } : {}), ...(flags.approve === undefined ? {} : { approve: flags.approve === 'on' }) };
  const patch = {
    ...(role === undefined ? {} : { role }),
    ...(failOpen === undefined ? {} : { failOpen }),
    ...(Object.keys(editGate).length ? { editGate } : {}),
  };
  // The other two files an install writes back whole are asked for first, by the same rule (`readMachineFile`): a settings file that could
  // not be written stopped the run once core.hooksPath was set, where its preview had promised both gates (the phase-2 review of the gates,
  // the config and the install, round 6, 2026-12-25, findings 21 and 27). An uninstall takes out what it can, and names what it cannot.
  const record = readMachineFile(process.env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH).refusal;
  const settings = readMachineFile(runtimePaths().settingsPath).refusal;
  if (settings && wantCommit) settings.message += ' The commit gate alone: --git-only.';
  const refusal = flags.uninstall ? null : record || (wantEdit && settings);
  if (refusal) throw refusal;
  if (Object.keys(patch).length) saveConfig(patch, process.env, { dryRun });
  // What the commit hook reads of the posture (ADR-0312): set by the flag, and by a config that says fail-closed without one.
  if (!dryRun && failOpen !== undefined) markFailClosed(!failOpen);
  if (!dryRun && failOpen === undefined) keepMark(process.env, { anyConfig: true });
  if (role !== undefined) {
    process.stdout.write(`${would}${dryRun ? 'set ' : ''}role: ${role}${role === 'builder' ? ' - this machine will refuse to collect' : ' - this machine may collect'}\n`);
  }
  if (flags['fail-closed']) process.stdout.write(`${would}${dryRun ? 'set ' : ''}posture: fail-closed\n`);
  if (flags['fail-open']) process.stdout.write(`${would}${dryRun ? 'set ' : ''}posture: fail-open\n`);
  if (flags.approve !== undefined) process.stdout.write(`${would}${dryRun ? 'set ' : ''}editGate.approve: ${flags.approve}\n`);

  if (flags.uninstall) {
    const result = uninstall({ dryRun });
    // A refusal is said, and the exit is 1: the gate is still installed (#363). A refusal's words, and the
    // core.hooksPath values git holds - another tool's, such as husky's, or one set by hand - print as one line of
    // `printableLine`: a git config file is one the kit did not write, and git's words can quote it (ADR-0218, amended).
    if (!result.commit.ok) {
      process.stderr.write(`commit gate: ${printableLine(result.commit.reason)}\n`);
    } else if (result.commit.restored === undefined) {
      process.stdout.write(`commit gate: ${would}leave core.hooksPath as ${printableLine(result.commit.left ?? '(unset)')} - the kit did not set it, or it was changed since\n`);
    } else {
      process.stdout.write(`commit gate: ${would}restore${dryRun ? '' : 'd'} core.hooksPath to ${printableLine(shownHooksPath(result.commit.restored ?? '(unset)'))}\n`);
      if (result.commit.notSet) {
        const { folder, file } = result.commit.notSet;
        process.stdout.write(`  the older kit's record names ${printableLine(shownHooksPath(folder))}, which ${printableLine(file)} sets for the repositories of an includeIf of yours: `
          + 'it is left to that file. If you had it set for every repository too, set core.hooksPath in your ~/.gitconfig again\n');
      }
    }
    process.stdout.write(`edit gate: ${would}remove${dryRun ? '' : 'd'} ${result.edit.removed ?? 0} registration(s)${result.edit.ok ? '' : ` - ${printableLine(result.edit.reason)}`}\n`);
    if (result.edit.left) process.stdout.write(`  ${printableLine(result.edit.left)}\n`);
    for (const { file, how } of result.elsewhere) {
      process.stdout.write(`  ${would}le${dryRun ? 'ave' : 'ft'} the one in ${printableLine(file)} - to take it out, run this ${printableLine(how)}: ${kitCommand('install-hooks.mjs', '--uninstall')}\n`);
    }
    process.exit(result.commit.ok && result.edit.ok ? 0 : 1);
  }

  let failed = false;
  const homes = kitHomes();   // before the commit gate writes the record over

  // `!ok` is tested before `dryRun`: a dry run that cannot do what it was asked reports the
  // refusal, in the same words and with the same exit code as the real run, rather than
  // printing a promise that the real run would break (found 2026-10-01, break-test).
  if (wantCommit) {
    const result = installCommitGate({ dryRun });
    if (!result.ok) { process.stderr.write(`commit gate: ${printableLine(result.reason)}\n`); failed = true; }
    else if (result.dryRun) process.stdout.write(`would set core.hooksPath=${result.would} (was ${printableLine(shownHooksPath(result.previous ?? 'unset'))})\n`);
    else process.stdout.write(`commit gate: core.hooksPath=${result.hooksPath} (was ${printableLine(shownHooksPath(result.previous ?? 'unset'))})\n`);
    // Said on stderr, after the install line, and the exit code stays 0: the machine-wide gate
    // IS installed, and this one repository is where it will not run (ADR-0131).
    if (result.ok && result.displaced?.file) {
      process.stderr.write(`commit gate: the hooks folder of this repository is ${printableLine(shownHooksPath(result.displaced.local))}, which ${printableLine(result.displaced.file)} sets for it, so the gate does not run here\n`);
    } else if (result.ok && result.displaced) {
      const worktree = result.displaced.scope === 'worktree';
      process.stderr.write(`commit gate: this repository sets core.hooksPath=${printableLine(shownHooksPath(result.displaced.local))}${worktree ? ' for this worktree' : ''}, which displaces the gate here `
        + '(husky does this) - the gate runs in every other repository on this machine'
        + (!inProject(result.displaced.cwd, repoTopLevel({ cwd: result.displaced.cwd })) ? '\n' : worktree ? '. To gate this one too: git config --worktree --unset core.hooksPath\n'
          : '. To gate this one too: git config --local --unset core.hooksPath\n'));
    }
  }

  if (wantEdit) {
    const before = settingsState();
    // The posture this run leaves, which a dry run does not save: its preview names the registration
    // the real run writes - on a fail-closed machine, with onFailure "block" and a timeout (ADR-0245).
    // The real run saved it above, before anything was written; the installer writes the install record and the settings file alone.
    const result = installEditGate({ dryRun, mode, failOpen, homes });
    const blocks = result.registration?.onFailure === 'block'
      ? ` - onFailure "block", timeout ${result.registration.timeout} s: a hook that fails or runs past it blocks the edit (Claude Code ${ON_FAILURE_SINCE} or later)`
      : '';
    if (!result.ok) {
      process.stderr.write(`edit gate: ${printableLine(result.reason)}\n`);
      failed = true;
    } else {
      process.stdout.write(result.dryRun ? `would register in ${result.file}: ${result.would}${blocks}\n`
        : `edit gate: registered in ${result.file}${before === 'retired' ? ' (repaired)' : ''}${blocks}\n`);
      for (const note of [result.note, result.left, result.off].filter(Boolean)) process.stdout.write(`  ${printableLine(note)}\n`);
      if (result.repairedSettings) process.stdout.write('  repaired one known corruption in the settings file; a backup was written beside it\n');
    }
  }

  const config = loadConfig();
  const state = posture();
  const held = editApproval(kitHome());
  process.stdout.write(`
role            ${machineRole()}
posture         ${state.failOpen ? 'fail-open' : 'fail-closed'} (config ${state.configState})
edit gate mode  ${config.editGate.mode}
approve         ${held === null ? 'off' : held ? `on, but approves nothing: ${printableLine(held)}` : settingsState() !== 'current' ? 'on, but no edit gate of this kit is registered' : 'on - Claude Code does not ask before an edit the gate has no objection to, below the folder it works in or in a git repository'}
evidencePolicy  ${config.evidencePolicy}
`);
  process.exit(failed ? 1 : 0);
} catch (err) {
  // A config another program will not let the save read is the kit's own refusal (ADR-0252): its message and exit 2,
  // nothing written - the save comes before anything else - as research.mjs names it; `writeFailure` names only a write
  // the system refused. A gate the installer could not install - an install state or a settings file it cannot read
  // among the reasons - is a value printed above, exit 1, as for its other refusals (ADR-0252, amended 2026-11-13).
  const why = err.code === 'CONFIG-UNREADABLE' || NAMED_RUN_REFUSALS.has(err?.code) ? err.message : writeFailure(err);
  if (!why) throw err;
  process.stderr.write(`${why}\n`);
  process.exit(2);
}
