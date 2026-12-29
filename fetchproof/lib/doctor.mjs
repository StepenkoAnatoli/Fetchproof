// doctor.mjs - read-only diagnostics: machine + project + gate + chain in one report.
//
// ROLE-AWARE (ADR-0010): on a builder the Firecrawl findings are informational and the
// handoff findings are blockers; on a collector it is the other way round. The
// collection entrypoints' refusal is what makes that split honest.
//
// One deliberate write: the repository-local hooksPath override log, once for each value it
// finds (ADR-0236). The third override is silent by nature - the bypassed hook cannot report itself.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from './programs.mjs';
import { PATHS, resolve, exists, isDirectory, readText, tempBase, looksBinary, ownIndex } from './core.mjs';
import { verdictContext, runPreflight } from './preflight.mjs';
import { isGated, gatedState, isProject, inProject, unreadableMarker, isProjectBelowTop, gateTimeoutSeconds, GATE_REST_S, SUITE_TIMEOUT_MS } from './gate.mjs';
import { verifyHandoff, handoffRemedy } from './handoff.mjs';
import { validateProject, hookExecutability, GATE_MARKERS, KIT_ROOT } from './scaffold.mjs';
import { settingsReport, hooksOff, readsInstead, installThere, leftInOldFolder, deployedDrift, driftNote, handOnState, replacedFolder, hooksOutranked, boundDrift, editGateRegistration, failureFields, ON_FAILURE_SINCE, JUDGING_HOOKS, oldNameConfig } from './installer.mjs';
import { recordOverride } from './provenance.mjs';
import { readOverrides, malformedOverridesDetail } from './corpus.mjs';
import { probeFirecrawl, selectTransport, TRANSPORT_NAMES, SEARCH_PROVIDER_NAMES } from './transport.mjs';
import { loadConfig, configPath, CONFIG_KEY_HOLDS, failClosedMark, markedFailClosed } from './machine.mjs';
import { cliInstallSpec, cliCompatibility } from './firecrawl.mjs';
import { nodeLine, nodeHonoursEnvProxy, proxyFor, unusableProxy, unusableForFetch, proxyRemedy, envProxyChoice, internalRedirectsSetting, INTERNAL_REDIRECTS_VARIABLE, INSTALL_STATED_FLOOR } from './runtime.mjs';
import { upstreamRefusal, parseUpstream } from './browser-guard.mjs';
import { verifyBundle, bundleSummary } from './bundle.mjs';
import { SECRET_PATTERNS, credentialsIn } from './artifact-validator.mjs';
import {
  posture, machineRole, collectionPolicy, readMachineConfig, retiredEnvNotes,
  askedOf, machineHooks, hooksReadAfter, hooksPathEffective, runtimePaths, skillLocations,
  readInstallState, runGit, gitFailure, isGitRepo, repositoryHooksPath, previousHooksPath, repoTopLevel, RETIRED_CONFIG_KEYS, nearestConfigKey, editApproval, RETIRED_EDIT_GATE_HOOKS,
  EDIT_GATE_HOOK, KIT_HOME, kitHome, INSTALL_STATE_PATH, namesHook, UNSEEN_CONFIG_FIX, UNREAD_CONFIG_FIX, NOT_A_FILE_CONFIG_FIX, shownHooksPath, sameHooksFolder,
  heldKeys,
} from './machine.mjs';

import { kitCommand } from './core.mjs';
function f(severity, name, detail, fix = '') {
  return { severity, name, detail, ...(fix ? { fix } : {}) };
}

/** Two paths name one directory, by real path: node runs a symlinked kit from its target. */
function samePath(a, b) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return real(a) === real(b);
}

/**
 * Which variable carries which of the kit's requests, as Node's fetch picks them (`proxyFor`,
 * ADR-0213): one for both, the https one alone - http:// requests then go direct - or one each.
 */
function proxyRoutes(viaHttps, viaHttp, nodeVersion) {
  if (!viaHttp) {
    return `${viaHttps.name} is set, and node ${nodeVersion} sends the kit's https requests through it; `
      + 'its http:// requests go direct, as neither http_proxy nor HTTP_PROXY is set';
  }
  if (viaHttp.name === viaHttps.name) return `${viaHttps.name} is set, and node ${nodeVersion} sends the kit's requests through it`;
  return `${viaHttps.name} is set for https requests and ${viaHttp.name} for http:// ones, and node ${nodeVersion} sends the kit's requests through them`;
}

// ---------------------------------------------------------------- machine

export function machineHealth({ env = process.env, gitPaths = {}, probe = probeFirecrawl, nodeVersion = process.versions.node, execArgv = process.execArgv } = {}) {
  const out = [];
  const read = readMachineConfig(env);
  const post = posture(env);

  if (read.state === 'unreadable') {
    const resolution = read.resolvedFrom === 'snapshot'
      ? `Posture (${post.failOpen ? 'fail-open' : 'fail-CLOSED'}) and role (${read.settings.role}) held from ${read.snapshotSource}, the last config that parsed.`
      : read.unseen || read.unread ? 'No last-good snapshot beside it can be read either: fail-CLOSED, role unknown.'
        : 'There is no last-good snapshot: fail-CLOSED, role unknown.';
    // A config the filesystem would not show is not known to exist, and deleting what a shell that follows the link
    // reaches deletes the operator's settings and ends nothing (the phase-2 review of the gates and hooks, round 4,
    // 2026-11-15, finding 4). One this user may not read, or another program holds, did not parse here, and its fix
    // deleted settings nobody had seen; a folder at the config's name was a config that does not parse too (the same
    // review, round 5, 2026-11-27, finding 10).
    out.push(read.unseen
      ? f('critical', 'machine-config',
        `${read.source} ${read.problem}: a folder of its path is one this user may not search, a link node cannot follow or a share or a drive that cannot be reached, so whether a config is there is not known. ${resolution}`,
        UNSEEN_CONFIG_FIX)
      : read.unread
        ? f('critical', 'machine-config',
          `${read.source} ${read.problem}: something is at its name, and what it says is not known - it may be a file this user may not read, one another program holds, or a link that names nothing this user can reach. ${resolution}`,
          UNREAD_CONFIG_FIX)
        : read.notFile
          ? f('critical', 'machine-config', `${read.source} ${read.problem}, where the config file should be. ${resolution}`, NOT_A_FILE_CONFIG_FIX)
          : f('critical', 'machine-config',
            `${read.source} exists and ${read.problem}. ${resolution}`,
            `repair ${read.source}${read.resolvedFrom === 'snapshot' ? `; ${read.snapshotSource} holds the last one that parsed` : ''}`));
  } else {
    out.push(f('pass', 'machine-config', `${read.state} (${read.source}); posture: ${post.failOpen ? 'fail-open' : 'fail-closed'}`));
  }
  // The commit hook reads the mark and every command the config, so where the two differ one of them is not what the operator
  // set (ADR-0312). Not asked of a config that cannot be read and has no snapshot: what it says is not known.
  if (post.exitCode !== 2 && markedFailClosed(env) === post.failOpen) {
    out.push(post.failOpen
      ? f('warn', 'posture-mark', `${read.source} says fail-open, and the commit hook still blocks a commit the gate cannot judge: ${failClosedMark(env)} marks this machine fail-closed`,
        `${kitCommand('install-hooks.mjs', '--fail-open')} - or --fail-closed, if that is what you mean`)
      : f('warn', 'posture-mark', `${read.source} says fail-closed, and the commit hook does not know: ${failClosedMark(env)} is not there, so a commit the gate cannot judge is allowed`,
        kitCommand('install-hooks.mjs', '--fail-closed')));
  }
  const old = oldNameConfig(env);
  if (old) {
    out.push(f('warn', 'machine-config',
      `${old} is this kit's configuration under its old name, and nothing reads it, so this machine runs on the defaults (the steps under "the kit is renamed Fetchproof" in CHANGELOG.md say what else to move)`,
      `rename it to ${read.source}`));
  }
  // A relative value is read against the repository's top level, where git runs the commit
  // hook, or the working directory outside one (#367): every folder of one repository names the
  // file above, and another repository, or a folder outside any, names another file.
  if (env.FETCHPROOF_CONFIG && !path.isAbsolute(env.FETCHPROOF_CONFIG)) {
    out.push(f('warn', 'machine-config',
      `FETCHPROOF_CONFIG="${env.FETCHPROOF_CONFIG}" is relative: here it names ${read.source}, read against the repository's top level (the working directory outside one), so another repository or folder names another file`,
      'set FETCHPROOF_CONFIG to an absolute path'));
  }

  for (const key of read.retiredKeys) {
    out.push(f('warn', 'config-retired-key',
      `"${key}" is a retired config key, read into ${RETIRED_CONFIG_KEYS[key] ?? 'the current shape'}; the next kit write drops it`));
  }
  // A posture key the operator typed and the kit could not read as typed resolved to its
  // restrictive state (ADR-0121); the one thing doctor owes is WHICH key, and to what. Every
  // other typed key resolved to its default (#310), and is named in what it should hold.
  const resolvedTo = { failOpen: 'fail-closed', evidencePolicy: 'strict', 'editGate.mode': 'hard-block' };
  const postureReads = { failOpen: 'true or false, unquoted', evidencePolicy: 'pluralist or strict', 'editGate.mode': 'ask, hard-block or off' };
  const holds = {
    ...CONFIG_KEY_HOLDS,
    transport: `a string (one of ${TRANSPORT_NAMES.join(', ')})`,
    searchTransport: `a string (one of ${SEARCH_PROVIDER_NAMES.join(', ')})`,
  };
  for (const key of read.illTypedKeys ?? []) {
    out.push(f('warn', 'config-ill-typed', postureReads[key]
      ? `"${key}" is present and not a value the kit reads (${postureReads[key]}) - resolved to ${resolvedTo[key]} until it is fixed`
      : `"${key}" is present and not ${holds[key] ?? 'of its type'} - ${key === 'skillRoots' ? 'only the paths in it are read, and the default roots when none is left,' : 'the default is used'} until it is fixed`,
      `fix "${key}" in ${read.source}`));
  }
  // A key nothing reads, with the one it is nearest to: a machine whose operator wrote `failopen` and `evidence_policy` ran on the
  // defaults under READY (the review from six points of view, 2026-12-24, F-7; ADR-0180).
  const named = (key) => (key.length > 1 ? `${JSON.stringify(key[1])} in "editGate"` : JSON.stringify(key[0]));
  for (const key of read.unknownKeys ?? []) {
    const near = nearestConfigKey(key);
    out.push(f('warn', 'config-unknown-key', `${named(key)} is not a key the kit reads, so what it says is not used${near ? ` - ${named(near)} is one` : ''}`,
      `in ${read.source}: rename or remove ${named(key)}`));
  }
  // The same rule for the one posture value read from the environment (#290): a spelling the
  // transports cannot read refuses the internal network, and the operator is told which.
  const internal = internalRedirectsSetting(env);
  if (internal.problem) {
    out.push(f('warn', 'config-ill-typed', internal.problem, `set ${INTERNAL_REDIRECTS_VARIABLE} to 1 or 0, or unset it`));
  }
  for (const note of retiredEnvNotes(env)) {
    out.push(f('warn', 'env-retired',
      `${note.name} is set and is NOT honoured - rename it to ${note.replacement}`));
  }

  const role = machineRole(env);
  const policy = collectionPolicy(env);
  if (role === 'unknown') {
    out.push(f('fail', 'machine-role',
      `unknown - ${policy.reason}. Metered collection is refused until this is resolved.`, policy.remedy));
  } else {
    out.push(f('pass', 'machine-role', `${role}${policy.mayCollect ? ' - this machine may collect' : ' - this machine must NOT collect'}`));
  }

  // The Node line, and whether it can use this machine's proxy
  // (docs/decisions/2026-09-27-node-support, ADR-0046).
  const line = nodeLine(nodeVersion);
  out.push(f(line.level, 'node', line.detail, line.fix));
  // Every request the kit makes on Node's fetch depends on it: keyless pages, a keyed search
  // provider's requests, and remote collection (dispatch, the MCP server, disclosure). The
  // Firecrawl CLI has its own proxy handling. No vendor is named here (NFR-3).
  // The variable named is the one Node's fetch reads for each kind of request, which the browser
  // route's guard reads too (`proxyFor`, ADR-0213): the first set of HTTPS_PROXY, https_proxy,
  // HTTP_PROXY, http_proxy had been named, so `HTTPS_PROXY=" "` beside a working `https_proxy`
  // was reported as the proxy in use, and HTTPS_PROXY alone as carrying http:// requests too
  // (independent audit 2026-11-04, U02).
  const viaHttps = proxyFor('https:', env);
  const viaHttp = proxyFor('http:', env);
  // A value the fetching children cannot use either, and one only a command's own proxy setup refuses - a line end in
  // the https pair, which Node's fetch reads past (`unusableForFetch`). Both had been "the kit's requests go direct",
  // which the browser route's guard and, for the second, every fetching child did not (the phase-2 review of the
  // transports, round 3, 2026-11-15, F8).
  const unusable = unusableForFetch(env);
  const setupRefuses = unusable ? null : unusableProxy(env);
  if (unusable) {
    // Why Node cannot use it, and what to do about that cause: a line end, a raw % in the credential (the phase-2
    // review of the transports, round 2, 2026-11-14, F1 and F2), or a value that is not an origin. The why as the fetching
    // children read the value - the https pair past a line end - and a fix for every cause: a line end beside another
    // cause had been named alone, and with it removed the proxy was still left off (round 4, 2026-11-26, F9). A SOCKS
    // proxy is the kit's to leave off, not one Node cannot use (F5).
    const { why, fix, problems } = proxyRemedy(env[unusable], unusable, { pastLineEnds: /^https_proxy$/i.test(unusable) });
    const lead = problems.includes('socks') ? `${unusable} names a SOCKS proxy, which the kit leaves off` : `${unusable} is set to a value Node cannot use as a proxy`;
    out.push(f('warn', 'proxy', `${lead} (${why}) - keyless pages, search requests and remote collection go direct`, fix));
  } else if (viaHttps && envProxyChoice({ env, execArgv }) === false) {
    out.push(f('warn', 'proxy',
      'NODE_USE_ENV_PROXY is set to a value other than 1, or --no-use-env-proxy was selected; the kit leaves the proxy off and requests go direct',
      'unset NODE_USE_ENV_PROXY or set it to 1, and remove --no-use-env-proxy from Node startup options'));
  } else if (viaHttps && !nodeHonoursEnvProxy(nodeVersion)) {
    out.push(f('warn', 'proxy',
      `${viaHttps.name} is set, but node ${nodeVersion} cannot send requests through it - keyless pages, search requests and remote collection go around the proxy, and fail with an error that names no proxy`,
      // The floor the node finding beside it states: 22.21.0 to 22.22.0 send through a proxy and fail that finding
      // (the phase-2 review of the transports, round 2, 2026-11-14, F12).
      INSTALL_STATED_FLOOR));
  } else if (setupRefuses && envProxyChoice({ env, execArgv }) !== true) {
    // Who leaves it off: a command that sets up its own proxy, on every Node - Node itself only from 24.14 on the 24 line
    // and on 26 (`http.setGlobalProxyFromEnv`), where 22 and 24.0 to 24.13 restart under the switch, which reads past
    // the line end. Under the operator's own switch no command sets one up, and remote collection uses the proxy: the
    // pass below says so (the phase-2 review of the transports, round 4, 2026-11-26, F6).
    out.push(f('warn', 'proxy', `${setupRefuses} holds a carriage return or a line feed - keyless pages and search requests are not affected, Node's fetch `
      + 'reading the value without it, but a command that sets up its own proxy leaves it off (Node refuses it there from 24.14 on the 24 line, and on 26), '
      + 'so remote collection goes direct',
    proxyRemedy(env[setupRefuses], setupRefuses).fix));
  } else if (viaHttps) {
    out.push(f('pass', 'proxy', proxyRoutes(viaHttps, viaHttp, nodeVersion)));
  }
  // The browser route reads the same variables, and its guard speaks only plain HTTP to a proxy:
  // an https:// or SOCKS one refuses every render at its start (ADR-0198). With that route chosen,
  // the finding above passed such a proxy - Node's fetch can use it - and doctor said READY while
  // every render failed (the fresh-eyes review of the transport fixes, 2026-11-09, F3). The
  // refusal is the guard's own, read from this environment as the guard child reads it (ADR-0246).
  const route = env.FETCHPROOF_TRANSPORT || loadConfig(env).transport || '';
  const refusal = route === 'browser' ? upstreamRefusal(env) : '';
  if (refusal) {
    // The remedy for the refusal's own cause, in the variable it was read from: the http:// address is the remedy for a
    // proxy the guard cannot speak to, not for one Node cannot read either - a % that begins no escape was told to name
    // the http:// address it already was (the phase-2 review of the transports, round 2, 2026-11-14, F10).
    // The guard refuses a proxy for its scheme, or for a % in its credential that begins no escape (a URIError, which
    // Node's readers throw too); the variable is the first the guard reads that it refuses.
    let cause = null;
    const refused = [proxyFor('https:', env), proxyFor('http:', env)].find((r) => {
      if (!r) return false;
      try { parseUpstream(r.value); return false; } catch (err) { cause = err; return true; }
    });
    const where = refused?.name ?? 'the proxy variable';
    // A % that begins no escape is the refusal's cause whatever else Node finds in the value: the %25 remedy always, and
    // the http:// spelling beside it only for a value Node reads as no origin, its credential kept in its place. Node's
    // remedy alone had told a scheme-less value to take the http:// form: written with its credential, the guard refused
    // it again and only then named %25; written as the bare template, the credential was gone (the phase-2 review of the
    // transports, round 3, 2026-11-15, F11).
    const percent = `write each % in the user name or password of ${where} as %25`;
    const remedy = cause instanceof URIError
      ? `${percent}${proxyRemedy(refused.value, where)?.problems.includes('shape') ? `, and write ${where} as http://user:password@host:port` : ''}`
      : `name the proxy's http:// address in ${where} if it has one`;
    out.push(f('warn', 'proxy',
      `the browser transport (${env.FETCHPROOF_TRANSPORT ? 'FETCHPROOF_TRANSPORT' : 'machine config'}) refuses every render behind this proxy: ${refusal}`,
      `${remedy}, or collect with another transport: FETCHPROOF_TRANSPORT, or "transport" in ${configPath(env)}`));
  }

  // "Not on PATH" only when git could not be started (#363): a git that ran and refused - a
  // global gitconfig it cannot parse, `fatal: bad config line 1` - was named missing, and the
  // fix offered was to install the git that was already there.
  const version = runGit(['--version'], gitPaths);
  out.push(version.ok
    ? f('pass', 'git', version.out)
    : version.missing
      ? f('fail', 'git', 'git is not on PATH - the commit gate cannot install', 'install git 2.9 or newer')
      : f('fail', 'git', `${gitFailure(version)} - the commit gate cannot install`, 'repair the file git names (often the global gitconfig), then run doctor again'));

  const state = probe();
  // A collector that CHOSE a route without Firecrawl is configured, not broken (ADR-0095).
  // Nothing chosen stays a fail: that is the silent degradation this check exists to catch.
  const chosen = env.FETCHPROOF_TRANSPORT || loadConfig(env).transport || '';
  const keylessByChoice = role !== 'builder' && chosen && chosen !== 'firecrawl-cli';
  // Both sides are asked before a collector is told that it does not need the CLI: its searches can be set to it alone (the
  // phase-2 review of the docs, round 5, 2026-12-24, finding 12). Said, not failed, as `search-transport` below says it.
  const searchesOnIt = (env.FETCHPROOF_SEARCH_TRANSPORT || loadConfig(env).searchTransport || '') === 'firecrawl-cli';
  const byChoice = `${chosen} was chosen${searchesOnIt ? ' to fetch, but searches are set to firecrawl-cli' : ' - this collector does not need it'}`;
  const firecrawlSeverity = role === 'builder' ? 'pass' : !keylessByChoice ? 'fail' : searchesOnIt ? 'info' : 'pass';
  // The no-account route is named beside the Firecrawl fix, as the SETTING that makes this
  // check pass (ADR-0095) - a per-run --transport flag would leave doctor red next time.
  const keylessRoute = `or collect without an account: set "transport": "http-keyless" in ${configPath(env)}`;
  if (!state.installed) {
    out.push(f(firecrawlSeverity, 'firecrawl-cli',
      role === 'builder'
        ? 'the Firecrawl CLI is absent, which is expected on a builder - this machine does not collect'
        : keylessByChoice
          ? `the Firecrawl CLI is absent, and ${byChoice}`
          : 'the Firecrawl CLI is not on PATH',
      role === 'builder' || keylessByChoice ? '' : `npm install -g ${cliInstallSpec()}   (${keylessRoute})`));
  } else {
    // Judged the way the run judges it (cliCompatibility): doctor had printed `pass 2.0.0`
    // for a CLI the run then refused before spending (2026-10-02, break-test pass 3). A
    // machine that does not collect with it - a builder, a keyless collector - is told, not failed.
    const compat = cliCompatibility(state.version);
    if (compat.level === 'unsupported') {
      out.push(f(firecrawlSeverity === 'fail' ? 'fail' : 'info', 'firecrawl-cli', compat.detail, firecrawlSeverity === 'fail' ? compat.remedy : ''));
    } else {
      out.push(f('pass', 'firecrawl-cli', compat.detail));
    }
    if (state.stopped) {
      // A status check stopped at its deadline, or one that could not run, said nothing about the login: named so, in
      // its own words, never "not authenticated" with `firecrawl login` (the phase-2 review of the transports, round 2,
      // 2026-11-14, F4). The run refuses such a CLI before spending (`selectTransport`).
      const unknown = `the CLI did not say whether it is logged in: ${state.error || 'its status check was stopped'}`;
      out.push(f(firecrawlSeverity, 'firecrawl-auth',
        role === 'builder'
          ? `${unknown} - which does not matter on a builder, as this machine does not collect`
          : keylessByChoice
            ? `${unknown} - and ${byChoice}`
            : unknown,
        role === 'builder' || keylessByChoice ? '' : `run firecrawl --status to see why   (${keylessRoute})`));
    } else if (!state.authenticated) {
      out.push(f(firecrawlSeverity, 'firecrawl-auth',
        role === 'builder'
          ? 'not authenticated, which is expected on a builder - this machine does not collect'
          : keylessByChoice
            ? `not authenticated, and ${byChoice}`
            : 'not authenticated - a collector that cannot collect is broken',
        role === 'builder' || keylessByChoice ? '' : `firecrawl login   (${keylessRoute})`));
    } else {
      out.push(f('pass', 'firecrawl-auth', `authenticated${state.credits === null ? '' : `, ${state.credits} credits`}`));
    }
  }

  try {
    const chosen = selectTransport({ env, probe });
    out.push(f('pass', 'transport', `${chosen.name} (${chosen.why})`));
    // The SEARCH side gets its own line (FR-7). Folding it into the one above would let
    // a second provider - and a second credential - run unreported.
    const side = chosen.search;
    if (side?.sameAsFetch) {
      out.push(f('pass', 'search-transport', `${side.name} - same provider as fetch; one meter pays for both`));
    } else if (side?.notReady) {
      // A provider chosen by name whose key or address is not set passed here, and every run with it was then refused, a dry
      // run too (the phase-2 review of the docs, round 4, 2026-12-24, finding 17). Said, not failed: a builder does not collect.
      const refusing = side.pagesRun ? 'decompose.mjs, and research.mjs with a plan that has queries,' : 'research.mjs and decompose.mjs';
      out.push(f('info', 'search-transport', `${side.notReady} Until then ${refusing} refuse to run with it, before anything is spent.`));
    } else {
      out.push(f('pass', 'search-transport', `${side.name} (${side.why})`));
    }
  } catch (err) {
    // A CLI that did not say whether it is logged in is refused by the run, as the firecrawl-auth finding above says; a
    // builder does not collect, and is told, as that finding tells it.
    out.push(f(err?.code === 'FIRECRAWL_STATUS_UNKNOWN' && role === 'builder' ? 'info' : 'fail', 'transport', err.message));
  }

  return out;
}

// ---------------------------------------------------------------- gate health

/**
 * WHOSE pre-commit is it? `current` / `foreign` / `unusable`.
 *
 * Executable is not the same as ours, and this used to ask only the first question: some
 * executable `pre-commit` at `core.hooksPath` reported pass. That is the same
 * existence-for-correspondence mistake the `deploy` check was making - a thing is there, so
 * the thing must be right.
 *
 * `settingsState` has asked this of the EDIT gate since the day a registration on this
 * machine read
 *
 *     node "C:/Users/PC/Desktop/FreeBuff/Deep-Research-Agent-main/fetchproof/hooks/edit-gate.mjs"
 *
 * - our hook's name, a different checkout of a different implementation, and the comment
 * recording it notes that the other tree's commit gate crashed. The hole was closed there
 * and left open here, where the substitution is if anything likelier: `core.hooksPath` is a
 * single machine-wide git setting, so any other program or script that sets it takes the
 * gate's place.
 *
 * Pure, and separate from `gateHealth`, because `gateHealth` reads real git config: a rule
 * testable only by fishing one finding out of an array on a host-dependent path is a rule
 * nobody tests (ADR-0004). The existing test for this finding asserts its severity is one
 * of three, for exactly that reason.
 */
export function commitGateState({ hooksPath: dir, kitHome = KIT_HOME } = {}) {
  const expected = path.join(kitHome, 'githooks');
  const hook = path.join(dir, 'pre-commit');
  const mode = hookExecutability(hook);
  // A merge's commit and git am's are judged by pre-merge-commit and pre-applypatch, which run the gate (ADR-0277), and git
  // skips each that it cannot execute as it skips pre-commit: pre-commit alone was asked, so with all three 0644 its
  // chmod made doctor say "current" while merges and git am went unjudged (the phase-2 review of the gates and hooks,
  // round 4, 2026-11-15, finding 10). Each that is there and not executable is named; one that is missing is the deploy
  // check's drift.
  const others = JUDGING_HOOKS.filter((name) => name !== 'pre-commit').map((name) => hookExecutability(path.join(dir, name)));
  const unusable = [mode, ...others.filter((m) => m.reason === 'not-executable')].filter((m) => !m.ok);
  // Ownership is decided BEFORE executability, and the order is the finding rather than a
  // detail. The first version asked about the mode first, so a foreign hook that happened
  // to be non-executable was reported as `unusable` with `chmod +x` beside it - advice to
  // repair somebody else's gate, which would leave this one just as absent. Whose it is
  // survives; whether it runs is only interesting once it is ours.
  //
  // Caught by CI on Linux, where `hookExecutability` reads real mode bits. On Windows it
  // returns ok for any file that exists, so the whole branch was unreachable locally and
  // the suite passed - the second time today that the platform the code runs on decided
  // whether a defect was visible.
  if (path.resolve(dir) !== path.resolve(expected)) return { state: 'foreign', hook, mode, expected };
  // The fix is each one's chmod, or '' where one is missing, which the install's own refusal names.
  const fixes = unusable.map((m) => m.fix).filter(Boolean);
  if (unusable.length) return { state: 'unusable', hook, mode, unusable, fix: fixes.length === unusable.length ? fixes.join(' && ') : '', expected };
  return { state: 'current', hook, mode, expected };
}

/**
 * WHAT the kit's hooks hand on to (ADR-0112): `none` / `missing` / `kit` / `other`. Lives in
 * `installer.mjs` since ADR-0141, because the install judges what it records with the same
 * rule doctor judges it by; re-exported here so doctor stays the place the finding is read.
 */
export { handOnState };

/**
 * The repository's top level when `root` is below it, in git's spelling; null when `root` is
 * the top level or in no repository (#309). Compared by real path, because git names the top
 * level by its real path and `root` may carry an 8.3 or symlinked spelling.
 */
function topLevelAbove(root, gitPaths) {
  const top = repoTopLevel({ ...gitPaths, cwd: root });
  if (!top) return null;
  const real = (p) => {
    try { return fs.realpathSync.native(p); } catch { return path.resolve(p); }
  };
  const fold = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));
  return fold(top) === fold(root) ? null : path.resolve(top);
}

/**
 * Whether the index holds this project's contract: tracked, or staged in the commit to come. Not asked of an index git lent
 * the editor of a commit (`ownIndex`).
 */
function contractInIndex(root, top, gitPaths) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', PATHS.discovery], {
      cwd: root, env: ownIndex(gitPaths.env ?? process.env, top), stdio: 'ignore', windowsHide: true, timeout: 10_000,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * The `gate-edit` finding for a registration that points at the deployed kit: what it does with a
 * hook that fails or times out, and whether that is what this machine's posture asks (ADR-0245).
 * `install-hooks` registers the hook with `onFailure: "block"` and a timeout where `failOpen` is
 * false and the gate is not off, and with neither elsewhere (`failureFields`). A posture changed after
 * the install - `install-hooks --fail-closed --git-only`, the config edited by hand - keeps the
 * registration it had: doctor said pass while a fail-closed machine's hook let a crashed or stalled
 * run's edit through, and would have said it of a machine made fail-open whose hook still blocks.
 */
function editRegistrationFinding(settingsPath, { env, repair }) {
  const config = loadConfig(env);
  const mode = config.editGate.mode;
  const want = failureFields({ failOpen: config.failOpen, mode });
  // The hook settingsState found 'current', by the same kit home.
  const hook = editGateRegistration({ env }) ?? {};
  const where = `registered in ${settingsPath}, pointing at the deployed kit, with `
    + `${hook.onFailure === undefined ? 'no onFailure' : `onFailure ${JSON.stringify(hook.onFailure)}`} and `
    + `${hook.timeout === undefined ? 'no timeout' : `a timeout of ${JSON.stringify(hook.timeout)}${typeof hook.timeout === 'number' ? ' s' : ''}`}`;
  const machine = config.failOpen !== false ? 'this fail-open machine'
    : `this fail-closed machine${mode === 'off' ? ', whose editGate.mode is off,' : ''}`;
  const since = `onFailure needs Claude Code ${ON_FAILURE_SINCE} or later, by the hooks reference; what an older Claude Code does with it is unverified`;
  const changed = `${mode === 'off' && config.failOpen === false ? 'editGate.mode' : 'the posture'} changed after the install, or the registration was edited`;
  // `{ type, command }` is what every kit before ADR-0245 wrote, and an update keeps it: install.mjs
  // deploys the kit and leaves the runtime's settings alone, which only install-hooks writes. A
  // fail-closed machine that updated was given causes that had not happened (the phase-2 review of
  // the gates and hooks, 2026-11-10, F5).
  const older = hook.onFailure === undefined && hook.timeout === undefined
    ? 'it was registered before the kit wrote onFailure for a fail-closed machine (ADR-0245), and updating the kit with install.mjs leaves the registration as it was; or '
    : '';
  if (want.onFailure) {
    if (hook.onFailure !== 'block') {
      return f('warn', 'gate-edit',
        `${where}: a hook that fails or times out lets the edit through, which ${machine} does not allow - ${older}${changed}`,
        `${repair} (it registers the hook with onFailure "block" and a timeout of ${want.timeout} s; ${since})`);
    }
    if (hook.timeout !== want.timeout) {
      return f('warn', 'gate-edit',
        `${where}, where install-hooks writes a timeout of ${want.timeout} s on ${machine}: `
          + (hook.timeout === undefined
            ? 'Claude Code then waits its default 600 s for a hook that stalls before it blocks the edit'
            : 'a hook that stalls holds the edit that long before it blocks it, and a verdict that outlasts it blocks the edit'),
        repair);
    }
    return f('pass', 'gate-edit',
      `${where}: on ${machine} a hook that fails, or runs past ${want.timeout} s, blocks the edit (${since})`);
  }
  if (hook.onFailure === 'block') {
    return f('warn', 'gate-edit',
      `${where}: a hook that fails or times out blocks the edit, though ${mode === 'off' && config.failOpen === false ? 'editGate.mode is off' : 'this machine is fail-open'} - ${changed}`,
      `${repair} (it registers the hook without onFailure or a timeout)`);
  }
  return f('pass', 'gate-edit',
    `${where}: on ${machine} a hook that fails or times out lets the edit through - Claude Code's default, which by the hooks reference blocks a failing hook instead on Windows without Git Bash`);
}

export function gateHealth(root, { env = process.env, gitPaths: given = {}, record = true } = {}) {
  const out = [];
  // Every question here is about this project's repository, whichever one the shell's git names choose (`askedOf`, ADR-0296).
  const gitPaths = { ...given, env: askedOf({ ...given, cwd: root }), asked: true };
  const { lines } = machineHooks({ ...gitPaths, cwd: root });
  const global = lines.at(-1)?.value ?? null;
  const effective = hooksPathEffective({ ...gitPaths, cwd: root });
  const state = global ? commitGateState({ hooksPath: global, kitHome: readInstallState(env)?.kitHome ?? KIT_HOME }) : null;

  if (!global) {
    out.push(f('warn', 'gate-commit', 'no machine-wide core.hooksPath is set - the commit gate is not installed',
      kitCommand('install-hooks.mjs')));
  } else {
    const repair = kitCommand('install-hooks.mjs');
    if (state.state === 'current') {
      // "Installed" is true of the machine; whether the gate judges THIS project depends on where
      // git runs it (#309): at the repository's top level. Below it, the gate judges a staged
      // path by its nearest project - its research/DISCOVERY.md tracked or staged, with
      // research/raw/ or the contract new-project rendered (ADR-0182) - unless the top level is
      // itself gated, and then its verdict is the one asked, and this project's evidence is judged
      // for its integrity alone. doctor said a bare pass from packages/a.
      const below = isGated(root) ? topLevelAbove(root, gitPaths) : null;
      const rootState = below ? gatedState(below) : null;
      if (below && rootState.gated) {
        out.push(f('warn', 'gate-commit',
          `${global} (pre-commit ${state.mode.reason}) - but this project is below the repository root (${below}), where git runs the commit gate, and that root is itself a gated project: the commit gate judges every staged path by the root's verdict, and of this project asks only that its evidence is whole`));
      } else if (below && rootState.gated === null) {
        // The commit gate cannot tell whether that root is gated, and hands every commit there to
        // the machine's posture (ADR-0214); doctor said it judged this project (ADR-0235).
        out.push(f('warn', 'gate-commit',
          `${global} (pre-commit ${state.mode.reason}) - but this project is below the repository root (${below}), where git runs the commit gate, and the gate cannot tell whether that root is gated (${unreadableMarker(rootState)}): every commit there goes to the machine's posture, and this project's gate is not asked`,
          `make ${path.join(below, 'research')} readable to the user git runs as`));
      } else if (below && !isProjectBelowTop(root)) {
        out.push(f('warn', 'gate-commit',
          `${global} (pre-commit ${state.mode.reason}) - but this project is below the repository root (${below}), where git runs the commit gate, and it is not recognised there: below the root the commit gate judges a folder holding ${PATHS.discovery} together with ${PATHS.raw}/ or the contract new-project writes`,
          kitCommand('new-project.mjs', '.')));
      } else if (below && !contractInIndex(root, below, gitPaths)) {
        // The commit gate finds a project below the root by its tracked contract (ADR-0182); a
        // scaffold nobody has committed yet is judged only once its contract is staged.
        out.push(f('warn', 'gate-commit',
          `${global} (pre-commit ${state.mode.reason}) - but this project is below the repository root (${below}), where git runs the commit gate, and its ${PATHS.discovery} is not tracked or staged: until it is, the commit gate does not judge this project`,
          `git add ${PATHS.discovery}, and commit it`));
      } else if (below) {
        out.push(f('pass', 'gate-commit',
          `${global} (pre-commit ${state.mode.reason}) - this project is below the repository root (${below}); git runs the commit gate there, and it judges the staged paths under this project by this project's gate`));
      } else {
        out.push(f('pass', 'gate-commit', `${global} (pre-commit ${state.mode.reason})`));
      }
    } else if (state.state === 'foreign') {
      out.push(f('fail', 'gate-commit',
        `core.hooksPath is ${global}, which is NOT the deployed kit's ${state.expected} - the commit gate that runs belongs to another tree and blocks, or passes, on its own rules`,
        hooksOutranked({ dir: state.expected, gitPaths: { ...gitPaths, cwd: root } }) || repair));
    } else {
      // Each hook git would skip, and each one's chmod (round 4 of the gates and hooks review, finding 10).
      out.push(f('fail', 'gate-commit',
        `${state.unusable.map((m) => `${m.file} is ${m.reason}`).join(', ')} - git skips a hook it cannot execute, silently, and reports the commit clean`,
        state.fix || repair));
    }
  }

  {
    // Through the same probe the installer and preflight use, so a project that is a
    // subdirectory of its repository is warned like the root (2026-10-03). The unset names the
    // scope git holds the value in: one set for this worktree alone is not the local scope's (the
    // phase-2 review of the gates and hooks, round 3, 2026-11-15, finding 10; ADR-0131). Only the value git runs, where it
    // names a folder other than the machine-wide one, and an empty one too (round 4, findings 7 and 9).
    const own = repositoryHooksPath(root, gitPaths);
    const local = own?.value ?? null;
    if (local !== null && !inProject(root, topLevelAbove(root, gitPaths))) {
      out.push(f('info', 'gate-local-override',
        `this repository sets core.hooksPath=${shownHooksPath(local)}${own.scope === 'worktree' ? ' for this worktree' : ''}, so the machine-wide gate does not run here (husky does this) - and this folder is in no project of the kit's`));
    } else if (local !== null) {
      out.push(f('warn', 'gate-local-override',
        `this repository sets core.hooksPath=${shownHooksPath(local)}${own.scope === 'worktree' ? ' for this worktree' : ''}, which displaces the machine-wide gate (husky does this)`,
        own.scope === 'worktree' ? 'git config --worktree --unset core.hooksPath' : 'git config --local --unset core.hooksPath'));
      // Recorded when the log's last local-hooks-path line names another value, or there is none: a
      // standing configuration once, and each change of it. Every run appended a line, so preflight's
      // count of overrides grew with each run of doctor (independent audit 2026-11-04, FP-018 (E-4);
      // ADR-0236). Lines already in the log stay as they are: it is the operator's record (ADR-0081). Asked in a folder below
      // the project, doctor records nothing: a research/ of its own would be made there.
      if (record && isProject(root)) {
        const last = readOverrides(root).filter((entry) => entry.kind === 'local-hooks-path').at(-1);
        if (last?.detail !== local) { try { recordOverride(root, 'local-hooks-path', local); } catch { /* read-only checkout */ } }
      }
    }
  }
  if (effective !== null && global && !sameHooksFolder(effective, global, { ...gitPaths, cwd: root })) {
    const covered = hooksReadAfter({ ...gitPaths, cwd: root }, { here: true });
    out.push(f('warn', 'gate-hooks-path', `effective core.hooksPath here is ${shownHooksPath(effective)}, not the machine-wide ${global}`
      + (covered?.value === effective ? ` - ${covered.file} sets it for this repository, where the gate does not run, and an install does not change that` : '')));
  }
  // What the hooks hand on to (ADR-0134). Quiet when nothing is recorded or the folder holds
  // somebody else's hooks: that hand-on is the point of ADR-0112.
  const handOn = handOnState({ previous: previousHooksPath(gitPaths), base: repoTopLevel({ ...gitPaths, cwd: root }) ?? root });
  if (handOn.state === 'kit') {
    out.push(f('warn', 'gate-hand-on',
      `the hooks folder the install replaced, ${handOn.previous}, is another copy of this kit's gate - every commit runs both, and the older one decides on its own rules (on 2026-10-03 one crashed and failed open)`,
      'git config --global --unset fetchproof.previousHooksPath'));
  } else if (handOn.state === 'missing') {
    out.push(f('warn', 'gate-hand-on',
      `the hooks folder the install replaced, ${handOn.previous}, is not there - the hooks hand on to nothing until it is`,
      'correct fetchproof.previousHooksPath in git\'s global config, or if those hooks are gone for good: git config --global --unset fetchproof.previousHooksPath'));
  } else if (handOn.state === 'none' && state && state.state !== 'foreign') {
    // A folder the system's file or ~/.config/git/config names, which an older kit's install recorded nowhere (`machineHooks`).
    const unrecorded = replacedFolder(lines, {}, { own: state.expected, gitPaths, cwd: root });
    if (unrecorded) {
      out.push(f('warn', 'gate-hand-on', `git's config names ${unrecorded} beside the gate, and no install recorded it - its hooks run in no repository`,
        kitCommand('install-hooks.mjs', '--git-only')));
    }
  }

  const runtime = runtimePaths(env);
  const { state: registered, error, off, instead, gone } = settingsReport({ env });
  const repair = kitCommand('install-hooks.mjs', '--edit-only');
  if (instead && ['current', 'none'].includes(registered)) out.push(f('warn', 'gate-edit', readsInstead(runtime.settingsPath, instead), installThere(instead)));
  else if (registered === 'current' && off) out.push(f('warn', 'gate-edit', `${hooksOff(runtime.settingsPath)}: no edit is judged`, `take "disableAllHooks" out of ${runtime.settingsPath}`));
  else if (registered === 'current') out.push(editRegistrationFinding(runtime.settingsPath, { env, repair }));
  else if (registered === 'foreign') {
    out.push(f('fail', 'gate-edit',
      `registered in ${runtime.settingsPath}, but pointing at a hook OUTSIDE the deployed kit - the gate that runs is not the kit that is installed`,
      repair));
  } else if (registered === 'dangling') {
    out.push(f('fail', 'gate-edit',
      `registered in ${runtime.settingsPath}, and the hook file it names is not on disk - a gate that silently gates nothing`,
      repair));
  } else if (registered === 'retired') {
    out.push(f('warn', 'gate-edit',
      `registered at a RETIRED hook name in ${runtime.settingsPath}`, repair));
  } else if (registered === 'unfamiliar') {
    out.push(f('fail', 'gate-edit', `${runtime.settingsPath} cannot be used: ${error} - the edit-time gate cannot load`));
  } else {
    out.push(f('warn', 'gate-edit', `not registered in ${runtime.settingsPath}`, repair));
  }
  // A kit whose folder was moved, or taken away, leaves its registration, which fails at every edit (the phase-2 review of the gates, the
  // config and the install, round 6, 2026-12-25, finding 16).
  if (gone.length) {
    out.push(f('fail', 'gate-edit', `${runtime.settingsPath} registers ${gone.join(', ')}, which is not there: it fails at every edit, and with onFailure "block" it blocks each one`,
      `take that registration out of ${runtime.settingsPath}`));
  }
  const old = leftInOldFolder({ env });
  if (old.length) {
    out.push(f('info', 'claude-config-dir', `CLAUDE_CONFIG_DIR is set, so Claude Code reads ${env.CLAUDE_CONFIG_DIR}. The kit's own in ${old.join(' and ')} counts only for one started without it, and is left as it is`));
  }
  const held = editApproval(kitHome(env), env);
  if (held !== null) {
    out.push(f('info', 'gate-edit-approve', held ? `editGate.approve is on and approves nothing: ${held}`
      : registered !== 'current' ? 'editGate.approve is on and approves nothing: no edit gate of this kit is registered'
      : 'editGate.approve is on: Claude Code does not ask before an edit the gate has no objection to, below the folder it works in or in a git repository, but for a file that decides permissions or the gates (ADR-0298)'));
  }

  return out;
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

export function editGateState(settings) {
  if (settings === null) return 'none';
  const hooks = settings?.hooks?.PreToolUse;
  if (!Array.isArray(hooks)) return 'none';
  const commands = hooks.flatMap((entry) => (Array.isArray(entry?.hooks) ? entry.hooks : []).map((h) => String(h?.command ?? '')));
  if (commands.some((c) => namesHook(c, EDIT_GATE_HOOK))) return 'current';
  if (commands.some((c) => RETIRED_EDIT_GATE_HOOKS.some((retired) => namesHook(c, retired)))) return 'retired';
  return 'none';
}

// ---------------------------------------------------------------- secrets

/**
 * Rule 6 says the key never enters the repository. This is what checks.
 *
 * It states its coverage rather than implying completeness: a clean result here means
 * "these patterns were not found in these files", not "this repository holds no
 * secrets". Dotfiles are INCLUDED - `.env.local` and the kit's own hidden logs are
 * exactly where a credential hides, and a scanner that skips every dotfile but `.env`
 * reports clean on the files most likely to carry one. Binaries are OUTSIDE it, by content
 * (`looksBinary`: a NUL byte in the first 8000 bytes), and the coverage says so: an
 * executable's string table carries the PEM marker it parses, and random bytes spell
 * `sk-`, so `doctor` on a folder holding OpenSSH reported fourteen committed keys that
 * were none (2026-10-02, ADR-0128). A `.pem` is text and stays caught.
 */

const SECRET_SKIP_DIRS = new Set(['node_modules', '.git', 'research/raw']);
// A capture is page content, not a committed credential: the root's `research/raw` has
// always been outside the scan, and a nested decision project (ADR-0030) has the same
// folder at depth. Until 2026-10-04 only the ROOT's was skipped - the set matched the
// relative path - so CI scanned the second gap audit's corpora and a Google page's source
// sibling (ADR-0140) tripped `google-api-key` on Google's own public keys.
const isRawFolder = (rel) => rel === 'research/raw' || rel.endsWith('/research/raw');
const SECRET_MAX_BYTES = 512 * 1024;

/** The files in the captures' folder of the project at `home`, `[name in a package, text]` each, but for a link, which may lead out of it. */
function capturesOf(root, home) {
  let entries;
  try { entries = fs.readdirSync(resolve(root, `${home}${PATHS.raw}`), { withFileTypes: true }); } catch { return []; }
  return entries.filter((entry) => entry.isFile()).map((entry) => `${PATHS.raw}/${entry.name}`)
    .map((rel) => [`project/${rel}`, readText(resolve(root, `${home}${rel}`), '')]);
}

/**
 * `{ hits, scanned, ... }`, a hit for each pattern in a file, `{ file, pattern, at, captures, remedy }`: `at` names every line
 * of it, where the first alone was named, and an example that stays in a file hid the operator's own key further down. Each
 * match is judged as a package of its project judges it (`credentialsIn`): text a captured page prints, in a file the kit
 * writes from it, is no committed key, and has a hit of its own that names their folder, `captures`, null in any other (the review
 * from six points of view, 2026-12-24, F-19; ADR-0301). `keys` are the ones this machine holds, no example in any file.
 */
export function scanForSecrets(root, { maxFiles = 2000, keys = [] } = {}) {
  // The files with a match, by the project each is in - a decision under docs/ is one of its own (ADR-0030) - and by the
  // name it has in a package of that project.
  const matched = new Map();
  let scanned = 0;
  let skippedLarge = 0;
  let skippedBinary = 0;
  let capped = false;
  // The machine's scratch folder is not the project, and it is skipped by ABSOLUTE path
  // rather than by name. It usually sits outside the tree being scanned, so this costs
  // nothing - but a RELATIVE TMPDIR is legal, and then the scratch folder resolves INSIDE
  // the checkout. The kit's own temporary files were reported as credentials committed to
  // the repository, which is a scanner crying wolf about itself (found 2026-09-29).
  let temp = null;
  try { temp = fs.realpathSync(tempBase()); } catch { /* no temp folder to skip */ }

  const seen = new Set();
  const walk = (dir, rel) => {
    if (scanned >= maxFiles) { capped = true; return; }
    let real;
    try { real = fs.realpathSync(dir); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const name of entries) {
      const childRel = rel ? `${rel}/${name.name}` : name.name;
      if (SECRET_SKIP_DIRS.has(name.name) || SECRET_SKIP_DIRS.has(childRel) || (name.isDirectory() && isRawFolder(childRel))) continue;
      const abs = path.join(dir, name.name);
      if (name.isDirectory()) {
        if (temp !== null) {
          try { if (fs.realpathSync(abs) === temp) continue; } catch { /* unreadable: fall through and walk it */ }
        }
        walk(abs, childRel);
        continue;
      }
      if (scanned >= maxFiles) { capped = true; return; }
      let size = 0;
      try { size = fs.statSync(abs).size; } catch { continue; }
      if (size > SECRET_MAX_BYTES) { skippedLarge += 1; continue; }
      const text = readText(abs);
      if (text === null) continue;
      if (looksBinary(text)) { skippedBinary += 1; continue; }
      scanned += 1;
      if (!SECRET_PATTERNS.some(({ re }) => re.test(text))) continue;
      const [, home = '', packed = childRel] = /^(.*\/)?(research\/.*)$/s.exec(childRel) ?? [];
      if (!matched.has(home)) matched.set(home, []);
      matched.get(home).push([`project/${packed}`, text]);
    }
  };
  walk(root, '');

  const hits = [...matched].flatMap(([home, files]) => credentialsIn([...files, ...capturesOf(root, home)], keys)
    .filter(({ pattern, path: name }) => pattern && !name.startsWith(`project/${PATHS.raw}/`))
    .map(({ fails, path: name, pattern, at, remedy }) => ({
      file: name.replace('project/', () => home), pattern, at: at.replace('project/', () => home), captures: fails ? null : `${home}${PATHS.raw}/`, remedy,
    })));

  return {
    hits,
    scanned,
    skippedLarge,
    skippedBinary,
    // Count alone does not establish an omitted path: the final file may reach the cap.
    // Record only a return that actually prevented further traversal, and do not guess
    // how many files remain in paths the bounded scan never inspected.
    capped,
    coverage: `${SECRET_PATTERNS.length} credential patterns over ${scanned} text file(s) with a ${maxFiles}-file cap, dotfiles included, ${skippedBinary} binary file(s) skipped, excluding ${[...SECRET_SKIP_DIRS].join(', ')} (at any depth)`
      + (capped ? `; incomplete coverage: traversal stopped at the ${maxFiles}-file cap, leaving paths uninspected` : ''),
  };
}

// ---------------------------------------------------------------- the gate's time

/**
 * The share of the commit hook's watchdog at which doctor warns. Doctor times the verdict over
 * the working tree; the gate also starts node, reads the staged list, copies the staged research/
 * out of the index before it judges and removes the copy after, so it takes longer than what is
 * timed here - and a corpus keeps growing between two runs of doctor.
 */
const WATCHDOG_WARN_SHARE = 0.5;

/**
 * A warning when this project's verdict takes half the commit hook's watchdog or more, else null
 * (independent audit 2026-11-04, FP-082 (H-1); ADR-0220). The watchdog kills a gate that overruns
 * it and the posture decides the commit, so on a default, fail-open machine a corpus that had grown
 * past the budget was no longer gated - every commit allowed with one line on stderr - and doctor
 * said nothing. The budget is the hook's: `FETCHPROOF_GATE_TIMEOUT` when it is a duration the hook
 * reads (0 runs the gate unwatched), else the hook's default, `GATE_REST_S`.
 */
export function gateWatchdog(verdictMs, env = process.env) {
  const set = gateTimeoutSeconds(env.FETCHPROOF_GATE_TIMEOUT);
  if (set === 0) return null;
  const budget = set ?? GATE_REST_S;
  const took = verdictMs / 1000;
  if (!(took >= budget * WATCHDOG_WARN_SHARE)) return null;
  const source = set !== null ? 'FETCHPROOF_GATE_TIMEOUT'
    : `its default; FETCHPROOF_GATE_TIMEOUT is ${env.FETCHPROOF_GATE_TIMEOUT ? 'not a duration the hook reads' : 'not set'}`;
  const decided = posture(env).failOpen
    ? 'on this fail-open machine the commit is then allowed, unjudged, with one line on stderr'
    : 'on this fail-closed machine the commit is then blocked';
  const enough = Math.ceil((2 * took) / 60) * 60;
  return f('warn', 'gate-watchdog',
    `reading this corpus, verifying its ledger and running the checks took ${took.toFixed(1)} s here, half or more of the ${budget} s `
      + `the commit hook's watchdog gives the gate (${source}). The gate does that work over the staged research/, which it first copies `
      + `out of the index, so it takes longer; past the watchdog the hook kills it, and ${decided}`,
    `set FETCHPROOF_GATE_TIMEOUT to at least ${enough} for the commit (in sh: FETCHPROOF_GATE_TIMEOUT=${enough} git commit ...) - twice this time, `
      + `rounded up to a minute, and the suite's ${SUITE_TIMEOUT_MS / 1000} s more for a commit that runs the kit's own suite (ADR-0142); `
      + 'a corpus that keeps growing needs it raised again');
}

// ---------------------------------------------------------------- the report

/** How many files of a skill are not as this tree has them, those an install would leave apart. */
const differing = (skill) => skill.missing.length + skill.changed.length + skill.extra.length;

/** What doctor says of a skill an install leaves as it is, named `what`, or null for one it writes. `again` is the install that would write it. */
function leftSkill(skill, what, again) {
  if (skill?.left) {
    return f('warn', 'skill', `${what} was edited since the kit wrote it, or is not the kit's: an install leaves it as it is, so the protocol an agent reads is not the one here`,
      `to take the kit's, rename or remove ${skill.location}, then ${again}`);
  }
  if (skill?.linked && differing(skill)) {
    return f('warn', 'skill', `${what} is reached through a link, where an install writes nothing, and differs from this tree, so the protocol an agent reads is not the one here`,
      `to take the kit's, remove the link, then ${again}`);
  }
  return skill?.newer ? f('warn', 'skill', `${what} was written by a newer kit than this one, as the record beside it says: an install of this one leaves it as it is`, 'update the kit on this machine') : null;
}

/**
 * `runDoctor(root, opts)` -> `{ findings, ok, blocking }`.
 * Explicit Git/config/settings paths and a child environment let diagnostics run
 * against disposable fixtures without consulting host state. `clock` (ms, monotonic) times
 * the verdict for the watchdog warning, and is a test seam.
 */
export function runDoctor(root, { env = process.env, gitPaths = {}, probe = probeFirecrawl, record = true, clock = () => performance.now() } = {}) {
  const findings = [...machineHealth({ env, gitPaths, probe })];
  const role = machineRole(env);

  // project shape. A marker doctor cannot look at is not "no gate marker here", which it said, READY,
  // for a research/ it could not search - the command the commit hook's fail-open line names (a
  // finding of fixing FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214). Nothing in its
  // research/ can be checked then - the overrides and handoff findings below are left out, where they
  // said "none recorded" and "does not exist yet" - and the gates cannot judge it: a blocker (ADR-0235).
  const marked = gatedState(root);
  const gated = marked.gated;
  findings.push(gated === null
    ? f('fail', 'project-gated', `could not tell whether this project is gated - ${unreadableMarker(marked)}; what research/ holds was not checked`,
      'make research/ readable to the user this runs as (or fix the fault the error names), then run doctor again')
    : f(gated ? 'pass' : 'warn', 'project-gated',
      gated ? `gated by ${GATE_MARKERS.filter((m) => exists(resolve(root, m)) || isDirectory(resolve(root, m))).join(', ')}` : 'no gate marker here - this project is not gated'));

  if (gated) {
    for (const finding of validateProject(root).findings) {
      findings.push(f(finding.severity, `shape-${finding.rule}`, finding.detail));
    }
  }

  // the verdict and the chain, from one snapshot - timed, as the commit gate's watchdog times it
  const started = clock();
  const context = verdictContext(root, { env });
  const corpus = context.corpus;

  if (gated) {
    const verdict = runPreflight(root, { context, env });
    const verdictMs = clock() - started;
    findings.push(verdict.pass
      ? f('pass', 'preflight', `PASS (${verdict.counts.warn} warning(s))`)
      : f('fail', 'preflight', `${verdict.counts.fail} blocking finding(s): ${verdict.failures.slice(0, 3).map((x) => `${x.check}/${x.rule}`).join(', ')}`,
        kitCommand('preflight.mjs')));

    const chain = corpus.chain;
    if (!chain.present) {
      // A ledger that leads out of the project is not read (`readLedger`, ADR-0270), and named so.
      findings.push(f('fail', 'ledger-missing', chain.outside ? `${PATHS.ledger} ${chain.outside.what} - not read; ${chain.outside.fix}` : `${PATHS.ledger} is absent`));
    } else if (!chain.ok) {
      findings.push(f('fail', 'ledger-chain', `${chain.problems.length} chain problem(s): ${chain.problems.slice(0, 3).map((p) => p.rule).join(', ')}`));
    } else {
      findings.push(f('pass', 'ledger-chain', `${chain.entries.length} entries, chain verifies`));
    }

    for (const problem of corpus.problems.filter((p) => p.kind === 'raw-dangling')) {
      findings.push(f('fail', 'raw-dangling', `${problem.row} cites ${problem.file}, which is not on disk`));
    }

    const watchdog = gateWatchdog(verdictMs, env);
    if (watchdog) findings.push(watchdog);
  }

  // overrides, counted
  const counts = new Map();
  for (const entry of corpus.overrides) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1);
  if (counts.size) {
    findings.push(f('warn', 'overrides',
      [...counts].map(([kind, n]) => `${kind} x${n}`).join(', ')));
  } else if (gated !== null) {
    findings.push(f('pass', 'overrides', 'none recorded'));
  }

  // A line of the log that is no override record is named, and counted above as none: it was counted
  // as an override of kind `undefined` and printed "undefined x1" (independent audit 2026-11-04,
  // FP-050 (E-7); ADR-0236). Preflight names it too, as `gate-integrity/overrides-malformed`.
  const malformed = corpus.overridesMalformed ?? [];
  if (malformed.length) findings.push(f('warn', 'overrides-malformed', malformedOverridesDetail(malformed)));

  const secrets = scanForSecrets(root, { keys: heldKeys(env) });
  for (const { at, pattern, captures, remedy } of secrets.hits) {
    findings.push(captures
      ? f('warn', 'secret', `${at} the ${pattern} credential pattern, in text ${captures} holds`, remedy)
      : f('critical', 'secret', `${at} ${pattern} - the key never belongs in this repository (Rule 6)`,
        'move it to the CLI config or the environment, then rotate it: a committed key is a leaked key'));
  }
  if (secrets.capped) {
    findings.push(f('warn', 'secret-scan', secrets.coverage));
  } else if (!secrets.hits.length) {
    findings.push(f('pass', 'secret-scan', `no match: ${secrets.coverage}`));
  }

  findings.push(...gateHealth(root, { env, gitPaths, record }));

  // the arrival question - composed ONCE, from the corpus already read
  const handoff = isProject(root) ? verifyHandoff(root, { corpus }) : null;
  if (!handoff) {
    findings.push(f('info', 'handoff', 'this folder is no project of the kit\'s, so no corpus is expected here'));
  } else if (!handoff.ok && gated !== null) {
    // On a collector these are what a BUILDER would meet, so they are information, and
    // they say so. They used to be graded `pass` with the builder's wording, which on a
    // fresh collector project read "pass ... the corpus arrived without its ledger" when
    // nothing had arrived and nothing had been collected.
    for (const finding of handoff.findings.filter((x) => x.name !== 'handoff-remedy')) {
      if (role === 'builder') {
        findings.push(f('fail', finding.name, finding.detail));
      } else {
        const here = finding.name === 'handoff-ledger-missing'
          ? `${PATHS.ledger} does not exist yet - nothing has been collected here`
          : finding.detail;
        findings.push(f('info', finding.name, `${here}; a builder handed this corpus would be refused`));
      }
    }
    if (role === 'builder') {
      findings.push(f('info', 'handoff-remedy', handoffRemedy(handoff)));
    }
  } else if (gated) {
    findings.push(f('pass', 'handoff', `${handoff.entries} ledger entries, ${handoff.rows} evidence rows, every capture they cite on disk`));
  }

  // the archive this project was handed over as (ADR-0028)
  //
  // Reported, never failed. A file that moved is a fact about this repository's history;
  // the only thing that would make it a problem is nobody knowing. So an UNEXPECTED
  // change warns - somebody should be able to point at the commit that explains it - and
  // everything else passes.
  const bundle = verifyBundle(root);
  if (bundle.present) {
    findings.push(bundle.ok
      ? f('pass', 'bundle', bundleSummary(bundle))
      : f('warn', 'bundle', bundleSummary(bundle)));
  }

  // deployment
  //
  // This used to report the install STATE and stop: "kit deployed <date> to <path>", pass.
  // Recorded is not current, and the difference is not academic - measured here on
  // 2026-09-22, that check printed pass, and READY, over a deployment missing 119 files and
  // carrying 38 stale ones, including a skill describing a protocol without the step
  // shipped that morning. An agent invoking the skill runs the DEPLOYED copy, so everything
  // fixed since the last install existed only in the repository while doctor called the
  // machine healthy.
  //
  // Diagnosed, never repaired. `install.mjs` acts; a health check that quietly rewrote what
  // it was measuring would erase the evidence of the problem it just found.
  const installed = readInstallState(env);
  // Measured against the home the install recorded - the one the hooks point at, which
  // `commitGateState` reads the same way - so the measurement and the message agree.
  const deployHome = installed?.kitHome ?? KIT_HOME;
  const drift = deployedDrift({ env, kitHome: deployHome });
  if (!installed?.kitHome) {
    const stateFile = env.FETCHPROOF_INSTALL_STATE || INSTALL_STATE_PATH;
    const detail = exists(stateFile) ? `the install state at ${stateFile} is not readable` : 'no install state recorded';
    findings.push(f('warn', 'deploy', `${detail} - run: ${kitCommand('install.mjs')}`));
  } else if (samePath(KIT_ROOT, deployHome)) {
    // Found 2026-10-02 (break-test pass 3): run from the deployed copy - the copy an agent
    // runs - after a line was appended to its lib/core.mjs, doctor printed "matches this
    // tree". It did: a tree compared with itself always matches, and the check had measured
    // nothing. Said as such, with the command that does measure.
    findings.push(f('info', 'deploy',
      `doctor is running from the deployed kit itself (${deployHome}) - a tree compared with itself always matches, so drift against the repository is not measured here. `
      + 'To measure it, run the repository\'s copy: node <repository>/fetchproof/bin/doctor.mjs'));
  } else if (drift.drifted) {
    findings.push(f('warn', 'deploy',
      `the deployed kit is NOT this one - ${driftNote(drift)}. `
      + `Recorded ${installed.at ?? 'at an unknown time'}; an agent runs the deployed copy, not this tree. `
      + `Fix: ${kitCommand('install.mjs')}`));
  } else {
    findings.push(f('pass', 'deploy', `kit deployed ${installed.at ?? ''} to ${deployHome}, and it matches this tree`));
  }
  for (const location of skillLocations(env)) {
    if (!exists(location)) {
      findings.push(f('warn', 'skill', `${location} is absent - the protocol binds through AGENTS.md alone here`));
      continue;
    }
    const skill = drift.skills.find((s) => s.location === location);
    const stale = skill ? skill.missing.length + skill.changed.length : 0;
    findings.push(leftSkill(skill, location, kitCommand('install.mjs'))
      ?? (stale ? f('warn', 'skill', `${location} is STALE - ${stale} file(s) differ from this tree, so the protocol an agent reads is not the one here`)
        : f('pass', 'skill', `${location}`)));
  }
  // The copy `install --into` bound into THIS project (#328), compared the way the personal root
  // is: it is committed here and is the protocol a cloud or Cowork session here reads (ADR-0006),
  // and doctor had looked only at the personal root and said pass while this one differed.
  const bound = boundDrift({ root, env }).filter((s) => !skillLocations(env).some((l) => samePath(path.dirname(l), path.dirname(s.location))));
  if (bound.length) {
    const again = kitCommand('install.mjs', '--into .');
    const some = (list) => list.slice(0, 3).map((s) => s.location).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    // research-first alone is `left` here: a set skill that is somebody else's is no copy of the kit's (`boundDrift`).
    const left = [bound.filter((s) => s.left), bound.filter((s) => s.newer), bound.filter((s) => s.linked && differing(s))].filter((list) => list.length)
      .map((list) => leftSkill(list[0], `${some(list)} - bound into this project -`, again));
    const stale = bound.filter((s) => s.writes && differing(s));
    findings.push(...left);
    if (stale.length) {
      findings.push(f('warn', 'skill', `${some(stale)} - bound into this project, and STALE: it differs from this tree, so the protocol a session here reads is not the one here`, again));
    } else if (!left.length) {
      findings.push(f('pass', 'skill', `${bound[0].location} - bound into this project${bound.length > 1 ? `, with ${bound.length - 1} set skill(s) beside it` : ''}, and current`));
    }
  }

  const blocking = findings.filter((x) => x.severity === 'fail' || x.severity === 'critical');
  return { root, role, findings, blocking, ok: blocking.length === 0 };
}
