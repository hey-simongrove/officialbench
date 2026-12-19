import {
  BenchmarkModel,
  CapabilityAudit,
  ModelId,
  ModelMetric,
  ProbeTrace,
  RelayProvider,
} from "./types";

export const BENCHMARK_MODELS: BenchmarkModel[] = [
  {
    id: "claude-opus-5-5",
    name: "Claude Opus 5.5",
    shortName: "Opus 5.5",
    vendor: "Anthropic",
    contextWindow: "200K",
    officialInputRmbPer1M: 108.0,
    officialOutputRmbPer1M: 540.0,
    officialBlendedRmbPer1M: 216.0,
    officialTtftMs: 560,
    officialTps: 52.6,
    supportsThinking: true,
    supportsPromptCache: true,
  },
  {
    id: "claude-fable-5-2",
    name: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    vendor: "Anthropic",
    contextWindow: "200K",
    officialInputRmbPer1M: 21.6,
    officialOutputRmbPer1M: 108.0,
    officialBlendedRmbPer1M: 43.2, // 3:1 input:output blended
    officialTtftMs: 410,
    officialTps: 78.4,
    supportsThinking: true,
    supportsPromptCache: true,
  },
  {
    id: "gpt-6-2-sol",
    name: "GPT-6.2 Sol",
    shortName: "GPT-6.2 Sol",
    vendor: "OpenAI",
    contextWindow: "400K",
    officialInputRmbPer1M: 9.0,
    officialOutputRmbPer1M: 72.0,
    officialBlendedRmbPer1M: 24.75,
    officialTtftMs: 490,
    officialTps: 84.2,
    supportsThinking: true,
    supportsPromptCache: true,
  },
  {
    id: "gpt-6-2-astra",
    name: "GPT-6.2 Astra",
    shortName: "GPT-6.2 Astra",
    vendor: "OpenAI",
    contextWindow: "1M",
    officialInputRmbPer1M: 14.4,
    officialOutputRmbPer1M: 57.6,
    officialBlendedRmbPer1M: 25.2,
    officialTtftMs: 360,
    officialTps: 94.5,
    supportsThinking: false,
    supportsPromptCache: true,
  },
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    shortName: "Gemini 4 Neon",
    vendor: "Google",
    contextWindow: "1M",
    officialInputRmbPer1M: 9.0,
    officialOutputRmbPer1M: 72.0,
    officialBlendedRmbPer1M: 24.75,
    officialTtftMs: 520,
    officialTps: 88.0,
    supportsThinking: true,
    supportsPromptCache: true,
  },
];

export const MODEL_MAP: Record<ModelId, BenchmarkModel> = Object.fromEntries(
  BENCHMARK_MODELS.map((m) => [m.id, m])
) as Record<ModelId, BenchmarkModel>;

// Deterministic pseudo-random series generator so SSR/CSR match identically
function make24hTtft(base: number, peakBoost: number, seed: number): number[] {
  const result: number[] = [];
  for (let h = 0; h < 24; h++) {
    // Peak hours in China: 10-12, 14-18, 20-23
    const peakFactor =
      (h >= 10 && h <= 12) || (h >= 14 && h <= 18) || (h >= 20 && h <= 23)
        ? 1
        : h >= 1 && h <= 6
          ? -0.18
          : 0.2;
    const wave = Math.sin((h + seed * 1.7) * 0.85) * 0.08 + Math.cos((h * 1.3 + seed) * 0.6) * 0.05;
    const val = Math.round(base * (1 + wave) + Math.max(0, peakFactor) * peakBoost);
    result.push(Math.max(180, val));
  }
  return result;
}

function make24hTps(base: number, peakDrop: number, seed: number): number[] {
  const result: number[] = [];
  for (let h = 0; h < 24; h++) {
    const peakFactor =
      (h >= 10 && h <= 12) || (h >= 14 && h <= 18) || (h >= 20 && h <= 23) ? 1 : 0.15;
    const wave = Math.cos((h + seed * 1.1) * 0.7) * 0.04;
    const val = Number((base * (1 + wave) - peakFactor * peakDrop).toFixed(1));
    result.push(Math.max(15, val));
  }
  return result;
}

function make30dUptime(avg: number, seed: number, dips: number[] = []): number[] {
  const result: number[] = [];
  for (let d = 0; d < 30; d++) {
    if (dips.includes(d)) {
      const dipVal = Number(Math.max(91.2, avg - 2.6 - ((seed + d) % 3) * 1.2).toFixed(2));
      result.push(dipVal);
    } else {
      const jitter = (((seed * 13 + d * 7) % 11) - 5) * 0.04;
      const val = Number(Math.min(100, Math.max(96.5, avg + jitter)).toFixed(2));
      result.push(val);
    }
  }
  return result;
}

interface ProviderModelSeed {
  fidelityBase: number;
  ttftMultiplier: number;
  tpsMultiplier: number;
  itlJitterMs: number;
  uptime30d: number;
  discountRatio: number;
  announcedMultiplier: string;
  billingDeviationPct: number;
  promptCacheHitRate: number;
  promptCacheSpeedupPct: number;
  peakBoostMs: number;
  seed: number;
  dips?: number[];
  downgradeModels?: Partial<Record<ModelId, string>>;
  unsupportedModels?: ModelId[];
}

function buildModelsForProvider(cfg: ProviderModelSeed): Record<ModelId, ModelMetric> {
  const out = {} as Record<ModelId, ModelMetric>;
  BENCHMARK_MODELS.forEach((m, idx) => {
    const unsupported = cfg.unsupportedModels?.includes(m.id) ?? false;
    const modelSeed = cfg.seed * 7 + idx * 3;
    const downgradeMsg = cfg.downgradeModels?.[m.id];
    const fidelityRaw = downgradeMsg
      ? Math.max(68, cfg.fidelityBase - 14.2 - idx * 1.1)
      : Math.min(100, cfg.fidelityBase - (idx % 2) * 0.3 + (idx === 0 ? 0.2 : 0));
    const fidelityScore = Number(fidelityRaw.toFixed(1));
    const ttftP50Ms = Math.round(m.officialTtftMs * cfg.ttftMultiplier + (idx % 3) * 14);
    const ttftP95Ms = Math.round(ttftP50Ms * (1.38 + cfg.itlJitterMs / 180));
    const tps = Number((m.officialTps * cfg.tpsMultiplier).toFixed(1));
    const effectivePriceRmbPer1M = Number(
      (m.officialBlendedRmbPer1M * cfg.discountRatio).toFixed(2)
    );
    const uptime30d = Number(Math.min(100, Math.max(92, cfg.uptime30d - (idx === 1 ? 0.14 : 0))).toFixed(2));

    out[m.id] = {
      supported: !unsupported,
      fidelityScore: unsupported ? 0 : fidelityScore,
      fidelityDelta: unsupported ? 0 : Number((fidelityScore - 100).toFixed(1)),
      downgradeAlert: downgradeMsg,
      ttftP50Ms: unsupported ? 0 : ttftP50Ms,
      ttftP95Ms: unsupported ? 0 : ttftP95Ms,
      tps: unsupported ? 0 : tps,
      itlJitterMs: unsupported ? 0 : cfg.itlJitterMs,
      uptime30d: unsupported ? 0 : uptime30d,
      uptime7d: unsupported ? 0 : Number(Math.min(100, uptime30d + 0.08).toFixed(2)),
      effectivePriceRmbPer1M: unsupported ? 0 : effectivePriceRmbPer1M,
      officialDiscountRatio: cfg.discountRatio,
      announcedMultiplier: cfg.announcedMultiplier,
      billingDeviationPct: cfg.billingDeviationPct,
      promptCacheHitRate: unsupported ? 0 : cfg.promptCacheHitRate,
      promptCacheSpeedupPct: unsupported ? 0 : cfg.promptCacheSpeedupPct,
      sparkline24h: make24hTtft(ttftP50Ms, cfg.peakBoostMs, modelSeed),
      tps24h: make24hTps(tps, Math.max(2, cfg.peakBoostMs / 26), modelSeed),
      uptimeDaily30d: make30dUptime(uptime30d, modelSeed, cfg.dips ?? []),
    };
  });
  return out;
}

function buildTraces(
  slug: string,
  ttftBase: number,
  tpsBase: number,
  jitter: number,
  cacheHit: boolean,
  billingDev: number,
  hasAlert?: boolean
): ProbeTrace[] {
  const nodes = ["SH-CN", "BJ-CN", "HK-Edge", "SG-Edge", "GZ-CN", "US-West"];
  const models: ModelId[] = [
    "claude-opus-5-5",
    "gpt-6-2-sol",
    "gemini-4-neon",
    "claude-fable-5-2",
    "gpt-6-2-astra",
    "claude-opus-5-5",
  ];
  const tiers: ("L1" | "L2" | "L3")[] = ["L1", "L2", "L1", "L3", "L2", "L1"];
  const times = [
    "01:14:22",
    "01:08:15",
    "00:59:41",
    "00:45:03",
    "00:32:18",
    "00:18:54",
  ];

  return models.map((modelId, i) => {
    const ttftMs = Math.round(ttftBase * (0.92 + (i % 3) * 0.08));
    const tps = Number((tpsBase * (0.95 + (i % 4) * 0.03)).toFixed(1));
    const tok = 640 + i * 180;
    const reported = Math.round(tok * (1 + billingDev / 100));
    const isWarn = Boolean(hasAlert && (i === 0 || i === 3));
    return {
      id: `${slug}-tr-${1042 - i}`,
      timestamp: `2026-11-30 ${times[i]}`,
      node: nodes[i % nodes.length],
      modelId,
      tier: tiers[i],
      status: isWarn ? "WARN" : "PASS",
      httpCode: 200,
      dnsTlsMs: Math.round(28 + (i % 3) * 14),
      ttftMs,
      streamDurationMs: Math.round((tok / Math.max(20, tps)) * 1000),
      tps,
      itlJitterMs: jitter,
      cacheHit: cacheHit && i % 2 === 0,
      fidelityCheck:
        tiers[i] === "L3"
          ? isWarn
            ? "推理深度偏离官方基线 -14.8% (触发复核)"
            : "盲测题库与官方基线一致性 99.1%"
          : undefined,
      usageReported: reported,
      usageTokenizer: tok,
      summary: isWarn
        ? "检测到推理输出长度缩短且结构化约束偶发漂移"
        : cacheHit && i % 2 === 0
          ? "二次命中 Prompt Cache，TTFT 降低且计费字段准确"
          : "流式分片平滑，状态码与 Tokenizer 误差在阈值内",
    };
  });
}

const fullOfficialCapabilities = (
  notePrefix = "已通过自动化回归"
): CapabilityAudit => ({
  openaiChat: { status: "verified", note: `${notePrefix} · 100% 协议兼容` },
  openaiResponses: { status: "verified", note: "完整支持 Responses API 状态与工具流" },
  anthropicNative: { status: "verified", note: "原生 /v1/messages 透传，保留完整块结构" },
  geminiNative: { status: "verified", note: "支持原生 generateContent & stream" },
  promptCaching: { status: "verified", note: "二次请求实测 cached_tokens 命中且费用减免", hitRate: 94 },
  toolCalling: { status: "verified", note: "并行多函数调用 + Strict 参数校验通过" },
  structuredOutput: { status: "verified", note: "JSON Schema 嵌套约束 100% 零报错" },
  extendedThinking: { status: "verified", note: "thinking / reasoning_effort 参数完整透传" },
  visionAndPdf: { status: "verified", note: "支持高清图片 Base64 与多页 PDF 解析" },
  streamingSmoothness: { status: "verified", note: "ITL 抖动 < 18ms，真流式逐块输出" },
  billingHonesty: { status: "verified", note: "返回 usage 与本地 Tokenizer 偏差 < 0.5%" },
});

export const OFFICIAL_BASELINE: RelayProvider = {
  id: "official-direct",
  slug: "official-direct",
  name: "Official Direct",
  shortTag: "官方直连基准",
  isBaseline: true,
  website: "https://officialbench.com/methodology",
  foundedMonths: 48,
  channelType: "official",
  channelLabel: "官方直连 (100% 基准)",
  cnDirectOptimized: false,
  invoiceSupported: true,
  billingMode: "按量计费",
  summary:
    "由 Anthropic / OpenAI / Google 官方直连 API 组成的 100% 基准对照组（经海外专线节点直连），用于衡量所有中转站的保真度偏移、延迟增幅与真实折扣。",
  highlights: ["100% 原始保真度锚点", "原生全特性支持", "无中间层转发损耗"],
  riskFlags: ["国内网络直连受限，需跨境网络环境", "需外币信用卡与多平台分别结算"],
  overallScore: 100,
  codingScore: 100,
  cnLatencyScore: 76.0,
  valueScore: 80.0,
  concurrencySuccessAt10: 99.9,
  regionLatencies: [
    { region: "北京", code: "BJ", ttftMs: 790, lossPct: 2.1 },
    { region: "上海", code: "SH", ttftMs: 740, lossPct: 1.6 },
    { region: "广州", code: "GZ", ttftMs: 680, lossPct: 1.2 },
    { region: "香港", code: "HK", ttftMs: 420, lossPct: 0.1 },
    { region: "新加坡", code: "SG", ttftMs: 390, lossPct: 0.1 },
    { region: "美西", code: "USW", ttftMs: 295, lossPct: 0.0 },
  ],
  errorBreakdown: {
    ok200: 99.92,
    rateLimit429: 0.03,
    upstream5xx: 0.04,
    protocol400: 0.0,
    truncatedOrEmpty: 0.01,
  },
  capabilities: fullOfficialCapabilities("官方直连对照组"),
  models: buildModelsForProvider({
    fidelityBase: 100,
    ttftMultiplier: 1.0,
    tpsMultiplier: 1.0,
    itlJitterMs: 11,
    uptime30d: 99.92,
    discountRatio: 1.0,
    announcedMultiplier: "官方原价 · 1.0x",
    billingDeviationPct: 0.0,
    promptCacheHitRate: 96,
    promptCacheSpeedupPct: 52,
    peakBoostMs: 35,
    seed: 1,
  }),
  recentTraces: buildTraces("official-direct", 410, 78.4, 11, true, 0.0, false),
};

export const RELAY_PROVIDERS: RelayProvider[] = [
  {
    id: "dmxapi",
    slug: "dmxapi",
    name: "DMXAPI",
    shortTag: "国内直连旗舰",
    website: "https://example.com/dmxapi",
    foundedMonths: 26,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量 + 分组倍率",
    summary:
      "面向国内开发者深度优化的高稳定官转网关。华东/华南 BGP 专线直连延迟极低，Anthropic 原生协议与 Prompt Caching 实测命中率名列前茅。",
    highlights: ["国内三网直连 TTFT 最低档", "Prompt Cache 92% 实测命中", "支持企业对公发票"],
    riskFlags: ["Claude Opus 5.5 官转分组价格略高于官方 2%"],
    overallScore: 95.8,
    codingScore: 96.4,
    cnLatencyScore: 97.2,
    valueScore: 91.5,
    concurrencySuccessAt10: 99.6,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 448, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 412, lossPct: 0.0 },
      { region: "广州", code: "GZ", ttftMs: 398, lossPct: 0.0 },
      { region: "香港", code: "HK", ttftMs: 376, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 430, lossPct: 0.1 },
      { region: "美西", code: "USW", ttftMs: 515, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.84,
      rateLimit429: 0.07,
      upstream5xx: 0.06,
      protocol400: 0.01,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("DMXAPI 实测"),
      promptCaching: {
        status: "verified",
        note: "Claude & GPT 缓存均命中，二次请求 TTFT 下降 48%",
        hitRate: 92,
      },
      billingHonesty: { status: "verified", note: "Usage 与 Tokenizer 偏差仅 +0.2%" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.5,
      ttftMultiplier: 1.03,
      tpsMultiplier: 0.98,
      itlJitterMs: 14,
      uptime30d: 99.84,
      discountRatio: 0.92,
      announcedMultiplier: "¥6.6/刀 · 1.0x 官转组",
      billingDeviationPct: 0.2,
      promptCacheHitRate: 92,
      promptCacheSpeedupPct: 48,
      peakBoostMs: 48,
      seed: 2,
    }),
    recentTraces: buildTraces("dmxapi", 422, 76.8, 14, true, 0.2),
  },
  {
    id: "foxcode-api",
    slug: "foxcode-api",
    name: "FoxCode API",
    shortTag: "Coding / Agent 专精",
    website: "https://example.com/foxcode",
    foundedMonths: 19,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "专为 Claude Code、Cursor 与复杂 Agent 工作流打造的官转中转站。对 Anthropic 原生协议、Extended Thinking 和长上下文缓存做了专项调优。",
    highlights: ["Coding 场景榜首（Cache 95% 命中）", "Thinking / Tool 100% 透传", "零隐性倍率加价"],
    riskFlags: ["Gemini 4 Neon 仅提供 OpenAI 兼容转发，无原生端点"],
    overallScore: 95.4,
    codingScore: 98.1,
    cnLatencyScore: 94.6,
    valueScore: 92.8,
    concurrencySuccessAt10: 99.4,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 468, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 432, lossPct: 0.0 },
      { region: "广州", code: "GZ", ttftMs: 416, lossPct: 0.1 },
      { region: "香港", code: "HK", ttftMs: 382, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 425, lossPct: 0.0 },
      { region: "美西", code: "USW", ttftMs: 492, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.78,
      rateLimit429: 0.09,
      upstream5xx: 0.09,
      protocol400: 0.02,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("FoxCode 实测"),
      geminiNative: { status: "partial", note: "仅支持 OpenAI 兼容层转译，暂未开放原生 Gemini 端点" },
      promptCaching: {
        status: "verified",
        note: "实测 95% 稳定命中，特别适配 Claude Code 多轮工具上下文",
        hitRate: 95,
      },
      billingHonesty: { status: "verified", note: "偏差 +0.1%，且正确按 0.1x 扣除缓存读取费用" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.7,
      ttftMultiplier: 1.07,
      tpsMultiplier: 0.99,
      itlJitterMs: 13,
      uptime30d: 99.78,
      discountRatio: 0.89,
      announcedMultiplier: "¥6.4/刀 · 1.0x 纯官转",
      billingDeviationPct: 0.1,
      promptCacheHitRate: 95,
      promptCacheSpeedupPct: 51,
      peakBoostMs: 52,
      seed: 3,
    }),
    recentTraces: buildTraces("foxcode-api", 438, 77.6, 13, true, 0.1),
  },
  {
    id: "openrouter",
    slug: "openrouter",
    name: "OpenRouter",
    shortTag: "国际聚合标杆",
    website: "https://openrouter.ai",
    foundedMonths: 36,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: false,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "全球知名的多模型统一路由平台，透明公示上游供应商与路由策略，全模型保真度与协议规范度极高，唯国内直连延迟偏高且按原价加收 5% 平台手续费。",
    highlights: ["行业最高透明度与路由可控性", "全协议与高级特性全绿灯", "全球高并发稳定性极佳"],
    riskFlags: ["国内直连延迟较高（需自备跨境链路）", "等效综合成本高于官方约 5.5%"],
    overallScore: 94.2,
    codingScore: 95.8,
    cnLatencyScore: 79.4,
    valueScore: 82.6,
    concurrencySuccessAt10: 99.8,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 742, lossPct: 1.1 },
      { region: "上海", code: "SH", ttftMs: 695, lossPct: 0.8 },
      { region: "广州", code: "GZ", ttftMs: 650, lossPct: 0.6 },
      { region: "香港", code: "HK", ttftMs: 438, lossPct: 0.1 },
      { region: "新加坡", code: "SG", ttftMs: 412, lossPct: 0.0 },
      { region: "美西", code: "USW", ttftMs: 348, lossPct: 0.0 },
    ],
    errorBreakdown: {
      ok200: 99.88,
      rateLimit429: 0.05,
      upstream5xx: 0.05,
      protocol400: 0.01,
      truncatedOrEmpty: 0.01,
    },
    capabilities: {
      ...fullOfficialCapabilities("OpenRouter 实测"),
      promptCaching: {
        status: "verified",
        note: "支持 Anthropic / OpenAI / Gemini 显式与隐式缓存",
        hitRate: 93,
      },
      billingHonesty: { status: "verified", note: "按上游精确计费，偏差 0.0%，透明收取充值手续费" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.8,
      ttftMultiplier: 1.24,
      tpsMultiplier: 0.97,
      itlJitterMs: 15,
      uptime30d: 99.88,
      discountRatio: 1.055,
      announcedMultiplier: "原价 + 5.5% 手续费",
      billingDeviationPct: 0.0,
      promptCacheHitRate: 93,
      promptCacheSpeedupPct: 47,
      peakBoostMs: 40,
      seed: 4,
    }),
    recentTraces: buildTraces("openrouter", 508, 76.0, 15, true, 0.0),
  },
  {
    id: "aihubmix",
    slug: "aihubmix",
    name: "AiHubMix",
    shortTag: "高稳定综合标杆",
    website: "https://example.com/aihubmix",
    foundedMonths: 29,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "运营超两年的综合型官转平台，覆盖全系列旗舰模型，国内多线加速均衡，发票与企业 SLA 体系完整，综合无明显短板。",
    highlights: ["全 5 大旗舰模型全绿灯", "企业级稳定可用率 99.81%", "支持支付宝/微信/对公专票"],
    riskFlags: ["晚高峰 21:00 左右偶发轻微 TTFT 上浮"],
    overallScore: 94.6,
    codingScore: 94.9,
    cnLatencyScore: 94.8,
    valueScore: 90.4,
    concurrencySuccessAt10: 99.5,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 462, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 438, lossPct: 0.0 },
      { region: "广州", code: "GZ", ttftMs: 428, lossPct: 0.1 },
      { region: "香港", code: "HK", ttftMs: 396, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 440, lossPct: 0.1 },
      { region: "美西", code: "USW", ttftMs: 522, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.81,
      rateLimit429: 0.08,
      upstream5xx: 0.08,
      protocol400: 0.01,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("AiHubMix 实测"),
      promptCaching: {
        status: "verified",
        note: "Anthropic/OpenAI 实测命中率 90%，缓存计费准确",
        hitRate: 90,
      },
      billingHonesty: { status: "verified", note: "Usage 与 Tokenizer 偏差 +0.3%" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.4,
      ttftMultiplier: 1.09,
      tpsMultiplier: 0.96,
      itlJitterMs: 16,
      uptime30d: 99.81,
      discountRatio: 0.94,
      announcedMultiplier: "¥6.8/刀 · 1.0x",
      billingDeviationPct: 0.3,
      promptCacheHitRate: 90,
      promptCacheSpeedupPct: 45,
      peakBoostMs: 60,
      seed: 5,
    }),
    recentTraces: buildTraces("aihubmix", 447, 75.3, 16, true, 0.3),
  },
  {
    id: "poloapi",
    slug: "poloapi",
    name: "PoloAPI",
    shortTag: "高并发企业专线",
    website: "https://example.com/poloapi",
    foundedMonths: 22,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量 + 分组倍率",
    summary:
      "主打高并发生产级 SLA 的官转网关，在 10~20 路并发压测中几乎无 429 限流，非常适合团队级 Agent 批量调用或线上业务接入。",
    highlights: ["10 并发成功率 99.8% 全场第一", "90 天零重大故障记录", "OpenAI Responses 原生支持"],
    riskFlags: ["默认分组单价略高于均值，需切企业充返档位"],
    overallScore: 93.7,
    codingScore: 94.1,
    cnLatencyScore: 93.2,
    valueScore: 87.9,
    concurrencySuccessAt10: 99.8,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 486, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 455, lossPct: 0.0 },
      { region: "广州", code: "GZ", ttftMs: 440, lossPct: 0.0 },
      { region: "香港", code: "HK", ttftMs: 404, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 436, lossPct: 0.0 },
      { region: "美西", code: "USW", ttftMs: 506, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.86,
      rateLimit429: 0.03,
      upstream5xx: 0.07,
      protocol400: 0.02,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("PoloAPI 实测"),
      promptCaching: {
        status: "verified",
        note: "实测命中率 88%，偶发多节点切换导致首次缓存未命中",
        hitRate: 88,
      },
      billingHonesty: { status: "verified", note: "偏差 +0.4%，账单明细可导出" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.3,
      ttftMultiplier: 1.12,
      tpsMultiplier: 0.96,
      itlJitterMs: 17,
      uptime30d: 99.86,
      discountRatio: 0.98,
      announcedMultiplier: "¥7.05/刀 · 1.0x",
      billingDeviationPct: 0.4,
      promptCacheHitRate: 88,
      promptCacheSpeedupPct: 42,
      peakBoostMs: 44,
      seed: 6,
    }),
    recentTraces: buildTraces("poloapi", 459, 75.2, 17, true, 0.4),
  },
  {
    id: "packyapi",
    slug: "packyapi",
    name: "PackyAPI",
    shortTag: "高性价比轻官转",
    website: "https://example.com/packyapi",
    foundedMonths: 14,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: false,
    billingMode: "按量计费",
    summary:
      "在独立开发者圈口碑很好的轻量级官转站，凭借灵活的云厂商额度采购将等效单价压到官方 8.2 折左右，同时保持极高的保真度与 Cache 命中。",
    highlights: ["官转阵营性价比第一（8.2 折）", "支持 Anthropic 原生 + Prompt Cache", "无隐藏倍率套路"],
    riskFlags: ["暂不支持企业对公发票", "Claude Opus 5.5 高峰并发偶尔触发 429"],
    overallScore: 92.6,
    codingScore: 93.4,
    cnLatencyScore: 91.8,
    valueScore: 96.2,
    concurrencySuccessAt10: 97.6,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 505, lossPct: 0.2 },
      { region: "上海", code: "SH", ttftMs: 472, lossPct: 0.1 },
      { region: "广州", code: "GZ", ttftMs: 446, lossPct: 0.1 },
      { region: "香港", code: "HK", ttftMs: 408, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 448, lossPct: 0.1 },
      { region: "美西", code: "USW", ttftMs: 530, lossPct: 0.2 },
    ],
    errorBreakdown: {
      ok200: 99.38,
      rateLimit429: 0.34,
      upstream5xx: 0.2,
      protocol400: 0.04,
      truncatedOrEmpty: 0.04,
    },
    capabilities: {
      ...fullOfficialCapabilities("PackyAPI 实测"),
      openaiResponses: { status: "partial", note: "基础文本通过，部分内置工具参数报错" },
      geminiNative: { status: "unsupported", note: "仅支持 OpenAI 协议转发" },
      promptCaching: {
        status: "verified",
        note: "Claude 实测命中率 89%，TTFT 下降 44%",
        hitRate: 89,
      },
      billingHonesty: { status: "verified", note: "偏差 +0.3%，按实际 token 诚实计费" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.1,
      ttftMultiplier: 1.16,
      tpsMultiplier: 0.94,
      itlJitterMs: 19,
      uptime30d: 99.38,
      discountRatio: 0.82,
      announcedMultiplier: "¥5.9/刀 · 1.0x",
      billingDeviationPct: 0.3,
      promptCacheHitRate: 89,
      promptCacheSpeedupPct: 44,
      peakBoostMs: 74,
      seed: 7,
      dips: [11, 24],
    }),
    recentTraces: buildTraces("packyapi", 476, 73.7, 19, true, 0.3),
  },
  {
    id: "vectrarelay",
    slug: "vectrarelay",
    name: "VectraRelay",
    shortTag: "华南/香港极速专线",
    website: "https://example.com/vectrarelay",
    foundedMonths: 17,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "依托香港 CN2 GIA 节点提供极低首字延迟，对珠三角及港澳地区体验极佳，流式输出极其平顺，但暂不支持 Gemini 原生协议及部分小众参数。",
    highlights: ["广州/香港实测 TTFT 全场领先", "ITL 抖动仅 15ms，流式极顺滑", "保真度 99.2% 无降级迹象"],
    riskFlags: ["北方地区跨网延迟略高于华南", "OpenAI Responses API 仍在公测"],
    overallScore: 92.1,
    codingScore: 91.5,
    cnLatencyScore: 96.4,
    valueScore: 89.2,
    concurrencySuccessAt10: 98.9,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 512, lossPct: 0.2 },
      { region: "上海", code: "SH", ttftMs: 445, lossPct: 0.1 },
      { region: "广州", code: "GZ", ttftMs: 384, lossPct: 0.0 },
      { region: "香港", code: "HK", ttftMs: 358, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 410, lossPct: 0.1 },
      { region: "美西", code: "USW", ttftMs: 518, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.64,
      rateLimit429: 0.16,
      upstream5xx: 0.14,
      protocol400: 0.03,
      truncatedOrEmpty: 0.03,
    },
    capabilities: {
      ...fullOfficialCapabilities("VectraRelay 实测"),
      openaiResponses: { status: "partial", note: "部分流式事件字段缺失" },
      geminiNative: { status: "unsupported", note: "仅支持 OpenAI Chat Completions" },
      promptCaching: {
        status: "verified",
        note: "实测命中率 84%，部分跨区路由会重置缓存",
        hitRate: 84,
      },
      billingHonesty: { status: "verified", note: "偏差 +0.5%，在正常范围内" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.2,
      ttftMultiplier: 1.06,
      tpsMultiplier: 0.97,
      itlJitterMs: 15,
      uptime30d: 99.64,
      discountRatio: 0.91,
      announcedMultiplier: "¥6.55/刀 · 1.0x",
      billingDeviationPct: 0.5,
      promptCacheHitRate: 84,
      promptCacheSpeedupPct: 40,
      peakBoostMs: 55,
      seed: 8,
    }),
    recentTraces: buildTraces("vectrarelay", 435, 76.0, 15, true, 0.5),
  },
  {
    id: "closeai",
    slug: "closeai",
    name: "CloseAI",
    shortTag: "老牌企业稳健站",
    website: "https://example.com/closeai",
    foundedMonths: 34,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "运营近三年的老牌企业级中转站，资质与风控最稳健，适合对合规、账期与长期运营有硬要求的公司团队；缺点是价格偏贵且新特性跟进略慢。",
    highlights: ["运营 34 个月零跑路风险信号", "对公合同与增值税专票齐全", "稳定性长期维持 99.7%+"],
    riskFlags: ["综合单价较官方上浮约 6%", "Extended Thinking 透传仅支持部分模型"],
    overallScore: 90.4,
    codingScore: 87.2,
    cnLatencyScore: 90.5,
    valueScore: 79.8,
    concurrencySuccessAt10: 99.5,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 498, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 476, lossPct: 0.1 },
      { region: "广州", code: "GZ", ttftMs: 468, lossPct: 0.1 },
      { region: "香港", code: "HK", ttftMs: 432, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 465, lossPct: 0.1 },
      { region: "美西", code: "USW", ttftMs: 540, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.74,
      rateLimit429: 0.09,
      upstream5xx: 0.12,
      protocol400: 0.03,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("CloseAI 实测"),
      anthropicNative: { status: "partial", note: "部分 Beta Header 未透传" },
      geminiNative: { status: "unsupported", note: "统一走 OpenAI 网关适配" },
      promptCaching: {
        status: "partial",
        note: "OpenAI 自动缓存生效，Claude 显式 cache_control 命中不稳定 (48%)",
        hitRate: 48,
      },
      extendedThinking: { status: "partial", note: "GPT-6.2 Sol 透传正常，Claude Thinking 偶尔被折叠" },
      billingHonesty: { status: "verified", note: "偏差 +0.2%，计费严谨透明" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.0,
      ttftMultiplier: 1.18,
      tpsMultiplier: 0.93,
      itlJitterMs: 18,
      uptime30d: 99.74,
      discountRatio: 1.06,
      announcedMultiplier: "¥7.6/刀 · 企业官转",
      billingDeviationPct: 0.2,
      promptCacheHitRate: 48,
      promptCacheSpeedupPct: 24,
      peakBoostMs: 58,
      seed: 9,
    }),
    recentTraces: buildTraces("closeai", 484, 72.9, 18, false, 0.2),
  },
  {
    id: "siliconrelay",
    slug: "siliconrelay",
    name: "SiliconRelay",
    shortTag: "高性价比官逆混合",
    website: "https://example.com/siliconrelay",
    foundedMonths: 15,
    channelType: "hybrid",
    channelLabel: "官逆混合",
    cnDirectOptimized: true,
    invoiceSupported: false,
    billingMode: "按量 + 分组倍率",
    summary:
      "提供“官转高稳组”与“低价混流组”双通道切换，默认混流组价格下探至官方 6.4 折，日常对话速度飞快，但晚高峰偶发 429 与缓存失效。",
    highlights: ["默认分组等效 6.4 折，极具价格优势", "国内节点加速表现出色", "支持按需切纯官转分组"],
    riskFlags: ["晚高峰 429 限流比例达 1.1%", "Prompt Cache 在混流模式下命中率仅 54%"],
    overallScore: 86.5,
    codingScore: 82.4,
    cnLatencyScore: 91.0,
    valueScore: 95.6,
    concurrencySuccessAt10: 94.2,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 492, lossPct: 0.3 },
      { region: "上海", code: "SH", ttftMs: 460, lossPct: 0.2 },
      { region: "广州", code: "GZ", ttftMs: 448, lossPct: 0.2 },
      { region: "香港", code: "HK", ttftMs: 416, lossPct: 0.1 },
      { region: "新加坡", code: "SG", ttftMs: 462, lossPct: 0.2 },
      { region: "美西", code: "USW", ttftMs: 560, lossPct: 0.3 },
    ],
    errorBreakdown: {
      ok200: 98.15,
      rateLimit429: 1.12,
      upstream5xx: 0.48,
      protocol400: 0.14,
      truncatedOrEmpty: 0.11,
    },
    capabilities: {
      openaiChat: { status: "verified", note: "OpenAI 兼容层稳定" },
      openaiResponses: { status: "unsupported", note: "未开放 Responses API" },
      anthropicNative: { status: "verified", note: "支持原生端点，但混流池偶发重连" },
      geminiNative: { status: "partial", note: "仅支持基础文本与单图" },
      promptCaching: {
        status: "partial",
        note: "多账号轮询导致缓存命中波动，实测 54%",
        hitRate: 54,
      },
      toolCalling: { status: "verified", note: "常见函数调用正常，极复杂嵌套偶发失败" },
      structuredOutput: { status: "verified", note: "JSON Schema 基本稳定" },
      extendedThinking: { status: "verified", note: "支持 Thinking 参数透传" },
      visionAndPdf: { status: "partial", note: "图片正常，大体积 PDF 偶发超时" },
      streamingSmoothness: { status: "partial", note: "ITL 抖动 31ms，高峰期有轻微顿挫" },
      billingHonesty: { status: "verified", note: "Usage 偏差 +0.9%，尚在合理误差内" },
    },
    models: buildModelsForProvider({
      fidelityBase: 97.6,
      ttftMultiplier: 1.15,
      tpsMultiplier: 0.91,
      itlJitterMs: 31,
      uptime30d: 98.15,
      discountRatio: 0.64,
      announcedMultiplier: "¥4.6/刀 · 混流默认组",
      billingDeviationPct: 0.9,
      promptCacheHitRate: 54,
      promptCacheSpeedupPct: 26,
      peakBoostMs: 118,
      seed: 10,
      dips: [5, 14, 22],
    }),
    recentTraces: buildTraces("siliconrelay", 472, 71.3, 31, false, 0.9),
  },
  {
    id: "ohmygpt",
    slug: "ohmygpt",
    name: "OhMyGPT",
    shortTag: "老牌多模型聚合",
    website: "https://example.com/ohmygpt",
    foundedMonths: 31,
    channelType: "hybrid",
    channelLabel: "官逆混合",
    cnDirectOptimized: true,
    invoiceSupported: false,
    billingMode: "按量 + 分组倍率",
    summary:
      "国内最早一批聚合中转站之一，模型库极为丰富且支持多种计费套餐；但在 Anthropic 原生特性和 Prompt Caching 方面已略显落后于新一代专精站点。",
    highlights: ["运营超 2.5 年，社区文档丰富", "模型覆盖最全，适合多模型尝鲜", "GPT 系列表现稳健"],
    riskFlags: ["Claude 原生协议支持不完整", "Prompt Caching 实测未有效减免费用"],
    overallScore: 84.8,
    codingScore: 78.6,
    cnLatencyScore: 87.4,
    valueScore: 88.9,
    concurrencySuccessAt10: 96.1,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 548, lossPct: 0.3 },
      { region: "上海", code: "SH", ttftMs: 518, lossPct: 0.2 },
      { region: "广州", code: "GZ", ttftMs: 492, lossPct: 0.2 },
      { region: "香港", code: "HK", ttftMs: 458, lossPct: 0.1 },
      { region: "新加坡", code: "SG", ttftMs: 488, lossPct: 0.2 },
      { region: "美西", code: "USW", ttftMs: 575, lossPct: 0.2 },
    ],
    errorBreakdown: {
      ok200: 98.76,
      rateLimit429: 0.62,
      upstream5xx: 0.41,
      protocol400: 0.12,
      truncatedOrEmpty: 0.09,
    },
    capabilities: {
      openaiChat: { status: "verified", note: "OpenAI 协议兼容性成熟" },
      openaiResponses: { status: "unsupported", note: "暂不支持 Responses API" },
      anthropicNative: { status: "partial", note: "经 OpenAI 转译，部分高级块字段丢失" },
      geminiNative: { status: "unsupported", note: "仅支持 OpenAI 格式转发" },
      promptCaching: {
        status: "unsupported",
        note: "二次请求未返回有效 cached_tokens，TTFT 无改善",
        hitRate: 0,
      },
      toolCalling: { status: "verified", note: "GPT 系列正常，Claude 并行工具偶发格式报错" },
      structuredOutput: { status: "verified", note: "标准 JSON Schema 可用" },
      extendedThinking: { status: "partial", note: "仅部分模型可透传推理文本" },
      visionAndPdf: { status: "verified", note: "多模态图片输入正常" },
      streamingSmoothness: { status: "verified", note: "ITL 抖动 22ms，整体平稳" },
      billingHonesty: { status: "verified", note: "Usage 偏差 +1.1%" },
    },
    models: buildModelsForProvider({
      fidelityBase: 97.4,
      ttftMultiplier: 1.26,
      tpsMultiplier: 0.89,
      itlJitterMs: 22,
      uptime30d: 98.76,
      discountRatio: 0.74,
      announcedMultiplier: "¥5.3/刀 · 标准组",
      billingDeviationPct: 1.1,
      promptCacheHitRate: 0,
      promptCacheSpeedupPct: 0,
      peakBoostMs: 92,
      seed: 11,
      dips: [8, 19],
    }),
    recentTraces: buildTraces("ohmygpt", 516, 69.8, 22, false, 1.1),
  },
  {
    id: "nebulaproxy",
    slug: "nebulaproxy",
    name: "NebulaProxy",
    shortTag: "计费偏差告警样本",
    website: "https://example.com/nebulaproxy",
    foundedMonths: 7,
    channelType: "hybrid",
    channelLabel: "官逆混合",
    cnDirectOptimized: true,
    invoiceSupported: false,
    billingMode: "按量 / 按次可选",
    summary:
      "首页以“全网 2.5 折”引流的新兴聚合站，但 OfficialBench 自动化核验发现其实际分组倍率叠加后并非 2.5 折，且返回 usage Token 存在显著虚高及攒批假流式现象。",
    highlights: ["低门槛按次体验包", "基础闲聊类请求可用"],
    riskFlags: [
      "Usage 计费虚高告警：实测上报 Token 比本地 Tokenizer 偏高 +8.6%",
      "流式平滑度异常：ITL 抖动 78ms，疑似缓冲攒批输出",
      "不支持 Prompt Caching 与 Extended Thinking",
    ],
    overallScore: 71.4,
    codingScore: 63.2,
    cnLatencyScore: 78.5,
    valueScore: 74.8,
    concurrencySuccessAt10: 88.4,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 690, lossPct: 0.9 },
      { region: "上海", code: "SH", ttftMs: 645, lossPct: 0.7 },
      { region: "广州", code: "GZ", ttftMs: 620, lossPct: 0.6 },
      { region: "香港", code: "HK", ttftMs: 560, lossPct: 0.5 },
      { region: "新加坡", code: "SG", ttftMs: 605, lossPct: 0.7 },
      { region: "美西", code: "USW", ttftMs: 715, lossPct: 0.8 },
    ],
    errorBreakdown: {
      ok200: 96.42,
      rateLimit429: 1.84,
      upstream5xx: 1.12,
      protocol400: 0.34,
      truncatedOrEmpty: 0.28,
    },
    capabilities: {
      openaiChat: { status: "verified", note: "基础对话可用" },
      openaiResponses: { status: "unsupported", note: "返回 404" },
      anthropicNative: { status: "unsupported", note: "无原生端点，仅伪装兼容" },
      geminiNative: { status: "unsupported", note: "不支持" },
      promptCaching: { status: "unsupported", note: "二次请求无缓存命中与减免", hitRate: 0 },
      toolCalling: { status: "partial", note: "并行调用频繁出现参数截断" },
      structuredOutput: { status: "partial", note: "复杂 Schema 偶发返回多余 Markdown 包裹" },
      extendedThinking: { status: "unsupported", note: "参数被静默忽略" },
      visionAndPdf: { status: "partial", note: "仅支持低分辨率单图" },
      streamingSmoothness: { status: "unsupported", note: "实测每 600ms 批量吐出，ITL 抖动 78ms" },
      billingHonesty: {
        status: "unsupported",
        note: "严重偏差：上报 usage 持续高于本地 Tokenizer +8.6%",
      },
    },
    models: buildModelsForProvider({
      fidelityBase: 94.2,
      ttftMultiplier: 1.56,
      tpsMultiplier: 0.74,
      itlJitterMs: 78,
      uptime30d: 96.42,
      discountRatio: 0.71,
      announcedMultiplier: "宣称 2.5 折 · 实测倍率叠加 7.1 折",
      billingDeviationPct: 8.6,
      promptCacheHitRate: 0,
      promptCacheSpeedupPct: 0,
      peakBoostMs: 210,
      seed: 12,
      dips: [3, 9, 15, 21, 27],
    }),
    recentTraces: buildTraces("nebulaproxy", 640, 58.0, 78, false, 8.6, true),
  },
  {
    id: "deeproute",
    slug: "deeproute",
    name: "DeepRoute",
    shortTag: "疑似降级告警样本",
    website: "https://example.com/deeproute",
    foundedMonths: 5,
    channelType: "reverse-pool",
    channelLabel: "逆向池",
    cnDirectOptimized: true,
    invoiceSupported: false,
    billingMode: "按量 / 按次可选",
    summary:
      "超低价逆向号池中转站，价格仅为官方 3.5 折左右。但盲测连续 4 天触发「疑似降级告警」：在 Claude Opus 5.5 与 Claude Fable 5.2 端点上，晚高峰长上下文精准定位与复杂代码重构得分骤降。",
    highlights: ["极低单价（等效约 3.5 折）", "无最低充值门槛"],
    riskFlags: [
      "疑似模型降级告警：Claude Opus 5.5 / Fable 5.2 盲测得分较官方基线低 -14.8%",
      "逆向池频繁 429 与截断，30 天可用率仅 94.8%",
      "不支持 Prompt Caching、Tool Calling 与严格 JSON 输出",
    ],
    overallScore: 61.8,
    codingScore: 51.4,
    cnLatencyScore: 72.1,
    valueScore: 76.0,
    concurrencySuccessAt10: 76.5,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 765, lossPct: 1.8 },
      { region: "上海", code: "SH", ttftMs: 720, lossPct: 1.4 },
      { region: "广州", code: "GZ", ttftMs: 695, lossPct: 1.3 },
      { region: "香港", code: "HK", ttftMs: 610, lossPct: 0.9 },
      { region: "新加坡", code: "SG", ttftMs: 640, lossPct: 1.1 },
      { region: "美西", code: "USW", ttftMs: 740, lossPct: 1.2 },
    ],
    errorBreakdown: {
      ok200: 94.82,
      rateLimit429: 2.95,
      upstream5xx: 1.24,
      protocol400: 0.42,
      truncatedOrEmpty: 0.57,
    },
    capabilities: {
      openaiChat: { status: "partial", note: "基础文本可用，长对话频繁截断" },
      openaiResponses: { status: "unsupported", note: "不支持" },
      anthropicNative: { status: "unsupported", note: "不支持" },
      geminiNative: { status: "unsupported", note: "不支持" },
      promptCaching: { status: "unsupported", note: "逆向池无缓存能力", hitRate: 0 },
      toolCalling: { status: "unsupported", note: "工具调用返回格式大量异常" },
      structuredOutput: { status: "unsupported", note: "Schema 约束频繁失效" },
      extendedThinking: { status: "unsupported", note: "思考字段缺失或伪造空标签" },
      visionAndPdf: { status: "unsupported", note: "多模态报错率 > 40%" },
      streamingSmoothness: { status: "unsupported", note: "ITL 抖动 96ms，频繁卡顿后整段输出" },
      billingHonesty: { status: "partial", note: "偏差 +4.2%，且按次模式不透明" },
    },
    models: buildModelsForProvider({
      fidelityBase: 91.5,
      ttftMultiplier: 1.72,
      tpsMultiplier: 0.68,
      itlJitterMs: 96,
      uptime30d: 94.82,
      discountRatio: 0.36,
      announcedMultiplier: "¥2.6/刀 · 超低价逆向池",
      billingDeviationPct: 4.2,
      promptCacheHitRate: 0,
      promptCacheSpeedupPct: 0,
      peakBoostMs: 265,
      seed: 13,
      dips: [2, 6, 10, 14, 18, 23, 28],
      downgradeModels: {
        "claude-opus-5-5": "盲测得分 76.2（官方 100），长上下文检索显著退化",
        "claude-fable-5-2": "盲测得分 77.3（官方 100），疑似高峰期路由至低阶模型",
      },
    }),
    recentTraces: buildTraces("deeproute", 705, 53.3, 96, false, 4.2, true),
  },
  {
    id: "cloudbridge-ai",
    slug: "cloudbridge-ai",
    name: "CloudBridge AI",
    shortTag: "GPT & Gemini 强项",
    website: "https://example.com/cloudbridge",
    foundedMonths: 21,
    channelType: "pure-official",
    channelLabel: "纯官转",
    cnDirectOptimized: true,
    invoiceSupported: true,
    billingMode: "按量计费",
    summary:
      "依托 Azure / Vertex 企业级配额构建的官转网关，在 GPT-6.2 Sol、GPT-6.2 Astra 与 Gemini 4 Neon 上表现极稳且价格优秀，Claude 系列走第三方合作渠道延迟略高。",
    highlights: ["GPT / Gemini 原生端点极稳", "Azure/Vertex 企业配额抗压极强", "支持企业对公结算"],
    riskFlags: ["Claude 系列不支持 Prompt Caching 显式控制"],
    overallScore: 91.3,
    codingScore: 89.0,
    cnLatencyScore: 91.4,
    valueScore: 92.1,
    concurrencySuccessAt10: 99.3,
    regionLatencies: [
      { region: "北京", code: "BJ", ttftMs: 496, lossPct: 0.1 },
      { region: "上海", code: "SH", ttftMs: 464, lossPct: 0.1 },
      { region: "广州", code: "GZ", ttftMs: 452, lossPct: 0.1 },
      { region: "香港", code: "HK", ttftMs: 418, lossPct: 0.0 },
      { region: "新加坡", code: "SG", ttftMs: 405, lossPct: 0.0 },
      { region: "美西", code: "USW", ttftMs: 486, lossPct: 0.1 },
    ],
    errorBreakdown: {
      ok200: 99.69,
      rateLimit429: 0.12,
      upstream5xx: 0.14,
      protocol400: 0.03,
      truncatedOrEmpty: 0.02,
    },
    capabilities: {
      ...fullOfficialCapabilities("CloudBridge 实测"),
      anthropicNative: { status: "partial", note: "Claude 经适配层转发，部分 Beta 字段不支持" },
      promptCaching: {
        status: "partial",
        note: "OpenAI & Gemini 缓存命中 91%，Claude 暂不支持显式缓存",
        hitRate: 76,
      },
      billingHonesty: { status: "verified", note: "偏差 +0.2%，支持按项目分账" },
    },
    models: buildModelsForProvider({
      fidelityBase: 99.3,
      ttftMultiplier: 1.13,
      tpsMultiplier: 0.96,
      itlJitterMs: 16,
      uptime30d: 99.69,
      discountRatio: 0.86,
      announcedMultiplier: "¥6.2/刀 · 企业配额官转",
      billingDeviationPct: 0.2,
      promptCacheHitRate: 76,
      promptCacheSpeedupPct: 38,
      peakBoostMs: 56,
      seed: 14,
    }),
    recentTraces: buildTraces("cloudbridge-ai", 463, 75.2, 16, true, 0.2),
  },
];

export const ALL_PROVIDERS_WITH_BASELINE: RelayProvider[] = [
  OFFICIAL_BASELINE,
  ...RELAY_PROVIDERS,
];

export function getProviderBySlug(slug: string): RelayProvider | undefined {
  return ALL_PROVIDERS_WITH_BASELINE.find((p) => p.slug === slug);
}

export const GLOBAL_STATS = {
  monitoredProviders: RELAY_PROVIDERS.length,
  probes24h: 148_320,
  trackedModels: BENCHMARK_MODELS.length,
  probeNodes: 6,
  lastSyncedSecondsAgo: 8,
};

export interface LiveFeedItem {
  id: string;
  node: string;
  provider: string;
  providerSlug: string;
  model: string;
  ttftMs: number;
  tps: number;
  cacheHit: boolean;
  fidelity: number;
  status: "PASS" | "WARN";
  note: string;
}

export const INITIAL_LIVE_FEED: LiveFeedItem[] = [
  {
    id: "lf-1",
    node: "SH-CN",
    provider: "DMXAPI",
    providerSlug: "dmxapi",
    model: "claude-fable-5-2",
    ttftMs: 412,
    tps: 77.2,
    cacheHit: true,
    fidelity: 99.7,
    status: "PASS",
    note: "Cache HIT · TTFT -48%",
  },
  {
    id: "lf-2",
    node: "HK-Edge",
    provider: "FoxCode API",
    providerSlug: "foxcode-api",
    model: "claude-opus-5-5",
    ttftMs: 582,
    tps: 52.1,
    cacheHit: true,
    fidelity: 99.8,
    status: "PASS",
    note: "Thinking 透传验证通过",
  },
  {
    id: "lf-3",
    node: "BJ-CN",
    provider: "DeepRoute",
    providerSlug: "deeproute",
    model: "claude-fable-5-2",
    ttftMs: 768,
    tps: 51.4,
    cacheHit: false,
    fidelity: 77.3,
    status: "WARN",
    note: "盲测偏移 -14.8% · 疑似降级",
  },
  {
    id: "lf-4",
    node: "SG-Edge",
    provider: "OpenRouter",
    providerSlug: "openrouter",
    model: "gpt-6-2-sol",
    ttftMs: 495,
    tps: 83.4,
    cacheHit: true,
    fidelity: 99.9,
    status: "PASS",
    note: "Parallel Tool Call PASS",
  },
  {
    id: "lf-5",
    node: "GZ-CN",
    provider: "VectraRelay",
    providerSlug: "vectrarelay",
    model: "gpt-6-2-astra",
    ttftMs: 378,
    tps: 92.6,
    cacheHit: true,
    fidelity: 99.3,
    status: "PASS",
    note: "ITL 15ms · 流式平顺",
  },
  {
    id: "lf-6",
    node: "SH-CN",
    provider: "NebulaProxy",
    providerSlug: "nebulaproxy",
    model: "gpt-6-2-sol",
    ttftMs: 742,
    tps: 58.8,
    cacheHit: false,
    fidelity: 94.2,
    status: "WARN",
    note: "Usage 上报偏差 +8.6%",
  },
  {
    id: "lf-7",
    node: "BJ-CN",
    provider: "AiHubMix",
    providerSlug: "aihubmix",
    model: "gemini-4-neon",
    ttftMs: 548,
    tps: 85.1,
    cacheHit: true,
    fidelity: 99.5,
    status: "PASS",
    note: "Native Gemini 协议通过",
  },
  {
    id: "lf-8",
    node: "HK-Edge",
    provider: "PackyAPI",
    providerSlug: "packyapi",
    model: "gemini-4-neon",
    ttftMs: 458,
    tps: 74.0,
    cacheHit: true,
    fidelity: 99.1,
    status: "PASS",
    note: "等效 8.2 折 · 计费准确",
  },
];
