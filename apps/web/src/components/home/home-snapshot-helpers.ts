import {
  METRIC_STATUS_LABELS,
  MIN_UPTIME_SAMPLES,
  PROTOCOL_KEYS,
  UPTIME_WINDOW_DAYS,
  type Capability,
  type CapabilityKey,
  type CapabilityStatus,
  type ChannelType,
  type DisplayCurrency,
  type ListedPrice,
  type Metric,
  type Observation,
  type OfficialModelSummary,
  type Outcome,
  type PublicStation,
  type Scenario,
  type Snapshot,
  type Trace,
} from "@ob/contracts/public";
import {
  findOfficialModel,
  formatCurrencyPer1M,
  formatPriceLine,
  getCurrencySymbol,
  getLatestStreamPoint,
} from "@ob/contracts/format-metric";

export interface HomeModelTab {
  id: string;
  name: string;
  shortName: string;
  vendor: string;
  displayOrder: number;
}

export interface StationModelRow {
  station: PublicStation;
  displayName: string;
  obs: Observation;
  channelLabel: string;
  overallScore: number | null;
  fidelityScore: number | null;
  ttftP50: number | null;
  ttftP95: number | null;
  uptime24h: number | null;
  uptime24hMetric: Metric | null;
  uptimeHourly24h: Array<{ hour: string; value: number | null; sampleCount: number }>;
  uptime7d: number | null;
  uptime30d: number | null;
  uptimePrimary: number | null;
  uptimePrimaryMetric: Metric;
  uptimeDaily30d: number[];
  uptimeDailyPrimary: number[];
  tps: number | null;
  itlJitterMs: number | null;
  blendedPrice: number | null;
  priceLabel: string | null;
}

export interface OfficialModelDisplay {
  official: OfficialModelSummary | null;
  blendedPrice: number | null;
  blendedPriceText: string | null;
  inputPricePer1M: number | null;
  outputPricePer1M: number | null;
  ttftP50Ms: number | null;
  ttftP95Ms: number | null;
  tpsP50: number | null;
  uptime1d: number | null;
  uptime30d: number | null;
  uptimePrimary: number | null;
}

export function getHomeUptimeWindowDays(snapshot: Snapshot | null): number {
  return snapshot?.observations[0]?.relay.uptimeWindowDays ?? UPTIME_WINDOW_DAYS;
}

export function getSnapshotCurrency(snapshot: Snapshot | null): DisplayCurrency {
  return snapshot?.displayCurrency ?? "CNY";
}

export function getSnapshotCurrencySymbol(snapshot: Snapshot | null): "¥" | "$" {
  return getCurrencySymbol(getSnapshotCurrency(snapshot));
}

const FLAGSHIP_MODEL_ORDER: readonly string[] = [
  "claude-opus-5-5",
  "claude-fable-5-2",
  "gpt-6-2-sol",
  "gpt-6-3-astra",
  "gemini-4-neon",
];

const TEST_LABEL_PATTERN =
  /验证评测流程用|验证用|测试用|测试|内测|示例数据|示例|Seed\s*Data|cn-test[\w-]*/gi;

export const CAPABILITY_LABELS: Record<CapabilityKey, string> = {
  openaiChat: "OpenAI Chat Completions",
  openaiResponses: "OpenAI Responses API",
  anthropicNative: "Anthropic Messages 原生透传",
  geminiNative: "Gemini Native 端点",
  promptCaching: "Prompt Caching 读取命中",
  toolCalling: "Tool Calling / 并行调用",
  structuredOutput: "Strict JSON Schema",
  extendedThinking: "Extended Thinking / Reasoning",
  streamingSmoothness: "流式平滑度（真流式 ITL）",
};

export const SCENARIO_LABELS: Record<Scenario, string> = {
  heartbeat: "心跳连通",
  stream: "流式长输出",
  native: "原生协议",
  tools: "工具调用",
  structured: "结构化输出",
  cache: "Prompt 缓存",
  thinking: "思考推理",
  code: "代码评测",
  reasoning: "逻辑推理",
  instructions: "多约束指令",
};

export const OUTCOME_LABELS: Record<Outcome, string> = {
  ok: "PASS",
  rate_limit: "限流 429",
  upstream_error: "上游错误",
  protocol_error: "协议异常",
  truncated: "响应截断",
  timeout: "请求超时",
  network_error: "网络异常",
  invalid_probe: "采样异常",
};

export function containsTestWording(text: string | null | undefined): boolean {
  if (!text) return false;
  TEST_LABEL_PATTERN.lastIndex = 0;
  return TEST_LABEL_PATTERN.test(text);
}

export function formatPublicStationName(station: {
  name: string;
  slug: string;
}): string {
  const cleaned = station.name
    .replace(TEST_LABEL_PATTERN, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (cleaned) return cleaned;
  return station.slug.replace(/-verify$|-test$/i, "");
}

export function canonicalChannelLabel(channelType: ChannelType): string {
  switch (channelType) {
    case "pure-official":
      return "纯官转";
    case "hybrid":
      return "官逆混合";
    case "reverse-pool":
      return "逆向池";
    default:
      return "中转站";
  }
}

export function formatChannelLabel(station: {
  channelLabel: string | null;
  channelType: ChannelType;
}): string {
  const raw = station.channelLabel?.trim();
  if (!raw || containsTestWording(raw)) {
    return canonicalChannelLabel(station.channelType);
  }
  return raw;
}

export function formatPublicStationSummary(station: {
  name: string;
  slug: string;
  summary: string | null;
  channelType: ChannelType;
}): string {
  const raw = station.summary?.trim();
  if (!raw || containsTestWording(raw) || raw.includes("打通探测")) {
    return `${formatPublicStationName(station)} 已接入自动化实测，持续观测各旗舰模型的首字延迟、可用率与协议特性支持。`;
  }
  return raw;
}

export function formatPublicHighlights(highlights: string[]): string[] {
  return highlights.filter((h) => {
    const t = h.trim();
    if (!t) return false;
    if (containsTestWording(t)) return false;
    if (/^单模型\s+/.test(t)) return false;
    return true;
  });
}

function flagshipRank(id: string): number {
  const idx = FLAGSHIP_MODEL_ORDER.indexOf(id);
  return idx >= 0 ? idx : 999;
}

export function getHomeModelTabs(snapshot: Snapshot | null): HomeModelTab[] {
  if (!snapshot) return [];
  return [...snapshot.models]
    .filter((m) => m.homeVisible)
    .sort(
      (a, b) =>
        (a.displayOrder ?? 100) - (b.displayOrder ?? 100) ||
        flagshipRank(a.id) - flagshipRank(b.id) ||
        a.id.localeCompare(b.id)
    )
    .map((m) => ({
      id: m.id,
      name: m.displayName,
      shortName: m.shortName,
      vendor: m.vendor,
      displayOrder: m.displayOrder ?? 100,
    }));
}

export function getHomeModelMeta(
  snapshot: Snapshot | null,
  modelId: string
): HomeModelTab {
  const fromAll = snapshot?.models.find((m) => m.id === modelId);
  if (fromAll) {
    return {
      id: fromAll.id,
      name: fromAll.displayName,
      shortName: fromAll.shortName,
      vendor: fromAll.vendor,
      displayOrder: fromAll.displayOrder ?? 100,
    };
  }
  return {
    id: modelId,
    name: modelId,
    shortName: modelId,
    vendor: "",
    displayOrder: 999,
  };
}

export function getDefaultModelId(snapshot: Snapshot | null): string {
  const tabs = getHomeModelTabs(snapshot);
  if (tabs.length === 0) return "";
  if (snapshot) {
    const stationSlugs = new Set(snapshot.stations.map((s) => s.slug));
    for (const tab of tabs) {
      if (
        snapshot.observations.some(
          (o) => o.modelId === tab.id && stationSlugs.has(o.stationSlug)
        )
      ) {
        return tab.id;
      }
    }
  }
  return tabs[0].id;
}

export function getOfficialModelDisplay(
  snapshot: Snapshot | null,
  modelId: string
): OfficialModelDisplay {
  const official = findOfficialModel(snapshot, modelId);
  const m = official?.metrics ?? {};
  const inputDatum = m.inputUsdPer1M ?? m.channelInputUsdPer1M ?? null;
  const outputDatum = m.outputUsdPer1M ?? m.channelOutputUsdPer1M ?? null;
  const inputPricePer1M = inputDatum?.value ?? null;
  const outputPricePer1M = outputDatum?.value ?? null;
  const priceCurrency: DisplayCurrency =
    inputDatum?.unit === "CNY/1M" || outputDatum?.unit === "CNY/1M"
      ? "CNY"
      : inputDatum?.unit === "USD/1M" || outputDatum?.unit === "USD/1M"
        ? "USD"
        : getSnapshotCurrency(snapshot);
  const blendedPrice =
    inputPricePer1M !== null && outputPricePer1M !== null
      ? Number((inputPricePer1M * 0.75 + outputPricePer1M * 0.25).toFixed(2))
      : null;
  const blendedPriceText =
    blendedPrice !== null ? formatCurrencyPer1M(blendedPrice, priceCurrency) : null;
  const ttftP50Ms = m.ttftP50Ms?.value ?? null;
  const ttftP95Ms = m.ttftP95Ms?.value ?? null;
  const tpsP50 = m.tpsP50?.value ?? null;
  const windowDays = getHomeUptimeWindowDays(snapshot);
  const uptime7dVal = official?.vendorData?.metrics.uptime7dPct?.value ?? null;
  const uptime30dVal = official?.vendorData?.metrics.uptime30dPct?.value ?? null;
  const uptime1dVal = m.uptime1dPct?.value ?? null;
  const uptime1d = uptime1dVal ?? uptime7dVal;
  const uptime30d = uptime30dVal ?? uptime1dVal;
  const uptimePrimary =
    windowDays <= 7
      ? (uptime7dVal ?? uptime30dVal ?? uptime1dVal)
      : (uptime30dVal ?? uptime7dVal ?? uptime1dVal);

  return {
    official,
    blendedPrice,
    blendedPriceText,
    inputPricePer1M,
    outputPricePer1M,
    ttftP50Ms,
    ttftP95Ms,
    tpsP50,
    uptime1d,
    uptime30d,
    uptimePrimary,
  };
}

export function measuredValue(metric: Metric | null | undefined): number | null {
  if (!metric || metric.status !== "measured" || metric.value === null) {
    return null;
  }
  return metric.value;
}

export function metricStatusText(metric: Metric | null | undefined): string {
  if (!metric) return "未测";
  if (metric.status === "insufficient_samples") {
    return `采集中 (${metric.sampleCount}/${MIN_UPTIME_SAMPLES})`;
  }
  return METRIC_STATUS_LABELS[metric.status] ?? "未测";
}

export function formatProbes24h(n: number): string {
  if (n >= 10000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `${n}`;
}

export function formatIsoShort(iso: string): string {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(5, 16);
}

export function findMatchingPrice(
  prices: ListedPrice[],
  modelId: string
): ListedPrice | null {
  return (
    prices.find((p) => p.modelId === modelId) ??
    prices.find((p) => p.modelId === null) ??
    null
  );
}

export function computeBlendedPrice(price: ListedPrice | null): number | null {
  if (!price || price.unit !== "per1mTokens") return null;
  const input = price.inputAmount !== null ? Number(price.inputAmount) : NaN;
  const output = price.outputAmount !== null ? Number(price.outputAmount) : NaN;
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  return Number((input * 0.75 + output * 0.25).toFixed(2));
}

export function getStationModelRows(
  snapshot: Snapshot | null,
  modelId: string
): StationModelRow[] {
  if (!snapshot || !modelId) return [];
  const stationBySlug = new Map(snapshot.stations.map((s) => [s.slug, s]));
  const rows: StationModelRow[] = [];

  for (const obs of snapshot.observations) {
    if (obs.modelId !== modelId) continue;
    const station = stationBySlug.get(obs.stationSlug);
    if (!station) continue;

    const latestStream = getLatestStreamPoint(obs);
    const matchedPrice = findMatchingPrice(station.prices, modelId);
    const windowDays = getHomeUptimeWindowDays(snapshot);
    const uptime24hMetric = obs.relay.uptime24h ?? null;
    const uptimeHourly24h = (obs.relay.uptimeHourly24h ?? []).map((p) => ({
      hour: p.hour,
      value: measuredValue(p.rate),
      sampleCount: p.rate.sampleCount,
    }));
    const uptimePrimaryMetric = obs.relay.uptimeWindow ?? obs.relay.uptime7d;
    const uptimeDaily30d = obs.relay.uptimeDaily30d
      .map((d) => measuredValue(d.rate))
      .filter((v): v is number => v !== null);
    const uptimeDailyPrimary = uptimeDaily30d.slice(-windowDays);

    rows.push({
      station,
      displayName: formatPublicStationName(station),
      obs,
      channelLabel: formatChannelLabel(station),
      overallScore:
        typeof station.overallScore === "number" ? station.overallScore : null,
      fidelityScore: measuredValue(obs.fidelityScore),
      ttftP50: measuredValue(obs.relay.ttftP50Ms),
      ttftP95: measuredValue(obs.relay.ttftP95Ms),
      uptime24h: measuredValue(uptime24hMetric),
      uptime24hMetric,
      uptimeHourly24h,
      uptime7d: measuredValue(obs.relay.uptime7d),
      uptime30d: measuredValue(obs.relay.uptime30d),
      uptimePrimary: measuredValue(uptimePrimaryMetric),
      uptimePrimaryMetric,
      uptimeDaily30d,
      uptimeDailyPrimary,
      tps: measuredValue(latestStream?.tps),
      itlJitterMs: measuredValue(latestStream?.itlJitterMs),
      blendedPrice: computeBlendedPrice(matchedPrice),
      priceLabel: matchedPrice ? formatPriceLine(matchedPrice) : null,
    });
  }

  return rows;
}

export function getCapability(
  obs: Observation,
  key: CapabilityKey
): Capability | null {
  return obs.capabilities.find((c) => c.key === key) ?? null;
}

export function hasAnyVerifiedProtocol(obs: Observation): boolean {
  return PROTOCOL_KEYS.some(
    (k) => getCapability(obs, k)?.status === "verified"
  );
}

export function channelBadgeClass(channelType: ChannelType): string {
  switch (channelType) {
    case "pure-official":
      return "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25";
    case "hybrid":
      return "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25";
    case "reverse-pool":
      return "text-red-700 dark:text-red-300 bg-red-500/10 border-red-500/25";
    default:
      return "text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border-indigo-500/25";
  }
}

export interface TraceSample {
  station: PublicStation;
  displayName: string;
  obs: Observation;
  trace: Trace;
}

export function pickTraceSample(
  snapshot: Snapshot | null,
  selectedModel: string,
  scenarios: readonly Scenario[],
  requireUsage = false
): TraceSample | null {
  if (!snapshot) return null;
  const stationBySlug = new Map(snapshot.stations.map((s) => [s.slug, s]));
  const scenarioSet = new Set<Scenario>(scenarios);

  const candidates: TraceSample[] = [];
  for (const obs of snapshot.observations) {
    const station = stationBySlug.get(obs.stationSlug);
    if (!station) continue;
    for (const trace of obs.recentTraces) {
      if (!scenarioSet.has(trace.scenario)) continue;
      if (requireUsage && !trace.usage) continue;
      candidates.push({
        station,
        displayName: formatPublicStationName(station),
        obs,
        trace,
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aSel = a.obs.modelId === selectedModel ? 1 : 0;
    const bSel = b.obs.modelId === selectedModel ? 1 : 0;
    if (aSel !== bSel) return bSel - aSel;
    return b.trace.at.localeCompare(a.trace.at);
  });

  return candidates[0];
}

export function formatCapabilityStatusShort(status: CapabilityStatus): string {
  switch (status) {
    case "verified":
      return "实测通过";
    case "partial":
      return "部分核验";
    case "miss":
      return "未见命中";
    case "unsupported":
      return "不支持 / 未通过";
    case "inconclusive":
      return "证据不足";
    case "unmeasured":
      return "未测";
  }
}
