// node-floor.mjs - the Node a command refuses to start below, and the words that name it.
//
// It imports nothing: `require-node.mjs` asks it before any command loads the rest of the kit, and the edit gate pays for
// every module it loads at each edit.

/**
 * Node 22 is the floor a command refuses to start below - each command that calls
 * `requireRuntime`, and selftest (`checkNode`): the kit uses `structuredClone` on arrays and
 * modern ESM only. Doctor holds a Node to the higher floor the READMEs state (`nodeLine`).
 */
export const REQUIRED_NODE_MAJOR = 22;
/**
 * What to install to meet the floor the READMEs state (`STATED_NODE_FLOOR`, runtime.mjs), in the
 * words of every Node finding that names one: doctor's
 * for a Node below it and for one that cannot use a proxy, `checkNode`'s for a Node a command
 * refuses, and `honourEnvProxy`'s line. `checkNode` had said "install Node 22+", which takes in the
 * builds doctor fails since ADR-0230 (the fresh-eyes review of the transport fixes, 2026-11-09, F4),
 * and the proxy advice "Node 22.21 or later", the same builds (the phase-2 review of the
 * transports, round 2, 2026-11-14, F12). It names no LTS phase: a phase changes on the release
 * schedule's dates, and "Node 24 (Active LTS)" was false from 2026-10-20, when 24 entered
 * maintenance; 26 has been the Active LTS since 2026-10-28 (nodejs/Release, schedule.json, read
 * 2026-11-14; the same review, F11). "Node 24" took in 24.0.0 to 24.13.0, which lose windows-1252
 * (the phase-2 review of the transports, round 3, 2026-11-15, F2).
 */
export const INSTALL_STATED_FLOOR = 'install Node 22.22.1 or newer on the 22 line, Node 24.13.1 or newer on the 24 line, or Node 26, from nodejs.org';
/** `{ ok, detail }` - ok when this Node is new enough to run the kit at all. */
export function checkNode(version = process.versions.node) {
  const major = Number(String(version).split('.')[0]);
  if (!Number.isFinite(major)) return { ok: false, detail: `could not read a Node version from ${JSON.stringify(version)}` };
  return major >= REQUIRED_NODE_MAJOR
    ? { ok: true, detail: `node ${version}` }
    : { ok: false, detail: `node ${version}; this kit needs ${REQUIRED_NODE_MAJOR} or newer`, fix: `${INSTALL_STATED_FLOOR}, then reopen the terminal` };
}

export function nodeParts(version) {
  const [major, minor, patch] = String(version).split('.').map(Number);
  return { major, minor: Number.isFinite(minor) ? minor : 0, patch: Number.isFinite(patch) ? patch : 0 };
}

/**
 * Why this Node cannot run the kit, in `checkNode`'s words, or null where it can: the kit calls `crypto.hash`, which Node has
 * from 20.12 on the 20 line and from 21.7 on the 21 line (Node's crypto documentation). `require-node.mjs` asks it before any
 * command, and bin/gate.mjs before it loads the kit. From there to 22 the commands run as they did, a gate among them, and
 * doctor, selftest and the commands that call `requireRuntime` name the Node the kit needs (ADR-0230, amended 2026-12-24).
 */
export function nodeCannotRun(version = process.versions.node) {
  const { major, minor } = nodeParts(version);
  return major >= 22 || (major === 21 && minor >= 7) || (major === 20 && minor >= 12) ? null : checkNode(version);
}

/** What a command that stops for what this host lacks says: each `[name, result]` of the checks that failed. */
export function hostLacks(failed) {
  return `this host cannot run that command:\n${failed.map(([name, r]) => `  ${name}: ${r.detail}\n    ${r.fix ?? ''}`).join('\n')}\n`;
}
