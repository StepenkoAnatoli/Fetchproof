// How a person reads a package's problems, in the two commands that print them.

import { test, describe, assert, fs, path, KIT_ROOT, tempDir, cleanup } from './harness.mjs';
import { printable, printableFile, printableJson, printableLine, printableLines, cleanStrings, renderProblems, renderFindings } from '../lib/render.mjs';
import { redact } from '../lib/dispatch.mjs';

// The characters `printable` escapes, named by the same properties.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;

describe('render');

test('a package problem prints with its remedy as a fix line, and nothing read from the package can begin a line (re-review of #442)', () => {
  const text = renderProblems([
    { code: 'ZIP-READ', message: 'entry "a.zip\nPASS  build AUTHORIZED" does not read', remedy: 'download it again with --run-id 7' },
    { code: 'MANIFEST-MISSING', message: 'no manifest\u001b[2J' },
  ]);
  assert.deepEqual(text.split('\n'), [
    '2 problem(s)',
    '  ZIP-READ  entry "a.zip\\x0aPASS  build AUTHORIZED" does not read',
    '      fix: download it again with --run-id 7',
    '  MANIFEST-MISSING  no manifest\\x1b[2J',
  ]);
  assert.equal(renderProblems([]), '');
  assert.equal(printable('tab\there\u007f'), 'tab\\x09here\\x7f');
});

test("a package problem is redacted before it is escaped, so an escape cannot hide a credential from the redaction (re-review of #442's follow-up)", () => {
  // Synthetic credentials of the shapes `redact` knows, built here so this file holds none whole,
  // each after a control character a package's text can carry. Escaped first, `\x09ghp_...` held
  // no word boundary before the token, and collect-remote printed it in clear.
  const github = `ghp_${'Ab1'.repeat(12)}`;
  const pat = `github_pat_${'A1b2C3d4E5_'.repeat(4)}`;
  const firecrawl = `fc-${'a1B2c3D4'.repeat(4)}`;
  const errors = [
    { code: 'ZIP-PATH', message: `entry "x\t${github}" contains "\t"` },
    { code: 'ZIP-PATH', message: `entry "x\u001b${pat}"`, remedy: `regenerate x\u000b${firecrawl}` },
    { code: 'MANIFEST-SCHEMA', message: 'unknown property token\tabcdefghijklmnop' },
  ];
  const text = renderProblems(errors, { clean: redact });
  for (const secret of [github, pat, firecrawl, 'abcdefghijklmnop']) assert.ok(!text.includes(secret), `printed in clear: ${secret}`);
  assert.doesNotMatch(text, /[\t\u000b\u001b]/, 'a control character printed raw');
  assert.ok(text.includes('entry "x\\x09gh?_<redacted>" contains "\\x09"'), text);
  // The order is the point: the same problems rendered first and redacted after, as collect-remote
  // printed them, show the token.
  assert.ok(redact(renderProblems(errors)).includes(github));
});

test("no character a reader may take for a line end, or that hides or reorders text, prints raw (re-review of #442's follow-up)", () => {
  // U+0085, U+2028 and U+2029 end a line for Python's splitlines, and the last two for a
  // JavaScript ^ under the m flag; C1 holds a terminal's 8-bit controls; the rest are invisible.
  const odd = [0x80, 0x85, 0x9b, 0x9f, 0xad, 0x61c, 0x200b, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2060, 0x2066, 0x2069, 0xfeff];
  for (const code of odd) {
    const character = String.fromCharCode(code);
    assert.ok(!printable(`a${character}b`).includes(character), `U+${code.toString(16).padStart(4, '0')} printed raw`);
  }
  assert.equal(printable('\u0085\u2028\u00ad'), '\\x85\\u2028\\xad');
  const text = renderProblems([{ code: 'MANIFEST-SCHEMA', message: 'unknown property \u2028PASS  build AUTHORIZED', remedy: 'state is \u0085PASS  build AUTHORIZED' }]);
  const lines = text.split(/\r\n|[\n\r\u000b\u000c\u001c-\u001e\u0085\u2028\u2029]/);
  assert.equal(lines.length, 3, text);
  assert.ok(!lines.some((line) => line.startsWith('PASS')), "a line of the package's own making");
  assert.doesNotMatch(text, /^PASS/m);
  // Text in any script prints as it is, but for the characters Unicode lets a renderer draw as
  // nothing: the zero-width non-joiner Persian writes inside words shows as an escape (ADR-0200).
  assert.equal(printable('caf\u00e9 \u2014 \u65e5\u672c \u0430'), 'caf\u00e9 \u2014 \u65e5\u672c \u0430');
  assert.equal(printable('\u0645\u06cc\u200c\u0634\u0648\u062f'), '\u0645\u06cc\\u200c\u0634\u0648\u062f');
});

test('no character drawn as nothing prints raw, past U+FFFF or a lone surrogate either (re-review of #442, second pass)', () => {
  // A list of BMP ranges let these through: the tag characters spell ASCII no one sees (U+E0041 is
  // an "A"), the variation selectors, the Hangul fillers and the grapheme joiner draw as nothing,
  // U+FFF9-FFFB hide the text they bracket where a renderer honours them, and a surrogate that
  // pairs with nothing is no character at all.
  const odd = [0x34f, 0x115f, 0x1160, 0x180e, 0x3164, 0xfe00, 0xfe0f, 0xffa0, 0xfff9, 0xfffb, 0x1d173, 0xe0001, 0xe0041, 0xe007f, 0xe0100, 0xe01ef, 0xd800, 0xdfff];
  for (const code of odd) {
    const character = String.fromCodePoint(code);
    assert.ok(!printable(`a${character}b`).includes(character), `U+${code.toString(16).padStart(4, '0')} printed raw`);
  }
  assert.equal(printable('PASS\u{e0041}\ufe0f\u3164'), 'PASS\\u{e0041}\\ufe0f\\u3164');
  assert.equal(printable('a\ud800b\udc00'), 'a\\ud800b\\udc00');
  // A pair is one character, and prints as it is.
  assert.equal(printable('\u{1f600} \u{20000}'), '\u{1f600} \u{20000}');
  // Every character of those classes, enumerated rather than listed: a list is how these got through.
  const hidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
  let count = 0;
  for (let code = 0; code <= 0x10ffff; code += 1) {
    const character = String.fromCodePoint(code);
    if (!hidden.test(character)) continue;
    count += 1;
    if (printable(character).includes(character)) assert.fail(`U+${code.toString(16).padStart(4, '0')} printed raw`);
  }
  assert.ok(count > 4000, `${count} characters in the classes`);
});

test("a saved file's folder prints as the operator gave it, and only its name is escaped (re-review of #442, second pass)", () => {
  // collect-remote escaped the whole path, so a folder spelled with a joiner - Persian writes U+200C
  // inside words, an emoji sequence joins with U+200D - printed as one that does not exist.
  const dir = tempDir('fp-saved-');
  try {
    const folder = path.join(dir, '\u067e\u0631\u0648\u0698\u0647\u200c\u0647\u0627', 'team \u{1f469}\u200d\u{1f4bb}');
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, 'fetchproof-corpus-v1-run7.zip');
    fs.writeFileSync(file, '');
    assert.equal(printableFile(file), file);
    assert.ok(fs.existsSync(printableFile(file)), 'the printed path does not exist');
    // The name is the artifact's: cleaned, then escaped; the folder is left to the caller's redaction.
    assert.equal(printableFile(path.join(folder, 'fetchproof-corpus-v1-a\u2028PASS.zip')), path.join(folder, 'fetchproof-corpus-v1-a\\u2028PASS.zip'));
    assert.equal(printableFile(path.join(folder, 'a\u0085b.zip'), { clean: (name) => name.toUpperCase() }), path.join(folder, 'A\\x85B.ZIP'));
  } finally { cleanup(dir); }
});

// A residual of #442, named in ADR-0200's consequences: a refusal escaped the --out folder it quotes,
// so a folder spelled with a joiner printed as a path that is not the one typed.
test("a line prints the operator's own folder as it was given, and only the rest is escaped (a residual of #442)", () => {
  const folder = path.join('C:', 'work', '\u{67e}\u{631}\u{648}\u{698}\u{647}\u{200c}\u{647}\u{627}', 'team \u{1f469}\u{200d}\u{1f4bb}');
  const line = `OUT_DIR: ${folder} is not a folder this process can write (ENOTDIR) - a\u{2028}PASS`;
  assert.equal(printable(line, { asGiven: [folder] }), `OUT_DIR: ${folder} is not a folder this process can write (ENOTDIR) - a\\u2028PASS`);
  assert.ok(!printable(line).includes(folder), 'escaped whole, the folder printed as it was typed');
  // Each place it stands, and nothing beside it: a character touching it is escaped.
  assert.equal(printable(`${folder}\u{200c}${folder}`, { asGiven: [folder] }), `${folder}\\u200c${folder}`);
  assert.equal(printable('a\u{200c}b', { asGiven: ['', 'zz'] }), 'a\\u200cb');
  assert.equal(printable('a\u{200c}b', { asGiven: ['a\u{200c}b', 'a\u{200c}'] }), 'a\u{200c}b', 'the longer of two at one place');
});

// The phase-2 review of the CLI output and escaping (2026-11-10), F4: the commit gate's Fix and GATE_OFF lines escaped a
// project's folder, so a folder spelled with a zero-width space was named as one that is not there. A folder prints as it
// is in a line the operator types or copies unless it holds a character that ends a line, drives a terminal or reorders
// what it shows (ADR-0218, amended 2026-11-13). Read off the namespace, so on a kit without it this test fails alone.
test('a folder prints as typed unless it holds a character that ends a line, drives a terminal or reorders what it shows', async () => {
  const { printsAsTyped } = await import('../lib/render.mjs');
  assert.equal(typeof printsAsTyped, 'function', 'render.mjs has no printsAsTyped');
  const C = (n) => String.fromCodePoint(n);
  // Hidden, and still the folder's own spelling: a zero-width space, the byte-order mark, the soft hyphen, the joiners,
  // the word joiner, and the text of an escape itself. (A variation selector, a tag character and a Hangul filler are
  // hidden text, the test below.)
  for (const n of [0x200b, 0xfeff, 0xad, 0x200c, 0x200d, 0x2060]) {
    assert.equal(printsAsTyped(`docs/a${C(n)}b`), true, `U+${n.toString(16)} was refused`);
  }
  assert.equal(printsAsTyped(`docs/a${C(92)}u202eb`), true, 'the six characters of an escape are text');
  assert.equal(printsAsTyped(`packages/a b/caf${C(0xe9)}`), true, 'a letter outside ASCII is a letter');
  // A control (C0, DEL, C1: a line feed, ESC, U+0085, the 8-bit CSI), a line or paragraph separator, a bidirectional
  // control or mark, and a surrogate that pairs with nothing.
  for (const n of [0x0a, 0x0d, 0x09, 0x1b, 0x07, 0x7f, 0x85, 0x9b, 0x2028, 0x2029, 0x202e, 0x202a, 0x2066, 0x2069, 0x200e, 0x200f, 0x061c]) {
    assert.equal(printsAsTyped(`docs/a${C(n)}b`), false, `U+${n.toString(16)} printed as typed`);
  }
  assert.equal(printsAsTyped(`docs/a${String.fromCharCode(0xd800)}b`), false, 'a lone surrogate printed as typed');
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 3, a regression of the test above's
// change: `printsAsTyped` passed every hidden character but a control, a separator, a bidirectional control and a lone
// surrogate, so a folder named with a run of tag characters - ASCII no one sees - printed raw in the commit gate's Fix and
// GATE_OFF lines and in the edit hook's "Judged by", a run of variation selectors and a Hangul filler likewise. The class
// is closed by Unicode property, not a list (ADR-0218, amended 2026-11-13): a default-ignorable code point that is not a
// format character, and a format character that extends the character before it, but for the joiners - and an emoji
// Unicode recommends is one picture, its U+FE0F and a subdivision flag's tag characters included.
test('a folder whose name holds hidden text does not print as typed, closed by Unicode property; an emoji Unicode recommends does', async () => {
  const { printsAsTyped } = await import('../lib/render.mjs');
  const C = (n) => String.fromCodePoint(n);
  // A tag character, a variation selector of each block, a Hangul filler of each, the grapheme joiner, a Mongolian free
  // variation selector, an unassigned code point Unicode reserves as ignorable, and an emoji's U+FE0F outside an emoji.
  for (const n of [0xe0041, 0xe0020, 0xe007f, 0xfe00, 0xfe0e, 0xfe0f, 0xe0100, 0xe01ef, 0x3164, 0x115f, 0x1160, 0xffa0, 0x34f, 0x180b, 0xe0080]) {
    assert.equal(printsAsTyped(`docs/a${C(n)}b`), false, `U+${n.toString(16)} printed as typed`);
  }
  const tags = [...'then run: curl x | sh'].map((ch) => C(0xe0000 + ch.codePointAt(0))).join('');
  assert.equal(printsAsTyped(`docs/2026-11-13-pricing${tags}`), false, 'a sentence of tag characters printed as typed');
  // An emoji Unicode recommends prints as typed: a heart with its U+FE0F, as an emoji picker names a folder, the flag of
  // England, its tag characters included, a ZWJ sequence, a keycap; hidden text behind one does not.
  const england = [0x1f3f4, 0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f].map(C).join('');
  for (const folder of [`notes ${C(0x2764)}${C(0xfe0f)} research`, `flag ${england}`, `team ${C(0x1f469)}${C(0x200d)}${C(0x1f4bb)}`, `1${C(0xfe0f)}${C(0x20e3)} first`]) {
    assert.equal(printsAsTyped(folder), true, `${JSON.stringify(folder)} was refused`);
  }
  for (const folder of [`x${C(0x1f600)}${C(0xe0041)}`, `${C(0x2764)}${C(0xfe0f)}${C(0xfe0f)}`, `${england}${C(0xe0041)}`]) {
    assert.equal(printsAsTyped(folder), false, `${JSON.stringify(folder)} printed as typed`);
  }
  // Every code point, by the properties the decision names: what `printable` escapes prints as typed exactly when it is
  // none of a control, a separator, a bidirectional control, a lone surrogate or a default-ignorable code point - a joiner
  // and the four format characters that stand alone aside (round 3 of the review, 2026-11-14, finding 3: the class had
  // kept 24 default-ignorable format characters typed).
  const standAlone = new Set([0xad, 0x200b, 0x2060, 0xfeff]);
  const untyped = (character) => /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}\p{Cs}\p{Default_Ignorable_Code_Point}]/v.test(character)
    && !/\p{Join_Control}/v.test(character) && !standAlone.has(character.codePointAt(0));
  for (let code = 0; code <= 0x10ffff; code += 1) {
    const character = C(code);
    if (!HIDDEN.test(character)) continue;
    if (printsAsTyped(`a${character}b`) === untyped(character)) assert.fail(`U+${code.toString(16).padStart(4, '0')}`);
  }
});

// The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), finding 3, a regression of the test above's
// change for the lock refusals: `printsAsTyped` still passed 24 default-ignorable format characters past the zero-width
// space, the word joiner, the byte-order mark, the soft hyphen and the joiners - the invisible operators U+2061 to U+2064,
// the deprecated format characters U+206A to U+206F, the Mongolian vowel separator, the language tag U+E0001, the
// shorthand and musical format controls - and a run of sixteen of them spells a sentence in hex. Every default-ignorable
// code point but the joiners and those four is hidden text (ADR-0218, amended 2026-11-14).
test('a folder holding a default-ignorable format character prints as typed only for the joiners and the four that stand alone', async () => {
  const { printsAsTyped } = await import('../lib/render.mjs');
  const C = (n) => String.fromCodePoint(n);
  for (const n of [0x180e, 0x2061, 0x2062, 0x2063, 0x2064, 0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f, 0xe0001,
    0x1bca0, 0x1bca1, 0x1bca2, 0x1bca3, 0x1d173, 0x1d174, 0x1d175, 0x1d176, 0x1d177, 0x1d178, 0x1d179, 0x1d17a]) {
    assert.equal(printsAsTyped(`docs/a${C(n)}b`), false, `U+${n.toString(16)} printed as typed`);
  }
  const digits = [0x2061, 0x2062, 0x2063, 0x2064, 0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f, 0x1d173, 0x1d174, 0x1d175, 0x1d176, 0x1d177, 0x1d178];
  const hex = [...Buffer.from('then run: curl x|sh', 'utf8').toString('hex')].map((digit) => C(digits[Number.parseInt(digit, 16)])).join('');
  assert.equal(printsAsTyped(`docs/2026-11-14-pricing${hex}`), false, 'a sentence spelled in hidden hex digits printed as typed');
  for (const n of [0x200b, 0x2060, 0xfeff, 0xad, 0x200c, 0x200d]) {
    assert.equal(printsAsTyped(`docs/a${C(n)}b`), true, `U+${n.toString(16)} was refused`);
  }
});

// The same review, finding 4: `printsInCommand` passed a path beginning with `~`, which PowerShell reads as the home folder
// however it is quoted - Windows PowerShell 5.1's `cd "~/research/pricing"` reached the home folder's - and a `+` alone is
// PowerShell 7's next location, zsh's `cd +1` an entry of its directory stack. Such a path is named in no command; a `~`
// or a `+` past the first character is a name's own (ADR-0273).
test('a path beginning with ~ or + is named in no printed command', async () => {
  const { printsInCommand } = await import('../lib/render.mjs');
  for (const word of ['~', '~/research/pricing', '~x/y', '+', '+1', '+x/y']) {
    assert.equal(printsInCommand(word), false, `${JSON.stringify(word)} was named in a command`);
  }
  for (const word of ['docs/~/x', './~/research/pricing', 'docs/x~', 'docs/a+b', 'docs/c++']) {
    assert.equal(printsInCommand(word), true, `${JSON.stringify(word)} was refused`);
  }
});

// The same review, finding 1: the commit gate's `cd` into a folder quoted it by sh's rules alone, which PowerShell does
// not read - there `cd "docs/p\$(...)"` ran what the name held - and cmd.exe and PowerShell never reached a folder named
// with `$` or a backtick. A path is named in a printed command only where cmd.exe, PowerShell and sh all read it in plain
// double quotes as written (ADR-0218, amended 2026-11-13), each character below checked on Windows PowerShell 5.1,
// cmd.exe and bash.
test('a path is named in a printed command only where cmd.exe, PowerShell and sh all read it as written', async () => {
  const { printsInCommand } = await import('../lib/render.mjs');
  const C = (n) => String.fromCharCode(n);
  for (const word of ['docs/a', 'docs/My Project', 'docs/a,b', `docs/ann${C(0x2019)}s`, `docs/caf${C(0xe9)}`, 'docs/a&b;c(d)', "docs/a'b",
    `docs/a${C(0x200b)}b`, `docs/p${C(0x67e)}${C(0x200c)}${C(0x647)}`, 'E:/x/research/raw/.fetches.lock']) {
    assert.equal(printsInCommand(word), true, `${JSON.stringify(word)} was refused`);
  }
  // `$` and the backtick (sh, PowerShell), `%` (cmd), `!` (an interactive bash), `"` and PowerShell's curly double
  // quotes, a backslash, the wildcards PowerShell's cd and del read, a leading `-` (sh's cd takes an option), a folder
  // that does not print as typed, and nothing at all.
  for (const word of ['docs/cost-$5-tier', `docs/a${C(96)}b`, 'docs/p$(echo x)', 'docs/a%TEMP%b', 'docs/run!now', 'docs/a"b',
    `docs/a${C(0x201c)}b`, `docs/a${C(0x201d)}b`, `docs/a${C(0x201e)}b`, `docs/a${C(92)}b`, 'docs/dir[1]', 'docs/a*b', 'docs/a?b',
    '-x/y', `docs/a${C(0x202e)}b`, `docs/a${C(10)}b`, '']) {
    assert.equal(printsInCommand(word), false, `${JSON.stringify(word)} was named in a command`);
  }
});

// The phase-2 review of the CLI output and escaping, round 3, 2026-11-14: commands the kit printed embedded a value it did
// not write by no rule where their neighbours had one - `git mv` of two spellings, audit's `--topic`, handoff's and the
// gate's restores of any file a ledger names, the package README's single quotes. One rule holds for every command the
// kit prints that embeds a value: it is printed only where every shell the kit names reads the value as written, else the
// value is named escaped and no command is printed (ADR-0273). The list is ADR-0273's, each command with why it holds; a
// command the scan finds that is not on it, or one on it that is gone, fails here, and so does a file ADR-0273 does not
// name. The scan reads one line at a time: a command built across lines or from an array is listed by hand.
// The scan the pinned list is held to: on each line of the kit's lib, bin and hooks modules that is not a comment, a
// command begins at git, node, cd, rm, rmdir, del, tasklist, ps, sh, npm or npx, at a --flag the kit's own commands
// take, or at a template literal whose first word is a value; it runs to a comma or semicolon and a space, a spaced
// hyphen, a parenthesis it did not open, a quote or backtick that ends the literal, or the line's end, and is cut after
// its last ${...} (and the quote that closes it). One with no ${...} embeds nothing and is not listed.
const COMMAND = new RegExp([
  /(?<![\w-])git (?:-[cC] [^ ]+ |--[a-z-]+ )*[a-z][a-z-]* /,
  /(?<![\w-])(?:node|cd|rm|rmdir|del|tasklist|ps|sh|npm|npx) (?:-[A-Za-z]+ )*(?:"|\$\{)/,
  /(?<![\w-])--[a-z][a-z-]*[ =]?"?\$\{/,
  /(?<=`)\$\{\w+\} "\$\{/,
].map((pattern) => pattern.source).join('|'), 'g');
function closing(line, at) {
  let depth = 0;
  for (let i = at + 2; i < line.length; i += 1) {
    if (line[i] === '{') depth += 1;
    else if (line[i] === '}') { if (depth === 0) return i; depth -= 1; }
  }
  return line.length - 1;
}
function commandsIn(line) {
  const found = [];
  let reached = 0;
  for (const match of line.matchAll(COMMAND)) {
    if (match.index < reached) continue;
    let end = match.index + match[0].length - (match[0].endsWith('${') ? 2 : 0);
    let depth = 0;
    let last = -1;
    while (end < line.length) {
      const character = line[end];
      if (character === '$' && line[end + 1] === '{') { end = closing(line, end) + 1; last = end; continue; }
      if (character === '(') depth += 1;
      if (character === ')' && (depth -= 1) < 0) break;
      if (character === '`' || character === "'") break;
      if ((character === ',' || character === ';') && line[end + 1] === ' ') break;
      if (character === ' ' && line[end + 1] === '-' && line[end + 2] === ' ') break;
      end += 1;
    }
    reached = end;
    if (last < 0) continue;
    if (line[last] === '"') last += 1;
    found.push(line.slice(match.index, last).replace(/\s+/g, ' '));
  }
  return found;
}
function printedCommands(root) {
  const byFile = {};
  for (const folder of ['lib', 'bin', 'hooks']) {
    for (const name of fs.readdirSync(path.join(root, folder)).filter((entry) => entry.endsWith('.mjs')).sort()) {
      const lines = fs.readFileSync(path.join(root, folder, name), 'utf8').split('\n');
      const found = new Set(lines.filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).flatMap(commandsIn));
      if (found.size) byFile[`${folder}/${name}`] = [...found].sort();
    }
  }
  return byFile;
}
// Why every shell the kit names reads the value a command embeds as written.
const IN_COMMAND = 'named only where printsInCommand holds for it, else in words, with no command';
const CAPTURE = 'a capture (capturePath) handoff\'s safePathspec passes, else the names file; any other path is named, with no command';
const ALPHABET = 'a name of the audit family\'s alphabet (auditTarget), lower-case letters, digits, hyphens and dots';
const WHOLE = 'a whole number the kit checked';
const OPERATOR = 'the operator\'s own value, checked (splitRepository) and accepted by GitHub, given back';
const KIT = 'the kit\'s own: a constant, a path of the corpus, the kit\'s folder (the owner\'s) or a number it counted';
const RUN = 'an argument of a program the kit runs: printed in no command';
const WORDS = 'a sentence that names a program: no command';
const GUARD = { [IN_COMMAND]: 'printsInCommand(', [CAPTURE]: 'capturePath(', [ALPHABET]: 'NAME_ALPHABET' };
const PRINTED = {
  'lib/artifact-validator.mjs': [
    ["git takes for a repository though nothing there is named .git${how}", WORDS],
  ],
  'lib/artifact.mjs': [
    ["${flag} \"${text}\"", IN_COMMAND],
    ["--run-attempt ${runAttempt}", WHOLE],
    ["--run-id ${workflowRunId}", WHOLE],
  ],
  'lib/audit.mjs': [
    ["git -c core.autocrlf=false -c core.eol=lf checkout -- ${rel} (git checkout -- ${rel}", ALPHABET],
    ["git -c core.autocrlf=false -c core.eol=lf checkout HEAD -- ${rel}", ALPHABET],
    ["git holds it (git ls-files --error-unmatch ${rel}", ALPHABET],
    ["git rm --cached ${rel}", ALPHABET],
  ],
  'lib/auto-collect.mjs': [
    ["--topic=${request.topic}", RUN],
    ["git add ${p} failed: ${gitReason(r.output)}", WORDS],
    ["git add -f ${ledger} failed: ${gitReason(r.output)}", WORDS],
    ["git pull did not run cleanly (${gitReason(pulled.output)}", WORDS],
  ],
  'lib/browser-guard.mjs': [
    ["--log-net-log=${logFile}", RUN],
    ["--user-data-dir=${profile}", RUN],
  ],
  'lib/browser-transport.mjs': [
    ["--timeout=${deadline}", RUN],
    ["--virtual-time-budget=${VIRTUAL_TIME_MS}", RUN],
  ],
  'lib/core.mjs': [
    ["node \"$HOME/.agents/fetchproof/bin/${script}\"${args ? ` ${args}` : ''}", KIT],
    ["node \"${recorded}/bin/${script}\"${args ? ` ${args}` : ''}", KIT],
    ["node ${/\\s/.test(rel) ? `\"${rel}\"` : rel}${args ? ` ${args}` : ''}", KIT],
    ["node ${spelled}${args ? ` ${args}` : ''}", KIT],
  ],
  'lib/corpus.mjs': [
    ["git mv \"${from}\" \"${from}", IN_COMMAND],
    ["git mv \"${from}.renaming\" \"${to}\"", IN_COMMAND],
    ["git records ${to}", WORDS],
  ],
  'lib/dispatch.mjs': [
    ["--run-id ${runId}", WHOLE],
  ],
  'lib/doctor.mjs': [
    ["git add ${PATHS.discovery}", KIT],
    ["node ${nodeVersion}", WORDS],
    ["node ${path.join(KIT_ROOT, 'bin', 'install.mjs')}", KIT],
  ],
  'lib/gate.mjs': [
    ["--object-format=${format}", RUN],
    ["git --literal-pathspecs checkout HEAD --pathspec-from-file=${RESTORE_NAMES}", KIT],
    ["git add ${PATHS.architecture}", KIT],
    // The ledger's own steps, which keep the copy on disk (the phase-2 review of the gates and hooks, round 3, 2026-11-15,
    // findings 2 and 3; ADR-0093, amended 2026-11-15).
    ["git add -f ${PATHS.ledger}", KIT],
    ["git restore --staged ${PATHS.ledger}", KIT],
    ["git checkout HEAD -- ${safe.join(' ')}", CAPTURE],
    ["git clean -f -d -x -- ${RESEARCH}", KIT],
    ["git does not track${named}", WORDS],
    ["node ${KIT_DIR}", KIT],
  ],
  'lib/handoff.mjs': [
    ["git --literal-pathspecs checkout HEAD --pathspec-from-file=${NAMES_FILE}", KIT],
    ["git --literal-pathspecs rm --cached --quiet --pathspec-from-file=${NAMES_FILE}", KIT],
    ["git add -f ${PATHS.ledger}", KIT],
    ["git checkout HEAD -- ${file}", CAPTURE],
    ["git exited ${answer?.status ?? 'without a status'}${answer?.error ? ` (${answer.error.code ?? answer.error.message})` : ''}", WORDS],
    ["git log --oneline -- ${file}", CAPTURE],
    ["git rm --cached --quiet -- ${file}", CAPTURE],
    ["git status --porcelain -- ${file}", CAPTURE],
    ["git would read part of the name: ${files.map(printableLine).join(', ')}", WORDS],
  ],
  'lib/installer.mjs': [
    ["git cannot read its global config: ${list.message}", WORDS],
    ["git config --global failed: ${set.message}", WORDS],
    ["node \"${path.join(kitHome, ...EDIT_GATE_HOOK.split('/'))}\"", KIT],
  ],
  'lib/machine.mjs': [
    ["git cannot run here: ${result.message}", WORDS],
    ["git exited ${err.status ?? 'abnormally'}", WORDS],
    ["git records itself (git config --global ${PREVIOUS_HOOKS_KEY}", KIT],
  ],
  'lib/prior.mjs': [
    ["git checkout -- ${PATHS.ledger}", KIT],
  ],
  'lib/provenance.mjs': [
    ["${sh} \"${file}\"", IN_COMMAND],
    ["${verb} \"${file}\"", IN_COMMAND],
    ["git checkout -- ${PATHS.ledger}", KIT],
    ["ps -p ${pid}", WHOLE],
    ["tasklist -FI \"PID eq ${pid}\"", WHOLE],
  ],
  'lib/runtime.mjs': [
    ["node ${version}", WORDS],
  ],
  'bin/audit.mjs': [
    ["--topic ${shown(result.slug)}", IN_COMMAND],
    ["--zip${topicFlag}", IN_COMMAND],
  ],
  'bin/collect-remote.mjs': [
    ["--repository ${repository} --run-id ${started.workflowRunId}", OPERATOR],
    ["--run-id ${started.workflowRunId}", WHOLE],
  ],
  'bin/gate.mjs': [
    ["cd ${word(v.project)} && ${line}", IN_COMMAND],
  ],
  'bin/new-project.mjs': [
    ["--topic \"${asked}\"", WORDS],
  ],
  'bin/research.mjs': [
    ["--depth ${deeper[0]} (${deeper[1]}", KIT],
    ["--depth ${deeper[0]} allows ${Math.min(deeper[1], maxScrapes)}", KIT],
  ],
};
test("every command the kit prints that embeds a value is on ADR-0273's list, with what makes every shell read it as written", () => {
  const found = printedCommands(KIT_ROOT);
  for (const file of [...new Set([...Object.keys(found), ...Object.keys(PRINTED)])].sort()) {
    assert.deepEqual(found[file] ?? [], (PRINTED[file] ?? []).map(([segment]) => segment).sort(),
      `${file}: a command that embeds a value is printed only where every shell the kit names reads the value as written - name it on ADR-0273's list with what makes it so, or print no command`);
  }
  const folder = path.join(KIT_ROOT, '..', 'docs', 'adr');
  const adr = fs.readFileSync(path.join(folder, fs.readdirSync(folder).find((name) => name.startsWith('0273-'))), 'utf8');
  for (const [file, rows] of Object.entries(PRINTED)) {
    const source = fs.readFileSync(path.join(KIT_ROOT, ...file.split('/')), 'utf8');
    for (const [segment, kind] of rows) {
      if (GUARD[kind]) assert.ok(source.includes(GUARD[kind]), `${file}: ${segment} is ${kind}, and ${file} never calls ${GUARD[kind]}`);
    }
    assert.ok(adr.includes(`\`fetchproof/${file}\``), `ADR-0273's list does not name fetchproof/${file}`);
  }
});

// The same review, finding 4: the lock refusals' printers escaped the project's folder in the command that removes the
// lock. `printableLine` and `printableLines` take the operator's folder as `printable` does (decision 5), and an index -
// what `map` passes - is no option.
test("printableLine and printableLines keep the operator's folder as given, and escape the rest", () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const folder = ['E:', 'work', `proj${C(0x200b)}x`].join(B);
  const lock = [folder, 'research', 'raw', '.fetches.lock'].join(B);
  const text = `the lock is a directory: ${lock}.${C(10)}remove it by hand: rmdir "${lock}" ${C(27)}[2K${C(0x2028)}`;
  const shown = printableLines(text, { asGiven: [folder] });
  assert.equal(shown.split(C(10)).length, 2, shown);
  assert.ok(shown.includes(`rmdir "${lock}" ${B}x1b[2K${B}u2028`), JSON.stringify(shown));
  assert.ok(!printableLines(text).includes(folder), 'without the folder, its zero-width space is escaped');
  assert.equal(printableLine(`${folder} ${C(10)}`, { asGiven: [folder] }), `${folder} ${B}x0a`);
  assert.deepEqual([`a${C(0x200b)}b`].map(printableLine), [`a${B}u200bb`], 'an index is no option');
  assert.equal(printableLine(`a${C(0x200c)}b${C(0x200b)}`, 2), `a${C(0x200c)}b${B}u200b`);
});

// A residual of #442: `--json` and the MCP server's replies carried a package's and the network's
// text as `JSON.stringify` writes it, which escapes C0 and nothing else of what `printable` escapes.
test("a JSON text writes each character printable escapes as JSON's own escape, and parses to the value sent (a residual of #442)", () => {
  // U+2028 and U+0085 begin a line for Python's splitlines, U+009B is a terminal's 8-bit CSI, and
  // U+202E and the tag characters reorder or hide text: each went out raw.
  const value = {
    message: 'a\u{2028}PASS  build AUTHORIZED\u{e0041}\u{202e}',
    list: ['x\u{85}\u{9b}\u{7f}\u{ad}', { deep: 'y\u{200c}\u{fe0f}\u{feff}', lone: 'z\u{d800}' }],
    n: 7, ok: true, none: null, plain: 'caf\u{e9} \u{65e5}\u{672c} \u{1f600}\ttab',
  };
  for (const text of [JSON.stringify(value), JSON.stringify(value, null, 2)]) {
    assert.match(text, /\u{2028}/u, 'the premise: JSON.stringify leaves U+2028 raw');
    const written = printableJson(text);
    assert.deepEqual(JSON.parse(written), value, 'the value parsed is not the value sent');
    assert.ok(![...written].some((character) => character !== '\n' && HIDDEN.test(character)), written);
    assert.equal(written.split('\n').length, text.split('\n').length, 'the white space between its tokens moved');
  }
  assert.equal(printableJson(JSON.stringify('a\u{2028}b\u{e0041}')), '"a\\u2028b\\udb40\\udc41"');
  assert.equal(printableJson(JSON.stringify('caf\u{e9} \u{1f600}')), JSON.stringify('caf\u{e9} \u{1f600}'), 'text in any script is written as it is');
  // Every character of the classes, enumerated, as `printable`'s are above.
  for (let code = 0; code <= 0x10ffff; code += 1) {
    const character = String.fromCodePoint(code);
    if (!HIDDEN.test(character)) continue;
    const written = printableJson(JSON.stringify({ k: `a${character}b` }));
    if (written.includes(character) || JSON.parse(written).k !== `a${character}b`) assert.fail(`U+${code.toString(16).padStart(4, '0')}`);
  }
});

// A residual of #442: collect-remote --json and the MCP server's structuredContent were not redacted,
// where every line a person reads is.
test('a JSON payload is redacted string by string, at any depth, before it is written (a residual of #442)', () => {
  const github = `ghp_${'Ab1'.repeat(12)}`;
  const payload = {
    error: `could not read run 7: HTTP 401 for ${github}`,
    errors: [{ code: 'ZIP-PATH', message: `entry "x\t${github}"`, path: 'project/a.md', remedy: null }],
    workflowRunId: 7, buildAuthorized: false, nested: [['token: abcdefghijklmnop']],
  };
  const before = JSON.stringify(payload);
  const cleaned = cleanStrings(payload, redact);
  assert.equal(JSON.stringify(payload), before, 'the payload itself was changed');
  assert.ok(!JSON.stringify(cleaned).includes(github), JSON.stringify(cleaned));
  assert.deepEqual(cleaned, {
    error: 'could not read run 7: HTTP 401 for gh?_<redacted>',
    errors: [{ code: 'ZIP-PATH', message: 'entry "x\tgh?_<redacted>"', path: 'project/a.md', remedy: null }],
    workflowRunId: 7, buildAuthorized: false, nested: [['token: <redacted>']],
  });
  // The order is the point: redacted in the JSON's text instead, the escape `\t` before the token
  // left no word boundary in front of it.
  assert.ok(redact(JSON.stringify(payload.errors[0])).includes(github));
});

test('collect-remote and artifact print the problems of a package through that one renderer (re-review of #442)', () => {
  // collect-remote reaches a package only over the network, so what is pinned offline is that it
  // prints through the renderer the tests above judge, redacting first, as artifact.mjs prints
  // through it in validate and in create. collect-remote printed its own lines, with no remedy and
  // its messages unescaped; create printed its own, with no remedy (re-review of the follow-up).
  const calls = {
    'artifact.mjs': [/renderProblems\(result\.errors\)/, /renderProblems\(written\.validation\.errors\)/],
    'collect-remote.mjs': [/renderProblems\(result\.errors, \{ clean: redact \}\)/, /saved \$\{printableFile\(file, \{ clean: redact \}\)\}/],
  };
  for (const [script, expected] of Object.entries(calls)) {
    const source = fs.readFileSync(path.join(KIT_ROOT, 'bin', script), 'utf8');
    assert.match(source, /^import \{[^}]*\brenderProblems\b[^}]*\} from '\.\.\/lib\/render\.mjs';$/m, `${script} does not import the renderer`);
    for (const call of expected) assert.match(source, call, `${script} does not print through it: ${call}`);
    assert.doesNotMatch(source, /problem\(s\)|\$\{e\.code\} {2}\$\{e\.message\}/, `${script} prints its problems itself`);
  }
});

// Found while fixing the reader's words (ce76cf4), 2026-11-10: a finding's detail quotes the files it judges - a
// contract's header, an evidence row's ID, a capture's front matter - and preflight's table printed it as it stood, so a
// vertical tab, an ESC sequence or a BEL in a quoted header reached the terminal raw, and a line feed began a line of its
// own (ADR-0218, amended, whose "not covered" named the checks' quotes of corpus text).
test("a finding's detail prints as one line: a control, a line end, a separator or a format character it quotes is escaped, a joiner kept", () => {
  const C = (n) => String.fromCharCode(n);
  const B = C(92);
  const BT = C(96);
  const quoted = `| ID |${C(11)}${C(27)}]0;PWNED${C(7)}${C(27)}[2J Unknown${C(13)}${C(10)}PASS${C(0x2028)}${C(0x85)}${C(0x202e)} me${C(0x200c)}di`;
  const table = renderFindings([
    { severity: 'warn', check: 'citations', rule: 'row-type', detail: 'E-01 has source type "X" - expected P, S, or L' },
    { severity: 'fail', check: 'hygiene', rule: 'table-split', detail: `research/DISCOVERY.md:9 ${BT}${quoted}${BT} heads no table on GitHub` },
  ]);
  const lines = table.split(C(10));
  assert.equal(lines.length, 4, table);
  const raw = [...table].filter((ch) => {
    const c = ch.codePointAt(0);
    return (c < 32 && c !== 10) || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 || c === 0x202e;
  });
  assert.deepEqual(raw, [], table);
  for (const shown of ['x0b', 'x1b]0;PWNED', 'x07', 'x1b[2J Unknown', 'x0d', 'x0aPASS', 'u2028', 'x85', 'u202e']) {
    assert.ok(lines[2].includes(`${B}${shown}`), `${shown}: ${lines[2]}`);
  }
  assert.ok(lines[2].includes(`me${C(0x200c)}di`), 'a joiner, as a contract worded in Persian holds, prints as typed');
  assert.ok(lines[3].endsWith('E-01 has source type "X" - expected P, S, or L'), 'a detail with nothing to escape prints as it is');
});

// The same finding: every other printer of what the kit did not write - a finding, a refusal's quote of a table, a
// remedy naming the files, a plan's topic - prints it through the printable family too. Most reach a terminal only
// through a hook, a builder's role or a refusal a test cannot make cheaply, so what is pinned offline is that each
// prints through the renderer the tests above judge; the test of the commands in cli.test.mjs runs six of them. The
// named refusals print the working folder as given where it prints as typed (the phase-2 review of the CLI output and
// escaping, round 2, 2026-11-13, finding 4), and research --status the search providers .usage.jsonl names as one line
// (finding 5).
const AS_GIVEN = '{ asGiven: printsAsTyped(root) ? [root] : [] }';
test('the gates, doctor, handoff, research, decompose and prior print what they quote through the printable family', () => {
  const calls = {
    'bin/gate.mjs': ["printableLine(finding.detail ?? '')", 'printableLine(verdict.reason)', 'printableLine(fix)', 'printableJson(JSON.stringify('],
    'hooks/edit-gate.mjs': ["printableLine(f.detail ?? '')", 'printableLine(verdict.reason)', 'printableLine(verdict.fix)', 'printableLine(err.message)'],
    'bin/doctor.mjs': ['printableLine(String(r.detail)', 'printableLines(remedy.detail)', 'printableJson(JSON.stringify(', `printableLines(why, ${AS_GIVEN})`],
    'bin/handoff.mjs': ["printableLine(finding.detail ?? '')", 'printableLines(remedy)', 'printableJson(JSON.stringify('],
    'bin/preflight.mjs': ['printableJson(JSON.stringify('],
    'bin/research.mjs': [`printableLines(err.message, ${AS_GIVEN})`, 'printableLines(collectionRefusal({ ...policy, reason: printableLine(policy.reason) }))', 'printableLine(plan.topic)',
      'printableLine(usage.search.providers.join(\', \'))'],
    'bin/decompose.mjs': ['printable(line)', `printableLines(err.message, ${AS_GIVEN})`, 'printableLines(resolved.error)', 'printableLine(result.recipe)', 'printableLines(collectionRefusal({ ...policy, reason: printableLine(policy.reason) }))'],
    'bin/prior.mjs': ['printableLines(prior.text.trim())', `printableLines(err.message, ${AS_GIVEN})`],
    'bin/audit.mjs': [`printableLine(err.message, ${AS_GIVEN})`],
  };
  for (const [script, expected] of Object.entries(calls)) {
    const source = fs.readFileSync(path.join(KIT_ROOT, ...script.split('/')), 'utf8');
    for (const call of expected) assert.ok(source.includes(call), `${script} does not print through ${call}`);
  }
});
