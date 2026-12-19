import { z } from "zod";
import type {
  ExternalSourceKeys,
  OfficialSource,
} from "@ob/contracts/op";
import type {
  LlmStatusVendorKey,
  OfficialDesignArenaScore,
  OfficialEndpointInfo,
  OfficialIncident,
  OfficialModelPricingTier,
  OfficialModelProfile,
  VendorIncidentCoverage,
  VendorStatus,
  VendorWindowCoverage,
} from "@ob/contracts/public";
import {
  MAX_INCIDENT_ID_UTF8_BYTES,
  RETENTION_MS,
  VENDOR_CURRENT_ROW_BUDGET_BYTES,
} from "./retention";

/* ============================================================================
 * 1. Source key validation & vendor consistency
 * ============================================================================ */

export const ALLOWED_LLMSTATUS_VENDORS = ["openai", "anthropic", "gemini"] as const;

const VENDOR_TO_LLMSTATUS: Record<string, LlmStatusVendorKey> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "gemini",
};

const SAFE_MODEL_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._/:+-]{0,254}$/;

export function expectedLlmStatusForVendor(
  vendor: string
): LlmStatusVendorKey | null {
  return VENDOR_TO_LLMSTATUS[vendor.trim().toLowerCase()] ?? null;
}

export function validateExternalSourceKeys(
  raw: unknown,
  modelVendor: string
): ExternalSourceKeys | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("externalSourceKeys 必须为对象或 null");
  }
  const obj = raw as Record<string, unknown>;
  const allowedKeys = new Set(["openrouter", "litellm", "llmstatus"]);
  for (const k of Object.keys(obj)) {
    if (!allowedKeys.has(k)) {
      throw new Error(`externalSourceKeys 不允许的键: ${k}`);
    }
  }

  const parseModelKey = (val: unknown, label: string): string | null => {
    if (val === null || val === undefined || val === "") return null;
    if (typeof val !== "string") throw new Error(`${label} 必须为字符串`);
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (
      trimmed.length > 255 ||
      trimmed.includes("://") ||
      trimmed.includes("..") ||
      trimmed.includes("?") ||
      trimmed.includes("#") ||
      !SAFE_MODEL_KEY_RE.test(trimmed)
    ) {
      throw new Error(`${label} 含非法字符或格式无效`);
    }
    return trimmed;
  };

  const openrouter = parseModelKey(obj.openrouter, "openrouter");
  const litellm = parseModelKey(obj.litellm, "litellm");

  let llmstatus: LlmStatusVendorKey | null = null;
  if (
    obj.llmstatus !== null &&
    obj.llmstatus !== undefined &&
    obj.llmstatus !== ""
  ) {
    if (
      typeof obj.llmstatus !== "string" ||
      !(ALLOWED_LLMSTATUS_VENDORS as readonly string[]).includes(
        obj.llmstatus.trim()
      )
    ) {
      throw new Error("llmstatus 仅允许 openai / anthropic / gemini 或 null");
    }
    const val = obj.llmstatus.trim() as LlmStatusVendorKey;
    const expected = expectedLlmStatusForVendor(modelVendor);
    if (!expected) {
      throw new Error(`厂商 ${modelVendor} 暂不支持 LLMStatus 映射`);
    }
    if (val !== expected) {
      throw new Error(
        `llmstatus (${val}) 与模型厂商 ${modelVendor} 期望值 (${expected}) 不一致`
      );
    }
    llmstatus = val;
  }

  if (openrouter === null && litellm === null && llmstatus === null) {
    return null;
  }
  return { openrouter, litellm, llmstatus };
}

/* ============================================================================
 * 2. Strict Zod whitelist for external_official_snapshots.metrics
 * ============================================================================ */

const nullableNonNegNumber = z.number().finite().min(0).nullable().optional();
const nullablePercent = z.number().finite().min(0).max(100).nullable().optional();

export const ModelSnapshotMetricsSchema = z
  .object({
    ttftP50Ms: nullableNonNegNumber,
    ttftP75Ms: nullableNonNegNumber,
    ttftP90Ms: nullableNonNegNumber,
    ttftP95Ms: nullableNonNegNumber,
    ttftP99Ms: nullableNonNegNumber,
    tpsP50: nullableNonNegNumber,
    tpsP95: nullableNonNegNumber,
    uptime30mPct: nullablePercent,
    uptime1dPct: nullablePercent,
  })
  .strict();

export type ModelSnapshotMetrics = z.infer<typeof ModelSnapshotMetricsSchema>;

export const VendorCurrentMetricsSchema = z
  .object({
    vendorStatus: z
      .enum(["operational", "degraded", "outage", "unknown"])
      .nullable()
      .optional(),
    vendorProbeLatencyMs: nullableNonNegNumber,
    incidents30dCount: z.number().int().min(0).nullable().optional(),
  })
  .strict();

export type VendorCurrentMetrics = z.infer<typeof VendorCurrentMetricsSchema>;

export const VendorDailyMetricsSchema = z
  .object({
    uptime7dPct: nullablePercent,
    uptime30dPct: nullablePercent,
    uptime90dPct: nullablePercent,
  })
  .strict();

export type VendorDailyMetrics = z.infer<typeof VendorDailyMetricsSchema>;

/* ============================================================================
 * 3. OpenRouter normalizer (strict first-party provider filtering)
 * ============================================================================ */

const OFFICIAL_OPENROUTER_TAGS: Record<string, readonly string[]> = {
  openai: ["openai"],
  anthropic: ["anthropic"],
  google: ["google-ai-studio"],
};

function parseDecimalPerTokenToPer1M(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = typeof val === "number" ? val : Number(String(val).trim());
  if (!Number.isFinite(n) || n < 0) return null;
  // Convert USD/token -> USD/1M tokens with up to 6 decimal places
  return Math.round(n * 1_000_000 * 1_000_000) / 1_000_000;
}

function parsePercentileBlock(
  raw: unknown
): Partial<Record<"p50" | "p75" | "p90" | "p95" | "p99", number>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<Record<"p50" | "p75" | "p90" | "p95" | "p99", number>> = {};
  for (const k of ["p50", "p75", "p90", "p95", "p99"] as const) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = Math.round(v * 100) / 100;
    }
  }
  return out;
}

function parsePercent(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100) {
    return null;
  }
  return Math.round(v * 10000) / 10000;
}

function parsePosInt(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return Math.round(v);
}

export interface NormalizedOpenRouterCatalog {
  upstreamModelKey: string;
  channelInputUsdPer1M: number | null;
  channelOutputUsdPer1M: number | null;
  cacheReadUsdPer1M: number | null;
  cacheWriteUsdPer1M: number | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  rawTrimmed: Record<string, unknown>;
}

export function normalizeOpenRouterCatalogModel(
  rawModel: unknown,
  upstreamModelKey: string
): NormalizedOpenRouterCatalog | null {
  if (!rawModel || typeof rawModel !== "object") return null;
  const m = rawModel as Record<string, unknown>;
  const pricing = (m.pricing ?? {}) as Record<string, unknown>;
  const topProv = (m.top_provider ?? {}) as Record<string, unknown>;

  return {
    upstreamModelKey,
    channelInputUsdPer1M: parseDecimalPerTokenToPer1M(pricing.prompt),
    channelOutputUsdPer1M: parseDecimalPerTokenToPer1M(pricing.completion),
    cacheReadUsdPer1M: parseDecimalPerTokenToPer1M(pricing.input_cache_read),
    cacheWriteUsdPer1M: parseDecimalPerTokenToPer1M(pricing.input_cache_write),
    contextWindow: parsePosInt(m.context_length ?? topProv.context_length),
    maxOutputTokens: parsePosInt(topProv.max_completion_tokens),
    rawTrimmed: {},
  };
}

export function normalizeOpenRouterCatalogProfile(
  rawModel: unknown,
  upstreamModelKey: string,
  collectedAt: string | null = null
): OfficialModelProfile | null {
  if (!rawModel || typeof rawModel !== "object") return null;
  const m = rawModel as Record<string, unknown>;
  const pricing = (m.pricing ?? {}) as Record<string, unknown>;
  const topProv = (m.top_provider ?? {}) as Record<string, unknown>;
  const arch = (m.architecture ?? {}) as Record<string, unknown>;
  const benchmarks = (m.benchmarks ?? {}) as Record<string, unknown>;

  const createdSec = typeof m.created === "number" && Number.isFinite(m.created) ? m.created : null;
  const createdAt = createdSec ? new Date(createdSec * 1000).toISOString() : null;

  const strList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];

  const pricingTiers: OfficialModelPricingTier[] = Array.isArray(pricing.overrides)
    ? (pricing.overrides as Array<Record<string, unknown>>)
        .map((ov) => ({
          minPromptTokens: parsePosInt(ov.min_prompt_tokens) ?? 0,
          inputPer1M: parseDecimalPerTokenToPer1M(ov.prompt),
          outputPer1M: parseDecimalPerTokenToPer1M(ov.completion),
          cacheReadPer1M: parseDecimalPerTokenToPer1M(ov.input_cache_read),
          cacheWritePer1M: parseDecimalPerTokenToPer1M(ov.input_cache_write),
        }))
        .filter((t) => t.minPromptTokens > 0)
    : [];

  const rawWebSearch = pricing.web_search;
  const webSearchNum =
    rawWebSearch !== null && rawWebSearch !== undefined && rawWebSearch !== ""
      ? Number(String(rawWebSearch).trim())
      : NaN;
  // OpenRouter pricing.web_search is USD per request (e.g. 0.01 -> $10 / 1K calls)
  const webSearchPer1K =
    Number.isFinite(webSearchNum) && webSearchNum >= 0
      ? Math.round(webSearchNum * 1000 * 1000) / 1000
      : null;

  const artificialAnalysis: Record<string, number> = {};
  const rawAa = benchmarks.artificial_analysis;
  if (rawAa && typeof rawAa === "object" && !Array.isArray(rawAa)) {
    for (const [k, v] of Object.entries(rawAa as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        artificialAnalysis[k] = Math.round(v * 10) / 10;
      }
    }
  }

  const designArena: OfficialDesignArenaScore[] = Array.isArray(benchmarks.design_arena)
    ? (benchmarks.design_arena as Array<Record<string, unknown>>)
        .filter((x) => typeof x?.category === "string" && typeof x?.elo === "number")
        .map((x) => ({
          arena: typeof x.arena === "string" ? x.arena : "models",
          category: String(x.category),
          elo: Math.round(Number(x.elo)),
          winRate: typeof x.win_rate === "number" ? Math.round(x.win_rate * 10) / 10 : null,
          rank: typeof x.rank === "number" ? Math.round(x.rank) : null,
        }))
        .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || b.elo - a.elo)
        .slice(0, 12)
    : [];

  const rawReasoning = m.reasoning as Record<string, unknown> | undefined;
  const reasoning =
    rawReasoning && typeof rawReasoning === "object"
      ? {
          mandatory: Boolean(rawReasoning.mandatory),
          defaultEnabled: Boolean(rawReasoning.default_enabled ?? rawReasoning.mandatory),
          supportedEfforts: strList(rawReasoning.supported_efforts),
          defaultEffort:
            typeof rawReasoning.default_effort === "string" ? rawReasoning.default_effort : null,
        }
      : null;

  return {
    upstreamId: typeof m.id === "string" ? m.id : upstreamModelKey,
    canonicalSlug: typeof m.canonical_slug === "string" ? m.canonical_slug : null,
    description:
      typeof m.description === "string" && m.description.trim()
        ? m.description.trim().slice(0, 1200)
        : null,
    createdAt,
    inputModalities: strList(arch.input_modalities),
    outputModalities: strList(arch.output_modalities),
    tokenizer: typeof arch.tokenizer === "string" ? arch.tokenizer : null,
    isModerated: typeof topProv.is_moderated === "boolean" ? topProv.is_moderated : null,
    isOpenWeight: typeof m.is_open_weight === "boolean" ? m.is_open_weight : null,
    supportedParameters: strList(m.supported_parameters),
    apiEndpoints: strList(m.endpoints),
    reasoning,
    cacheWrite1hPer1M: parseDecimalPerTokenToPer1M(pricing.input_cache_write_1h),
    webSearchPer1K,
    pricingTiers,
    artificialAnalysis,
    designArena,
    endpoints: [],
    collectedAt,
  };
}

export interface NormalizedBenchmarkPeer {
  upstreamModelKey: string;
  lab: string;
  displayName: string;
  inputUsdPer1M: number | null;
  outputUsdPer1M: number | null;
  blendedUsdPer1M: number | null;
  artificialAnalysis: Record<string, number>;
}

function cleanPeerName(rawName: string, id: string): string {
  const stripped = rawName.includes(":")
    ? rawName.slice(rawName.indexOf(":") + 1).trim()
    : rawName.trim();
  return (stripped || id.split("/").pop() || id).slice(0, 255);
}

/**
 * Extracts multi-lab flagship & Pareto-relevant benchmark peers from OpenRouter
 * `/api/v1/models` catalog items (strictly those with Artificial Analysis scores).
 */
export function normalizeOpenRouterBenchmarkPeers(
  rawModels: Array<Record<string, unknown>>
): NormalizedBenchmarkPeer[] {
  const candidates: NormalizedBenchmarkPeer[] = [];

  for (const raw of rawModels) {
    const id = typeof raw?.id === "string" ? raw.id.trim() : "";
    if (!id || !id.includes("/") || id.includes(":") || id.length > 255) continue;

    const rawAa = (raw.benchmarks as Record<string, unknown> | undefined)
      ?.artificial_analysis as Record<string, unknown> | undefined;
    if (!rawAa || typeof rawAa !== "object" || Array.isArray(rawAa)) continue;

    const aa: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawAa)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        aa[k] = Math.round(v * 10) / 10;
      }
    }
    if (aa.intelligence_index === undefined) continue;

    const pricing = (raw.pricing ?? {}) as Record<string, unknown>;
    const inputUsdPer1M = parseDecimalPerTokenToPer1M(pricing.prompt);
    const outputUsdPer1M = parseDecimalPerTokenToPer1M(pricing.completion);
    const blendedUsdPer1M =
      inputUsdPer1M !== null && outputUsdPer1M !== null
        ? Math.round(((inputUsdPer1M * 3 + outputUsdPer1M) / 4) * 1_000_000) /
          1_000_000
        : null;

    const lab = id.split("/")[0].toLowerCase().slice(0, 64);
    candidates.push({
      upstreamModelKey: id,
      lab,
      displayName: cleanPeerName(
        typeof raw.name === "string" ? raw.name : id,
        id
      ),
      inputUsdPer1M,
      outputUsdPer1M,
      blendedUsdPer1M,
      artificialAnalysis: aa,
    });
  }

  const selected = new Map<string, NormalizedBenchmarkPeer>();

  // 1. Best flagship model per lab (top 16 labs)
  const bestByLab = new Map<string, NormalizedBenchmarkPeer>();
  for (const c of candidates) {
    const prev = bestByLab.get(c.lab);
    if (
      !prev ||
      (c.artificialAnalysis.intelligence_index ?? 0) >
        (prev.artificialAnalysis.intelligence_index ?? 0)
    ) {
      bestByLab.set(c.lab, c);
    }
  }
  const topLabs = Array.from(bestByLab.values())
    .sort(
      (a, b) =>
        (b.artificialAnalysis.intelligence_index ?? 0) -
        (a.artificialAnalysis.intelligence_index ?? 0)
    )
    .slice(0, 16);
  for (const p of topLabs) selected.set(p.upstreamModelKey, p);

  // 2. Pareto-optimal priced models (lower blended price + higher intelligence)
  const priced = candidates
    .filter((c) => c.blendedUsdPer1M !== null && c.blendedUsdPer1M > 0)
    .sort((a, b) => (a.blendedUsdPer1M ?? 1e9) - (b.blendedUsdPer1M ?? 1e9));
  let bestScore = -Infinity;
  for (const c of priced) {
    const score = c.artificialAnalysis.intelligence_index ?? 0;
    if (score > bestScore && score >= 25) {
      bestScore = score;
      selected.set(c.upstreamModelKey, c);
    }
  }

  return Array.from(selected.values()).sort(
    (a, b) =>
      (b.artificialAnalysis.intelligence_index ?? 0) -
      (a.artificialAnalysis.intelligence_index ?? 0)
  );
}

export function normalizeOpenRouterEndpointList(
  rawPayload: unknown
): OfficialEndpointInfo[] {
  if (!rawPayload || typeof rawPayload !== "object") return [];
  const data = (rawPayload as Record<string, unknown>).data as
    | Record<string, unknown>
    | undefined;
  const endpoints = Array.isArray(data?.endpoints)
    ? (data!.endpoints as Array<Record<string, unknown>>)
    : [];

  return endpoints
    .map((ep): OfficialEndpointInfo => {
      const pricing = (ep.pricing ?? {}) as Record<string, unknown>;
      const tc = ep.supports_tool_choice as Record<string, unknown> | undefined;
      return {
        providerName:
          typeof ep.provider_name === "string" && ep.provider_name.trim()
            ? ep.provider_name.trim()
            : typeof ep.tag === "string"
              ? ep.tag
              : "Unknown",
        tag: typeof ep.tag === "string" ? ep.tag : "",
        serviceTier: typeof ep.service_tier === "string" ? ep.service_tier : null,
        quantization:
          typeof ep.quantization === "string" && ep.quantization !== "unknown"
            ? ep.quantization
            : null,
        contextLength: parsePosInt(ep.context_length),
        maxCompletionTokens: parsePosInt(ep.max_completion_tokens),
        inputPer1M: parseDecimalPerTokenToPer1M(pricing.prompt),
        outputPer1M: parseDecimalPerTokenToPer1M(pricing.completion),
        cacheReadPer1M: parseDecimalPerTokenToPer1M(pricing.input_cache_read),
        cacheWritePer1M: parseDecimalPerTokenToPer1M(pricing.input_cache_write),
        uptime30mPct: parsePercent(ep.uptime_last_30m),
        uptime1dPct: parsePercent(ep.uptime_last_1d),
        latencyMs: parsePercentileBlock(ep.latency_last_30m),
        throughputTps: parsePercentileBlock(ep.throughput_last_30m),
        supportsImplicitCaching: Boolean(ep.supports_implicit_caching),
        supportsToolChoice: Boolean(tc && (tc.auto || tc.required || tc.function)),
      };
    })
    .slice(0, 12);
}

export interface NormalizedOpenRouterEndpoint {
  upstreamModelKey: string;
  upstreamProvider: string;
  metrics: ModelSnapshotMetrics;
  channelInputUsdPer1M: number | null;
  channelOutputUsdPer1M: number | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  rawTrimmed: Record<string, unknown>;
}

/**
 * Selects the exact first-party official endpoint for the given vendor,
 * strictly rejecting Bedrock, Azure, Vertex, fast/ultrafast/flex/priority resellers.
 */
export function normalizeOpenRouterEndpoints(
  rawPayload: unknown,
  modelVendor: string,
  upstreamModelKey: string
): NormalizedOpenRouterEndpoint | null {
  if (!rawPayload || typeof rawPayload !== "object") return null;
  const data = (rawPayload as Record<string, unknown>).data as
    | Record<string, unknown>
    | undefined;
  const endpoints = Array.isArray(data?.endpoints)
    ? (data!.endpoints as Array<Record<string, unknown>>)
    : [];

  const allowedTags = OFFICIAL_OPENROUTER_TAGS[modelVendor.trim().toLowerCase()];
  if (!allowedTags) return null;

  const matched = endpoints
    .filter((ep) => {
      const tag = typeof ep.tag === "string" ? ep.tag.trim().toLowerCase() : "";
      return allowedTags.includes(tag);
    })
    .sort((a, b) => {
      const a1d = parsePercent(a.uptime_last_1d) !== null ? 0 : 1;
      const b1d = parsePercent(b.uptime_last_1d) !== null ? 0 : 1;
      if (a1d !== b1d) return a1d - b1d;
      const a30 = parsePercent(a.uptime_last_30m) !== null ? 0 : 1;
      const b30 = parsePercent(b.uptime_last_30m) !== null ? 0 : 1;
      if (a30 !== b30) return a30 - b30;
      return (
        String(a.tag ?? "").localeCompare(String(b.tag ?? "")) ||
        String(a.name ?? "").localeCompare(String(b.name ?? ""))
      );
    });

  if (matched.length === 0) return null;
  const ep = matched[0];
  const tag = String(ep.tag).trim().toLowerCase();

  // OpenRouter latency_last_30m / throughput_last_30m: only populate if explicit object percentiles
  // Never invent P95 from P90/P99; never fabricate TTFT if upstream is null.
  const lat = parsePercentileBlock(ep.latency_last_30m);
  const tps = parsePercentileBlock(ep.throughput_last_30m);

  // OpenRouter latency_last_30m values are in milliseconds (e.g. p50/p75/p90/p95/p99)
  // when present, representing time-to-first-token (first chunk latency).
  const metrics = ModelSnapshotMetricsSchema.parse({
    ttftP50Ms: lat.p50 ?? null,
    ttftP75Ms: lat.p75 ?? null,
    ttftP90Ms: lat.p90 ?? null,
    ttftP95Ms: lat.p95 ?? null,
    ttftP99Ms: lat.p99 ?? null,
    tpsP50: tps.p50 ?? null,
    tpsP95: tps.p95 ?? null,
    uptime30mPct: parsePercent(ep.uptime_last_30m),
    uptime1dPct: parsePercent(ep.uptime_last_1d),
  });

  const pricing = (ep.pricing ?? {}) as Record<string, unknown>;

  return {
    upstreamModelKey,
    upstreamProvider: tag,
    metrics,
    channelInputUsdPer1M: parseDecimalPerTokenToPer1M(pricing.prompt),
    channelOutputUsdPer1M: parseDecimalPerTokenToPer1M(pricing.completion),
    contextWindow: parsePosInt(ep.context_length),
    maxOutputTokens: parsePosInt(ep.max_completion_tokens),
    rawTrimmed: {},
  };
}

/* ============================================================================
 * 4. LiteLLM pricing normalizer
 * ============================================================================ */

export interface NormalizedLiteLlmPricing {
  upstreamModelKey: string;
  inputUsdPer1M: number | null;
  outputUsdPer1M: number | null;
  cacheReadUsdPer1M: number | null;
  cacheWriteUsdPer1M: number | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  rawTrimmed: Record<string, unknown>;
}

export function normalizeLiteLlmEntry(
  rawEntry: unknown,
  upstreamModelKey: string
): NormalizedLiteLlmPricing | null {
  if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
    return null;
  }
  const e = rawEntry as Record<string, unknown>;
  const inputUsdPer1M = parseDecimalPerTokenToPer1M(e.input_cost_per_token);
  const outputUsdPer1M = parseDecimalPerTokenToPer1M(e.output_cost_per_token);
  const cacheReadUsdPer1M = parseDecimalPerTokenToPer1M(
    e.cache_read_input_token_cost
  );
  const cacheWriteUsdPer1M = parseDecimalPerTokenToPer1M(
    e.cache_creation_input_token_cost
  );
  const contextWindow = parsePosInt(e.max_input_tokens ?? e.max_tokens);
  const maxOutputTokens = parsePosInt(e.max_output_tokens);

  return {
    upstreamModelKey,
    inputUsdPer1M,
    outputUsdPer1M,
    cacheReadUsdPer1M,
    cacheWriteUsdPer1M,
    contextWindow,
    maxOutputTokens,
    rawTrimmed: {},
  };
}

/* ============================================================================
 * 5. LLMStatus normalizer (vendor_current + vendor_daily + incidents)
 * ============================================================================ */

function sanitizePlainText(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

function parseIsoOrNull(val: unknown): string | null {
  if (typeof val !== "string" || !val.trim()) return null;
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export interface NormalizedLlmStatusCurrent {
  vendorKey: LlmStatusVendorKey;
  sourceAt: string | null;
  updatedAt: string | null;
  latencySemantics: "api_probe" | "unspecified";
  description: string | null;
  metrics: VendorCurrentMetrics;
  incidents: OfficialIncident[] | null;
  incidents30dComplete: boolean;
  incidentCoverage: Omit<VendorIncidentCoverage, "collectedAt" | "stale"> | null;
  budgetExceeded: boolean;
  warnings: string[];
  rawPayload: Record<string, unknown>;
}

export function normalizeLlmStatusCurrent(
  rawPayload: unknown,
  vendorKey: LlmStatusVendorKey
): NormalizedLlmStatusCurrent | null {
  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    return null;
  }
  const root = rawPayload as Record<string, unknown>;
  const updatedAt = parseIsoOrNull(root.updatedAt);

  // providers may be an object keyed by vendorKey (live shape) or an array
  let provObj: Record<string, unknown> | null = null;
  if (root.providers && typeof root.providers === "object") {
    if (Array.isArray(root.providers)) {
      provObj =
        (root.providers as Array<Record<string, unknown>>).find(
          (p) => p?.id === vendorKey
        ) ?? null;
    } else {
      const candidate = (root.providers as Record<string, unknown>)[vendorKey];
      if (candidate && typeof candidate === "object") {
        provObj = candidate as Record<string, unknown>;
      }
    }
  }
  if (!provObj) return null;

  const rawStatus =
    typeof provObj.status === "string" ? provObj.status.trim().toLowerCase() : "";
  const vendorStatus: VendorStatus =
    rawStatus === "operational" ||
    rawStatus === "degraded" ||
    rawStatus === "outage"
      ? rawStatus
      : "unknown";

  const latency =
    typeof provObj.latency === "number" &&
    Number.isFinite(provObj.latency) &&
    provObj.latency >= 0
      ? Math.round(provObj.latency)
      : null;

  const checkedAt = parseIsoOrNull(provObj.checkedAt);
  const description = sanitizePlainText(provObj.description, 300) || null;
  const latencySemantics: "api_probe" | "unspecified" =
    vendorKey === "gemini" ? "unspecified" : "api_probe";

  // Incidents processing (global 50-item list filtered by vendorKey, deduped by id)
  let incidents: OfficialIncident[] | null = null;
  let incidents30dCount: number | null = null;
  let incidents30dComplete = false;
  let incidentCoverage: Omit<
    VendorIncidentCoverage,
    "collectedAt" | "stale"
  > | null = null;
  const warnings: string[] = [];

  if (Array.isArray(root.incidents) && updatedAt) {
    const rawIncidents = root.incidents as Array<unknown>;
    const updatedMs = new Date(updatedAt).getTime();
    const windowStartIso = new Date(updatedMs - 30 * 86_400_000).toISOString();
    const windowStartMs = updatedMs - 30 * 86_400_000;
    const retentionFloorMs = updatedMs - RETENTION_MS;

    let validGlobalTimes = true;
    let oldestReturnedMs: number | null = null;
    const deduped = new Map<string, OfficialIncident>();

    for (const item of rawIncidents) {
      if (!item || typeof item !== "object") {
        validGlobalTimes = false;
        continue;
      }
      const inc = item as Record<string, unknown>;
      const startedAt = parseIsoOrNull(inc.startedAt);
      if (!startedAt) {
        validGlobalTimes = false;
        continue;
      }
      const startMs = new Date(startedAt).getTime();
      if (oldestReturnedMs === null || startMs < oldestReturnedMs) {
        oldestReturnedMs = startMs;
      }

      if (inc.providerId !== vendorKey) continue;
      const id = typeof inc.id === "string" ? inc.id.trim() : "";
      if (!id || Buffer.byteLength(id, "utf8") > MAX_INCIDENT_ID_UTF8_BYTES) {
        validGlobalTimes = false;
        warnings.push(`${vendorKey}:incident_id_invalid`);
        continue;
      }
      const st = inc.status === "outage" ? "outage" : inc.status === "degraded" ? "degraded" : null;
      if (!st) {
        validGlobalTimes = false;
        continue;
      }
      if (deduped.has(id)) continue;

      const endedAt = parseIsoOrNull(inc.endedAt);
      const durationSeconds =
        typeof inc.duration === "number" &&
        Number.isFinite(inc.duration) &&
        inc.duration >= 0
          ? Math.round(inc.duration)
          : null;
      const peakLatencyMs =
        typeof inc.peakLatency === "number" &&
        Number.isFinite(inc.peakLatency) &&
        inc.peakLatency >= 0
          ? Math.round(inc.peakLatency)
          : null;

      deduped.set(id, {
        id,
        vendorKey,
        status: st,
        startedAt,
        endedAt,
        durationSeconds,
        peakLatencyMs,
        description: sanitizePlainText(inc.description, 2000),
        url: `https://llmstatus.net/${encodeURIComponent(vendorKey)}/incidents/${encodeURIComponent(id)}`,
      });
    }

    // 1. Compute coverage & 30d count over full returned list first
    const allSorted = Array.from(deduped.values()).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    );

    const returnedCount = rawIncidents.length;
    const oldestReturnedAt =
      oldestReturnedMs !== null ? new Date(oldestReturnedMs).toISOString() : null;

    if (validGlobalTimes) {
      const truncated =
        returnedCount >= 50 &&
        (oldestReturnedMs === null || oldestReturnedMs > windowStartMs);
      incidents30dComplete = !truncated;
      incidents30dCount = allSorted.filter((inc) => {
        const t = new Date(inc.startedAt).getTime();
        return t >= windowStartMs && t <= updatedMs;
      }).length;
    } else {
      incidents30dComplete = false;
      incidents30dCount = null;
    }

    // 2. Store ONLY incidents that started strictly within the last 90 days (§4.2.1)
    incidents = allSorted.filter((inc) => {
      const t = new Date(inc.startedAt).getTime();
      return t > retentionFloorMs;
    });

    incidentCoverage = {
      sourceLimit: 50,
      returnedCount,
      oldestReturnedAt,
      windowStart: windowStartIso,
      windowEnd: updatedAt,
      sourceAt: updatedAt,
      sourceId: "llmstatus",
      sourceUrl: "https://llmstatus.net/api/status?daily=0",
    };
  }

  let budgetExceeded = false;
  let storedRawPayload: Record<string, unknown> = {
    description,
    latencySemantics,
    updatedAt,
    incidents,
    incidents30dComplete,
    incidentCoverage,
  };

  // Enforce §4.2.1 per-row budget (524,288 B): never silently truncate and claim complete
  if (
    Buffer.byteLength(JSON.stringify(storedRawPayload), "utf8") >
    VENDOR_CURRENT_ROW_BUDGET_BYTES
  ) {
    budgetExceeded = true;
    warnings.push(`${vendorKey}:vendor_current_row_budget_exceeded`);
    incidents = null;
    incidents30dComplete = false;
    incidents30dCount = null;
    storedRawPayload = {
      description,
      latencySemantics,
      updatedAt,
      incidents: null,
      incidents30dComplete: false,
      incidentCoverage,
    };
  }

  const metrics = VendorCurrentMetricsSchema.parse({
    vendorStatus,
    vendorProbeLatencyMs: latency,
    incidents30dCount,
  });

  return {
    vendorKey,
    sourceAt: checkedAt,
    updatedAt,
    latencySemantics,
    description,
    metrics,
    incidents,
    incidents30dComplete,
    incidentCoverage,
    budgetExceeded,
    warnings,
    rawPayload: storedRawPayload,
  };
}

export interface NormalizedLlmStatusDaily {
  vendorKey: LlmStatusVendorKey;
  utcToday: string;
  utcYesterday: string;
  missingYesterday: boolean;
  metrics: VendorDailyMetrics;
  dailyCoverage: Record<"7d" | "30d" | "90d", VendorWindowCoverage>;
  warnings: string[];
  rawPayload: Record<string, unknown>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftUtcDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function utcDateStr(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Aggregates LLMStatus daily points strictly over completed UTC days [D-N, D)
 * using weighted `100 * sum(operational) / sum(checks)`.
 * Rejects today (>= D), duplicate dates, checks <= 0, operational < 0, operational > checks.
 * Publishes N-day uptime ONLY when coverageDays === N.
 */
export function normalizeLlmStatusDaily(
  rawPayload: unknown,
  vendorKey: LlmStatusVendorKey,
  now: Date
): NormalizedLlmStatusDaily | null {
  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    return null;
  }
  const root = rawPayload as Record<string, unknown>;
  const providers = root.providers as Record<string, unknown> | undefined;
  if (!providers || typeof providers !== "object" || Array.isArray(providers)) {
    return null;
  }
  const rawArr = providers[vendorKey];
  if (!Array.isArray(rawArr)) return null;

  const today = utcDateStr(now);
  const yesterday = shiftUtcDate(today, -1);
  const warnings: string[] = [];

  const seenDates = new Set<string>();
  const validDays: Array<{ date: string; checks: number; operational: number }> =
    [];

  for (const item of rawArr) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      warnings.push(`${vendorKey}: invalid daily item`);
      continue;
    }
    const row = item as Record<string, unknown>;
    const date = typeof row.date === "string" ? row.date.trim() : "";
    if (!DATE_RE.test(date)) {
      warnings.push(`${vendorKey}: invalid date ${String(row.date)}`);
      continue;
    }
    // Completed UTC days only: strictly before today (D)
    if (date >= today) continue;
    if (seenDates.has(date)) {
      warnings.push(`${vendorKey}: duplicate date ${date}`);
      continue;
    }
    const checks = row.checks;
    const operational = row.operational;
    if (
      typeof checks !== "number" ||
      typeof operational !== "number" ||
      !Number.isInteger(checks) ||
      !Number.isInteger(operational) ||
      checks <= 0 ||
      operational < 0 ||
      operational > checks
    ) {
      warnings.push(`${vendorKey}: invalid counts on ${date}`);
      continue;
    }
    seenDates.add(date);
    validDays.push({ date, checks, operational });
  }

  validDays.sort((a, b) => a.date.localeCompare(b.date));
  const missingYesterday = !seenDates.has(yesterday);

  const calcWindow = (
    n: 7 | 30 | 90
  ): { pct: number | null; coverage: VendorWindowCoverage } => {
    const startDate = shiftUtcDate(today, -n);
    const inWin = validDays.filter((d) => d.date >= startDate && d.date < today);
    let sumChecks = 0;
    let sumOp = 0;
    for (const d of inWin) {
      sumChecks += d.checks;
      sumOp += d.operational;
    }
    const coverageDays = inWin.length;
    const pct =
      coverageDays === n && sumChecks > 0
        ? Math.round((sumOp / sumChecks) * 100 * 10000) / 10000
        : null;
    return {
      pct,
      coverage: {
        windowStart: `${startDate}T00:00:00.000Z`,
        windowEnd: `${today}T00:00:00.000Z`,
        coverageDays,
        expectedDays: n,
        checks: sumChecks,
      },
    };
  };

  const w7 = calcWindow(7);
  const w30 = calcWindow(30);
  const w90 = calcWindow(90);

  const metrics = VendorDailyMetricsSchema.parse({
    uptime7dPct: w7.pct,
    uptime30dPct: w30.pct,
    uptime90dPct: w90.pct,
  });

  const dailyCoverage: Record<"7d" | "30d" | "90d", VendorWindowCoverage> = {
    "7d": w7.coverage,
    "30d": w30.coverage,
    "90d": w90.coverage,
  };

  return {
    vendorKey,
    utcToday: today,
    utcYesterday: yesterday,
    missingYesterday,
    metrics,
    dailyCoverage,
    warnings,
    rawPayload: {
      dailyCoverage,
    },
  };
}

export type { OfficialSource };
