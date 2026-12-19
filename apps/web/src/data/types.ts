export type ModelId =
  | "claude-opus-5-5"
  | "claude-fable-5-2"
  | "gpt-6-2-sol"
  | "gpt-6-2-astra"
  | "gemini-4-neon";

export interface BenchmarkModel {
  id: ModelId;
  name: string;
  shortName: string;
  vendor: "Anthropic" | "OpenAI" | "Google";
  contextWindow: string;
  officialInputRmbPer1M: number;
  officialOutputRmbPer1M: number;
  officialBlendedRmbPer1M: number;
  officialTtftMs: number;
  officialTps: number;
  supportsThinking: boolean;
  supportsPromptCache: boolean;
}

export type ChannelType = "official" | "pure-official" | "hybrid" | "reverse-pool";

export type CapabilityStatus = "verified" | "partial" | "unsupported";

export type SortPreset = "overall" | "coding" | "cn-latency" | "value";

export interface ModelMetric {
  supported: boolean;
  fidelityScore: number; // 0-100, compared to Official Direct (100)
  fidelityDelta: number; // e.g., -0.4%
  downgradeAlert?: string;
  ttftP50Ms: number;
  ttftP95Ms: number;
  tps: number;
  itlJitterMs: number; // Inter-token latency std dev
  uptime30d: number; // e.g. 99.82
  uptime7d: number;
  effectivePriceRmbPer1M: number; // Blended 3:1 input/output real cost in RMB
  officialDiscountRatio: number; // e.g., 0.88 means 8.8折 vs official, 1.05 means +5%
  announcedMultiplier: string; // e.g. "¥5.8/刀 · 1x"
  billingDeviationPct: number; // +0.3% means nearly exact, +9.4% means over-reporting tokens
  promptCacheHitRate: number; // 0-100, 0 if unsupported
  promptCacheSpeedupPct: number; // e.g. 46% faster TTFT on cached turn
  sparkline24h: number[]; // 24 hourly TTFT ms readings
  tps24h: number[]; // 24 hourly TPS readings
  uptimeDaily30d: number[]; // 30 daily uptime percentages
}

export interface RegionLatency {
  region: "北京" | "上海" | "广州" | "香港" | "新加坡" | "美西";
  code: string;
  ttftMs: number;
  lossPct: number;
}

export interface ErrorBreakdown {
  ok200: number;
  rateLimit429: number;
  upstream5xx: number;
  protocol400: number;
  truncatedOrEmpty: number;
}

export interface CapabilityAudit {
  openaiChat: { status: CapabilityStatus; note: string };
  openaiResponses: { status: CapabilityStatus; note: string };
  anthropicNative: { status: CapabilityStatus; note: string };
  geminiNative: { status: CapabilityStatus; note: string };
  promptCaching: { status: CapabilityStatus; note: string; hitRate?: number };
  toolCalling: { status: CapabilityStatus; note: string };
  structuredOutput: { status: CapabilityStatus; note: string };
  extendedThinking: { status: CapabilityStatus; note: string };
  visionAndPdf: { status: CapabilityStatus; note: string };
  streamingSmoothness: { status: CapabilityStatus; note: string };
  billingHonesty: { status: CapabilityStatus; note: string };
}

export interface ProbeTrace {
  id: string;
  timestamp: string;
  node: string;
  modelId: ModelId;
  tier: "L1" | "L2" | "L3";
  status: "PASS" | "WARN" | "FAIL";
  httpCode: number;
  dnsTlsMs: number;
  ttftMs: number;
  streamDurationMs: number;
  tps: number;
  itlJitterMs: number;
  cacheHit: boolean;
  fidelityCheck?: string;
  usageReported: number;
  usageTokenizer: number;
  summary: string;
}

export interface RelayProvider {
  id: string;
  slug: string;
  name: string;
  shortTag: string;
  isBaseline?: boolean;
  website: string;
  foundedMonths: number;
  channelType: ChannelType;
  channelLabel: string;
  cnDirectOptimized: boolean;
  invoiceSupported: boolean;
  billingMode: "按量计费" | "按量 + 分组倍率" | "按量 / 按次可选";
  summary: string;
  highlights: string[];
  riskFlags: string[];
  overallScore: number;
  codingScore: number;
  cnLatencyScore: number;
  valueScore: number;
  concurrencySuccessAt10: number; // % success under 10 concurrent requests
  regionLatencies: RegionLatency[];
  errorBreakdown: ErrorBreakdown;
  capabilities: CapabilityAudit;
  models: Record<ModelId, ModelMetric>;
  recentTraces: ProbeTrace[];
}
