# DISCOVERY

## Build intent

Determine the documented return type of `fs.readFileSync` when called without an encoding argument, and document how to request UTF-8 text output, for use in a small Node.js utility.

## Unknowns

| U-ID | Unknown | Maps to | Resolved by |
|---|---|---|---|
| U-1 | What does the Node.js docs say is the return type of fs.readFileSync without encoding, and how do you get a UTF-8 string? | D-10, D-11 | https://nodejs.org/api/fs.html#fsreadfilesyncpath-options |

## Findings

- `encoding` option defaults to `null` (documented: `encoding <string> | <null> Default: null`)
- Returns `<Buffer>` when no encoding is specified: *"If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer."*
- Returns `<string>` when encoding is specified
- UTF-8 text: pass `'utf8'` as second argument or `{ encoding: 'utf8' }` as options object
- Official return type signature: `Returns: <string> | <Buffer>`
