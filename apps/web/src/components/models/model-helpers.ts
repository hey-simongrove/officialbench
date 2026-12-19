import type {
  DisplayCurrency,
  OfficialModelProfile,
  OfficialModelSummary,
  PublicModel,
  Snapshot,
} from "@ob/contracts/public";
import {
  findOfficialModel,
  formatCurrencyPer1M,
  formatTokensCount,
} from "@ob/contracts/format-metric";
import {
  getStationModelRows,
  type StationModelRow,
} from "@/components/home/home-snapshot-helpers";

export const MODALITY_LABELS: Record<string, string> = {
  text: "文本",
  image: "图像",
  file: "文件",
  audio: "音频",
  video: "视频",
};

export const BENCHMARK_LABELS: Record<
  string,
  { label: string; shortLabel: string; description: string }
> = {
  intelligence_index: {
    label: "综合智能指数",
    shortLabel: "综合智能",
    description: "Artificial Analysis 综合推理与知识评估",
  },
  engineering_index: {
    label: "工程指数",
    shortLabel: "工程",
    description: "软件工程与复杂系统实现能力",
  },
  coding_index: {
    label: "编程指数",
    shortLabel: "编程",
    description: "代码生成、调试与重构评测",
  },
  agentic_index: {
    label: "智能体指数",
    shortLabel: "智能体",
    description: "多步工具调用与自主规划能力",
  },
  strategy_and_ops_index: {
    label: "战略与运营指数",
    shortLabel: "战略运营",
    description: "商业分析、流程优化与决策推理",
  },
  finance_and_accounting_index: {
    label: "财务与会计指数",
    shortLabel: "财务会计",
    description: "金融建模、财报分析与定量推理",
  },
  economics_index: {
    label: "经济学指数",
    shortLabel: "经济学",
    description: "宏观与微观经济分析推演",
  },
  legal_index: {
    label: "法律指数",
    shortLabel: "法律",
    description: "法规理解、合同审查与案例推理",
  },
  healthcare_and_medical_index: {
    label: "医疗保健指数",
    shortLabel: "医疗保健",
    description: "临床知识与医学文献分析",
  },
  cyber_index: {
    label: "网络安全指数",
    shortLabel: "网络安全",
    description: "安全审计与漏洞分析能力",
  },
  multilingual_index: {
    label: "多语言指数",
    shortLabel: "多语言",
    description: "跨语种理解与生成质量",
  },
};

export const BENCHMARK_ORDER = [
  "intelligence_index",
  "engineering_index",
  "coding_index",
  "agentic_index",
  "strategy_and_ops_index",
  "finance_and_accounting_index",
  "economics_index",
  "legal_index",
  "healthcare_and_medical_index",
  "cyber_index",
  "multilingual_index",
] as const;

export const PARAMETER_LABELS: Record<string, string> = {
  tools: "工具调用 (tools)",
  tool_choice: "工具选择策略 (tool_choice)",
  structured_outputs: "结构化输出 (structured_outputs)",
  response_format: "响应格式 (response_format)",
  reasoning: "思考推理 (reasoning)",
  include_reasoning: "返回推理过程 (include_reasoning)",
  reasoning_effort: "推理力度控制 (reasoning_effort)",
  max_tokens: "最大输出限制 (max_tokens)",
  max_completion_tokens: "最大补全 Token (max_completion_tokens)",
  stop: "停止序列 (stop)",
  seed: "确定性种子 (seed)",
  verbosity: "输出详细度 (verbosity)",
  temperature: "采样温度 (temperature)",
  top_p: "核采样 (top_p)",
};

export const DESIGN_ARENA_CATEGORY_LABELS: Record<string, string> = {
  webapps: "Web 应用",
  website: "网站设计",
  mobileapps: "移动应用",
  androidnative: "Android 原生",
  gamedev: "游戏开发",
  "3d": "3D 场景",
  blender3d: "Blender 3D",
  codecategories: "编程视觉",
  codetovideo: "代码生成视频",
  pdf: "PDF 排版",
  "python-pptxslides": "幻灯片生成",
  spreadsheet: "电子表格",
};

export function formatReleaseDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return `${dt.getUTCFullYear()}年${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日`;
}

export function formatLatencyAuto(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatPriceOrDash(
  value: number | null | undefined,
  currency: DisplayCurrency
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return formatCurrencyPer1M(value, currency);
}

export function getVendorAccent(vendor: string): {
  badge: string;
  dot: string;
  bar: string;
} {
  const v = vendor.toLowerCase();
  if (v.includes("openai")) {
    return {
      badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      dot: "bg-emerald-500",
      bar: "#10b981",
    };
  }
  if (v.includes("anthropic")) {
    return {
      badge: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      dot: "bg-amber-500",
      bar: "#f59e0b",
    };
  }
  if (v.includes("google")) {
    return {
      badge: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
      dot: "bg-blue-500",
      bar: "#3b82f6",
    };
  }
  return {
    badge: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    dot: "bg-indigo-500",
    bar: "#6366f1",
  };
}

export interface ModelAggregateView {
  model: PublicModel;
  official: OfficialModelSummary | null;
  profile: OfficialModelProfile | null;
  relayRows: StationModelRow[];
  inputPer1M: number | null;
  outputPer1M: number | null;
  blendedPer1M: number | null;
  cacheReadPer1M: number | null;
  cacheWritePer1M: number | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  ttftP50Ms: number | null;
  ttftP90Ms: number | null;
  ttftP99Ms: number | null;
  tpsP50: number | null;
  uptime1dPct: number | null;
  uptime30mPct: number | null;
  vendorUptime30dPct: number | null;
  bestRelayPrice: { price: number; stationName: string; slug: string } | null;
  bestRelayTtft: { ttftMs: number; stationName: string; slug: string } | null;
  bestRelayUptime: { uptimePct: number; stationName: string; slug: string } | null;
}

export function buildModelAggregateView(
  snapshot: Snapshot,
  model: PublicModel,
  profile: OfficialModelProfile | null
): ModelAggregateView {
  const official = findOfficialModel(snapshot, model.id);
  const m = official?.metrics ?? {};
  const relayRows = getStationModelRows(snapshot, model.id);

  const inputPer1M = m.inputUsdPer1M?.value ?? m.channelInputUsdPer1M?.value ?? null;
  const outputPer1M = m.outputUsdPer1M?.value ?? m.channelOutputUsdPer1M?.value ?? null;
  const blendedPer1M =
    inputPer1M !== null && outputPer1M !== null
      ? Number(((inputPer1M * 3 + outputPer1M) / 4).toFixed(4))
      : null;

  let bestRelayPrice: ModelAggregateView["bestRelayPrice"] = null;
  let bestRelayTtft: ModelAggregateView["bestRelayTtft"] = null;
  let bestRelayUptime: ModelAggregateView["bestRelayUptime"] = null;

  for (const r of relayRows) {
    if (
      r.blendedPrice !== null &&
      (!bestRelayPrice || r.blendedPrice < bestRelayPrice.price)
    ) {
      bestRelayPrice = {
        price: r.blendedPrice,
        stationName: r.displayName,
        slug: r.station.slug,
      };
    }
    if (
      r.ttftP50 !== null &&
      (!bestRelayTtft || r.ttftP50 < bestRelayTtft.ttftMs)
    ) {
      bestRelayTtft = {
        ttftMs: r.ttftP50,
        stationName: r.displayName,
        slug: r.station.slug,
      };
    }
    if (
      r.uptimePrimary !== null &&
      (!bestRelayUptime || r.uptimePrimary > bestRelayUptime.uptimePct)
    ) {
      bestRelayUptime = {
        uptimePct: r.uptimePrimary,
        stationName: r.displayName,
        slug: r.station.slug,
      };
    }
  }

  return {
    model,
    official,
    profile,
    relayRows,
    inputPer1M,
    outputPer1M,
    blendedPer1M,
    cacheReadPer1M: m.cacheReadUsdPer1M?.value ?? null,
    cacheWritePer1M: m.cacheWriteUsdPer1M?.value ?? null,
    contextWindow: m.contextWindow?.value ?? null,
    maxOutputTokens: m.maxOutputTokens?.value ?? null,
    ttftP50Ms: m.ttftP50Ms?.value ?? null,
    ttftP90Ms: m.ttftP90Ms?.value ?? null,
    ttftP99Ms: m.ttftP99Ms?.value ?? null,
    tpsP50: m.tpsP50?.value ?? null,
    uptime1dPct: m.uptime1dPct?.value ?? null,
    uptime30mPct: m.uptime30mPct?.value ?? null,
    vendorUptime30dPct: official?.vendorData?.metrics.uptime30dPct?.value ?? null,
    bestRelayPrice,
    bestRelayTtft,
    bestRelayUptime,
  };
}

export function formatContextShort(tokens: number | null | undefined): string {
  if (!tokens) return "—";
  return formatTokensCount(tokens);
}

export function getModelRouteSegments(
  model: PublicModel,
  profile?: OfficialModelProfile | null
): { vendor: string; slug: string } {
  const upstream = profile?.upstreamId?.trim();
  if (upstream && upstream.includes("/")) {
    const [vendor, ...rest] = upstream.split("/");
    const slug = rest.join("/");
    if (vendor && slug) return { vendor, slug };
  }
  return {
    vendor: model.vendor.trim().toLowerCase(),
    slug: model.id,
  };
}

export function buildModelDetailHref(
  model: PublicModel,
  profile?: OfficialModelProfile | null
): string {
  const { vendor, slug } = getModelRouteSegments(model, profile);
  return `/models/${encodeURIComponent(vendor)}/${encodeURIComponent(slug)}`;
}

export function buildModelCompareHref(
  modelA: PublicModel,
  profileA: OfficialModelProfile | null | undefined,
  modelB: PublicModel,
  profileB: OfficialModelProfile | null | undefined
): string {
  const a = getModelRouteSegments(modelA, profileA);
  const b = getModelRouteSegments(modelB, profileB);
  return `/compare/${encodeURIComponent(a.vendor)}/${encodeURIComponent(a.slug)}/${encodeURIComponent(b.vendor)}/${encodeURIComponent(b.slug)}`;
}

export function comparisonPartner(model: PublicModel, models: PublicModel[]) {
  return models.find((m) => m.vendor !== model.vendor) ?? models.find((m) => m.id !== model.id);
}

// Both display orders share one searchable URL.
export function canonicalComparison(
  a: PublicModel,
  b: PublicModel,
  profiles: Record<string, OfficialModelProfile>
) {
  const [first, second] = a.id < b.id ? [a, b] : [b, a];
  return buildModelCompareHref(first, profiles[first.id], second, profiles[second.id]);
}

export function resolveModelByRoute(
  models: PublicModel[],
  profiles: Record<string, OfficialModelProfile>,
  vendorSeg: string,
  slugSeg: string
): PublicModel | null {
  const targetFull = `${vendorSeg}/${slugSeg}`.toLowerCase();
  const targetSlug = slugSeg.toLowerCase();
  const targetDash = targetSlug.replace(/\./g, "-");

  return (
    models.find((m) => {
      const p = profiles[m.id];
      if (p?.upstreamId?.toLowerCase() === targetFull) return true;
      const seg = getModelRouteSegments(m, p);
      return (
        `${seg.vendor}/${seg.slug}`.toLowerCase() === targetFull ||
        m.id.toLowerCase() === targetSlug ||
        m.id.toLowerCase() === targetDash
      );
    }) ?? null
  );
}

export interface CatalogBenchmarkPeer {
  id: string;
  localModelId?: string;
  name: string;
  lab: string;
  labLabel: string;
  inputPer1M: number | null;
  outputPer1M: number | null;
  blendedPer1M: number | null;
  artificialAnalysis: Record<string, number>;
}

const LAB_STYLES: Record<string, { label: string; color: string; short: string }> = {
  openai: { label: "OpenAI", color: "#10b981", short: "OA" },
  anthropic: { label: "Anthropic", color: "#f97316", short: "AI" },
  google: { label: "Google", color: "#3b82f6", short: "G" },
  deepseek: { label: "DeepSeek", color: "#06b6d4", short: "DS" },
  qwen: { label: "Qwen", color: "#8b5cf6", short: "Q" },
  moonshotai: { label: "Moonshot", color: "#ef4444", short: "K" },
  minimax: { label: "MiniMax", color: "#ec4899", short: "M" },
  "z-ai": { label: "Z.ai", color: "#84cc16", short: "Z" },
  meta: { label: "Meta", color: "#2563eb", short: "Mt" },
  "meta-llama": { label: "Meta", color: "#2563eb", short: "Mt" },
  "x-ai": { label: "xAI", color: "#64748b", short: "X" },
  mistralai: { label: "Mistral", color: "#eab308", short: "Mi" },
  amazon: { label: "Amazon", color: "#f59e0b", short: "Am" },
  stepfun: { label: "StepFun", color: "#14b8a6", short: "SF" },
  tencent: { label: "Tencent", color: "#0ea5e9", short: "TX" },
  thinkingmachines: { label: "Thinking", color: "#6366f1", short: "TM" },
};

export function getLabVisual(lab: string): {
  label: string;
  color: string;
  short: string;
} {
  const key = lab.trim().toLowerCase();
  return (
    LAB_STYLES[key] ?? {
      label: lab,
      color: "#6366f1",
      short: lab.slice(0, 2).toUpperCase(),
    }
  );
}

/**
 * Computes the Pareto frontier (lower price & higher intelligence is better).
 * Returns frontier points sorted by ascending price.
 */
export function computeParetoFrontier<
  T extends { id: string; price: number; score: number },
>(points: T[]): { frontier: T[]; frontierIds: Set<string> } {
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(p.score))
    .sort((a, b) => a.price - b.price || b.score - a.score);

  const frontier: T[] = [];
  const frontierIds = new Set<string>();
  let bestScore = -Infinity;

  for (const p of sorted) {
    if (p.score > bestScore) {
      frontier.push(p);
      frontierIds.add(p.id);
      bestScore = p.score;
    }
  }
  return { frontier, frontierIds };
}

/**
 * Returns 'a' | 'b' | 'tie' | null for highlighting the winning cell in 2-model comparison.
 */
export function pickWinner(
  a: number | null | undefined,
  b: number | null | undefined,
  better: "higher" | "lower"
): "a" | "b" | "tie" | null {
  if (
    a === null ||
    a === undefined ||
    b === null ||
    b === undefined ||
    !Number.isFinite(a) ||
    !Number.isFinite(b)
  ) {
    return null;
  }
  if (Math.abs(a - b) < 1e-9) return "tie";
  if (better === "higher") return a > b ? "a" : "b";
  return a < b ? "a" : "b";
}
