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
