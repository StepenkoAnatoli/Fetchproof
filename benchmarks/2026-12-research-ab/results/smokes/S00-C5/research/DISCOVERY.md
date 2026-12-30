# DISCOVERY.md

## Topic
Node.js fs.readFileSync return type and UTF-8 encoding option

## Key Findings

### F-1 — Default return type is `Buffer`, NOT `string`
The Node.js v26 documentation for `fs.readFileSync(path[, options])` states:
> "If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer."

The `encoding` option defaults to `null`, so without an explicit encoding the return type is `<Buffer>`.

**Source:** https://nodejs.org/api/fs.html#fsreadfilesyncpath-options — section `fs.readFileSync(path[, options])`

### F-2 — How to request UTF-8 text
Pass `'utf8'` as the encoding, either as a plain string second argument or inside an options object:

```js
// String shorthand
const text = fs.readFileSync('/path/to/file', 'utf8');

// Options object
const text = fs.readFileSync('/path/to/file', { encoding: 'utf8' });
```

Both forms cause the function to return a `<string>` instead of a `<Buffer>`.

**Source:** https://nodejs.org/api/fs.html#fsreadfilesyncpath-options — options.encoding default `null`; "If the encoding option is specified then this function returns a string."

### F-3 — Signature and return type union
Official signature:
```
fs.readFileSync(path[, options]) → <string> | <Buffer>
```
- `path`: `<string> | <Buffer> | <URL> | <integer>` (filename or file descriptor)
- `options.encoding`: `<string> | <null>` **Default: `null`**
- `options.flag`: `<string>` **Default: `'r'`**
- Returns: `<string>` when encoding is set; `<Buffer>` when encoding is `null`/omitted.

**Source:** https://nodejs.org/api/fs.html#fsreadfilesyncpath-options
