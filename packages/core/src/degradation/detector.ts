import crypto from "node:crypto";
import type { BenchGeckoFinding, StatusVendor, VendorStatusResult } from "./fetchers";

export type DegradationEventType =
  | "UPSTREAM_FINDING"
  | "SERVING_OUTAGE"
  | "SUSPECTED_DEGRADATION";

export interface EnabledModelTarget {
  id: string;
  vendor: string;
  displayName: string;
  slug: string;
  vendorKey: StatusVendor | null;
}

export interface DriftBatchInput {
  modelId: string;
  driftScore: number | null;
  benchAvgScore: number | null;
  benchRank: number | null;
  driftStatus: string;
  flippedAnswers: number | null;
  refusals: number | null;
  runDate: string;
  asOf: string;
}

export interface DetectedEvent {
  eventKey: string;
  eventType: DegradationEventType;
  modelId: string | null;
  vendor: string;
  title: string;
  summary: string;
  sourceUrl: string | null;
  driftScore: number | null;
  baselineScore: number | null;
  dropPoints: number | null;
  dropPct: number | null;
  statuspageIndicator: string | null;
  statuspageSummary: string | null;
}

export function normalizeModelSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function normalizeVendorKey(vendor: string): StatusVendor | null {
  const v = vendor.trim().toLowerCase();
  if (v.includes("openai")) return "openai";
  if (v.includes("anthropic") || v.includes("claude")) return "anthropic";
  if (v.includes("google") || v.includes("gemini")) return "google";
  return null;
}

export function computeBatchHash(input: DriftBatchInput): string {
  const canonical = JSON.stringify({
    modelId: input.modelId,
    driftScore: input.driftScore,
    benchAvgScore: input.benchAvgScore,
    benchRank: input.benchRank,
    driftStatus: input.driftStatus,
    flippedAnswers: input.flippedAnswers,
    refusals: input.refusals,
    runDate: input.runDate,
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function isDuplicateBatch(
  existingHashes: ReadonlySet<string>,
  nextHash: string
): boolean {
  return existingHashes.has(nextHash);
}

export function isVendorOutage(status: VendorStatusResult | null | undefined): boolean {
  if (!status) return false;
  return ["minor", "major", "critical"].includes(status.indicator) && status.unresolvedCount > 0;
}

export function evaluateDriftDrop(params: {
  modelId: string;
  modelName: string;
  vendor: string;
  driftScore: number | null;
  recentScores: number[];
  thresholdPoints: number;
  thresholdPct: number;
  statuspage: VendorStatusResult | null;
  runDate: string;
  sourceUrl: string | null;
}): DetectedEvent | null {
  const {
    modelId,
    modelName,
    vendor,
    driftScore,
    recentScores,
    thresholdPoints,
    thresholdPct,
    statuspage,
    runDate,
    sourceUrl,
  } = params;

  if (driftScore === null || !Number.isFinite(driftScore)) return null;
  const validHistory = recentScores.filter((s) => Number.isFinite(s)).slice(0, 4);
  if (validHistory.length === 0) return null;

  const baseline =
    validHistory.reduce((acc, v) => acc + v, 0) / validHistory.length;
  const dropPoints = Math.round((baseline - driftScore) * 100) / 100;
  const dropPct =
    baseline > 0 ? Math.round(((baseline - driftScore) / baseline) * 10000) / 100 : 0;

  if (dropPoints < thresholdPoints && dropPct < thresholdPct) {
    return null;
  }

  const outage = isVendorOutage(statuspage);
  const eventType: DegradationEventType = outage
    ? "SERVING_OUTAGE"
    : "SUSPECTED_DEGRADATION";

  return {
    eventKey: `${eventType.toLowerCase()}:${modelId}:${runDate}:${driftScore.toFixed(2)}`,
    eventType,
    modelId,
    vendor,
    title: outage
      ? `${modelName} 漂移分下降（同期出现推理 API 故障）`
      : `${modelName} 疑似模型降质（-${dropPoints.toFixed(1)} 分 / -${dropPct.toFixed(1)}%）`,
    summary: outage
      ? `漂移分由近 ${validHistory.length} 次均值 ${baseline.toFixed(1)} 降至 ${driftScore.toFixed(1)}，同期推理 API 公告：${statuspage?.summary ?? "Active incident"}`
      : `漂移分由近 ${validHistory.length} 次均值 ${baseline.toFixed(1)} 降至 ${driftScore.toFixed(1)}（跌幅 ${dropPct.toFixed(1)}%），${statuspage ? "暂无匹配该模型的推理故障公告" : "同期 API 公告信息不足，原因待核实"}。`,
    sourceUrl,
    driftScore,
    baselineScore: Math.round(baseline * 100) / 100,
    dropPoints,
    dropPct,
    statuspageIndicator: statuspage?.indicator ?? null,
    statuspageSummary: statuspage?.summary || null,
  };
}

export function extractNewFindingEvents(
  findings: BenchGeckoFinding[],
  enabledBySlug: ReadonlyMap<string, EnabledModelTarget>,
  existingEventKeys: ReadonlySet<string>
): DetectedEvent[] {
  const events: DetectedEvent[] = [];
  for (const f of findings) {
    // Ignore non-model market/company news (e.g. kind === "news")
    if (f.kind !== "finding" || !f.model_slug) continue;
    const slug = normalizeModelSlug(f.model_slug);
    const target = enabledBySlug.get(slug);
    if (!target) continue;

    const keyHash = crypto
      .createHash("sha256")
      .update(`${target.id}|${f.date}|${f.url ?? f.title}`)
      .digest("hex")
      .slice(0, 24);
    const eventKey = `finding:${target.id}:${keyHash}`;
    if (existingEventKeys.has(eventKey)) continue;

    events.push({
      eventKey,
      eventType: "UPSTREAM_FINDING",
      modelId: target.id,
      vendor: target.vendor,
      title: f.title.slice(0, 250),
      summary: (f.summary || f.headline || f.title).slice(0, 500),
      sourceUrl: f.url ?? "https://benchgecko.ai/gecko-tests",
      driftScore: null,
      baselineScore: null,
      dropPoints: null,
      dropPct: null,
      statuspageIndicator: null,
      statuspageSummary: null,
    });
  }
  return events;
}
