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

## Amendment, 2026-11-09 - the browser route's first URL

Found while fixing the independent audit of 2026-11-04, FP-045 and FP-046: the browser route takes
the inputs decisions 2 and 3 refuse in the same shape - the URL asked for is the last word of
Chromium's command line, after `--dump-dom`, with no `--` before it (`browserArgs`) - and only the
first was open. Checked at `86ffe70` by driving the guard child with a stand-in browser that
records its argv; no browser was launched.

1. **The guard child launches the browser only for an http or https URL** (decision 2, on the
   browser route). The child judged the URL asked for only by its host, so a `file:`, `data:`,
   `chrome:`, `view-source:`, `javascript:`, `about:`, `blob:` or `ws:` URL reached the browser's
   command line under every policy - the default, the operator's opt-out, an explicit refusal -
   the first and the last after looking its host up (an empty one, for most); through `scrape`
   the stand-in's page came back `ok: true`, a capture graded `partial`. A browser loads `file:`, `data:` and
   `chrome:` URLs itself, not through its proxy, so the guard would not have seen what a real
   Chromium made of them; that was not run here. Every shipped caller holds its URLs to http or
   https first (a plan's URL check, `isWebUrl` for a vendor's result, a dispatch's and a builder
   request's URL checks). The guard child - the one process that launches the browser, and it
   reads its job off a pipe - now refuses any other scheme before anything else, before the
   policy's lookup, before the guard listens and before any launch, as `a file: URL is not
   rendered - the browser transport renders only http and https pages`: decision 2's rule and
   words, for this route. It answers the code `ESCHEME`, which the transport reports as the
   refusal it is, in the child's words, as it reports `EINTERNAL` (ADR-0155).
2. **A value that begins with `-` never reached the browser** (decision 3's input; this half did
   not hold). The guard child parses the URL asked for before it launches anything - for the
   policy, and in `renderThroughGuard` for the exemption of the host and port asked for - and no
   value whose first character is `-` parses: the URL parser strips only leading control
   characters and spaces, and a scheme begins with a letter (1,368 values tried, each a `-` after
   up to two leading control characters or spaces, Unicode spaces among them; none parsed). So `--remote-debugging-port=9222`, a leading space or not, was refused
   before any launch, as `Invalid URL`, which the transport reports as "the browser could not
   start: Invalid URL". It still is, by decision 1's parse, which now comes first. No `-` check is
   added: a URL that passes decision 1 begins, after any leading control characters or spaces,
   with its scheme's first letter.

Rejected alternatives:
- **Check the scheme in the transport's `scrape`, before the guard child is spawned.** It saves a
  process start, for a URL no shipped caller sends; but the guard child launches the browser and
  reads its job off a pipe - decision 2's reason for the keyless child - and a second copy of the
  rule is a second place for it to drift.
- **Check it in `renderThroughGuard`, the function that spawns the browser.** The child resolves
  the URL asked for before it calls that function (the policy of ADR-0110 and ADR-0155), so a
  `chrome:` URL's host would be looked up before the refusal.
- **Put `--` before the URL in `browserArgs`.** Whether Chromium's command line honours a
  terminator was not checked here, and after decision 1 no value that begins with `-` reaches the
  command line to need one.
- **Report the refusal as "the browser could not start", as the child's other errors are.**
  Nothing failed to start: it is a refusal before launch, which the transport already reports in
  the child's words for `EINTERNAL`.

Freeze: a new refusal on the browser route, where nothing legitimate went; lifted for this item as
for decisions 2 and 3, by the owner's instruction of 2026-11-06 and the decisions of 2026-11-08
(D4). No flag, configuration key or file format is added.

Trigger to revisit: an operator who needs a page another scheme serves - a local `file:` page -
rendered and kept. Reopen with the case in hand: rendering one is a new capability under
ADR-0117, and the guard sees nothing such a page loads from disk.

## Amendment, 2026-12-25 - the shim's line is written as Node writes one for a shell

Fable's review, 2026-12-24, F-65. On Windows an npm install of the CLI is a `.cmd` file, run through cmd.exe with every
argument held to a character set (C1). The file's own path was not held to anything. A folder with a space, the default for a
user named "Ann Lee", failed as "not recognized as an internal or external command", and one with `&` or `^` was cut there.

ADR-0020, which is archived and stays as it was written, holds the arguments. This adds what holds of the line:

1. **The line is written whole** (`shimLine`): each part that needs it in quotes, one more pair round all of it, passed
   verbatim after `/d /s /v:off /c`. So does Node build one for `shell: true`. `/v:off` keeps `!` a character where the machine
   turned delayed expansion on. A folder with spaces, parentheses, commas, `=`, `!` or letters past ASCII runs.
2. **A folder cmd.exe would read otherwise is refused by its name**: one with `&` or `^`, which npm's own shim cannot run in, or
   with a name between two `%`. The refusal says where to install, or to use `--transport http-keyless`.
3. **The rule for the arguments stands as it is.** Every one it lets through arrives unchanged, in a plain folder and in one
   with a space.

Tried with the shim npm writes, in 29 folders. Rejected: **running the script the shim names with node.** The kit would have
to read npm's file and choose its interpreter. **Escaping `&` and `^`.** The line would pass, and the shim's own lines would not.
The refusal in point 2 is new: the freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24
(`fetchproof-audit-rest-owner-decisions.md`).

## Amendment, 2026-12-26 - site-local IPv6 is internal

`isInternal` took `fec0::/10` for the public web. The range is deprecated and given to nobody else, and a network that has it may
go on using it (RFC 3879, section 4); QEMU's own network gives it to a virtual machine, where `fec0::2` is the host. So a found
page or a redirect to `http://[fec0::2]/` was let through where one to `http://10.0.2.2/` is refused (the phase-2 review of the
collection, 2026-12-26, F8). It is on the list now: a security gap, as in this record's decision 1.
