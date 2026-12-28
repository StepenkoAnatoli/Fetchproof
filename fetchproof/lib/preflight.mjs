// preflight.mjs - the verdict, and the verdict's input unit.
//
// One function, six callers: the gate's `evaluate` (the commit and edit gates), `bin/preflight.mjs`,
// doctor, `bin/brief.mjs`, audit and the package's state (`artifact-state.mjs`). It said three - the
// two gates and the CLI - while there were six (independent audit 2026-11-04, FP-004 (A-5);
// ADR-0225); a preflight test now counts them.
// Severity policy is the OPERATOR's machine config, never the agent's pick.

import { PATHS, resolve, exists } from './core.mjs';
import { readCorpus } from './corpus.mjs';
import { verifyLedger } from './provenance.mjs';
import { runChecks, CHECK_NAMES } from './checks.mjs';
import { loadConfig, localHooksPathOverride } from './machine.mjs';

import { kitCommand } from './core.mjs';
/**
 * Findings these checks raise are warnings under `pluralist`, failures under `strict`.
 *
 * All three are questions an EVIDENCE POLICY should answer rather than the kit: how the
 * capture was fetched, how much of the page arrived, and how many independent readings a
 * claim rests on. Each has a defensible lenient answer - an agent page-fetch is still a
 * fetch, a partial capture can still contain the sentence, and a vendor's own reference
 * is the authority on that vendor. `strict` is where an operator says otherwise.
 * Exported for the package validator's note on a package its producer judged by `strict`
 * (ADR-0221), so the two name the same checks.
 */
export const EVIDENCE_POLICY_CHECKS = Object.freeze(['transport-provenance', 'capture-completeness', 'corroboration']);
const POLICY_CHECKS = new Set(EVIDENCE_POLICY_CHECKS);

export function readGateState(root, env = process.env) {
  return {
    gateOff: exists(resolve(root, PATHS.gateOff)),
    localHooksPath: localHooksPathOverride(root, { env }),
  };
}

/**
 * The corpus, the gate state, and the operator's evidence policy, read TOGETHER.
 * A caller that injects a corpus gets its gate state from the snapshot's own root -
 * never the process cwd - so the working folder cannot change a snapshot's verdict.
 * `gateRoot` names another folder for it: the commit gate judges a copy of the index, and
 * GATE_OFF and a hooks folder of the repository's own are facts about the repository.
 * The machine config is read once, for the policy and the freshness horizon both;
 * `refreshLastGood: false` reads it without refreshing its last-good snapshot, for a
 * caller that only judges - the package verdict (ADR-0221).
 */
export function verdictContext(root, { corpus = null, env = process.env, refreshLastGood = true, gateRoot = null } = {}) {
  const snapshot = corpus ?? readCorpus(root);
  if (!snapshot.chain) snapshot.chain = verifyLedger(snapshot.root, { corpus: snapshot });
  const config = loadConfig(env, { refreshLastGood });
  return {
    root: snapshot.root,
    corpus: snapshot,
    gate: readGateState(gateRoot ?? snapshot.root, env),
    evidencePolicy: config.evidencePolicy,
    maxAgeDays: config.maxAgeDays,
  };
}

function promote(finding, policy, strict) {
  if (finding.severity !== 'warn') return finding;
  if (strict) return { ...finding, severity: 'fail', promoted: 'strict' };
  if (policy === 'strict' && POLICY_CHECKS.has(finding.check)) {
    return { ...finding, severity: 'fail', promoted: 'evidencePolicy=strict' };
  }
  return finding;
}

/**
 * Run the registry over one snapshot and decide what it means.
 * `{ pass, findings, failures, warnings, counts, context }`. Where `only` names fewer than all the checks the result is
 * `partial`, with the `checks` that ran, and no `pass`, whatever they found: `--check hygiene` printed PASS for a project whose
 * capture was edited (Fable's review, 2026-12-24, F-34; ADR-0153, amended).
 */
export function runPreflight(root, { corpus = null, env = process.env, only = [], strict = false, context = null } = {}) {
  const ctx = context ?? verdictContext(root, { corpus, env });
  const findings = runChecks(ctx.corpus, {
    only,
    maxAgeDays: ctx.maxAgeDays,
    localHooksPath: ctx.gate.localHooksPath,
    evidencePolicy: ctx.evidencePolicy,
  }).map((f) => promote(f, ctx.evidencePolicy, strict));

  const failures = findings.filter((f) => f.severity === 'fail');
  const warnings = findings.filter((f) => f.severity === 'warn');
  const checks = CHECK_NAMES.filter((name) => !only.length || only.includes(name));
  const partial = checks.length < CHECK_NAMES.length;
  return {
    root: ctx.root,
    pass: !partial && failures.length === 0,
    ...(partial ? { partial, checks } : {}),
    findings,
    failures,
    warnings,
    counts: {
      pass: findings.filter((f) => f.severity === 'pass').length,
      warn: warnings.length,
      fail: failures.length,
    },
    evidencePolicy: ctx.evidencePolicy,
    context: ctx,
  };
}

/** The one line a failing verdict tells an operator to run. */
export function fixCommand() {
  return kitCommand('preflight.mjs');
}

export { CHECK_NAMES };
