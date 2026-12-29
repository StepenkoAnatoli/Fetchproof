# Evidence

| ID | Retrieved | Type | URL | Finding | Raw |
|---|---|---|---|---|---|
| E-01 | 2026-12-29 | P | https://nodejs.org/api/fs.html#fsreadfilesyncpath-options | **`fs.readFileSync` returns `<Buffer>` by default (no encoding).** The docs state: `encoding <string> | <null> Default: null`; return type is `<string> | <Buffer>`; and explicitly: *"If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer."* To get UTF-8 text, pass `'utf8'` as the second argument or `{ encoding: 'utf8' }` as the options object. Added in v0.1.8. | research/raw/2026-12-29-file-system-node-js-v26-15-1-documentati-nodejs-67689009.md |
