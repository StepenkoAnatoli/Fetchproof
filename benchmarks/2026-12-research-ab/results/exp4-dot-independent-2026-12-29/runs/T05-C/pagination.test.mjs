import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchAll } from './pagination.mjs';
const base = 'https://api.github.com/example?per_page=2';
function mock(pages) {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    assert.ok(pages.has(url), `unexpected URL ${url}`);
    const { data, link, status = 200 } = pages.get(url);
    return {
      status, ok: status >= 200 && status < 300,
      headers: { get: name => name.toLowerCase() === 'link' ? link ?? null : null },
      json: async () => {
        assert.notEqual(status, 204);
        return data;
      }
    };
  };
  return { calls, fetchImpl };
}
test('one page without Link', async () => {
  const m = mock(new Map([[base, { data: [1, 2] }]]));
  assert.deepEqual(await fetchAll(base, m.fetchImpl), [1, 2]);
  assert.deepEqual(m.calls, [base]);
});
test('follow opaque next URLs verbatim, including short/empty intermediate arrays; stop without next', async () => {
  const b = 'https://api.github.com/example?per_page=2&after=a,b';
  const c = 'https://api.github.com/example?since=123';
  const m = mock(new Map([
    [base, { data: [1], link: `<${c}>; rel="last", <${b}>; rel="next"` }],
    [b, { data: [], link: `<${base}>; rel="prev", <${c}>; title="x,y"; rel="next"` }],
    [c, { data: [3, 4], link: `<${b}>; rel="prev"` }],
  ]));
  assert.deepEqual(await fetchAll(base, m.fetchImpl), [1, 3, 4]);
  assert.deepEqual(m.calls, [base, b, c]);
});
test('wrapped results and alternate namespace', async () => {
  const b = base + '&page=2';
  const m = mock(new Map([
    [base, { data: { total_count: 3, incomplete_results: false, items: [1, 2] }, link: `<${b}>; rel="next"` }],
    [b, { data: { total_count: 1, workflow_runs: [3] } }],
  ]));
  assert.deepEqual(await fetchAll(base, m.fetchImpl), [1, 2, 3]);
});
test('204 does not parse body', async () => {
  const m = mock(new Map([[base, { status: 204 }]]));
  assert.deepEqual(await fetchAll(base, m.fetchImpl), []);
});
test('reject HTTP error without reporting partial success', async () => {
  const b = base + '&page=2';
  const m = mock(new Map([
    [base, { data: [1], link: `<${b}>; rel="next"` }],
    [b, { status: 429 }]
  ]));
  await assert.rejects(fetchAll(base, m.fetchImpl), { status: 429 });
});
test('reject ambiguous body and repeated next', async () => {
  let m = mock(new Map([[base, { data: { a: [], b: [] } }]]));
  await assert.rejects(fetchAll(base, m.fetchImpl), TypeError);
  m = mock(new Map([[base, { data: [], link: `<${base}>; rel="next"` }]]));
  await assert.rejects(fetchAll(base, m.fetchImpl), /Repeated/);
  assert.deepEqual(m.calls, [base]);
});
