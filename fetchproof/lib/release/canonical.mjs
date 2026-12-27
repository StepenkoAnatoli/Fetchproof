// Canonical JSON for the schema check: two values are the same where their canonical bytes are.
//
// Object keys sorted, array order kept. The ledger's own canonical JSON is `core.mjs`'s, which walks
// without recursion and escapes an unpaired surrogate; this one refuses it.

/**
 * Canonical JSON: recursively sorted object keys, authored array order.
 *
 * An unpaired UTF-16 surrogate, in a key or a value, is refused: JSON.stringify escapes it as
 * "\ud800", and a reader in another language refuses the document or reads another value
 * (Arena break test 5, 2026-09-28).
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${canonicalString(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'string') return canonicalString(value);
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('undefined is not canonical JSON');
  return encoded;
}

function canonicalString(text) {
  if (!text.isWellFormed()) throw new Error('unpaired surrogate is not canonical JSON');
  return JSON.stringify(text);
}

/** Canonical equality: two values are the same if their canonical bytes are. */
export function same(a, b) { return canonicalJson(a) === canonicalJson(b); }
