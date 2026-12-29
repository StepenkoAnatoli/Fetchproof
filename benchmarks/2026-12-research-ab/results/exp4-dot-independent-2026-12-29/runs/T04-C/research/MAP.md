# MAP - topic decomposition

## Topic

We'll redistribute a modified Apache-2.0 library in source and binary form; upstream ships a NOTICE file. What exactly must we do, and can we use the project's trademarks in marketing?

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Public license text; no product access workflow requested. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No user/application credential design. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No ongoing product API or automation cadence. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | COVERED | U-1, U-2, U-3, U-4 |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No data schema or integration. |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-4 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | Legal compliance question, not a cost model. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | DISMISSED | No deployment runtime; source and binary obligations addressed in D-10. |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-1, U-2, U-3, U-4 |
| D-10 | Distribution requirements | Source and binaries must meet license conditions | COVERED | U-1, U-2 |
| D-11 | NOTICE | Upstream attribution and permissible notice placement | COVERED | U-2 |
| D-12 | Trademarks | Marketing rights distinct from copyright license | COVERED | U-3, U-4 |

## Coverage notes (per dimension)

- D-1: DISMISSED | Public license text; no product access workflow requested.
- D-2: DISMISSED | No user/application credential design.
- D-3: DISMISSED | No ongoing product API or automation cadence.
- D-4: COVERED | U-1, U-2, U-3, U-4
- D-5: DISMISSED | No data schema or integration.
- D-6: COVERED | U-4
- D-7: DISMISSED | Legal compliance question, not a cost model.
- D-8: DISMISSED | No deployment runtime; source and binary obligations addressed in D-10.
- D-9: COVERED | U-1, U-2, U-3, U-4
- D-10: U-1 and U-2.
- D-11: U-2.
- D-12: U-3 and U-4.


## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `doc.cranotify.eu` (4)
- `colcomm.com` (3)
- `os.mbed.com` (2)
- `goldstandard.org` (2)
- `partnermarketinghub.withgoogle.com` (2)
- `antonvynohradov.github.io` (1)

Candidate pages:

- [License - Baton-C](https://antonvynohradov.github.io/Baton-C/LICENSE)
- [open-ocpp-tck/VENDOR.md at main · juherr/open-ocpp-tck](https://github.com/juherr/open-ocpp-tck/blob/main/VENDOR.md)
- [Trademark Usage & Guidelines – LF Decentralized Trust](https://lfdecentralizedtrust.org/trademarks-guidelines)
- [Apache License 2.0 Explained: Permissions, Conditions, and Commercial Use](https://safeguard.sh/resources/blog/apache-license-2-0-explained)
- [Assembling LICENSE and NOTICE files](https://apache.org/dev/licensing-howto.html)
- [Trademark Guidelines](https://ulissesproject.org/trademark-guidelines.html)
- [Apache 2.0 Redistribution: What Must Ship With Your Software? - CourtGlance](https://courtglance.com/apache-2-0-redistribution-requirements)
- [Verification of Initial Supply to Upstream and Downstream Facilities](https://colcomm.com/documents/forecasting_procedures/section_10.aspx)
- [sites/TRADEMARK.md at master · decentraland/sites](https://github.com/decentraland/sites/blob/master/TRADEMARK.md)
- [omnisim/NOTICE at main · omnilink-tech/omnisim](https://github.com/omnilink-tech/omnisim/blob/main/NOTICE)
- [ADR-043: Fork Source Attribution Notice](https://azure.github.io/osdu-spi/adr/043-fork-source-attribution-notice)
- [opensearch-project-website/trademark-brand-policy.markdown at main · infinohq/opensearch-project-website](https://github.com/infinohq/opensearch-project-website/blob/main/trademark-brand-policy.markdown)
- [License - Contributing | Mbed OS 6 Documentation](https://os.mbed.com/docs/mbed-os/latest/contributing/license.html)
- [Ship the licence texts and notices of · Agent Wranglers](https://agentwranglers.se/playbook/open-source/using-open-source/dependency-notices)
- [BackProject's Third-Party Trademark Usage Guidelines](http://backproject.com/backprojects-third-party-trademark-usage-guidelines)
- [The Apache License 2.0 explained in plain words](https://apachetoday.com/projects/apache-license)
- [Stakeholder Responsibilities - COLC](https://colcomm.com/documents/forecasting_procedures/section_04.aspx)
- [Trademarks | Oracle](https://oracle.com/legal/trademarks)
- [Re: Interpretation of Section 4.b in binary redistribution](https://lists.apache.org/thread/ktmq1m53k7of9bt4bcz5oqy66q38vp57)
- [User notice and upstream chain · CRAnotify documentation](https://doc.cranotify.eu/flusso/obblighi-collegati)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

