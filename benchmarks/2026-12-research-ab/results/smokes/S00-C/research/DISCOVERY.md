# DISCOVERY.md

## Build intent
Determine the documented return type of `fs.readFileSync` when called without an encoding option, and document how to request UTF-8 text output, so a small Node.js utility can be written correctly.

## Unknowns

### U-01 — `fs.readFileSync` return type and encoding option
- **Map rows:** M1, M2, M3, M4
- **Question:** What does the Node.js docs say the return type is when no encoding is given, and how does a caller request a UTF-8 string?
- **Source:** Node.js official fs documentation
- **Finding:** The docs state `encoding` defaults to `null`. When no encoding is given the function returns a `<Buffer>`. When `encoding` is specified it returns a `<string>`. To get UTF-8 text, pass `{ encoding: 'utf8' }` (or the shorthand string `'utf8'`) as the options argument.
