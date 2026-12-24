# ADR-0299 — A page a search found is fetched as a page of the web, never from this machine's network

- **Date:** 2026-12-24
- **Status:** accepted
- **Area:** `lib/research-run.mjs` (`foundPageRule`), `lib/decompose.mjs`, `lib/http-transport.mjs`
  (`internalBySpelling`, `internalAnswer`, `internalTarget`, `guardedLookup`), `lib/browser-guard.mjs` (`judge`),
  `lib/browser-transport.mjs`, `lib/requests.mjs` (`urlProblem`), `lib/auto-collect.mjs` (`runOutcome`)
- **Amends:** ADR-0110 (a search result is no longer the operator's statement), ADR-0155 (its decision 4: the trigger it
  names has fired) and ADR-0129 (an entry of the plan a run prints)
- **Prompted by:** Fable's review, 2026-12-24, F-2

A page is refused that was fetched, and a plan entry has a new key. The freeze (ADR-0117) is lifted for both by the
owner's instruction of 2026-11-06 to do every fix the audits and the reviews found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08 (D4) and
2026-12-24 (Q5: a page a search found is not fetched from a private address unless
`FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1`), both in `fetchproof-audit-rest-owner-decisions.md`.

## Context

The free routes fetch from this machine. An address of its network that is asked for counts as the operator's own
statement and is fetched (ADR-0110), and a search's results were asked for as the plan's pages are. A result that was
`http://127.0.0.1:9200/` was fetched, and what it served became a capture and an evidence row, committed with the
corpus. Whoever can place a result chose the address.

What stood in the way did not hold:

- `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=0`, which auto-collect sets for a builder's request, judges a name and not an
  address written out (ADR-0155, decision 3).
- A request's `prefer` list lets a result skip the two-word test.
- The plan a stopped run prints (ADR-0129) held a found page like any other, and the next run took it for the
  operator's.

## Decision

1. **There are two kinds of page.** One the plan's or a request's `urls` name is the operator's, and is fetched as
   before. One a search found is held to a public page's rule, in `research.mjs` and in `decompose.mjs`. A page that is
   both is the operator's.
2. **A found page inside this machine's network by its spelling is passed over**, on every route, since a run can move
   to a free one. It is no failed page: the search's next result takes its place, it costs nothing, and it is not left
   for a later run. The log and the run's results name it with the variable that lifts the rule, and the usage row lists
   it with its search. A request whose search found nothing else is failed and names it. The spelling is judged by one function,
   `internalBySpelling`, which also judges a request's URLs, a redirect and where a render ended.
3. **Any other found page is fetched with `allowInternalRedirects: false`** (ADR-0155). Its name is judged by what it
   resolves to before the fetch, at each redirect and as it connects. One that resolves inside is a failed page, and is
   charged as one.
4. **A found page's name may resolve to an address a proxy tool made up.** A tool that keeps name resolution to itself
   answers each name with an address of its own, and a connection there goes to the tool. mihomo, sing-box, Xray and
   v2ray make them from 198.18.0.0/15, and v2ray from fc00::/18 beside it. The kit's list calls both internal, so
   decision 3 alone would have refused every found page on such a machine. 198.18.0.0/15 is set aside for tests of
   network devices (RFC 2544). RFC 4193 leaves fc00::/8 undefined, so no assigned network is there; fd00::/8, where
   real ones are, stays refused. Every address of the name must be public or in the two ranges, and the check as the
   fetch connects (ADR-0114) judges by the same function, so a second answer cannot move it inside. An address written
   out is never let through.
5. **`FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1` lifts all of this.** Under `0`, decision 4 does not hold: nothing that `0`
   refused before is let through.
6. **A page left says where it came from.** The printed plan marks a found page `"from": "search"`, and the run that
   takes it up holds it to decisions 2 to 4. A kit from before this decision ignores the key and fetches the page as the
   operator's, as it did.

Pinned in `test/collect.test.mjs`, `test/redirect-guard.test.mjs`, `test/browser-guard.test.mjs`,
`test/decompose.test.mjs` and `test/requests.test.mjs`.

## Known, and not covered

- **Two tools make addresses in a range that stays refused**, and a found page is refused there by a line that names the
  variable. Proxifier for Windows answers 127.8.*.* where it resolves names through its proxy: all of 127.0.0.0/8 is this
  machine, so a name anyone points at it would reach what listens here. mihomo's optional IPv6 pool lies in fd00::/8 where
  it is set as its documentation shows it, and so do real networks.
- **A resolver may answer a public name with an address of this network**: split DNS for a company's own site, a filter, a
  gateway that stands in for a site. Such a found page is refused, by the same line: nothing here tells it from an
  intranet page.
- **The map `decompose.mjs` writes** still lists such a result among its candidates, for a person to read. A page that
  person writes in the plan is theirs.
- **The GitHub collector's lines for a new dispatch** hold URLs alone, and the operator sends them again as their own.

## Rejected alternatives

- **Ask for the opt-in for the plan's pages too.** Intranet research names its pages and needed no switch (ADR-0110).
- **Resolve each found name at selection.** The transport resolves it before the fetch and as it connects. A third
  answer settles nothing, and behind a proxy the name is not resolved here.
- **Let a name through where one of its addresses is made up.** A name server can add one beside an internal answer.
- **Let the two ranges through under `0`.** `0` is an explicit refusal, and refused them.
- **Leave a page passed over for a later run.** That run can only pass it over again.
- **Leave found pages out of the printed plan.** The search that found them was paid for.

## Trigger to revisit

A proxy tool that makes its addresses in another range, whose users lose found pages by it. Or an assignment in
fc00::/8.
