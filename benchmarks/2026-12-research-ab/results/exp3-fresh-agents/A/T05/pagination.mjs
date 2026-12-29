const DECIMAL_RE = /^\s*\d+(?:\.\d+)?\s*$/;
const ZERO_RE = /^\s*0\s*$/;
const MAX_RETRIES_PER_PAGE = 2;

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    return headers.get(name);
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v == null ? null : String(v);
    }
  }
  return null;
}

function parseNextLink(linkHeader, currentUrl) {
  if (!linkHeader || typeof linkHeader !== "string") return null;

  // Parse RFC 8288 Link header entries without splitting commas inside <...> or quoted params.
  const entryRe = /<([^>]+)>((?:\s*;\s*[^,;]+(?:="(?:[^"\\]|\\.)*"|=[^,;\s]*)?)*)/g;
  let match;
  while ((match = entryRe.exec(linkHeader)) !== null) {
    const rawUrl = match[1].trim();
    const params = match[2] || "";
    const relMatch = /;\s*rel\s*=\s*(?:"([^"]*)"|([^;\s,]+))/i.exec(params);
    if (!relMatch) continue;
    const relValue = (relMatch[1] ?? relMatch[2] ?? "").toLowerCase();
    const relTokens = relValue.split(/\s+/).filter(Boolean);
    if (relTokens.includes("next")) {
      try {
        return new URL(rawUrl, currentUrl).toString();
      } catch {
        return rawUrl;
      }
    }
  }
  return null;
}

async function readJsonMessage(response) {
  try {
    let data;
    if (typeof response.text === "function") {
      const text = await response.text();
      if (!text) return null;
      data = JSON.parse(text);
    } else if (typeof response.json === "function") {
      data = await response.json();
    } else {
      return null;
    }
    return data && typeof data.message === "string" ? data.message : null;
  } catch {
    return null;
  }
}

async function getRetryDelayMs(response, now, messageOnlyRetryCount) {
  if (response.status !== 403 && response.status !== 429) {
    return { retryable: false, delayMs: 0, messageOnly: false };
  }

  // 1. Decimal Retry-After header (seconds)
  const retryAfter = getHeader(response.headers, "retry-after");
  if (retryAfter !== null && DECIMAL_RE.test(retryAfter)) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds) && seconds >= 0) {
      return { retryable: true, delayMs: Math.max(0, seconds * 1000), messageOnly: false };
    }
  }

  // 2. Primary exhaustion: x-ratelimit-remaining === 0 plus valid x-ratelimit-reset (UTC epoch seconds)
  const remaining = getHeader(response.headers, "x-ratelimit-remaining");
  const reset = getHeader(response.headers, "x-ratelimit-reset");
  if (remaining !== null && ZERO_RE.test(remaining) && reset !== null && DECIMAL_RE.test(reset)) {
    const resetEpochMs = Number(reset.trim()) * 1000;
    if (Number.isFinite(resetEpochMs)) {
      const delayMs = Math.max(0, resetEpochMs - now());
      return { retryable: true, delayMs, messageOnly: false };
    }
  }

  // 3. Secondary throttling message-only fallback: 60s then 120s
  const message = await readJsonMessage(response);
  if (message !== null && message.toLowerCase().includes("secondary rate limit")) {
    const delayMs = messageOnlyRetryCount === 0 ? 60_000 : 120_000;
    return { retryable: true, delayMs, messageOnly: true };
  }

  return { retryable: false, delayMs: 0, messageOnly: false };
}

export async function fetchAll(
  firstUrl,
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
) {
  if (typeof firstUrl !== "string" || firstUrl.length === 0) {
    throw new TypeError("firstUrl must be a non-empty string");
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetchImpl must be a function");
  }

  const results = [];
  let nextUrl = firstUrl;

  while (nextUrl !== null) {
    let retries = 0;
    let messageOnlyRetries = 0;
    let response;

    while (true) {
      response = await fetchImpl(nextUrl);

      if (response.ok) {
        break;
      }

      const decision = await getRetryDelayMs(response, now, messageOnlyRetries);
      if (!decision.retryable) {
        throw new Error(`GitHub REST request failed with HTTP ${response.status} for ${nextUrl}`);
      }

      if (retries >= MAX_RETRIES_PER_PAGE) {
        throw new Error(`Exhausted ${MAX_RETRIES_PER_PAGE} retries after HTTP ${response.status} for ${nextUrl}`);
      }

      retries += 1;
      if (decision.messageOnly) {
        messageOnlyRetries += 1;
      }
      await sleep(decision.delayMs);
    }

    const pageData = await response.json();
    if (!Array.isArray(pageData)) {
      throw new TypeError(`Expected JSON array response from ${nextUrl}`);
    }
    for (const item of pageData) {
      results.push(item);
    }

    const linkHeader = getHeader(response.headers, "link");
    nextUrl = parseNextLink(linkHeader, nextUrl);
  }

  return results;
}
