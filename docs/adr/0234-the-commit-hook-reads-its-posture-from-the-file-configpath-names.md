# ADR-0234 — The commit hook reads its posture from the file `configPath` names, the one beside `FETCHPROOF_HOME`'s folder included

- **Date:** 2026-11-09 (amended 2026-11-10, twice on 2026-11-13, on 2026-11-14, on 2026-11-15, on 2026-11-26, on 2026-11-27 and on 2026-12-23, below; its reader replaced on 2026-12-29)
- **Status:** accepted; superseded in part by [ADR-0312](0312-a-machine-set-to-fail-closed-is-marked-by-a-file-the-commit-hook-looks-for.md) (2026-12-29): the hook reads no config any more. How it names the kit's folder, and what is said of `lib/machine.mjs`, stands
- **Area:** `fetchproof/githooks/pre-commit` (which file the posture reader reads: `agents_config`
  and the choice of `CONFIG`; its header); `README.md` ("When the commit gate cannot judge", the
  `failOpen` and `FETCHPROOF_CONFIG` rows, the paragraph under the variables); the githooks entry
  and the machine seam of `docs/ARCHITECTURE.md`; by the amendment of 2026-11-10, the reader's
  `posture_without_kit` and `object_shaped`, `fetchproof/bin/install-hooks.mjs`'s help and the
  "fail open" term in `CONTEXT.md`; by the amendment of 2026-11-13, the reader's `fail_open_in`, `json_tokens`,
  `json_value` and `object_shaped`, and the hook's header; by the second of 2026-11-13, the hook's header again and
  the posture rows of `fetchproof/test/hook.test.mjs`; by that of 2026-11-14, the header and the posture rows again
- **Prompted by:** a finding of 2026-11-09, made while the README's "When the commit gate cannot
  judge" was written - that change stated the hook's reading as it was, in that section and in the
  `FETCHPROOF_CONFIG` row, and named it for a fix
- **Refines:** [ADR-0002](0002-one-reader-for-the-fail-open-posture.md) (the hook's deliberate copy
  of the posture reader now also names the module's file) and
  [ADR-0072](0072-the-commit-hook-finds-home-without-home.md) (unchanged where `FETCHPROOF_HOME` is
  unset); applies the path-precedence contract
  (`docs/superpowers/specs/2026-09-16-researcher-path-precedence.md`) to the hook. No decision of
  theirs is reversed.
- **Freeze (ADR-0117):** a bug fix. No command, flag, configuration key, file format or check is
  added: the hook reads a file the kit already defines, by the order the kit already states.

## Context

`lib/machine.mjs`'s `configPath` names the machine config in the order of the path-precedence
contract, under which "a higher authority is never silently replaced by a lower one": an explicit
argument, `FETCHPROOF_CONFIG`, `fetchproof.config.json` in the `.agents` root `FETCHPROOF_HOME`
selects (the folder that holds the folder it names, `agentsHome`), the OS profile's `.agents`.
doctor, `gate.mjs --posture`, the edit gate and `saveConfig` - which `install-hooks.mjs
--fail-closed` and `--fail-open` run - all go through it.

The commit hook's own posture reader - the one deliberate duplication of the module (ADR-0002),
which decides a commit when node or the kit is missing, when the watchdog kills the gate, and when
the gate cannot start (ADR-0214) - took its file from
`${FETCHPROOF_CONFIG:-$HOME/.agents/fetchproof.config.json}`. It skipped the third authority. With
`FETCHPROOF_HOME` set and `FETCHPROOF_CONFIG` unset:

- `FETCHPROOF_HOME=<dir>/fetchproof install-hooks.mjs --fail-closed` wrote `"failOpen": false` to
  `<dir>/fetchproof.config.json`, and the hook never read it;
- probed when found and again at 7a937ce: with no kit at `FETCHPROOF_HOME` and that file saying
  fail-closed, `gate.mjs --posture` printed `fail-closed (config readable)` and exited 1, and the
  hook printed "the kit is not deployed at ... - allowing this commit (fail-open)" and exited 0.
  doctor's posture line comes from the same `posture()` (`lib/doctor.mjs`), so it says fail-closed
  there too.

Every pin of the hook against the module - ADR-0020's table, the rows for a trailing separator and
a relative value (#367) - sets `FETCHPROOF_CONFIG`, so none could see it. The states the reader
reads in were pinned (absent, readable, unreadable: ADR-0020; ill-typed: ADR-0121); the file it
reads was not.

## Decision

1. **The hook names the file `configPath` names.** `FETCHPROOF_CONFIG` when it is set and not
   empty; else, when `FETCHPROOF_HOME` is set and not empty, `fetchproof.config.json` in the folder
   that holds the one it names; else `$HOME/.agents/fetchproof.config.json`, as before. An empty
   value counts as unset in both readers (`${VAR:-}` in sh, a falsy string in JavaScript).
2. **Resolved in sh as node resolves it.** `agents_config` is
   `path.dirname(path.resolve(FETCHPROOF_HOME))` joined to the file's name:
   - a relative value is made absolute against `pwd -P`. git runs the hook from the repository's
     top level, and the gate the hook starts - which reads `configPath` whenever it can run -
     starts there too;
   - `.`, `..` and repeated separators are resolved in the text, as `path.resolve` does and the
     file system would not: `kit/none/../fetchproof` names `kit`'s config whether `none` exists or
     not, and `..` above the root stays at the root;
   - in a Windows sh (`uname -s` says `*_NT*`: Git for Windows, MSYS2, Cygwin), node reads paths by
     its win32 rules, and so does the hook: a backslash is a separator, and a drive letter (`C:/`)
     or a leading `//` begins an absolute path. Anywhere else a backslash is part of a name, as
     `path.posix` reads it.
   `FETCHPROOF_CONFIG` keeps #367's rules: trailing separators of both kinds dropped, a relative
   value read from the top level.
3. **One resolution for every case the posture decides.** The same sh code runs whether node is
   missing, the kit is missing, the watchdog fired or the gate could not start, and resolving
   `FETCHPROOF_HOME` asks nothing of node (ADR-0072's call for a `HOME` that is unset or empty is
   unchanged).
4. **Pinned every way, and spelling by spelling** (`test/hook.test.mjs`). End to end: no kit at
   `FETCHPROOF_HOME`, the config beside its folder written by `saveConfig` (what `--fail-closed` and
   `--fail-open` run) and the profile's config saying the opposite; the hook's exit and
   `gate.mjs --posture`'s agree, fail-closed, then fail-open, then - with no config beside the
   folder at all and the profile's fail-closed - fail-open. And three tables, each run from a
   top level against the file a node started there names through `configPath`: written absolute
   (as `path.join` writes it; with `/` between folders and a final backslash; a trailing `/`; a
   trailing backslash; `..` through a folder that is not there; `.` and a doubled separator; beside
   an empty `FETCHPROOF_CONFIG`), written relative (`kit/fetchproof`, the same with a backslash,
   `./sub/../kit/fetchproof`, `.`, `..`), and `FETCHPROOF_HOME` empty or unset.

## Not mirrored

Three spellings node's win32 rules resolve and the hook does not: a share root itself
(`\\srv\share`, a folder `path.dirname` keeps as its own parent; a folder below a share is
mirrored), a drive-relative `C:kit` (node resolves it against that drive's working directory), and
a `\kit` rooted on the current drive (an MSYS sh reads `/kit` against its own root). None names a
place a kit is installed in practice, and the last two need the working directory's drive, which
POSIX sh does not give (`pwd -W` is MSYS bash's, not dash's).

## Rejected alternatives

- **Ask node for the path** (`node -e` over `configPath`, or `gate.mjs --posture`). The reader
  exists for the cases where that may fail: node missing (no node to ask), the kit missing (no
  module to import), a kit that cannot load (ADR-0214's exit 2), a gate the watchdog killed. The
  `node -e` one-liner ADR-0002 removed was that copy. Asking node where it can and resolving in sh
  where it cannot is two resolutions to keep in step, the one used least deciding when the other
  is unavailable.
- **Keep reading the profile's config, and say so** (what the README said from the finding to this
  change). A posture `install-hooks.mjs --fail-closed` saves and the hook never reads is the higher
  authority silently replaced that the contract forbids, and doctor reports fail-closed for a
  machine whose hook fails open.
- **Read both files and take the stricter.** The hook would block where doctor and
  `gate.mjs --posture` say fail-open: a split answer to the same question in the other direction,
  which neither file lets an operator predict.
- **Fall back to the profile's config when the one beside `FETCHPROOF_HOME`'s folder is absent.**
  A lower authority replacing a higher one whenever the higher one is a file that is not there -
  and the module reads an absent file as the fail-open default, not as a reason to look elsewhere.
- **Move the module to the hook's rule** (the profile's config whatever `FETCHPROOF_HOME` says). It
  reverses the path-precedence contract and its test ("with neither, the config sits under the
  FETCHPROOF_HOME agents root"), and what `FETCHPROOF_HOME` is for: describing another
  installation, its config with it.
- **Write the config's path, or the posture itself, into the deployed hook at install.** It would
  hold the posture against a committer's environment - the remedy of the independent audit of
  2026-11-04, FP-044 (D-2) - but it is hook content generated per machine, new surface under the
  freeze, and not this fix; the README states what a committer's environment can do meanwhile.
- **Resolve with `cd` and `pwd`.** It needs the folders to exist - the case the reader exists for
  is a kit that is not there - and follows symbolic links where `path.resolve` does not.
- **Tell Windows by the value** (a drive letter, a backslash) instead of by `uname`. A relative
  `kit\fetchproof` has no drive letter, and on Linux a backslash is a character of a name, as node
  reads it there.

## Consequences

- `install-hooks.mjs --fail-closed` run with `FETCHPROOF_HOME` set now holds for the hook too, and
  doctor's posture line is the hook's posture in the same environment.
- **A committer's `FETCHPROOF_HOME` alone can now let a commit through unjudged on a machine whose
  profile config is fail-closed:** a folder that holds no kit and has no config beside it leaves
  the hook with no kit and no posture file, so it fails open, where before this also took a
  `FETCHPROOF_CONFIG` naming no file. It is what doctor, `gate.mjs --posture` and the edit gate
  already answered in that environment, and the README now says so; like `--no-verify` and
  `FETCHPROOF_CONFIG`, it is the committer's to set. Holding the posture against the committer's
  environment is FP-044's remedy, not done here.
- Pointing `FETCHPROOF_HOME` at a checkout so that its own gate judges a commit (the procedure
  ADR-0142 used for its own commits) now points the hook's posture at the config beside that
  checkout's `fetchproof/` folder too - the file that gate already read for its `evidencePolicy`.
  To keep the machine's posture there, set `FETCHPROOF_CONFIG` as well.
- The hook runs `uname` once a commit, and only when `FETCHPROOF_HOME` is set and
  `FETCHPROOF_CONFIG` is not.

## Not decided here

With `FETCHPROOF_HOME` unset, the hook reads `$HOME`, and node on Windows reads `USERPROFILE` for
`os.homedir()`. Where the two name different folders - an operator who sets `HOME`, for one - the
hook and the modules look for the kit and the config in two places, as they did before this change
(probed 2026-11-09 with `HOME` and `USERPROFILE` apart and a fail-closed config under the second:
the hook said "the kit is not deployed" and allowed, `gate.mjs --posture` said fail-closed). Its
remedy also moves where the hook looks for the kit, so it is left to a change of its own.

## Revisit when

- `configPath` gains, drops or reorders an authority: the hook's choice follows it, and the tables
  gain the row.
- An operator reports a `FETCHPROOF_HOME` in one of the spellings not mirrored.
- The deployed hook carries the posture itself (FP-044's remedy): the file is then chosen at
  install, and this resolution goes.

## Amendment, 2026-11-10 - the help and CONTEXT.md name the file, and the reader reads a folder and a snapshot as the module does

The phase-2 review of the gates and hooks (2026-11-10, F4 and F7) found two texts that still named
the old file, and two states in which "doctor's posture line is the hook's posture in the same
environment" (Consequences) did not hold.

1. **The words** (F4). `install-hooks --help` and CONTEXT.md's **fail open** said the hook reads the
   file `FETCHPROOF_CONFIG` names, else `~/.agents/fetchproof.config.json`: they were written (8198a90)
   from the hook as it was before this ADR's change (5c0e852). An operator with `FETCHPROOF_HOME` set
   who followed either and made the machine fail-closed in the profile's file left it fail-open. Both
   now name the three files in the hook's order - `FETCHPROOF_CONFIG`'s, else `fetchproof.config.json`
   beside the folder `FETCHPROOF_HOME` names, else the profile's - as README.md already did, and a
   support-policy test reads both.
2. **A folder where the config should be** (F7, identical at 74b9885). The reader asked `[ -f ]` and
   read a folder as no config, fail-open; lib/machine.mjs's `exists` finds a path there, reads no
   config from it, and with no snapshot fails closed - `gate.mjs --posture` exit 2 where the hook
   allowed. Presence is now `[ -e ]`, as `exists` asks it, and anything there that is not a regular
   file of the config's shape is unreadable: the snapshot is asked, else the hook fails closed, saying
   the path "is not a file".
3. **A snapshot of any shape** (F7). The reader grepped `<config>.last-good` for `"failOpen"` whatever
   it held, so `[1, 2]`, or a snapshot cut short before a failOpen key, read fail-open; the module
   holds a snapshot only when it parses to an object. A snapshot is now held only in the shape the
   config is read in (`object_shaped`: a regular file whose first character but white space and a
   byte-order mark is `{` and whose last is `}`), else the hook fails closed, 2, as the module does.

Rejected alternatives:

- **Read a folder as absent in the module too.** A path that is there and holds no config is not a
  machine that never configured anything; the module's three states (ADR-0020) fail it closed, and
  the reader follows the module, not the other way.
- **Parse the snapshot as JSON in sh.** sh cannot; the shape test is the one the reader already
  makes of the config, and the module's answer for a config of that shape that does not parse - held
  apart from the snapshot's - is unchanged.

Not mirrored, as before for the config: a snapshot of the right shape that does not parse - two
objects one after the other, say - is read by its words here and fails closed in the module.

Tests: five, each red on 3211302 - four posture rows (a folder; a folder beside a fail-closed
snapshot; a snapshot that is a JSON array; a snapshot that does not parse) and the hook end to end
with no kit and a folder at the config's path - and one support-policy test for the words.

## Amendment, 2026-11-13 - the reader reads JSON's grammar, and where it still reads a config apart from the module, the hook is the stricter

The phase-2 review of the gates and hooks, round 2 (2026-11-13), R3 (pre-existing; identical at 8657276): the hook's reader
and lib/machine.mjs gave different codes for 19 of 23 config and snapshot shapes, 14 of them with the hook allowing where
the module fails closed. The reader took a `{` first and a `}` last for "parses" (`object_shaped`) and read the rest by its
words: `{failOpen: false}`, fail-closed typed as JavaScript, read fail-open, as did a trailing comma, `truee`, a form feed
or a vertical tab beside the object and a byte-order mark after a space; and a nested or an earlier `"failOpen": true`
read fail-open in a config the module reads fail-closed. The hook decides alone when node or the kit is missing, when the
watchdog kills the gate, and at every exit 2, where the changes of 2026-11-10 send more cases. The hook's header ("tests
pin it to that module: in every state"), the posture test's "The pin covers EVERY state" and this record's consequence
"doctor's posture line is the hook's posture in the same environment" said more than held.

1. **The reader reads JSON's grammar.** `object_shaped` holds when the file is a regular file holding no control
   character but TAB, LF and CR, and its text, as JSON's tokens, is one object. `json_tokens` (sed, POSIX BRE alone)
   makes each string literal an S - one holding no TAB or CR and no escape JSON lacks - each number, without a leading
   zero, and each of true, false and null a V, keeps `{ } [ ] : ,`, drops white space and the one byte-order mark at the
   start that parseJson drops, and leaves anything else as it is; `json_value` takes each innermost `{}`, `[]`,
   `{S:x,...}` and `[x,...]` for one value until none is left. What JSON.parse refuses is unreadable here too: the
   review's shapes, and a comma or a colon left out, a comment, an unquoted value, an object left open. Held to parseJson
   over 111 shapes, none apart.
2. **failOpen is read strictly** (`fail_open_in`). Every failOpen key the file names must say `true`, then a comma, a
   closing brace or the end of its line, where one line saying true had been taken for the whole file; and a file that
   escapes an ASCII letter (`\u0040` to `\u007f`) reads fail-closed, since a key spelled so is one the grep cannot
   see.
3. **Where the two still read a config apart, the hook is the stricter reader.** Five shapes are fail-open to the module
   (exit 0) and fail-closed to the hook (exit 1), each pinned with both codes (`NOT_MIRRORED` in test/hook.test.mjs): a
   nested failOpen false with none at the top level; failOpen and its true on two lines; failOpen false and then true
   (JSON.parse keeps the last); the word "failOpen" as a string's value; the key spelled with an escape and saying true.
   Making them agree reads the top-level key's last value in sh - a loosening of the hook, which is the owner's to
   decide, and not made here.

This reverses the 2026-11-10 amendment's rejected alternative "Parse the snapshot as JSON in sh": its reason, "sh cannot",
is answered by a reduction in POSIX sed, and the shape test it kept read the review's fourteen shapes fail-open.

Rejected alternatives:

- **The review's smallest fix** - a trailing comma, a failOpen named other than as the double-quoted key, and an
  unanchored true read as unreadable, the shape test kept for the rest. It closes the shapes probed and not the class: a
  comma left out, the likeliest hand edit, a comment that says fail open and an unquoted value elsewhere still read
  fail-open; and checks made on the raw text read a string holding `,}` or the word failOpen as a config that does not
  parse.
- **Leave the class unmirrored and name it** (the review's other remedy). The hook would allow what doctor and
  `gate.mjs --posture` call fail-closed, in the cases the reader exists for.
- **Ask node** (rejected above, again): the reader exists for the cases where node or the kit cannot answer.
- **Read the top-level key exactly, so the five shapes agree.** A loosening of the hook: the owner's.
- **A JSON reader in awk.** One more tool, with dialects of its own (BWK, gawk, mawk, busybox), in the one place the hook
  decides alone; the reader's tools are sed, grep and tr already.

Consequences:

- doctor's posture line is the hook's posture in the same environment for every config and snapshot but the five shapes
  of item 3, where the hook blocks and doctor reports fail-open.
- The reader runs about fifteen processes when the hook decides alone, and none on a commit the gate decides.
- Not mirrored, still: the three spellings of "Not mirrored" above, and the five shapes of item 3. The reader was run on
  Git for Windows's sh and its GNU sed only; it uses POSIX BRE alone (no `\|`, `\+` or `-E`), and BSD's and
  busybox's sed were not run.

Trigger to revisit, added: a sed found reading the reader's expressions otherwise - a config the module reads that the
hook calls unreadable; an operator meeting one of the five shapes; the owner deciding the loosening.

Tests: 37, in the hook group. 32 posture rows - the review's 21 shapes the two readers now agree on, 8 more of the class,
and 3 configs that must stay readable (pretty-printed as the kit writes one; CRLF line ends and TAB indents; strings
holding JSON's marks, a URL and escapes) - of which 25 are red on f9f98d2; and the five `NOT_MIRRORED` rows, two of them
red on f9f98d2, where the hook allowed (false then true; the key spelled with an escape).

## Amendment, 2026-11-13 - where the hook is the stricter reader is two classes, and each posture row lays its files before each reader

The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), findings 8 and 9, both new with the amendment
above. A correction of this record's words and of a test; neither reader changes. A bug fix under ADR-0117: no flag,
check, code, exit or file format is added.

1. **Where the two read a config apart, the hook is the stricter reader in two classes, not five shapes** (finding 9).
   The amendment above named five shapes, and its consequence held doctor's posture line to be the hook's "for every
   config and snapshot but the five shapes of item 3". The reader's own rules (its item 2) make each a class. A file that
   escapes any of U+0040 to U+007F anywhere - in any key or value, whatever it says of failOpen: `{"role":
   "\u0062uilder"}` with no failOpen at all, a URL escaping `@` beside `"failOpen": true` - is fail-closed to the hook
   (exit 1) and read by the module as it parses. And a "failOpen" anywhere - a key at any depth, a string's value, an
   array's element - that is not followed on its own line by a colon, `true` and a comma, a closing brace or the line end
   is fail-closed to the hook, where the module reads the top-level key's last value alone: a nested failOpen saying
   false, null or `{}` beside a top-level true or none, the key and its true on two lines, false and then true, the word
   as a string or an element. The five shapes are five members of the two. Each reads fail-open to the module (exit 0)
   where it says nothing else; none reads looser in the hook (the review tried 18 shapes and its verifier more). The
   hook's header and the map's githooks entry name the two classes; two `NOT_MIRRORED` rows pin a member of each beyond
   the five: a value that escapes a letter with no failOpen, and a nested failOpen null beside a top-level true.
2. **Each posture row lays its config and snapshot before each reader** (finding 8). The row loop asked `posture()`
   first, and `readMachineConfig` refreshes `<config>.last-good` from a config that parses, so the row's snapshot had
   become the config before the hook's reader ran: the row "readable fail-closed, snapshot fail-open: the config decides"
   passed a reader changed to let a snapshot that parses decide first. `layPosture` (test/hook.test.mjs) writes the
   row's config and snapshot, and removes a snapshot the row has none of, before the module and again before the hook's
   reader; the `NOT_MIRRORED` loop does the same.

Rejected alternatives:

- **The hook's reader run before `posture()`** (the review's first fix). The module would then read after the hook, and
  a reader that wrote the snapshot - none does now - would hide the module's mistake the same way; laying the files
  before each keeps both readers' inputs the row's.
- **A longer list of shapes.** A list is what the review found short; the classes are what the reader's code decides.
- **The classes made to agree** - escapes decoded and the top-level key's last value read in sh: a loosening of the
  hook, the owner's, as above.

Consequences:

- doctor's posture line is the hook's posture in the same environment for every config and snapshot outside the two
  classes; inside them the hook blocks where doctor reports fail-open.
- Preflight's verdicts do not move, and neither reader does.

Trigger to revisit, added: a config found that the hook reads fail-open and the module fail-closed, which neither class
allows; or one the two read apart outside both classes.

Tests: two new rows in the hook group's `NOT_MIRRORED`, which pin what both readers do and pass on 5e8af0b - the finding
was the words; and the posture rows' loop changed, so the row of finding 8 fails on a reader that lets a snapshot that
parses decide first (a line saying so put at the top of `posture_without_kit`), where it passed. Taking the escape test
out of `fail_open_in` fails the new escape row.

## Amendment, 2026-11-14 - class 1 is named as the grep reads it, and the posture rows hold the config deciding both ways

The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), findings 9 and 10. Finding 9 fired the second
amendment of 2026-11-13's trigger, a config outside both classes on which the two readers disagree, in its words alone:
the reader is unchanged. A bug fix under ADR-0117: no flag, check, code, exit or file format is added.

1. **Class 1 is named as `fail_open_in`'s grep reads it** (finding 9). The hook's header, that amendment's item 1 and the
   map's githooks entry named it "a file that escapes any of U+0040 to U+007F". The grep reads a backslash, `u`, `00` and
   a hex pair from 40 to 7f anywhere, in any key or value: an escape of such a character, and an escaped backslash
   before such text too, as a Windows path through a folder named `u0045678` holds once JSON doubles its backslashes,
   which escapes nothing. `lib/machine.mjs` reads such a config - a hand-set `skillRoots` - fail-open, and the hook,
   deciding alone, fail-closed. The header and the map now say what the grep reads, and a `NOT_MIRRORED` row pins the
   file (the module 0, the hook 1).
2. **The posture rows hold "the config decides" in both directions** (finding 10). Of the rows, one laid a snapshot that
   disagreed with a readable config, in the fail-closed direction, so a reader that held a readable fail-open config to
   a fail-closed snapshot - this record's rejected "the stricter of the two files" - or gave a config that names no
   `failOpen` the snapshot's, passed every row. Two rows lay `{"failOpen": false}` as the snapshot beside a readable
   `{"failOpen": true}` and beside `{"role": "builder"}`, each exit 0. The posture reader changed each way in turn, in
   a scratch copy of the hook, fails its row, and the escape grep removed fails item 1's.

Rejected: the grep narrowed to an odd run of backslashes, the review's other fix. The readers would agree on this file,
and the hook would read looser than it does: the owner's call under this record, named for the owner.

Consequences: the hook is unchanged; a config holding a hand-set Windows path through such a folder still fails closed
where the hook decides alone, and the words say so.

Trigger to revisit, added: the owner deciding to narrow the grep.

Tests: three rows, offline: two `POSTURE_ROWS` and one `NOT_MIRRORED` row. They pass on 6295664, whose reader is this
one, and each fails against the reader changed as item 2 says.

## Amendment, 2026-11-15 - the escape grep reads an escape, both variables resolve as text, and a link or a name the shell cannot see is no absent config

The phase-2 review of the gates and hooks, round 3 (2026-11-15), findings 4, 5, 6 and 8. A bug fix under ADR-0117: no
flag, check, code, exit or file format is added. In every item the two readers now agree, or the hook is the stricter,
pinned by both codes.

1. **Class 1 is an escape again** (finding 4, a regression of round 2's change, efd2da5). The grep read a backslash, `u`,
   `00` and a hex pair anywhere, so a Windows path through a profile folder named `u0071234` or `u0045678`, its
   backslashes doubled as JSON writes them, read fail-closed in the hook where the module read it fail-open; the
   amendment of 2026-11-14 named that reading and left narrowing the grep to the owner. The owner's stopping rule of
   2026-11-14 has a regression of the last fix fixed in the round that finds it, and this round found it one. The grep
   reads the text with each pair of backslashes taken out first, as JSON pairs them from the left, so only the backslash
   that ends an odd run escapes. The reviewer's two configs and the row that amendment pinned apart are `POSTURE_ROWS`
   rows (both 0); an escaped backslash and then the escape of a letter is a `NOT_MIRRORED` row (the module 0, the hook 1).
   Class 1 is "a file that escapes a character from U+0040 to U+007F anywhere", as the first amendment of 2026-11-13
   named it, and the header and the map say so.
2. **`FETCHPROOF_CONFIG` and `FETCHPROOF_HOME` resolve as text** (finding 5). The decision resolved `FETCHPROOF_HOME` for
   the config beside its folder alone; the kit's folder and `FETCHPROOF_CONFIG` were taken as typed, so a `..` after a
   name that is not a folder, or a trailing `/.`, named no file in the hook while `configPath` and `kitHome` named one.
   One function, `resolve_text`, resolves all three as path.resolve does, `FETCHPROOF_CONFIG` after #367's loop.
3. **In a Windows sh a config or a snapshot that is a link is unreadable** (finding 6). That shell follows the links the
   MSYS and Cygwin runtimes make - a `sys` link, a `.lnk` shortcut, Cygwin's WSL-style reparse point - which node reads
   as a file holding the link, as no file, or not at all, and a link to a fail-open file read fail-open there where the
   module failed closed. `[ -h ]` reads a link Windows makes, which node follows, as it reads those, so every link is
   unreadable there: a snapshot that is one is not held, and a config that is one holds a snapshot that is a file - the
   one the module writes beside a config it reads. Not mirrored, the hook the stricter, pinned: a `.lnk` (no file to
   node, absent, 0; the hook 2), and a link Windows makes with no snapshot beside it (the module reads the target; the
   hook 2).
4. **A path the shell does not see is absent only where its folder shows it is not there** (finding 8). Both readers read
   a config behind a folder this user may not search as absent, the fail-open default. `lib/machine.mjs` reads it with
   `presence`: ENOENT and ENOTDIR are absent, and EACCES, EPERM, ELOOP and the rest unreadable, "cannot be looked at".
   The hook walks up to the nearest folder of the path that it sees, and reads the config as absent only where this user
   may search that folder (`-x`) and list it (`ls -1a`) and it does not list the next name - a Windows sh reports every
   folder searchable, and the listing is what tells there. Not mirrored, the hook the stricter, pinned: a link at the
   config's name that names nothing on POSIX (access(2) follows it to ENOENT, absent; on Windows access answers for the
   link and the module reads no file there, unreadable, as the hook does), and a folder this user may search and not
   list.

Rejected: asking node (the reader exists for when node or the kit cannot answer, as before); telling the MSYS links from
the ones Windows makes by their bytes (one more reader of a format the runtime owns); `readlink` to tell a link to nothing
from one that loops (not POSIX, and the module reads both as unreadable on one platform or another); listing the folder
in a Windows sh alone (a link that loops would read absent on POSIX, looser than the module).

Consequences: a config holding a hand-set Windows path through such a folder is read as the module reads it where the
hook decides alone; a config behind a folder this user may not search, or one that is a link in a Windows sh, is held to
its snapshot or fails closed; a kit named through `..` is found. The 2026-11-14 amendment's trigger, the owner deciding to
narrow the grep, is spent: the stopping rule decided it.

Trigger to revisit, added: a link or a folder state the hook reads looser than the module.

Tests: red on 62dda1b and green here, offline: three `POSTURE_ROWS` rows (item 1); FETCHPROOF_CONFIG and FETCHPROOF_HOME
spelled with `..` and `.`, and the kit through `..` (item 2); a config and a snapshot that are links, by both codes, with
the POSIX branch one both follow (item 3); a config behind a folder of mode 0 and with the refusal stood in for the module,
and a name its folder lists and the hook cannot see (item 4). One `NOT_MIRRORED` row added, green on both.

## Amendment, 2026-11-26 - what a link names is read first, a Windows program must open what the hook reads, a share that is not there is unreadable, a relative HOME, and doctor's words for a config it cannot look at

The phase-2 review of the gates and hooks, round 4 (2026-11-15), findings 1, 2, 3 and 4 (low; regressions of the
amendment above) and 13 (low, older). A bug fix under ADR-0117: no flag, check, code, exit or file format is added. In
each item the two readers agree, or the hook is the stricter.

1. **What a link names is read before the snapshot beside it** (finding 1). Item 3 above held a config that is a link to
   its snapshot in a Windows sh, and a link Windows makes is one node reads through: the module wrote that snapshot while
   the file the link names said fail-open, and the file edited to fail-closed since read fail-open in the hook and
   fail-closed in the module. The hook reads what the link names first, as this shell follows it, and a config there
   that parses and says fail-closed is fail-closed (1): what the module reads through a link Windows makes, and stricter
   than it where node reads less there. Anything else holds the snapshot, as before; a snapshot that says fail-open is
   then never looser than the module, which reads such a file fail-open or holds the same snapshot. Not mirrored, the
   hook the stricter, pinned in the hook test: a link to a fail-open file beside a fail-closed snapshot (the module 0,
   the hook 1). The line that names the config read and the snapshot held is printed before the snapshot's posture is
   read, so a commit a fail-closed snapshot blocks - there, under a config that says fail-open - names the file it
   could not read, where it had said only that it was blocking.
2. **What the hook reads in a Windows sh, a Windows program must open** (finding 2). This shell follows a folder that is
   a link the MSYS or Cygwin runtime made - Cygwin's WSL-style reparse point (IO_REPARSE_TAG_LX_SYMLINK) - and node does
   not (EACCES): a fail-open config behind one read fail-open here and fail-closed in the module. The hook asks git, the
   program that runs it, to open the config and the snapshot it would hold (`git hash-object --no-filters`) and to enter
   the nearest folder of a path it does not see (`git -C`), without the repository variables git exports to its hooks;
   Git for Windows' git.exe reads the filesystem as Windows does - through a link Windows makes and a junction, which
   node follows too, and not through the runtime's links (run here on git 2.55.0.windows.5, each kind of link planted).
   One it cannot open is unreadable. A git the MSYS or Cygwin runtime builds reads as the shell does, and the hook then
   reads as it did; so does a sh with no git on `PATH`. Not mirrored, the hook the stricter, as item 3 above left a
   `.lnk`: a config behind a folder that is a `sys` link, which node reads as a file and so finds no config there (ENOENT,
   absent, 0), and the hook reads as a folder a Windows program does not enter (2).
3. **A UNC path's walk stops at its share** (finding 3). A config on a share that is not there - renamed, on a server
   that cannot be reached - is unreadable to the module (libuv gives UNKNOWN, not ENOENT, for the network errors), and the
   hook's walk went on to `//server`, whose listing lacked the share, or to the shell's root, and read it as absent. In a
   Windows sh the walk stops at `//server/share`: a share it does not see is unreadable, "the share ... cannot be
   reached". The device namespaces `//?/` and `//./` are no share.
4. **A HOME that is not absolute is not the home folder on a POSIX sh** (finding 13). os.homedir() returns HOME as it is
   set (Node's documentation: "it uses the $HOME environment variable if defined"), and homeDir() takes the account's own
   folder for a HOME that is not absolute; the hook joined `.agents` to HOME as it was, so `HOME=.` or a `~` no shell
   expanded named the kit and the config under the top level git runs the hook from. With `FETCHPROOF_HOME` unset the
   folder is node's answer there (`node_home`), as for an empty HOME, and HOME is left as it is: git reads it.
   `node_home` imports the modules it asks, so the code given to `-e` runs under either `--input-type` a `NODE_OPTIONS`
   names (ADR-0214, amended the same day).
5. **Doctor does not say a config it cannot look at exists** (finding 4). The state item 4 above made reached doctor's
   sentence for a file that is there and does not parse - "<file> exists and cannot be looked at (...)" - and its fix,
   "repair or delete the config file", ended nothing: nothing is known to be there, and through a shell that follows a
   link node does not, the delete takes the operator's settings and leaves the same read. `readMachineConfig` marks such
   a read `unseen`; doctor says the config cannot be looked at and that whether one is there is not known, and its fix
   is `make every folder of its path searchable by this user (or the share reachable, or the link one node follows), or
   set FETCHPROOF_CONFIG to a file this user can read`. The collect refusal's reason says no snapshot beside it can be
   read, and its remedy names the same before the role. CONTEXT.md's **unreadable config** says so.

Rejected: holding a link's snapshot only where it is not older than the file the link names (the review's smallest fix
for finding 1: a time says nothing of what a file says, and a file edited back to a fail-open text is newer than a
fail-closed snapshot that is then let go); holding it only where its bytes are the file's (`cmp`: a `sys` link beside a
fail-closed snapshot, read 1 by both, would read 2 here, and the fail-closed file read first makes it unneeded); `[ -h ]`
on every folder of the path (the review's smallest fix for finding 2: a link Windows makes and a junction, which node
follows - a profile folder redirected so among them - would read as unreadable, and with no snapshot fail closed);
asking node (the reader exists for when node or the kit cannot answer, as before).

Consequences: in a Windows sh the hook starts git once or twice more where it decides alone, which is never on a commit
the gate judges; a config behind a runtime's link folder, on a share that is not there or behind a link to a file edited
since its snapshot, reads as the module reads it; a POSIX HOME that is not absolute names the account's kit and config.

Trigger to revisit, added: a git in a Windows sh that reads the filesystem as the shell does while node runs as a Windows
program (the hook then reads a runtime's link folder as it did).

Tests: red on 9249599 and green here, offline: a config that is a link to a file edited to fail-closed since its
snapshot, and the other way round (hook, both readers); a config a Windows program cannot open, git's refusal and the
module's stood in for (hook); a config on a share that is not there (hook, Windows); a relative HOME, under either input
type (hook, POSIX); doctor's words and fix, and the collect refusal's, for a config it cannot look at (doctor).

## Amendment, 2026-11-27 - a drive that cannot be reached, git asked so that only the filesystem refuses, a device prefix read as the path it names, no cause that is not known, and doctor's words for a config it cannot read

The phase-2 review of the gates and hooks, round 5 (2026-11-27), findings 3 (low, a false green; older), 4 and 5 (low,
false reds; regressions of the amendment above, items 2 and 3), 7 and 8 (low, words; regressions of the amendment
above) and 10 (low, words and a risk to data; older). The area's last round by the owner's cap of 2026-11-26. A bug fix
under ADR-0117: no flag, check, code, exit or file format is added.

1. **A drive's walk stops at its root** (finding 3). A drive letter Windows has and cannot reach - a removable drive with
   no medium, a mapped drive whose server is gone - is unreadable to the module: node's access(2) fails UNKNOWN there
   (libuv v1.52.1's error table maps neither ERROR_NOT_READY nor ERROR_BAD_NETPATH nor ERROR_BAD_NET_NAME to ENOENT, as the
   review's verifier read it; UNKNOWN measured here on a removable drive with no medium), while the hook's walk reached
   the drive's root, which has no folder above it to list, and answered absent: fail-open where the module failed closed,
   against the amendment above ("the two readers agree, or the hook is the stricter"), and the trigger of 2026-11-15 - a
   folder state the hook reads looser than the module - fired. In a Windows sh the walk stops at `X:/` where the shell does
   not see it and the runtime's mount table, `/proc/mounts`, lists `X:`: "the drive X: cannot be reached". A letter the
   table does not list is one Windows does not have, ENOENT to node, absent to both. The table is read, and not `mount`:
   MinGit ships no mount program (git-for-windows/build-extra, make-file-list.sh, as the review's verifier read it), and
   the review's "mount not on PATH" read as unreachable would read an unplugged stick's letter as unreadable. Not
   mirrored, the hook the stricter: a SUBST drive whose folder was removed, which the table lists and node reads ENOENT.
2. **git is asked so that only the filesystem can refuse** (finding 4). Item 2 above asked git, and git refused what node
   reads. Below a `.git` file naming a folder that is gone - a pruned linked worktree, a moved submodule - or a repository
   whose config git cannot parse, `git -C <folder> hash-object` found that repository on its way in and died setting it
   up; and with `core.longpaths` at its default it refused a config path of 260 characters or more. So the hook failed
   closed on a fail-open machine - the default machine with no config at all, under a home folder holding such a `.git`,
   among them - and named a link that was not there. The folder is entered by `git -C <folder> version`, which sets up
   no repository; the file is read by `git -c core.longpaths=true hash-object --no-filters`, with `GIT_DIR` naming a
   folder that is not there, so no repository is found or set up - by a short name, as git refuses a `GIT_DIR` longer
   than `PATH_MAX` less 40 ("'$GIT_DIR' too big", measured here on git 2.55.0.windows.5). git cannot enter a folder of 259
   characters or more at all (`SetCurrentDirectory` takes `MAX_PATH` less two; measured: 258 enters, 259 does not), so
   such a folder is not asked and reads as the shell reads it. Not mirrored, and the one corner where the hook is the
   looser: a config absent from a folder of 259 characters or more behind a link the MSYS or Cygwin runtime made (the
   module 2, the hook 0). Nobody is known to meet it; reading such a folder as unreadable instead is finding 4's false
   red for every long folder with no config, and testing each folder of its path with `[ -h ]` is what the amendment
   above rejected.
3. **A device prefix is read as the path it names** (finding 5). In a Windows sh a `FETCHPROOF_CONFIG` or `FETCHPROOF_HOME`
   written with the prefix Windows reads to lift its length limit or name a device - two backslashes, a question mark or
   a dot and a backslash, of either separator - read fail-closed whatever the file said: git opens no file so named, and
   `resolve_text` dropped the dot of `//./`, so item 3 above's share stop took `//X:/...` for a share that is not there.
   A `FETCHPROOF_HOME` written with the dot refused every commit ("the kit is not deployed at //X:/..."), and one with the
   question mark could not start (`node --check` of such a main module: EISDIR). `resolve_text` rewrites the prefix as
   lib/core.mjs's `plainPath` does (ADR-0270): before a drive letter, that drive's path; before `UNC/`, the share's. The
   file is the one node opens through the prefix. Not mirrored, the hook the stricter: a device path with no drive or
   `UNC/` after the prefix (a volume's GUID path), which git does not open.
4. **No cause that is not known** (finding 7). In a Windows sh the hook said every file git could not open, and every
   folder git could not enter, is reached "through a link the MSYS or Cygwin runtime made", where a file this user may not
   read and one another program holds are refused too, with no link anywhere. It says git could not open the file, or
   enter the folder, and that it may be such a link, a file or folder this user may not read or enter, or a file another
   program holds; a snapshot that parses and git cannot open is named as one, where the hook said there was no snapshot
   that parses (finding 4). "cannot be opened by a Windows program" stays.
5. **README says what a link is read as** (finding 8). Its "When the commit gate cannot judge" said a config the hook reads
   in a Windows sh as a link is held to the last config that parsed beside it, which item 1 above made untrue: the file a
   link names is read first and blocks where it says fail-closed. README says so, and names the states both readers read
   as unreadable that it had left out: a file this user may not read or another program holds, a folder a Windows program
   does not enter, a share or a drive that cannot be reached.
6. **Doctor does not say a config it cannot read does not parse** (finding 10). `readMachineConfig` read the config with
   `readText`, which answers null for every failure, and the empty text does not parse: a config this user may not read
   - a deny ACE, its owner or mode, another program holding it - was "<file> exists and does not parse (Unexpected end of
   JSON input)", with the fix "repair or delete the config file", and the delete took settings nobody had seen and left
   the defaults, fail-open, as no snapshot is read for a config that is not there. A folder at the config's name read the
   same. The config is read once with `readFileState` (ADR-0252): a reading the system refused or failed - this user may
   not read it, another program holds it, a link at its name names nothing this user can reach or loops - is `unread`,
   and a folder or other non-file `notFile`, both unreadable still - held to the snapshot, else fail-closed - and a
   report, nothing thrown (ADR-0252, amended 2026-11-10, item 3). Doctor says "<file> cannot be read (CODE): something is
   at its name, and what it says is not known - it may be a file this user may not read, one another program holds, or a
   link that names nothing this user can reach", fix `make it readable by this user (its owner, mode or ACL), let the
   program holding it finish, or point the link at the config file; or set FETCHPROOF_CONFIG to a file this user can
   read`, and "<file> is a directory, where the config file should be", fix `move it out of the way - putting back the
   config file it replaced, if it replaced one - or set FETCHPROOF_CONFIG to the config file`; the collect refusal names
   the same before the role. The amendment above's unseen words name a drive beside a share. A name the look sees and the
   read finds no file at - on Windows a link to nothing, which access answers for itself - is one of the `unread`, as it
   was unreadable before. No posture code moves.

Rejected: the review's `mount` test and its "mount not on PATH" (above); the review's folder cutoff of 255 (an LX-linked
folder of 255 to 258 characters, which git enters once no repository is set up, would read absent where the module fails
closed: the verifier's run); a `GIT_DIR` below the file itself (git refuses one longer than `PATH_MAX` less 40, so a long
config path would fail again); printing git's own error line in place of the causes (a line in git's words and the
locale's - "Function not implemented" for the runtime's link - that names no remedy); for finding 10, throwing
`FILE_UNREADABLE` out of `readMachineConfig` (the reports stay reports, ADR-0252), one sentence for a refused read and
a folder (a folder is no permission to change: the verifier), and reading a name the read finds no file at as absent
(the fix's first draft: a link to nothing on Windows read fail-open in the module, where the hook reads it unreadable -
the posture-not-mirrored test caught it).

Trigger to revisit, added: a git in a Windows sh that enters a folder of 259 characters or more (the cutoff would then
give up a reading for nothing); a runtime whose `/proc/mounts` lists a letter Windows does not have, or omits one it has.

Tests: red on 9fe4cbc and green here, offline: the hook's reader at the root of a drive a stand-in mount table lists (any
Windows sh), and a config on a drive this host cannot reach where it has one (hook); a config at a 300-character path and
none in such a folder, and none below a `.git` file naming a folder that is gone or a repository whose config does not
parse (hook); `FETCHPROOF_CONFIG` written with each device prefix in either separator, fail-open, fail-closed and absent,
and a `FETCHPROOF_HOME` so written naming the kit, the gate running on a fail-closed machine (hook, Windows sh); the
stand-in git's refusal named with no link, and its snapshot named as one git could not open (hook); README's sentence
(hook); doctor's words, fixes and the collect refusal for a config this user may not read and a folder at its name, and
its words, fix and posture for a name the read finds no file at and one whose look meets a loop (doctor).

## Amendment, 2026-12-23 - a relative path is joined to the working directory as Windows spells it

Found beside the phase-2 review of the tests and harness, round 7 (2026-12-23). A bug fix under ADR-0117, done under the
owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file format is added.

In a Windows sh the hook asks git whether a Windows program opens the config (`windows_reads`), and Git for Windows'
runtime hands git the path in Windows' spelling - but not one that holds an apostrophe, which it hands on as the shell spells
it. A relative `FETCHPROOF_CONFIG` or `FETCHPROOF_HOME` is joined to the working directory, and the shell's own spelling of
that was used. So in a repository below `C:/Users/O'Brien` git could open no config so named, and wherever the hook decides
alone - the kit not deployed, node missing - it failed closed on a fail-open machine. `resolve_text` takes the working
directory from `pwd -W` there, which Git for Windows' sh has, and from `pwd -P` where a sh has it not, as before. An
absolute path is as it was written. Off Windows nothing changes.

By run, through `git commit` with Git for Windows: a config that says fail-open, one that says fail-closed, none, and one
that does not parse, and a relative `FETCHPROOF_HOME` that names the kit, each below a plain folder, one with a space, one
with an apostrophe and one with both. Each answered as below the plain one.

A copy of the hook made before this - a deployed kit not updated, a project that keeps its own - gives the old answer: in
such a repository, under a relative name, it refuses the commits it decides alone.

Rejected: `cygpath -m` (one more program to find and to start for each commit).

Pinned in `test/hook.test.mjs`.
