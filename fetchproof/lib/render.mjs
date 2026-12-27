// render.mjs - terminal tables and Markdown findings. Presentation only (ADR-0143).

import path from 'node:path';
import { escapeAroundCode } from './corpus.mjs';

const SEVERITY_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };

export function renderTable(rows, columns) {
  if (!rows.length) return '';
  // Deliberately NOT `Math.max(col.header.length, ...rows.map(...))`. The spread passes
  // one ARGUMENT per row, and V8 runs out of stack somewhere past 100,000 of them:
  // measured 2026-09-28, 50,000 rows rendered and 200,000 threw
  // `RangeError: Maximum call stack size exceeded` - a crash with a raw stack trace
  // where a report is supposed to be. A fold has no ceiling and costs nothing.
  const widths = columns.map((col) => rows.reduce(
    (widest, row) => Math.max(widest, String(col.value(row) ?? '').length),
    col.header.length,
  ));
  const line = (cells) => cells.map((cell, i) => String(cell ?? '').padEnd(widths[i])).join('  ').trimEnd();
  const out = [line(columns.map((c) => c.header)), line(widths.map((w) => '-'.repeat(w)))];
  for (const row of rows) out.push(line(columns.map((c) => c.value(row))));
  return out.join('\n');
}

/**
 * The findings as a table, one row each. A finding's detail quotes the files it judges - a contract's
 * header, an evidence row's ID, URL or quote, a capture's front matter, a V8 message over plan.json - and
 * printed as it stood, a vertical tab, an ESC sequence or a BEL in a quoted header or row reached the
 * terminal raw: in the probe of 2026-11-10 a DISCOVERY.md header holding an OSC title write and a
 * clear-screen, and an evidence row's ID holding the same, drove the terminal from preflight's table (the
 * reader's words had made a carriage return alone a space, and nothing else; found while fixing the
 * reader's words in ce76cf4; ADR-0218, amended, whose "not covered" named the checks' quotes of corpus
 * text). So each detail prints as one line of `printableLine`: the joiners, which a contract worded in
 * Persian holds, as typed, and every other character `printable` escapes as an escape.
 */
export function renderFindings(findings, { showPass = false } = {}) {
  const rows = findings
    .filter((f) => showPass || f.severity !== 'pass')
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
  if (!rows.length) return '';
  return renderTable(rows, [
    { header: '', value: (f) => f.severity },
    { header: 'check', value: (f) => (f.rule && f.rule !== f.check ? `${f.check}/${f.rule}` : f.check) },
    { header: 'detail', value: (f) => printableLine(f.detail ?? '') },
  ]);
}

/**
 * Preserve the supplied evaluation's warnings without re-running or interpreting it, as Markdown that
 * shows them. The brief, the audits and the package's README-FIRST.md and collection summary print
 * this list, and a warning copies text from outside into it: a server's `Content-Type` charset, which
 * the keyless transport names in a capture's `omitted`, or a short quote moved out of the brackets of
 * its cell, where GitHub links nothing. Printed as given, `<?x > <!-- ?>` there hid all that followed
 * the list on GitHub - the brief's verified table, the audit's three tables, the package's review
 * steps (the re-review of c0bdbbf, C36b-F1; ADR-0207, amended). So a warning's detail, fix and
 * targets are written as text read anywhere, their line ends as spaces so that each stays one list
 * item; one with no `<` and no line end prints as given. A code span the warning pairs itself is
 * left as it stands (`escapeAroundCode`): a backslash before its `<` showed, as in a short quote of
 * `<select>` in one (the re-review of e5d445e, C36c-F3). The item and its Fix line are one paragraph,
 * where GitHub pairs backticks across the line, so the two are escaped together.
 */
export function renderGateWarnings(verdict) {
  if (!verdict) return '**Gate warnings: not evaluated in this run.**';
  if (!Array.isArray(verdict.warnings)) return '**Gate warnings: not supplied with this evaluation.**';
  const warnings = verdict.warnings;
  const oneLine = (value) => String(value).replace(/\r\n?|\n/g, ' ');
  const lines = [
    `**Gate warnings from this evaluation: ${warnings.length}.**`,
    '',
    'These findings apply to the whole corpus at the time of this evaluation. Re-run',
    'preflight after edits; this list is not a fresh evaluation of the resulting document.',
  ];
  if (warnings.length) {
    lines.push('');
    for (const finding of warnings) {
      const code = finding.rule && finding.rule !== finding.check
        ? `${finding.check}/${finding.rule}` : finding.check;
      const targets = [finding.row, finding.unknown]
        .filter((value) => value !== undefined && value !== null && String(value) !== '')
        .map(oneLine);
      const item = `**${code}**${targets.length ? ` (${targets.join(', ')})` : ''}: ${oneLine(finding.detail)}`;
      const [head, fix] = escapeAroundCode(finding.fix ? `${item}\nFix: ${oneLine(finding.fix)}` : item).split('\n');
      lines.push(`- ${head}`);
      if (fix !== undefined) lines.push(`  ${fix}`);
    }
  }
  return lines.join('\n');
}

// What `printable` escapes, named by Unicode property so that no character a list leaves out
// passes: the controls (`Cc`: C0, DEL and C1, U+0085 among them), the line and paragraph separators
// (`Zl`, `Zp`), the format characters (`Cf`: the soft hyphen, the zero-width and directional marks,
// the bidirectional embeddings, overrides and isolates, the byte-order mark, the interlinear
// annotation marks, the tag characters), a surrogate that pairs with nothing (`Cs`), and every
// character Unicode lets a renderer draw as nothing (`Default_Ignorable_Code_Point`: besides those,
// the variation selectors, the Hangul fillers, the combining grapheme joiner). A list of BMP ranges
// let the tag characters U+E0000-E007F, the variation selectors and the Hangul fillers print raw,
// unseen in a line a person reads to decide (re-review of #442, second pass, 2026-11-06).
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;

function escaped(text) {
  return text.replace(UNPRINTABLE, (character) => {
    const code = character.codePointAt(0);
    const hex = code.toString(16);
    return code > 0xffff ? `\\u{${hex}}` : code > 0xff ? `\\u${hex.padStart(4, '0')}` : `\\x${hex.padStart(2, '0')}`;
  });
}

/**
 * Text read from a package or the network, with each character `UNPRINTABLE` names as `\xNN`
 * (`\uNNNN` above U+00FF, `\u{NNNNN}` above U+FFFF), so it cannot begin a line, drive the terminal or
 * hide in it. It escaped C0 and DEL alone, and a reader that splits lines on U+0085, U+2028 or
 * U+2029 - Python's `splitlines`, a JavaScript `^` under the `m` flag - read a line the package
 * wrote, one saying PASS among them (re-review of #442's follow-up, 2026-11-06).
 *
 * `asGiven` names the operator's own text the line quotes - the folder given as `--out` - and each
 * place it stands prints as it was given, as `printableFile` prints a saved file's folder: escaped,
 * a folder spelled with a joiner (Persian's U+200C, an emoji sequence's U+200D) printed as one that
 * does not exist, so a refusal named a path that was not the one typed (a residual of #442, named in
 * ADR-0200's consequences; ADR-0218).
 *
 * What it writes is read back where a quote is compared (`unescapePrinted`): a sentence copied from
 * a printed line, escapes and all, is found in the capture it came from (ADR-0238).
 */
export function printable(value, { asGiven = [] } = {}) {
  return keptAsGiven(String(value), asGiven, escaped);
}

// `text` with each place it quotes one of `asGiven` as it is - the longer of two that begin at one place - and every run
// between them through `escape`.
function keptAsGiven(text, asGiven, escape) {
  const kept = (Array.isArray(asGiven) ? asGiven : []).map(String).filter((part) => part !== '' && text.includes(part));
  if (!kept.length) return escape(text);
  let out = '';
  let at = 0;
  for (;;) {
    let start = -1;
    let part = '';
    for (const candidate of kept) {
      const found = text.indexOf(candidate, at);
      if (found !== -1 && (start === -1 || found < start || (found === start && candidate.length > part.length))) {
        start = found;
        part = candidate;
      }
    }
    if (start === -1) return out + escape(text.slice(at));
    out += escape(text.slice(at, start)) + part;
    at = start + part.length;
  }
}

// The joiners U+200C and U+200D, which Persian's words, an Indic conjunct and an emoji sequence are spelled with.
const JOINER = /(\p{Join_Control})/u;

/**
 * A document a person reads whole, as `printable` writes it, line by line - each line feed, and the carriage
 * return before one, kept as the line end it is - but for the joiners U+200C and U+200D, which print as typed:
 * escaped run by run between them, the rule evidence-context keeps for the unknown's own lines (`contractText`,
 * ADR-0218's second amendment), where a word of Persian, an Indic conjunct or an emoji sequence showed escapes
 * where it is joined; a joiner begins no line, drives no terminal and spells nothing alone. Every other character
 * `printable` escapes shows as an escape, an emoji's U+FE0F and a directional mark among them.
 * Split, not `asGiven`, whose search for its next match starts again at each one: over a long run of joiners that
 * is quadratic. `audit --show` prints an audit so: an audit holds the contract's, the map's and the brief's words
 * beside a page's text - the evidence rows' Findings and URLs - with no field to tell them apart, and it printed a
 * page's ESC sequence, U+2028 and U+0085 as they were (found while fixing the re-review of 2fe548f, C15-F2; named in
 * ADR-0218's amendments as not covered; ADR-0218's third amendment). A field `audit` reads from the audit folder
 * prints as one line (`printableLine`). `asGiven` as `printableLine` takes it, line by line.
 */
export function printableLines(text, options) {
  const lines = String(text).split('\n');
  return lines.map((line, at) => {
    const end = at < lines.length - 1 && line.endsWith('\r') ? '\r' : '';
    const words = end ? line.slice(0, -1) : line;
    return `${printableLine(words, options)}${end}`;
  }).join('\n');
}

/**
 * One field as a line of `printableLines` prints: escaped run by run between the joiners U+200C and U+200D, which
 * print as typed - a line feed and a carriage return escaped with the rest, as a field holds no line end of its own.
 * `audit` printed the manifest's topic, slug, version and date through `printableLines`, which keeps those two as a
 * document's line ends, so `--list` printed a topic holding them as three lines, two beginning PASS; and `--zip`
 * printed the bundle's name, made of the manifest's key, version and date, as it stood, its U+2028 and U+0085 raw
 * (the re-review of 90d6b4e, C41-F2; ADR-0218, amended).
 *
 * `{ asGiven }` names the operator's own folder, as `printable` takes it (decision 5): each place the line quotes it
 * prints as it is. The lock refusals name the project's folder in the command that removes the lock, and their
 * printers escaped it, so a folder spelled with a zero-width space was named as one that is not there and the command
 * reached no file (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 4; ADR-0218, amended
 * 2026-11-13). A printer passes only a folder `printsAsTyped` holds for. Any other second argument - an index, from
 * `map` - is no option.
 */
export function printableLine(text, options) {
  return keptAsGiven(String(text), options?.asGiven, (run) => run.split(JOINER).map((part, k) => (k % 2 ? part : printable(part))).join(''));
}

// What a folder cannot carry into a line a person types or copies as it is: a control (`Cc`: a line feed, ESC, U+0085),
// a line or paragraph separator, which end a line for some readers, a bidirectional control, which reorders what the
// terminal shows around it, a surrogate that pairs with nothing, which a UTF-8 writer prints as U+FFFD - and a character
// Unicode lets a renderer draw as nothing (`Default_Ignorable_Code_Point`, DerivedCoreProperties.txt): the variation
// selectors, the Hangul fillers, the tag characters, the combining grapheme joiner, the invisible operators U+2061 to
// U+2064, the deprecated format characters U+206A to U+206F, the Mongolian vowel separator, the language tag U+E0001, the
// shorthand and musical format controls - but for the joiners (`Join_Control`), which Persian's words and an Indic
// conjunct are spelled with, and four format characters that lay the text out between two graphemes: the zero-width
// space, the word joiner, the byte-order mark and the soft hyphen. A run of tag characters
// behind one letter spells ASCII no one sees, and one of variation selectors a byte each; both printed raw in the Fix and
// GATE_OFF lines and in "Judged by" (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 3).
// The class kept 24 format characters typed past those four and the joiners - a run of them spells a sentence in hex, a
// character a digit - and the lock refusals, which name the working folder as it is where this holds, printed such a
// folder raw where they had escaped it (round 3, 2026-11-14, finding 3; ADR-0218, amended 2026-11-14). One of the four,
// or one joiner, spells nothing alone, but a run of them spells a text as well - in base 4, or in base 2 - for a reader
// that decodes it, and the words said they "spell nothing" (round 4, 2026-11-15, finding 10). They print as typed as
// ADR-0218's second, fifth and seventh amendments decided, which is the owner's to reverse (amended 2026-11-15).
// Built as the module runs, here and below: written out, the `v` flag, new in Node 20, is a syntax error that ends every
// command on an older Node before `require-node.mjs` can name the one it needs (Fable's review, 2026-12-24, F-105).
const UNTYPED = new RegExp(String.raw`[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}\p{Cs}[\p{Default_Ignorable_Code_Point}--[\p{Join_Control}\u00AD\u200B\u2060\uFEFF]]]`, 'v');
// An emoji Unicode recommends (UTS #51's RGI emoji set: emoji-sequences.txt and emoji-zwj-sequences.txt) is one picture,
// and what its sequence holds - an emoji's U+FE0F, a subdivision flag's tag characters - hides nothing: such a folder
// prints as typed, as one an emoji picker named does.
const RGI_EMOJI = new RegExp(String.raw`\p{RGI_Emoji}`, 'gv');

/**
 * Whether a folder a printed command or path names - the text the operator types or copies as given - prints as it is:
 * it holds no character that ends a line, drives a terminal, reorders what it shows or is text hidden from the person
 * who reads the line (`UNTYPED`), outside an emoji Unicode recommends. A zero-width space, a byte-order mark, a soft
 * hyphen, a joiner or an emoji's U+FE0F prints so; escaped, the command named a folder that is not there, and did not
 * run (the phase-2 review of the CLI output and escaping, 2026-11-10, F4, a regression of ADR-0218's fifth amendment).
 * A folder this answers false for is named escaped, and no command into it is printed, as handoff names a capture it
 * cannot quote (`unsafeNote`; ADR-0218, amended 2026-11-13).
 */
export function printsAsTyped(text) {
  return !UNTYPED.test(String(text).replace(RGI_EMOJI, ' '));
}

// What a shell the kit names - cmd.exe, Windows PowerShell 5.1 and PowerShell 7, a POSIX sh - reads inside plain double
// quotes as something other than the name's own character, or as a pattern: the double quote, and the curly ones
// PowerShell takes for it (U+201C, U+201D, U+201E: the text after one runs as code there); `$` and the backtick, which sh
// and PowerShell expand, `$(...)` running a command; `%`, which cmd.exe expands as `%NAME%` inside quotes; `!`, an
// interactive bash's history; the backslash, sh's escape inside quotes and a separator to cmd and PowerShell; `[` and
// `]`, which PowerShell's Set-Location and Remove-Item read as a pattern - `cd "dir[1]"` enters dir1; and `*` and `?`,
// a pattern to every one of them (NTFS refuses both in a name; a POSIX name may hold them). The curly quotes, `%`, `!`
// and the brackets were checked 2026-11-13 in Windows PowerShell 5.1, cmd.exe and Git for Windows' bash; `$` and the
// backtick by the review's own runs.
const SHELL_READS = new Set(['"', '$', '`', '%', '!', String.fromCharCode(92), '*', '?', '[', ']',
  String.fromCharCode(0x201c), String.fromCharCode(0x201d), String.fromCharCode(0x201e)]);

/**
 * Whether a path, its names joined by `/`, can be named in a printed command - in plain double quotes, with no escape -
 * that every shell the kit names reads as the path itself: it prints as typed (`printsAsTyped`), holds no character a
 * shell reads otherwise (`SHELL_READS`), and does not begin with `-`, which sh's `cd` takes for an option, with `~`,
 * which PowerShell reads as the home folder however it is quoted (about_Providers: "The `~` character can be used to
 * represent the provider's home directory"; Windows PowerShell 5.1's `cd "~/x"` reached the home folder's `x`), or
 * with `+`, which PowerShell 7 reads alone as the next location of its history (Set-Location: "PowerShell 6.2 added
 * support for - and + as a values for the Path parameter") and zsh's `cd` before a number as an entry of its directory
 * stack (the phase-2 review of the CLI output and escaping, round 3, 2026-11-14, finding 4). No one quoting
 * is read as written by cmd.exe, PowerShell and sh alike, so a path this answers false for is named with no command, as
 * handoff names a capture it cannot quote (ADR-0070). The commit gate's `cd` quoted a folder by sh's rules alone, and in
 * PowerShell the printed `cd` into a folder named `p$(...)` ran what the name held (the phase-2 review of the CLI output
 * and escaping, round 2, 2026-11-13, finding 1; ADR-0218, amended 2026-11-13). A caller holding a Windows path joins its
 * names with `/` before it asks, and prints the path as it is.
 */
export function printsInCommand(text) {
  const word = String(text);
  return word !== '' && !'-~+'.includes(word[0]) && printsAsTyped(word) && ![...word].some((character) => SHELL_READS.has(character));
}

// The spellings the kit writes a character it escapes in, lower-case hex as each writes it: `printable`'s `\x` and
// two digits to U+00FF, `\u` and four to U+FFFF, `\u{N}` past it; and JSON's `\u` and four, which JSON.stringify
// writes for a control it does not write as `\b`, `\t`, `\n`, `\f` or `\r`, and `printableJson` for the rest,
// two of them for a character past U+FFFF (`high`, `low`).
const BACKSLASH = String.fromCharCode(92);
const KIT_ESCAPE = new RegExp(`${BACKSLASH}${BACKSLASH}(?:u(d[89ab][0-9a-f]{2})${BACKSLASH}${BACKSLASH}u(d[c-f][0-9a-f]{2})|x([0-9a-f]{2})|u([0-9a-f]{4})|u[{]([1-9a-f][0-9a-f]{4,5})[}])`, 'g');
const JSON_SHORT = new Set([0x8, 0x9, 0xa, 0xc, 0xd]);
const ESCAPED_ONE = new RegExp(UNPRINTABLE.source, 'u');
const isHigh = (unit) => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * `text` with each escape the kit writes for a character `printable` escapes (`KIT_ESCAPE`) read back as that
 * character, and every other backslash as it stands: `\x41`, `\u00e9` and `\u{1f600}` stay text, and so does a
 * spelling the kit never writes - `\u{a}`, `\u200B`, `\u000a`. The quote comparison reads both of its sides so
 * (`normalizeForMatch`): evidence-context escapes a page's hidden characters in its excerpt, its Finding and the
 * extractor's pick (ADR-0218, amended), and a sentence copied from them into `[quote: ...]` held `\u200b`, `\xad`
 * or `\x09` where the capture holds the character, and was quote-not-found, a FAIL under every policy (the
 * re-review of 545851b, C15b-F4; ADR-0238). Not an inverse: a page's own six characters `\u2028` print as a real
 * U+2028 does, and both are read as U+2028 - on both sides, so a quote copied from the capture itself compares
 * with it as it did.
 *
 * Each surrogate escape was read alone, a lone surrogate being one `printable` escapes, so two of them joined into
 * any character past U+FFFF - an emoji, or a mathematical letter NFKC folds to ASCII - and a quote whose shown text
 * was escapes alone was found (the re-review of 74647cc, C15c-F1; ADR-0238, amended). Two read as their character
 * only where it is one the kit escapes, as `printableJson` writes it, and stay text otherwise; a surrogate escape
 * with no partner beside it reads as the code unit it names, as `printable` writes one an excerpt's cut left
 * alone, and one beside a raw partner stays text. Such a unit pairs with nothing here, but read so and kept, two of
 * them with a character between that the comparison drops later - a zero-width space, `_`, a backtick - stood
 * together after that drop and formed their character, so the comparison drops every lone surrogate first
 * (`normalizeForMatch`; the re-review of 90d6b4e, C41-F1).
 */
export function unescapePrinted(text) {
  const s = String(text);
  return s.replace(KIT_ESCAPE, (escape, high, low, byte, unit, point, at) => {
    if (high) {
      const pair = String.fromCharCode(Number.parseInt(high, 16), Number.parseInt(low, 16));
      return ESCAPED_ONE.test(pair) ? pair : escape;
    }
    const code = Number.parseInt(byte ?? unit ?? point, 16);
    if (code > 0x10ffff || (unit !== undefined && JSON_SHORT.has(code))) return escape;
    const character = String.fromCodePoint(code);
    if (!ESCAPED_ONE.test(character)) return escape;
    if (isHigh(code) && isLow(s.charCodeAt(at + escape.length))) return escape;
    if (isLow(code) && isHigh(s.charCodeAt(at - 1))) return escape;
    return character;
  });
}

// The white space a JSON writer leaves between its tokens. `JSON.stringify` writes every C0
// character inside a string as an escape, so these three, met raw in its text, stand outside one.
const JSON_SPACE = new Set(['\t', '\n', '\r']);

/**
 * A JSON text - what `JSON.stringify` or `canonicalJson` wrote - with each character `printable`
 * escapes written as JSON's own escape, `\uNNNN` (a pair of them past U+FFFF), so a parser reads
 * the value that was sent and the text holds nothing that begins a line, drives a terminal or hides.
 * `JSON.stringify` escapes C0, `"`, the backslash and a lone surrogate, and nothing else: DEL, C1,
 * U+2028, the format characters and the tag characters went out raw in `--json` and in the MCP
 * server's replies (residuals of #442; the fresh-eyes review of #441 and #442, C5-F1; ADR-0218).
 * `printable` over a value instead would change it: a path with a joiner would name a folder that
 * does not exist, and a package's own `\u2028` text and a real U+2028 would read alike.
 */
export function printableJson(text) {
  return String(text).replace(UNPRINTABLE, (character) => {
    if (JSON_SPACE.has(character)) return character;
    let written = '';
    for (let index = 0; index < character.length; index += 1) {
      written += `\\u${character.charCodeAt(index).toString(16).padStart(4, '0')}`;
    }
    return written;
  });
}

/**
 * `value` with `clean` asked of every string in it, at any depth of its arrays and plain objects;
 * its keys, numbers, booleans and nulls as they are, and the value itself untouched. A JSON
 * payload is redacted so (`clean` = `redact`) before it is written: `redact` reads words, and in the
 * JSON's text an escape such as `\t` before a token leaves no word boundary in front of it - the
 * order `renderProblems` keeps for the same reason (ADR-0218).
 */
export function cleanStrings(value, clean) {
  if (typeof value === 'string') return clean(value);
  if (Array.isArray(value)) return value.map((item) => cleanStrings(item, clean));
  if (value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanStrings(item, clean)]));
  }
  return value;
}

/**
 * A file the kit wrote, as a person reads it: the folder as the operator gave it, and the name - the
 * one the artifact was stored under - passed through `clean`, then `printable`. Escaping the whole
 * path printed a folder whose name holds a joiner (Persian's U+200C, an emoji sequence's U+200D) as
 * one that does not exist, and on Windows the escape's backslash named another folder (re-review of
 * #442, second pass, 2026-11-06).
 */
export function printableFile(file, { clean = (text) => text } = {}) {
  const whole = String(file);
  const name = path.basename(whole);
  if (!name || !whole.endsWith(name)) return printable(clean(whole));
  return `${whole.slice(0, whole.length - name.length)}${printable(clean(name))}`;
}

/**
 * A package result's problems as a person reads them: the count, then each code and message, with
 * the remedy an error names as a `fix:` line under it; '' when there are none. `artifact.mjs`
 * (`validate` and `create`) and `collect-remote` print them so: collect-remote printed no remedy,
 * and its messages unescaped (re-review of #442, 2026-11-06). `clean` is asked of each field before
 * it is escaped: collect-remote passes `redact`, which an escape defeats - in `\x09ghp_...` no word
 * boundary comes before the token - so redacting the rendered text printed a credential that
 * followed a control character (re-review of the follow-up).
 */
export function renderProblems(errors, { clean = (text) => text } = {}) {
  if (!errors.length) return '';
  const shown = (value) => printable(clean(value));
  return [`${errors.length} problem(s)`, ...errors.flatMap((e) => [
    `  ${shown(e.code)}  ${shown(e.message)}`,
    ...(e.remedy ? [`      fix: ${shown(e.remedy)}`] : []),
  ])].join('\n');
}

export function heading(text) {
  return `\n${text}\n${'-'.repeat(text.length)}`;
}
