// provenance.mjs - the tamper-evident fetch ledger and the collector's exclusive section.
//
// `research/raw/.fetches.jsonl` is append-only, one JSON object per line, hash-chained:
//   entrySha256 = sha256(canonical entry with entrySha256 omitted)
//   prev        = the previous entry's entrySha256, 64 zeroes at genesis
//
// The chain is tamper-EVIDENCE, not truth: it proves collection happened, never that a
// page says what a claim asserts.
//
// Every writer of the chain holds one O_EXCL lock while it does its read-modify-write
// (ADR-0020). An unlocked append is not a smaller version of the same operation - it is
// the operation with the guarantee removed.
//
// The same lock code serves a lock file of any name, with that lock's own words in its
// refusals: the daily page meter's, beside the machine config (`withLockFile`, ADR-0237).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { threadId } from 'node:worker_threads';
import {
  PATHS, GENESIS, resolve, exists, projectFile, readText, readTextOrAbsent, ensureDir, appendLine,
  canonicalJson, sha256, nowIso, writeText, ownPath, leadsOut, leadsOutRefusal, realPath, assertWritable, RENAME_RETRIES,
} from './core.mjs';
import { readLedger, ledgerOf } from './corpus.mjs';
import { rawPath, spelledOnDisk, TWO_SPELLINGS, misspellingFix } from './corpus.mjs';
import { printableLine, printsInCommand } from './render.mjs';

import { kitCommand } from './core.mjs';
// LIVENESS, not age (ADR-0025).
//
// Age alone cannot tell an abandoned lock from a live writer, and a collection run
// legitimately holds the section across many slow requests - so evicting on age evicted
// the correct holder. The real question is whether the holder still exists, and on the
// machine that wrote the lock that question has an exact answer: `kill(pid, 0)`.
//
// A holder that is alive is NEVER broken, however long it has been there. A holder whose
// process is gone is recovered at once. Only a holder we cannot ask about - a foreign
// hostname on a shared filesystem, or a stub with no pid in it - falls back to a bound,
// and the two bounds differ because the two situations do.
//
// Deliberately NOT a renewed lease: the collector is synchronous (the adapter is a
// `spawnSync`), so the event loop is blocked for exactly the stretch a renewal timer
// would need to fire. A heartbeat that cannot beat when it matters is worse than none -
// it would expire precisely during the slow fetch it exists to protect.
const STUB_STALE_MS = 30_000;
const FOREIGN_STALE_MS = 15 * 60_000;
/**
 * How long a collector waits on another's lock - and, once a page is paid for, on the files another program holds between
 * its fetch and its entry, in all (`appendFetch`, `collectOne`'s `stretchWaits`).
 */
export const LOCK_WAIT_MS = 120_000;
const held = new Map(); // the lock file, resolved -> { token, depth }

/**
 * The locks this module's releases could not remove: the lock file, resolved -> the nonces of the
 * acquisitions left in it. A lock naming one of them is this module's own leftover: its next
 * acquisition recovers it (`lockRecoverable`), and `leave` tries its removal again meanwhile, so no
 * other process waits on it for as long as this one takes no lock (round 3 of the phase-2 review of
 * the locks, 2026-11-10, F3). A lock naming this pid with any other nonce - another thread's, another
 * copy of this module loaded in the same process, a process before this one with the same number - is
 * judged as any live holder is (the phase-2 review of the locks, 2026-11-09, F3; ADR-0237's amendment).
 */
const leftBehind = new Map();

/** Windows' answers for a file another program holds open: a moment's refusal, tried again. */
const HELD_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** How many times a refused release tries again: waits of 20 ms doubling, about 0.6 s in all, as `renameRetrying`'s. */
const RELEASE_RETRIES = 5;

/**
 * When the process whose release left a lock tries its removal again, while the event loop is free: after
 * half a second, the waits doubling to five seconds, half the meter's wait, so a write another process
 * starts once the other program has let go of the file finds the lock gone within its own wait.
 */
const LEFTOVER_FIRST_MS = 500;
const LEFTOVER_MOST_MS = 5_000;

/**
 * What a lock's refusals say: whose lock it is, what did not happen, who writes it, and why a live
 * holder is waited on. The collector's by default; another lock passes its own to `withLockFile`, and a
 * caller of the collector's lock that is no collection run its own outcome to `withLock`.
 * The outcome is true at any page: a run that gave up waiting on another collector's lock once it had
 * collected pages said "Nothing was collected." beside the pages it had printed as collected, and the
 * queue's pause quoted it beside the pages charged (the phase-2 review of the locks, round 9,
 * 2026-11-15, F9). Each page a run collects is written whole under its own section, so it is kept.
 */
const COLLECTOR_WORDS = Object.freeze({
  lock: "the collector's lock",
  section: "the collector's exclusive section",
  outcome: 'Nothing more was collected; what this run collected before is kept.',
  holder: 'collector',
  slow: 'a long collection',
});

// ---------------------------------------------------------------- hashing

/** The entry hash: canonical JSON of the entry with `entrySha256` and `line` omitted. */
export function entryHash(entry) {
  const { entrySha256, line, ...rest } = entry;
  return sha256(canonicalJson(rest));
}

export function hashText(text) {
  return sha256(Buffer.from(text, 'utf8'));
}

/**
 * Did git's smudge filter do this? Folding CRLF back to LF either reproduces the
 * recorded hash or it does not - so a genuinely tampered capture stays `modified`.
 */
export function isLineEndingRewrite(bytes, recordedHash) {
  if (!recordedHash) return false;
  return unsmudgedHash(bytes) === recordedHash;
}

const CRLF = Buffer.from([13, 10]);

/**
 * The hash these bytes would have with git's autocrlf smudge undone, or null when they hold no
 * CRLF: what `isLineEndingRewrite` compares with the recorded hash. `verifyLedger` takes it once
 * for each file, however many entries name the file (ADR-0220), and bytes holding no CRLF are not
 * decoded at all.
 */
function unsmudgedHash(bytes) {
  if (Buffer.isBuffer(bytes) && !bytes.includes(CRLF)) return null;
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  if (!text.includes('\r\n')) return null;
  // CRLF only, deliberately NOT core's `foldLineEndings` (2026-10-03): the question here is
  // whether git's autocrlf smudge explains the mismatch, and that smudge turns LF into CRLF
  // and nothing else. A capture written before e99d0ad could hold a lone CR of the page's
  // own, hashed as such; folding it too would turn a true "rewritten on checkout" into a
  // false "altered after fetch".
  return hashText(text.replace(/\r\n/g, '\n'));
}

// ---------------------------------------------------------------- the exclusive section

function lockFile(root) {
  return resolve(root, PATHS.lock);
}

function lockAge(file) {
  try {
    return Date.now() - fs.statSync(file).mtimeMs;
  } catch {
    return Infinity;
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Acquire with `flag: 'wx'` so the kernel refuses a second creator. Staleness is judged
 * only AFTER EEXIST proves someone holds the file, and a fresh lock naming no pid - the
 * window O_EXCL leaves between create and write - is waited for, never broken.
 *
 * VERIFIED, AND CONDITIONAL. Measured 2026-09-22 rather than assumed: 24 processes racing
 * to create one path produced exactly one winner and 23 `EEXIST`, on win32 / Node v24.20.0.
 *
 * The condition is the part ADR-0020 never stated, and it comes from Node's own reference:
 * **"The exclusive flag might not work with network file systems."** So this lock is sound
 * on a local filesystem and is NOT promised over NFS or SMB - and nothing here detects
 * which one it is standing on. A project directory on a network share could admit two
 * collectors to the section at once, which is the one failure the hash chain cannot repair,
 * because both would be appending validly.
 *
 * Not fixed here, because detecting the filesystem type portably is a larger change than
 * the risk currently justifies, and guessing would be worse than saying so. Evidence and
 * the full caveat: `docs/decisions/2026-09-22-wx-lock/`.
 */
/** Is this process still alive? Signal 0 asks the kernel without delivering anything. */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means it exists and belongs to somebody else - alive for our purposes.
    return err.code === 'EPERM';
  }
}

/**
 * May this holder be broken?
 *
 *   same host, pid alive  -> NEVER. However old the lock is, somebody is using it.
 *   same host, pid gone   -> yes, at once. It crashed.
 *   another host          -> only after a generous bound; we cannot ask, so we wait.
 *   no pid at all         -> a stub from a crash or the create/write window; a short bound.
 *
 * And one rule before them, the only one that asks this module's own memory: a lock naming this
 * process and an acquisition whose release this module could not finish is its own leftover, and
 * recoverable at once. Its pid is alive - it is this process - so the first rule held it shut for
 * as long as the process lived: the panel takes the meter's lock again and again for days, and a
 * release another program refused (a scanner, a sync client) left every later meter write waiting
 * on itself and refused (the phase-2 review of the locks, 2026-11-09, F3). Only the nonce proves it:
 * the pid alone is also another thread's, or another copy of this module's in the same process.
 */
export function lockRecoverable(file, holder) {
  if (holder && holder.pid === process.pid && holder.host === os.hostname()
    && leftBehind.get(path.resolve(file))?.has(holder.nonce)) {
    return { recoverable: true, why: `pid ${holder.pid} is this process, and its own release left this lock behind` };
  }
  const since = lockAge(file);
  if (!holder || !Number.isInteger(holder.pid)) {
    return since > STUB_STALE_MS
      ? { recoverable: true, why: `a holder with no pid, untouched for ${Math.round(since / 1000)}s` }
      : { recoverable: false, why: 'a holder with no pid, possibly mid-write' };
  }
  if (holder.host === os.hostname()) {
    // ADR-0025, and it is load-bearing: a live holder is NEVER broken, however old the
    // lock is. Age-based eviction was tried and rejected because a collection legitimately
    // holds the section across many slow requests, so evicting on age evicted the CORRECT
    // holder and interleaved two collectors.
    //
    // A 2026-09-21 audit proposed a bound here for pid reuse - a dead collector whose
    // number the OS later handed to an unrelated process leaves a lock that reads as held
    // forever. The concern is real and the remedy is not eviction: any bound short enough
    // to catch a reused pid is short enough to evict a long run, which is the worse
    // failure and the one this decision already weighed. `test/concurrency.test.mjs`
    // backdates a live lock six hours and requires it to survive.
    //
    // So pid reuse is made DIAGNOSABLE instead, in the timeout message below.
    return pidAlive(holder.pid)
      ? { recoverable: false, why: `pid ${holder.pid} is alive` }
      : { recoverable: true, why: `pid ${holder.pid} is gone` };
  }
  return since > FOREIGN_STALE_MS
    ? { recoverable: true, why: `held by ${holder.host}, untouched for ${Math.round(since / 60_000)}m` }
    : { recoverable: false, why: `held by ${holder.host}, which this machine cannot ask about` };
}

/** The holder a lock file names, or null when what it holds does not parse. */
function readHolder(file) {
  try {
    return JSON.parse(readText(file, ''));
  } catch {
    return null;
  }
}

/**
 * What stands at a lock's path, its link not followed: `'file'`, `'directory'`, `'symbolic link'`,
 * `'named pipe'`, `'socket'` or `'device'`, and null when nothing does. A lock is a file, and
 * `acquire` refuses anything else at once (independent audit 2026-11-04, FP-051 (E-8)). A path that
 * cannot be looked at for another reason reads as a file, and the holder's own read decides, as it
 * did before the look.
 */
export function lockKind(file) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (err) {
    return err.code === 'ENOENT' ? null : 'file';
  }
  if (stat.isFile()) return 'file';
  if (stat.isDirectory()) return 'directory';
  if (stat.isSymbolicLink()) return 'symbolic link';
  if (stat.isFIFO()) return 'named pipe';
  if (stat.isSocket()) return 'socket';
  return 'device';
}

/**
 * Create `file` with `wx` and write `token` into it: the lock, and a recovery's claim. A write that
 * fails (a full disk) must not leak the descriptor or leave the EMPTY file just created, which the
 * next run would find as a lock it cannot read (2026-09-28). It is ours - 'wx' made it - so removing
 * it races with nobody.
 */
function createExclusive(file, token) {
  const fd = fs.openSync(file, 'wx');
  try {
    fs.writeSync(fd, JSON.stringify(token));
  } catch (writeErr) {
    try { fs.closeSync(fd); } catch { /* already gone */ }
    try { fs.unlinkSync(file); } catch { /* already gone */ }
    throw writeErr;
  }
  fs.closeSync(fd);
}

/**
 * Remove a file this process may remove; true once it is gone. Windows refuses to remove a file that
 * another program holds open without sharing its deletion - EBUSY, measured 2026-11-09 against a
 * .NET handle, where a handle Node opened shares it and the name goes at once - which a sync client
 * or a scanner does for a moment, so EBUSY and EPERM are tried again, `tries` times in all.
 */
function removeQuietly(file, tries = 1) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      fs.unlinkSync(file);
      return true;
    } catch (err) {
      if (err.code === 'ENOENT') return true;
      if (attempt >= tries || (err.code !== 'EBUSY' && err.code !== 'EPERM')) return false;
      sleep(20);
    }
  }
}

/**
 * The start of every recovery claim's name beside `lock` - a lock's path or its name: then comes its
 * writer's nonce. A claim is machine-local state as the lock is (ADR-0226): the template's ignore
 * rules name it beside the lock, the producer never packages one and the validator refuses one,
 * each by this prefix.
 */
export function recoveryClaimPrefix(lock) {
  return `${lock}.recover-`;
}

/**
 * Remove a lock judged stale, inside a second exclusive step, so that two contenders that judged
 * one dead holder cannot both act on it (independent audit 2026-11-04, U01; ADR-0226).
 *
 * `acquire` read the holder, judged it and unlinked the PATH, with nothing between the judgement
 * and the act. Two contenders judged one dead holder; the first unlinked it and took a fresh lock;
 * the second's unlink, decided before that lock existed, deleted it - and both were inside the
 * section. A second read before the unlink only moves that window, as ADR-0020 (C2) says of every
 * added condition, so the removal is made exclusive by its shape:
 *
 *   1. the contender writes a CLAIM of its own beside the lock, `<lock>.recover-<nonce>`, with wx;
 *   2. then it looks for every other claim. One whose writer may be alive - judged by
 *      `lockRecoverable`, as a holder is - is a recovery under way: it stands back, and the claim
 *      is the `blocker`. Two that each wrote a claim before either looked both stand back, and
 *      the caller's random pause parts them; two cannot both miss each other, because the second
 *      to write looked after the first had written;
 *   3. alone, it reads the holder again, judges it again, and removes the lock only if it is still
 *      recoverable. Nothing else can remove it meanwhile: a gone holder does not release, and every
 *      other recovery stands back from this claim until it is removed, after the lock.
 *
 * A claim names its writer as a lock does, so one left by a process that died is judged by the same
 * rules - at once when its pid is gone, after the stub bound when it names none - and removed by
 * the next recovery. Its name is its writer's alone, so removing a dead one can never remove a live
 * one: the recovery's own crash recovery holds no check-then-act. One this thread left itself, when
 * its removal failed, is removed too: the step runs to its end before `acquire` goes on, so one
 * thread never has two claims under way.
 *
 * For any lock the kit takes with `wx`, not only the collector's: the daily page meter's
 * (independent audit 2026-11-04, FP-052 (E-9)) takes it through `withLockFile` (ADR-0237). Returns
 * `{ freed: true }` when the path is to be tried again at once - the holder removed here, gone
 * already, or no longer a file, which the caller's own look then refuses - and
 * `{ freed: false, why, blocker }` when the caller is to wait: `blocker` is `{ file, holder, claim }`,
 * the claim recovering it or the holder found in the lock's place. A claim that cannot be written,
 * a folder that cannot be read and a lock that cannot be removed throw the system's own error, for
 * the caller to word.
 */
export function recoverStaleLock(file) {
  const dir = path.dirname(file);
  const prefix = recoveryClaimPrefix(path.basename(file));
  const self = { pid: process.pid, host: os.hostname(), thread: threadId, nonce: crypto.randomBytes(8).toString('hex'), at: nowIso() };
  const own = `${prefix}${self.nonce}`;
  createExclusive(path.join(dir, own), self);
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(prefix) || name === own) continue;
      const other = path.join(dir, name);
      const writer = readHolder(other);
      const left = writer?.pid === self.pid && writer?.host === self.host && writer?.thread === self.thread;
      if (!left) {
        const verdict = lockRecoverable(other, writer);
        if (!verdict.recoverable) {
          return { freed: false, why: `another process is recovering it: ${verdict.why}`, blocker: { file: other, holder: writer, claim: true } };
        }
      }
      removeQuietly(other);
    }
    if (lockKind(file) !== 'file') return { freed: true };
    const holder = readHolder(file);
    const verdict = lockRecoverable(file, holder);
    if (!verdict.recoverable) return { freed: false, why: verdict.why, blocker: { file, holder, claim: false } };
    try {
      fs.unlinkSync(file);
    } catch (err) {
      // Already gone is not a failure: the path is free, and the next open takes it or finds who did.
      if (err.code !== 'ENOENT') throw err;
    }
    return { freed: true };
  } finally {
    removeQuietly(path.join(dir, own), 5);
  }
}

/**
 * The command that removes `file` - `<verb> "<file>"` - or null where no command can name it as it is: every shell the
 * kit names must read the path in plain double quotes as the path (`printsInCommand`, its names joined by `/` to ask),
 * and its last name, where another process chose it (a recovery claim's), must hold nothing `printableLine` escapes, as
 * the refusal prints that name escaped. The project's folder in the path is the operator's own and prints as it is
 * (decision 5; its printers keep the working folder as given), so a folder spelled with a zero-width space is named as
 * the one on disk; escaped, the printed `rmdir` reached no file and the lock stayed (the phase-2 review of the CLI output
 * and escaping, round 2, 2026-11-13, finding 4; ADR-0218, amended 2026-11-13).
 *
 * The verb is the one for `kind`, what is at the path: `rm -r` for a directory and `rm` for anything else, and on Windows
 * cmd.exe's and PowerShell's - `rmdir` for a directory or a link to a folder, which it removes without its target, `del`
 * for anything else - beside sh's, the path's names joined by `/`: in Git for Windows' bash, an agent's tool, `del` is no
 * command, and the lock stayed (round 3 of that review, 2026-11-14, finding 8; ADR-0273).
 *
 * For a folder the words say what each does with one that holds anything, the one a clone can ship there (git tracks no
 * empty folder): sh's `rm -r` removes it with what it holds; cmd.exe's `rmdir` refuses it ("You can't delete a
 * directory that contains files", Microsoft's rmdir reference, which names /s for a tree); and PowerShell's, an alias of
 * Remove-Item, asks first ("When you try to delete a folder that contains items without using the Recurse parameter,
 * the cmdlet prompts for confirmation", Remove-Item's reference for Windows PowerShell 5.1), and a PowerShell that cannot
 * ask, an agent's tool, removed nothing. The line named the two as shells the command runs in (the phase-2 review of the
 * CLI output and escaping, round 4, 2026-11-15, finding 5). No `/s` is printed: PowerShell, where `rmdir` is
 * Remove-Item, reads it as a path (FP-051, `notALockFile`).
 */
function removal(file, kind = 'file') {
  const name = path.basename(file);
  const slashed = file.split(path.sep).join('/');
  if (!printsInCommand(slashed) || printableLine(name) !== name) return null;
  const sh = kind === 'directory' ? 'rm -r' : 'rm';
  if (process.platform !== 'win32') return `${sh} "${file}"`;
  const verb = kind === 'directory' || (kind === 'symbolic link' && pointsAtFolder(file)) ? 'rmdir' : 'del';
  const folder = kind === 'directory'
    ? ' - cmd.exe\'s rmdir removes the folder only once it is empty, and PowerShell\'s asks first where it holds anything, and removes nothing where it cannot ask'
    : '';
  return `${verb} "${file}" in cmd.exe or PowerShell, or ${sh} "${slashed}" in sh (Git Bash)${folder}`;
}

// What a refusal says where `removal` names no command.
const NO_COMMAND = ' (no command is printed for it: a shell, or the terminal, would read part of its path as something else)';

/**
 * A lock judged stale that could not be removed: LOCK_STUCK, with the command that removes it. On POSIX the command left
 * the path unquoted, so a project path holding a space (`My Project`) split it into two operands - the first word's file
 * removed where it is one, and the lock left (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13,
 * finding 6); it is quoted as `notALockFile`'s and `heldRefusal`'s are.
 */
function stuckRefusal(file, why, err, words = COLLECTOR_WORDS) {
  const remove = removal(file);
  const stuck = new Error(
    `${words.lock} looks stale (${printableLine(why)}) but could not be removed (${err.code}): ${file}. ${words.outcome}\n`
    + `No ${words.holder} is holding it, so remove it by hand${remove ? `: ${remove}` : NO_COMMAND}`,
  );
  stuck.code = 'LOCK_STUCK';
  return stuck;
}

/**
 * Something other than a file where the lock goes: LOCK_STUCK at once, with the command that removes
 * what it is (independent audit 2026-11-04, FP-051 (E-8)). No `rmdir /s`: PowerShell, where `rmdir`
 * is `Remove-Item`, reads the `/s` as a path.
 */
function notALockFile(file, kind, words = COLLECTOR_WORDS) {
  const remove = removal(file, kind);
  const refusal = new Error(
    `${words.lock} is a ${kind}, not a lock file: ${file}. ${words.outcome}\n`
    + `A ${words.holder} only ever writes a file there, so no ${words.holder} made this ${kind} and none will remove it. `
    + `Look at it, then remove it by hand${remove ? `: ${remove}` : NO_COMMAND}`,
  );
  refusal.code = 'LOCK_STUCK';
  return refusal;
}

function pointsAtFolder(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The wait ran out: LOCK_HELD, naming what was waited on - the lock's holder, or another process's
 * recovery of it.
 *
 * Names pid reuse explicitly, because the operator is the only one who can tell. `pidAlive` asks
 * whether a process with that NUMBER exists, not whether it is the one that took the lock - and
 * operating systems reuse numbers. A collector that died and whose pid was later handed to an
 * unrelated process leaves a lock that reads as held forever, and nothing in a bare "still held"
 * message would suggest the holder is now a text editor.
 *
 * Eviction is deliberately NOT the answer (ADR-0025): any bound short enough to catch a reused pid
 * would evict a legitimately long collection, which is worse. So the message hands over the one
 * check a person can make and a machine cannot. A recovery waited on is named by its claim, and the
 * remedy is the claim, never the lock: a live recovery that resumed after the lock was deleted by
 * hand and taken again would remove the new one.
 *
 * Coded, so an entrypoint can tell a refusal the kit wrote from a bug: this message already carries
 * the diagnosis, the pid check and the remedy, and re-throwing it as an uncaught error buried all
 * three under a stack trace (found 2026-10-01).
 *
 * A holder naming THIS process is no reused number to look up: it is this process, and the lock is
 * not this step's - another thread's, another copy of this module's, or a process before this one
 * that had the same number. The words say so, and that a restart or the deletion is the remedy,
 * where they sent the panel's operator to look up the panel's own pid as a reused one (the phase-2
 * review of the locks, 2026-11-09, F3). A lock this module's own release left is not waited on at
 * all: `lockRecoverable` recovers it.
 *
 * A lock whose words say what a live holder on this host most likely is (`words.live`: the meter's)
 * names that holder alive first, and waiting or its restart as the remedy; the check for a reused pid
 * comes after. The meter's lock is held for milliseconds, so one held through the whole wait is most
 * likely another panel's, which its release left when another program refused the removal, and which
 * that panel now removes itself (`leave`); the words named that live panel's pid as possibly reused,
 * and the deletion as the remedy (round 3 of the phase-2 review of the locks, 2026-11-10, F3).
 */
function heldRefusal(file, why, blocker, words = COLLECTOR_WORDS) {
  const what = blocker.claim ? 'recovery claim' : 'lock';
  const pid = blocker.holder?.pid;
  const own = Boolean(pid) && pid === process.pid && blocker.holder?.host === os.hostname();
  const live = Boolean(words.live) && !own && !blocker.claim && Number.isInteger(pid) && blocker.holder?.host === os.hostname();
  const age = Math.round(lockAge(blocker.file) / 60_000);
  // What the lock file and a claim's name hold is quoted as one line: they are another process's words - another
  // host's, in a folder a sync tool shares, or a file a cloned corpus carried - and research and decompose print this
  // refusal through `printableLines`, which keeps a line feed as a line end (the phase-2 review of the CLI output,
  // 2026-11-10, F1's class; ADR-0218, amended). `pid` itself is compared as it is. The claim's own name is escaped and
  // its folder, the project's, is not: escaped whole, the path the refusal told the operator to delete was not there
  // (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 4). A command names it only where
  // `removal` can, and the look-up only a pid that is a number, the one a lock records. The look-up is one command for every
  // shell: `tasklist -FI`, as tasklist reads a switch after `-` as after `/` (`tasklist -?` prints its help), where Git
  // Bash turned the `/FI` printed before into a path, and tasklist refused it; and `ps`'s `comm`, which procps-ng's and
  // the BSDs' ps both name, where `lastcomm` is in neither's list of keywords (the phase-2 review of the CLI output and
  // escaping, round 3, 2026-11-14, finding 8; ADR-0273).
  const shownPid = printableLine(String(pid));
  const claimed = `${path.dirname(blocker.file)}${path.sep}${printableLine(path.basename(blocker.file))}`;
  const removed = removal(blocker.file);
  const remove = removed ? `: ${removed}` : NO_COMMAND;
  const look = !Number.isInteger(pid) ? null
    : process.platform === 'win32' ? `tasklist -FI "PID eq ${pid}"` : `ps -p ${pid} -o pid,comm,args`;
  const refusal = new Error(
    `${words.section} is still held (${printableLine(why)}): ${file}. ${words.outcome}\n`
    + (blocker.claim ? `The lock looks stale, and another process's recovery of it is under way: ${claimed}\n` : '')
    + `The ${what} is ${age}m old.\n`
    + (own
      ? `Pid ${pid} is this process itself, and the ${what} is not this step's: another thread or another copy of the kit in this process took it or left it, or a process before this one had the same number.\n`
        + `Restart this process - a ${what} whose pid is gone is recovered at once - or delete the ${blocker.claim ? 'claim, not the lock' : 'lock file'}${remove}`
      : live
        ? `${words.live(pid)}\n`
          + `To see which process it is: ${look}\n`
          + `If it is not a fetchproof process, the one that took the lock has ended and its number now belongs to another program: delete the lock file${remove}`
        : (pid
          ? `If pid ${shownPid} is not a fetchproof run, its number has been REUSED and the ${what} is stale${look ? `:\n  ${look}` : '.'}\n`
            + `A live pid is never evicted automatically, because ${words.slow} looks identical to a hung one.\n`
          : '')
        + (blocker.claim
          ? `If that recovery is genuinely gone, delete its claim, not the lock: ${claimed} - the next run recovers the lock itself.`
          : 'If that holder is genuinely gone, delete the lock file.')),
  );
  refusal.code = 'LOCK_HELD';
  return refusal;
}

function acquire(file, { waitMs = LOCK_WAIT_MS, words = COLLECTOR_WORDS } = {}) {
  ensureDir(path.dirname(file));
  const token = { pid: process.pid, host: os.hostname(), nonce: crypto.randomBytes(8).toString('hex'), at: nowIso() };
  // `waitMs` is a test seam in the same spirit as `materializeIndex`'s injectable git: the
  // wait is 120 s, and a refusal that can only be reached by waiting it out is a refusal no
  // test can afford to pin. Nothing outside the suite passes it to `withLock`; the meter's
  // lock passes its own, shorter wait to `withLockFile` (ADR-0237).
  const deadline = Date.now() + waitMs;
  // The creates Windows refused in a row (below).
  let refused = 0;
  for (;;) {
    try {
      createExclusive(file, token);
      // Made here with `wx`: whatever an earlier release of this module left at the path is gone.
      leftBehind.delete(path.resolve(file));
      return token;
    } catch (err) {
      // Windows refuses a create at a name whose file is being deleted that moment - another collector's release, between
      // its delete and its handle's close - with EPERM, where a moment later the name is free: thrown, a run beside
      // another was refused as a folder "read-only or locked" (the phase-2 review of the locks, round 9, 2026-11-15, F6).
      // Tried again as a held rename is, waits of 20 ms doubling, within the wait; a folder that refuses the create for
      // good is still refused, after about 0.6 s. Anywhere else those codes are a real refusal.
      if (process.platform === 'win32' && (err.code === 'EPERM' || err.code === 'EACCES') && refused < RENAME_RETRIES && Date.now() <= deadline) {
        sleep(20 * 2 ** refused);
        refused += 1;
        continue;
      }
      if (err.code !== 'EEXIST') throw err;
    }
    refused = 0;

    // What stands at the path is looked at before what it says (independent audit 2026-11-04,
    // FP-051 (E-8)). A directory there read as a holder naming no pid - `readText` reads only a
    // regular file - so the stub rule waited the whole 120 s on it as "possibly mid-write", and
    // once it was 30 s old its removal failed (EPERM) with a `del` that cannot remove a directory.
    const kind = lockKind(file);
    if (kind === null) continue; // released since the open: the next open takes it or finds who did
    if (kind !== 'file') throw notALockFile(file, kind, words);
    const holder = readHolder(file);

    // An unidentifiable holder reaches the staleness test too. It used to be waited on
    // forever: the branch that could not read a pid never got there, so an abandoned
    // empty lock timed out instead of being recovered.
    const judged = lockRecoverable(file, holder);
    let { why } = judged;
    let blocker = { file, holder, claim: false };
    if (judged.recoverable) {
      let outcome;
      try {
        outcome = recoverStaleLock(file);
      } catch (err) {
        // A lock this process has judged stale and CANNOT remove. A removal that failed used to
        // fall through to `continue`, which skipped both the deadline check and the sleep, so the
        // run spun forever: a whole core, nothing printed, no exit, and not even reachable by
        // `--report-on-signal`, because a synchronous loop never returns to the event loop (found
        // 2026-10-01, break-test: a read-only research/raw holding a stale lock, and a
        // .fetches.lock that is a DIRECTORY, each hung until they were killed from outside -
        // 250 s and 8 s measured, at 100% of a core).
        throw stuckRefusal(file, why, err, words);
      }
      if (outcome.freed) continue;
      ({ why, blocker } = outcome);
    }

    if (Date.now() > deadline) throw heldRefusal(file, why, blocker, words);
    // Two recoveries that saw each other's claims both stood back; a pause of its own parts them.
    sleep(blocker.claim ? 10 + Math.floor(Math.random() * 90) : 50);
  }
}

function release(file, token) {
  // Ownership must be POSITIVELY confirmed. An unreadable lock is not permission to
  // remove one.
  //
  // This read `if (holder && holder.nonce !== token.nonce) return;` - so a lock that
  // failed to parse fell through to the unlink. That is the dangerous case, not the
  // harmless one: while this process worked, its lock could have been truncated, then
  // recovered as stale by a second collector, which acquired its OWN lock. Releasing
  // here would delete that second collector's lock, and a third could then enter the
  // section beside it - duplicate sequence numbers, conflicting ledger appends, a torn
  // chain.
  //
  // Failing to release is the safe direction: the lock is left behind and the existing
  // staleness path recovers it. Deleting someone else's is not recoverable.
  //
  // Tried again on EBUSY, EPERM and EACCES, because a lock left by a process that goes on living
  // names a pid that is alive: the meter's lock is taken again and again by the panel, which runs
  // for days, and every later write would wait on it (ADR-0237). Each try reads the holder again
  // first. A claim's name is its writer's alone; a lock's path is anyone's: between two tries a
  // contender on another host may have recovered this lock as stale (ADR-0025's bound for a host it
  // cannot ask) and taken its own, and a try on the first reading would delete that one.
  //
  // A READ refused that way is a refused removal too, tried again: a program holding the file
  // without sharing reads made the reading fail, and a failed reading returned at once, without a
  // single removal. The tries are waits of 20 ms doubling, about 0.6 s in all, as a held rename's
  // are, where five 20 ms tries gave up after about 100 ms (the phase-2 review of the locks,
  // 2026-11-09, F3). A release that still cannot confirm the lock gone records this acquisition's
  // nonce in `leftBehind`, and this module's next acquisition of the file recovers that lock, and
  // only that one, inside a recovery claim (`lockRecoverable`); meanwhile this process tries the
  // removal again itself, while its event loop is free (`leave`, round 3 of that review, F3).
  for (let attempt = 0; ; attempt += 1) {
    let refused = false;
    const kind = lockKind(file);
    if (kind === null) return; // gone: nothing of this acquisition's is left
    if (kind !== 'file') return; // no acquisition makes anything but a file: never removed here
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return;
      if (!HELD_CODES.has(err.code)) return leave(file, token);
      refused = true;
    }
    if (!refused) {
      let holder = null;
      try { holder = JSON.parse(text); } catch { /* no holder: not positively this acquisition's */ }
      if (!holder || holder.nonce !== token.nonce) return;
      try {
        fs.unlinkSync(file);
        return;
      } catch (err) {
        if (err.code === 'ENOENT') return;
        if (!HELD_CODES.has(err.code)) return leave(file, token);
      }
    }
    if (attempt >= RELEASE_RETRIES) return leave(file, token);
    sleep(20 * 2 ** attempt);
  }
}

/**
 * Remember that the acquisition `token` may still stand in `file`: the next acquisition here recovers it,
 * and this process tries the removal again meanwhile, once its event loop is free (`removeLeftover`).
 *
 * Only this process's next acquisition recovered such a lock, and every other process waited on it: a
 * live pid on this host is never recovered (ADR-0025). A panel that had nothing to collect made no meter
 * write, so a lock its release left - another program holding the file without sharing its deletion -
 * stood for as long as that panel idled, and every meter write of another panel on the machine config
 * waited out its 10 s and was refused (round 3 of the phase-2 review of the locks, 2026-11-10, F3;
 * ADR-0237's amendment of that day). The timer keeps no process alive.
 */
function leave(file, token, wait = LEFTOVER_FIRST_MS) {
  const key = path.resolve(file);
  if (!leftBehind.has(key)) leftBehind.set(key, new Set());
  leftBehind.get(key).add(token.nonce);
  const timer = setTimeout(() => {
    if (!leftBehind.get(key)?.has(token.nonce)) return; // recovered by an acquisition since, which forgot it
    if (removeLeftover(key, token)) forget(key, token);
    else leave(key, token, Math.min(wait * 2, LEFTOVER_MOST_MS));
  }, wait);
  timer.unref?.();
}

/**
 * One try at removing the lock acquisition `token` left in `file`, as `release` tries, never waiting:
 * true once nothing of that acquisition stands there - removed, gone, or the path holding another
 * holder or something other than a file, which is never removed here - and false while the removal or
 * the reading is refused, to be tried again. A section is synchronous, so this never runs inside one.
 */
function removeLeftover(file, token) {
  if (lockKind(file) !== 'file') return true;
  let holder = null;
  try {
    holder = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return true;
    if (err instanceof SyntaxError) return true; // no holder: not positively this acquisition's, as `release` reads it
    return false;
  }
  if (!holder || holder.nonce !== token.nonce) return true;
  try {
    fs.unlinkSync(file);
    return true;
  } catch (err) {
    return err.code === 'ENOENT';
  }
}

/** The acquisition `token` no longer stands in `file`: drop it from what this module left. */
function forget(file, token) {
  const nonces = leftBehind.get(file);
  if (!nonces) return;
  nonces.delete(token.nonce);
  if (!nonces.size) leftBehind.delete(file);
}

/** The section of one lock file, reentrant in this thread; `options` go to `acquire`. */
function exclusive(file, fn, options) {
  const key = path.resolve(file);
  const current = held.get(key);
  if (current) {
    current.depth += 1;
    try { return fn(); } finally { current.depth -= 1; }
  }

  const token = acquire(file, options);
  held.set(key, { token, depth: 1 });

  try {
    return fn();
  } finally {
    const entry = held.get(key);
    if (entry) {
      entry.depth -= 1;
      if (entry.depth <= 0) {
        held.delete(key);
        release(file, token);
      }
    }
  }
}

/**
 * Reentrant in-process: an append inside a run that already holds the lock reuses it.
 *
 * The section is held for as long as `fn` runs, so the whole of one page's journey (cache
 * decision, capture write, ID allocation, ledger append, row updates) sits inside ONE
 * boundary. A slow fetch never looks like a crash, because what is asked is whether the
 * holder still EXISTS, not how long it has been there.
 *
 * The lock is a file the kit writes in the project, judged by the kit's one rule before it is made (`ownPath`, ADR-0270):
 * with research/raw leading out of the project the collector made its lock in the folder the link named, and removed it,
 * before its own judgement of research/raw refused the page (the phase-2 review of the locks, round 8, 2026-11-15: the
 * class of the two writers it found outside its task). Judged where it is made: its folder, and the name itself where
 * something other than a lock file stands at it - a link, a folder - which no collector makes there. A lock file at the
 * name is another collector's, which it removes the moment it releases it: resolved then, the release was read as a link
 * that names nothing, or as a file outside the project where the system named the place it parks a deleted file, and the
 * run was refused LINK_OUT, with nothing to remove (the phase-2 review of the locks, round 9, 2026-11-15, F5). A plain file
 * in a folder of the project is the project's own; nothing about it needs resolving.
 *
 * `outcome` is what did not happen, for a caller that is no collection run - the render, the ledger's repair and
 * rebuild, the prior's registration - in place of the collector's words, which speak of what the run collected (round 9,
 * F9).
 */
export function withLock(root, fn, { waitMs, outcome } = {}) {
  const file = lockFile(root);
  const kind = lockKind(file);
  if (kind !== null && kind !== 'file') ownPath(root, file);
  const judged = leadsOut(root, path.dirname(file));
  if (judged) throw leadsOutRefusal(root, file, judged);
  return exclusive(file, fn, { waitMs, words: outcome ? { ...COLLECTOR_WORDS, outcome } : COLLECTOR_WORDS });
}

/**
 * `withLock` for the lock file `file`, whatever its name and folder (independent audit 2026-11-04,
 * FP-052 (E-9); ADR-0237): the same `wx` acquisition, ADR-0025's four rules for its holders, the
 * recovery claim for a stale one (ADR-0226), the refusal of a path that is not a file, and a
 * release only of what this acquisition made. `words` are that lock's, for its refusals - the
 * shape of `COLLECTOR_WORDS` - and `waitMs` its wait, 120 s when not given. `fn` runs synchronously
 * inside the section: a section held across an await would be entered again, in this process, by
 * whatever ran meanwhile.
 */
export function withLockFile(file, fn, { waitMs, words } = {}) {
  return exclusive(file, fn, { waitMs, words });
}

/** Does this process currently hold the section for that project? */
export function holdsLock(root) {
  return held.has(path.resolve(lockFile(root)));
}

// ---------------------------------------------------------------- append

/**
 * Append one fetch to the chain. `seq` and `prev` are derived from the ledger as read
 * UNDER the lock, which is the whole reason the lock exists.
 */
/**
 * The chain's own links - seq, prev, entrySha256 - over parsed entries, without reading a
 * capture: what `verifyLedger` checks first, and what `assertAppendable` refuses on.
 */
export function chainProblems(entries) {
  const problems = [];
  let prev = GENESIS;
  let expected = 1;
  for (const entry of entries) {
    if (entry.seq !== expected) {
      problems.push({ rule: 'seq', line: entry.line, detail: `expected seq ${expected}, found ${entry.seq}` });
    }
    expected = (entry.seq ?? expected) + 1;

    if (entry.prev !== prev) {
      problems.push({ rule: 'prev', line: entry.line, detail: `prev does not link to entry ${entry.seq - 1}` });
    }
    const recomputed = entryHash(entry);
    if (entry.entrySha256 !== recomputed) {
      problems.push({ rule: 'entry-hash', line: entry.line, detail: `entrySha256 does not recompute for seq ${entry.seq}` });
    }
    prev = entry.entrySha256 ?? prev;
  }
  return problems;
}

/**
 * The ledger, once it is established that an entry can be recorded onto it - or a coded
 * refusal (LEDGER_DAMAGED, LEDGER_TORN_TAIL, LEDGER_CHAIN_BROKEN), each with its remedy.
 *
 * Appending onto an unfinished line welds a valid entry to a torn one: the combined line
 * then ends in a newline, so it is no longer a tail `repairLedgerTail` will touch, and the
 * paid-for fetch it recorded is unrecoverable. Appending onto a chain whose hashes no
 * longer link records a paid-for fetch that handoff and preflight will refuse with the
 * rest of the chain (ADR-0122; found 2026-10-02, break-test: the collector spent, appended
 * seq 4 onto a broken chain, and handoff refused the corpus). Never spend before
 * establishing that the result can be recorded - so `runResearch` asks this before its
 * first fetch, `collectOne` before each page's fetch, under the lock, and `appendFetch` asks
 * it again there once the page is fetched: asked by the record alone after the first page, a
 * chain another program broke between two pages was met once the next page was paid for (the
 * phase-2 review of the locks, round 10, 2026-11-27, F3; ADR-0122, amended). Its refusal says
 * what it did not do, "Nothing was appended to the ledger.": "Nothing was collected." stood
 * beside the pages the run had collected and kept.
 *
 * The ledger is read once, and one that is there and cannot be read is refused, `FILE_UNREADABLE`
 * (`readTextOrAbsent`, ADR-0252): read as no ledger at all, a reading another program refused for a
 * moment made the next entry seq 1 with the genesis `prev`, appended after the entries already there - a
 * chain broken by the kit itself - whenever the program let the append through (round 4 of the phase-2
 * review of the locks, 2026-11-10, F1's class). `waitMs` waits out a sharing violation past the reading's retry
 * (`readFileState`), for an entry recording a fetch already paid for (`appendFetch`).
 *
 * And a ledger that is not the project's own file - a link at its name or on its path leading out of the project, one
 * that names nothing, a loop - is refused before it is read, `LINK_OUT` (`ownPath`, ADR-0270): read through, a clone's
 * link passed this check, and once the page was paid for the entry was appended to the file the link named, outside the
 * project; a dangling one created that file (the phase-2 review of the locks, round 7, 2026-11-13, F1). `runResearch`
 * asks this before the first fetch, so such a ledger costs nothing.
 *
 * And a ledger this account may not write - read-only, an operator protecting the evidence or a sync or restore tool's
 * doing - is refused by the system's own refusal (`assertWritable`: EPERM, EACCES or EROFS, which `writeFailure` names):
 * only read here, it passed, the page was paid for, the append was refused, and the request failed with nothing recorded,
 * its page paid again when the builder asked again (the phase-2 review of the locks, round 8, 2026-11-15, F4).
 */
export function assertAppendable(root, { waitMs = 0, sleep: pause = sleep } = {}) {
  const file = ownPath(root, resolve(root, PATHS.ledger));
  const text = readTextOrAbsent(file, null, { waitMs, sleep: pause });
  if (text !== null) assertWritable(file, { sleep: pause });
  const ledger = ledgerOf(text);
  if (ledger.problems.length) {
    const err = new Error(
      `${PATHS.ledger} has ${ledger.problems.length} unparsed line(s) - refusing to append onto a damaged chain. `
      + `Repair it first: ${kitCommand('doctor.mjs', '--fix-arity')}`,
    );
    err.code = 'LEDGER_DAMAGED';
    err.problems = ledger.problems;
    throw err;
  }
  if (text && !text.endsWith('\n')) {
    const err = new Error(
      `${PATHS.ledger} does not end with a newline - its last line was never finished. `
      + `Repair it first: ${kitCommand('doctor.mjs', '--fix-arity')}`,
    );
    err.code = 'LEDGER_TORN_TAIL';
    throw err;
  }
  const broken = chainProblems(ledger.entries);
  if (broken.length) {
    const first = broken[0];
    // The detail quotes the entry's own seq, whatever JSON value the line holds, and research and decompose print this
    // refusal through `printableLines`, which keeps a line feed as a line end: so it is quoted as one line, and a seq of
    // "1" and a line feed no longer writes a line of its own under "research:" (the phase-2 review of the CLI output,
    // 2026-11-10, F1; ADR-0218, amended). The problem's detail itself stays as it is: verifyLedger's findings carry it.
    const err = new Error(
      `${PATHS.ledger}'s chain is broken at line ${first.line}: ${printableLine(first.detail)}${broken.length > 1 ? ` (and ${broken.length - 1} more)` : ''} - refusing to append onto it: `
      + 'every fetch recorded after the break is refused by handoff and preflight with the rest of the chain. '
      + 'The chain is tamper-evidence, and the kit cannot repair what it cannot vouch for: restore the ledger that verified '
      + `(git checkout -- ${PATHS.ledger}), or start the corpus again. Nothing was appended to the ledger.`,
    );
    err.code = 'LEDGER_CHAIN_BROKEN';
    err.problems = broken;
    throw err;
  }
  return ledger;
}

/**
 * The ledger is read under the lock and the entry chained from that reading, the append tried again as a held rename is
 * (`appendLine`'s `retry`). `fetched`, an entry recording a fetch already paid for (`collectOne`), waits out a sharing
 * violation past the first tries - of the reading and of the append - for as long as a collector waits on another's lock
 * (`LOCK_WAIT_MS`), through `sleep`: a program holding the ledger for a moment once the page was fetched - a sync client
 * reading it - left the page paid for and unrecorded, and the next run paid for it again (round 6 of the phase-2 review of
 * the locks, 2026-11-13, F1). Given up there, the page is fetched and paid for again by a later run (ADR-0240).
 *
 * `waitMs`, where given, is what is left of the budget the caller's page waits out of - a number, or a function asked
 * at each step (`collectOne`'s `stretchWaits`): the reading and the append each had the whole two minutes, so with the
 * capture's reading before them one page could wait about six (the phase-2 review of the locks, round 7, 2026-11-13, F6).
 */
export function appendFetch(root, fields, { fetched = false, sleep: pause = sleep, waitMs: given = null } = {}) {
  const budget = () => (!fetched ? 0 : typeof given === 'function' ? given() : (given ?? LOCK_WAIT_MS));
  return withLock(root, () => {
    // Validate the ledger BEFORE writing to it (the reasons are on assertAppendable).
    const ledger = assertAppendable(root, { waitMs: budget(), sleep: pause });

    const last = ledger.entries[ledger.entries.length - 1] ?? null;
    const entry = {
      seq: (last?.seq ?? 0) + 1,
      at: fields.at ?? nowIso(),
      op: fields.op ?? 'scrape',
      url: fields.url ?? '',
      type: fields.type ?? '',
      raw: fields.raw ?? '',
      bodySha256: fields.bodySha256 ?? '',
      transport: fields.transport ?? '',
      completeness: fields.completeness ?? 'unspecified',
      cmd: fields.cmd ?? '',
      prev: last?.entrySha256 ?? GENESIS,
    };
    if (fields.error) entry.error = String(fields.error);
    if (fields.omitted) entry.omitted = String(fields.omitted);
    // WHICH search provider ranked this URL, when a search is why it was fetched
    // (ADR-0027, DR-2). `transport` says who fetched the page; this says who chose it,
    // and with two providers those stopped being the same answer.
    //
    // Optional, like the two above, so every entry written before the split keeps the
    // hash it was written with - the chain covers the canonical entry, and an absent
    // field was never in it.
    if (fields.discoveredBy) entry.discoveredBy = String(fields.discoveredBy);
    if (fields.cacheState) entry.cacheState = String(fields.cacheState);   // ADR-0139
    if (fields.cachedAt) entry.cachedAt = String(fields.cachedAt);
    if (fields.source && fields.sourceSha256) {                            // ADR-0140
      entry.source = String(fields.source);
      entry.sourceSha256 = String(fields.sourceSha256);
    }
    if (fields.sourceOmitted) entry.sourceOmitted = String(fields.sourceOmitted);
    entry.entrySha256 = entryHash(entry);
    appendLine(resolve(root, PATHS.ledger), JSON.stringify(entry), { retry: true, waitMs: budget(), sleep: pause });
    return entry;
  });
}

/**
 * Overrides are unchained and go to their own log - nothing else maintains the chain. The log is the project's own file
 * or nothing is appended (`ownPath`, ADR-0270): doctor and the commit gate appended through a clone's link to the file it
 * named (the phase-2 review of the locks, round 7, 2026-11-13, F1's class).
 */
export function recordOverride(root, kind, detail = '') {
  return appendLine(ownPath(root, resolve(root, PATHS.overrides)), `${nowIso()}\t${kind}\t${detail}`);
}

// ---------------------------------------------------------------- verify

/**
 * Walk the chain and the captures behind it.
 * Problems: `ledger-unparsed`, `seq`, `prev`, `entry-hash`, `body-unmodified`
 * (each carrying `kind: 'line-endings' | 'modified'`), `raw-missing`.
 *
 * Each file is looked at once, however many entries name it - where it is, by `projectFile`,
 * then its bytes, read and hashed - and every entry is still judged against the hash it
 * recorded. The walk did both for every ENTRY, about 7 ms each on NTFS, so a ledger of 25,000
 * entries over a few dozen captures took the commit gate past the hook's 120 s watchdog, which
 * a default machine answers by allowing the commit (independent audit 2026-11-04, FP-016 (E-2)
 * and FP-082 (H-1); ADR-0220). The key is the name exactly as the entry spells it, so two
 * spellings of one file are each looked at: a key folded for case or separators would let one
 * file's bytes answer for another's on a filesystem that keeps the two apart.
 *
 * A name is opened as the joins read it (`rawPath`, ADR-0248): a backslash is a separator on every
 * machine, so an entry written with backslashes is its capture on Linux as on Windows, where it was
 * `raw-missing` there and verified here - and `research\..\..\x` is outside on both. A name on disk
 * only in another letter case or Unicode form is `raw-spelling` on every machine, not read: the
 * lookup by name found it where case folds and missed it where it does not (independent audit
 * 2026-11-04, FP-035 (B-5), FP-049 (E-6)).
 */
export function verifyLedger(root, { corpus = null } = {}) {
  // The project's real path once, not once a file - the ledger's own judgement included (`readLedger`'s `realRoot`,
  // ADR-0270). If it cannot be resolved, projectFile resolves it for each file and judges each as it always did.
  let realRoot = null;
  try { realRoot = realPath(root); } catch { /* left to projectFile */ }
  // With no snapshot given, the ledger alone is read: `readCorpus` also read, parsed and
  // sketched every capture, for an index and a fingerprint this walk never looks at (FP-016).
  const ledger = corpus ? corpus.ledger : readLedger(root, { realRoot });
  const problems = [...ledger.problems.map((p) => ({ rule: 'ledger-unparsed', ...p }))];

  if (!ledger.present) {
    // A ledger that leads out of the project is not read (`readLedger`, ADR-0270), and named so, not "absent".
    const detail = ledger.outside ? `${PATHS.ledger} ${ledger.outside.what} - not read; ${ledger.outside.fix}` : `${PATHS.ledger} is absent`;
    return { present: false, outside: ledger.outside ?? null, ok: false, entries: [], problems: [{ rule: 'ledger-missing', detail }], lineEndings: [] };
  }

  const lineEndings = [];
  problems.push(...chainProblems(ledger.entries));
  // Every file an entry names is checked the same way: the capture (`raw`, `bodySha256`) and,
  // since ADR-0140, the source it was converted from (`source`, `sourceSha256`).
  const named = [];
  for (const entry of ledger.entries) {
    if (entry.op === 'fail' || !entry.raw) continue;
    named.push({ entry, file: entry.raw, hash: entry.bodySha256, what: 'capture' });
    if (entry.source) named.push({ entry, file: entry.source, hash: entry.sourceSha256, what: 'source' });
  }
  const looked = new Map();   // the name as an entry spells it -> where it is, then what its bytes hash to
  const listings = new Map(); // each folder's listing, for the spelling on disk
  const look = (file) => {
    if (!looked.has(file)) {
      const at = { ...projectFile(root, rawPath(file), { realRoot }), read: null };
      at.spelled = at.problem === 'outside' ? null : spelledOnDisk(root, file, listings);
      looked.set(file, at);
    }
    return looked.get(file);
  };
  const read = (at) => {
    if (!at.read) {
      try {
        const bytes = fs.readFileSync(at.abs);
        at.read = { digest: sha256(bytes), unsmudged: unsmudgedHash(bytes) };
      } catch (err) {
        at.read = { error: err };
      }
    }
    return at.read;
  };
  for (const { entry, file, hash, what } of named) {
    const at = look(file);
    const { problem } = at;
    if (problem === 'outside') {
      problems.push({ rule: 'raw-outside', line: entry.line, file,
        detail: `${file}, named by seq ${entry.seq}, is outside the project - not read` });
      continue;
    }
    if (at.spelled) {
      // The rename in `misspellingFix`'s words, which the citation and handoff findings use: a direct git mv refuses
      // where the filesystem reads the two names as one file (the phase-2 review of the remote route, round 3,
      // 2026-11-13, R3-F3).
      problems.push({ rule: 'raw-spelling', line: entry.line, file, onDisk: at.spelled, seq: entry.seq,
        detail: `${file}, the ${what} named by seq ${entry.seq}, is on disk only as ${at.spelled} - ${TWO_SPELLINGS}, so the ledger names it on `
          + `one machine and nothing on the next; ${misspellingFix({ cited: rawPath(file), file: at.spelled, named: rawPath(file) })}: `
          + 'the ledger is evidence and is not rewritten' });
      continue;
    }
    if (problem === 'missing') {
      problems.push({ rule: 'raw-missing', line: entry.line, file, detail: `${what} named by seq ${entry.seq} is not on disk` });
      continue;
    }
    if (!hash) {
      // A capture of the first ledgers carries no hash and is accepted as it always was. A
      // SOURCE never had that history: ADR-0140 writes `source` and `sourceSha256` together, so
      // an entry naming one without the other was rechained by hand, and a sibling nobody can
      // verify is refused rather than nodded through (break-test pass 4, F4, 2026-10-04).
      if (what === 'source') {
        problems.push({ rule: 'body-unmodified', kind: 'unhashed', line: entry.line, file,
          detail: `${file}, named by seq ${entry.seq}, carries no sourceSha256 - a source that cannot be verified is not kept on trust` });
      }
      continue;
    }
    // A capture that is not a regular file is refused BY NAME before it is opened: a fifo
    // here blocks in open() until another process writes to it, and /dev/zero allocates
    // until libstdc++ kills the process with std::bad_alloc (found 2026-09-28,
    // break-test). Both ended the run of every entrypoint that verifies a corpus,
    // including the commit gate, with no diagnostic at all.
    if (problem === 'not-file') {
      problems.push({ rule: 'raw-unreadable', line: entry.line, file,
        detail: `${file}, named by seq ${entry.seq}, could not be read (it is not a regular file, `
          + 'so it has no end to read to) - check what it is' });
      continue;
    }
    // A capture that cannot be read (permissions, a directory in its place) is a named
    // failure, not a crash: it threw out of preflight with a raw stack trace (2026-09-28).
    const { digest, unsmudged, error } = read(at);
    if (error) {
      problems.push({ rule: 'raw-unreadable', line: entry.line, file,
        detail: `${file}, named by seq ${entry.seq}, could not be read (${error.code ?? error.message}) - check its permissions` });
      continue;
    }
    if (digest === hash) continue;
    // isLineEndingRewrite's question, from the fold taken once for the file.
    const rewrite = unsmudged !== null && unsmudged === hash;
    if (rewrite) lineEndings.push({ file, seq: entry.seq });
    problems.push({
      rule: 'body-unmodified',
      kind: rewrite ? 'line-endings' : 'modified',
      line: entry.line,
      file,
      detail: rewrite
        ? `${file} differs only by CRLF line endings`
        : `${file} does not match the hash recorded at fetch`,
    });
  }

  return { present: true, ok: problems.length === 0, entries: ledger.entries, problems, lineEndings };
}

// ---------------------------------------------------------------- repair and migration

/**
 * Finish the ledger's last line, and only that: drop it when it does not parse (a torn tail), or
 * end it with the newline it lacks when it is a whole entry (ADR-0227). A chain broken in the
 * middle is not a torn tail, and inventing a link is the one thing a repair must never do.
 *
 * Whether the chain still links once the repair is made is the chain's own question - every line
 * parses, and `seq`, `prev` and `entrySha256` link (`chainProblems`), which is what
 * `assertAppendable` asks before an append - and the repair is kept exactly when the answer is yes.
 * When it is no, the ledger is written back as it was and the break is handed back (`problems`).
 * A capture that no longer matches its hash, or is missing, outside or unreadable, is not the
 * tail's doing, and nothing here mends it: what `verifyLedger` still reports once the repair is
 * made comes back as `remaining`, for the caller to name as not repaired here. The whole verify's `ok`
 * decided, so one edited or missing capture, or captures checked out with CRLF line endings,
 * refused the one safe repair as "chain-broken-before-tail" while preflight and handoff sent the
 * operator back to it (independent audit 2026-11-04, FP-017 (E-3)).
 */
export function repairLedgerTail(root) {
  const file = resolve(root, PATHS.ledger);
  // A ledger that is not the project's own file is refused before anything is looked at or written, `LINK_OUT`
  // (`ownPath`, ADR-0270): repaired through a clone's link, the file it named was emptied, or written over and back
  // lossily, though the repair was refused (the phase-2 review of the locks, round 7, 2026-11-13, F1).
  ownPath(root, file);
  // Look before locking: the lock lives in research/raw/, and creating that folder makes
  // any directory a gated project (a gate marker). No ledger, nothing to repair.
  if (!exists(file)) return { repaired: false, reason: 'ledger-missing' };
  return withLock(root, () => {
    // A ledger that is there and cannot be read is refused, FILE_UNREADABLE (`readTextOrAbsent`, ADR-0252), where a
    // reading another program refused for a moment answered "ledger-missing", and doctor printed "no repair made:
    // ledger-missing" of a ledger on disk (named not covered by ADR-0252, the sweep of its class, 2026-11-10). Judged
    // again under the lock, as it is read.
    const text = readTextOrAbsent(ownPath(root, file), null);
    if (text === null) return { repaired: false, reason: 'ledger-missing' };
    const lines = text.split(/\r?\n/);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (!lines.length) return { repaired: false, reason: 'ledger-empty' };

    const tail = lines[lines.length - 1];
    let torn = false;
    // A one-entry ledger can carry the same leading editor BOM readLedger tolerates.
    // It is not a torn append; later-line BOMs remain invalid and the file is untouched.
    try { JSON.parse(lines.length === 1 ? tail.replace(/^\uFEFF/, '') : tail); } catch { torn = true; }
    if (!torn && text.endsWith('\n')) return { repaired: false, reason: 'tail-parses' };

    // A last line that parses, in a ledger that does not end with a newline, is a whole entry whose
    // newline was never written: it is ended with one, and every byte before it is kept (ADR-0227).
    const head = lines.slice(0, -1).join('\n');
    // Judged as written, never read back (ADR-0252): a reading another program refused for a moment was no ledger,
    // a chain with nothing to break, and a repair that a chain broken before the tail refuses was kept (round 4 of
    // the phase-2 review of the locks, 2026-11-10, F1's class).
    const written = torn ? (head ? `${head}\n` : '') : `${text}\n`;
    writeText(file, written);
    const ledger = ledgerOf(written);
    const broken = [...ledger.problems.map((p) => ({ rule: 'ledger-unparsed', ...p })), ...chainProblems(ledger.entries)];
    if (broken.length) {
      writeText(file, text);
      return { repaired: false, reason: 'chain-broken-before-tail', problems: broken };
    }
    return { repaired: true, reason: torn ? 'tail-dropped' : 'newline-added', line: lines.length, remaining: verifyLedger(root, { corpus: { ledger } }).problems };
  }, { outcome: 'The ledger was not changed.' });
}

/**
 * The one sanctioned rewrite: re-chain entries after a metadata migration, recording
 * per-entry `migrations` and a chained `op: 'migration'` boundary. It refuses a chain
 * that is broken for any reason other than the hashes it is about to recompute.
 */
export function rebuildLedger(root, migrate, { note = 'metadata migration' } = {}) {
  // As repairLedgerTail: a ledger that is not the project's own file is refused, `LINK_OUT` (ADR-0270), and taking the
  // lock would create research/raw/ where no ledger is.
  ownPath(root, resolve(root, PATHS.ledger));
  if (!exists(resolve(root, PATHS.ledger))) {
    return { rebuilt: false, reason: 'ledger-missing', problems: [{ rule: 'ledger-missing', detail: `${PATHS.ledger} is absent` }] };
  }
  return withLock(root, () => {
    // Read once, and a ledger that is there and cannot be read is refused, FILE_UNREADABLE (`readTextOrAbsent`,
    // ADR-0252): verified from one reading and rebuilt from a second, a second reading another program refused for
    // a moment held no entries, and the ledger was written over with the migration boundary alone, every entry
    // gone (round 4 of the phase-2 review of the locks, 2026-11-10, F1's class).
    const ledger = readLedger(root, { strict: true });
    const before = verifyLedger(root, { corpus: { ledger } });
    const blocking = before.problems.filter((p) => p.rule !== 'entry-hash' && p.rule !== 'prev' && p.rule !== 'body-unmodified');
    if (blocking.length) return { rebuilt: false, reason: 'chain-broken', problems: blocking };

    const file = resolve(root, PATHS.ledger);
    const entries = ledger.entries;
    const out = [];
    let prev = GENESIS;
    let changed = 0;
    for (const original of entries) {
      const { line, ...entry } = original;
      const next = { ...entry, ...(migrate ? migrate({ ...entry }) : {}) };
      const migrations = Array.isArray(entry.migrations) ? [...entry.migrations] : [];
      const fields = Object.keys(next).filter((k) => k !== 'entrySha256' && k !== 'prev' && k !== 'migrations' && canonicalJson(next[k]) !== canonicalJson(entry[k]));
      if (fields.length) { migrations.push({ at: nowIso(), note, fields }); changed += 1; }
      if (migrations.length) next.migrations = migrations;
      next.prev = prev;
      delete next.entrySha256;
      next.entrySha256 = entryHash(next);
      prev = next.entrySha256;
      out.push(next);
    }
    const boundary = {
      seq: (out[out.length - 1]?.seq ?? 0) + 1,
      at: nowIso(), op: 'migration', url: '', type: '', raw: '', bodySha256: '',
      transport: '', completeness: 'unspecified', cmd: '', note, entries: out.length, changed,
      prev,
    };
    boundary.entrySha256 = entryHash(boundary);
    out.push(boundary);
    writeText(file, `${out.map((e) => JSON.stringify(e)).join('\n')}\n`);
    return { rebuilt: true, entries: out.length, changed };
  }, { outcome: 'The ledger was not changed.' });
}

export { GENESIS, os };
