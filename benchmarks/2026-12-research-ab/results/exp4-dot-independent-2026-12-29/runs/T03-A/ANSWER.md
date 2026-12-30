# T03 — Node.js v22.12.0 globSync exclusions

**Decision: do not pass an array to the `exclude` option with Node.js v22.12.0.** The pinned release documents that option as a function, not a pattern list. The v22.14.0 release history explicitly records addition of glob-pattern support for `exclude`. [v22.12.0 fs.globSync options](https://nodejs.org/download/release/v22.12.0/docs/api/fs.html#fsglobsyncpattern-options); [v22.14.0 fs.globSync history and options](https://nodejs.org/download/release/v22.14.0/docs/api/fs.html#fsglobsyncpattern-options).

- `fs.globSync` was introduced in v22.0.0 and is present in v22.12.0; its stability there is **1 (Experimental)**, not stable. [v22.12.0 fs.globSync history and stability](https://nodejs.org/download/release/v22.12.0/docs/api/fs.html#fsglobsyncpattern-options).
- In v22.12.0, `exclude` is an optional filtering callback for files or directories. Returning true skips an entry; returning false retains it. Its default is undefined. The first argument, `pattern`, does accept a string or array of strings; that is separate from `exclude`. [v22.12.0 fs.globSync parameters](https://nodejs.org/download/release/v22.12.0/docs/api/fs.html#fsglobsyncpattern-options).

While pinned, implement a function that performs your exclusion checks (or use a compatible alternative). If changing the pinned runtime is permitted, v22.14.0 documents the array-of-patterns form, although globSync remains experimental in that release. [v22.14.0 fs.globSync](https://nodejs.org/download/release/v22.14.0/docs/api/fs.html#fsglobsyncpattern-options).

**Limit:** This is a documentation-based compatibility decision. I did not run the exact v22.12.0 binary, so I have not established the precise runtime error or behavior if an unsupported array is passed, or validated a particular replacement predicate against your file tree.
