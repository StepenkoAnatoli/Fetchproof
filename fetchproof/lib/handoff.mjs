// handoff.mjs - the arrival question (ADR-0011, ADR-0020).
//
// The corpus crosses machines through git, so a builder's first command asks: is the
// ledger here and non-empty, is every capture an evidence row names on disk, does the
// chain verify?
//
// Read-only BY DESIGN: the machine that asks cannot collect the missing bytes.
//
// One remedy PER CAUSE. Something that did not travel lives on the collector; a corpus
// that travelled whole and was rewritten on checkout lives here; a ledger emptied beside
// its captures is restored from git or re-collected, never pushed; a capture changed after
// its fetch is restored from the commit, or on the collector when the change was committed.
// One blanket text for all of them is what used to send operators to re-collect a corpus
// already on disk.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from './programs.mjs';
import { PATHS, HEADERS, resolve, exists, readText, kitCommand, ageInDays, askingGit } from './core.mjs';
import { readCorpus, captureOf, traceOf, misspelledCitation, misspellingFix, spellingKey, rawPath, TWO_SPELLINGS } from './corpus.mjs';
import { verifyLedger } from './provenance.mjs';
import { briefState, judgedSection, JUDGED_SECTIONS } from './brief.mjs';
import { freshnessDay, supersededRows, hiddenTable } from './checks.mjs';
import { printable, printableLine } from './render.mjs';
import { PRIOR_PATH } from './prior.mjs';

// The remedies are texts whose line feeds are the kit's, printed through `printableLines`, which keeps each line feed
// as a line end: a value one quotes that the kit did not write - a capture's name, a ledger entry's seq, a Raw cell,
// git's words - is quoted as one line of `printableLine` where it is embedded, its own line feed escaped with the rest,
// so it cannot begin a line of its own, indented like the commands below it (the phase-2 review of the CLI output,
// 2026-11-10, F1; ADR-0218, amended). The report's values stay as they are: `misspelled`, `altered`, `lineEndings` and
// the findings carry them, and `--json` prints them so.

/**
 * How the corpus goes into git, as the kit prints it: everything under research/ the ignore
 * rules allow, then the LEDGER forced in by name - a dotfile a global ignore rule can hide.
 *
 * It was `git add -f research/raw/` (and the gate's `git add -f research/`). -f forces every
 * ignored file, so run as printed it committed the machine-local byproducts the repository
 * ignores on purpose - .usage.jsonl, .failures.jsonl, .diagnostics.jsonl, .fetches.lock,
 * overrides.log - and repo-hygiene failed (found 2026-09-28, end-to-end run).
 */
export const CORPUS_ADD = Object.freeze([
  'git add research/',
  `git add -f ${PATHS.ledger}`,
]);

export const HANDOFF_REMEDY = [
  'Something did not travel. The remedy lives on the COLLECTOR machine:',
  '',
  ...CORPUS_ADD.map((line) => `    ${line}`),
  '    git commit',
  '    git push',
  '',
  'then pull or re-clone here. research/raw/.fetches.jsonl is the hash-chained ledger,',
  'and it is evidence, not a byproduct - zip tools, sync tools, and some git filters',
  'drop dotfiles.',
].join('\n');

/**
 * The evidence table travelled, and a block left open above its header, or a header GitHub makes no table of, hides
 * it from GitHub and from every check (`handoff-evidence-unparsed` with `kind: 'hidden'`). The push remedy was printed
 * for it, which sends the same file again; the fix is the one the finding names, made where the corpus is kept, as
 * for a capture named in two spellings (`misspelledRemedy`).
 */
export const HIDDEN_EVIDENCE_REMEDY = [
  `${PATHS.evidence} travelled with its table, and what handoff-evidence-unparsed names keeps GitHub and every`,
  'check from reading it, so the same file pushed again, or collected again, is hidden again. Make that fix where the',
  'corpus is kept (the collector machine), commit and push it, then pull here.',
].join('\n');

/**
 * The evidence table travelled with no row in it, beside captures the ledger records (`handoff-evidence-empty`): a merge that took the
 * scaffold's table, or a tool that cut the rows. The same file pushed again is as empty, and no page is lost.
 */
export function emptyEvidenceRemedy() {
  return [
    `The captures travelled, and the rows of ${PATHS.evidence} that cite them are gone. Pushing sends the same`,
    'table. Where the corpus is kept (the collector machine), this lists the commits that changed it:',
    '',
    `    git log --oneline -- ${PATHS.evidence}`,
    '',
    'Restore the table from the last one that held the rows, commit and push it, then pull here. Only if none',
    'did, run the plan again there: a page of it whose capture is fresh is not fetched again, and gets a row',
    'from that capture, under a new ID and with a Finding to rewrite:',
    '',
    `    ${kitCommand('research.mjs', '--plan research/plan.json')}`,
  ].join('\n');
}

/**
 * The ledger is here, but captures on disk have no entry in it - it is empty, or short:
 * its entries were lost where the captures are. A torn last line that `doctor --fix-arity`
 * dropped leaves exactly this (Arena, 2026-09-28). The push remedy was printed for it, and
 * on the collector that pushes the same ledger. A function, because the collect command
 * names the running kit.
 */
export function ledgerLostRemedy() {
  return [
    'The ledger lost entries: the captures are here, and nothing records that they were fetched.',
    'Pushing sends the same ledger. Restore it from git when a committed copy holds them:',
    '',
    '    git checkout HEAD -- research/raw/.fetches.jsonl',
    '',
    '(git log -- research/raw/.fetches.jsonl finds an earlier one). If no copy holds them, the',
    'captures are unproven: re-collect them on the collector machine, which spends credits:',
    '',
    `    ${kitCommand('research.mjs', '--plan research/plan.json --force')}`,
  ].join('\n');
}

/**
 * A capture whose bytes no longer match the hash recorded at fetch, and not by line endings
 * (`body-unmodified/modified`). Everything travelled; the capture was CHANGED after its
 * fetch - here, uncommitted, or before it was committed. An edited capture is not evidence
 * (ADR-0093), and neither remedy below edits the ledger to agree with one.
 *
 * It got the push remedy until 2026-10-04 (break-test pass 4, F5b): when the change is local
 * to this checkout that sends an operator to another machine for a file whose committed copy
 * is one `git checkout` away, and when the change was committed the push sends the same
 * bytes again. The commands are plain git, one file each (ADR-0070): no folder-wide checkout,
 * because `git status` prints the altered files by definition, and a checkout of the whole
 * folder would discard uncommitted work beside them.
 */
export function alteredRemedy(files = [], { isRepo = true, refused = null } = {}) {
  const named = files.slice(0, 5);
  const more = files.length > named.length ? `, +${files.length - named.length} more` : '';
  // Classified over EVERY affected file, never over the five the text names: an unsafe sixth
  // file got no note and "handle the remaining files the same way" (third review, 2026-10-04).
  const { shown, rest, unsafe, outside, prior } = classify(files);
  // The head says a capture changed where only captures did, and a file the ledger records where the registered prior or
  // a file the kit did not write is among them: it said "a capture" above a note that said "it is no capture" (the
  // phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 4).
  const head = [
    ...(prior || outside.length ? [
      'Everything travelled, and a file the ledger records was changed AFTER it was recorded:',
      'its bytes no longer match the hash the ledger holds, and not by line endings. An edited',
      'file is not evidence of what was recorded, and the ledger is never edited to agree with one.',
    ] : [
      'Everything travelled, and a capture was changed AFTER its fetch: its bytes no longer',
      'match the hash the ledger recorded, and not by line endings. An edited capture is not',
      'evidence, and the ledger is never edited to agree with one.',
    ]),
    '',
    `Affected: ${named.map(printableLine).join(', ')}${more}`,
    '',
  ];

  if (!isRepo) {
    return [
      ...head,
      ...(refused ? [
        `BUT git refused to read this folder's repository: ${printableLine(refused)}`,
        'No command below would run until that is fixed - git\'s own message says how - so none is',
        'printed; fix it, then run handoff again.',
      ] : [
        'BUT this directory has no git metadata, so nothing here holds the fetched bytes and no',
        'command is safe to print: re-copy this corpus from the machine that has the repository.',
      ]),
      'Do not edit the capture to match, and do not re-collect it - a new fetch writes a new',
      'capture beside this one, and the ledger still names this one.',
    ].join('\n');
  }

  // Judged by running it (2026-10-04, external review): a dirty `git status` says this
  // checkout changed the file after the commit, NOT that the commit holds the fetched bytes -
  // a capture committed altered and then edited again is dirty too, and restoring HEAD leaves
  // it failing. So the checkout is followed by handoff again, and the committed case is one
  // step further, never a claim. Re-collecting is not offered: a new fetch writes a new
  // capture (`.r2.md`) beside this one, or refuses to overwrite a differing source sibling,
  // and verifyLedger still checks the entry that names this file.
  // The paragraphs that print one command per file are left out when no name is printable:
  // a heading over an empty block reads as a command that went missing. And the restore from
  // a commit is a file's the kit wrote alone: a ledger entry naming any other file named a project
  // file, whose work a checkout discards (`writtenByKit`, ADR-0273).
  return [
    ...head,
    ...(shown.length ? [
      'First, whether this checkout changed the file after the commit - this prints the file',
      'when it differs from the committed copy:',
      '',
      ...shown.map((file) => `    git status --porcelain -- ${file}`),
      '',
      'If it prints the file, restore the committed copy, which spends nothing and touches no',
      'other file, then run handoff again:',
      '',
      ...shown.map((file) => `    git checkout HEAD -- ${file}`),
      ...(rest ? ['', `and the remaining ${rest} safe-named files handoff lists above the same way, each by name.`] : []),
    ] : []),
    ...unsafeNote(unsafe, [`git --literal-pathspecs checkout HEAD --pathspec-from-file=${NAMES_FILE}`]),
    ...outsideNote(outside, 'altered'),
    ...(shown.length || unsafe.length ? [
      '',
      'If handoff still fails on it, or the status printed nothing, the altered bytes were',
      'committed. Find the last commit that held the recorded bytes - the one before the change:',
      '',
      ...(shown.length ? shown.map((file) => `    git log --oneline -- ${file}`) : ['    git log --oneline -- research/raw/']),
      '',
      // Literal, and from the names file for a name no command can name, as the note for a file of the project has it
      // (`outsideNote`): typed into `git checkout <that commit> -- <file>`, such a name's `[1]` matched a neighbour, which
      // was restored from that commit too (the phase-2 review of the CLI output and escaping, round 5, finding 1).
      'and restore the file from it with `git --literal-pathspecs checkout <that commit> -- <file>`, here or on the',
      ...(unsafe.length ? [
        `collector, where the ledger was written - a name listed above as one no command can name from ${NAMES_FILE}, with`,
        `--pathspec-from-file=${NAMES_FILE} in place of -- <file>. If no commit holds them, the file is unproven`,
      ] : ['collector, where the ledger was written. If no commit holds them, the file is unproven']),
      'and stays so: the ledger is never edited to agree with it, and re-collecting does not',
      'clear it - a new fetch writes a new capture beside this one, and the ledger still names',
      'this one. Pushing from the collector sends the same bytes.',
    ] : []),
  ].join('\n');
}

/**
 * Whether a capture path can be printed inside a git command AS IT IS: letters, digits, `.`,
 * `_`, `-` and `/` - the alphabet the collector's own names come from (`makeSlug`, the date,
 * the hash, `.source.html`). Anything else is not printed as a command at all, because no one
 * spelling is read literally by cmd, PowerShell and sh alike (ADR-0070) AND by git: a space
 * splits an unquoted name into two pathspecs; inside double quotes PowerShell still expands
 * `$copy` to nothing; and `[12]` is a git glob whatever the shell did, so `git checkout HEAD
 * -- "research/raw/topic[12] copy.md"` restored a neighbour too and discarded its uncommitted
 * work (found 2026-10-04, first and second external review, both verified by running). Such
 * a name reaches the ledger rarely but not only by hand: `captureName` embeds the URL's host
 * as it is, so an IPv6 literal (`[::1]`) or an adapter-supplied host outside DNS's alphabet
 * (`a;b.example`, from a stub) produces one (third review, verified with an offline adapter).
 * The remedy then names it and has git read it from a file (unsafeNote).
 */
export function safePathspec(file) {
  return /^[A-Za-z0-9._/-]+$/.test(file);
}

/**
 * Whether a name a ledger entry records is a capture's own - `research/raw/` and one name that does not begin with a
 * dot, as the collector writes a capture and its source (`captureName`, `sourcePathFor`) and the corpus reads one
 * (`readCaptures`), joined as the joins read it (`rawPath`) - so that a command restoring it touches a capture alone.
 * `verifyLedger` reads any regular file inside the project (ADR-0109), and a ledger naming `src/app.js` had the builder
 * who edited it told to `git checkout HEAD -- src/app.js`, which discarded the edit (the phase-2 review of the CLI output
 * and escaping, round 3, 2026-11-14, finding 2; ADR-0273). Any other name is no capture: the ledger, the machine-local
 * logs and the lock are dot files, the registered prior is research/PRIOR.md, which `writtenByKit` takes with the
 * captures, and any other file outside the folder is the project's.
 */
export function capturePath(file) {
  const rel = rawPath(file);
  const name = rel.startsWith(`${PATHS.raw}/`) ? rel.slice(PATHS.raw.length + 1) : '';
  return name !== '' && !name.includes('/') && !name.startsWith('.');
}

/**
 * Whether a name a ledger entry records is a file the kit wrote and hashed itself, which a command may restore from the
 * commit: a capture or its source (`capturePath`), or the registered prior, research/PRIOR.md, which prior.mjs writes and
 * chains into the ledger (`PRIOR_PATH`), joined as the joins read it (`rawPath`). The prior was named as a file of the
 * project's, with no command and a step to the collector machine, where nothing restores a local edit, and the commit
 * gate's fix said to leave it (the phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 2).
 */
export function writtenByKit(file) {
  return capturePath(file) || rawPath(file) === PRIOR_PATH;
}

/**
 * The affected files split for printing: `safe` (the files the kit wrote, `writtenByKit`, printable as commands - the
 * registered prior first, so the five named hold it, as the folder-wide step for the rest reaches research/raw/ alone),
 * `shown` (the first five of them, one command each), `rest` (how many safe ones are left for "the same way"), `unsafe`
 * (every such file that is only named), `outside` (every name that is no file the kit wrote, which no command restores),
 * and whether the registered prior (`prior`) and a capture (`captures`) are among them. All of `files`, never the five
 * the text names.
 */
function classify(files) {
  const isPrior = (file) => rawPath(file) === PRIOR_PATH;
  const kits = [...files.filter(isPrior), ...files.filter(capturePath)];
  const safe = kits.filter(safePathspec);
  return { safe, shown: safe.slice(0, 5), rest: Math.max(0, safe.length - 5), unsafe: kits.filter((file) => !safePathspec(file)),
    outside: files.filter((file) => !writtenByKit(file)), prior: files.some(isPrior), captures: files.some(capturePath) };
}

/**
 * The note for the names a ledger entry records that are no file the kit wrote (`writtenByKit`): named, with no command
 * that names them, and with what clears each - for an edit, which a checkout of a project's file would discard, the
 * recorded bytes from a commit once that work is kept elsewhere; for line endings, which leave the text as the ledger
 * recorded it, a pin and a checkout of the file again. It sent such a file to the collector machine, where nothing
 * restores a local edit or this checkout's line endings, and in the line-ending remedy beside "Going to the collector
 * fixes nothing here" (the phase-2 review of the CLI output and escaping, round 4, 2026-11-15, findings 2 and 4). `key`
 * is the report's list that holds them (`altered`, `lineEndings`).
 *
 * The steps take each name as git reads a path, never as a pattern: `--literal-pathspecs`, and a name `safePathspec`
 * refuses given to git from the names file, as `unsafeNote` gives one, since no spelling of it is read as written by every
 * shell (a bare `[1]` is a glob to Git Bash itself); each name's .gitattributes line is `pinLine`'s. The steps named
 * `src/a[1].js` as a pattern, which matched `src/a1.js` beside it, so `git rm --cached` and the checkout after it
 * discarded the uncommitted work there in Git Bash, cmd.exe and PowerShell 5.1, bare or quoted, and handoff said OK; and
 * the .gitattributes line they asked for pinned src/a1.js, not the file, while `src/my file.js text eol=lf` is the
 * pattern `src/my` (the phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 1; ADR-0273, amended
 * 2026-11-27).
 */
function outsideNote(files, key) {
  if (!files.length) return [];
  const one = files.length === 1;
  const [it, its] = one ? ['it', 'its'] : ['them', 'their'];
  const unsafe = files.filter((file) => !safePathspec(file));
  const fromFile = !unsafe.length ? [] : [
    `${unsafe.map(printableLine).join(', ')}: ${unsafe.length === 1 ? 'its name holds' : 'their names hold'} what a shell or git reads as something else.`,
    `${key === 'lineEndings' ? 'So put' : 'In the checkout, put'} ${unsafe.length === 1 ? 'it' : 'each'} on a line of its own, exactly as listed, in a file named ${NAMES_FILE}`,
    `at the project root, write --pathspec-from-file=${NAMES_FILE} in place of -- <file>, and delete the file after.`,
    ...(key === 'lineEndings' ? [] : ['The names file is for the checkout: git log reads none, and only lists.']),
  ];
  return [
    '',
    `Not restored, and no command is printed for ${it}: ${files.map(printableLine).join(', ')} - a ledger`,
    `entry names ${one ? 'it, and it is' : 'them, and they are'} no file the kit wrote (the collector writes each capture as one file`,
    `directly in ${PATHS.raw}/, its name not beginning with a dot, and the registered prior is ${PRIOR_PATH})${key === 'lineEndings' ? '.' : ','}`,
    ...(key === 'lineEndings' ? [
      `${one ? 'Its' : 'Their'} text is the one the ledger recorded, and this checkout changed only ${its} line endings, so`,
      `the collector holds nothing that fixes ${it}: the .gitattributes ${one ? 'line that pins it' : 'lines that pin them'} to LF`,
      `(${files.map((file) => printableLine(pinLine(file))).join('; ')}), then git --literal-pathspecs rm --cached --quiet -- <file>`,
      'and git --literal-pathspecs checkout HEAD -- <file> give back the recorded bytes.',
    ] : [
      'so a checkout would discard uncommitted work there. The ledger is evidence and is not edited:',
      'once that work is kept elsewhere, the recorded bytes come back from the last commit that holds',
      'them - git --literal-pathspecs log --oneline -- <file> lists the commits, and',
      'then git --literal-pathspecs checkout <that commit> -- <file> restores the file from one.',
    ]),
    ...fromFile,
    `handoff --json lists ${it} in ${key}.`,
  ];
}

/**
 * The .gitattributes line that pins `file`, a path of the project, to LF, and no other file. A pattern is read as
 * .gitignore reads one, so `[ ] * ? \` are escaped for git's wildmatch, and a name holding no `/` gets one before it,
 * which anchors it at the project root - alone, the pattern names that file in every folder. A pattern beginning `!` or
 * `#` gets a backslash before it, which git reads as that character. And git ends a pattern at white space unless the
 * pattern begins with a double quote, which it reads in C's style: a pattern holding white space, a quote or any
 * character outside printable ASCII is quoted so, `\` and `"` escaped with a backslash, any other byte outside printable
 * ASCII in octal - text every shell and editor shows as it is.
 */
export function pinLine(file) {
  const B = String.fromCharCode(92);
  let pattern = String(file).replace(/[\\[\]*?]/g, (c) => `${B}${c}`);
  if (!pattern.includes('/')) pattern = `/${pattern}`;
  else if (/^[!#]/.test(pattern)) pattern = `${B}${pattern}`;
  if (/[^!-~]|"/.test(pattern)) {
    let quoted = '';
    for (const byte of Buffer.from(pattern, 'utf8')) {
      if (byte === 0x22 || byte === 0x5c) quoted += `${B}${String.fromCharCode(byte)}`;
      else if (byte >= 0x20 && byte <= 0x7e) quoted += String.fromCharCode(byte);
      else quoted += `${B}${byte.toString(8).padStart(3, '0')}`;
    }
    pattern = `"${quoted}"`;
  }
  return `${pattern} text eol=lf`;
}

/** The file an operator lists unsafe names in, for `--pathspec-from-file` (NAMES_FILE). */
export const NAMES_FILE = 'handoff-names.txt';

/**
 * The note for the files that are named but not printed as commands, with the commands that
 * take the names from a FILE instead of the command line. "Quote it for your shell and prefix
 * :(literal)" was not enough: cmd expands `%NAME%` inside double quotes and PowerShell `$name`,
 * so a typed name can still change before git sees it (third external review, 2026-10-04,
 * verified by running in cmd). `--pathspec-from-file` hands git the bytes of the file, no shell
 * in between, and `--literal-pathspecs` makes git take each line as written, not as a pattern.
 * Both are git 2.25+ (January 2020).
 */
function unsafeNote(files, commands) {
  return files.length ? [
    '',
    `Not printed as a command, because a shell or git would read part of the name: ${files.map(printableLine).join(', ')}.`,
    'No quoting is safe for these in every shell (cmd expands %NAME% even inside quotes,',
    'PowerShell expands $name), so let git read the names from a file instead: put each one',
    `on a line of its own, exactly as listed, in a file named ${NAMES_FILE} at the project`,
    'root (any editor), then run',
    '',
    ...commands.map((command) => `    ${command}`),
    '',
    `delete ${NAMES_FILE}, and run handoff again. --literal-pathspecs makes git take each line`,
    'as written, not as a pattern.',
  ] : [];
}

/** The .gitattributes lines that pin the corpus to LF (ADR-0020). */
export const PIN_LINES = Object.freeze(['research/raw/* text eol=lf', '*.jsonl text eol=lf']);

/** And the line that pins the registered prior, research/PRIOR.md, as the scaffold's .gitattributes does. */
export const PRIOR_PIN = 'research/*.md text eol=lf';

/**
 * The remedy is scoped to the files that are actually affected, and it never reaches for
 * a recursive delete.
 *
 * A diagnostic that prints `git rm -r research/` (or anything that re-checks-out the
 * whole directory) is telling an operator to discard uncommitted evidence, notes and
 * decisions to fix a line-ending problem - and in a folder with no git metadata, there
 * is nothing to restore them from. The prerequisites come first and the scope is named.
 *
 * Judged by running it (2026-09-27): `git add --renormalize` fixes only the INDEX, and git
 * will not rewrite a working file it believes is unchanged - so the capture handoff reads
 * stayed CRLF. Each affected file is dropped from the index only (`git rm --cached`: the
 * file stays on disk) and checked out from HEAD through the pin, which writes LF bytes.
 * The pin is printed only when `.gitattributes` does not already carry it: `pinned` for the captures' line, `priorPinned`
 * for the registered prior's (`PRIOR_PIN`), each printed only where such a file is affected.
 *
 * With no file the kit wrote affected (`writtenByKit`), nothing here is the kit's to rewrite: the head and the note for
 * those files alone. It printed the pin, "fix it here", a closing paragraph about a checkout it did not print and
 * "Going to the collector fixes nothing here" around a note that sent the entry to the collector (the phase-2 review of
 * the CLI output and escaping, round 4, 2026-11-15, finding 4).
 */
export function lineEndingRemedy(files = [], { isRepo = true, pinned = false, priorPinned = false, refused = null } = {}) {
  const named = files.slice(0, 5);
  const more = files.length > named.length ? `, +${files.length - named.length} more` : '';
  const { safe, shown, unsafe, outside, prior, captures } = classify(files);

  if (!isRepo) {
    return [
      'Everything travelled, and THIS machine rewrote it on checkout - core.autocrlf=true,',
      'the default on Windows, smudges every text file leaving the object store, and the',
      'body hashes were taken over LF bytes.',
      '',
      `Affected: ${named.map(printableLine).join(', ')}${more}`,
      '',
      ...(refused ? [
        `BUT git refused to read this folder's repository: ${printableLine(refused)}`,
        'No command below would run until that is fixed - git\'s own message says how - so none is',
        'printed; fix it, then run handoff again. Do not delete anything first.',
      ] : [
        'BUT this directory has no git metadata, so there is nothing here to restore the LF',
        'bytes from, and no command below is safe to run: re-fetch or re-copy this corpus',
        'from the machine that has the repository. Do not delete anything first.',
      ]),
    ].join('\n');
  }

  const head = [
    'Everything travelled, and THIS machine rewrote it on checkout. core.autocrlf=true -',
    'the default on Windows - smudges every text file leaving the object store, and the',
  ];
  if (!safe.length && !unsafe.length) {
    return [...head, 'body hashes were taken over LF bytes.', '', `Affected: ${named.map(printableLine).join(', ')}${more}`,
      ...outsideNote(outside, 'lineEndings')].join('\n');
  }
  const pins = [...(captures && !pinned ? PIN_LINES : []), ...(prior && !priorPinned ? [PRIOR_PIN] : [])];
  const whole = safe.length + unsafe.length > 5;
  return [
    ...head,
    'body hashes were taken over LF bytes. The corpus is whole; fix it here.',
    '',
    `Affected: ${named.map(printableLine).join(', ')}${more}`,
    '',
    // Every indented line is a plain git command: it runs as written in cmd, PowerShell and
    // a POSIX shell alike. `printf` exists in none of the first two, and a trailing `# ...`
    // is a comment only in PowerShell and sh - cmd hands it to git as file names (found
    // 2026-09-27). This remedy is for a Windows checkout, so Windows shells are its readers.
    'First, check nothing is about to be lost - uncommitted evidence is irreplaceable.',
    'This should print nothing (no unstaged or untracked work under research/):',
    '',
    '    git status --porcelain research/',
    '',
    ...(!pins.length ? ['.gitattributes already pins the line endings.'] : [
      `Then pin the line endings: add ${pins.length === 1 ? 'this line' : `these ${pins.length === 2 ? 'two' : 'three'} lines`} to .gitattributes (create the file`,
      'if it is not there), in any editor:',
      '',
      ...pins.map((line) => `      ${line}`),
      '',
      'and stage it:',
      '',
      '    git add .gitattributes',
    ]),
    '',
    ...(shown.length ? [
      'Rewrite ONLY the affected files through the pin. `git rm --cached` removes the index',
      'entry only - the file stays on disk - so the checkout has to write it again, as LF:',
      '',
      ...shown.flatMap((file) => [
        `    git rm --cached --quiet -- ${file}`,
        `    git checkout HEAD -- ${file}`,
      ]),
    ] : []),
    ...unsafeNote(unsafe, [
      `git --literal-pathspecs rm --cached --quiet --pathspec-from-file=${NAMES_FILE}`,
      `git --literal-pathspecs checkout HEAD --pathspec-from-file=${NAMES_FILE}`,
    ]),
    ...outsideNote(outside, 'lineEndings'),
    // The rest of the captures past the five named - a safe-named prior is among the five (`classify`), an unsafe-named
    // one in the names file; a name that is no file the kit wrote (`writtenByKit`) is not counted. The step checks out
    // every file git tracks in research/raw/.
    ...(whole ? [
      '',
      'and the rest of the captures the same way - this checks out every file git tracks in',
      'research/raw/:',
      '',
      '    git rm -r --cached --quiet -- research/raw/',
      '    git checkout HEAD -- research/raw/',
    ] : []),
    '',
    'No file is deleted, and nothing but what the commands above name is checked out. The',
    'checkout rewrites each file the kit wrote from the committed copy as LF - git would not',
    'rewrite a file it believes unchanged, which is why the index entry goes first.',
    '',
    'Going to the collector fixes nothing here, and re-collecting spends paid credits to',
    'reproduce a corpus that is already on disk.',
  ].join('\n');
}

/**
 * `verifyHandoff(root, { corpus })` -> the report.
 *
 * Findings are named: handoff-ledger-missing, handoff-ledger-empty, handoff-evidence-missing,
 * handoff-evidence-unparsed, handoff-evidence-empty, handoff-capture-missing, handoff-capture-unledgered,
 * handoff-capture-misspelled, handoff-chain-broken, plus one handoff-remedy.
 *
 * It checks integrity, not currency (ADR-0187): a corpus that arrived whole is OK however old
 * its captures are, because the machine that asks cannot fetch to learn whether a page has
 * changed since. `fetched` says how old the snapshot is instead, and never changes `ok`.
 * `now` is for tests.
 *
 * Without a snapshot it reads one without sketches: a sketch serves the gate's corroboration
 * check alone, and this read sketched every capture of the corpus, the cost ADR-0220 took out of
 * verifyLedger's own read and left here (its Consequences).
 *
 * `packaged` is a corpus in a package, whose state says of one with no row that its collection failed
 * (`COLLECTION_FAILED`): `handoff-evidence-empty` is not asked of it.
 */
export function verifyHandoff(root, { corpus = null, now = new Date(), packaged = false } = {}) {
  const snapshot = corpus ?? readCorpus(root, { sketches: false });
  const chain = snapshot.chain ?? verifyLedger(root, { corpus: snapshot });
  const findings = [];
  const missingCaptures = [];
  const unledgered = [];
  const misspelled = [];
  const lineEndings = chain.lineEndings ?? [];
  const ledgerUnparsed = chain.problems.filter((p) => p.rule === 'ledger-unparsed');
  const parseConsequences = new Set();

  if (!snapshot.ledger.present) {
    findings.push({
      name: 'handoff-ledger-missing',
      severity: 'fail',
      // A ledger that leads out of the project is not read (`readLedger`, ADR-0270): it travelled, as a link.
      detail: snapshot.ledger.outside
        ? `${PATHS.ledger} ${snapshot.ledger.outside.what} - not read; ${snapshot.ledger.outside.fix}`
        : `${PATHS.ledger} is not in this checkout - the corpus arrived without its ledger`,
    });
  } else if (!snapshot.ledger.entries.length && !ledgerUnparsed.length) {
    findings.push({
      name: 'handoff-ledger-empty',
      severity: 'fail',
      detail: `${PATHS.ledger} is present but holds no entries`,
    });
  }

  // The table whose rows name the captures is part of what must travel. Absent, or holding
  // no evidence table, it has no rows, so no citations, so nothing to check - and "every
  // cited capture on disk" held vacuously: handoff said OK over a corpus whose EVIDENCE.md a
  // sync tool had dropped or a filter rewritten (found 2026-10-02, break-test).
  if (!snapshot.evidenceFile.present) {
    // One not read because it leads out of the project through a link is in the checkout, as the link: named so, with the
    // step that ends it (`file-outside`, ADR-0270; the phase-2 review of the locks, round 8, 2026-11-15, F10's class). One
    // that is not UTF-8 text is there and holds no table the kit can read (ADR-0302).
    const outside = snapshot.evidenceFile.outside;
    findings.push({
      name: outside?.encoding ? 'handoff-evidence-unparsed' : 'handoff-evidence-missing',
      severity: 'fail',
      detail: outside
        ? `${PATHS.evidence} ${outside.what}, so it was not read - the table whose rows name the captures cannot be checked; ${outside.fix}`
        : `${PATHS.evidence} is not in this checkout - the table whose rows name the captures did not travel`,
    });
  } else if (!snapshot.evidenceFile.found) {
    // A table the reader names as there and hidden - a block left open above its header, a header GitHub makes no table
    // of - travelled as it stands, and "rewritten or damaged in transit", with the push remedy, sent the builder to the
    // collector for the same file: the reader's remedy is named, as the checks name it (`hiddenTable`, ADR-0199, amended).
    const hidden = hiddenTable(snapshot, PATHS.evidence);
    findings.push({
      name: 'handoff-evidence-unparsed',
      severity: 'fail',
      detail: `${PATHS.evidence} holds no evidence table (a header row of ${HEADERS.evidence.join(' | ')}) - `
        + `${hidden ?? 'rewritten or damaged in transit'}; nothing can be checked against it`,
      ...(hidden ? { kind: 'hidden' } : {}),
    });
  } else if (!packaged && !snapshot.evidence.length) {
    // The table with no row in it checks nothing the same way: a builder's EVIDENCE.md that a merge had resolved to the scaffold's was
    // "handoff OK - 3 ledger entries, 0 evidence rows, every capture they cite on disk" (Fable's review, 2026-12-24, F-91). A project
    // with nothing collected has no capture in its ledger, and rows somebody moved to a table of rejected pages still name theirs.
    const captured = snapshot.ledger.entries.filter((entry) => entry.op === 'scrape' && entry.raw);
    const text = readText(resolve(root, PATHS.evidence), '');
    if (captured.length && !captured.some((entry) => text.includes(path.posix.basename(entry.raw)) || (entry.url && text.includes(entry.url)))) {
      findings.push({
        name: 'handoff-evidence-empty',
        severity: 'fail',
        detail: `${PATHS.evidence} holds its table and no row, and ${PATHS.ledger} records ${captured.length} capture(s) it does not name - the rows are gone, and nothing can be checked against them`,
      });
    }
  }

  // A capture the ledger names in another spelling is the chain's `raw-spelling` (ADR-0248).
  const respelled = chain.problems.filter((p) => p.rule === 'raw-spelling');
  const respelledKeys = new Set(respelled.map((p) => spellingKey(p.file)));
  for (const row of snapshot.evidence) {
    const capture = captureOf(snapshot, row);
    // A Raw cell naming its capture in another spelling: the file is on disk where letter case
    // folds and is not where it does not, and handoff said "on disk but no ledger entry records
    // it", with the remedy for a lost ledger, on the one and "not on disk", a capture that did not
    // travel, on the other (independent audit 2026-11-04, FP-049 (E-6)). One finding on both, and
    // what to rename (ADR-0248).
    const spelled = capture ? null : misspelledCitation(snapshot, row);
    if (spelled) {
      const fix = misspellingFix(spelled);
      misspelled.push({ row: row.id, cited: spelled.cited, file: spelled.file, named: spelled.named, fix });
      findings.push({
        name: 'handoff-capture-misspelled',
        severity: 'fail',
        detail: `${row.id} cites ${spelled.cited}, which is the capture ${spelled.file} spelled another way: ${fix}`,
      });
      continue;
    }
    const file = row.raw || capture?.file || '';
    if (file && exists(resolve(root, file))) {
      // On disk, and the ledger holds entries, but none records this capture: preflight
      // fails it (fetch-entry-exists). An empty ledger is named once, above, and an entry naming
      // the capture in another spelling by the chain, below.
      if (snapshot.ledger.entries.length && !traceOf(snapshot, row).fetch && !respelledKeys.has(spellingKey(file))) {
        unledgered.push({ row: row.id, file });
        findings.push({
          name: 'handoff-capture-unledgered',
          severity: 'fail',
          detail: `${row.id} cites ${file}, which is on disk but no ledger entry records it`,
        });
      }
      continue;
    }
    missingCaptures.push({ row: row.id, file: file || row.url });
    findings.push({
      name: 'handoff-capture-missing',
      severity: 'fail',
      detail: `${row.id} names ${file || row.url}, which is not on disk`,
    });
  }

  const structural = chain.problems.filter((p) => p.rule !== 'ledger-missing');
  const spellings = new Set();
  for (const problem of structural) {
    const finding = {
      name: 'handoff-chain-broken',
      severity: 'fail',
      // One line per capture, for the same reason the remedy is stated once: a
      // paragraph per capture buries the capture names.
      detail: `${problem.rule}${problem.kind ? `/${problem.kind}` : ''}: ${problem.detail}`,
      kind: problem.kind,
      // The chain check's rule, a constant of its own: the validator lists each rule's problems as a kind of their own
      // (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F8; ADR-0263, amended again).
      rule: problem.rule,
    };
    findings.push(finding);
    // Missing sequence links cannot establish travel or loss while entries are unreadable.
    // Restore parsing first; missing captures and altered bodies still have their own cause.
    if (ledgerUnparsed.length && ['ledger-unparsed', 'seq', 'prev', 'entry-hash'].includes(problem.rule)) parseConsequences.add(finding);
    // A capture on disk only in another spelling than its entry's travelled; it is misnamed.
    if (problem.rule === 'raw-spelling') {
      spellings.add(finding);
      misspelled.push({ seq: problem.seq, file: problem.onDisk, named: rawPath(problem.file),
        fix: misspellingFix({ cited: rawPath(problem.file), file: problem.onDisk, named: rawPath(problem.file) }) });
    }
  }

  // Present, empty, and captures on disk: lost here, not left behind.
  // Or entries missing for captures that are here - a torn last line of a longer ledger.
  const ledgerLost = snapshot.ledger.present
    && !ledgerUnparsed.length
    && ((!snapshot.ledger.entries.length && snapshot.captures.entries.length > 0) || unledgered.length > 0);
  // A capture changed after its fetch is here, and so is its ledger entry: nothing failed to
  // travel, the bytes changed (alteredRemedy). A broken chain beside it still did.
  const altered = chain.problems
    .filter((p) => p.rule === 'body-unmodified' && p.kind === 'modified')
    .map((p) => ({ file: p.file, line: p.line }));
  const travelled = findings.filter((f) => (f.name !== 'handoff-chain-broken' || (f.kind !== 'line-endings' && f.kind !== 'modified'))
    && f.name !== 'handoff-capture-unledgered'
    && f.name !== 'handoff-capture-misspelled'
    && f.name !== 'handoff-evidence-empty'
    && !(f.name === 'handoff-evidence-unparsed' && f.kind === 'hidden')
    && !spellings.has(f)
    && !parseConsequences.has(f)
    && !(ledgerLost && f.name === 'handoff-ledger-empty'));
  const report = {
    root,
    ok: findings.length === 0,
    findings,
    missingCaptures,
    unledgered,
    // A capture named in two spellings, by a Raw cell or by its ledger entry (ADR-0248).
    misspelled,
    lineEndings,
    altered,
    // "Something did not travel" is anything that is not a line-ending rewrite, a capture
    // changed after its fetch, a capture named in two spellings, an evidence table a block hides or without a row, or a ledger that lost
    // entries here.
    didNotTravel: travelled.length > 0,
    ledgerLost,
    ledgerUnparsed: ledgerUnparsed.map((p) => ({
      line: p.line,
      // Physical line numbers include blank lines, just as readLedger and tail repair do.
      tail: p.line === snapshot.ledger.lines.findLastIndex((line) => line.trim()) + 1,
    })),
    entries: snapshot.ledger.entries.length,
    rows: snapshot.evidence.length,
    fetched: fetchedRange(snapshot, now),
    // Not a finding: the corpus can arrive whole while the brief is unreviewed. The CLI
    // says so, because phase 2 starts from that file.
    brief: briefReview(snapshot),
    // No ledger entry, no evidence row, no capture: nothing was ever collected, so there is
    // nothing that could have failed to travel. The CLI says so on a collector.
    nothingCollected: !ledgerUnparsed.length && !snapshot.ledger.entries.length && !snapshot.evidence.length && !snapshot.captures.entries.length,
  };
  const remedy = handoffRemedy(report);
  if (remedy) report.findings.push({ name: 'handoff-remedy', severity: 'info', detail: remedy });
  report.remedy = remedy;
  return report;
}

/**
 * `{ from, to, oldestDays }`: the first and last day the current evidence rows' captures were
 * fetched, and how many whole days before `now` the first one was; null when no current row
 * carries a date that parses. Each row is dated as stale-evidence dates it (`freshnessDay`):
 * by the capture its Raw cell names, whose `retrieved` is under the ledger's hash, and by the
 * table's editable Retrieved cell when the Raw cell names none (G8).
 *
 * Current rows: every row but those a later capture of the same URL superseded
 * (`supersededRows`, ADR-0026). Counted, a page the collector re-checked kept its first
 * fetch's age for as long as history is kept, and the line could not tell a re-checked
 * snapshot from a stale one (review, 2026-10-20). Not only the cited rows: the arrival
 * question stays free of the contract, and an uncited row can only make the snapshot look
 * older. A day shaped like a date that is not one (`2026-00-13`) is left out rather than
 * printed as "null days", and a capture dated after this machine's clock - the day of slack
 * hygiene's future-date allows - is 0 days old, not -1.
 */
function fetchedRange(snapshot, now) {
  const superseded = supersededRows(snapshot);
  const days = snapshot.evidence
    .filter((row) => !superseded.has(String(row.id ?? '').toUpperCase()))
    .map((row) => freshnessDay(snapshot, row))
    .filter((day) => day && ageInDays(day, now) !== null)
    .sort();
  if (!days.length) return null;
  return { from: days[0], to: days.at(-1), oldestDays: Math.max(0, ageInDays(days[0], now)) };
}

/**
 * Whether the printed git commands would run from `root`: git's own answer to
 * `rev-parse --is-inside-work-tree`, asked from that folder. It was `root/.git` alone, so a
 * nested decision project (ADR-0030, `docs/decisions/<name>/`), which has none of its own,
 * was told it had "no git metadata" (first external review, 2026-10-04); then a walk up for a
 * `.git` entry, which walked past a bare repository the project sat inside and printed a
 * checkout that git refused with "this operation must be run in a work tree" (second review,
 * verified by running). The commands are git's, so git decides whether they run - ceilings,
 * bare repositories, worktree files and all. Without git on PATH the walk is the best answer
 * left, and it stops at a GIT_CEILING_DIRECTORIES entry as git would.
 */
export function insideRepository(root, options) {
  return repositoryState(root, options).inside;
}

/**
 * `{ inside, refused }`: whether git says `root` is in a work tree, and, when git answered
 * with something other than yes or "not a git repository", the first line of what it said -
 * `fatal: detected dubious ownership in repository at ...` is a refusal to READ metadata that
 * is there, and the remedy that then said "no git metadata, copy the corpus from the machine
 * that has the repository" sent the operator to fix the wrong thing (third external review,
 * 2026-10-04). No command is printed either way; the explanation differs. Asked in the C locale, for
 * its words are read: a German git's "Kein Git-Repository" was taken for such a refusal, and the
 * operator was sent to repair a repository that is not there (the phase-2 review of the tests and
 * harness, round 8, 2026-12-24, finding 8).
 */
export function repositoryState(root, { run = spawnSync } = {}) {
  const dir = path.resolve(root);
  const answer = run('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { env: { ...askingGit(), LC_ALL: 'C' }, encoding: 'utf8', windowsHide: true });
  if (answer?.error?.code === 'ENOENT') return { inside: gitEntryAbove(dir), refused: null };
  const inside = answer?.status === 0 && String(answer.stdout ?? '').trim() === 'true';
  if (inside) return { inside, refused: null };
  const said = String(answer?.stderr ?? '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
  const notARepo = /not a git repository|must be run in a work tree/i.test(said) || (answer?.status === 0 && !said);
  return { inside: false, refused: notARepo ? null : (said || `git exited ${answer?.status ?? 'without a status'}${answer?.error ? ` (${answer.error.code ?? answer.error.message})` : ''}`) };
}

/**
 * The fallback without git: a `.git` entry in the PHYSICAL ancestry of `dir` - realpath first,
 * because a junction or symlink's lexical parents are not where git looks (a project reached
 * through a junction into a repository was told "no git metadata", and one linked out of it
 * was given the repository's commands; third external review, 2026-10-04). Ceilings as git
 * reads GIT_CEILING_DIRECTORIES: absolute entries only (relative ones are ignored), each
 * resolved through realpath until an EMPTY entry, after which the rest are taken as written.
 */
function gitEntryAbove(dir) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const ceilings = new Set();
  let resolve = true;
  for (const entry of String(process.env.GIT_CEILING_DIRECTORIES ?? '').split(path.delimiter)) {
    if (entry === '') { resolve = false; continue; }
    if (!path.isAbsolute(entry)) continue;
    ceilings.add(resolve ? real(entry) : entry);
  }
  for (let p = real(dir); ; p = path.dirname(p)) {
    if (exists(path.join(p, '.git'))) return true;
    const parent = path.dirname(p);
    if (parent === p || ceilings.has(parent)) return false;
  }
}

/**
 * A capture named in two spellings one fold of the key apart - letter case, Unicode form, a compatibility form or a
 * default-ignorable code point - by a Raw cell, or by its ledger entry and the file on disk (ADR-0248). Nothing failed to
 * travel and no entry was lost, so neither of those remedies applies, and each sent the operator to the wrong machine or
 * to restore a ledger that was whole. The file and every Raw cell take the name the ledger records. One line per change,
 * naming the rows and entries it settles.
 *
 * The filesystems that fold each pair are `TWO_SPELLINGS`'s, the words every finding about two spellings shares: this
 * paragraph named case, Unicode form and default-ignorable code points alone, and Windows and macOS for a pair one
 * compatibility form apart, which they keep as two files (the phase-2 review of the remote route, round 4, 2026-11-13,
 * R4-F11). Each line is `misspellingFix`'s, asked again with `repository` (git's answer, which `handoffRemedy` asks):
 * outside a repository it names no git command, as the remedies beside it print none there (R4-F12). An entry that
 * carries no names keeps the words it carries.
 *
 * Each line prints through `printable`, a joiner escaped with every other character a terminal draws as
 * nothing: through `printableLine`, which keeps the joiners as typed, two names one zero-width
 * non-joiner apart - the case this remedy exists for - printed as "rename X to X" (the phase-2 review of
 * the CLI output and escaping, round 2, 2026-11-13, finding 7; ADR-0218, amended 2026-11-13). The lines
 * then say the names are shown escaped, that the escape is not the name, and where `--json` holds them as
 * they are; `git mv` reads no names from a file, so no names file can carry the rename.
 */
export function misspelledRemedy(misspelled = [], { repository = null } = {}) {
  const byFix = new Map();
  for (const m of misspelled) {
    const fix = m.file === undefined || m.named === undefined ? m.fix
      : misspellingFix({ cited: m.cited ?? m.named, file: m.file, named: m.named }, { repository });
    byFix.set(fix, [...(byFix.get(fix) ?? []), m.row ?? `seq ${m.seq}`]);
  }
  const changes = [...byFix].map(([fix, who]) => `${who.join(', ')}: ${fix}`);
  const hidden = changes.some((change) => printable(change) !== change);
  return [
    'A capture is named in two spellings that differ only in letter case, Unicode form, a compatibility form or a',
    'default-ignorable code point. Nothing failed to travel and no ledger entry is lost:',
    `${TWO_SPELLINGS}, so this corpus means one thing on one machine and another on the next.`,
    'The name the ledger records is the capture\'s - the ledger is evidence and is not rewritten - so',
    'the file and every Raw cell take it:',
    ...(hidden ? [
      '(each character a terminal would not show as itself - a zero-width joiner or non-joiner too - is',
      'shown as its escape below, so the two spellings read apart; type the name as the ledger spells it,',
      'not the escape: handoff --json lists both names as they are, in misspelled)',
    ] : []),
    '',
    ...changes.map((change) => `    ${printable(change)}`),
    '',
    'Make the change where the corpus is kept (the collector machine), commit and push it, then',
    'pull here.',
  ].join('\n');
}

/** The remedy is picked from the CAUSE, never printed as a constant. */
export function handoffRemedy(report) {
  const parts = [];
  // Whether this is inside a repository at all decides which remedies are even runnable.
  const { inside: isRepo, refused } = repositoryState(report.root ?? '.');
  if (report.didNotTravel) parts.push(HANDOFF_REMEDY);
  if (report.ledgerLost) parts.push(ledgerLostRemedy());
  if (report.misspelled?.length) parts.push(misspelledRemedy(report.misspelled, { repository: isRepo }));
  if (report.findings?.some((f) => f.name === 'handoff-evidence-unparsed' && f.kind === 'hidden')) parts.push(HIDDEN_EVIDENCE_REMEDY);
  if (report.findings?.some((f) => f.name === 'handoff-evidence-empty')) parts.push(emptyEvidenceRemedy());
  for (const problem of report.ledgerUnparsed ?? []) {
    parts.push(problem.tail
      ? `${PATHS.ledger} line ${problem.line}: the last line is torn (an interrupted append): ${kitCommand('doctor.mjs', '--fix-arity')} drops it. Run handoff again after repair.`
      : `${PATHS.ledger} line ${problem.line}: a broken line inside the chain cannot be repaired here: restore research/raw/.fetches.jsonl from git, then run handoff again.`);
  }
  if (report.altered?.length) parts.push(alteredRemedy(report.altered.map((e) => e.file), { isRepo, refused }));
  if (report.lineEndings?.length) {
    const attributes = readText(path.join(report.root ?? '.', '.gitattributes')) ?? '';
    const pinned = /^research\/raw\/\*\s+text\s+eol=lf\s*$/m.test(attributes);
    // The registered prior is pinned by the scaffold's research/*.md line, or by a line of its own.
    const priorPinned = /^research\/(?:\*\.md|PRIOR\.md)\s+text\s+eol=lf\s*$/m.test(attributes);
    parts.push(lineEndingRemedy(report.lineEndings.map((e) => e.file), { isRepo, pinned, priorPinned, refused }));
  }
  return parts.join('\n\n');
}

/** `{ state, todo, hidden }`: the brief's state, its judged sections with no answer, and of those the ones GitHub does not show, each with the line that hides it. */
export function briefReview(snapshot) {
  const text = snapshot.brief?.present ? snapshot.brief.text : '';
  const state = briefState(text);
  const open = state === 'draft' ? JUDGED_SECTIONS.map((key) => judgedSection(text, key)).filter((section) => !section.answered) : [];
  return { state, todo: open.map(({ key }) => key), hidden: Object.fromEntries(open.filter((s) => s.hiddenFrom).map((s) => [s.key, s.hiddenFrom])) };
}
