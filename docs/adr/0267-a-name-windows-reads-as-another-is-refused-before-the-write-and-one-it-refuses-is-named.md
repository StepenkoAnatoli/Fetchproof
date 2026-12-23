# ADR-0267 — A name Windows reads as another is refused before the write, and a name it refuses is named

- **Date:** 2026-11-13
- **Status:** accepted
- **Area:** `fetchproof/lib/core.mjs` (`writeBytes`: a last name Windows reads as another is refused before anything is
  written, codes `WINDOWS_DEVICE_NAME` and `WINDOWS_TRAILING_DOT` in `WRITE_REFUSALS`; `writeFailure`: an ENOENT whose
  path holds a name with a character Windows refuses), `fetchproof/bin/artifact.mjs` (`create` names a refused write
  through `writeFailure`)
- **Prompted by:** the phase-2 review of the tests and harness, round 2, 2026-11-13, findings 2, 6 and 7 (a review of
  064f61f, the fixes for the fresh-eyes review of the test-runner fixes)
- **Extends:** ADR-0197 (the names the kit refuses for a ZIP entry: the same device names, with any extension), the
  long-name rule `writeFailure` gained on 2026-11-09 (named in the CHANGELOG, no record of its own), and ADR-0218's
  amendment of 2026-11-13 (a path the operator types prints as it is, unless it cannot). Reverses nothing.
- **Freeze (ADR-0117):** the refusal of a name Windows reads as another is a new refusal, with two codes of its own. The
  freeze is lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). Naming an
  ENOENT and naming `artifact create`'s refused write are bug fixes under the freeze: no flag, exit code or file format
  is added.

## Context

Node opens every path on Windows through the long-path prefix, which turns two of Windows's naming rules off: a name
that is a device's - CON, PRN, AUX, NUL, COM0 to COM9, LPT0 to LPT9, with any extension in Microsoft's naming rules -
and a name ending in a dot or a space, which Windows drops. So the kit's writers created such names literally. The
review ran `export-warc --out <folder>/NUL` on Windows 11: exit 0, "wrote 3 records (1 capture) to <folder>/NUL", a
real file named NUL where the operator had most likely meant the Windows way to discard an output; a relative
`--out NUL` put it in the project folder. cmd's `del` and Windows PowerShell 5.1's `Remove-Item -LiteralPath` could not
remove NUL, `report.` or `report `; Git Bash's `rm` and Node could. COM1 and CON.warc.gz were written and removed
normally there, as Windows 11 reads them; on Windows 10 a device's name with an extension is the device. The kit already
refused such names for names it derives (`makeSlug`) and for a ZIP entry (ADR-0197), not for an operator's output.

Windows also answers a name holding `<`, `>`, `"`, `|`, `?`, `*` or a control character with ENOENT, errno -4058, from
open, rename and a recursive mkdir - the code a missing folder gives, and the code `writeFailure` had learnt to name for
a name over 255 UTF-16 units on 2026-11-09, "any other ENOENT is still not named". So `export-warc --out
<folder>/a?b.warc.gz` reached the operator as a Node stack and exit 1, `researcher-release fi-validate --report a?b.json`
exited 1 - that command's FAIL - with no verdict line, and `new-project` into a folder `p?q` exited 2 blaming "a link to
something that no longer exists". One ordinary way in: cmd and Windows PowerShell 5.1 hand `--out "E:\my exports\"` to
the program as a name ending in a double quote.

`artifact create --output` with a name over 255 characters on Windows exited 3 with Node's words, "ENOENT: no such file
or directory, rename <scratch> -> <target>": the scratch file it named had already been removed by `writeBytes`, and the
cause - the length, which export-warc and new-project state - was never said. A name with `?` did the same with `open`.

## Decision

1. **A last name Windows reads as another is refused before the write.** On Windows, `writeBytes` refuses a target whose
   last name is a device's - CON, PRN, AUX, NUL, COM0-9, LPT0-9, or COM or LPT with a superscript 1 to 3, in any letter
   case and with any extension, the set ADR-0197 refuses for a ZIP entry - with code `WINDOWS_DEVICE_NAME`, or one that
   ends in a dot or a space, with `WINDOWS_TRAILING_DOT`. Nothing is written, no folder is made, and `writeFailure`
   names it: "could not write NUL: WINDOWS_DEVICE_NAME (Windows reserves the name for a device - ... - so another program
   opens the device, not a file of that name)." The writers it reaches are the ones that write a name the operator
   gives: `export-warc --out` and `researcher-release fi-validate --report`, exit 2, and `artifact create --output`, exit
   3 (BLOCKED, its code for a write it could not make). No name the kit derives is one. Off Windows these are names, and
   they are written.
2. **A name Windows refuses for a character is named.** On Windows `writeFailure` names an ENOENT whose reported path
   holds a name with `<`, `>`, `"`, `|`, `?`, `*` or a control character (U+0000 to U+001F): "a name in the path holds a
   character Windows does not allow in a name - < > " | ? * or a control character", beside the length rule and by its
   reasoning - no such name can exist there, so the call fails whatever else is missing. The long-path and device
   prefixes (`\\?\`, `\\.\`) are no name. Every writer that answers through `writeFailure` gains it, and exits 2 as for
   any refused write; a folder named so in `new-project` is named, not blamed on a link.
3. **`artifact create` names a refused write by its cause.** Its catch prints `writeFailure`'s line when there is one -
   "could not package <root>: could not write <name>: <CODE> (<why>)." - as it is when it prints so and escaped when it
   cannot (`printsAsTyped`, ADR-0218's rule of 2026-11-13); any other packaging error keeps its message, escaped. Exit 3
   as before. The hardening test's list of commands with a handler of their own no longer names it: it calls
   `writeFailure`.

## Rejected alternatives

- **Write to the device when the name is one** (NUL discards). The writers put a scratch file beside the target and
  rename it over, which a device cannot take; and a COM or LPT name would send the output to hardware.
- **Refuse in `operatorPath`**, the review's other place. It also resolves paths the kit only reads (`research --plan`,
  `prior --file`), and two of the three writers do not use it (`--report`, `--output`).
- **Refuse every name the write would make** - the folders `ensureDir` creates too. A folder that already holds such a
  name got there by the same long-path route, and refusing every write below it would refuse a project; the case met
  is the output's own name, the only name an operator types for these writers.
- **The device names bare only** (COM1, not CON.warc.gz), as Windows 11 reads them. Windows 10 reads the name with an
  extension as the device, Microsoft's naming rules say to avoid it, and ADR-0197 already refuses that set.
- **Refuse a refused character before the write too.** The ENOENT writes nothing, and naming it in `writeFailure`
  covers every writer, a folder `new-project` makes included, where a check in `writeBytes` sees files only.
- **The colon in the character rule.** Past the drive it names a stream: Windows answers a rename onto `a:b` with
  EINVAL, not ENOENT, and the scratch's open makes an empty file `a` beside the target. That is another defect,
  recorded in the review's notes and not among its findings; an ENOENT rule does not reach it.
- **`artifact create` printing the line raw, as export-warc does, or escaped whole, as it did.** Raw sends a control
  character in the operator's path to the terminal; escaped whole, a path holding a zero-width space is named as one
  that is not there (ADR-0218, amended 2026-11-13).

## Consequences

- On Windows `--out NUL`, `--out report.` and their kind are refused by name, exit 2 (3 for `artifact create`), with
  nothing written; an operator who meant to discard the output writes it elsewhere and removes it. A name only like
  them - NULL, console.md, nul-export.warc.gz, COM10, report.d - is written as before.
- A name holding `?`, `*`, `<`, `>`, `|`, `"` or a control character is named on Windows by every writer that answers
  through `writeFailure`, exit 2, where three of them printed a stack under exit 1 and new-project blamed a link.
- `artifact create`'s refused write reads as every other writer's, with its own exit code.
- Pinned: `writeBytes` asked as Windows on every platform (eleven names refused, nothing written, six names like them
  written) and `writeFailure` asked as Windows (each character, a folder, the prefixes, a stream's colon, a path
  holding none) in cli.test; export-warc end to end in warc.test, refused on Windows and written elsewhere; a 256-unit
  `--output` in artifact-cli on every platform.

## Trigger that would reopen this

Windows stops reading a device's name with an extension as the device on every version the kit supports, or Node stops
opening paths through the long-path prefix; an operator needs an NTFS stream, or a folder named so, as an output; or
the colon's EINVAL is taken up, which may want the same refusal before the write.

## Amendment, 2026-11-14 - the device set is Microsoft's, a colon included; only a write's error is a refused write; no folder is made

The phase-2 review of the tests and harness, round 3 (2026-11-14), findings 1, 4, 5 and 6 (a review of 1dd69e1, this
record's commit). No flag, code, exit or file format is added: CONIN$, CONOUT$ and a colon after a device's name join
the refusal this record lifted the freeze for, under its own code, and the rest are bug fixes and words under ADR-0117.

1. **The set is closed from Microsoft's documentation, a colon included** (finding 1). Microsoft's "RtlIsDosDeviceName_U
   function" (learn.microsoft.com/en-us/windows/win32/devnotes/rtlisdosdevicename_u, dated 2023-08-30, read 2026-11-14)
   lists the DOS device names as LPTn, COMn, PRN, AUX, NUL, CON, CONIN$ and CONOUT$, n a digit, and says a colon after
   one is ignored; "Naming Files, Paths, and Namespaces" (learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file,
   updated 2025-04-11) reserves CON, PRN, AUX, NUL, COM1 to COM9 and LPT1 to LPT9, and COM and LPT with a superscript 1
   to 3, which it says Windows reads as digits, and says to avoid them followed by an extension. Decision 1's set missed
   two of those names and the colon. `export-warc --out <folder>/CONOUT$` and `artifact create --output` with it said
   "wrote", and `researcher-release fi-validate --report` wrote it without a word - CONIN$ the same - over a name cmd
   opens as the console when it is named alone; and `--out <folder>/NUL:`, a device in its DOS spelling, reached the
   scratch file, whose rename Windows answered EINVAL: a Node stack and exit 1, with an empty `.NUL` left beside the
   target (`artifact create`: exit 3 and Node's words naming the scratch). On Windows `writeBytes` now refuses, before
   anything is written, a last name that is CON, PRN, AUX, NUL, CONIN$, CONOUT$, COM0 to COM9, LPT0 to LPT9, or COM or
   LPT with a superscript 1 to 3, in any letter case, alone or followed - after any spaces - by an extension or by a
   colon and what follows it.
   - COM0 and LPT0 stay refused. The first page's "n is a digit" takes in 0; the second lists 1 to 9, and Windows 11
     makes both names files (the review's verifier: `RtlIsDosDeviceName_U` answers 0 for them). They are kept as ADR-0197
     keeps them for a ZIP entry: a precaution that costs two names nobody is known to need.
   - A colon elsewhere in a name is still the other defect the rejected "colon in the character rule" names: only a
     device's name with its colon, which Windows reads as the device, is refused here, so the trigger's EINVAL is taken up
     for that spelling alone. `NUL:x`, which met the same EINVAL, is refused with it.
   - The ZIP entry rule (ADR-0197) is not changed here: it refuses every colon already, and CONIN$ and CONOUT$ are not in
     its set (changed by ADR-0197's amendments of 2026-11-15 and 2026-11-26). Decision 1's "the set ADR-0197 refuses for a ZIP entry" reads: that set, and CONIN$ and CONOUT$.
   - Decision 1's "No name the kit derives is one" was untrue of one (the review's coverage): a request's plan and result
     files are named by its id, which REQUEST_ID lets be nul, con, aux, prn, com0 to com9 or lpt0 to lpt9, and on Windows
     those are refused as an operator's name is.
2. **The words claim no more than the documentation** (finding 6). The refusal read "Windows reserves the name for a
   device - CON, PRN, AUX, NUL, COM0-9 or LPT0-9, with any extension - so another program opens the device, not a file
   of that name", which is untrue on Windows 11 of a name with an extension and of COM0 and LPT0: cmd's `type` printed
   the file for con.warc.gz, NUL.txt, aux.json, COM0 and LPT0, and there even CON, AUX, PRN, COMn and LPTn named with
   their folder are files - only NUL is the device in every spelling (the review's verifier, through
   `RtlIsDosDeviceName_U` and `GetFullPathNameW`). Microsoft's naming page still calls NUL.txt equivalent to NUL. It
   reads now: "the name is a Windows device's in Microsoft's documentation - CON, PRN, AUX, NUL, CONIN$, CONOUT$, or COM
   or LPT with a digit - alone or with an extension or a colon after it, and the kit does not write it" (words since changed by ADR-0197's amendments of
   2026-11-15 and 2026-11-26). Why the kit refuses a name with an extension stands as decision 1 and the rejected "bare only" give it.
3. **Only an error a write raised is a refused write** (finding 4). Decision 3's catch asked `writeFailure` about every
   error, and its try holds the packaging too, which reads the whole project and refuses with codes of its own -
   OUTSIDE_PROJECT among them, a code `WRITE_REFUSALS` holds for the capture write. So a link out of the project under
   research/ or docs/, refused with its name and "Remove the link, or replace it with the file itself", read "could not
   write a file: OUTSIDE_PROJECT (a link in the path leads out of the project, and the kit writes only inside it)", and a
   project file the kit could not read (EACCES, EPERM, EBUSY) was named one it could not write. The catch asks
   `writeFailure` now only about an error the write raised - one with a target, which `writeBytes` gives its own
   refusals and every error of the scratch file and the rename it rethrows, or a mkdir's, for the folder it makes - and
   every other error keeps its message, escaped, as decision 3 says. Rejected: **a code of its own for the packager's
   link refusal** (the review's further step): the narrowed catch keeps the two apart where they met, and a renamed
   code would be a second change for the one defect.
4. **No folder is made** (finding 5). Decision 1's "Nothing is written, no folder is made" was untrue of `artifact
   create`: `writeArtifact` made the output's folder before `writeBytes` judged the name, so `--output <new>/NUL`,
   `<new>/report.` or `<new>/sub/CON.zip` exited 3 with the name refused and left the new folders, empty. Its own mkdir
   is gone: `writeBytes` makes the folder, with the same recursive mkdir, after its check. Rejected: **narrowing the
   sentence to `writeBytes`** (the review's other fix): an empty folder would be left behind every such refusal, which
   is what the sentence promises against.
5. **Pinned.** cli.test asks `writeBytes` as Windows for CONOUT$, conin$, a CONOUT$ with an extension, NUL:, con:, COM1:
   and CONOUT$: (refused, in the new words) and for CONIN and conout$x (written); warc.test runs export-warc with CONOUT$
   and NUL: (refused on Windows with nothing left, written elsewhere); artifact-cli runs `create` on a project with a
   link out of it and on one whose file's read is refused with Node's EACCES (each in its own words, never "could not
   write") on every platform, and with `--output <new>/sub/NUL` on Windows (exit 3, no folder made).
