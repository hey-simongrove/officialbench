import { parseGemini, parseOfficial, type ApiScope, type Target } from "./status";
import { getDegradationConfig } from "./config";

export type StatusVendor = "openai" | "anthropic" | "google";

export interface BenchGeckoDriftResult {
  model: string;
  model_slug: string;
  model_url: string | null;
  status: string;
  exact_answers_pct: number | null;
  refusals: number | null;
  refusal_probes: number | null;
  names_own_maker: number | null;
  identity_probes: number | null;
  flipped_answers: number | null;
  run_date: string;
}

export interface BenchGeckoDriftResponse {
  as_of: string;
  results: BenchGeckoDriftResult[];
}

export interface BenchGeckoFinding {
  kind: string;
  title: string;
  summary: string;
  headline: string | null;
  test: string | null;
  model_slug: string | null;
  date: string;
  url: string | null;
}

export interface BenchGeckoFindingsResponse {
  as_of: string;
  data: BenchGeckoFinding[];
}

export interface BenchGeckoModelBaseline {
  slug: string;
  name: string;
  provider_slug: string | null;
  avg_score: number | null;
  rank: number | null;
}

export interface BenchGeckoModelsResponse {
  as_of: string;
  data: BenchGeckoModelBaseline[];
}

export interface VendorStatusResult {
  vendor: StatusVendor;
  collectedAt?: Date;
  scope?: ApiScope;
  indicator: string;
  unresolvedCount: number;
  summary: string;
  updatedAt: string | null;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithRetry<T>(
  url: string,
  opts?: { timeoutMs?: number; maxRetries?: number }
): Promise<T> {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = opts?.maxRetries ?? DEFAULT_MAX_RETRIES;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          accept: "application/json",
          "user-agent": "OfficialBench-DegradationMonitor/1.0",
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const msg = `HTTP ${res.status} fetching ${url}`;
        if (!retryable || attempt === maxRetries) {
          throw new Error(msg);
        }
        lastError = new Error(msg);
      } else {
        return (await res.json()) as T;
      }
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) {
        console.error(
          `[degradation:fetch] failed after ${attempt + 1} attempts: ${url}`,
          err instanceof Error ? err.message : err
        );
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }

    const backoffMs = 500 * Math.pow(2, attempt);
    await sleep(backoffMs);
  }

  throw lastError instanceof Error ? lastError : new Error(`Failed fetching ${url}`);
}

export async function fetchBenchGeckoDrift(
  baseUrl = getDegradationConfig().benchGeckoBaseUrl
): Promise<BenchGeckoDriftResponse> {
  const raw = await fetchJsonWithRetry<Record<string, unknown>>(
    `${baseUrl}/api/v1/gecko-tests/model-drift`
  );
  const results = Array.isArray(raw.results)
    ? (raw.results as BenchGeckoDriftResult[])
    : [];
  return {
    as_of: typeof raw.as_of === "string" ? raw.as_of : new Date().toISOString().slice(0, 10),
    results,
  };
}

export async function fetchBenchGeckoFindings(
  baseUrl = getDegradationConfig().benchGeckoBaseUrl
): Promise<BenchGeckoFindingsResponse> {
  const raw = await fetchJsonWithRetry<Record<string, unknown>>(
    `${baseUrl}/api/v1/findings`
  );
  const data = Array.isArray(raw.data) ? (raw.data as BenchGeckoFinding[]) : [];
  return {
    as_of: typeof raw.as_of === "string" ? raw.as_of : new Date().toISOString().slice(0, 10),
    data,
  };
}

export async function fetchBenchGeckoModels(
  baseUrl = getDegradationConfig().benchGeckoBaseUrl
): Promise<BenchGeckoModelsResponse> {
  const raw = await fetchJsonWithRetry<Record<string, unknown>>(
    `${baseUrl}/api/v1/models`
  );
  const data = Array.isArray(raw.data)
    ? (raw.data as Array<Record<string, unknown>>).map((m) => ({
        slug: String(m.slug ?? ""),
        name: String(m.name ?? ""),
        provider_slug: typeof m.provider_slug === "string" ? m.provider_slug : null,
        avg_score: typeof m.avg_score === "number" ? m.avg_score : null,
        rank: typeof m.rank === "number" ? m.rank : null,
      }))
    : [];
  return {
    as_of: typeof raw.as_of === "string" ? raw.as_of : new Date().toISOString().slice(0, 10),
    data,
  };
}

export async function fetchVendorStatuspage(vendor: StatusVendor, models: Target[]): Promise<VendorStatusResult> {
  if (vendor === "google") {
    const res = await fetch("https://www.tcping.cn/status-history/api-gemini", {
      redirect: "error",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      headers: { "user-agent": "OfficialBench-DegradationMonitor/1.0" },
    });
    if (!res.ok) throw Error(`Gemini feed HTTP ${res.status}`);
    const html = await res.text();
    return parseGemini(html, models, new Date());
  }
  if (vendor === "anthropic") {
    const page = await fetchJsonWithRetry("https://status.claude.com/api/v2/summary.json");
    return parseOfficial(vendor, page, page, models, new Date());
  }
  const [page, incidents] = await Promise.all([
    fetchJsonWithRetry("https://status.openai.com/api/v2/summary.json"),
    fetchJsonWithRetry("https://status.openai.com/api/v2/incidents.json"),
  ]);
  return parseOfficial(vendor, page, incidents, models, new Date());
}
