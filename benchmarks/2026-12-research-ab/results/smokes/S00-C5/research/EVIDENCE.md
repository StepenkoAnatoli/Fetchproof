# EVIDENCE.md

## Source 1
**URL:** https://nodejs.org/api/fs.html#fsreadfilesyncpath-options
**Retrieved:** 2026-12-29
**Section:** `fs.readFileSync(path[, options])`

### Passage A — Return type and encoding default
> - `encoding` `<string>` | `<null>` **Default:** `null`
> - Returns: `<string>` | `<Buffer>`
> "If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer."

### Passage B — Encoding as string shorthand (from fs.readFile docs, applies equally to sync)
> "then it specifies the encoding: `readFile('/etc/passwd', 'utf8', callback);`"

### Passage C — Added in
> Added in: v0.1.8

All passages extracted from raw/2026-12-29-file-system-node-js-v26-15-1-documentati-nodejs-67689009.md, offset ~331279.
