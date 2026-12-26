# ADR-0305 — An install writes over and removes only what the kit wrote

- **Date:** 2026-12-25 (amended that day, below)
- **Status:** accepted
- **Area:** `lib/shipped.mjs`, `lib/shipped-files.json`, `lib/installer.mjs` (`deploy`, `deployedDrift`, `boundDrift`),
  `bin/install.mjs`, `lib/doctor.mjs`
- **Extends:** ADR-0111 (which folder a deploy mirrors into) and ADR-0146 (the skill set), both amended for it
- **Prompted by:** Fable's review, 2026-12-24, F-28, F-31, F-32 and F-39

The record, the flag and two refusals are new. The freeze (ADR-0117) is lifted for them by the owner's decision of
2026-12-24 to fix everything that review found.

## Context

An install writes into the kit's home, the personal skill folders and the skill folder of each bound project. Each had its
own answer to "is this file the kit's": three marker files for the home, a SKILL.md for a skill of the set, three hashes of
a SKILL.md for a bound copy. What fell between them was lost, and nothing said so:

- A skill of the set was mirrored by its SKILL.md. Files the operator had put beside it were removed, and references he had
  changed were written over (F-31).
- With `FETCHPROOF_HOME` naming a working tree of the kit, an install from another clone took back the edits there and
  removed the files not committed (F-32).
- A first install that stopped part-way was refused the second time (F-28).
- There was no way to do without the 24 skills, or to have them taken out (F-39).

## Decision

1. **One rule for every folder an install writes.** A file the kit did not write there, or that was changed since, is not
   removed and not written over. It is left and named. The preview says the same, by the same plan (`planTree`).
2. **In the kit's own home a changed file is kept, then replaced.** One old module among new ones can stop both gates, so an
   edit must not hold an update back. Each such file is copied to a dated folder beside the home, `fetchproof.bak-<date>`,
   and named. Without the copy it is not replaced.
3. **A file is the kit's by its bytes.** The install writes `.written-by-fetchproof.json` into the kit's home, and into each
   folder of skills beside them: each file it wrote, by the first 12 hex digits of its SHA-256, a CR LF read as LF. It holds
   nothing of the operator's, and is committed with a bound project's skills, so that any machine can tell. It is written
   before the files, with the old mark and the new, so a run that stops part-way leaves none unknown.
4. **A folder that an older kit wrote has no record.** There a file is the kit's if some version shipped before 2026-12-25
   held those bytes at that name (`lib/shipped-files.json`), if the kit deployed until now holds them, or if the install
   state has the hash of that SKILL.md. The list is frozen: later versions are told by the records.
5. **An older kit leaves a newer kit's copy, and says so.** Two machines that share a project may run different kits, and a
   hash does not say which of two versions came first. A skill's record holds `SKILLS_REVISION`, a number that rises with
   each change to a shipped skill; a test holds the digest of the skills, and goes red until it does.
6. **SKILL.md says whose a skill is.** A folder of the same name whose SKILL.md is not the kit's is left whole, as before.
   So is a skill of the set whose SKILL.md is gone; research-first gets its own back.
7. **Three refusals, each before anything is written.** A home that holds a file the kit did not write and is no deployment
   (ADR-0111): one that holds the kit's files alone is a part-way install, and goes on. A home that git tracks files in,
   where a file is neither as the kit wrote it nor committed. And a file, or a record, that cannot be read: whether it was
   changed is not known then. In a project bound earlier the last leaves out that project alone, and names it.
8. **`install.mjs --skill-set off`** takes the set out of the personal folders and the bound projects, and is remembered in
   the install state until `--skill-set on`. A skill of it that holds any other file is left whole and named. The default
   stays on; whether it should is the owner's to decide.

## Rejected alternatives

- **Refusing the whole install for one edited file of the kit's home.** One edit would block the updates that fix the gates.
- **Leaving an edited module in the home, among new ones.** The gates may then not load.
- **The hashes in the install state alone.** Another machine that shares the project has not got it, and would read each
  copy as edited at every second update.
- **A record inside each skill's folder.** Twenty-five more files in the diff of a bound project.
- **A list that grows with each release** in place of the records. It is bigger each time, and an older kit cannot know a
  newer one's files by it.
- **The kit's version, or a file's date, as the order.** Two commits of one version ship different skills, and git gives a
  file the date of the checkout.
- **Writing over an edited skill and keeping a copy beside it**, as in the home. The runtime would read other words than the
  ones the operator chose, and would load the copy as a skill.
- **A flag to write over what was changed.** Renaming or removing it does that.

## Consequences

- A file whose bytes some version of the kit held at that name is taken for the kit's, whoever put it there.
- A file that a full disk cut short is not as the kit wrote it: in the home it is kept and replaced, in a skill left and named.
- An older kit that does not know the record removes the one in the home as a file it does not ship. The next install goes by
  the list again.
- `doctor` counts as drift what an install would change, and no file that it would leave.

## Trigger to revisit

A file that nobody changed and an install leaves, or one that somebody changed and an install takes.

## Amendment, 2026-12-25 - what a link leads to is left, and a deployed kit vouches by its record alone

The phase-2 review of the install, 2026-12-25, findings 1, 8, 13, 20, 24 to 26, 33 and 36. The freeze is lifted for what is
new here by the owner's decision of 2026-12-24 to fix everything that review found.

1. **A skill that is a link is left and named** (finding 1). `--skill-set off` removed every file behind a skill folder
   linked to the checkout the skill is written in, work not committed among them, and said that skills had been taken out of
   the personal folder. Claude Code's documentation of skills names such links as supported ("Symlinked folders", read
   2026-12-25). An install writes and removes nothing now where a skill's folder is a link, and nothing of the set where the
   folder of skills is by its real path a kit's own `skills/`: a clone's, or the deployed kit's.
2. **A deployed kit vouches by its record alone** (finding 8), in place of decision 4's "if the kit deployed until now holds
   them". One change made both there and in a skill had the skill's written over by the next install, and one file put in both
   removed. A clone has no record, and its files are what the install writes.
3. **No file is the kit's by its name alone** (finding 13). This amends decision 7 of ADR-0012, by which an install deleted
   three old names whatever they held. No commit of the repository ever held a file at one of them.
4. **The revision in a skill's record is that of the kit which wrote the files** (finding 25). An older kit that wrote a
   removed skill again kept the newer kit's number, and each release between the two then left it.
5. **A skill's SKILL.md is written first, and a skill of which nothing could be written leaves no folder** (finding 33). By
   decision 6 what an install left there read as a skill somebody had turned off.
6. **On a disk that ignores letter case the spellings of a name are one file** (finding 20). A file whose name differed in
   that alone was removed and not written again, and the install ended in a stack.
7. **What is said is what was done.** `--skill-set off` names the skills that are gone, and says of a project it could not
   finish that only the same flag does (finding 24). An install names every project it writes into, one whose research-first
   it leaves too, in the preview as well (finding 36), and a record that is new there, to be committed (finding 26).

Rejected:

- **Leaving every skill below a personal folder that is itself a link.** A folder kept in a dotfiles repository would get no
  update again. What an install finds there is the kit's by its bytes, as anywhere.
- **Leaving research-first too in a kit's own folder of skills.** It is no file of that kit's there, and the runtime would
  lose it. The kit does not count it as one of its set, nor ship it from there.
- **Asking the deployed kit's plan which of its files were changed** (the reviewer's fix for finding 8). An install run from
  the deployed kit itself makes no such plan.
- **A later install that takes the set out wherever it finds it.** It would remove a skill the operator had put back by hand.

Consequence: a single skill that links to a folder of the operator's own, a dotfiles folder say, is no longer brought up to
date through the link. Each install names it.
