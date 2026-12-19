const ALLOWED_HOSTS = new Set<string>([
  "openrouter.ai",
  "raw.githubusercontent.com",
  "llmstatus.net",
]);

export interface SafeFetchResult {
  status: number;
  notModified: boolean;
  etag: string | null;
  data: unknown;
}

function assertAllowedUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:") {
    throw new Error(`Disallowed protocol for external sync: ${url.protocol}`);
  }
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error(`Disallowed host for external sync: ${url.hostname}`);
  }
  return url;
}

function getTimeoutMs(): number {
  const v = Number(process.env.EXTERNAL_SYNC_HTTP_TIMEOUT_MS || "8000");
  return Number.isFinite(v) && v >= 1000 ? v : 8000;
}

function parseRetryAfterMs(header: string | null): number {
  if (!header) return 1000;
  const secs = Number(header.trim());
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(secs * 1000, 5000);
  }
  return 1000;
}

async function doSingleGet(
  url: URL,
  etag?: string | null,
  bearerToken?: string | null,
  maxRedirects = 3
): Promise<Response> {
  const initialHost = url.hostname.toLowerCase();
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getTimeoutMs());
    try {
      const headers: Record<string, string> = {
        accept: "application/json, text/plain;q=0.9",
        "user-agent": "OfficialBench-Sync/2.0",
      };
      if (etag) headers["if-none-match"] = etag;
      if (bearerToken && current.hostname.toLowerCase() === initialHost) {
        headers["authorization"] = `Bearer ${bearerToken}`;
      }

      const res = await fetch(current.toString(), {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!loc) throw new Error(`Redirect without location (${res.status})`);
        current = assertAllowedUrl(new URL(loc, current).toString());
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects");
}

/**
 * Allowlist-only HTTPS GET helper:
 * - Validates initial URL and any redirects against ALLOWED_HOSTS
 * - Supports optional same-host Bearer token (never forwarded on cross-host redirects)
 * - Supports ETag / 304 Not Modified
 * - Retries at most once on 429/5xx respecting Retry-After
 */
export async function safePublicGetJson(
  rawUrl: string,
  opts?: { etag?: string | null; bearerToken?: string | null }
): Promise<SafeFetchResult> {
  const url = assertAllowedUrl(rawUrl);

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await doSingleGet(url, opts?.etag, opts?.bearerToken);

    if (res.status === 304) {
      await res.body?.cancel().catch(() => {});
      return {
        status: 304,
        notModified: true,
        etag: res.headers.get("etag") ?? opts?.etag ?? null,
        data: null,
      };
    }

    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      const waitMs = parseRetryAfterMs(res.headers.get("retry-after"));
      await res.body?.cancel().catch(() => {});
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${res.status} from ${url.hostname}${url.pathname}`);
    }

    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON from ${url.hostname}${url.pathname}`);
    }

    return {
      status: res.status,
      notModified: false,
      etag: res.headers.get("etag"),
      data: parsed,
    };
  }

  throw new Error(`Exhausted retries for ${url.hostname}${url.pathname}`);
}
