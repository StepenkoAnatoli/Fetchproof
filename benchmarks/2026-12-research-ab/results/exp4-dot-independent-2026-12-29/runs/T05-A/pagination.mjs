// Scope: GitHub REST pagination links (not a general-purpose HTTP Link parser).
function nextUrl(link) {
  if (!link) return null;
  // Each value starts with a URI in angle brackets. Do not split commas
  // inside that URI, or inside quoted parameter values.
  let next = null;
  const values = link.matchAll(/<([^<>]*)>((?:\s*;\s*[^,;=\s]+\s*(?:=\s*(?:"(?:\\.|[^"\\])*"|[^,;\s]+))?)*)\s*(?:,|$)/g);
  for (const [, target, params] of values) {
    const match = /(?:^|;)\s*rel\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(params);
    if (match && (match[1] ?? match[2]).toLowerCase().split(/\s+/).includes('next')) {
      if (next !== null) throw new Error('Multiple next pagination links');
      next = target;
    }
  }
  return next;
}

function pageItems(data) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    const arrays = Object.values(data).filter(Array.isArray);
    if (arrays.length === 1) return arrays[0];
    if (Array.isArray(data.items)) return data.items;
  }
  throw new TypeError('Expected a GitHub array or an object with a paginated array');
}

export async function fetchAll(firstUrl, fetchImpl) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a Fetch-compatible function');
  const result = [];
  const visited = new Set();
  let url = String(firstUrl);
  while (url !== null) {
    if (visited.has(url)) throw new Error('Pagination cycle detected');
    visited.add(url);
    const response = await fetchImpl(url);
    if (!response.ok) {
      const error = new Error('GitHub REST request failed: HTTP ' + response.status);
      error.status = response.status;
      error.headers = response.headers;
      throw error;
    }
    if (response.status !== 204) {
      const data = await response.json();
      for (const item of pageItems(data)) result.push(item);
    }
    const next = nextUrl(response.headers.get('link'));
    url = next === null ? null : new URL(next, response.url || url).href;
  }
  return result;
}
