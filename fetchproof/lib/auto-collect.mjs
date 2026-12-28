// auto-collect.mjs - the collector listening for builder requests (ADR-0148).
//
// One cycle: pull, read `research/requests/`, and for each request without a result either
// refuse it (with the reasons, written beside it) or collect it - the SAME research.mjs an
// operator runs, then preflight - and commit the corpus with its ledger and push. The builder
// pulls and reads the result.
//
// What it never does, because the kit's rules say so:
//   - collect on a machine that may not (collectionPolicy, ADR-0010) - it refuses to start;
//   - pass --fallback. When the credits run out the run stops (ADR-0129), auto-collect pauses,
//     and the operator decides; nothing is retried until he resumes;
//   - spend past the day's pages or paid searches, or the per-request cap;
//   - commit over somebody's unfinished work: research/ must be clean before a run, because
//     the commit takes everything under it;
//   - push or move a commit that is not its own delivery, or stash anybody's work;
//   - write a new topic over an existing project (ADR-0056): a topic request gets a new
//     folder under the one the operator approved, and waits while none is (ADR-0173).
// Every command it runs is a fixed argument list; nothing from a request reaches one except
// through the files it writes.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from './programs.mjs';
import { PATHS, parseJson, readTextOrAbsent, today, urlKey, writeJson, envWithout, ownIndex, notInFull, isInside, askingGit, removeTree, PATHSPEC_SWITCHES, REPOSITORY_NAMES, repositoryChosenBy } from './core.mjs';
import { collectionPolicy, ANY_CASE, tracksQuestion } from './machine.mjs';
import { assertTablesWritable, readLedger } from './corpus.mjs';
import { assertHeadersWritable, DEFAULT_SOURCE_TYPE } from './collect.mjs';
import { paidSearchers } from './transport.mjs';
import { topicQueries } from './decompose.mjs';
import { ACCOUNTS_SEARCHES } from './runtime.mjs';
import { handOnState } from './installer.mjs';
import {
  REQUESTS_DIR, REQUEST_ID, REQUEST_LIMITS, listRequests, requestProblemsResolved, requestPages, contractUnknownStatus, applyRequest, refuseRequestLinks, refuseResultLink, writeResult,
  readAutoCollect, reserveCollection, settleCollection, setPaused, recordTrustedResult, isTrustedResult, resultState, resultTrust,
} from './requests.mjs';
import { writeFailure } from './core.mjs';

export const RUN_OUTPUT_BYTES = 64 * 1024;
const LEDGER = 'research/raw/.fetches.jsonl';
const USAGE = 'research/raw/.usage.jsonl';
const NO_TOPICS_FOLDER = 'this collector has no folder approved for new topics; the operator sets one in the panel';
const NAMED_REPOSITORY = (names) => `git finds this project's repository only by ${names.join(' and ')}, which the shell the panel was started from sets, and a new topic's project is not committed on a shell's word alone`;
const DIRTY = 'research/ has uncommitted changes; auto-collect waits until they are committed, because its commit takes everything under research/';
const IN_OFF = 'its builder does not have it yet: in Off nothing is committed or pushed. Automatic does both at its next check, or do them by hand';
const notPushed = (why) => `a result committed here is not pushed (${why}); each check tries again, and collects nothing until it is`;
/** The subject of a delivery's commit, by what became of the request; `deliveredBy` reads the request's id back from it. */
const SUBJECT = {
  collected: (id) => `research: collect request ${id}`,
  refused: (id) => `research: refuse request ${id}`,
  failed: (id) => `research: request ${id} failed`,
  partial: (id) => `research: request ${id} partly collected`,
};
function deliveredBy(subject) {
  for (const subjectOf of Object.values(SUBJECT)) {
    const [before, after] = subjectOf('\0').split('\0');
    const id = subject.slice(before.length, subject.length - after.length);
    if (REQUEST_ID.test(id) && subjectOf(id) === subject) return id;
  }
  return null;
}

// The fixed research child sends this private packet, not a line a query/URL can print.
// Keep the packet's type, sizes and admitted page allowance checked at the parent boundary. Its `searches`, those asked of a
// provider that may charge for one, are not held to what was reserved: more than that are charged all the same (ADR-0300).
function accountingProblem(message, pages) {
  if (!message || typeof message !== 'object' || Array.isArray(message)
    || Object.keys(message).length !== (message.searches === undefined ? 3 : 4) || message.type !== 'fetchproof-accounting'
    || (message.searches !== undefined && (!Number.isSafeInteger(message.searches) || message.searches < 0))
    || !Number.isSafeInteger(message.spent) || message.spent < 0
    || typeof message.stoppedOn !== 'string' || message.stoppedOn.length > 80
    || (message.stoppedOn !== '' && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(message.stoppedOn))) {
    return 'invalid collection accounting message';
  }
  return message.spent > pages ? 'collection accounting exceeds the admitted page allowance' : '';
}

/**
 * What is said of a program that did not start in `cwd`: the folder with it, and how long its path is. Node's error names the
 * program alone, "spawn node ENOENT", where it was the folder - one that is not there or, on Windows, one of more than 258
 * characters it has no short name for - and sent the operator to a node.exe that is where it was (the phase-2 review of the
 * tests and harness, round 7, 2026-12-23, finding 14).
 */
export const notStarted = (program, cwd, err) => `could not start ${program}${cwd ? ` in ${cwd} (${String(cwd).length} characters)` : ''}: ${err.message}\n`;

/** `node`/`git` as a child: resolves `{ code, output, stdout }`, never rejects. `output` is what it wrote to both its
 * streams, for a person to read; `stdout` is its standard output alone, which is git's answer (not the research child's,
 * whose accounting comes by its own packet). `accountingPages` is for that child and the one that maps a new topic; other commands have no IPC.
 */
export function execFile(command, args, { cwd, env, timeout = 30 * 60 * 1000, accountingPages = null } = {}) {
  return new Promise((resolve) => {
    let output = Buffer.alloc(0);
    let stdout = Buffer.alloc(0);
    let truncated = false;
    let timedOut = false;
    let accounting = null;
    let accountingError = '';
    let messages = 0;
    const expectsAccounting = Number.isSafeInteger(accountingPages) && accountingPages >= 0;
    // Other commands retain their historical larger prefix (git's output is also data).
    // Research diagnostics use a smaller tail; neither buffer supplies its accounting.
    const outputLimit = expectsAccounting ? RUN_OUTPUT_BYTES : RUN_OUTPUT_BYTES * 4;
    const keep = (chunk) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      if (!expectsAccounting) {
        const room = outputLimit - output.length;
        truncated ||= bytes.length > room;
        output = Buffer.concat([output, bytes.subarray(0, room)]);
      } else if (bytes.length >= outputLimit) {
        truncated ||= output.length + bytes.length > outputLimit;
        output = Buffer.from(bytes.subarray(-outputLimit));
      } else {
        const room = outputLimit - bytes.length;
        truncated ||= output.length > room;
        output = Buffer.concat([output.subarray(-room), bytes]);
      }
    };
    const result = (code, signal = null) => ({
      code, signal, timedOut, truncated,
      output: `${truncated ? `[... ${expectsAccounting ? 'earlier' : 'later'} output truncated ...]\n` : ''}${output.toString('utf8')}`,
      ...(expectsAccounting ? { accounting, accountingError: accountingError || (messages === 0 ? 'missing collection accounting message' : '') }
        : { stdout: stdout.toString('utf8') }),
    });
    let child;
    try {
      child = spawn(command, args, { cwd, env, windowsHide: true,
        stdio: expectsAccounting ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      keep(notStarted(command, cwd, err));
      resolve(result(null));
      return;
    }
    if (expectsAccounting) child.on('message', (message) => {
      messages += 1;
      if (messages !== 1) {
        accounting = null;
        accountingError = 'multiple collection accounting messages';
        return;
      }
      accountingError = accountingProblem(message, accountingPages);
      if (!accountingError) {
        accounting = { type: message.type, spent: message.spent, stoppedOn: message.stoppedOn, ...(message.searches === undefined ? {} : { searches: message.searches }) };
      }
    });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeout);
    // Cut where `output` is, at the latest: an answer that is not whole is `truncated`, which every reader of one refuses.
    if (!expectsAccounting) child.stdout.on('data', (chunk) => { stdout = Buffer.concat([stdout, chunk.subarray(0, outputLimit - stdout.length)]); });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    // A program Windows will not start in its folder - one of more than 258 characters - has no pipe behind its output, and
    // the read error that raised (`ENOTCONN`), heard by nobody, ended the panel (found beside the phase-2 review of the
    // tests and harness, round 6, 2026-12-23). What is said of it names the folder (`notStarted`); a read that fails in one
    // that did start leaves what it wrote incomplete.
    for (const stream of [child.stdout, child.stderr]) stream.on('error', () => { if (child.pid !== undefined) truncated = true; });
    child.on('error', (err) => keep(notStarted(command, cwd, err)));
    // Receipt, not exit zero or the child's send callback, establishes the measurement.
    child.on('close', (code, signal) => { clearTimeout(timer); resolve(result(code, signal)); });
  });
}

const tail = (s, n = RUN_OUTPUT_BYTES) => {
  const text = String(s ?? '');
  const bytes = Buffer.from(text, 'utf8');
  return bytes.length > n ? `[... earlier output truncated ...]\n${bytes.subarray(-n).toString('utf8')}` : text;
};
const lastLine = (s) => tail(String(s ?? '').trim().split(/\r?\n/).filter(Boolean).pop() ?? '', 1000);
/**
 * research.mjs's refusal in its output: the last line it began with "research: " - the first line of a refusal of the
 * kit's own, which names the cause - else the last line, which is a write refusal's one line, or a summary's. A refusal
 * of several lines ends in its remedy, and the last line alone was the remedy of a lock a live collector holds, "If that
 * holder is genuinely gone, delete the lock file.", in the pause and the builder's result, without its cause (the
 * phase-2 review of the locks, round 7, 2026-11-13, F4), as `gitReason` takes git's cause line.
 */
const refusalLine = (output) => {
  const said = String(output ?? '').split(/\r?\n/).filter((line) => line.startsWith('research: ')).pop();
  return said === undefined ? lastLine(output) : tail(said, 1000);
};
// Git puts the cause before multi-line advice; kit run summaries still use lastLine.
const gitReason = (output) => {
  const cause = String(output ?? '').split(/\r?\n/).find((line) => /^(fatal|error):/.test(line));
  return cause === undefined ? lastLine(output) : tail(cause, 1000);
};
// Of a commit the kit's gate refused, its first line says why, with what the first finding says; the last is a way round the gate.
const commitReason = (output) => {
  const [, refusal, finding] = /^(research gate: BLOCKED.*)$(?:[^]*?^ {2}fail {2}\S+ {2}(.*)$)?/m.exec(String(output ?? '')) ?? [];
  return refusal ? `${refusal}${finding ? ` (${finding})` : ''}` : gitReason(output);
};
// Of a push the remote refused, git's line on the branch says why; its error only that one was.
const pushReason = (output) => /^ ! (\[.*\S)\s*$/m.exec(String(output ?? ''))?.[1].replace(/ +/g, ' ') ?? gitReason(output);
const posix = (p) => p.split(path.sep).join('/');
const byteSize = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };
/**
 * The JSON lines appended to `file` after it was `before` bytes long; a line that does not parse is skipped,
 * and no file is no line. A file that is there and cannot be read is refused, `FILE_UNREADABLE`
 * (`readTextOrAbsent`, ADR-0252): read as no line, a run whose every search failed was recorded collected
 * (round 4 of the phase-2 review of the locks, 2026-11-10, F3's class). The kit writes the file as JSON
 * lines, valid UTF-8, so its text holds the same bytes.
 */
function appendedLines(file, before) {
  const text = Buffer.from(readTextOrAbsent(file, ''), 'utf8').subarray(before).toString('utf8');
  return text.split(/\r?\n/).filter((line) => line.trim()).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

/** What each search of a run came to, by the lines appended to the usage log: null unless there is exactly one, so another run's is never taken for it. */
const searchesSaid = (usage) => (usage.length === 1 && Array.isArray(usage[0]?.searchOutcomes) ? usage[0].searchOutcomes : null);
const urlsOf = (list) => (Array.isArray(list) ? list.filter((url) => typeof url === 'string') : []);

/**
 * What a run that the credits stopped leaves of its `plan`: each question with no answer, and in place of an answered one the pages it found,
 * marked as found, as a run in a terminal prints it (`restOfRun`). Resume ran the whole plan, and paid for every answer again (the last review
 * before the push, 2026-12-27, finding 3; ADR-0129, amended). A page captured by now costs nothing, and is there to be named.
 */
function planLeft(plan, searches) {
  const urls = [...(plan.urls ?? [])];
  const named = new Set(urls.map((page) => urlKey(page?.url ?? page)));
  const queries = (plan.queries ?? []).filter((entry) => {
    const said = (searches ?? []).filter((o) => o?.query === entry?.q && Array.isArray(o.targets));
    for (const url of said.flatMap((o) => [...urlsOf(o.targets), ...urlsOf(o.held)])) {
      if (!named.has(urlKey(url))) urls.push({ url, type: DEFAULT_SOURCE_TYPE, why: entry.why, from: 'search' });
      named.add(urlKey(url));
    }
    return !said.length;
  });
  return { ...plan, queries, urls };
}

/** Legacy diagnostic parser. Collection accounting never trusts human-readable logs. */
export function spentPages(output) {
  const m = /^spent\s+(\d+)/m.exec(String(output));
  return m ? Number(m[1]) : 0;
}

/** Legacy diagnostic parser. The collection pause decision uses the private child packet. */
export function creditsStopped(output) {
  return /^stopped\s+credits ran out on (\S+)/m.exec(String(output))?.[1] ?? '';
}

/**
 * Build the listener. `project` is a function, because the panel's project can change;
 * `exec` and `git` are injectable so tests drive it with stand-in scripts.
 */
export function createAutoCollect({
  project,
  env = process.env,
  kitRoot,
  nodePath = process.execPath,
  exec = execFile,
  redact = (s) => s,
  lock = null,
} = {}) {
  // One mutex shared with whatever else touches the project (the panel's command runs and
  // project switch): a cycle mutates the corpus, so nothing else runs beside it.
  let held = '';
  const mutex = lock ?? {
    take(name) { if (held) return false; held = name; return true; },
    release(name) { if (held === name) held = ''; },
  };
  let busy = false;
  let timer = null;
  let lastCheck = '';
  const notes = [];
  const runs = new Map();
  const delivered = new Set();
  // By project, why its last check stopped short of its requests: shown as BLOCKED until the next check.
  const stuck = new Map();
  // What the daily page meter refused after a research child had run (the phase-2 review of the
  // locks, 2026-11-09, F1; ADR-0237's amendment): settlements, kept as ADR-0152's in-memory token is,
  // and results whose record could not be written even beside the meter, each with the hashes its
  // record binds, taken when the result was written (round 2 of that review, 2026-11-10, F2). Each
  // check tries them again before it pulls; a restart forgets them, and then the reservation's charge
  // and pause stand.
  const unsettled = [];
  const unrecorded = new Map();
  // The meter refused a write in this check: the writes after it keep what they carry without
  // sitting out the lock's whole wait again, each blocking the panel for it (F1), and a request the
  // check would collect waits for the next check, its reservation unasked (round 2, F3).
  let meterRefused = false;

  const note = (line) => { notes.push(`${new Date().toISOString()} ${redact(line)}`); if (notes.length > 50) notes.shift(); };
  /**
   * Leave request `item` waiting on a file that is there and cannot be read, `unreadable` naming it and why:
   * nothing is collected or written for it until a check can read the file. A reading another program refused
   * for a moment was an answer - a request that does not parse, a contract with no rows, a plan that is
   * missing - and the request was collected again, refused for good or written over (round 3 of the phase-2
   * review of the locks, 2026-11-10, F1, for the request and its result; round 4 of that review, F1 to F3, for
   * every file the collector reads and then writes or acts on; ADR-0252). `until` ends the row: what ends the wait.
   */
  const waitOn = (dir, item, unreadable, until = 'until a check can read it') => {
    runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: `${unreadable}; nothing is collected or written for this request ${until}` });
    note(`${item.id}: ${unreadable}; the request waits for the next check`);
  };
  /**
   * A `FILE_UNREADABLE` refusal in the words of a waiting row: the file as the repository names it, and why. A `LINK_OUT` one
   * - a file of the corpus leading out of the project through a link, or whose link names nothing or loops (ADR-0270), or a
   * link at a file of a builder's request (`refuseRequestLinks`) - waits the same way: it is the collector's corpus, and
   * refused for good, every queued request was refused on it. Its row names the step that ends it (`waitingOn`), and ends
   * "until then" (`untilOf`): it ended "until a check can read it", which no wait brings, under a step that a run is no
   * part of - the kit's "then run again" (the phase-2 review of the locks, round 8, 2026-11-15, F9; round 9, F8). So does
   * a document that is not UTF-8 text (`readDocument`, ADR-0302): each refusal that names its step (`fix`).
   */
  const unreadableOf = (top, err) => `${relTo(top, err.file)} ${err.unreadable}`;
  const waitingOn = (top, err) => (err?.fix
    ? `${unreadableOf(top, err)} - ${String(err.fix).replace(/, then run again$/, '')}` : unreadableOf(top, err));
  const untilOf = (err) => (err?.fix ? 'until then' : undefined);
  const waits = (err) => err?.code === 'FILE_UNREADABLE' || err?.code === 'LINK_OUT';
  // A write that a hold or a permission refused, in the words of a waiting row.
  const writeHeld = (top, err) => (['EPERM', 'EBUSY', 'EACCES'].includes(err?.code) ? String(writeFailure(err, top)).replaceAll(path.sep, '/').replace(/\.$/, '') : '');
  const firstLine = (err) => String(err?.message ?? err).split('\n')[0];
  // What the cycle under way gives its git and the kit's commands (`repositoryOf`).
  let cycleEnv = env;
  const kit = (script, args, cwd, commandEnv = cycleEnv, accountingPages = null) => exec(nodePath, [path.join(kitRoot, 'bin', script), ...args],
    { cwd, env: commandEnv, ...(accountingPages === null ? {} : { accountingPages }) });
  // The cycle's own git: its pathspecs - `:(exclude)` among them - are read as written, whatever switch the collector's
  // environment holds, and its answer is what it wrote to standard output. A warning or a trace beside it was read as part
  // of the answer: the project's folder was not found, or a clean research/ read as uncommitted work (found beside the
  // phase-2 review of the tests and harness, round 6, 2026-12-23). An injected `exec` may give `output` alone.
  //
  // Where git takes two letter cases of a name for one (`ANY_CASE`, asked once a cycle), so do the pathspecs. A folder renamed in
  // letter case alone goes on in git by its old spelling, or by both: by the disk's, a delivery left out every changed table and
  // its new files stood staged as deleted, for the operator's next commit to remove (round 9 of that review, 2026-12-24,
  // finding 3; ADR-0296). A commit, a pull or a push is given no such switch, which its hooks would inherit.
  let anyCase = false;
  // Whether a plain `git push` goes to the upstream by a second remote's name (`makeWay`).
  let bySecond = false;
  const gitEnv = (from = cycleEnv, args = []) => ({ ...askingGit(PATHSPEC_SWITCHES, from), ...(anyCase && args.includes('--') ? { GIT_ICASE_PATHSPECS: '1' } : {}) });
  const git = async (args, cwd) => {
    const r = await exec('git', args, { cwd, env: gitEnv(cycleEnv, args) });
    return { ...r, stdout: r.stdout ?? r.output };
  };

  /**
   * The most searches a request can ask of a provider that may charge for one: `own` for its queries, `map` for those a new
   * topic's map asks, each query asked of `searchers` such providers (ADR-0300).
   */
  const searchesOf = (request, searchers, resumed) => ({
    own: (request.queries ?? []).length * searchers,
    map: request.topic && !resumed ? topicQueries(request.topic).length * searchers : 0,
  });
  /** What a child says it asked of them, or `share`, all it could have asked, where it did not say. */
  const searchesAsked = (run, share) => (run.accountingError ? share : run.accounting?.searches ?? share);
  const andSearches = (searches) => (searches ? ` and ${searches} paid search(es)` : '');

  const cacheKey = (dir, id) => `${canonical(dir)}\0${id}`;

  /** The top level git names for `cwd` under the environment `from`, its real path, or '' with what git said (in English: `LC_ALL`). */
  async function topFrom(cwd, from) {
    const r = await exec('git', ['rev-parse', '--show-toplevel'], { cwd, env: { ...gitEnv(from), LC_ALL: 'C' } });
    const said = String(r.stdout ?? r.output ?? '').trim();
    return { ...r, top: r.code === 0 && !r.truncated && said ? canonical(said) : '' };
  }

  /** The folder of the repository git works in from `cwd` under the environment `from`, its real path, or ''. */
  async function storeFrom(cwd, from) {
    const r = await exec('git', ['rev-parse', '--git-dir'], { cwd, env: gitEnv(from) });
    return r.code === 0 ? canonical(path.resolve(cwd, String(r.stdout ?? r.output).trim())) : '';
  }

  /** Whether git takes two letter cases of a name for one in the repository at `top`, under the environment `from`. */
  async function anyCaseIn(top, from) {
    const r = await exec('git', [...ANY_CASE], { cwd: top, env: gitEnv(from) });
    return r.code === 0 && String(r.stdout ?? r.output).trim() === 'true';
  }

  /** Whether the repository at `top`, under the environment `from`, tracks the project at `dir` (`tracksQuestion`), or why git did not say. */
  async function tracks(top, from, dir) {
    const r = await exec('git', tracksQuestion(top, [dir], await anyCaseIn(top, from)), { cwd: top, env: gitEnv(from) });
    return r.code === 0 ? { yes: String(r.stdout ?? r.output).trim() !== '' } : { yes: false, unread: gitReason(r.output) };
  }

  /**
   * The repository the project at `dir` has its requests by - asked once, at the start of a cycle, with the environment the
   * whole cycle then works in - as `{ top, env, names }`, or null with the reason noted (ADR-0296).
   *
   * Where the shell chooses no repository (`repositoryChosenBy`) it is the one git finds from the project. Where it does, there
   * can be two. One is the shell's, where its work tree is this very folder; that is asked from another folder, as in the
   * project itself a GIT_DIR alone answers this folder whatever it names. The other is the one git finds without the shell's
   * names, and where both are one store, it is that one. Of two, the shell's is taken where it tracks the project
   * (`tracksQuestion`), else the other where that does; where neither is known to, none is. The shell's alone is taken as it is,
   * the other alone only where it tracks the project. Nothing is pulled, committed or pushed in a repository that is not taken.
   *
   * The first rule asked git with the shell's names alone, and a panel started from a dotfiles shell collected into the
   * dotfiles repository (the phase-2 review of the tests and harness, round 7, 2026-12-23, finding 1). The second asked
   * without them first and took what it found, so a project whose store only the shell names was collected by any repository
   * around it, to that one's remote, or paid for and not delivered (round 8, 2026-12-24, finding 1). The third took any file of
   * research/ for the project, and the shell's where neither tracked any: a private store laid over the folder was pulled and paid
   * for (round 9, findings 2 and 4).
   *
   * `names` are the shell's where only they give the repository, for the one thing that is held back there, a new topic.
   */
  async function repositoryOf(dir) {
    const names = repositoryChosenBy(env);
    const without = names.length ? envWithout(REPOSITORY_NAMES, env) : env;
    const taken = (top, from, by = []) => ({ top, env: ownIndex(from, top), names: by });
    const own = await topFrom(dir, without);
    if (own.truncated) { note('repository inspection was refused: Git output was truncated; inspect it manually'); return null; }
    if (own.top && !names.length) return taken(own.top, env);
    const shells = names.length ? await topFrom(os.tmpdir(), env) : { top: '' };
    const given = shells.top === dir;
    if (given && !own.top) return taken(dir, env, names);
    const stores = own.top ? [await storeFrom(dir, without), await storeFrom(dir, env)] : [];
    if (stores[0] && stores[0] === stores[1]) return given && own.top === dir ? taken(dir, env) : taken(own.top, without);
    const theirs = given ? await tracks(dir, ownIndex(env, dir), dir) : {};
    if (theirs.yes) return taken(dir, env, names);
    const its = own.top ? await tracks(own.top, without, dir) : {};
    if (its.yes) return taken(own.top, without);
    const unread = theirs.unread ? [stores[1], theirs.unread] : its.unread ? [stores[0], its.unread] : null;
    note(noRepository(dir, names, { own, shells, given, store: stores[1], unread }));
    return null;
  }

  /**
   * The note of a check that takes no repository for the project at `dir` (`repositoryOf`): what git answered, and the step that
   * ends the wait. Which repository is the project's only the operator knows, so each that can be has a step of its own, and
   * none asks for what is set already: a store named in full, of the folder above, was to be named in full, and with its work
   * tree moved to the project, the change left to try, the next pull wrote into the wrong folder (the phase-2 review of the
   * tests and harness, round 9, 2026-12-24, finding 8).
   */
  function noRepository(dir, names, { own, shells, given, store, unread }) {
    const said = gitReason(own.output);
    const without = names.length ? ` from a shell without ${names.join(' and ')}` : '';
    const because = (found, step) => `${found}; requests travel by git. ${step}`;
    if (said.startsWith('could not start git')) {
      return because(said, process.platform === 'win32' && dir.length > 258 ? 'Move the project to a shorter path' : 'Start the panel from a shell that finds git');
    }
    if (unread) return because(`git could not list what ${unread[0]} tracks (${unread[1]})`, 'Once it can, the next check goes on');
    if (!own.top && !/not a git repository/i.test(said)) return because(`git names no repository for ${dir} (${said})`, `Once git status typed there${without} answers, the next check goes on`);
    const theirs = `the one ${names.join(' and ')} ${names.length === 1 ? 'names' : 'name'} in the shell the panel was started from`;
    const lacks = notInFull(env);
    const tree = lacks.length && shells.top === canonical(os.tmpdir()) ? '' : shells.top;
    const butFor = tree && isInside(tree, dir) ? ` but for ${theirs}, ${tree}, below whose top no project is collected` : '';
    const could = [];
    const bring = 'pull its research/ there, or commit and push it,';
    if (own.top) could.push(`${given ? `the one at ${own.top}` : 'that one'}, ${bring}${without}`);
    if (given) could.push(`${theirs}, ${store}, ${bring} from that shell`);
    else if (names.length && !tree) could.push(`${theirs}, ${lacks.length ? `set ${lacks.join(' and ')} as ${lacks.length === 1 ? 'a full path' : 'full paths'}` : `set right what git says of it: ${gitReason(shells.output)}`}`);
    return because(given ? `${dir} is in two repositories, and neither tracks its research/DISCOVERY.md or a request`
      : own.top ? `${dir} is in the repository at ${own.top}, which tracks neither its research/DISCOVERY.md nor a request`
        : `${dir} is not in a git repository${butFor}`,
    could.length ? `If the project's repository is ${could.join('; if it is ')}; if it is ${could.length === 1 ? 'not' : 'neither'}, start the panel in a clone of it`
      : "Start the panel in a clone of the project's repository");
  }

  // git reports the top level by its final path; the project may arrive by another spelling
  // of the same folder (a Windows 8.3 short name such as RUNNER~1, a symlinked temp dir), and
  // path.relative between two spellings walks out of the repository.
  function canonical(dir) {
    try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); }
  }

  /**
   * Commit this run's paths by a private index, leaving every existing staged file alone, and push. Nothing is committed on top
   * of a commit the upstream lacks: `makeWay` has pushed a delivery that waited, so one ahead here was made during the run.
   */
  async function commitAndPush(top, dir, paths, report) {
    const at = await standing(top, dir);
    if (at.problem || at.ahead) {
      stuck.set(dir, at.problem ?? at.said);
      return stuck.get(dir);
    }
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fetchproof-autocollect-index-'));
    const isolatedGit = (args) => exec('git', args, { cwd: top, env: { ...gitEnv(cycleEnv, args), GIT_INDEX_FILE: path.join(scratch, 'index') } });
    try {
      const initialized = await isolatedGit(['read-tree', 'HEAD']);
      if (initialized.code !== 0) return `could not initialize isolated git index: ${gitReason(initialized.output)}`;
      for (const p of paths) {
        const r = await isolatedGit(['add', '--', p]);
        if (r.code !== 0) return `git add ${p} failed: ${gitReason(r.output)}`;
      }
      for (const p of paths) {
        if (!(p === 'research' || p.endsWith('/research'))) continue;
        const ledger = path.posix.join(p.slice(0, -'research'.length) || '.', LEDGER);
        if (fs.existsSync(path.join(top, ledger))) {
          const r = await isolatedGit(['add', '-f', '--', ledger]);
          if (r.code !== 0) return `git add -f ${ledger} failed: ${gitReason(r.output)}`;
        }
      }
      const staged = await isolatedGit(['diff', '--cached', '--quiet']);
      if (staged.code !== 0 && staged.code !== 1) return `could not inspect isolated git index: ${gitReason(staged.output)}`;
      const hasChanges = staged.code !== 0;
      if (hasChanges) {
        const c = await isolatedGit(['commit', '-m', report.subject, '-m', report.body]);
        if (c.code !== 0) {
          const refused = `commit refused: ${commitReason(c.output)}`;
          stuck.set(dir, `a result is not committed (${refused}); each check tries again, and collects nothing until it is`);
          return refused;
        }
        const reset = await git(['reset', '--quiet', 'HEAD', '--', ...paths], top);
        if (reset.code !== 0) return `committed; could not refresh staged paths: ${gitReason(reset.output)}`;
      }
      const pushed = await push(top);
      if (pushed.code === 0) return hasChanges ? 'committed and pushed' : 'pushed';
      const failed = `push failed: ${pushReason(pushed.output)}`;
      stuck.set(dir, notPushed(failed));
      return hasChanges ? `committed; ${failed}` : failed;
    } finally {
      // One that will not go is left: thrown from here, the removal's error took the place of what the delivery came to.
      try { removeTree(scratch); } catch { /* the system's temp folder keeps it */ }
    }
  }

  const report = (subject, changed, why, verified, wrong = 'nothing to report') => ({
    subject,
    // Reports enter Git history; presentation-only scrubbing is too late for them.
    body: redact(`what changed: ${changed}\nwhy: ${why}\nwhat you verified: verified ${verified}\nwhat you got wrong: ${wrong}`),
  });

  function inside(root, target) {
    return path.relative(root, target) === '' || isInside(root, target);
  }

  function throughExistingAncestor(target) {
    let current = path.resolve(target);
    const suffix = [];
    for (;;) {
      try {
        fs.lstatSync(current);
        return path.resolve(fs.realpathSync.native(current), ...suffix);
      } catch {
        const parent = path.dirname(current);
        if (parent === current) return path.resolve(current, ...suffix);
        suffix.unshift(path.basename(current));
        current = parent;
      }
    }
  }

  function hasSymlinkComponent(root, target) {
    let current = root;
    for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      try { if (fs.lstatSync(current).isSymbolicLink()) return true; } catch { /* not created yet */ }
    }
    return false;
  }

  async function safeTopicTarget(top, target, topicsFolder) {
    const lexical = path.resolve(target);
    const relative = path.relative(top, lexical);
    if (!inside(top, lexical)) return { problem: 'the folder for new topics is outside the repository' };
    if (relative.split(path.sep).some((part) => part.toLowerCase() === '.git')) {
      return { problem: 'new topics cannot be created in Git metadata' };
    }
    if (hasSymlinkComponent(top, lexical)) return { problem: 'new topics cannot be created through a symbolic link' };
    const physical = throughExistingAncestor(lexical);
    if (!inside(canonical(top), physical)) return { problem: 'the approved topics folder resolves outside the repository' };
    const gitDir = await git(['rev-parse', '--absolute-git-dir'], top);
    if (gitDir.truncated) return { problem: 'could not inspect Git metadata: Git output was truncated; inspect the target manually' };
    if (gitDir.code !== 0) return { problem: `could not inspect Git metadata: ${gitReason(gitDir.output)}` };
    if (gitDir.code === 0 && inside(canonical(gitDir.stdout.trim()), physical)) {
      return { problem: 'new topics cannot be created in Git metadata' };
    }
    if (topicsFolder) {
      const topics = throughExistingAncestor(path.resolve(top, ...topicsFolder.split('/')));
      if (!inside(topics, physical)) return { problem: 'the target resolves outside the approved topics folder' };
    }
    return { target: physical };
  }

  async function requestTopicTarget(top, target, topicsFolder, id) {
    const safe = await safeTopicTarget(top, target, topicsFolder);
    if (safe.problem) return safe;
    const topics = throughExistingAncestor(path.resolve(top, ...topicsFolder.split('/')));
    const base = path.basename(safe.target);
    const match = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(base);
    const date = match?.[1] ?? '';
    const parsedDate = date ? new Date(`${date}T00:00:00.000Z`) : null;
    const validDate = parsedDate && !Number.isNaN(parsedDate.valueOf())
      && parsedDate.toISOString().slice(0, 10) === date;
    if (path.dirname(safe.target) !== topics || !validDate || match[2] !== id) {
      return { problem: 'topic target is not the dated folder generated for this request' };
    }
    return safe;
  }

  /**
   * Why the commit gate would refuse a topic's project at `at`, or '': asked of the gate itself, where git runs the kit's. While the gate of
   * the project at the repository's top fails, it lets through what lies below its research/ alone, so a topic elsewhere was collected and
   * paid for, and its commit refused at every check (the last review before the push, 2026-12-27, finding 1).
   */
  async function gateRefuses(top, at) {
    const hooks = await git(['rev-parse', '--git-path', 'hooks'], top);
    if (hooks.code !== 0 || handOnState({ previous: hooks.stdout.trim(), base: top }).state !== 'kit') return '';
    if (fs.existsSync(path.join(top, PATHS.gateOff))) return '';   // off: asked, it would record a use no commit made
    const judged = await kit('gate.mjs', ['--staged', `${at}/${PATHS.discovery}`], top);
    return judged.code === 1 ? commitReason(judged.output) : '';
  }

  function collectionPaths(top, dir, target) {
    const paths = [path.posix.join(relTo(top, target), 'research')];
    if (target !== dir) paths.unshift(relTo(top, target)), paths.push(path.posix.join(relTo(top, dir), REQUESTS_DIR));
    return paths;
  }

  async function deliveryFingerprint(top, paths, excludedPath) {
    const pathspecs = [...paths, `:(exclude)${excludedPath}`];
    const status = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...pathspecs], top);
    if (status.truncated) throw new Error('could not inspect pending delivery: Git output was truncated; deliver manually');
    if (status.code !== 0) throw new Error(`could not inspect pending delivery: ${gitReason(status.output)}`);
    const hash = crypto.createHash('sha256');
    hash.update(status.stdout);
    const diff = await git(['diff', '--binary', 'HEAD', '--', ...pathspecs], top);
    if (diff.truncated) throw new Error('could not fingerprint pending delivery: Git output was truncated; deliver manually');
    if (diff.code !== 0) throw new Error(`could not fingerprint pending delivery: ${gitReason(diff.output)}`);
    hash.update(diff.stdout);
    for (const record of status.stdout.split('\0')) {
      if (!record.startsWith('?? ')) continue;
      const file = record.slice(3);
      const absolute = path.resolve(top, file);
      const relative = posix(path.relative(top, absolute));
      if (relative === excludedPath) continue;
      let contents;
      try {
        const stat = fs.lstatSync(absolute);
        contents = stat.isSymbolicLink() ? fs.readlinkSync(absolute) : fs.readFileSync(absolute);
      } catch (err) { throw new Error(`could not fingerprint ${relative}: ${err.message}`); }
      hash.update(relative);
      hash.update(contents);
    }
    return hash.digest('hex');
  }

  /**
   * Where a trusted result stands against git: `uncommitted` (it never reached a commit),
   * `unpushed` (committed, not on the upstream yet), `delivered` (on the upstream), or
   * `{ problem }` when git's answer cannot be trusted.
   */
  async function pendingDelivery(top, resultRelative) {
    const status = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', resultRelative], top);
    if (status.truncated) return { problem: 'delivery blocked: Git output was truncated while inspecting the result; deliver manually' };
    if (status.code !== 0) return { problem: `could not inspect pending delivery: ${gitReason(status.output)}` };
    if (status.stdout) return { state: 'uncommitted' };
    const diff = await git(['diff', '--quiet', '@{u}', 'HEAD', '--', resultRelative], top);
    if (diff.truncated) return { problem: 'could not inspect upstream: Git output was truncated; deliver manually' };
    if (diff.code === 0) return { state: 'delivered' };
    if (diff.code !== 1) return { problem: `could not compare the result with the upstream: ${gitReason(diff.output)}` };
    // A difference is a delivery to push only while HEAD is ahead of the upstream. A fetch
    // since the pull (an editor's autofetch) can move the upstream past HEAD with the
    // builder's own change to the result, and that is not this collector's to push over.
    const at = await apart(top);
    if (at.problem) return at;
    return at.ahead ? { state: 'unpushed' } : { problem: `the upstream changed ${resultRelative} since the last pull; delivery waits for the next pull` };
  }

  /**
   * How many commits HEAD and its upstream, `@{u}`, each have that the other lacks, or `{ problem }` where git does not say. The
   * upstream is where the requests come from, so it is where their results go.
   */
  async function apart(top) {
    const r = await git(['rev-list', '--left-right', '--count', '@{u}...HEAD'], top);
    if (r.truncated) return { problem: 'could not inspect local commits: Git output was truncated; deliver manually' };
    if (r.code !== 0) return { problem: `could not inspect local commits: ${gitReason(r.output)}` };
    const counted = /^(\d{1,9})\t(\d{1,9})$/.exec(r.stdout.trim());
    return counted ? { behind: Number(counted[1]), ahead: Number(counted[2]) }
      : { problem: 'could not inspect local commits: invalid Git ahead count; deliver manually' };
  }

  /**
   * `apart`, and whose the commits ahead are: `own` is the request the one commit ahead delivers - by its subject, and by holding
   * nothing but files of this project's research/ or of that request's new topic - and `said` what is said of that commit, or of any
   * other. More than one is never this collector's, which commits nothing while one waits (`makeWay`).
   */
  async function standing(top, dir) {
    const at = await apart(top);
    if (!at.ahead) return at;
    if (at.ahead > 1) return { ...at, said: 'local commits are ahead of the upstream; push them manually before auto-collect delivery' };
    const subject = await git(['log', '-1', '--format=%s'], top);
    if (subject.truncated) return { problem: 'could not inspect pending commit subject: Git output was truncated; deliver manually' };
    const id = subject.code === 0 ? deliveredBy(subject.stdout.trim()) : null;
    if (!id) return { ...at, said: 'an unrelated local commit is ahead of the upstream; push it manually before auto-collect delivery' };
    const changed = await git(['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', 'HEAD'], top);
    if (changed.truncated) return { problem: 'could not inspect pending commit paths: Git output was truncated; deliver manually' };
    if (changed.code !== 0) return { problem: `could not inspect pending delivery commit: ${gitReason(changed.output)}` };
    const spelled = (name) => (anyCase ? name.toLowerCase() : name);
    const files = changed.stdout.split('\0').filter(Boolean).map(spelled);
    const research = spelled(path.posix.join(relTo(top, dir), 'research/'));
    const { topicsFolder } = readAutoCollect(env).settings;
    const topics = topicsFolder ? spelled(path.posix.join(topicsFolder, '/')) : null;
    const ofTopic = (file) => topics !== null && file.startsWith(topics) && /^\d{4}-\d{2}-\d{2}-([^/]+)\//.exec(file.slice(topics.length))?.[1] === id;
    if (!files.every((file) => file.startsWith(research) || ofTopic(file))) {
      return { ...at, said: 'the pending auto-collect commit contains paths outside this request; push it manually' };
    }
    return { ...at, own: { id, topic: files.some(ofTopic) }, said: `the result of ${id} is committed here and not pushed` };
  }

  /**
   * What is said of a pull that failed, `failed`, or '' where nothing is left to say. The upstream may have moved on since a result
   * was committed here: its builder pushed while it was collected, or before the push got through. No later pull could
   * fast-forward, so the result never left and nothing was collected again, the request reading "collected" (the phase-2 review of
   * the collection, 2026-12-26, F2). That one commit is put on top of the upstream, and pushed. No other is moved, and nothing is
   * stashed: git does not begin over uncommitted changes, and giving back a stash can end in a conflict in them.
   */
  async function onTop(top, dir, failed, heldTopic) {
    const at = await standing(top, dir);
    if (!at.ahead || !at.behind) return failed;
    const rebase = at.own ? await git(['rebase', '--no-autostash', '@{u}'], top) : null;
    if (rebase?.code === 0) return makeWay(top, dir, heldTopic);
    if (rebase) await git(['rebase', '--abort'], top);   // where git did not begin, there is none to end
    return `${failed}. The upstream has moved on, and ${rebase ? `git did not put the result of ${at.own.id}, committed here, on top of it (${gitReason(rebase.output)})`
      : "commits here that are not auto-collect's are not on it"}. By hand: git pull --rebase --autostash, then git push`;
  }

  /**
   * `{ second }` where a plain `git push` takes this branch to its upstream though `@{push}` names another ref, or none; else null. git's
   * answer reads no `remote.<name>.push` that gives the branch as `HEAD` or by its short name, and it names a second remote of the same
   * address, `second`, as another place. With either, nothing was collected (the last review before the push, 2026-12-27, finding 6). Read off
   * git's settings: a dry run of the push starts the operator's own hook.
   */
  async function reachesUpstream(top) {
    const ask = async (...args) => { const said = await git(args, top); return said.code === 0 && !said.truncated ? said.stdout.trim().split('\n') : []; };
    const [branch] = await ask('symbolic-ref', '--quiet', 'HEAD');
    if (!branch) return null;
    const [refs = ''] = await ask('for-each-ref', '--format=%(upstream:remotename) %(push:remotename) %(upstream:remoteref)', branch);
    const [from, to, upstream] = refs.split(' ');
    const second = to !== from;
    if (second) {
      const at = [...await ask('remote', 'get-url', from), ...await ask('remote', 'get-url', '--push', from)];
      if (!(await ask('remote', 'get-url', '--push', '--all', to)).some((address) => at.includes(address))) return null;
    }
    const whole = (ref) => (ref === 'HEAD' ? branch : ref.startsWith('refs/') ? ref : `refs/heads/${ref}`);
    const specs = (await ask('config', '--get-all', `remote.${to}.push`)).map((spec) => spec.replace(/^\+/, '')).map((spec) => (spec === ':' ? 'HEAD' : spec).split(':'));
    const [how] = await ask('config', '--get', 'push.default');
    const sent = specs.length ? specs.filter(([name]) => whole(name) === branch).map(([name, as = name]) => whole(as)) : how === 'nothing' ? [] : [branch];
    return sent.includes(upstream) ? { second } : null;
  }

  /** `git push`. By a second remote's name it does not move `@{u}`, by which the next delivery is judged: a fetch does. */
  async function push(top) {
    const pushed = await git(['push'], top);
    if (pushed.code === 0 && bySecond) await git(['fetch'], top);
    return pushed;
  }

  /**
   * '' where a result can go to its builder, else why not, asked before a check writes or pays for anything: a plain `git push` goes
   * to the upstream, and no commit is ahead of it. A delivery that waits there from an earlier check is pushed.
   *
   * Git pushes elsewhere where it is told to: with `branch.<name>.pushRemote` or `remote.pushDefault` set, each result went to a
   * repository its builder does not read, as "committed and pushed", and the next check found it waiting (GPT's review, 2026-12-25,
   * 2/F2). A second address of one remote (`pushurl`) is that remote.
   */
  async function makeWay(top, dir, heldTopic) {
    const goes = await git(['rev-parse', '--symbolic-full-name', '@{u}', '@{push}'], top);
    if (goes.truncated) return 'could not inspect upstream: Git output was truncated; deliver manually';
    const [upstream, to] = goes.stdout.split('\n').map((ref) => /^refs\/(?:remotes\/|heads\/)?(.+)$/.exec(ref.trim())?.[1]);
    if (!upstream) return `git names no upstream of this branch, so a result could not be pushed: ${gitReason(goes.output)}`;
    const same = goes.code === 0 && to === upstream ? { second: false } : await reachesUpstream(top);
    if (!same) {
      return `git push is not known to go to ${upstream} here, where the requests come from (${goes.code === 0 ? `it goes to ${to}` : gitReason(goes.output)}), so a result might not reach its builder. `
        + 'It goes there with push.default=upstream and none of remote.<name>.push, remote.pushDefault and branch.<name>.pushRemote set; git config --get-regexp push lists what is set';
    }
    bySecond = same.second;
    const at = await standing(top, dir);
    if (at.problem) return at.problem;
    if (!at.own) return at.said ?? '';
    if (heldTopic && at.own.topic) return `delivery waits: ${heldTopic}`;
    const pushed = await push(top);
    if (pushed.code !== 0) return notPushed(`push failed: ${pushReason(pushed.output)}`);
    const key = cacheKey(dir, at.own.id);
    delivered.add(key);
    runs.set(key, { ...runs.get(key), git: 'pushed' });
    return '';
  }

  /**
   * Where a check delivers nothing, say `why` in the row of each result of this collector's that its builder lacks: after a restart it
   * read as a delivered one (the phase-2 review of the collection, 2026-12-26, F14).
   */
  async function sayUndelivered(top, dir, why) {
    for (const item of listRequests(dir)) {
      const key = cacheKey(dir, item.id);
      if (item.ignored || item.unreadable || !item.result || delivered.has(key) || !resultTrust(dir, item.id, env).trusted) continue;
      const pending = await pendingDelivery(top, path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`));
      if (pending.state === 'delivered') arrived(key);
      else runs.set(key, { ...runs.get(key), git: pending.problem ?? why });
    }
  }

  /** The upstream has the result at `key`: what an earlier check said of its delivery is over, as after a push by hand. */
  function arrived(key) {
    delivered.add(key);
    if (runs.get(key)?.git) runs.set(key, { ...runs.get(key), git: '' });
  }

  function relTo(top, abs) {
    const rel = posix(path.relative(top, abs));
    return rel === '' ? '.' : rel;
  }

  async function resumeInfo(top, dir, item, settings) {
    if (item.result?.status !== 'partial') return null;
    const resume = item.result.resume;
    if (!resume || typeof resume.target !== 'string' || typeof resume.unknown !== 'string'
      || !Number.isInteger(resume.remainingPages) || resume.remainingPages < 0 || resume.remainingPages > REQUEST_LIMITS.maxPages
      || !Number.isInteger(resume.pagesSpent) || resume.pagesSpent < 0) {
      throw new Error('partial request has invalid continuation state');
    }
    let target = path.resolve(top, resume.target);
    const relative = path.relative(top, target);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error('partial request target is outside the repository');
    }
    if (item.request.topic) {
      if (!settings.topicsFolder) throw new Error('this collector has no folder approved for new topics');
      const safe = await requestTopicTarget(top, target, settings.topicsFolder, item.id);
      if (safe.problem) throw new Error(safe.problem);
      target = safe.target;
    } else {
      // By real path: the result of a run before the folder was renamed in letter case names it as it was spelled then.
      target = canonical(target);
      if (target !== dir) throw new Error('partial request target does not match this project');
    }
    if (!fs.existsSync(path.join(target, `${REQUESTS_DIR}/${item.id}.plan.json`))) {
      throw new Error('partial request plan is missing');
    }
    const unknownStatus = contractUnknownStatus(target, resume.unknown);
    if (!unknownStatus) {
      throw new Error(`${resume.unknown} is not a row of research/DISCOVERY.md`);
    }
    if (unknownStatus === 'CLOSED') throw new Error(`${resume.unknown} is already CLOSED; a partial request cannot resume collection`);
    return { ...resume, target };
  }

  /**
   * Settle `reservation` (ADR-0152). A refusal of the meter's write is kept and tried again at each
   * check, never thrown: once the research child has run, a thrown refusal stopped the cycle before
   * the run's result was written, recorded or committed, and after a restart, Resume and a commit
   * the request was collected again, its searches paid again (the phase-2 review of the locks,
   * 2026-11-09, F1). Until the settlement is written the full charge and the in-flight pause stand,
   * which is ADR-0152's own answer for a run it cannot settle.
   */
  function settle(item, reservation, measured, pauseReason, searches) {
    let why = 'the meter refused a write a moment ago';
    if (!meterRefused) {
      try {
        settleCollection(reservation, measured, pauseReason, env, searches);
        return;
      } catch (err) {
        meterRefused = true;
        why = firstLine(err);
      }
    }
    unsettled.push({ id: item.id, reservation, measured, pauseReason, searches });
    note(`${item.id}: the daily page meter did not take its settlement (${why}); its ${reservation.pages} reserved page(s)${andSearches(reservation.searches)} stay charged and its pause stands until a later check settles it`);
  }

  /**
   * Record the result `written` beside request `item` as this collector's (`recordTrustedResult`). A
   * refusal of the meter's write is reported, never thrown: the record waits beside the meter, so the
   * result is not lost, and the run goes on to its commit (F1, as `settle`). A record that could not be
   * written even there is kept here, the request held back, and written again at each check - binding the
   * hashes taken here, as the result was written, which a later check never takes again (round 2 of
   * the phase-2 review of the locks, 2026-11-10, F2).
   *
   * The hashes are those of the request as this check read it (`listRequests`) and of the result as
   * `writeResult` wrote it, neither read back: a reading another program refused for a moment - a
   * scanner, a sync client opening the file just written - left no record at all, the next check took
   * the collector's own result for a builder's and collected the request again, its searches paid again
   * (round 3 of that review, 2026-11-10, F1). A request changed since this check read it no longer
   * matches its record, and is processed again. Only a meter write refused here reads the files, to tell
   * a record waiting beside the meter from none; a reading refused then holds the request back.
   */
  function trust(dir, item, written) {
    const key = cacheKey(dir, item.id);
    unrecorded.delete(key);
    delivered.delete(key);   // that was the result before this one, of a request processed again
    const hashes = { requestHash: item.requestHash, resultHash: written.resultHash };
    let why = 'the meter refused a write a moment ago';
    try {
      recordTrustedResult(dir, item.id, env, { besideOnly: meterRefused, hashes });
      if (!meterRefused) return;
    } catch (err) {
      meterRefused = true;
      why = firstLine(err);
    }
    const now = resultTrust(dir, item.id, env);
    if (now.trusted) {
      note(`${item.id}: the daily page meter did not take the record of its result (${why}); the record waits beside the meter, and the next meter write takes it in`);
    } else {
      unrecorded.set(key, { dir, id: item.id, hashes });
      note(`${item.id}: its result could not be recorded as this collector's (${why}${now.unreadable ? `; and ${now.unreadable}, so whether it waits beside the meter is not known` : ''}); the request is held back, and each check tries again`);
    }
  }

  /**
   * What the meter refused after a run, tried again before the pull brings anything else in.
   *
   * A record waiting here binds the hashes taken when the collector wrote the result. The pulls of
   * the checks since may have changed the request, written a result of the builder's or deleted the
   * collector's, and the record was written by hashing the files as they were then: a changed request
   * was recorded with the old result and never collected again, and a builder's result was recorded
   * as this collector's, the line ADR-0148 draws; a deleted one held the request back until a restart
   * (round 2 of the phase-2 review of the locks, 2026-11-10, F2). Now a record whose files no longer
   * hash as they did is dropped, and the cycle takes the request as it takes any result this collector
   * has no record of. A file that is there but whose reading is refused for a moment - another
   * program holding it - is no change: the record waits for the next check, and the note says what
   * could not be read (round 3 of that review, F1). A file gone, or something other than a file in its
   * place, is a change.
   */
  function catchUp() {
    meterRefused = false;
    for (const [key, { dir, id, hashes }] of [...unrecorded]) {
      const state = resultState(dir, id);
      if (state.unreadable && !state.notFile) {
        note(`${id}: ${state.unreadable}; the record of its result waits for the next check, and the request is held back`);
        continue;
      }
      const now = state.hashes;
      if (!now || now.requestHash !== hashes.requestHash || now.resultHash !== hashes.resultHash) {
        unrecorded.delete(key);
        note(`${id}: its request or its result changed after this collector wrote the result, so no record of it is written; the request is taken as one with no result of the collector's`);
        continue;
      }
      try { recordTrustedResult(dir, id, env, { besideOnly: meterRefused, hashes }); } catch { meterRefused = true; }
      if (isTrustedResult(dir, id, env)) { unrecorded.delete(key); note(`${id}: its result is recorded as this collector's`); }
    }
    for (const pending of [...unsettled]) {
      if (meterRefused) break; // the charge and the pause stand, and the next check tries again
      try {
        settleCollection(pending.reservation, pending.measured, pending.pauseReason, env, pending.searches);
      } catch {
        meterRefused = true;
        break;
      }
      unsettled.splice(unsettled.indexOf(pending), 1);
      note(`${pending.id}: settled once the daily page meter took the write (${pending.measured === null
        ? `${pending.reservation.pages} page(s)${andSearches(pending.searches)} stay charged, actual spend unknown` : `${pending.measured} page(s)${andSearches(pending.searches)} measured`})`);
    }
  }

  /**
   * What research.mjs refuses before it spends anything, asked before a request's pages are reserved
   * or anything is written: research.mjs refused each only once the pages were reserved, and with no
   * accounting to settle them by, so the pages were charged, the queue paused and the request failed
   * for a run that never reached a provider. A table GitHub hides (review of #441) and a header
   * holding a column the writer does not write (a residual of #442). Its other refusals before the
   * first provider call - the CLI, the search provider, a ledger that cannot record a fetch - now
   * report a measured 0 (the phase-2 review of the locks, 2026-11-09, F5), so they charge nothing, the
   * request is failed with research.mjs's own words, and the queue pauses in them until the operator
   * has fixed the cause (round 2 of that review, 2026-11-10, F1).
   */
  function assertCollectable(target) {
    assertTablesWritable(target);
    assertHeadersWritable(target);
  }

  async function refuse(top, dir, item, problems) {
    problems = problems.map((problem) => redact(String(problem)));
    trust(dir, item, writeResult(dir, item.id, { status: 'refused', problems }));
    const committed = await commitAndPush(top, dir, [path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`)],
      report(SUBJECT.refused(item.id), `recorded request ${item.id} as refused`,
        'the request failed collector validation', `request validation named ${problems.length} problem(s)`));
    if (committed === 'committed and pushed' || committed === 'pushed') delivered.add(cacheKey(dir, item.id));
    runs.set(cacheKey(dir, item.id), { status: 'refused', detail: problems.join('; '), git: committed });
    note(`refused ${item.id}: ${problems.join('; ')}`);
  }

  async function collect(top, dir, item, settings, pages, resume, searches) {
    const request = item.request;
    let target = resume?.target ?? dir;
    const topic = !resume && Boolean(request.topic);
    const planFile = `${REQUESTS_DIR}/${item.id}.plan.json`;
    let resumePlan = null;
    if (topic) {
      // The cycle holds such a request back; never scaffold at the repository's top instead.
      if (!settings.topicsFolder) { runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: NO_TOPICS_FOLDER }); return; }
      const candidate = path.join(top, ...settings.topicsFolder.split('/'), `${today()}-${item.id}`);
      const safe = await safeTopicTarget(top, candidate, settings.topicsFolder);
      if (safe.problem) return refuse(top, dir, item, [safe.problem]);
      target = safe.target;
      if (fs.existsSync(target)) return refuse(top, dir, item, [`${relTo(top, target)} already exists; a new topic never goes over an existing project`]);
    } else {
      try {
        // A link at the contract, plan.json or the request's plan, or on the way to one, waits, named, before the files'
        // existence is asked (`refuseRequestLinks`, ADR-0270 decision 7): asked after it, a link that names nothing was a
        // project with neither, and the request was refused for good (the phase-2 review of the locks, round 8,
        // 2026-11-15, F9).
        refuseRequestLinks(target, item.id);
        if (!fs.existsSync(path.join(dir, 'research', 'plan.json')) || !fs.existsSync(path.join(dir, 'research', 'DISCOVERY.md'))) {
          throw new Error('this project has no research/plan.json and research/DISCOVERY.md to add the fact to');
        }
        assertCollectable(target);
        if (resume) {
          // A plan that is there and cannot be read waits (below): read as null it was "invalid", and the
          // resumed request was refused for good, its partial result rewritten (round 4 of the phase-2 review
          // of the locks, 2026-11-10, F2's class).
          const text = readTextOrAbsent(path.join(target, planFile), null);
          if (text === null) throw new Error('partial request plan is missing');
          try { resumePlan = parseJson(text); } catch { resumePlan = null; }
          if (!resumePlan || typeof resumePlan !== 'object' || Array.isArray(resumePlan)) throw new Error('partial request plan is invalid');
        }
      } catch (err) {
        if (waits(err)) return waitOn(dir, item, waitingOn(top, err), untilOf(err));
        return refuse(top, dir, item, [err.message]);
      }
    }

    if (request.topic) {
      const at = relTo(top, target);
      const refusal = await gateRefuses(top, at);
      if (refusal) {
        const held = `a new topic waits: the commit gate would refuse ${at}/ - ${refusal}. It is collected once the gate lets that folder through${
          resume || at.startsWith('research/') ? '' : ', or the folder for new topics is one below research/, such as research/topics'}`;
        runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: held, ...(resume ? { git: held } : {}) });
        return;
      }
    }

    // Admitted before the first write (ADR-0152), after every check that reads only: the scaffold,
    // the contract row and the plans were written first, and a reservation refused after them - the
    // pause of another panel's run on this machine config, a lowered cap, the meter's lock - left them
    // behind. A topic request was then refused for good, as a folder that "already exists", the
    // collector's own, and a plain one waited on "uncommitted changes" in research/ that were the
    // collector's too (the phase-2 review of the locks, 2026-11-09, F4). From here every way out
    // settles the reservation: at 0 pages until the research child has run. The pause names the
    // project, so the operator of two panels can tell whose run it is (F6 of the same review).
    const reservation = reserveCollection(pages,
      redact(`collection is in flight for request ${item.id} in ${dir}; ${pages} page(s)${andSearches(searches.own + searches.map)} reserved for the daily cap. Inspect the run before pressing Resume.`), env, searches.own + searches.map);
    meterRefused = false; // the meter took this write: whatever it refused earlier in this check is past
    let mapAsked = 0;
    if (topic) {
      const made = await kit('new-project.mjs', [target, `--topic=${request.topic}`], top);
      if (made.code !== 0) {
        settle(item, reservation, 0, '', 0);
        return fail(top, dir, item, target, `new-project failed: ${lastLine(made.output)}`, made.output);
      }
      // The map's seeded checklist, searched but no page scraped: classifying it is the
      // builder's review step, and the pages are the request's to name.
      const mapped = await kit('decompose.mjs', ['--max-scrapes', '0'], target, { ...cycleEnv, [ACCOUNTS_SEARCHES]: '1' }, 0);
      mapAsked = searchesAsked(mapped, searches.map);
      if (mapped.code !== 0) {
        settle(item, reservation, 0, '', mapAsked);
        return fail(top, dir, item, target, `decompose failed: ${lastLine(mapped.output)}`, mapped.output);
      }
    }
    let applied;
    let ledgerBefore;
    try {
      if (topic) assertCollectable(target);
      // Where this run's ledger entries start: what its fetches came to is read from them (#321). Read before
      // the writes below, none of which touch the ledger, so that a ledger that cannot be read leaves nothing
      // written: read as no ledger, every earlier failure on the request's pages counted as this run's.
      ledgerBefore = readLedger(target, { strict: true }).entries.length;
      if (resume) {
        resumePlan.maxScrapes = pages;
        writeJson(path.join(target, planFile), resumePlan);
        applied = { unknown: resume.unknown, planFile, plan: resumePlan };
      } else {
        applied = applyRequest(target, item.id, request, pages);
      }
    } catch (err) {
      settle(item, reservation, 0, '', mapAsked);
      // A file that is there and cannot be read - the contract, plan.json, the ledger, a table - leaves the
      // request waiting with nothing written, its reservation settled at 0 (ADR-0252). A new topic cannot
      // wait once its folder is scaffolded above: the next check would find the folder and refuse the request
      // as one that "already exists", so it is refused now, in words that name the file.
      if (waits(err)) {
        if (!topic) return waitOn(dir, item, waitingOn(top, err), untilOf(err));
        // A link out of the project, or one that names nothing or loops (`LINK_OUT`, ADR-0270), is no program's hold.
        const held = err.code === 'LINK_OUT' ? '' : ' - another program may have been holding it';
        return refuse(top, dir, item, [`${unreadableOf(top, err)} just after this request's new topic was scaffolded, so nothing was collected for it${held}`]);
      }
      // A write waits as a reading does: `applyRequest` left nothing of the request behind, and refused for good it was never collected (the
      // phase-2 review of the reader, 2026-12-26, F10).
      const held = topic ? '' : writeHeld(top, err);
      if (held) return waitOn(dir, item, held, 'until a check can write it');
      return refuse(top, dir, item, [err.message]);
    }
    runs.set(cacheKey(dir, item.id), { status: 'collecting', detail: `${pages} page(s) for ${applied.unknown}` });
    note(`collecting ${item.id}: up to ${pages} page(s) for ${applied.unknown}`);

    const usageBefore = byteSize(path.join(target, USAGE));
    const requestEnv = { ...cycleEnv, FETCHPROOF_ALLOW_INTERNAL_REDIRECTS: '0', [ACCOUNTS_SEARCHES]: '1' };
    const run = await kit('research.mjs', ['--plan', applied.planFile], target, requestEnv, pages);
    const asked = mapAsked + searchesAsked(run, searches.own);
    // The child has run and may have spent: from here no refused meter write may lose its result.
    // `settle` and `trust` keep what the meter refuses and never throw it (F1).
    const paths = collectionPaths(top, dir, target);
    const measurementProblem = run.accountingError || accountingProblem(run.accounting, pages);
    if (measurementProblem) {
      const detail = `collection accounting unavailable (${measurementProblem}); ${pages} page(s)${andSearches(asked)} reserved for the daily cap, actual spend unknown`;
      settle(item, reservation, null, redact(`${detail} during request ${item.id}. Inspect the run before pressing Resume.`), asked);
      return fail(top, dir, item, target, detail, run.output, paths, (resume?.pagesSpent ?? 0) + pages, 'reserved');
    }
    const spent = run.accounting.spent;
    const stoppedOn = run.accounting.stoppedOn;
    // A measured 0 and a failed exit, nothing stopped or interrupted, is research.mjs refusing before
    // its first provider call (F5 of the review of 2026-11-09): a search provider that cannot run, a
    // Firecrawl CLI of another major, a ledger that cannot record a fetch - conditions of this
    // collector's, which the next request meets too. Settled at 0 with no pause, the same check failed
    // every queued request on it, each for good, and Resume after the repair found nothing left to
    // collect (round 2 of the phase-2 review of the locks, 2026-11-10, F1). It is still settled at 0,
    // and the queue now pauses in research.mjs's words: this request is failed, and the rest wait.
    // research.mjs reports a measured 0 too for a refusal met on a page before any page was paid for -
    // a capture, a table or the ledger another program holds - which may come after the run's searches,
    // so the words say "before it paid for a page", true of both (round 6 of the phase-2 review of the
    // locks, 2026-11-13, F4).
    // And one met once a page was paid for - the capture's write, the ledger's append, a table's rename refused, a
    // read-only ledger, a disk with no room for a capture - reports that page, measured, and pauses the queue too: such a
    // refusal is the collector's, and the next request meets it. Read as the request's own outcome, it paused nothing,
    // and one check failed every queued request on it, for good, each paying its searches and its page (the phase-2
    // review of the locks, round 7, 2026-11-13, F2). research.mjs exits 0 to this loop for a run whose pages all failed (ADR-0311) - that is the
    // request's own outcome - and reports a failed exit only for its refusals and a credit stop, so every failed exit
    // that reports, nothing stopped or interrupted, is such a refusal. It is settled at what it measured.
    const refused = !stoppedOn && !run.timedOut && !run.signal && run.code !== 0;
    const said = refusalLine(run.output);
    const pauseReason = stoppedOn
      ? `credits ran out on ${stoppedOn} during request ${item.id}. Top up and press Resume, `
        + 'or finish it in a terminal - auto-collect never switches to the free transports by itself.'
      : run.timedOut || run.signal
        ? `research.mjs was interrupted during request ${item.id}; ${spent} page(s)${andSearches(asked)} measured this attempt. Inspect the run before pressing Resume.`
        : refused && spent === 0
          ? `research.mjs refused before it paid for a page during request ${item.id} in ${dir}; ${asked ? `${asked} paid search(es) were charged` : 'nothing was charged'}, and the requests after it wait. `
            + `Fix the cause, then press Resume. research.mjs said: ${said}`
          : refused
            ? `research.mjs refused after it paid for ${spent} page(s) during request ${item.id} in ${dir}; ${spent} page(s)${andSearches(asked)} were charged, and the requests after it wait. `
              + `Fix the cause, then press Resume. research.mjs said: ${said}`
            : '';
    settle(item, reservation, spent, redact(pauseReason), asked);
    const output = `Accounting: ${spent} page(s) measured this attempt${stoppedOn ? `; credits ran out on ${stoppedOn}` : ''}.\n\nDiagnostic output (not accounting):\n${redact(tail(run.output))}`;

    if (stoppedOn) {
      // A stopped request keeps its target, contract row and unused allowance for the next cycle.
      const totalSpent = (resume?.pagesSpent ?? 0) + spent;
      const remainingPages = Math.max(0, pages - spent);
      // The plan written for this run, with what is left of its pages: read back, a reading another program
      // refused for a moment was `{}`, and the plan was written over with `{ maxScrapes }` alone, its searches
      // and pages gone (a candidate finding of round 3 of the phase-2 review of the locks, 2026-11-10; ADR-0252).
      let searches = null;
      try { searches = searchesSaid(appendedLines(path.join(target, USAGE), usageBefore)); } catch { /* not told: the whole plan is run again */ }
      writeJson(path.join(target, applied.planFile), { ...planLeft(applied.plan, searches), maxScrapes: remainingPages });
      const written = writeResult(dir, item.id, {
        status: 'partial',
        detail: redact(`credits ran out on ${stoppedOn}`),
        pages: totalSpent,
        resume: { target: relTo(top, target), unknown: applied.unknown, remainingPages, pagesSpent: totalSpent },
      });
      // A fingerprint refusal must not turn a collector-written partial result into an
      // untrusted builder result after restart and spend the same allowance again.
      trust(dir, item, written);
      const resultRelative = path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`);
      let fingerprint;
      try { fingerprint = await deliveryFingerprint(top, paths, resultRelative); } catch (err) {
        const refused = `delivery blocked: ${err.message}`;
        runs.set(cacheKey(dir, item.id), { status: 'partial', detail: `credits ran out on ${stoppedOn}`, pages: totalSpent, output, git: refused });
        note(`partial delivery for ${item.id} was not staged: ${err.message}`);
        return;
      }
      trust(dir, item, writeResult(dir, item.id, {
        status: 'partial',
        detail: redact(`credits ran out on ${stoppedOn}`),
        pages: totalSpent,
        resume: { target: relTo(top, target), unknown: applied.unknown, remainingPages, pagesSpent: totalSpent },
        deliveryFingerprint: fingerprint,
      }));
      const committed = await commitAndPush(top, dir, paths, report(
        SUBJECT.partial(item.id),
        `recorded partial collection for ${item.id} (${spent} page(s))`,
        'the provider stopped because its credits ran out',
        `research.mjs reported ${spent} page(s) spent and ${remainingPages} page(s) remaining`,
      ));
      runs.set(cacheKey(dir, item.id), { status: 'stopped', detail: `credits ran out on ${stoppedOn}`, pages: totalSpent, output, git: committed });
      note(`paused: credits ran out on ${stoppedOn} during ${item.id}`);
      return;
    }
    if (run.code !== 0 || run.timedOut || run.signal) return fail(top, dir, item, target,
      `research.mjs ${run.timedOut || run.signal ? 'was interrupted' : `exited ${run.code}`}: ${refusalLine(run.output)}`,
      run.output, paths, (resume?.pagesSpent ?? 0) + spent, 'measured');

    let outcome;
    try {
      // By the plan it ran, which is the request's, or what an earlier stop left of it.
      const { urls = [], queries = [] } = applied.plan;
      outcome = runOutcome(target, { ledgerBefore, usageBefore }, { urls: urls.map((page) => page?.url ?? page), queries: queries.map((entry) => entry?.q ?? entry) }, spent);
    } catch (err) {
      if (!waits(err)) throw err;
      // The ledger or the usage line that says what this run's fetches came to cannot be read. Read as none,
      // a run whose every fetch failed was recorded collected, its builder told to read captures never written
      // (round 4 of the phase-2 review of the locks, 2026-11-10, F3). The run is settled at what it measured,
      // above; no result is written or committed, and the request waits.
      const unreadable = unreadableOf(top, err);
      runs.set(cacheKey(dir, item.id), { status: 'waiting', pages: spent, output,
        detail: `${unreadable} after research.mjs ran, so what its fetches came to is not known: no result is written for this request. `
          + 'research/ keeps what the run wrote, uncommitted; once it is committed, a later check collects the request again, a page the run captured costing nothing' });
      note(`${item.id}: ${unreadable} after research.mjs ran (${spent} page(s) measured); no result is written, and research/ keeps what the run wrote, uncommitted`);
      return;
    }
    const prior = resume?.pagesSpent ?? 0;
    // Nothing to read is a failed request, not a collection - unless an earlier attempt of a
    // resumed request already delivered pages (its partial result said so when it stopped).
    if (outcome.nothing && !prior) {
      return fail(top, dir, item, target, `no page was collected: ${outcome.named.join('; ')}`,
        run.output, paths, spent, 'measured', {
          pages: 0,
          failed: outcome.failed,
          // A topic's folder is there from the first try on, so the same id is refused the same day and scaffolds a second one after it
          // (the phase-2 review of the collection, 2026-12-26, F10).
          next: `the page could not be fetched (detail names why). Change the request - another owner page in "urls", or a search in "queries" - and ${request.topic
            ? `send it under a new id, as a new topic never goes over an existing project and ${relTo(top, target)} is one now; its searches are asked and paid for again`
            : 'push it; a changed request is processed again, its searches asked and paid for again'}`,
        });
    }

    const gate = await kit('preflight.mjs', [], target);
    const preflight = { code: gate.code, verdict: redact(lastLine(gate.output)) };
    // `pages` counts collected pages and `failed` the attempts that failed; together they are
    // the pages used, which is what the panel shows.
    const held = outcome.cached && !outcome.collected
      ? `nothing new was fetched: ${outcome.cached} page(s) this request asked for or its searches found were already captured (${outcome.heldUrls.slice(0, 5).join(', ')}${outcome.cached > 5 ? ', ...' : ''}) - read them in research/EVIDENCE.md and research/raw/. `
      : '';
    await recordResult(top, dir, item, {
      status: 'collected', unknown: applied.unknown, project: relTo(top, target), pages: prior + outcome.collected,
      ...(outcome.failed ? { failed: outcome.failed } : {}), ...(outcome.cached ? { cached: outcome.cached } : {}), preflight,
      next: `${held}pull and read the captures; report review-only gaps to the collector in prose. The collector records Findings, unknown closures, classified MAP and the current authored BRIEF. Run handoff, preflight and brief --state; build only after complete/current review. Request another fetch only for a missing external fact (ADR-0150)`,
    }, paths);
    const committed = await commitAndPush(top, dir, paths, report(
      SUBJECT.collected(item.id),
      `collected ${item.id} for ${applied.unknown} (${outcome.collected} page(s)${outcome.failed ? `, ${outcome.failed} failed` : ''})`,
      'the builder requested a verified fact and the collector gathered its evidence',
      `research.mjs exited 0 and preflight exited ${gate.code}`,
    ));
    if (committed === 'committed and pushed' || committed === 'pushed') delivered.add(cacheKey(dir, item.id));
    runs.set(cacheKey(dir, item.id), { status: 'collected', detail: `${applied.unknown}; preflight exit ${gate.code}`, pages: prior + spent, output, git: committed });
    note(`collected ${item.id}: ${outcome.collected} page(s)${outcome.failed ? `, ${outcome.failed} failed` : ''}; ${committed}`);
  }

  /**
   * What a successful run's fetches came to (#321). Exit 0 and `spent` said "collected, 1 page"
   * for a request whose one URL did not resolve, and the builder was told to read captures that
   * were never written. Two records the run writes say more, and neither is accounting
   * (ADR-0149): the ledger (a failed fetch is an `op: 'fail'` entry with the transport's error -
   * a page attempt, not a page; the attempts stay charged as measured), and its usage line
   * (`.usage.jsonl`), whose `searchOutcomes` say what each search returned: the results it made
   * targets, the matching results already captured (`held`), none at all, or a failed ask. The
   * usage line is read only when this run appended exactly one, so another run's is never
   * taken for it.
   *
   * Only failures on this request's own targets count - its named pages and the pages its
   * searches returned - since an operator's run in a terminal can append to the same ledger.
   * A page already captured is there to read: a named page whose ledger's last word is a fetch,
   * or a held search result. `failed` needs positive evidence for every part of the request -
   * each named page failed or is gone by the ledger, each search failed, returned nothing, or
   * every page it made a target failed - never just "nothing new was fetched"; `named` then
   * says why, part by part.
   */
  function runOutcome(target, { ledgerBefore, usageBefore }, request, spent) {
    const entries = readLedger(target, { strict: true }).entries;
    const asked = (request.urls ?? []).filter((url) => typeof url === 'string');
    const askedKeys = new Set(asked.map((url) => urlKey(url)));
    const searches = searchesSaid(appendedLines(path.join(target, USAGE), usageBefore));
    const searchTargets = new Set((searches ?? []).flatMap((o) => urlsOf(o?.targets)).map((url) => urlKey(url)));
    const searched = (request.queries ?? []).length > 0;
    const ours = (entry) => askedKeys.has(urlKey(entry.url))
      || (searches ? searchTargets.has(urlKey(entry.url)) : searched && Boolean(entry.discoveredBy));
    const failures = entries.slice(ledgerBefore).filter((entry) => entry.op === 'fail' && typeof entry.url === 'string' && ours(entry));
    const failed = Math.min(failures.length, spent);
    const collected = spent - failed;
    const lastWord = (url) => entries.filter((entry) => (entry.op === 'fail' || entry.op === 'scrape')
      && typeof entry.url === 'string' && urlKey(entry.url) === urlKey(url)).pop();
    const heldNamed = collected ? [] : asked.filter((url) => lastWord(url)?.op === 'scrape');
    const heldKeys = new Set(heldNamed.map((url) => urlKey(url)));
    const heldSearched = [...new Set((searches ?? []).flatMap((o) => urlsOf(o?.held)))].filter((url) => !heldKeys.has(urlKey(url)));
    const heldUrls = [...heldNamed, ...heldSearched];
    const cached = heldUrls.length;
    const said = (entry) => `${String(entry.url).slice(0, 200)} - ${String(entry.error ?? 'unknown failure').slice(0, 300)}`;
    const named = failures.slice(0, 5).map(said);
    if (failures.length > named.length) named.push(`and ${failures.length - named.length} more`);
    const kept = { collected, failed, cached, heldUrls, named, nothing: false };
    if (collected || cached) return kept;

    // Nothing landed and nothing is held: failed only where each part has its evidence.
    const failedHere = new Set(failures.map((entry) => urlKey(entry.url)));
    for (const url of asked) {
      if (failedHere.has(urlKey(url))) continue;
      const last = lastWord(url);
      if (last?.op !== 'fail') return kept;
      named.push(`${String(url).slice(0, 200)} - not fetched again; its last fetch failed: ${String(last.error ?? 'unknown failure').slice(0, 300)}`);
    }
    for (const query of (request.queries ?? []).map((q) => String(q).trim())) {
      const outcome = (searches ?? []).find((o) => o?.query === query.slice(0, 200));
      if (!outcome) return kept;
      const targets = urlsOf(outcome.targets);
      if (outcome.failed) named.push(`the search "${query.slice(0, 200)}" failed`);
      else if (outcome.results === 0) named.push(`the search "${query.slice(0, 200)}" returned no results`);
      else if (!targets.length && urlsOf(outcome.passedOver).length) {
        named.push(`the search "${query.slice(0, 200)}" found no page to fetch but one of this collector's own network, which it does not fetch: ${urlsOf(outcome.passedOver)[0].slice(0, 200)}`);
      }
      else if (!(targets.length && targets.every((url) => failedHere.has(urlKey(url))))) return kept;
    }
    return { ...kept, nothing: true };
  }

  /**
   * Write a terminal result with the state of its collection paths beside it, as a partial
   * result is written (#325): a retry after a failed commit can then tell this run's own corpus
   * from anything written since. Without a fingerprint, a pending retry waits for the operator.
   */
  async function recordResult(top, dir, item, result, paths) {
    trust(dir, item, writeResult(dir, item.id, result));
    try {
      const fingerprint = await deliveryFingerprint(top, paths, path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`));
      trust(dir, item, writeResult(dir, item.id, { ...result, deliveryFingerprint: fingerprint }));
    } catch (err) {
      note(`${item.id}: no delivery fingerprint (${err.message}); a failed delivery will wait for the operator`);
    }
  }

  async function fail(top, dir, item, target, detail, output, paths = null, spent = 0, measurement = 'none', fields = {}) {
    detail = redact(String(detail));
    await recordResult(top, dir, item, { status: 'failed', detail, project: relTo(top, target), pages: spent, ...fields },
      collectionPaths(top, dir, target));
    const committed = await commitAndPush(top, dir, paths ?? [path.posix.join(relTo(top, dir), REQUESTS_DIR)], report(
      SUBJECT.failed(item.id),
      `recorded request ${item.id} as failed with ${spent} page(s) ${measurement === 'reserved' ? 'used or reserved' : 'accounted'}`,
      detail,
      measurement === 'reserved' ? 'no valid accounting measurement was received; the remaining admitted allowance was reserved, not measured'
        : measurement === 'measured' ? 'the failed run retained its received accounting and any prior measured attempts'
          : 'the failure occurred before page collection',
    ));
    if (committed === 'committed and pushed' || committed === 'pushed') delivered.add(cacheKey(dir, item.id));
    const accountingLabel = measurement === 'reserved' ? detail
      : measurement === 'measured' ? `Accounting: ${spent} page(s) measured across this request's attempts.` : '';
    runs.set(cacheKey(dir, item.id), { status: 'failed', detail, pages: spent,
      output: `${accountingLabel ? `${redact(accountingLabel)}\n\n` : ''}Diagnostic output (not accounting):\n${redact(tail(output))}`, git: committed });
    note(`failed ${item.id}: ${detail}`);
  }

  /** Why auto-collect cannot run here, or ''. */
  function blocked() {
    const policy = collectionPolicy(env);
    return policy.mayCollect ? '' : `${policy.reason} - auto-collect runs only on the collector`;
  }

  /**
   * One pass. While the mode is off none runs but for `force` (the panel's "Check now"), and that one pulls, so that the list
   * is the builders' present one, and stops there: it pulled, collected, committed and pushed, with collecting switched off
   * (Fable's review, 2026-12-24, F-35; ADR-0148, amended).
   *
   * A meter the kit cannot read starts nothing, and the note says why (the phase-2 review of the
   * locks, 2026-11-09, F2): read as the defaults, it made every result this collector had written
   * untrusted, and each such request was processed again.
   */
  async function cycle({ force = false } = {}) {
    if (busy) return status();
    const state = readAutoCollect(env);
    if (state.problem) { note(state.problem); return status(); }
    const off = state.settings.mode === 'off';
    if (off && !force) return status();
    const why = blocked();
    if (why) { note(why); return status(); }
    if (!mutex.take('auto-collect')) { note('another run holds the project; this check waits for the next one'); return status(); }
    busy = true;
    try {
      lastCheck = new Date().toISOString();
      catchUp();
      const dir = canonical(project());
      stuck.delete(dir);
      const repository = await repositoryOf(dir);
      if (!repository) return status();
      const { top } = repository;
      cycleEnv = repository.env;
      anyCase = await anyCaseIn(top, cycleEnv);
      // A clean shell does not find this repository here, so a new topic waits, and one collected before is not delivered: its
      // folder and its captures would be committed on the shell's word alone (ADR-0296).
      const heldTopic = repository.names.length ? NAMED_REPOSITORY(repository.names) : '';
      const pulled = await git(['pull', '--ff-only'], top);
      if (pulled.code !== 0) {
        const failed = `git pull did not run cleanly (${gitReason(pulled.output)}); collection blocked until synchronization succeeds`;
        const why = off ? failed : await onTop(top, dir, failed, heldTopic);
        if (why) { stuck.set(dir, why); note(why); }
      }
      if (off || stuck.has(dir)) {
        await sayUndelivered(top, dir, off ? IN_OFF : stuck.get(dir));
        return status();
      }
      const requests = listRequests(dir);
      const searchers = paidSearchers(cycleEnv);
      // Whether a result can go out (`makeWay`): asked once a check, by the first request the check would write or pay for.
      let way = null;
      const clear = async () => {
        way ??= await makeWay(top, dir, heldTopic);
        if (way) { stuck.set(dir, way); note(way); await sayUndelivered(top, dir, way); }
        return !way;
      };

      for (const item of requests) {
        if (stuck.has(dir)) break;
        if (item.ignored) continue;
        const current = readAutoCollect(env);
        if (current.problem) { note(current.problem); break; }
        if (unrecorded.has(cacheKey(dir, item.id))) {
          // Its result is this collector's, and no record of that could be written yet (F1, `trust`).
          runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: 'its result could not be recorded as this collector\'s yet; each check tries again' });
          continue;
        }
        // A request, a result or a record that is there and cannot be read - another program holding it
        // for a moment, a permission, something other than a file in its place - is no answer about it.
        // A refused reading of the result was "no result" or "untrusted", and an answered request was
        // collected again, its searches paid again; of the request, a request that "does not parse", and
        // the collector's own result was rewritten as refused and pushed to the builder (round 3 of the
        // phase-2 review of the locks, 2026-11-10, F1). The request waits, and the check says what failed.
        let unreadable = item.unreadable ?? '';
        if (!unreadable && item.result) {
          const trusted = resultTrust(dir, item.id, env);
          unreadable = trusted.unreadable;
          if (!unreadable && !trusted.trusted) {
            note(`ignored untrusted result for ${item.id}; the collector will process the request`);
            item.result = null;
          }
        }
        if (unreadable) {
          waitOn(dir, item, unreadable);
          continue;
        }
        if (item.result && ['collected', 'failed', 'refused'].includes(item.result.status)) {
          const key = cacheKey(dir, item.id);
          if (!delivered.has(key)) {
            const resultRelative = path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`);
            // `delivered` is a cache that a restart empties; git says whether the result
            // still has to travel (#325). One already upstream has nothing to deliver, and
            // staging for it would only find the operator's work in progress.
            const pending = await pendingDelivery(top, resultRelative);
            if (pending.problem) {
              runs.set(key, { git: pending.problem });
              note(`delivery for ${item.id} was not retried: ${pending.problem}`);
              continue;
            }
            const heldDelivery = heldTopic && item.request?.topic && typeof item.result.project === 'string' ? `delivery waits: ${heldTopic}` : '';
            if (pending.state === 'delivered') { arrived(key); continue; }
            if (heldDelivery) { runs.set(key, { git: heldDelivery }); continue; }
            if (!await clear()) break;
            if (pending.state === 'unpushed') continue;   // the commit that waited, which `makeWay` has pushed
            let pendingPaths = [resultRelative];
            if (typeof item.result.project === 'string' && ['collected', 'failed', 'refused'].includes(item.result.status)) {
              const written = path.resolve(top, item.result.project);
              const target = canonical(written);
              const settings = readAutoCollect(env).settings;
              const safe = item.request?.topic
                ? settings.topicsFolder
                  ? await requestTopicTarget(top, written, settings.topicsFolder, item.id)
                  : { target: '', problem: 'no approved topic folder is configured' }
                : { target: target === dir ? target : '', problem: '' };
              if (!safe.problem && safe.target && path.resolve(safe.target) === target) {
                pendingPaths = collectionPaths(top, dir, target);
              }
            }
            // The result never reached a commit. If it stands alone, it is staged alone. If its
            // run's corpus is beside it, the fingerprint written with the result says whether
            // that is still exactly what the run left: then it is staged; if anything was written
            // since - the operator's work - nothing is staged and the operator commits it.
            const others = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--',
              ...pendingPaths, `:(exclude)${resultRelative}`], top);
            let blocked = others.truncated ? 'delivery blocked: Git output was truncated while inspecting research/; deliver manually'
              : others.code !== 0 ? `could not inspect pending delivery: ${gitReason(others.output)}` : '';
            if (!blocked && others.stdout) {
              let now = '';
              try { now = await deliveryFingerprint(top, pendingPaths, resultRelative); } catch (err) { blocked = `delivery blocked: ${err.message}`; }
              if (!blocked && (typeof item.result.deliveryFingerprint !== 'string' || now !== item.result.deliveryFingerprint)) {
                blocked = `delivery waiting: ${resultRelative} and the corpus its run wrote are uncommitted, and something else under research/ changed after that run (another request's pending result, or an edit); nothing was staged. Once the other change is committed or delivered this delivery is retried, or commit it with git`;
              }
            } else if (!blocked) {
              pendingPaths = [resultRelative];
            }
            if (!blocked) {
              // Never commit on top of an upstream this checkout has not pulled.
              const at = await apart(top);
              blocked = at.problem ?? (at.behind ? 'the upstream has commits this checkout has not pulled; delivery waits for the next pull' : '');
            }
            if (blocked) {
              runs.set(key, { git: blocked });
              note(`delivery for ${item.id} was not staged: ${blocked}`);
              continue;
            }
            const delivery = await commitAndPush(top, dir, pendingPaths, report(
              SUBJECT[item.result.status](item.id),
              `delivered the result and any pending corpus changes for ${item.id}`,
              'a previous collection, failure, or refusal recorded a result that still needs to reach the builder',
              'the result and associated corpus paths were staged in an isolated index and pushed',
            ));
            if (delivery === 'committed and pushed' || delivery === 'pushed') delivered.add(key);
            runs.set(key, { git: delivery });
          }
          continue;
        }
        // The result beside the request, judged before anything is written there or spent for it (`refuseResultLink`,
        // ADR-0270): every way on writes it. A topic request's result was judged only as it was written, once the request's
        // pages were paid for - research/requests a junction Node reads as a folder, the system as one outside - so the
        // cycle threw there, nothing was recorded, and the request was paid for again each later day (the phase-2 review of
        // the locks, round 9, 2026-11-15, F3). It waits, named, as a link at the request's other files waits.
        try { refuseResultLink(dir, item.id); } catch (err) {
          if (!waits(err)) throw err;
          waitOn(dir, item, waitingOn(top, err), untilOf(err));
          continue;
        }
        if (!await clear()) break;
        if (item.parseError) { await refuse(top, dir, item, [item.parseError]); continue; }
        const problems = await requestProblemsResolved(item.request, current.settings);
        if (problems.length) { await refuse(top, dir, item, problems); continue; }
        const searches = searchesOf(item.request, searchers, item.result?.status === 'partial');
        const needs = searches.own + searches.map;
        // One that no day would admit is refused, so its builder is told, where it would wait for ever (ADR-0300).
        if (needs > current.settings.dailySearches) {
          await refuse(top, dir, item, [`its searches can come to ${needs} paid search(es)${searches.map ? `, ${searches.map} of them for the new topic's map` : ''}, over this collector's limit of ${current.settings.dailySearches} a day. `
            + 'Give the owner page in "urls", or fewer "queries", or ask the operator for a higher limit']);
          continue;
        }
        // A missing topics folder is this collector's configuration, not the request's content:
        // the request waits for the operator, as it does while paused or over today's cap, and
        // nothing is written beside it (#323, ADR-0173). A refusal here was final, and the only
        // way back was for the builder to edit a request that was fine.
        if (item.request.topic && !current.settings.topicsFolder) {
          runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: NO_TOPICS_FOLDER });
          continue;
        }
        if (item.request.topic && heldTopic) {
          runs.set(cacheKey(dir, item.id), { status: 'waiting', detail: `a new topic waits: ${heldTopic}` });
          continue;
        }
        let resume;
        try { resume = await resumeInfo(top, dir, item, current.settings); } catch (err) {
          // A contract that cannot be read says nothing of the row a partial request resumes (ADR-0252).
          if (waits(err)) { waitOn(dir, item, waitingOn(top, err), untilOf(err)); continue; }
          await refuse(top, dir, item, [err.message]);
          continue;
        }
        const key = cacheKey(dir, item.id);
        if (item.result?.status === 'partial') {
          const pendingPaths = collectionPaths(top, dir, resume.target);
          const resultRelative = path.posix.join(relTo(top, dir), REQUESTS_DIR, `${item.id}.result.json`);
          let fingerprint;
          const pendingStatus = await git([
            'status', '--porcelain=v1', '-z', '--untracked-files=all', '--',
            ...pendingPaths, `:(exclude)${resultRelative}`,
          ], top);
          if (pendingStatus.truncated) {
            const detail = 'partial delivery blocked: Git output was truncated; deliver manually';
            note(`${item.id}: ${detail}`);
            runs.set(key, { status: 'partial', detail, git: detail });
            continue;
          }
          if (pendingStatus.code !== 0) {
            note(`partial delivery for ${item.id} could not inspect pending paths`);
            continue;
          }
          try { fingerprint = await deliveryFingerprint(top, pendingPaths, resultRelative); } catch (err) {
            note(`partial delivery for ${item.id} was not staged: ${err.message}`);
            runs.set(key, { status: 'partial', detail: 'delivery is pending; no further pages were collected', git: `delivery blocked: ${err.message}` });
            continue;
          }
          if (pendingStatus.stdout && (typeof item.result.deliveryFingerprint !== 'string' || fingerprint !== item.result.deliveryFingerprint)) {
            runs.set(key, { status: 'partial', detail: 'research/ changed since the failed delivery; review and commit it manually', git: 'delivery blocked by unexpected changes' });
            note(`partial delivery for ${item.id} was not staged because research/ changed after the failed attempt`);
            continue;
          }
          const delivery = await commitAndPush(top, dir, pendingPaths, report(
            SUBJECT.partial(item.id),
            `committed or pushed the existing partial state for ${item.id}`,
            'the previous credit-limited run must reach the builder before resuming',
            'delivery was retried before pause, dirty-tree, and spend checks; no pages were fetched',
          ));
          runs.set(key, { status: 'partial', detail: 'retrying delivery before resume', git: delivery });
          if (delivery !== 'committed and pushed' && delivery !== 'pushed') {
            note(`partial delivery for ${item.id} is still pending: ${delivery}`);
            runs.set(key, { status: 'partial', detail: 'delivery is pending; no further pages were collected', git: delivery });
            continue;
          }
        }
        if (current.paused) {
          runs.set(key, { status: 'waiting', detail: 'auto-collect is paused', ...(runs.get(key)?.git ? { git: runs.get(key).git } : {}) });
          continue;
        }
        const pages = resume
          ? Math.min(resume.remainingPages, requestPages(item.request, current.settings.perRequestPages))
          : requestPages(item.request, current.settings.perRequestPages);
        if (current.spent.pages + pages > current.settings.dailyPages) {
          runs.set(key, { status: 'waiting', detail: `today's cap: ${current.spent.pages} of ${current.settings.dailyPages} page(s) used or reserved, this needs ${pages}` });
          continue;
        }
        if (needs && current.spent.searches + needs > current.settings.dailySearches) {
          runs.set(key, { status: 'waiting', detail: `today's cap: ${current.spent.searches} of ${current.settings.dailySearches} paid search(es) used or reserved, this needs up to ${needs}` });
          continue;
        }
        // Untracked files are asked for by name: the commit takes them, and `status.showUntrackedFiles=no` hid them (round 8 of
        // the phase-2 review of the tests and harness, 2026-12-24, finding 2). Asked from the top: git reads the folder it is asked in
        // by exact case, whatever its pathspecs do.
        const dirty = await git(['status', '--porcelain', '--untracked-files=normal', '--', path.posix.join(relTo(top, dir), 'research')], top);
        if (dirty.truncated) {
          runs.set(key, { status: 'waiting', detail: 'collection blocked: Git output was truncated while inspecting research/; inspect it manually' });
          continue;
        }
        if (dirty.code !== 0 || dirty.stdout.trim()) {
          runs.set(key, { status: 'waiting', detail: DIRTY });
          continue;
        }
        // The meter refused a write earlier in this check - a refused request's record, a kept
        // settlement tried again - and its lock is most likely held still. The reservation sat out the
        // lock's whole wait again, the panel unanswered for about 20 s where ADR-0237's amendment
        // promises one wait, and its refusal then rejected the check (round 2 of the phase-2 review of
        // the locks, 2026-11-10, F3). The request waits for the next check, which asks the meter again.
        if (meterRefused) {
          runs.set(key, { status: 'waiting', detail: 'the daily page meter refused a write in this check; the next check tries again' });
          continue;
        }
        await collect(top, dir, item, current.settings, pages, resume, searches);
      }
    } finally {
      busy = false;
      mutex.release('auto-collect');
    }
    return status();
  }

  function status() {
    const state = readAutoCollect(env);
    const dir = canonical(project());
    const requests = listRequests(dir).map((item) => {
      const run = runs.get(cacheKey(dir, item.id)) ?? {};
      const fact = item.request && typeof item.request.fact === 'string' ? item.request.fact.slice(0, 300) : '';
      if (item.ignored) return { id: item.id, status: 'ignored', detail: item.ignored };
      const result = item.result && isTrustedResult(dir, item.id, env) ? item.result : null;
      // Pages used: collected pages and failed attempts (#321).
      if (result) return { id: item.id, fact, status: result.status,
        pages: (Number.isInteger(result.pages) ? result.pages : 0) + (Number.isInteger(result.failed) ? result.failed : 0),
        detail: redact(result.status === 'refused' ? (result.problems ?? []).join('; ') : String(result.detail ?? result.unknown ?? '')),
        output: redact(run.output ?? ''), git: redact(run.git ?? '') };
      return { id: item.id, fact, status: run.status ?? 'queued', detail: redact(run.detail ?? ''), pages: run.pages ?? 0,
        output: redact(run.output ?? ''), git: redact(run.git ?? '') };
    });
    return {
      settings: state.settings,
      spent: state.spent,
      paused: redact(state.paused),
      // A meter the kit cannot read is named here, where the panel shows BLOCKED (F2, as `cycle`).
      blocked: redact([blocked(), state.problem, stuck.get(dir)].filter(Boolean).join('; ')),
      busy,
      lastCheck,
      folder: posix(path.join(dir, REQUESTS_DIR)),
      requests,
      notes: notes.map((line) => redact(line)),
    };
  }

  /**
   * (Re)arm the timer from the settings; off clears it. A meter the kit cannot read keeps a timer, at
   * the default interval: each check says why it starts nothing, and the first after the repair
   * runs as the repaired file says (F2).
   */
  function schedule() {
    if (timer) clearInterval(timer);
    timer = null;
    const { settings, problem } = readAutoCollect(env);
    if (settings.mode === 'off' && !problem) return;
    timer = setInterval(() => { cycle().catch((err) => note(`cycle failed: ${err.message}`)); }, settings.intervalMinutes * 60 * 1000);
    timer.unref?.();
  }

  function resume() {
    setPaused('', env);
    note('resumed by the operator');
    return status();
  }

  return { cycle, status, schedule, resume, stop() { if (timer) clearInterval(timer); timer = null; } };
}
