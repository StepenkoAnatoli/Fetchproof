// The JSON reader, the schema subset and the canonical equality in lib/release/.
//
// The corpus reader looks for a key given twice with the first, and the package validator judges a
// manifest with all three. These tests stood in the release validator's files until that tool was removed (ADR-0310);
// the ones that hold a file that stays are here, asked of the file itself.

import { test, describe, assert, assertEqual, fs, path, KIT_ROOT } from './harness.mjs';
import { canonicalJson, same } from '../lib/release/canonical.mjs';
import { MAX_JSON_DEPTH, parseJsonNoDuplicates } from '../lib/release/json.mjs';
import { validateJsonSchema } from '../lib/release/schema.mjs';

describe('json-schema');

const refusal = (run) => { try { run(); return ''; } catch (err) { return err.message; } };

// ADR-0083 (2026-09-28, Arena break test 11): the reader recursed, so a deep document surfaced as
// "Maximum call stack size exceeded" - true of the reader, not of the document.
test('the JSON reader refuses nesting past MAX_JSON_DEPTH by name, at any depth', () => {
  assertEqual(MAX_JSON_DEPTH, 256);
  const deep = (n) => `${'['.repeat(n)}1${']'.repeat(n)}`;
  assert(Array.isArray(parseJsonNoDuplicates(deep(256))), 'a document exactly at the limit must parse');
  for (const n of [257, 100_000]) {
    assert.match(refusal(() => parseJsonNoDuplicates(deep(n))), /nested deeper than 256 levels/, `${n} deep`);
  }
  assert.match(refusal(() => parseJsonNoDuplicates(`${'{"k":'.repeat(257)}1${'}'.repeat(257)}`)), /nested deeper than 256 levels/,
    'objects count toward the depth as arrays do');
});

// #336 (2026-10-17): the reader built each object with `result[key] = value`, so a "__proto__" key ran the
// prototype setter instead of creating a member - the member vanished and its fields became inherited ones.
test('the JSON reader keeps a prototype-named key as an own member, and canonical JSON keeps it', () => {
  const plain = parseJsonNoDuplicates('{"__proto__":1}');
  assert(Object.hasOwn(plain, '__proto__'), 'the key must be an own member');
  assertEqual(Object.getPrototypeOf(plain), Object.prototype);
  assertEqual(canonicalJson(plain), '{"__proto__":1}');
  const text = '{"__proto__":{"artifactId":"R28-01"},"a":{"constructor":2}}';
  const value = parseJsonNoDuplicates(text);
  assertEqual(value.artifactId, undefined, 'a member must not become an inherited field');
  assertEqual(canonicalJson(value), text);
  assertEqual(canonicalJson(value), canonicalJson(JSON.parse(text)), 'the reader and JSON.parse must agree');
  assert.match(refusal(() => parseJsonNoDuplicates('{"__proto__":1,"__proto__":2}')), /duplicate object key "__proto__"/);
});

test('the JSON reader refuses a key given twice, a BOM, a number past a double and what follows the value', () => {
  assert.match(refusal(() => parseJsonNoDuplicates('{"a":1,"b":{"c":1,"c":2}}')), /duplicate object key "c"/);
  assert.match(refusal(() => parseJsonNoDuplicates('\uFEFF{"a":1}')), /BOM/);
  assert.match(refusal(() => parseJsonNoDuplicates('{"a":1e400}')), /non-finite number/);
  assert.match(refusal(() => parseJsonNoDuplicates('{"a":1} x')), /trailing JSON data/);
});

test('canonical JSON sorts keys at every depth, keeps array order, and refuses an unpaired surrogate', () => {
  assertEqual(canonicalJson({ b: [2, 1], a: { d: -0, c: 1e21 } }), '{"a":{"c":1e+21,"d":0},"b":[2,1]}');
  assert(same({ a: 1, b: 2 }, { b: 2, a: 1 }), 'the order of the keys is no difference');
  assert(!same([1, 2], [2, 1]), 'the order of an array is');
  const lone = String.fromCharCode(0xd800);
  for (const value of [lone, { [lone]: 1 }]) assert.match(refusal(() => canonicalJson(value)), /unpaired surrogate/);
});

test('the schema check applies a minimum, an enum, a pattern and a required member, each by its code', () => {
  const schema = {
    type: 'object',
    required: ['schema', 'id'],
    properties: { schema: { type: 'integer', minimum: 1 }, id: { type: 'string', enum: ['A-1', 'A-2'] }, hash: { type: 'string', pattern: '^[0-9a-f]{4}$' } },
  };
  const codes = (value) => validateJsonSchema(value, schema).map((error) => `${error.code} ${error.path}`);
  assert.deepEqual(codes({ schema: 1, id: 'A-1', hash: '00ff' }), []);
  assert.deepEqual(codes({ schema: 0, id: 'B-1', hash: 'zz' }), ['SCHEMA-MINIMUM $.schema', 'SCHEMA-ENUM $.id', 'SCHEMA-PATTERN $.hash']);
  assert.deepEqual(codes({ schema: 1.5 }), ['SCHEMA-REQUIRED $.id', 'SCHEMA-TYPE $.schema']);
  // Membership is an own key: `in` answered true for every Object.prototype name (#336).
  assert.deepEqual(validateJsonSchema({}, { type: 'object', required: ['constructor'] }).map((error) => error.code), ['SCHEMA-REQUIRED']);
});

// #335 (2026-10-17): additionalProperties was applied only when it was `false` and the schema also had
// `properties`, so a map whose members must be hashes accepted any value.
test('the schema check applies additionalProperties when it is a schema, and false with no properties', () => {
  const hashes = { type: 'object', additionalProperties: { type: 'string', pattern: '^[0-9a-f]{4}$' } };
  assertEqual(validateJsonSchema({ spec: '00ff' }, hashes).length, 0);
  const bad = validateJsonSchema({ spec: 'not-a-hash', roster: 42 }, hashes);
  assert.deepEqual(bad.map((error) => `${error.code} ${error.path}`), ['SCHEMA-PATTERN $.spec', 'SCHEMA-TYPE $.roster']);
  const closed = { type: 'object', additionalProperties: false };
  assertEqual(validateJsonSchema({}, closed).length, 0, 'an empty object has no member to refuse');
  assert.deepEqual(validateJsonSchema({ a: 1 }, closed).map((error) => `${error.code} ${error.path}`), ['SCHEMA-ADDITIONAL $.a']);
  const mixed = { type: 'object', properties: { n: { type: 'integer' } }, additionalProperties: { type: 'string' } };
  assertEqual(validateJsonSchema({ n: 1, s: 'x' }, mixed).length, 0, 'a listed member is judged by its own schema only');
  assert.deepEqual(validateJsonSchema({ n: 1, s: 2 }, mixed).map((error) => error.path), ['$.s']);
  assertEqual(validateJsonSchema({ any: [1] }, { type: 'object', additionalProperties: true }).length, 0, 'true allows everything');
});

// ADR-0310. The kit's commands and modules are pinned elsewhere by what they do; this holds what is gone.
test('the release tool, path-authority and the conformance runners are not in the kit (ADR-0310)', () => {
  for (const folder of ['conformance', 'examples']) assertEqual(fs.existsSync(path.join(KIT_ROOT, folder)), false, `${folder}/ is back`);
  const names = ['bin', 'lib', 'lib/release'].flatMap((folder) => fs.readdirSync(path.join(KIT_ROOT, folder)));
  assert.deepEqual(names.filter((name) => /release-validator|researcher-release|path-authority|conformance|property-replay|fi-validator|r29-|[.]py$/.test(name)), []);
  assert.deepEqual(fs.readdirSync(path.join(KIT_ROOT, 'schemas')), ['artifact-manifest.schema.json']);
});
