# EVIDENCE.md

## E-01 — `fs.readFileSync` signature, return type, and encoding default
- **Source:** https://nodejs.org/api/fs.html#fsreadfilesyncpath-options  
  Section: `fs.readFileSync(path[, options])` — Added in v0.1.8
- **Quoted passage:**
  > - `encoding` `<string>` | `<null>` **Default:** `null`
  > - Returns: `<string>` | `<Buffer>`
  > 
  > Returns the contents of the `path`.
  > 
  > If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer.
- **Supports:** U-01 / M1, M2, M3, M4
