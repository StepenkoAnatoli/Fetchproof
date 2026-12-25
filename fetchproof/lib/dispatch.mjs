// dispatch.mjs - asking the collector to run, from outside GitHub.
//
// This is the seam an AI agent or a desktop app uses. It does four things: start a run,
// learn which run it started, wait for it, and bring the artifact home. Nothing here
// judges research; the artifact validator does that, and this module hands off to it.
//
// THE TOKEN IS READ FROM THE ENVIRONMENT AND NEVER FROM AN ARGUMENT.
//
// A token on a command line is in the shell history, in `ps` output, in any CI log that
// echoes its own command, and in the crash report of anything that dumps argv. There is
// no flag for it and `tokenFromEnv` is the only way in, so there is no path where a caller
// can put one somewhere it will be recorded. Every error message here goes through
// `redact`, because the most common way a credential escapes is an exception that quoted
// the request that carried it.
//
// THE API VERSION IS PINNED, AND A MISSING RUN ID IS A NAMED FAILURE.
//
// Under `2022-11-28` - still GitHub's default - the dispatch endpoint returns `204 No
// Content` and the caller cannot learn which run it started. Under `2026-03-10` it returns
// `200` with `workflow_run_id`. This module pins the second and treats a 204 as a specific,
// explained error rather than as an empty success, because "the run started and I have no
// idea which one" is the failure a caller is least equipped to diagnose from a status code.

import fs from 'node:fs';
import path from 'node:path';
import { writeBytes, tempBase, removeTree, compareText, PATHS } from './core.mjs';
import { fetchFailure, keyIn } from './runtime.mjs';
import { openZip, ZipError, ZIP_LIMITS } from './artifact-zip.mjs';
import { validateArtifact, credentialsIn, MANIFEST_PATH } from './artifact-validator.mjs';
import { readVariable, unfilledReference } from './machine.mjs';
// The words for what remains after a PASS live with the package's states, so a command that never fetches
// (bin/artifact.mjs) can say them without importing this module, whose functions default to the network.
export { whatRemains, noteLines } from './artifact-state.mjs';

/** The version whose dispatch response carries the run id. Changing this is a decision. */
export const API_VERSION = '2026-03-10';

const GITHUB_API = 'https://api.github.com';

/** Environment names checked, in order. The first that is set wins; one that holds only the text of a reference is not (`tokenFromEnv`). */
export const TOKEN_VARS = Object.freeze(['FETCHPROOF_GITHUB_TOKEN', 'GITHUB_TOKEN']);

export class DispatchError extends Error {
  constructor(code, message, { status = null, remedy = null } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.remedy = remedy;
  }
}

/**
 * Replace anything token-shaped with a marker.
 *
 * Deliberately pattern-based rather than "remove the token we happen to hold": an error
 * can carry a DIFFERENT credential - one from a redirect, a proxy, a header echoed by the
 * server - and a redactor that only knows its own would pass that straight through.
 */
export function redact(text) {
  return String(text)
    .replace(/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, 'gh?_<redacted>')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, 'github_pat_<redacted>')
    .replace(/\bfc-[A-Za-z0-9]{16,}\b/g, 'fc-<redacted>')
    .replace(/(authorization|bearer|token)(["'\s:=]+)[A-Za-z0-9._~+/-]{12,}/gi, '$1$2<redacted>');
}

/**
 * The `queries` workflow input: search queries and pages to fetch, one per line.
 *
 * collect.yml reads a line that is an http(s) URL as a page to fetch and any other line as a
 * search (2026-09-27). Both travel in this one input because GitHub was then taken to allow a
 * workflow ten; it documents 25 (its workflow-syntax page, read 2026-12-23).
 * A URL that is not http(s), or does not parse, is refused here
 * instead of being dispatched: on the runner it would quietly become a search for its own
 * text. `value` is undefined when there is nothing to send, so a dispatch without either
 * looks exactly like one from before these options existed.
 */
function credentialHost(line) {
  try {
    const url = new URL(line);
    if (['http:', 'https:'].includes(url.protocol) && (url.username || url.password)) return `…@${url.host}`;
  } catch { /* judged by its spelling below */ }
  const spelled = /^https?:[\\/]*[^\\/?#\s]*@([^\\/?#\s]*)/i.exec(line);
  return spelled ? `…@${spelled[1]}` : '';
}

export function queriesInput({ queries = [], urls = [] } = {}) {
  const items = (list) => (Array.isArray(list) ? list : [list]).map((item) => String(item ?? ''));
  const searches = items(queries);
  const addresses = items(urls);
  // Check before trimming: even a leading/trailing newline changes the caller's item
  // shape. collect.yml splits this input into lines, and URL parsing discards newlines.
  if ([...searches, ...addresses].some((item) => /[\r\n]/.test(item))) {
    return { value: undefined, error: 'a query or URL must be one line' };
  }
  const clean = (list) => list.map((item) => item.trim()).filter(Boolean);
  const pages = clean(addresses);
  // A user name or password in a URL would become a workflow input anyone who can read the
  // collector repository sees, and a ledger line nobody may edit (#308). Every line is read,
  // searches too: collect.yml fetches any line that is an http(s) URL, whichever list it came
  // in. A line that only looks like one - `https://user:pass@host:99999/` does not parse - is
  // refused as well, since it would be published as a search. Named by host, never the secret.
  const credentialed = [...clean(searches), ...pages].map(credentialHost).filter(Boolean);
  if (credentialed.length) {
    return { value: undefined, error: `a URL carries credentials (${credentialed.join(', ')}) - a page behind a login is a KNOWN-UNKNOWN, not a fetch` };
  }
  const bad = pages.filter((page) => {
    if (!/^https?:\/\/./i.test(page)) return true;
    try { new URL(page); return false; } catch { return true; }
  });
  if (bad.length) return { value: undefined, error: `not an http(s) URL: ${bad.join(', ')}` };
  const lines = [...clean(searches), ...pages];
  return { value: lines.length ? lines.join('\n') : undefined, error: '' };
}

/**
 * Why a collection is not dispatched with these `inputs`, `[name, text]` each, as `{ error, remedy }`, or null: one holds text
 * of a key's shape, by the package's own judgment (`credentialsIn`). Each stands in a file of the run's project that a package
 * fails for such text - the topic in DISCOVERY.md, a query, an address and a domain to prefer in plan.json, the prior in
 * PRIOR.md, the reference in README-FIRST.md - so the run paid for its pages and then ended without a package (the review
 * from six points of view, 2026-12-24, F-19; ADR-0301). An input is named by its place, and an address by its host and path
 * too where those hold no such text, which is never quoted.
 *
 * And one holds a key this machine holds (`heldKeys`, which the caller reads), of whatever shape: SerpAPI's has none, and what a run is
 * given stands on its page (`keyIn`; ADR-0306).
 */
export function keyShapedInput(inputs, heldKeys = []) {
  const held = inputs.map(([name, text]) => [name, keyIn(text, heldKeys)]).filter(([, key]) => key);
  if (held.length) {
    return {
      error: `${held.map(([name, key]) => `${name} holds the value of ${key.name}, a key this machine holds`).join('; ')}: whoever can read the collector repository can read what its runs are given`,
      remedy: 'leave that text out',
    };
  }
  const shapes = (text) => credentialsIn([[`project/${PATHS.plan}`, text]]).map((found) => found.pattern).join(', ');
  const named = inputs.map(([name, text]) => [name, String(text ?? '')]).filter(([, text]) => shapes(text)).map(([name, text]) => {
    const at = /^\s*https?:[\\/]*(?:[^\\/?#]*@)?([^?#\s]*)/i.exec(text)?.[1] ?? '';
    return `${name}${at && !shapes(at) ? ` (${at})` : ''} holds text shaped like a key (${shapes(text)})`;
  });
  return named.length ? {
    error: `${named.join('; ')}: a run given it would pay for its pages and then end without a package, which may not hold such text`,
    remedy: 'leave that text out: a page needs an address without it',
  } : null;
}

/**
 * Why the variable's value is no token, or '': the text of a reference nothing filled in, or a value holding a character no
 * token holds. One pasted in two lines went into the request's header, which Node refuses by an error that quotes it, and
 * `redact`, which knows a token by its shape, left the second line in what the MCP server answered and collect-remote
 * printed, under "check connectivity, then retry" (the review from six points of view, 2026-12-24, F-58).
 */
function noToken(env, name) {
  return unfilledReference(env, name) || (/[^\x21-\x7e]/.test(readVariable(env, name))
    ? `${name} holds a line break, a space or another character no token holds: set it again, the token alone` : '');
}

/**
 * The token, from the environment only. Never an argument, never a file. A variable whose value is no token (`noToken`) is
 * passed over for the next, and `detail` says so.
 */
export function tokenFromEnv(env = process.env) {
  const passedOver = TOKEN_VARS.map((name) => noToken(env, name)).filter(Boolean).join('; ');
  const from = TOKEN_VARS.find((name) => readVariable(env, name) && !noToken(env, name)) ?? null;
  if (from) return { token: readVariable(env, from), from, detail: passedOver };
  return {
    token: null,
    from,
    detail: `no GitHub token in the environment${passedOver && ` (${passedOver})`}. Set one of: ${TOKEN_VARS.join(', ')}`,
  };
}

/** The way on from a 401, which does not say what is wrong with the token. */
const REFUSED = ' was refused - it is expired or mistyped; create a new one';
const TOKEN_REFUSED = `the token${REFUSED}`;

/**
 * A remedy with the variable a refused token was read from, and any passed over for it: `from` and `detail` are
 * `tokenFromEnv`'s. The requests below are given the token alone, so the callers that read it - collect-remote and the MCP
 * server's tools - put its name in. "Create a new one" named no variable, so with two set the good one could be replaced (the
 * phase-2 review of the docs, round 4, 2026-12-24, finding 6). Any other remedy is returned as it is.
 */
export function namingToken(remedy, { from, detail }) {
  return remedy?.replace(TOKEN_REFUSED, () => `the token in ${from}${REFUSED}${detail && ` (passed over: ${detail})`}`) ?? null;
}

function headers(token) {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': API_VERSION,
    Authorization: `Bearer ${token}`,
    'User-Agent': 'fetchproof',
  };
}

function splitRepository(repository) {
  const parts = String(repository ?? '').split('/');
  if (parts.length !== 2 || parts.some((part) => !part || /[^A-Za-z0-9._-]/.test(part) || part === '.' || part === '..')) {
    throw new DispatchError('REPOSITORY', `repository must be "owner/name", got ${JSON.stringify(String(repository))}`);
  }
  return parts;
}

/**
 * `promise`, or a rejection with `signal`'s reason once it aborts - whichever comes first.
 * Without a signal, the promise itself. The promise is not cancelled, only no longer waited
 * for: the signal also goes to `fetch`, which cancels a real request, and this covers a fetch
 * or a body that does not honour it (independent audit 2026-11-04, F06).
 */
function unlessAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

// ---------------------------------------------------------------- deadlines

// A setTimeout holds at most 2^31-1 ms, about 24.8 days: a longer delay fires after 1 ms, with
// a warning (AbortSignal.timeout does the same). A longer deadline re-arms its timer instead.
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * A signal that aborts `ms` from now, and `clear`, which stops its one timer - re-armed past what a
 * timer holds rather than fired at once (ADR-0201). The watch's deadline, and each request's outside
 * it (ADR-0223).
 */
function abortAfter(ms) {
  const controller = new AbortController();
  let timer;
  const arm = (left) => {
    timer = setTimeout(() => (left > MAX_TIMER_MS ? arm(left - MAX_TIMER_MS) : controller.abort()), Math.min(left, MAX_TIMER_MS));
  };
  arm(ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * A deadline as a message names it: in milliseconds under a second, else in seconds, as given. Whole
 * seconds rounded named a 250 ms deadline "after 0s" and one of 1500 ms "after 2s" (review of #442,
 * finding 5, the part it left).
 */
function duration(ms) {
  return ms < 1000 ? `${ms}ms` : `${ms / 1000}s`;
}

/**
 * Refuses a `timeoutMs` that is not a positive, finite number of milliseconds, before anything is
 * asked of GitHub. 0 or a negative number ended a watch before its first poll, with a
 * TimeoutNegativeWarning for the second, and NaN fired the timer after 1 ms with a TimeoutNaNWarning,
 * the watch's message saying "after NaNs" (review of #442, its check of F06's edge values). Only a
 * library caller can pass one - collect-remote parses `--timeout` as a whole number of seconds, at
 * least one - so it is refused at the library's boundary (ADR-0223).
 */
function checkTimeout(timeoutMs) {
  checkMs(timeoutMs, { name: 'timeoutMs', code: 'TIMEOUT_MS', remedy: 'pass the deadline in milliseconds, more than 0, or leave it out for the default' });
}

/**
 * A number of milliseconds a library caller passes, refused unless it is positive and finite - the
 * deadline above, and the watch's wait between polls (`INTERVAL_MS`). That wait was taken as given:
 * NaN, a negative number, 0, null or a string made each wait a 1 ms timer, the first two with a
 * warning, so the watch polled as fast as GitHub answered and spent the token's rate limit on one run
 * (found 2026-11-09, while the deadlines of ADR-0223 were written; ADR-0232).
 */
function checkMs(value, { name, code, remedy }) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return;
  const got = typeof value === 'number' || value === null ? String(value) : `a value of type ${typeof value}`;
  throw new DispatchError(code, `${name} must be a positive, finite number of milliseconds, got ${got}`, { remedy });
}

/**
 * How long each request outside the watch may take, its body included, unless its caller says
 * (ADR-0223): a minute for the dispatch, a read of a run (the MCP server's) and the artifact list,
 * whose answers are a few kilobytes of JSON; ten minutes for the download, which may hold up to
 * MAX_ARTIFACT_BYTES - 129 MiB, about 1.8 Mbit/s to arrive whole in time, where a corpus package is
 * usually tens of kilobytes. They passed no signal, so nothing bounded them but undici's own timeouts:
 * 300 s for the headers and 300 s between two pieces of a body, so a body that trickled in held
 * collect-remote, or the MCP server's tool call and every call queued behind it, for as long as it
 * trickled (independent audit 2026-11-04, F06, the residual ADR-0201 named; the review of #442, its
 * check of F06).
 */
export const REQUEST_TIMEOUT_MS = 60_000;
/**
 * How long a run is waited for unless the caller says: longer than collect.yml lets its two jobs take, 5 and 40 minutes, one
 * after the other (ADR-0301), which cli.test.mjs holds it to. A run that first waits for a runner may outlast it.
 */
export const WAIT_MS = 50 * 60_000;
export const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/**
 * The error for a body a deadline cut off. Its status came, and the watch or the request cut off names
 * it: rethrown as the bare abort, a 200 cut off while its JSON was read ended the watch with "had no
 * answer" (re-review of #442, 2026-11-06, a note of it). The watch's 403 named its status already.
 */
function bodyCutOff(response, what) {
  return new DispatchError('TIMEOUT', `${what}: HTTP ${response.status} came, but its body was cut off`, { status: response.status });
}

/**
 * `request(signal)` within its own deadline, `timeoutMs` (ADR-0223) - the requests outside the watch.
 * Cut off, it ends in TIMEOUT saying what had come: no answer, or a status whose body was still being
 * read; `remedy(status)` is its remedy, `status` null when none came. An answer that came stands as it
 * is, though the deadline passed while its body was read: a refusal is the refusal (a 403 whose body
 * was lost names both causes, as before). The timer is cleared however the request ends.
 */
async function withDeadline(timeoutMs, { what, remedy }, request) {
  const limit = abortAfter(timeoutMs);
  try {
    return await request(limit.signal);
  } catch (err) {
    if (!limit.signal.aborted || (err instanceof DispatchError && err.code !== 'TIMEOUT')) throw err;
    const status = err instanceof DispatchError ? err.status : null;
    throw new DispatchError('TIMEOUT', status
      ? `${what} answered HTTP ${status}, but its body was still being read when its deadline of ${duration(timeoutMs)} passed`
      : `${what} had no answer when its deadline of ${duration(timeoutMs)} passed`, { remedy: remedy(status) });
  } finally {
    limit.clear();
  }
}

// null for a body that could not be read: it said nothing, which is not saying "no rate limit".
async function readError(response, signal) {
  try { return redact((await unlessAborted(response.text(), signal)).slice(0, 400)); } catch { return null; }
}

/**
 * The error for a 403, which is a rate limit or a refusal: `refusal` when the response names no
 * limit. GitHub may name one only in the body - a secondary limit sends no rate-limit header - so
 * with the headers silent and the body unread (cut off at the watch's deadline, or lost), which of
 * the two it is is not known, and the remedy names both, the wait first. It named the token's
 * permission alone, to a token that had read the run one poll before (re-review of #442). `lead`
 * begins that message.
 */
async function forbiddenError(response, { lead, refusal, signal }) {
  const body = await readError(response, signal);
  const remaining = response.headers?.get?.('x-ratelimit-remaining');
  const retry = response.headers?.get?.('retry-after');
  if (remaining !== '0' && retry == null && !/rate[ -]?limit/i.test(body ?? '')) {
    if (body !== null) return refusal;
    return new DispatchError(refusal.code, `${lead}: HTTP 403, a rate limit or a refusal - its body, which says which, could not be read`, {
      status: 403,
      remedy: `wait at least one minute before retrying; if it is refused again, ${refusal.remedy}`,
    });
  }
  const waits = [];
  if (retry != null && /^\d+$/.test(retry)) waits.push(`wait at least ${retry} seconds (Retry-After) before retrying`);
  const reset = response.headers?.get?.('x-ratelimit-reset');
  if (reset != null && /^\d+$/.test(reset)) {
    const date = new Date(Number(reset) * 1000);
    if (!Number.isNaN(date.getTime())) waits.push(`do not retry before ${date.toISOString()} (x-ratelimit-reset: ${reset} UTC epoch seconds)`);
  }
  return new DispatchError('RATE_LIMITED', `GitHub rate limited the request${body ? `: ${body}` : ''}`, {
    status: response.status,
    remedy: waits.length ? waits.join('; ') : 'wait at least one minute before retrying; back off further if the rate limit continues',
  });
}

// ---------------------------------------------------------------- dispatch

/**
 * Where a run a dispatch may have started is found by hand, and by which number: the workflow's page
 * on GitHub - its address, when the API is GitHub's own - and the run's number, the one its own page's
 * address ends with. GitHub's dispatch answers `html_url` as .../actions/runs/<workflow_run_id>, and
 * that id is what a run is picked up by; "pick it up by its number" left which number to the reader
 * (found 2026-11-09, while a dispatch's lost answer was named; ADR-0243).
 */
function findTheRun({ api, owner, name, workflow }) {
  const page = api === GITHUB_API ? ` (https://github.com/${owner}/${name}/actions/workflows/${encodeURIComponent(workflow)})` : '';
  return `the workflow's page on GitHub${page} and pick it up by its number, the one its own page's address ends with`;
}

/** The remedy for a dispatch GitHub accepted whose answer naming the run was then lost (ADR-0223, ADR-0243). */
function startedRemedy(status, lost, where) {
  return `GitHub answered HTTP ${status}: it accepted the dispatch, and the run has started, but the answer naming it ${lost} - `
    + `find the run on ${where}; dispatching again starts, and pays for, a second run`;
}

/** The remedy for a dispatch that may have reached GitHub, or may not: `why` says why it is not known. */
function mayHaveStartedRemedy(why, where) {
  return `${why}: look for a new run on ${where}; dispatch again only if none started, since a second dispatch starts, and pays for, a second run`;
}

/**
 * `dispatchCollection(...)` -> `{ workflowRunId, runUrl, htmlUrl }`.
 *
 * Throws a `DispatchError` rather than returning a partial result: a caller that cannot
 * identify the run it started has nothing useful to carry on with.
 *
 * Within `timeoutMs` (ADR-0223). A dispatch cut off at its deadline is never called safe to
 * repeat: with no answer it may have reached GitHub, and with a 200 it did, and its run has
 * started - a second dispatch starts, and pays for, a second run (ADR-0201's reason for leaving
 * it without one). Nor is one whose 200 came and whose answer was then lost, or was not GitHub's
 * (ADR-0243): each remedy names the workflow's page and the number to pick the run up by.
 */
export async function dispatchCollection({
  repository,
  workflow = 'collect.yml',
  ref = 'main',
  inputs = {},
  token,
  fetch: doFetch = globalThis.fetch,
  api = GITHUB_API,
  timeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  const [owner, name] = splitRepository(repository);
  if (!token) throw new DispatchError('TOKEN', 'no token was supplied', { remedy: `set ${TOKEN_VARS[0]}` });
  checkTimeout(timeoutMs);

  const url = `${api}/repos/${owner}/${name}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`;
  const where = findTheRun({ api, owner, name, workflow });
  return withDeadline(timeoutMs, {
    what: `the dispatch of ${workflow} on ${repository}@${ref}`,
    remedy: (status) => (status
      ? startedRemedy(status, 'was cut off', where)
      : mayHaveStartedRemedy('the dispatch may have reached GitHub before it was cut off', where)),
  }, (signal) => dispatchOnce({ url, ref, inputs, token, doFetch, api, workflow, repository, where, signal }));
}

async function dispatchOnce({ url, ref, inputs, token, doFetch, api, workflow, repository, where, signal }) {
  // The CAUSE, not the bare `fetch failed` Node throws. Every other fetching seam in this
  // kit already does this (ADR-0047, `fetchFailure`): a dispatch that never left used to
  // read "could not reach https://api.github.com: fetch failed", which is the same sentence
  // a mistyped proxy, a DNS failure and a TLS-inspecting middlebox produce - and the caller
  // is an agent whose only next step is to guess. Reproduced 2026-09-30 on a host with no
  // egress to api.github.com, where the cause was "unable to verify the first certificate".
  // `callApi` says so, and rethrows a request cut off at the deadline as it is.
  const response = await callApi(doFetch, url, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    // BOTH belts. The pinned API version makes run details the default, and
    // `return_run_details` asks for them explicitly - the parameter GitHub added on
    // 2026-02-19 for callers still on 2022-11-28 (E-13 of the delivery corpus).
    //
    // Sending both is measured-safe, not assumed-safe. Four calls against this
    // repository on 2026-09-21, no parameter unless stated:
    //   2022-11-28, no param                    -> 204 No Content
    //   2026-03-10, no param                    -> 200 + workflow_run_id
    //   2022-11-28, return_run_details=true     -> 200 + workflow_run_id
    //   2026-03-10, return_run_details=true     -> 200 + workflow_run_id
    //
    // So a server that ignores or downgrades the pinned header still answers with a run
    // id, and NO_RUN_ID stops being reachable by version drift alone.
    body: JSON.stringify({ ref, inputs: stringifyInputs(inputs), return_run_details: true }),
    signal,
  }, { api, remedy: 'check connectivity, then retry - a dispatch that never left is safe to repeat' });

  if (response.status === 204) {
    // The one failure a caller cannot diagnose from a status code alone.
    throw new DispatchError('NO_RUN_ID',
      'the dispatch succeeded but returned 204 No Content, so the run it started cannot be identified',
      {
        status: 204,
        remedy: `the server ignored BOTH routes to a run id: the pinned `
          + `X-GitHub-Api-Version: ${API_VERSION} and the return_run_details parameter. `
          + 'That is a server old enough to predate 2026-02-19, or a proxy stripping one and '
          + 'rejecting the other. Polling /actions/runs and correlating by created_at is the '
          + 'last resort and races other dispatches.',
      });
  }
  if (response.status === 404) {
    throw new DispatchError('NOT_FOUND', `no workflow ${workflow} on ${repository}@${ref}, or the token cannot see it`, {
      status: 404,
      // 404 is what GitHub returns for "exists but you may not" as well as "does not
      // exist", so the remedy has to name both rather than guess which one happened.
      remedy: 'the workflow file must be on the DEFAULT branch, and the token needs Actions: read and write on this repository; '
        + 'in a fork, the workflows must first be enabled in its Actions tab',
    });
  }
  if (response.status === 403) {
    throw await forbiddenError(response, {
      lead: 'dispatch failed',
      refusal: new DispatchError('FORBIDDEN', 'the token may not dispatch this workflow', {
        status: 403,
        remedy: 'the fine-grained token needs repository permission "Actions" set to read and write',
      }),
      signal,
    });
  }
  if (!response.ok) {
    throw new DispatchError('HTTP', `dispatch failed: HTTP ${response.status}. ${(await readError(response, signal)) ?? ''}`, {
      status: response.status,
      remedy: response.status === 401 ? TOKEN_REFUSED : null,
    });
  }

  // A 200 is GitHub accepting the dispatch, unless something answered in its place, so no remedy below
  // says to retry: each said "retry", or "pin X-GitHub-Api-Version", which this module always does, and
  // a second dispatch starts, and pays for, a second run (named as not covered in ADR-0232; ADR-0243).
  const body = await readJsonBody(response, 'dispatch', signal, {
    // A page where GitHub's JSON was due - a proxy's, a maintenance page - may have answered after the
    // dispatch reached GitHub, or kept it from GitHub, and which of the two is not known here.
    notJson: mayHaveStartedRemedy('a JSON API answering with HTML is usually a proxy or a maintenance page, '
      + 'and one may answer in GitHub\'s place after the dispatch has reached it', where),
    // GitHub's answer came, and only the run's number was lost, with the connection: NO_RUN_ID, as a
    // 204's is, not NETWORK, which here means a dispatch that never left and is safe to repeat.
    cut: (cause) => new DispatchError('NO_RUN_ID', `the dispatch was answered HTTP ${response.status}, but the connection failed while `
      + `the answer naming its run was read (${cause}), so the run it started cannot be identified`, {
      status: response.status,
      remedy: startedRemedy(response.status, 'was lost with the connection', where),
    }),
  });
  const workflowRunId = body?.workflow_run_id;
  if (!Number.isInteger(workflowRunId)) {
    throw new DispatchError('NO_RUN_ID', `the dispatch returned HTTP ${response.status} with no workflow_run_id`, {
      status: response.status,
      // GitHub names the run in its answer to this request, the version pinned and return_run_details
      // asked for (above, measured 2026-09-21), so an answer without it is likely another's.
      remedy: mayHaveStartedRemedy(`GitHub names the run in its answer to a dispatch that pins X-GitHub-Api-Version: ${API_VERSION} `
        + 'and asks for return_run_details, as this one did, so this answer is likely a proxy\'s or a cache\'s, and the dispatch may have reached GitHub', where),
    });
  }
  return { workflowRunId, runUrl: body.run_url ?? null, htmlUrl: body.html_url ?? null };
}

/** Workflow inputs are strings on the wire; a caller passing a number should not 422. */
function stringifyInputs(inputs) {
  return Object.fromEntries(Object.entries(inputs)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, String(v)]));
}

// ---------------------------------------------------------------- waiting

/**
 * A 200's JSON, as a DispatchError rather than a raw error when it cannot be had.
 *
 * dispatchCollection, getRun and listArtifacts share this parser. A 200 with
 * an HTML body - a maintenance page, a TLS-inspecting proxy, an edge cache under load -
 * threw `SyntaxError: Unexpected token <` straight out, and collect-remote reported it only
 * as UNKNOWN, with no status and no remedy (found 2026-09-30, break-test). The parser's
 * first line is kept: it usually shows the doctype or the cache's own error text. `notJson`
 * is that BAD_BODY's remedy.
 *
 * A body whose connection fails before it ends - reset, closed by the other side - never reached
 * the parser, and is not called "not JSON": it is NETWORK, naming its status and the cause, as a
 * download's is (ADR-0232), or `cut(cause)`'s error where the caller gives one - the dispatch,
 * whose run has started. It was BAD_BODY "returned a body that is not JSON (terminated)" (named as
 * not covered in ADR-0232; ADR-0243).
 */
async function readJsonBody(response, what, signal, {
  notJson = 'a JSON API answering with HTML is usually a proxy or a maintenance page - retry, then check api.github.com',
  cut = null,
} = {}) {
  try {
    return await unlessAborted(response.json(), signal);
  } catch (err) {
    // A body cut off by the caller's deadline is not a body that is not JSON: TIMEOUT, carrying the
    // status that came, which the caller names (bodyCutOff).
    if (signal?.aborted) throw bodyCutOff(response, what);
    if (err instanceof SyntaxError) {
      throw new DispatchError('BAD_BODY', `${what}: HTTP ${response.status} returned a body that is not JSON (${String(err.message).split('\n')[0]})`, {
        status: response.status,
        remedy: notJson,
      });
    }
    const cause = redact(fetchFailure(err));
    if (cut) throw cut(cause);
    throw new DispatchError('NETWORK', `${what}: HTTP ${response.status} came, but the connection failed while its body was read (${cause})`, {
      status: response.status,
      remedy: 'check connectivity, then retry',
    });
  }
}

async function callApi(doFetch, url, init, { api = GITHUB_API, remedy = 'check connectivity, then retry' } = {}) {
  try {
    return await unlessAborted(doFetch(url, init), init.signal);
  } catch (err) {
    // Nor is a request cut off by it a network failure, which a watch would retry.
    if (init.signal?.aborted) throw err;
    throw new DispatchError('NETWORK', `could not reach ${api}: ${redact(fetchFailure(err))}`, { remedy });
  }
}

/**
 * `signal`, when given, cuts the request and the reading of its body short once it aborts.
 *
 * Its remedies name no flag: it is the MCP server's read of a run as well as the watch's poll, and
 * "retry with --run-id" reached the server's caller, who has no such flag and calls fetch_corpus with
 * the run's number (a residual of #442; ADR-0232). The watch adds collect-remote's way back.
 */
export async function getRun({ repository, runId, token, fetch: doFetch = globalThis.fetch, api = GITHUB_API, signal }) {
  const [owner, name] = splitRepository(repository);
  const response = await callApi(doFetch, `${api}/repos/${owner}/${name}/actions/runs/${runId}`,
    { headers: headers(token), ...(signal && { signal }) }, { api });
  if (!response.ok) {
    // A refusal names its own way out; the caller's generic "pick it up again" would send
    // somebody back to a run number that does not exist, with a token that cannot see it.
    // A 404 is either, and the run's page tells which, each with its way on: "check the number
    // the dispatch printed" gave none, and named a dispatch the MCP server's caller never saw
    // print (named as not covered in ADR-0232; ADR-0243).
    const page = api === GITHUB_API ? `the run's page, https://github.com/${owner}/${name}/actions/runs/${runId}`
      : `the run's page on GitHub, whose address ends /actions/runs/${runId}`;
    const remedy = response.status === 404
      ? `no run ${runId} on ${repository} that the token can see - open ${page}: if it shows a run, the token cannot see it, and needs `
        + `"Actions" set to read and write on ${repository}; if not, ${runId} is no run of ${repository}: pick up the run meant by the number its own page's address ends with`
      : response.status === 401 ? TOKEN_REFUSED
        : response.status === 403 ? 'the token may not read this repository\'s runs - it needs "Actions" set to read and write'
          : null;
    const refusal = new DispatchError('HTTP', `could not read run ${runId}: HTTP ${response.status}`, { status: response.status, remedy });
    throw response.status === 403 ? await forbiddenError(response, { lead: `could not read run ${runId}`, refusal, signal }) : refusal;
  }
  const run = await readJsonBody(response, `could not read run ${runId}`, signal);
  // A 200 whose JSON is not a run - not an object, or with no status that is text - is BAD_BODY, with
  // its status, as an artifact list with no list is (ADR-0232, decision 6). GitHub's run always
  // carries its status, and an answer without one - a proxy's or a cache's - was read as a run whose
  // status is "undefined": the MCP server said to call again shortly, for ever, and the watch waited
  // out its deadline on a run "still undefined", which it called still going; a `null` was a raw
  // TypeError to the MCP server (the phase-2 review of the remote route, 2026-11-10, F2; ADR-0243,
  // amended). The watch retries it, as it retries a body that is not JSON.
  //
  // Nor is a run one whose id is not the number asked: GitHub's run carries its own id, the number its
  // address ends with, and a gateway's JSON with a status of its own - `{"status": "error"}`, a health
  // check's `{"status": "ok"}` - was a run still going, at every call of the MCP server and until the
  // watch's deadline (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F2; ADR-0243,
  // amended 2026-11-13). Asked after the status, so an answer that lacks both is named as before.
  const problem = run === null || typeof run !== 'object' || Array.isArray(run) ? 'JSON that is not an object'
    : run.status === undefined || run.status === null ? 'JSON with no run status'
      : typeof run.status !== 'string' ? 'a run status that is not text'
        : run.id === undefined || run.id === null ? 'JSON with no run id'
          : typeof run.id !== 'number' ? 'a run id that is not a number'
            : run.id !== Number(runId) ? `run ${run.id}, not run ${runId}` : null;
  if (problem) {
    throw new DispatchError('BAD_BODY', `could not read run ${runId}: HTTP ${response.status} returned ${problem}`, {
      status: response.status,
      remedy: 'GitHub answers with the run and its status, so this answer is likely a proxy\'s or a cache\'s - retry, then check api.github.com',
    });
  }
  return run;
}

/**
 * Poll until the run finishes. Returns the final run object.
 *
 * `waiting` is a status, not a stall: it means a deployment protection rule is holding the
 * job, and a caller that treated it as failure would give up on a run that is fine. It is
 * reported through `onStatus` so an agent can say so rather than sitting mute.
 *
 * A failed poll that may pass on its own - no connection, a 429 or 5xx, a body that is not
 * JSON - is retried, up to MAX_POLL_RETRIES in a row, each reported through `onRetry`. A watch
 * lasts up to `WAIT_MS`, and every failed poll used to be fatal: one dropped connection ended
 * it with RUN_FAILED while the run went on unwatched (found 2026-10-01, break-test). A refusal
 * a retry cannot change - 401, 403, 404 - still ends it at once, but for the one 404 below, and no
 * retry outlasts the deadline.
 *
 * The deadline bounds the polls as well as the waits between them (ADR-0201). It used to be
 * checked only once a poll had answered, so a request that never answered - no headers, or a
 * body that never finished - held the watch past `--timeout` for as long as it hung, and a
 * completed run it released late was returned as if in time (independent audit 2026-11-04,
 * F06). Now one signal, aborted at the deadline, goes to each poll's fetch and cuts off what
 * is still unanswered then, ending the watch with TIMEOUT; a wait ends at the deadline at the
 * latest, and no poll starts after it. A failure being retried when it comes is reported as
 * itself, as before. A poll cut off while its body was read answered: its status is named, a
 * 200's as a 403's was (ADR-0223). `timeoutMs` is refused unless it is a positive, finite number
 * of milliseconds, before the first poll, and a deadline under a second is named in milliseconds.
 *
 * A 404 before any poll read a run its caller dispatched - `dispatched`, which collect-remote passes
 * unless it was given `--run-id` - is retried as those are: the number is the one GitHub's dispatch
 * answered with, not one typed, and GitHub may not show a run yet that it has just started. It ended
 * the watch at once with "check the number the dispatch printed" and no way back to a run that may be
 * fine, which left the command that dispatches, and pays for, another run as the next step (a
 * residual of #442; ADR-0232). A run picked up by a number someone typed still ends at once: there the
 * number is what is in doubt. `intervalMs` is refused as `timeoutMs` is, and no wait asks a timer for
 * more than one holds. The remedies are collect-remote's words, `--run-id` and `--timeout` its flags:
 * it is the one caller of the watch (ADR-0232).
 */
export const MAX_POLL_RETRIES = 5;

function transientPoll(err) {
  if (!(err instanceof DispatchError)) return false;
  if (err.code === 'NETWORK' || err.code === 'BAD_BODY') return true;
  return err.code === 'HTTP' && (err.status === 429 || err.status >= 500);
}

export async function waitForRun({
  repository, runId, token,
  fetch: doFetch = globalThis.fetch,
  api = GITHUB_API,
  intervalMs = 10_000,
  timeoutMs = WAIT_MS,
  dispatched = false,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  onStatus = () => {},
  onRetry = () => {},
} = {}) {
  checkTimeout(timeoutMs);
  checkMs(intervalMs, {
    name: 'intervalMs', code: 'INTERVAL_MS',
    remedy: 'pass the wait between polls in milliseconds, more than 0, or leave it out for the default of ten seconds',
  });
  const deadline = now() + timeoutMs;
  const watch = abortAfter(timeoutMs);
  let last = null;
  let seen = null;
  let failed = null;
  let failures = 0;
  const after = duration(timeoutMs);
  // Not a failure of the run: the caller stopped watching, and the run keeps going. `first`
  // is a remedy that comes before the watch's own: the cut-off poll's, when it had one.
  const timedOut = (message, first = null) => new DispatchError('TIMEOUT', message, {
    remedy: `${first ? `${first}; ` : ''}the run ${seen ? 'is still going' : 'is not known to have failed'}; check ${seen?.html_url ?? `run ${runId}`}, or pick it up again with --run-id ${runId} (and a longer --timeout)`,
  });
  // An error that ends the watch ends only the watch: the run goes on, and the command that was run
  // dispatches another. So a remedy of the error's own - wait out a limit, a new token, a permission,
  // a proxy, any of which may say to retry - is followed by the way back to this run, unless it names
  // it already or the run's number is what is in doubt (a 404 before any poll read the run); one
  // with none is left to the caller. A 403 ended the watch with "wait ... before retrying" and no run
  // number (re-review of #442's follow-up, 2026-11-06). A 404 after a poll read the run is about a
  // number that is right - the token lost sight of the run, or it was deleted - and "check the
  // number" with no way back sent the operator to the command that dispatches another (second pass).
  // Nor is a run's number in doubt before any poll read it when its caller dispatched it: GitHub's
  // dispatch answered with it (a residual of #442; ADR-0232).
  const wayBack = (err) => {
    if (!(err instanceof DispatchError) || !err.remedy || err.remedy.includes('--run-id')) return err;
    if (err.status === 404 && !seen && !dispatched) return err;
    const own = err.status !== 404 ? err.remedy
      : seen ? `run ${runId} was read at an earlier poll, so its number is right: the token may have lost access to ${repository}, or the run was deleted - check ${seen.html_url ?? `run ${runId}`}`
        : `run ${runId} is the number GitHub's dispatch answered with, not one typed, but no poll could read it: GitHub may not show the run yet, `
          + `or the token cannot see ${repository}'s runs - look for it on the workflow's page on GitHub`;
    return new DispatchError(err.code, err.message, {
      status: err.status,
      remedy: `${own}; the run may be fine - pick it up again with --run-id ${runId} rather than dispatching another`,
    });
  };
  // A 404 before any poll read a run its caller dispatched may pass on its own, as a 5xx may.
  const notShownYet = (err) => dispatched && !seen && err instanceof DispatchError && err.code === 'HTTP' && err.status === 404;
  try {
    for (;;) {
      if (watch.signal.aborted || now() >= deadline) {
        throw failed ? wayBack(failed) : timedOut(seen ? `run ${runId} was still ${seen.status} after ${after}` : `run ${runId} was not read within ${after}`);
      }
      let run;
      try {
        run = await getRun({ repository, runId, token, fetch: doFetch, api, signal: watch.signal });
      } catch (err) {
        if (watch.signal.aborted) {
          const before = seen ? `; it was ${seen.status} at the poll before` : '';
          // A refusal whose status came in time is an answer, though its body was cut off: a 403
          // is read for a rate limit first, and with its body unread names both causes. Its own
          // remedy comes first - "a longer --timeout" alone sent a token without "Actions" back to
          // the same refusal (review of #442). So is a 200 cut off while its JSON was read, which
          // has no remedy of its own: it was said to have had no answer (re-review of #442, a note).
          if (err instanceof DispatchError && err.status) {
            throw timedOut(`the status poll for run ${runId} answered HTTP ${err.status}, but its body was still being read when the watch ended after ${after}${before}`, err.remedy);
          }
          throw timedOut(`the status poll for run ${runId} had no answer when the watch ended after ${after}${before}`);
        }
        failures += 1;
        if (!(transientPoll(err) || notShownYet(err)) || failures > MAX_POLL_RETRIES || now() >= deadline) throw wayBack(err);
        failed = err;
        onRetry(err, failures);
      }
      if (run) {
        failures = 0;
        failed = null;
        seen = run;
        if (run.status !== last) { last = run.status; onStatus(run); }
        // An answer in hand is taken: a poll the deadline did not cut off answered in time.
        if (run.status === 'completed') return run;
      }
      // A timer holds at most MAX_TIMER_MS: asked for more, it fires after 1 ms, so a long interval
      // beside a longer deadline polled as fast as GitHub answered (ADR-0232).
      if (now() < deadline) await sleep(Math.min(intervalMs, deadline - now(), MAX_TIMER_MS));
    }
  } finally {
    watch.clear();
  }
}

// ---------------------------------------------------------------- the artifact

/**
 * Within `timeoutMs`, a minute unless the caller says (ADR-0223). Its remedies name no flag, as
 * getRun's do: it is the MCP server's as well as collect-remote's (ADR-0232).
 *
 * A 200 whose JSON holds no `artifacts` array is BAD_BODY, with its status. GitHub's answer always
 * holds the list, and one without it - a proxy's or a cache's - was read as an empty list, so the run
 * was said to have no package, with "re-collect" as the remedy and no way back to a run that has one;
 * a `null` body or a list that is not an array threw a raw TypeError (the fresh-eyes review of #441 and
 * #442, C5-F3).
 *
 * So is a list holding an entry that is not an artifact as GitHub sends one - an object with a string
 * `name` and a whole-number `id`, which every entry of GitHub's list has: an entry with no string name
 * threw a raw TypeError where `fetchCorpus` matched the name, which collect-remote reported as UNKNOWN
 * with a way back that met the same list, and the MCP server as an error with no code or remedy; an
 * id that is not a whole number went into the download's URL (named as not covered in ADR-0232;
 * ADR-0243).
 */
export async function listArtifacts({ repository, runId, token, fetch: doFetch = globalThis.fetch, api = GITHUB_API, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const [owner, name] = splitRepository(repository);
  checkTimeout(timeoutMs);
  return withDeadline(timeoutMs, {
    what: `the artifact list of run ${runId}`,
    remedy: () => `nothing was downloaded, and the run is not affected: check the connection or the proxy to ${api}, then try again`,
  }, async (signal) => {
    const response = await callApi(doFetch, `${api}/repos/${owner}/${name}/actions/runs/${runId}/artifacts`,
      { headers: headers(token), signal }, { api });
    if (!response.ok) {
      throw new DispatchError('HTTP', `could not list artifacts for run ${runId}: HTTP ${response.status}`, {
        status: response.status, remedy: response.status === 401 ? TOKEN_REFUSED : null,
      });
    }
    const body = await readJsonBody(response, `could not list artifacts for run ${runId}`, signal);
    const notGitHubs = (problem) => new DispatchError('BAD_BODY', `could not list artifacts for run ${runId}: HTTP ${response.status} returned ${problem}`, {
      status: response.status,
      remedy: 'GitHub answers with the list, so this answer is likely a proxy\'s or a cache\'s - retry, then check api.github.com',
    });
    if (!Array.isArray(body?.artifacts)) throw notGitHubs('JSON with no list of artifacts');
    body.artifacts.forEach((entry, index) => {
      const problem = entry === null || typeof entry !== 'object' || Array.isArray(entry) ? 'is not an object'
        : typeof entry.name !== 'string' ? (entry.name == null ? 'has no name' : 'has a name that is not text')
          : !Number.isSafeInteger(entry.id) || entry.id < 1 ? 'has no whole-number id' : null;
      if (problem) throw notGitHubs(`a list of artifacts whose entry ${index + 1} ${problem}`);
    });
    return body.artifacts;
  });
}

/**
 * The most bytes a download may hold: the one package GitHub's wrapper carries, which the
 * package reader refuses past its per-entry ceiling anyway, plus room for the wrapper's own
 * headers. Every other remote body the kit reads is bounded before it is held (ADR-0082,
 * artifact-zip.mjs); this one comes from a repository the operator may not control (#329).
 */
export const MAX_ARTIFACT_BYTES = ZIP_LIMITS.maxEntryBytes + 1024 * 1024;

/**
 * The body, refused when Content-Length declares it over the bound - before a byte is read -
 * or when a body that declared nothing (chunked) grows past it, mid-stream. `response.body` is
 * a stream on every real fetch; one without it (an empty body, a test double) is read whole
 * and judged after. Either is read within `signal`'s deadline: a real fetch's body ends when it
 * aborts, and one that does not is no longer waited for (ADR-0223).
 *
 * A body whose connection fails before it ends - reset, closed by the other side - is NETWORK, naming
 * its status and the cause: it came out as fetch's raw TypeError ("terminated"), which collect-remote
 * reported as UNKNOWN and the MCP server as an error with no code or remedy (found 2026-11-09, while
 * the deadlines of ADR-0223 were written; ADR-0232). Nothing was written, and another download is the
 * way: collect-remote adds its way back to the run (`downloadRemedy`).
 */
async function boundedDownload(response, artifactId, signal) {
  const tooLarge = (size) => new DispatchError('TOO_LARGE', `artifact ${artifactId} is ${size} bytes, over the ${MAX_ARTIFACT_BYTES}-byte limit for a corpus package - not read`, {
    remedy: 'nothing was written. A package that large cannot be validated either - re-collect with fewer pages',
  });
  const declared = Number(response.headers?.get?.('content-length'));
  if (declared > MAX_ARTIFACT_BYTES) {
    await response.body?.cancel?.().catch(() => {});
    throw tooLarge(declared);
  }
  const read = async () => {
    if (!response.body) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_ARTIFACT_BYTES) throw tooLarge(bytes.length);
      return bytes;
    }
    const chunks = [];
    let size = 0;
    // Throwing out of the loop cancels the stream, so the rest of an oversized body is never fetched.
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_ARTIFACT_BYTES) throw tooLarge(`more than ${MAX_ARTIFACT_BYTES}`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  };
  try {
    return await unlessAborted(read(), signal);
  } catch (err) {
    if (err instanceof DispatchError) throw err;
    if (signal?.aborted) throw bodyCutOff(response, `could not download artifact ${artifactId}`);
    throw new DispatchError('NETWORK',
      `could not download artifact ${artifactId}: HTTP ${response.status} came, but the connection failed while its body was read (${redact(fetchFailure(err))})`, {
        status: response.status,
        remedy: 'nothing was written, and the artifact is not affected: check the connection or the proxy, then download it again',
      });
  }
}

/** Within `timeoutMs`, ten minutes unless the caller says (ADR-0223). */
export async function downloadArtifact({ repository, artifactId, token, fetch: doFetch = globalThis.fetch, api = GITHUB_API, timeoutMs = DOWNLOAD_TIMEOUT_MS }) {
  const [owner, name] = splitRepository(repository);
  checkTimeout(timeoutMs);
  return withDeadline(timeoutMs, {
    what: `the download of artifact ${artifactId}`,
    remedy: () => 'nothing was written, and the artifact is not affected: check the connection or the proxy, then download it again',
  }, async (signal) => {
    const response = await callApi(doFetch, `${api}/repos/${owner}/${name}/actions/artifacts/${artifactId}/zip`, {
      headers: headers(token), redirect: 'follow', signal,
    }, { api });
    if (response.status === 410) {
      throw new DispatchError('EXPIRED', `artifact ${artifactId} has expired`, {
        status: 410,
        // Worth saying plainly: an artifact is transport, not storage (ADR-0032).
        remedy: 'workflow artifacts are deleted after their retention period and with their run; re-collect, or keep the corpus somewhere that persists',
      });
    }
    if (!response.ok) {
      throw new DispatchError('HTTP', `could not download artifact ${artifactId}: HTTP ${response.status}`, {
        // GitHub redirects a download to its storage, which is not sent the token: a 401 after a redirect may not be the token's.
        status: response.status, remedy: response.status === 401 && !response.redirected ? TOKEN_REFUSED : null,
      });
    }
    return boundedDownload(response, artifactId, signal);
  });
}

/**
 * GitHub wraps every uploaded artifact in a ZIP of its own, so downloading ours yields a
 * ZIP containing a ZIP. Unwrapped here rather than in the validator, which should judge
 * one format and not guess how many layers of packaging a transport added.
 *
 * The wrapper is the download's only `.zip`, AT THE ROOT, beside no manifest.json (#329). A
 * package that carries an audit bundle (`audit --zip`) also holds exactly one `.zip`, three
 * folders down beside its manifest - and taking that for the wrapper wrote the bundle as the
 * corpus.
 *
 * A download that does not open as a ZIP at all is handed on as it came too, with why, `unreadable`
 * naming no entry: GitHub sends an artifact as a ZIP, so such bytes - a proxy's or a captive portal's
 * page answering in its place - are a download to repeat. The validator's own words for them were to
 * download the artifact again "or regenerate it", and regenerating is a paid re-collection (the
 * fresh-eyes review of #441 and #442, C5-F3).
 */
export function unwrapArtifact(bytes) {
  let zip;
  try { zip = openZip(bytes); } catch (err) {
    return { bytes, unwrapped: false, unreadable: { entry: null, code: err instanceof ZipError ? err.code : 'ZIP-READ', message: err.message } };
  }
  if (zip.problems.length) return { bytes, unwrapped: false };
  if (zip.has(MANIFEST_PATH)) return { bytes, unwrapped: false };
  const inner = zip.names.filter((n) => n.endsWith('.zip'));
  if (inner.length !== 1 || inner[0].includes('/')) return { bytes, unwrapped: false };
  // An inner package that cannot be read is handed on as it came, as a wrapper that cannot be
  // opened is - a ZIP-READ thrown from here went past the validator (found 2026-10-01,
  // break-test) - and with the reason it did not read, `unreadable`. The validator, given the
  // wrapper, can only say that it holds no manifest (review of #442, 2026-11-06).
  try {
    return { bytes: zip.read(inner[0]), unwrapped: true, name: inner[0] };
  } catch (err) {
    return { bytes, unwrapped: false, unreadable: { entry: inner[0], code: err instanceof ZipError ? err.code : 'ZIP-READ', message: err.message } };
  }
}

// ---------------------------------------------------------------- bringing it home

/**
 * The four fields a caller decides on: is it done, did it work, and where to look. The MCP
 * server's one read of a run, outside any watch: within `timeoutMs`, a minute unless the caller
 * says (ADR-0223).
 */
export async function getRunSummary({ repository, runId, token, fetch: doFetch = globalThis.fetch, api = GITHUB_API, timeoutMs = REQUEST_TIMEOUT_MS }) {
  checkTimeout(timeoutMs);
  const run = await withDeadline(timeoutMs, {
    what: `the read of run ${runId}`,
    remedy: () => `the run is not affected: check the connection or the proxy to ${api}, then read it again`,
  }, (signal) => getRun({ repository, runId, token, fetch: doFetch, api, signal }));
  return { status: run.status, conclusion: run.conclusion ?? null, htmlUrl: run.html_url ?? null, runId };
}

/**
 * `usableOutDir(dir)` -> its absolute path, created if absent, or a named `OUT_DIR` failure.
 *
 * Exported because every caller that downloads should check it before it spends
 * anything: `collect-remote` before it dispatches a paid run, the MCP server before it
 * reads the run, and `fetchCorpus` before it downloads.
 *
 * `{ create: false }` leaves no folder behind (#295): it is created, checked, and what this
 * call created is removed again. The early callers check that way, because a folder they
 * created stayed behind, empty, when the run was then refused for a missing token or an
 * unreadable run; `fetchCorpus` creates it once the run has a package to fetch. Creating is
 * the check: looking only at the nearest folder that exists passed a name no folder can
 * have - a component past 255 characters, a `"` or `|` on Windows - and that was found
 * after the paid run and the wait (review of #295, 2026-10-18).
 */
export function usableOutDir(dir, { create = true } = {}) {
  let absolute;
  try {
    absolute = path.resolve(dir);
    const first = fs.mkdirSync(absolute, { recursive: true });
    try { fs.accessSync(absolute, fs.constants.W_OK); } finally {
      if (!create && first) removeTree(first);
    }
  } catch (err) {
    throw new DispatchError('OUT_DIR', `${dir} is not a folder this process can write (${err.code ?? err.message})`, {
      remedy: 'pass an existing writable folder, or omit it for the default',
    });
  }
  return absolute;
}

// The errors that are the artifact's own: another download from the same run meets them again (no
// corpus artifact or several, a name that is not a file name, too large, expired), and
// re-collecting is their way.
const ARTIFACT_OWN = new Set(['NO_ARTIFACT', 'ARTIFACT_NAME', 'TOO_LARGE', 'EXPIRED']);

/**
 * `downloadRemedy(err, wayBack)` -> the remedy `collect-remote` prints for an error that ended the
 * download from a run that finished well: the error's own, then `wayBack` - how to pick the run up
 * again - unless the error is the artifact's own or its remedy names `--run-id` already; `wayBack`
 * alone for an error with none. A remedy of its own - "retry" after a proxy's HTML page or a
 * dropped download, a folder to fix - read as running `collect-remote` again, which dispatches and
 * pays for another run (re-review of #442, second pass, 2026-11-06). The watch's errors carry
 * their way back from `waitForRun`; the MCP server's caller holds the run's number already.
 */
export function downloadRemedy(err, wayBack) {
  if (!err?.remedy) return wayBack;
  return ARTIFACT_OWN.has(err.code) || err.remedy.includes('--run-id') ? err.remedy : `${err.remedy}; ${wayBack}`;
}


/**
 * What collect-remote and the MCP server say of a run that did not succeed, and of a package that claims an approval
 * (the review from six points of view, 2026-12-24, F-59 and F-56; ADR-0301). The collector never makes an approved
 * package, and neither said that one on this route came from elsewhere.
 */
export const PARTIAL_KEPT = 'If it had collected pages, the run\'s page offers them for some days as an artifact named fetchproof-partial-<id>: files, not a package.';
export const NOT_THE_COLLECTORS = 'The collector never makes an approved package: it collects, and the review comes after. So another workflow, or somebody, put this one on the run: see which on its page before you build from it.';

/**
 * What to say of a saved package beside its path, or '': `already` when that very package was there, `left` when another
 * file has the artifact's name and was not replaced (`fetchCorpus`).
 */
export function savedNote({ already = false, left = null }) {
  if (already) return 'it was there already, byte for byte';
  return left ? `${left} is there already and is not this package, so it was left as it is` : '';
}

/**
 * Whether GitHub knows `names`, two, as one repository, by the number it gives each: it answers a renamed or moved
 * repository's former name with the repository itself, by a redirect.
 */
async function sameRepository(names, { token, fetch: doFetch, api }) {
  const ids = await withDeadline(REQUEST_TIMEOUT_MS, {
    what: `the read of ${names.join(' and ')}`, remedy: () => null,
  }, (signal) => Promise.all(names.map(async (name) => {
    const [owner, repo] = splitRepository(name);
    const response = await callApi(doFetch, `${api}/repos/${owner}/${repo}`, { headers: headers(token), redirect: 'follow', signal }, { api });
    if (response.status === 404) return null;
    if (!response.ok) throw new DispatchError('HTTP', `HTTP ${response.status}`, { status: response.status });
    return (await readJsonBody(response, `could not read ${name}`, signal))?.id ?? null;
  })));
  return ids[0] !== null && ids[0] === ids[1];
}

/**
 * `validation`, of the package that run `runId` of `repository` held, failed where the package names another run or
 * another repository as its source (the review from six points of view, 2026-12-24, F-56; ADR-0301). The validator cannot
 * ask it, holding the package alone, and its caller did not: a package made elsewhere came home PASS, and both callers
 * wrote the run asked for over the package's own, the one field a reader is told to compare.
 *
 * Names GitHub holds for one repository are not two: letter case, and a former name, which is asked of GitHub
 * (`sameRepository`) only where the names differ. Where it cannot be asked the package is not failed, and a warning says
 * so. A re-run's attempt is not compared: it is the same run.
 */
async function fromThisRun(validation, { repository, runId, token, fetch: doFetch, api }) {
  const { repository: named, workflowRunId: run } = validation;
  if (named === null || run === null) return validation;   // a manifest that does not hold, which the validation says
  if (run === runId) {
    if (named.toLowerCase() === String(repository).toLowerCase()) return validation;
    try {
      if (await sameRepository([named, repository], { token, fetch: doFetch, api })) return validation;
    } catch (err) {
      if (err.code !== 'REPOSITORY') {
        return { ...validation, warnings: [...validation.warnings, { code: 'SOURCE-NOT-COMPARED', path: MANIFEST_PATH, remedy: null,
          message: `the package names ${named} as its repository, and GitHub could not be asked whether that is a former name of ${repository} (${err.message})` }] };
      }
    }
  }
  return {
    ...validation,
    status: validation.status === 'BLOCKED' ? 'BLOCKED' : 'FAIL',
    buildAuthorized: false,
    errors: [...validation.errors, { code: 'SOURCE-MISMATCH', path: MANIFEST_PATH,
      message: `the package names run ${run} of ${named} as its source, and it was fetched from run ${runId} of ${repository}`,
      remedy: 'do not use it: the collector names its own run in the package it uploads. See on the run\'s page what uploaded this one' }],
  };
}

/**
 * The most bytes a file name may hold, counted as UTF-8: ext4, the usual Linux filesystem, holds
 * 255, and a name within them is within the 255 UTF-16 units NTFS holds too, since no character
 * takes fewer UTF-8 bytes than UTF-16 units. Judged the same on every host, as the separators are
 * (ADR-0232).
 */
const MAX_FILE_NAME_BYTES = 255;

/**
 * `fetchCorpus(...)` -> `{ file, validation, artifact, already, left }`.
 *
 * Download, unwrap GitHub's outer ZIP, write it down, and judge it with the validator a
 * human would run, and by the run it was asked of (`fromThisRun`). ONE implementation, called by both `bin/collect-remote.mjs` and the
 * MCP server - the approved brief is explicit that a second copy of this is how the
 * vendor package name came to be wrong in two workflows at once. The list and the download
 * each end within their own deadline (ADR-0223).
 *
 * `downloadAgain` is its caller's words for downloading this run's artifact again, which the
 * problems it adds to a validation carry - a package inside the wrapper that does not read, a
 * download that is not a ZIP. They named `--run-id`, collect-remote's flag, which the MCP server
 * printed to a caller who has none and calls fetch_corpus again with the run's number (a residual
 * of #442; ADR-0232). Its errors name no flag: collect-remote adds its way back to them.
 */
export async function fetchCorpus({
  repository, runId, token, outDir = null,
  fetch: doFetch = globalThis.fetch, api = GITHUB_API,
  expectedClientRef = null,
  heldKeys = [],
  downloadAgain = `download it again from run ${runId}`,
} = {}) {
  // The folder is checked first: the download is the slow, rate-limited part, and an
  // unusable folder found after it would waste it and surface as a raw ENOTDIR. It is
  // created only once there is one package to write into it (#295): created before the
  // listing, it stayed behind, empty, for a run whose artifact had expired.
  const folder = (check) => {
    try {
      if (check) return usableOutDir(outDir ?? tempBase(), { create: false });
      return outDir == null
        ? fs.mkdtempSync(path.join(usableOutDir(tempBase()), 'fetchproof-corpus-'))
        : usableOutDir(outDir);
    } catch (err) {
      if (err instanceof DispatchError) throw err;
      throw new DispatchError('OUT_DIR', `could not create a private download folder (${err.code ?? err.message})`, {
        remedy: 'pass an existing writable folder, or repair the system temp directory',
      });
    }
  };
  folder(true);

  const artifacts = await listArtifacts({ repository, runId, token, fetch: doFetch, api });
  // GitHub lists the artifacts of every attempt, so a run that was run again after it had uploaded holds two of one name:
  // the newest is its last attempt's (the review from six points of view, 2026-12-24, F-118).
  const wanted = artifacts.filter((a) => !a.expired && a.name.startsWith('fetchproof-corpus-v1-'))
    .sort((a, b) => compareText(b.created_at, a.created_at) || b.id - a.id);
  const names = new Set(wanted.map((a) => a.name)).size;
  if (names !== 1) {
    throw new DispatchError('NO_ARTIFACT', `expected one corpus artifact on run ${runId}, found ${names}`, {
      remedy: names === 0
        // Told apart, because the two have different fixes: one is a broken run, the
        // other is a run whose artifact has aged out.
        ? 'the run produced no package, or its artifact has expired; check the upload step, or re-collect'
        : 'more than one corpus artifact on one run is not a shape this format defines',
    });
  }
  const dir = folder(false);
  const bytes = await downloadArtifact({ repository, artifactId: wanted[0].id, token, fetch: doFetch, api });
  const { bytes: pkg, unreadable } = unwrapArtifact(bytes);

  // A name from the API is data, never a path (found 2026-10-01, break-test): joined as it
  // came, `fetchproof-corpus-v1-/../../../pwned` wrote the package outside --out. An artifact
  // name that is not a plain file name is refused, both separators and ':' everywhere - a name
  // is judged the same on every host. It is the one name the package is saved under: the entry
  // in GitHub's wrapper named the file before, whatever it was called, so an artifact could
  // replace any `.zip` in the folder, and an MCP client names the folder (the review from six
  // points of view, 2026-12-24, F-57).
  const { name } = wanted[0];
  const ownName = { remedy: 'nothing was written. The corpus artifact must be named fetchproof-corpus-v1-<id> - check what uploaded it' };
  if (/[\\/:\x00-\x1f]/.test(name)) {
    throw new DispatchError('ARTIFACT_NAME', `the artifact's name is not a plain file name: ${JSON.stringify(name)}`, ownName);
  }
  // Nor is a file that is there ever replaced: the same bytes are this package, brought home before,
  // and any other file keeps its name while the package takes the next, `-2` and on.
  let file;
  let already = false;
  for (let n = 1; ; n += 1) {
    const fileName = `${name}${n === 1 ? '' : `-${n}`}.zip`;
    // Nor is a name longer than a file name may be (a residual of #442; ADR-0232): its write failed,
    // as UNKNOWN on Windows and as OUT_DIR "could not inspect" on Linux, and both pointed back to the
    // run, whose next download meets the same name. The artifact's own error: no way back is offered.
    const length = Buffer.byteLength(fileName, 'utf8');
    if (length > MAX_FILE_NAME_BYTES) {
      throw new DispatchError('ARTIFACT_NAME',
        `the artifact's name is too long to be a file name: ${length} bytes as UTF-8, where a file name holds at most ${MAX_FILE_NAME_BYTES}; `
          + `it begins ${JSON.stringify([...fileName].slice(0, 40).join(''))}`, ownName);
    }
    file = path.join(dir, fileName);
    let target;
    try { target = fs.lstatSync(file); }
    catch (err) {
      if (err.code !== 'ENOENT') throw new DispatchError('OUT_DIR', `could not inspect ${file} (${err.code ?? err.message})`, {
        remedy: 'choose a writable output folder without a symbolic link at the package name',
      });
    }
    if (target?.isSymbolicLink()) throw new DispatchError('OUT_DIR', `${file} is a symbolic link; the package write must not be redirected`, {
      remedy: 'remove the link or choose another writable output folder',
    });
    already = target?.isFile() === true && target.size === pkg.length && fs.readFileSync(file).equals(pkg);
    if (already || !target?.isFile()) break;
  }
  const left = path.basename(file) === `${name}.zip` ? null : `${name}.zip`;
  // Whole or not at all (ADR-0079), as writeArtifact is (Arena break test 10, 2026-09-28).
  if (!already) writeBytes(file, pkg);

  const validation = await fromThisRun(validateArtifact({ file, expectedClientRef, heldKeys }), { repository, runId, token, fetch: doFetch, api });
  const saved = { file, artifact: wanted[0], already, left };
  if (!unreadable) return { ...saved, validation };
  // The wrapper is judged, and FAILs, but for the wrong reason: "manifest.json is not in the
  // package", whose remedy is to regenerate a package the damage may not be in. Why the package
  // inside did not read is the finding, and a download is the cheap thing to repeat (review of
  // #442, 2026-11-06). So for a download that is not a ZIP, whose own problem the validator gave
  // with "or regenerate it" (the fresh-eyes review of #441 and #442, C5-F3): it replaces that one.
  const notZip = unreadable.entry === null;
  const problem = notZip ? {
    code: unreadable.code,
    message: `the download does not read as a ZIP, and GitHub sends an artifact as one (${unreadable.message})`,
    path: null,
    remedy: `${downloadAgain}; if it comes back the same, check the connection or the proxy - one answering in GitHub's place, `
      + 'or a captive page, sends a page instead - and re-collect only if a download over another network fails the same way',
  } : {
    code: unreadable.code,
    message: `the package inside GitHub's wrapper does not read: ${unreadable.message}`,
    path: unreadable.entry,
    remedy: `${downloadAgain}; if it fails the same way, the stored artifact is damaged - re-collect`,
  };
  const replaced = (e) => (notZip ? e.code === unreadable.code && e.message === unreadable.message : e.code === 'MANIFEST-MISSING');
  return { ...saved, validation: { ...validation, errors: [problem, ...validation.errors.filter((e) => !replaced(e))] } };
}
