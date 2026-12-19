import { readPublicFeed } from "../public-feed";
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

const GOOGLE_AI_RE = /\b(vertex|gemini|generative|ai platform|model garden)\b/i;

export async function fetchVendorStatuspage(
  vendor: StatusVendor
): Promise<VendorStatusResult> {
  if (vendor === "anthropic") {
    const [statusRes, incRes] = await Promise.all([
      fetchJsonWithRetry<{
        page?: { updated_at?: string };
        status?: { indicator?: string; description?: string };
      }>("https://status.anthropic.com/api/v2/status.json"),
      fetchJsonWithRetry<{
        incidents?: Array<{ name?: string; status?: string; impact?: string }>;
      }>("https://status.anthropic.com/api/v2/incidents/unresolved.json"),
    ]);
    const incidents = Array.isArray(incRes.incidents) ? incRes.incidents : [];
    const indicator = statusRes.status?.indicator || "none";
    const summary =
      incidents.length > 0
        ? incidents
            .slice(0, 2)
            .map((i) => i.name || "Active incident")
            .join("; ")
        : statusRes.status?.description || "All Systems Operational";
    return {
      vendor,
      indicator,
      unresolvedCount: incidents.length,
      summary: summary.slice(0, 250),
      updatedAt: statusRes.page?.updated_at ?? null,
    };
  }

  if (vendor === "openai") {
    // OpenAI migrated off legacy incidents/unresolved.json (returns 404); summary.json exposes status + components.
    const sumRes = await fetchJsonWithRetry<{
      page?: { updated_at?: string };
      status?: { indicator?: string; description?: string };
      components?: Array<{ name?: string; status?: string }>;
      incidents?: Array<{ name?: string }>;
    }>("https://status.openai.com/api/v2/summary.json");
    const degradedComponents = (sumRes.components ?? []).filter(
      (c) => c.status && c.status !== "operational"
    );
    const incidents = Array.isArray(sumRes.incidents) ? sumRes.incidents : [];
    const indicator =
      sumRes.status?.indicator && sumRes.status.indicator !== "none"
        ? sumRes.status.indicator
        : degradedComponents.length > 0
          ? "minor"
          : "none";
    const unresolvedCount = Math.max(incidents.length, degradedComponents.length);
    const summary =
      incidents.length > 0
        ? incidents
            .slice(0, 2)
            .map((i) => i.name || "Active incident")
            .join("; ")
        : degradedComponents.length > 0
          ? degradedComponents
              .slice(0, 3)
              .map((c) => `${c.name ?? "API"} (${c.status})`)
              .join("; ")
          : sumRes.status?.description || "All Systems Operational";
    return {
      vendor,
      indicator,
      unresolvedCount,
      summary: summary.slice(0, 250),
      updatedAt: sumRes.page?.updated_at ?? null,
    };
  }

  // Google Cloud incidents.json: filter active (no `end`) Vertex AI / Gemini incidents
  const feed = await readPublicFeed("google");
  type GoogleIncidents = Array<{
      end?: string | null;
      modified?: string;
      external_desc?: string;
      service_name?: string;
      affected_products?: Array<{ title?: string }>;
      severity?: string;
    }>;
  const incidents: GoogleIncidents = feed?.data ?? await fetchJsonWithRetry<GoogleIncidents>(
    "https://status.cloud.google.com/incidents.json"
  );

  const activeAi = (Array.isArray(incidents) ? incidents : []).filter((inc) => {
    if (inc.end) return false;
    const text = [
      inc.service_name ?? "",
      inc.external_desc ?? "",
      ...(inc.affected_products ?? []).map((p) => p.title ?? ""),
    ].join(" ");
    return GOOGLE_AI_RE.test(text);
  });

  const indicator =
    activeAi.length === 0
      ? "none"
      : activeAi.some((i) => i.severity === "high")
        ? "major"
        : "minor";
  const summary =
    activeAi.length > 0
      ? activeAi
          .slice(0, 2)
          .map((i) => i.external_desc || i.service_name || "Vertex AI / Gemini incident")
          .join("; ")
      : "All Vertex AI / Gemini Systems Operational";
  return {
    vendor,
    indicator,
    collectedAt: feed?.collectedAt,
    unresolvedCount: activeAi.length,
    summary: summary.slice(0, 250),
    updatedAt: activeAi[0]?.modified ?? null,
  };
}
