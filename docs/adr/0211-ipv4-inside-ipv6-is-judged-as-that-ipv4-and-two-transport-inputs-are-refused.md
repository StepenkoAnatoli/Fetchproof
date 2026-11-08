# ADR-0211 — IPv4 inside IPv6 is judged as that IPv4; the keyless child fetches only http and https; the Firecrawl CLI is given no value that begins with `-`

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/http-transport.mjs` (`isInternal`, with `ipv6Words` and
  `embeddedIPv4`; the fetch child's first URL), `fetchproof/lib/firecrawl.mjs` (`optionShaped`,
  asked by `scrape`, `search` and `map`)
- **Prompted by:** the independent audit of 2026-11-04, FP-070 (D-6), FP-045 (D-5) and FP-046
  (D-7), each reproduced on 2026-11-08 at `934a194`
- **Extends:** ADR-0110 (an internal destination is refused, and IPv4 written as IPv6 counts),
  ADR-0114 (the guarded lookup judges the address connected to), ADR-0118 (the browser guard
  judges by the same `isInternal`), ADR-0020 (an unsafe argument is refused, never re-quoted)
- **Freeze (ADR-0117):** security gaps, the first kind of change ADR-0117 admits. The first
  decision widens a judgment ADR-0110 already makes. The second and third are two new refusals
  where nothing legitimate went: every shipped caller filters `^https?://` before the keyless
  child, and a value that begins with `-` reached the Firecrawl CLI's option parser, not its
  positional. They are refusals all the same, so the freeze is lifted for these two items by the
  owner's instruction of 2026-11-06 to do every fix the audits found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No flag, configuration key or file format is added; unrelated work stays frozen.

## Context

Three inputs reached the transports unjudged.

- **IPv4 inside IPv6.** `isInternal` decoded IPv4 written as IPv6 only in its mapped form,
  `::ffff:a.b.c.d`. The other forms that carry an IPv4 address were judged as IPv6, against a
  list (`::/127`, `fc00::/7`, `fe80::/10`, `ff00::/8`) none of them is in, so `64:ff9b::7f00:1`
  (NAT64), `2002:7f00:1::1` (6to4) and `::7f00:1` (IPv4-compatible) were the public web. The audit
  saw a redirect to `[64:ff9b::7f00:1]` attempted under `allowInternalRedirects: false`, where
  `::ffff:127.0.0.1` was refused. It reaches this machine's network only where a translator or
  tunnel serves it - a NAT64 gateway, a 6to4 or IPv4-compatible tunnel on the collector - but
  where one does, the guard was open. Every reader of `isInternal` had the gap: the keyless
  redirect judgment and guarded lookup, the browser guard's `judge`, the browser transport's
  judgment of the final URL, and a builder request's `urlProblem`.
- **The keyless child's first URL.** The child judged only a redirect's scheme (`a redirect to a
  data: URL is not followed`). A job asking for `data:text/plain;base64,U0VDUkVUCg==` came back
  `ok: true`, HTTP 200, body `SECRET`; through `scrape`, a capture graded `full` that nobody
  fetched, stamped `http-keyless`. `file:` was refused only because undici does not implement it
  yet. No shipped caller sends such a job, but the child reads its job off a pipe.
- **The Firecrawl positional.** The URL or query is the argv's one positional, with no `--`
  before it, and `cmdSafeArg`'s denylist does not cover a leading `-` (it guards cmd.exe, to which
  a `-` is harmless; the shell-free route validates nothing). `scrape('--help')`, a query
  `-o out.json`, `--output=...` or `--api-url=...`, and a `- ` list item pasted into a
  dispatch's queries reached the CLI's option parser as options (the audit read this from the
  argv and from CLI 1.25.3's `--help`, which lists `--api-key`, `--api-url` and `--output`; the
  CLI was not run on such a value). URLs are filtered to `^https?://` upstream; queries are not,
  and a builder's request carries queries too.

## Decision

1. **IPv4 carried inside IPv6 is judged as that IPv4.** The address is read as its eight
   16-bit words (`ipv6Words`), so every spelling `net.isIP` accepts - compressed or not, any case,
   a dotted tail as `dns.lookup` may answer, a zone id - is read alike. The forms that carry an
   IPv4 address, and where (`embeddedIPv4`):
   - IPv4-mapped `::ffff:0:0/96` and IPv4-compatible `::/96` (RFC 4291, 2.5.5): the last 32 bits;
   - the NAT64 well-known prefix `64:ff9b::/96` (RFC 6052): the last 32 bits;
   - the local-use NAT64 prefix `64:ff9b:1::/48` (RFC 8215), read in its /96 form: the last 32
     bits;
   - 6to4's `2002::/16` (RFC 3056): bits 16-47.

   That IPv4 is judged by the IPv4 list, and the address is still judged by the IPv6 list, so
   `::` and `::1` stay internal however they are read. A public IPv4 inside one of these forms is
   public. The low 32 bits of any other prefix are not read as an IPv4 address.
2. **The keyless child fetches only an http or https first URL.** Any other scheme is refused
   before any lookup or fetch, as `a data: URL is not fetched - the keyless transport fetches only
   http and https pages`, recorded against the URL asked for: the redirects' rule, worded as their
   refusal is.
3. **The Firecrawl adapter gives the CLI no URL or query that begins with `-`.** `scrape`, `map`
   and `search` refuse one before anything is spawned, in the shape each returns on failure, with
   the remedy: a page's URL begins with `http://` or `https://`; a query begins with a word (a
   `- ` list marker dropped), and a `-` after the first word is part of it. Only the first
   character is judged.

## Rejected alternatives

- **Refuse the transition prefixes whole** (IPv6 rules for `64:ff9b::/96`, `64:ff9b:1::/48`,
  `2002::/16`), as some address filters do. On an IPv6-only network DNS64 answers every IPv4-only
  site with an address in the NAT64 prefix, so the guarded lookup would refuse them all and the
  keyless route would stop working there. BlockList's own cross-family rule decodes only
  `::ffff:`, and a `::ffff:0:0/96` rule made every IPv4 address internal (the reason the mapped
  form was decoded by hand in the first place).
- **Read the local-use prefix at every RFC 6052 layout** (/48, /56, /64 and /96 put the IPv4
  address in different bits, and only the network knows which it uses). Refusing when any reading
  is internal refuses every address of a translator with a shorter layout, whose /96 reading is
  its zero suffix, 0.0.0.0; refusing only when every reading is internal lets such a translator's
  internal address through whenever its /96 reading is public. The /96 reading is the one the
  well-known prefix uses, and it decides alone.
- **Leave the local-use prefix out.** RFC 6052 (3.1) forbids a non-global IPv4 address only
  behind the well-known prefix, so a network-specific prefix is the one a translator may
  legitimately use to reach private IPv4 space: the likelier way into an internal network.
- **Judge Teredo (`2001::/32`) and ISATAP interface identifiers too.** Neither was in the audit's
  list. Teredo carries a server's IPv4 address and a client's, inverted; ISATAP's interface
  identifier `0:5efe:a.b.c.d` can follow any /64 prefix, so matching it would misread an ordinary
  address that happens to hold those words. Left out, with the trigger below.
- **Check the first URL's scheme in the parent before spawning, instead of or as well as in the
  child.** The child is the one process that fetches, it reads its job off a pipe, and `scrape`,
  `search` and `map` all reach it; a second copy of the rule is a second place for it to drift.
- **Put `--` before the Firecrawl positional.** It would let a query that begins with `-` through
  as a query. But whether CLI 1.25.3 honours a terminator was not checked - it needs the vendor CLI
  run, and nothing here ran it - and if it does not, the `--` itself reaches the CLI as a value or
  an error. A refusal is safe whatever the parser does.
- **Rewrite the value** (a leading space, a stripped `- ` list marker). Rewriting an argument is
  how injection bugs come back (ADR-0020), and the query recorded in `cmd` and the ledger would not
  be the query written.

## Consequences

- `64:ff9b::7f00:1`, `2002:7f00:1::1` and `::7f00:1` are internal on every route that asks
  `isInternal`; a DNS64 answer for a public site (`64:ff9b::5db8:d822`) and a 6to4 address of a
  public host are not. Every IPv4-compatible address is judged as its IPv4: `::808:808` is public,
  and `::2` is now internal (0.0.0.2), where of `::/96` only `::` and `::1` were.
- A translator using a /48, /56 or /64 layout inside `64:ff9b:1::/48` has its addresses judged by
  their last 32 bits, which in those layouts hold the zero suffix or only part of the IPv4
  address: at /48 and /56 every address reads 0.0.0.0 and is refused on the keyless and browser
  routes; at /64 an address is judged by the wrong bits, either way. No network this kit is known
  to run on uses one.
- A `data:`, `file:`, `ftp:` or `blob:` job is refused by the keyless child in the kit's words,
  where it was fetched or refused in undici's.
- A Firecrawl search whose query begins with `-` - a list item pasted into a dispatch, a leading
  exclusion - fails with the remedy, where it reached the CLI's option parser. The keyless,
  SerpAPI and SearXNG routes take such a query as before: they send it as a parameter, not an
  argument.

## Trigger to revisit

- A collector is refused on a network whose local-use NAT64 uses a layout other than /96, or a
  report shows such a network reaching an internal address: read that layout, with the case in
  hand (a configurable prefix length would be a new configuration key under ADR-0117).
- A report of Teredo, ISATAP or another embedding (the obsolete IPv4-translated `::ffff:0:0:0/96`)
  reaching an internal address: decode it the same way.
- The Firecrawl CLI's handling of `--` is checked (the audit's open question 17): if it honours
  the terminator, put `--` before the positional and let a query that begins with `-` through.
