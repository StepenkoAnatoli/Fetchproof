# MAP - topic decomposition

## Topic

Node.js fs.globSync API compatibility across 22.12.0, 22.14.0, 22.17.0 for cwd file-URL, array exclude, withFileTypes

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Node.js docs are open; no auth needed | DISMISSED | Public open-source docs, no auth wall |
| D-2 | Auth and credentials | No credentials needed for Node.js docs | DISMISSED | Public open-source docs |
| D-3 | Rate limits and quotas | No rate limits on reading Node.js docs | DISMISSED | Not applicable to static docs |
| D-4 | ToS, licensing, legality | Node.js docs are MIT/CC licensed, open use | DISMISSED | Not a blocker for engineering decision |
| D-5 | Data schema and its stability | The exact fs.globSync option signatures per version determine migration plan | COVERED | U-1, U-2, U-3, U-4 |
| D-6 | Freshness and staleness | Node.js 22.x is current LTS; docs are authoritative | COVERED | U-1, U-2 |
| D-7 | Cost at expected volume | No cost; open-source runtime | DISMISSED | Not applicable |
| D-8 | Runtime and platform limits | Experimental vs stable API status per version is the core question | COVERED | U-1, U-2, U-3, U-4, U-5 |
| D-9 | Output obtainability | fs.globSync exists in Node 22; question is which options are supported per patch | COVERED | U-1, U-2, U-3, U-4 |
| D-10 | fs.globSync introduction version and experimental status | Determines if any of the three targets lack the API entirely | COVERED | U-1, U-2 |
| D-11 | cwd option: string vs URL object support per version | file: URL object as cwd may not be accepted in older patch | COVERED | U-1, U-3 |
| D-12 | exclude option: string vs array support per version | Array of patterns for exclude may have been added later | COVERED | U-1, U-3 |
| D-13 | withFileTypes option and Dirent result type | Return type changes from string[] to Dirent[]; need exact version | COVERED | U-1, U-4 |
| D-14 | Changelog entries for 22.12.0, 22.14.0, 22.17.0 | Pinpoints which patch introduced each option change | COVERED | U-2, U-5 |
| D-15 | Stable API graduation date | Determines which targets can ship without experimental flag | COVERED | U-1, U-2, U-5 |
