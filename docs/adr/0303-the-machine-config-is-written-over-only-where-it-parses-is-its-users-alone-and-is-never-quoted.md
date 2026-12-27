# ADR-0303 — The machine config is written over only where it parses, is its user's alone, and is never quoted

- **Date:** 2026-12-25
- **Status:** accepted
- **Area:** `lib/machine.mjs` (`saveConfig`, `refreshSnapshot`, `privateMode`, `objectIn`, `collectionPolicy`),
  `lib/core.mjs` (`jsonFault`, the `mode` of `writeText`), `lib/installer.mjs` (`readSettings`, the settings file's
  backup), `lib/audit.mjs` (`readManifestState`), `lib/doctor.mjs`, `hooks/edit-gate.mjs`
- **Supersedes in part:** ADR-0252 (a save over a config that does not parse), ADR-0023 and ADR-0225 (the remedy for a
  role that is not known)
- **Prompted by:** Fable's review, 2026-12-24, F-16, F-26, F-30, F-72 and F-80

The freeze (ADR-0117) is lifted for one item, the wider refusal of decision 1, by the owner's decision of 2026-12-24 that
everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

## Context

`~/.agents/fetchproof.config.json` is typed by hand, holds provider keys, and says what the machine may spend and what its
gates block.

- A save over a config that did not parse was written from the last-good snapshot, or with none from `--role` alone, the
  remedy the kit itself printed. One trailing comma typed into the first config of a strict builder that fails closed, and
  after `install-hooks.mjs --role collector` it was a collector that fails open. With a snapshot, whatever was typed since
  was gone. No line said so. A file holding `[1,2]`, or nothing, was written over too.
- On Linux and macOS a config of mode 0600 got a snapshot every account could read, key and all, from the first command
  that read it. A key saved where no config was went into two such files, each through a scratch file as open.
- Of a config that does not parse the kit printed JSON.parse's message, which quotes about ten characters each side of the
  fault. A key typed without its quotes is such a fault, and no redaction knows a key of a file that does not parse.

## Decision

1. **A save never writes over what it could not read.** `saveConfig` refuses a config that does not parse or is no object,
   `CONFIG-UNREADABLE`, whatever is saved and whatever the snapshot holds. A dry run refuses the same. Nothing is written,
   and the refusal names the file, the place of the fault, the one step that ends it - repair the file - and the snapshot
   where there is one. What needs no save works over such a config: `--help`, `--uninstall`, doctor, and what the gates
   answer. Doctor's fix no longer offers to delete the file: without it the machine is a collector that fails open.
2. **The files are for their user alone where the kit makes them.** The config, its snapshot and the scratch each is
   written through get mode 0600. A mode the operator gave the config stays. The snapshot is open to nobody the config is
   not, and one that is more open is tightened when the config is next read. The backup of the settings file, whose `env`
   can hold a key, is as closed as the file. On Windows the folder's permissions decide, as before.
3. **A text that can hold a key is named by the place of its fault**, "at line 3, column 17", as an editor counts it, and
   by none of what stands there: the machine config, the install record, the settings file the edit hook is registered in,
   and the call the edit gate reads, which holds the edit's text. The audits' manifest had a place where JSON.parse gave
   one (ADR-0250); it is read by the same function and always has one.
4. **The remedy for a role that is not known is to repair the file.** It named `install-hooks.mjs --role
   collector|builder` too. A shell reads the `|` as a pipe, so pasted, it ran `--role collector`. As for a builder
   (ADR-0225), the role is the operator's declaration and no step of the task at hand.

Pinned in `test/machine.test.mjs`, `test/doctor.test.mjs`, `test/panel.test.mjs`, `test/audit.test.mjs` and
`test/gate.test.mjs`.

## Rejected alternatives

- **Write from the snapshot and say so.** The snapshot is an older config. A save that says what it lost has lost it.
- **Keep the broken file as a backup.** It is a second copy of a key, and nothing removes it.
- **Let `--role` through as the one repair.** It dropped every other setting, which is the finding.
- **Tighten the config's own mode too.** Its operator may have opened it to a group. The kit cannot tell that from a file
  an older kit made.
- **Redact the parser's message.** Redaction knows the keys the config names, and this is the config that does not parse.

## Consequences

- No command repairs a broken config: its operator edits the file, or moves it away and starts from the defaults.
- A config an older kit made on Linux or macOS is 0644 and stays so. `chmod 600` closes it, and the snapshot follows.

## Trigger to revisit

An operator who cannot edit the file where the kit runs, and needs a command that starts the config anew.

## Amendment, 2026-12-25 - the three files are read by one rule before anything is written, and keep their group

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25): findings 3, 6, 7, 9, 12, 17, 21 and 27.
The freeze (ADR-0117) is lifted for the refusals of item 1 by the owner's decision of 2026-12-24 that everything the review found is
fixed (`fetchproof-audit-rest-owner-decisions.md`).

Three files are read and written back whole: this config, the install record, and the settings file the edit hook is registered in.
Decision 1 covered one way in which that loses what was there.

1. **One rule for the three, `readMachineFile`.** Whoever writes one of them refuses it, `FILE_UNREADABLE`, where it cannot be read, where
   its bytes are not UTF-8 text, where it is a link into a folder that is not there, or where this account may not write it or its
   folder. A preview refuses the same, and `install-hooks` asks for each file it will write before it writes any. The refusal names the
   file, the reason and the step that ends it.
   - A file saved in a Windows code page was written back with each letter past ASCII lost, in the backup too. One saved as UTF-16 was
     said not to parse at line 1, column 1, where an editor shows sound JSON. Doctor and the readers name the encoding now.
   - A config that is a link into a dotfiles folder that was away was replaced by a file holding the one setting saved, and the snapshot
     with it: a strict builder that fails closed was a collector that fails open. A settings file so linked ended the install in Node's
     stack on Windows, after the commit gate was set.
   - A read-only file was met halfway: the role saved, `core.hooksPath` set, and the run over, where its preview had promised both gates.
   - A link to a file that is only not made yet, in a folder that is there, is written through as before.
2. **A save keeps the file's group.** Where this account may not give that group, the group's rights fall to what everyone has. The
   scratch is its writer's alone until it has them. A config of mode 0640 that its operator had given to another group was, after any
   save, readable by the account's own.
3. **Each backup beside the settings file is as closed as the file,** those an older kit made too, when an install next writes the file.
4. **The snapshot is best effort.** One that cannot be written stops no save.
5. **An uninstall that leaves nothing in a linked settings file writes `{}` through the link.** It had removed the link, and the file it
   names kept the hook. It asks for the file only where that holds a hook of the kit's, takes out what it can, and names the rest.

Consequences:

- A settings file that something else owns, read-only or a link into a store, stops `install-hooks` before it does anything. The refusal
  names `--git-only`, which installs the commit gate alone.
- What a config that is a link to nothing means to a reader is ADR-0234's, and does not change: no config on Linux and macOS. Only a
  save refuses it.

Rejected: **write the file back in the encoding it has.** Its bytes do not say which code page that is. **Write a new file in place of the
link.** It is the finding.
