## Evidence

### Source
URL: https://nodejs.org/api/fs.html#fsreadfilesyncpath-options
Section: `fs.readFileSync(path[, options])`

#### Passage 1 — Return type declaration
> Returns: `<string>` | `<Buffer>`

#### Passage 2 — Encoding default
> `encoding` `<string>` | `<null>` **Default:** `null`

#### Passage 3 — Conditional return type
> If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer.

All three passages are from the Node.js v26.15.1 File System documentation, section `fs.readFileSync(path[, options])`, retrieved from https://nodejs.org/api/fs.html#fsreadfilesyncpath-options.

| ID | Retrieved | Type | URL | Finding | Raw |
|---|---|---|---|---|---|
| E-01 | 2026-12-29 | P | https://nodejs.org/api/fs.html#fsreadfilesyncpath-options | Version: v14.0.0, Changes: Exposed as require('fs/promises'). | research/raw/2026-12-29-file-system-node-js-v26-15-1-documentati-nodejs-67689009.md |
