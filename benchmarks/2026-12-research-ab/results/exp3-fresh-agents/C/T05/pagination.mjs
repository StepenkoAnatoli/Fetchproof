const MAX_RETRIES_PER_PAGE = 2;
const MESSAGE_ONLY_DELAYS_MS = [60_000, 120_000];
const DECIMAL_RE = /^\s*(\d+(?:\.\d+)?)\s*$/;

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    const val = headers.get(name);
    return val == null ? null : String(val);
  }
  const target = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === target && val != null) {
      return String(val);
    }
  }
  return null;
}

function parseNextLink(linkHeader, currentUrl) {
  if (!linkHeader) return null;
  const entryRe = /<([^>]+)>((?:\s*;\s*[^,;]+)*)/g;
  let match;
  while ((match = entryRe.exec(linkHeader)) !== null) {
    const urlPart = match[1].trim();
    const paramsPart = match[2] || "";
    const relMatch = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]+))/i.exec(paramsPart);
    if (!relMatch) continue;
    const relValue = (relMatch[1] ?? relMatch[2] ?? "").toLowerCase();
    const relTokens = relValue.split(/\s+/).filter(Boolean);
    if (relTokens.includes("next")) {
      try {
        return new URL(urlPart, currentUrl).toString();
      } catch {
        return urlPart;
      }
    }
  }
  return null;
}

async function readJsonSafely(response) {
  if (typeof response.text === "function") {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (typeof response.json === "function") {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  return null;
}

async function getRetryDelayMs(response, retryIndex, now) {
  if (response.status !== 403 && response.status !== 429) {
    return null;
  }

  // 1. Decimal Retry-After (seconds)
  const retryAfterRaw = getHeader(response.headers, "retry-after");
  if (retryAfterRaw !== null) {
    const m = DECIMAL_RE.exec(retryAfterRaw);
    if (m) {
      const seconds = Number(m[1]);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.round(seconds * 1000);
      }
    }
  }

  // 2. Primary exhaustion: x-ratelimit-remaining=0 plus valid x-ratelimit-reset (UTC epoch seconds)
  const remainingRaw = getHeader(response.headers, "x-ratelimit-remaining");
  const resetRaw = getHeader(response.headers, "x-ratelimit-reset");
  if (remainingRaw !== null && /^\s*0\s*$/.test(remainingRaw) && resetRaw !== null) {
    const m = DECIMAL_RE.exec(resetRaw);
    if (m) {
      const resetEpochMs = Number(m[1]) * 1000;
      if (Number.isFinite(resetEpochMs)) {
        return Math.max(0, Math.round(resetEpochMs - now()));
      }
    }
  }

  // 3. Secondary throttling indicated by JSON message containing 'secondary rate limit' (case-insensitive)
  const body = await readJsonSafely(response);
  if (
    body &&
    typeof body === "object" &&
    typeof body.message === "string" &&
    body.message.toLowerCase().includes("secondary rate limit")
  ) {
    return MESSAGE_ONLY_DELAYS_MS[retryIndex] ?? MESSAGE_ONLY_DELAYS_MS[MESSAGE_ONLY_DELAYS_MS.length - 1];
  }

  return null;
}

export async function fetchAll(
  firstUrl,
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now()
) {
  if (typeof firstUrl !== "string" || firstUrl.length === 0) {
    throw new TypeError("firstUrl must be a non-empty string");
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetchImpl must be a function");
  }
  if (typeof sleep !== "function") {
    throw new TypeError("sleep must be a function");
  }
  if (typeof now !== "function") {
    throw new TypeError("now must be a function");
  }

  const results = [];
  let nextUrl = firstUrl;

  while (nextUrl !== null) {
    let retries = 0;
    let pageResponse = null;

    while (true) {
      const response = await fetchImpl(nextUrl);
      const status = response.status;

      if (status >= 200 && status < 300) {
        pageResponse = response;
        break;
      }

      const delayMs = await getRetryDelayMs(response, retries, now);
      if (delayMs === null) {
        throw new Error(`GitHub REST request failed with HTTP ${status} for ${nextUrl}`);
      }

      if (retries >= MAX_RETRIES_PER_PAGE) {
        throw new Error(
          `GitHub REST request exhausted ${MAX_RETRIES_PER_PAGE} retries (last HTTP ${status}) for ${nextUrl}`
        );
      }

      retries += 1;
      await sleep(delayMs);
    }

    const data = await pageResponse.json();
    if (!Array.isArray(data)) {
      throw new TypeError(`Expected JSON array response from ${nextUrl}`);
    }
    results.push(...data);

    const linkHeader = getHeader(pageResponse.headers, "link");
    nextUrl = parseNextLink(linkHeader, nextUrl);
  }

  return results;
}
