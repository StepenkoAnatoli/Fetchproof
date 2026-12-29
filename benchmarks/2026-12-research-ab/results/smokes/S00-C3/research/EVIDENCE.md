# Evidence

| ID | Retrieved | Type | URL | Finding | Raw |
|---|---|---|---|---|---|
| E-01 | 2026-12-29 | P | https://nodejs.org/api/fs.html#fsreadfilesyncpath-options | The official Node.js v26 docs state: `encoding` defaults to `null`; Returns `<string> \| <Buffer>`. "If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer." To get UTF-8 text, pass `'utf8'` as the encoding option (e.g. `fs.readFileSync(path, 'utf8')` or `fs.readFileSync(path, { encoding: 'utf8' })`). | research/raw/2026-12-29-file-system-node-js-v26-15-1-documentati-nodejs-67689009.md |