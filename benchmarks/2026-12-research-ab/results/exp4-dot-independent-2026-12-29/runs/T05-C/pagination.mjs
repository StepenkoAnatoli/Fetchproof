// GitHub REST pagination for a caller-supplied Fetch-compatible function.
function nextLink(header) {
  if (!header) return undefined;
  // Split only at commas outside angle-bracket URLs and quoted parameter values.
  const links = [];
  let start = 0, angle = false, quoted = false, escaped = false;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (angle) {
      if (ch === '>') angle = false;
    } else if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '<') angle = true;
    else if (ch === '"') quoted = true;
    else if (ch === ',') {
      links.push(header.slice(start, i));
      start = i + 1;
    }
  }
  links.push(header.slice(start));
  const next = [];
  for (const link of links) {
    const match = /^\s*<([^>]+)>(.*)$/s.exec(link);
    if (!match) continue;
    // Match whole parameters; a quoted title containing rel=next is not a relation.
    const params = match[2].matchAll(/;\s*([^\s=;]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^\s;]+))/g);
    for (const [, name, quotedValue, bareValue] of params) {
      if (name.toLowerCase() === 'rel' &&
          (quotedValue ?? bareValue).toLowerCase().split(/\s+/).includes('next')) {
        next.push(match[1]);
        break;
      }
    }
  }
  if (next.length > 1) throw new Error('Ambiguous next link');
  return next[0];
}

function pageItems(body) {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') {
    const metadata = new Set(['total_count', 'incomplete_results', 'repository_selection']);
    const arrays = Object.entries(body)
      .filter(([key, value]) => !metadata.has(key) && Array.isArray(value));
    if (arrays.length === 1) return arrays[0][1];
  }
  throw new TypeError('Expected a JSON array or an object with one item array');
}

export async function fetchAll(firstUrl, fetchImpl) {
  const all = [];
  const visited = new Set();
  let url = String(firstUrl);
  while (url !== undefined) {
    if (visited.has(url)) throw new Error('Repeated pagination URL');
    visited.add(url);
    const response = await fetchImpl(url);
    if (!response.ok) {
      const error = new Error(`GitHub request failed (HTTP ${response.status})`);
      error.status = response.status;
      throw error;
    }
    if (response.status !== 204) {
      for (const item of pageItems(await response.json())) all.push(item);
    }
    url = nextLink(response.headers.get('link'));
  }
  return all;
}
