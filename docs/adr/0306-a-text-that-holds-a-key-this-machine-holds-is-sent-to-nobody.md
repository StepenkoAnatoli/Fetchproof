# ADR-0306 — A text that holds a key this machine holds is sent to nobody, and written only with the value withheld

- **Date:** 2026-12-25 (amended the same day, below)
- **Status:** accepted
- **Area:** `lib/runtime.mjs` (`keyIn`), `lib/search-session.mjs` (`withheld`), `lib/research-run.mjs` (`heldKeyProblems`),
  `lib/requests.mjs`, `lib/decompose.mjs` (`resolveTopic`), `lib/dispatch.mjs` (`keyShapedInput`), `bin/decompose.mjs`,
  `bin/collect-remote.mjs`, `lib/mcp.mjs`
- **Extends:** ADR-0301 (`heldKeys`, the keys a package may not hold)
- **Prompted by:** Fable's review, 2026-12-24, F-62

The refusals are new. The freeze (ADR-0117) is lifted for them by the owner's instruction of 2026-11-06 to do every fix
the audits and the reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
decision of 2026-12-24 that everything this review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

## Context

The SerpAPI adapter refuses a query that holds its key: the engine would keep it as a search term. The run then gave the
same text to the provider beside it: the Firecrawl CLI, on a command line other programs can read, or the keyless search,
in an address. The failure log kept the text whole, and as the partner had answered, the run said nothing was wrong.

No other text was looked at. Tried through the commands, a key in a query, an address or the topic also reached the
terminal, `MAP.md`, `EVIDENCE.md`, `SOURCES.md`, the usage log and the ledger, all of them committed and one never edited.

## Decision

1. **A text that holds a key this machine holds is put to no provider.** The session decides it, before any is asked, for
   every key `heldKeys` reads: Firecrawl's, SerpAPI's and the GitHub tokens. The text is logged, recorded and handed back
   with the value withheld, `[SERPAPI_API_KEY withheld]`. It is a text to reword, and counts as no search (ADR-0304).
2. **A plan or a builder's request that holds one is refused whole**, in a dry run too, before anything is fetched or
   written. Each place is named, such as `queries[1]`, and never quoted. Its other problems quote what they find, so they
   wait until the key is out.
3. **So are phase 0's topic, typed or the plan's, and any input of a collector's run**, whose page shows it. A dispatch
   already refused text of a key's shape (ADR-0301); SerpAPI's key has none.
4. **The refusal names the key and says to revoke it** if the text was committed or shared.

Pinned in `test/search-session.test.mjs`, `test/collect.test.mjs`, `test/requests.test.mjs`, `test/dispatch.test.mjs`,
`test/mcp.test.mjs` and, through the commands with a stand-in CLI, `test/cli.test.mjs`.

## Rejected alternatives

- **The check in each adapter**, as SerpAPI's has it. The next adapter would have to remember it, and the log is nobody's.
- **Sending the text with the key cut out.** That is not the question that was written, and the plan would keep the key.
- **Refusing the one line and running the rest.** The run would end well with a key in a file the next commit carries.
- **Refusing any text shaped like a key.** A question about `sk-` keys is a question. A dispatch refuses it only because
  its run would end without a package.

## Consequences

- An address that carries such a key is not collected.
- A key this machine does not hold, one shorter than 16 characters (ADR-0301), and one written encoded or broken over two
  lines are sent as before.

## Trigger to revisit

A provider that has to be given a key in the text it is asked.

## Amendment, 2026-12-25 - new-project's topic too

`new-project --topic` wrote a topic that holds such a key into the plan, the contract and the map, which are committed. It
is refused before anything is written, in the words phase 0 has for it (`keyInTopic` in `lib/decompose.mjs`).
