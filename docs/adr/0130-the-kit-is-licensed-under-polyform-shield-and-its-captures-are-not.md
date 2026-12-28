# ADR-0130: The kit is licensed under PolyForm Shield 1.0.0; its captured pages are not

Date: 2026-10-02 (amended 2026-12-25, 2026-12-27 and 2026-12-28, below)
Status: accepted
Evidence: `docs/decisions/2026-10-02-licence-and-captured-pages/` (U-01..U-07)

## Context

LICENSE said all rights reserved and no licence granted, while the README's first
instruction was to clone the kit and install it machine-wide, and the whole design is
agents running it. An outside review (2026-10-02) named the contradiction and asked a
second question: a kit whose thesis is checking what licences permit republishes some 270
cached third-party pages under `research/raw/` directories.

The decision project established, from the owners of the facts: GitHub's terms grant a
visitor of a public repository viewing and forking and nothing else, and with no licence
the default is exclusive copyright (U-01); MIT and Apache-2.0 permit resale, Apache-2.0
with a patent grant (U-02); PolyForm Shield permits every purpose except a competing
product, PolyForm Noncommercial only noncommercial use, Business Source only until a change
date with a licensor-written grant, Elastic 2.0 everything but a managed service (U-03);
GitHub Docs, the npm docs and Google developer docs are CC BY 4.0, nodejs.org MIT,
Wikipedia CC BY-SA 4.0, arXiv per paper (U-04); fair use is a four-factor defence decided
case by case and the 2024 whole-copy archiving precedent went against the archive (U-05);
the Internet Archive and Common Crawl distribute whole pages while granting nothing over
them and placing the duty on the user (U-06); GitHub detects one licence from a plain
LICENSE file and REUSE marks paths individually (U-07).

## Decision

- **The code, tests and documentation are licensed under the PolyForm Shield License
  1.0.0**, the licence text in `LICENSE` with the required notice line. Anyone, person or
  agent, may install, run, modify and distribute the kit for any purpose, commercial use
  included, except providing a product that competes with it. The owner chose it over
  Apache-2.0 on 2026-10-02 because "use it, do not resell it as a competitor" is the
  stated wish, and accepted its cost: it is not an OSI-approved open-source licence.
- **The captured pages are excluded from that grant.** `NOTICE` says what they are, that
  copyright stays with their owners, that no licence is granted over them by this
  repository, which hosts' own licences permit redistribution with attribution, and that
  no fair-use claim is made. `REUSE.toml` marks every `research/raw/` path with
  `LicenseRef-Captured-Page`, whose text is in `LICENSES/`. `LICENSE` keeps a short
  preamble pointing there, because a reader of LICENSE alone must not conclude the
  captures are Shield-licensed.
- Nothing under `docs/decisions/` is removed or rewritten; the corpora stay as evidence.

## Rejected

- **Apache-2.0** (U-02): maximal adoption and a patent grant, but it permits resale, which
  the owner does not want. It remains the alternative if that wish changes; the switch is
  one ADR and one file.
- **MIT**: as Apache-2.0 without the patent grant.
- **PolyForm Noncommercial** (U-03): an agent researching a company's project is
  commercial use; the kit would be unusable for its purpose.
- **Business Source 1.1 and Elastic 2.0** (U-03): machinery for a product company - a
  change date, a licensor-written use grant, a managed-service restriction - none of
  which is the restriction wanted.
- **Keeping all rights reserved and deleting the install instructions**: contradicts what
  the kit is for.
- **Removing the captures from the repository, or claiming fair use for them** (U-05,
  U-06): the captures are the evidence; the archives' practice - distribute for research,
  grant nothing, say so - is what this repository can honestly do.
- **A licence notice in every capture's front matter**: a format change under the freeze
  (ADR-0117), and REUSE.toml says the same thing once for every path.

## Amendment, 2026-12-25 - every copy carries its licence, and two skills name whom they follow

Fable's review, 2026-12-24, F-38 and F-78. The licence texts stood at the repository's root alone. `install.mjs` copies
`fetchproof/`, `--into` writes the skills into a project that is then committed and pushed, and `new-project.mjs` writes the kit's
words into one, and none of these copies named a licence. PolyForm Shield asks whoever passes on a copy to give its terms or their
URL, and the required notice; the Apache License 2.0 asks for a copy of itself. And two of the received skills, `brainstorming` and
`improve-codebase-architecture`, follow MIT-licensed skills of the same name by other authors, which nothing here said.

- `fetchproof/LICENSE` is the root's file, byte for byte.
- The kit's own skills, its notes beside two received ones, and the scaffold's `AGENTS.md` end with the licence's URL and the
  required notice.
- The folder of each received skill holds `LICENSE.txt`: whose it is, and the Apache text; for those two, also the notice and the
  licence of the skill they follow.
- `NOTICE`, `REUSE.toml` and `LICENSES/MIT.txt` credit the two authors. Only what a public page confirms is credited: the texts were
  compared on 2026-12-25 with obra/superpowers v6.3.0 and mattpocock/skills at 04fee67, and the licence texts are copies of those
  repositories' own.

A test holds the licence of each copy and the two credits in `NOTICE`.

Rejected: a `license` key in each skill's front matter, which changes every received file and carries no notice; a copy of `NOTICE`
in the deployed kit, most of which is about captured pages, and those are not deployed.

## Amendment, 2026-12-27 - the fixtures that hold captured text are excluded by name, in the deployed kit too

The phase-2 review of the pages, the skills and the tests (2026-12-27), finding 6. The last words above are not so. An install copies the
kit's tests, and seven of their fixtures are answers of Firecrawl and SerpAPI as they came: two hold a whole page of docs.firecrawl.dev,
whose repository names no licence, one a page of Google results, and four the passages that a search brought. `LICENSE` claimed the
tests, and it, `NOTICE` and `REUSE.toml` excepted `research/raw/` alone.

- `LICENSE`, `NOTICE` and `REUSE.toml` name those fixtures beside `research/raw/`, and no licence is granted over them either.
- `NOTICE` is still not deployed. `LICENSE`, which is, names the files itself and gives the address of `NOTICE`.
- A test holds that every recorded answer among the fixtures is named in the three.

Rejected: cutting the fixtures to the lines the tests read. The adapters are then tested on a text that no vendor sent.

## Amendment, 2026-12-28 - a project made with the kit may drop the two licence lines, and NOTICE says who wrote the skills

The owner's decisions of 2026-12-28. The amendment of 2026-12-25 put the licence's address and the required notice at the end of the
scaffold's `AGENTS.md`. The licence asks whoever passes on a copy to keep that notice, so whoever made a project with the kit had to
carry it in a project of their own.

- `LICENSE`, its copy in `fetchproof/` and `LICENSE.md` give one more permission, above the licence's text, which stays as PolyForm wrote
  it: whoever has such a project may remove the statement and the notice from the files that ordinary use of the kit wrote, and pass them
  on without. Nothing else changes. The kit itself, the skills it installs and the pages of others are not covered.
- The line in `AGENTS.md` says so where it stands, and so does the README.
- `NOTICE` names the eight received skills that Anatoli Stepenko wrote, with later improvements assisted by Claude. This rests on the
  owner's word. The two that follow another author's skill are credited as before.

A lawyer has not read the wording.

Rejected: a sentence in `NOTICE` alone, which no install copies and which grants nothing; and leaving the two lines out of the scaffold,
since the words are the kit's and a reader should learn under what terms they stand.
