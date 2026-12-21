export type MetricStatus =
  | "measured"
  | "unmeasured"
  | "insufficient_samples"
  | "unsupported";

export type CapabilityStatus =
  | "inconclusive"
  | "miss"
  | "verified"
  | "partial"
  | "unsupported"
  | "unmeasured";

export type ProtocolKey =
  | "openaiChat"
  | "openaiResponses"
  | "anthropicNative"
  | "geminiNative";

export type CapabilityKey =
  | ProtocolKey
  | "promptCaching"
  | "toolCalling"
  | "structuredOutput"
  | "extendedThinking"
  | "streamingSmoothness";

export type Scenario =
  | "heartbeat"
  | "stream"
  | "code"
  | "reasoning"
  | "instructions"
  | "native"
  | "tools"
  | "structured"
  | "cache"
  | "thinking";

export type TaskSource = "scheduled" | "manual";

export type Leg = "relay";

export type Outcome =
  | "ok"
  | "rate_limit"
  | "upstream_error"
  | "protocol_error"
  | "truncated"
  | "timeout"
  | "network_error"
  | "invalid_probe";

export type ChannelType = "pure-official" | "hybrid" | "reverse-pool";

export type SourceKind = "station" | "editor" | "official";

export type ExternalSourceId = "openrouter" | "litellm" | "llmstatus";

export type LlmStatusVendorKey = "openai" | "anthropic" | "gemini";

export type VendorStatus = "operational" | "degraded" | "outage" | "unknown";

export type DisplayCurrency = "CNY" | "USD";

export type OfficialModelMetricKey =
  | "ttftP50Ms"
  | "ttftP75Ms"
  | "ttftP90Ms"
  | "ttftP95Ms"
  | "ttftP99Ms"
  | "tpsP50"
  | "tpsP95"
  | "uptime30mPct"
  | "uptime1dPct"
  | "inputUsdPer1M"
  | "outputUsdPer1M"
  | "cacheReadUsdPer1M"
  | "cacheWriteUsdPer1M"
  | "channelInputUsdPer1M"
  | "channelOutputUsdPer1M"
  | "contextWindow"
  | "maxOutputTokens";

export type OfficialVendorMetricKey =
  | "vendorProbeLatencyMs"
  | "uptime7dPct"
  | "uptime30dPct"
  | "uptime90dPct"
  | "incidents30dCount";

export interface OfficialDatum {
  value: number;
  unit: "ms" | "tok/s" | "percent" | "USD/1M" | "CNY/1M" | "tokens" | "count";
  collectedAt: string;
  sourceAt: string | null;
  windowLabel: string | null;
  sampleCount: number | null;
  sourceId: ExternalSourceId;
  sourceUrl: string;
  upstreamModelKey: string;
  upstreamProvider: string | null;
  stale: boolean;
  scope: "model" | "vendor";
  measurementKind:
    | "platform_endpoint"
    | "catalog"
    | "vendor_probe"
    | "vendor_daily"
    | "vendor_incident";
}

export interface VendorCurrentMeta {
  collectedAt: string;
  sourceAt: string | null;
  sourceId: "llmstatus";
  sourceUrl: string;
  stale: boolean;
  description?: string | null;
}

export interface VendorWindowCoverage {
  windowStart: string;
  windowEnd: string;
  coverageDays: number;
  expectedDays: 7 | 30 | 90;
  checks: number;
}

export interface OfficialIncident {
  id: string;
  vendorKey: LlmStatusVendorKey;
  status: "degraded" | "outage";
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  peakLatencyMs: number | null;
  description: string;
  url: string;
}

export interface VendorIncidentCoverage {
  sourceLimit: 50;
  returnedCount: number;
  oldestReturnedAt: string | null;
  windowStart: string;
  windowEnd: string;
  collectedAt: string;
  sourceAt: string | null;
  sourceId: "llmstatus";
  sourceUrl: string;
  stale: boolean;
}

export interface OfficialVendorData {
  scope: "vendor";
  vendorKey: LlmStatusVendorKey;
  vendorStatus: VendorStatus | null;
  latencySemantics: "api_probe" | "unspecified";
  metrics: Partial<Record<OfficialVendorMetricKey, OfficialDatum>>;
  current: VendorCurrentMeta | null;
  dailyCoverage: Record<"7d" | "30d" | "90d", VendorWindowCoverage> | null;
  incidents: OfficialIncident[] | null;
  incidents30dComplete: boolean;
  incidentCoverage: VendorIncidentCoverage | null;
}

export interface OfficialModelPricingTier {
  minPromptTokens: number;
  inputPer1M: number | null;
  outputPer1M: number | null;
  cacheReadPer1M: number | null;
  cacheWritePer1M: number | null;
}

export interface OfficialDesignArenaScore {
  arena: string;
  category: string;
  elo: number;
  winRate: number | null;
  rank: number | null;
}

export interface OfficialEndpointInfo {
  providerName: string;
  tag: string;
  serviceTier: string | null;
  quantization: string | null;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  inputPer1M: number | null;
  outputPer1M: number | null;
  cacheReadPer1M: number | null;
  cacheWritePer1M: number | null;
  uptime30mPct: number | null;
  uptime1dPct: number | null;
  latencyMs: Partial<Record<"p50" | "p75" | "p90" | "p95" | "p99", number>>;
  throughputTps: Partial<Record<"p50" | "p75" | "p90" | "p95" | "p99", number>>;
  supportsImplicitCaching: boolean;
  supportsToolChoice: boolean;
}

export interface OfficialModelProfile {
  upstreamId: string;
  canonicalSlug: string | null;
  description: string | null;
  createdAt: string | null;
  inputModalities: string[];
  outputModalities: string[];
  tokenizer: string | null;
  isModerated: boolean | null;
  isOpenWeight: boolean | null;
  supportedParameters: string[];
  apiEndpoints: string[];
  reasoning: {
    mandatory: boolean;
    defaultEnabled: boolean;
    supportedEfforts: string[];
    defaultEffort: string | null;
  } | null;
  cacheWrite1hPer1M: number | null;
  webSearchPer1K: number | null;
  pricingTiers: OfficialModelPricingTier[];
  artificialAnalysis: Record<string, number>;
  designArena: OfficialDesignArenaScore[];
  endpoints: OfficialEndpointInfo[];
  collectedAt: string | null;
}

export interface OfficialModelSummary {
  modelId: string;
  updatedAt: string | null;
  availability: "available" | "partial" | "unavailable" | "stale";
  metrics: Partial<Record<OfficialModelMetricKey, OfficialDatum>>;
  vendorData: OfficialVendorData | null;
  profile?: OfficialModelProfile | null;
}

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  cachedReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
}

export interface Metric {
  value: number | null;
  status: MetricStatus;
  windowStart: string;
  windowEnd: string;
  sampleCount: number;
  planned: number;
  sent: number;
}

export interface UptimeDailyPoint {
  date: string;
  rate: Metric;
}

export interface UptimeHourlyPoint {
  /** Shanghai hour label, e.g. "2026-12-15 20:00" */
  hour: string;
  rate: Metric;
}

export interface StreamDailyPoint {
  timingInsufficient?: boolean;
  date: string;
  tps: Metric;
  itlJitterMs: Metric;
}

export interface LegMetrics {
  ttftP50Ms: Metric;
  ttftP95Ms: Metric;
  uptime24h?: Metric;
  uptime7d: Metric;
  uptime30d: Metric;
  uptimeWindow?: Metric;
  uptimeWindowDays?: number;
  uptimeHourly24h?: UptimeHourlyPoint[];
  uptimeDaily30d: UptimeDailyPoint[];
  streamDaily: StreamDailyPoint[];
  errors7d: Partial<Record<Outcome, number>>;
}

export interface Capability {
  key: CapabilityKey;
  protocol: string;
  status: CapabilityStatus;
  checkedAt: string | null;
  note: string;
  evidenceIds: string[];
  thinking?: { correct: number; answered: number; evidence: number };
  confirmedCacheHits?: number;
  cachedReadTokens?: number | null;
  speedupPct?: number | null;
  chargeVerified?: boolean;
}

export interface Trace {
  id: string;
  pairId: string;
  scenario: Scenario;
  step: number;
  source: TaskSource;
  leg: Leg;
  at: string;
  outcome: Outcome;
  httpCode: number | null;
  ttftMs: number | null;
  usage: Usage | null;
  summary: string;
}

export interface ListedPrice {
  modelId: string | null;
  planLabel: string;
  currency: string;
  unit: "per1mTokens" | "perRequest";
  inputAmount: string | null;
  outputAmount: string | null;
  cacheInputAmount?: string | null;
  requestAmount: string | null;
  sourceUrl: string;
  checkedAt: string;
}

export interface PublicModel {
  id: string;
  displayName: string;
  shortName: string;
  vendor: string;
  homeVisible: boolean;
  displayOrder: number;
}

export interface PublicStation {
  slug: string;
  name: string;
  websiteUrl: string | null;
  channelType: ChannelType;
  channelLabel: string | null;
  summary: string | null;
  highlights: string[];
  sourceKind: SourceKind;
  prices: ListedPrice[];
  modelIds: string[];
  /** Composite station score in [90, 100] (not a percentage), null when unmeasured. */
  overallScore?: number | null;
}

export interface LatencyRankEligible {
  p50: boolean;
  p95: boolean;
}

export interface FidelityMetric extends Metric {
  /** Equal-weight mean pass rate of judged scenarios, before calibration. */
  macroPassRatePct?: number;
}

export interface Observation {
  stationSlug: string;
  modelId: string;
  relay: LegMetrics;
  fidelityScore?: FidelityMetric;
  latencyRankEligible: LatencyRankEligible;
  capabilities: Capability[];
  recentTraces: Trace[];
}

export interface SnapshotStats {
  monitoredStations: number;
  modelCount: number;
  probes24h: number;
}

export interface Snapshot {
  schemaVersion: 2;
  snapshotId: string;
  asOf: string;
  methodVersion: string;
  region: string;
  displayCurrency?: DisplayCurrency;
  stats: SnapshotStats;
  models: PublicModel[];
  stations: PublicStation[];
  observations: Observation[];
  officialModels: OfficialModelSummary[];
}

export interface SnapshotResponse {
  snapshot: Snapshot | null;
}

export const OFFICIAL_DIRECT_SLUG = "official-direct";

/** Primary homepage uptime window in days (change to 15 or 30 later in one place). */
export const UPTIME_WINDOW_DAYS = 7;

export const MIN_UPTIME_SAMPLES = 6;

export const METRIC_STATUS_LABELS: Record<MetricStatus, string> = {
  measured: "已测",
  unmeasured: "未测",
  insufficient_samples: "样本不足",
  unsupported: "已核验不支持",
};

export const CAPABILITY_STATUS_LABELS: Record<CapabilityStatus, string> = {
  verified: "已验证",
  inconclusive: "证据不足",
  miss: "未见命中",
  partial: "部分核验",
  unsupported: "已核验不支持",
  unmeasured: "未测",
};

export const PUBLIC_CAPABILITY_KEYS: readonly CapabilityKey[] = [
  "openaiChat",
  "openaiResponses",
  "anthropicNative",
  "geminiNative",
  "promptCaching",
  "toolCalling",
  "structuredOutput",
  "extendedThinking",
  "streamingSmoothness",
] as const;

export const PROTOCOL_KEYS: readonly ProtocolKey[] = [
  "openaiChat",
  "openaiResponses",
  "anthropicNative",
  "geminiNative",
] as const;

export const DEFAULT_PROTOCOL_ROUTES: Record<ProtocolKey, string> = {
  openaiChat: "/v1/chat/completions",
  openaiResponses: "/v1/responses",
  anthropicNative: "/v1/messages",
  geminiNative: "/v1beta/models/{model}:generateContent",
};

export const VENDOR_STATUS_LABELS: Record<VendorStatus, string> = {
  operational: "运行正常",
  degraded: "性能下降",
  outage: "服务中断",
  unknown: "状态未知",
};
