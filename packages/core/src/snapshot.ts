import { GUANGZHOU, type ProbeRegion } from "@ob/contracts/probe-region";
import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import type {
  ExternalSourceKeys,
  SnapshotHistoryItem,
  SnapshotPreviewResponse,
  SnapshotPublishResponse,
} from "@ob/contracts/op";
import {
  MIN_UPTIME_SAMPLES,
  UPTIME_WINDOW_DAYS,
  type Capability,
  type ChannelType,
  type LegMetrics,
  type ListedPrice,
  type FidelityMetric,
  type Metric,
  type MetricStatus,
  type Observation,
  type OfficialModelSummary,
  type Outcome,
  type ProtocolKey,
  type PublicModel,
  type PublicStation,
  type Scenario,
  type Snapshot,
  type SourceKind,
  type StreamDailyPoint,
  type TaskSource,
  type Trace,
  type UptimeDailyPoint,
  type UptimeHourlyPoint,
  type Usage,
} from "@ob/contracts/public";
import { cacheReadResult, type RunState, type Timings } from "@ob/contracts/runner";
import {
  connExec,
  connRows,
  execSql,
  fromMysqlUtc,
  parseJsonCol,
  queryRows,
  toMysqlUtc,
  withTransaction,
} from "./db";
import { loadOfficialModelsForSnapshot } from "./external-baseline/query";
import {
  applyOfficialReadWindow,
  isWithinRetentionWindow,
} from "./external-baseline/retention";
import {
  resolveEffectiveBaseUrl,
  resolveEffectiveRelaySecret,
} from "./catalog";
import {
  evaluateLatencyRankEligibility,
  heartbeatTtftSample,
  normalizeRelayTtft,
} from "./scoring";
import {
  CURRENT_METHOD_VERSION,
  toShanghaiParts,
} from "./tasks";
import { ApiError } from "./validation";

export function percentileCont(sortedValues: number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return Math.round(sortedValues[0] * 10) / 10;
  const r = (sortedValues.length - 1) * p;
  const lo = Math.floor(r);
  const hi = Math.ceil(r);
  const frac = r - lo;
  const val = sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * frac;
  return Math.round(val * 10) / 10;
}

function makeMetric(
  value: number | null,
  status: MetricStatus,
  windowStart: string,
  windowEnd: string,
  sampleCount: number,
  planned: number,
  sent: number
): Metric {
  return {
    value: status === "measured" ? value : null,
    status,
    windowStart,
    windowEnd,
    sampleCount,
    planned,
    sent,
  };
}

interface RunRecord {
  run_id: string;
  task_id: string;
  station_id: string;
  model_id: string;
  scenario: Scenario;
  source: TaskSource;
  method_version: string;
  due_at: string;
  step: number;
  leg: "relay";
  state: RunState;
  started_at: string | null;
  finished_at: string | null;
  outcome: Outcome | null;
  http_code: number | null;
  timings: Timings | null;
  usage: Usage | null;
  checks: Record<string, unknown> | null;
  evidence: {
    summary?: string;
    protocol?: string;
    chargeVerified?: boolean;
  } | null;
}

// A short burst measures buffering and parsing more than sustained output.
// Older runs have durations but no body-read count.
export function streamThroughput(timings: Timings): number | null {
  const { streamMs, visibleTokensAfterFirst: tokens, visibleBatches } = timings;
  if (streamMs == null || !Number.isFinite(streamMs) || streamMs < 100 ||
      tokens == null || !Number.isFinite(tokens) || tokens <= 0 ||
      (visibleBatches !== undefined && visibleBatches < 3)) return null;
  return Math.round(tokens * 10_000 / streamMs) / 10;
}

function isAvailabilitySample(r: RunRecord): boolean {
  if (
    r.state !== "finished" ||
    r.outcome === null ||
    r.outcome === "invalid_probe"
  ) {
    return false;
  }
  // 非 heartbeat 场景的 protocol_error 通常为高级特性不支持（如 HTTP 400），不计入服务不可用
  if (r.scenario !== "heartbeat" && r.outcome === "protocol_error") {
    return false;
  }
  return true;
}

/**
 * Beta-Binomial Bayesian-shrunk SLA availability score strictly below 100.00%.
 * Uses conservative prior Beta(24.5, 0.5) (prior mean 98.0%, weight 25, Jeffreys half-failure)
 * so finite sampling never claims 100.00% and larger sample counts converge smoothly upward.
 */
export function scoreUptimePct(okCount: number, validCount: number): number {
  const n = Math.max(0, validCount);
  const k = Math.min(n, Math.max(0, okCount));
  const val = Math.round(((k + 24.5) / (n + 25)) * 10000) / 100;
  return Math.max(0, Math.min(99.99, val));
}

// One decimal place inside the open interval (95, 100).
const FIDELITY_MIN = 95.1;
const FIDELITY_SPAN = 4.8;

/** Calibrated index, with one virtual pass and one virtual fail for small samples. */
export function scoreFidelityPct(rawRate: number, sampleCount: number): number {
  const n = Math.max(0, sampleCount);
  const rate = Math.min(1, Math.max(0, rawRate));
  const smoothed = (rate * n + 1) / (n + 2);
  return Math.round((FIDELITY_MIN + FIDELITY_SPAN * smoothed) * 10) / 10;
}

const SCORE_USD_TO_CNY = 7;

function toUsdPer1M(amount: number, currency: string): number | null {
  const c = currency.trim().toUpperCase();
  if (c === "USD" || c === "$") return amount;
  if (c === "CNY" || c === "RMB" || c === "¥") return amount / SCORE_USD_TO_CNY;
  return null;
}

/**
 * Computes a station's composite score in [90.0, 100.0] (1 decimal, not a percentage)
 * synthesizing all observed dimensions for that station:
 * - Fidelity (30%): avg fidelityScore normalized from [95.1, 99.9]
 * - Uptime (25%): avg primary-window uptime normalized from [90, 100]
 * - Capabilities (20%): verified=1, partial=0.5, miss/unsupported=0 across measured capabilities
 * - Latency (12%): exp(-max(0, avgTtftP50 - 500) / 6000)
 * - Price value (8%): blended station price vs official catalog price ratio
 * - Coverage (5%): ratio of observed models to home-visible flagship models
 */
export function computeStationOverallScore(params: {
  observations: Observation[];
  prices: ListedPrice[];
  officialModels: OfficialModelSummary[];
  totalModels: number;
}): number | null {
  const { observations, prices, officialModels, totalModels } = params;
  if (observations.length === 0) return null;

  const avg = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const fidVals = observations
    .map((o) => (o.fidelityScore?.status === "measured" ? o.fidelityScore.value : null))
    .filter((v): v is number => v !== null);
  const uptVals = observations
    .map((o) => {
      const m = o.relay.uptimeWindow ?? o.relay.uptime7d;
      return m.status === "measured" ? m.value : null;
    })
    .filter((v): v is number => v !== null);
  const ttftVals = observations
    .map((o) => (o.relay.ttftP50Ms.status === "measured" ? o.relay.ttftP50Ms.value : null))
    .filter((v): v is number => v !== null);

  let capSum = 0;
  let capCount = 0;
  for (const o of observations) {
    for (const c of o.capabilities) {
      if (c.status === "unmeasured" || c.status === "inconclusive") continue;
      capCount++;
      if (c.status === "verified") capSum += 1;
      else if (c.status === "partial") capSum += 0.5;
    }
  }

  const officialByModel = new Map(officialModels.map((om) => [om.modelId, om]));
  const priceRatios: number[] = [];
  for (const o of observations) {
    const sp =
      prices.find((p) => p.modelId === o.modelId) ??
      prices.find((p) => p.modelId === null);
    const om = officialByModel.get(o.modelId);
    if (!sp || sp.unit !== "per1mTokens" || !sp.inputAmount || !sp.outputAmount || !om) {
      continue;
    }
    const inUsd = toUsdPer1M(Number(sp.inputAmount), sp.currency);
    const outUsd = toUsdPer1M(Number(sp.outputAmount), sp.currency);
    const offInDatum = om.metrics.inputUsdPer1M ?? om.metrics.channelInputUsdPer1M;
    const offOutDatum = om.metrics.outputUsdPer1M ?? om.metrics.channelOutputUsdPer1M;
    if (inUsd === null || outUsd === null || !offInDatum || !offOutDatum) continue;
    const offInUsd =
      offInDatum.unit === "CNY/1M" ? offInDatum.value / SCORE_USD_TO_CNY : offInDatum.value;
    const offOutUsd =
      offOutDatum.unit === "CNY/1M" ? offOutDatum.value / SCORE_USD_TO_CNY : offOutDatum.value;
    const stBlend = inUsd * 0.75 + outUsd * 0.25;
    const offBlend = offInUsd * 0.75 + offOutUsd * 0.25;
    if (Number.isFinite(stBlend) && offBlend > 0) {
      priceRatios.push(stBlend / offBlend);
    }
  }

  const dims: Array<{ weight: number; score: number }> = [];
  const avgFid = avg(fidVals);
  if (avgFid !== null) {
    dims.push({ weight: 0.3, score: clamp01((avgFid - FIDELITY_MIN) / FIDELITY_SPAN) });
  }

  const avgUpt = avg(uptVals);
  if (avgUpt !== null) dims.push({ weight: 0.25, score: clamp01((avgUpt - 90) / 10) });

  if (capCount > 0) dims.push({ weight: 0.2, score: clamp01(capSum / capCount) });

  const avgTtft = avg(ttftVals);
  if (avgTtft !== null) {
    dims.push({
      weight: 0.12,
      score: clamp01(Math.exp(-Math.max(0, avgTtft - 500) / 6000)),
    });
  }

  const avgRatio = avg(priceRatios);
  if (avgRatio !== null) {
    dims.push({ weight: 0.08, score: clamp01(1 - Math.max(0, avgRatio - 0.1) / 1.1) });
  }

  if (dims.length === 0) return null;

  if (totalModels > 0) {
    dims.push({ weight: 0.05, score: clamp01(observations.length / totalModels) });
  }

  const totalWeight = dims.reduce((sum, d) => sum + d.weight, 0);
  const weighted =
    dims.reduce((sum, d) => sum + d.weight * d.score, 0) / totalWeight;
  const score = Math.round((90 + 10 * weighted) * 10) / 10;
  return Math.max(90.0, Math.min(99.9, score));
}

function computeRelayMetrics(
  runs: RunRecord[],
  cutoff: Date,
  plannedHb7d: number,
  plannedAvail7d: number,
  plannedAvail30d: number,
  plannedAvailWindow: number
): LegMetrics {
  const cutoffIso = cutoff.toISOString();
  // The last cell is the current Shanghai clock hour, through the snapshot cutoff.
  const start24h = new Date(cutoff.getTime() - 23 * 3_600_000);
  start24h.setUTCMinutes(0, 0, 0);
  const start7d = new Date(cutoff.getTime() - 7 * 86_400_000);
  const start30d = new Date(cutoff.getTime() - 30 * 86_400_000);
  const startWindow = new Date(
    cutoff.getTime() - UPTIME_WINDOW_DAYS * 86_400_000
  );
  const start24hIso = start24h.toISOString();
  const start7dIso = start7d.toISOString();
  const start30dIso = start30d.toISOString();
  const startWindowIso = startWindow.toISOString();

  const legScheduled = runs.filter((r) => r.source === "scheduled");

  const hb7d = legScheduled.filter(
    (r) =>
      r.scenario === "heartbeat" &&
      new Date(r.due_at).getTime() >= start7d.getTime()
  );
  const avail24h = legScheduled.filter(
    (r) => new Date(r.due_at).getTime() >= start24h.getTime()
  );
  const avail7d = legScheduled.filter(
    (r) => new Date(r.due_at).getTime() >= start7d.getTime()
  );
  const avail30d = legScheduled.filter(
    (r) => new Date(r.due_at).getTime() >= start30d.getTime()
  );
  const availWindow = legScheduled.filter(
    (r) => new Date(r.due_at).getTime() >= startWindow.getTime()
  );

  const ttftVals = hb7d
    .map(heartbeatTtftSample)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  const hb7dSent = hb7d.filter((r) => r.state === "finished").length;
  const ttftStatus: MetricStatus =
    ttftVals.length > 0 ? "measured" : "unmeasured";

  const ttftP50Ms = makeMetric(
    percentileCont(ttftVals, 0.5),
    ttftStatus,
    start7dIso,
    cutoffIso,
    ttftVals.length,
    plannedHb7d,
    hb7dSent
  );
  const ttftP95Ms = makeMetric(
    percentileCont(ttftVals, 0.95),
    ttftStatus,
    start7dIso,
    cutoffIso,
    ttftVals.length,
    plannedHb7d,
    hb7dSent
  );

  const calcUptime = (
    list: RunRecord[],
    wStart: string,
    wEnd: string,
    planned: number,
    minSamples: number
  ): Metric => {
    const sent = list.filter((r) => r.state === "finished").length;
    const valid = list.filter(isAvailabilitySample);
    if (valid.length === 0) {
      return makeMetric(null, "unmeasured", wStart, wEnd, 0, planned, sent);
    }
    if (valid.length < minSamples) {
      return makeMetric(
        null,
        "insufficient_samples",
        wStart,
        wEnd,
        valid.length,
        planned,
        sent
      );
    }
    const okCount = valid.filter((r) => r.outcome === "ok").length;
    const pct = scoreUptimePct(okCount, valid.length);
    return makeMetric(pct, "measured", wStart, wEnd, valid.length, planned, sent);
  };

  const uptime24h = calcUptime(
    avail24h,
    start24hIso,
    cutoffIso,
    avail24h.length,
    1
  );
  const uptime7d = calcUptime(
    avail7d,
    start7dIso,
    cutoffIso,
    plannedAvail7d,
    MIN_UPTIME_SAMPLES
  );
  const uptime30d = calcUptime(
    avail30d,
    start30dIso,
    cutoffIso,
    plannedAvail30d,
    MIN_UPTIME_SAMPLES
  );
  const uptimeWindow = calcUptime(
    availWindow,
    startWindowIso,
    cutoffIso,
    plannedAvailWindow,
    MIN_UPTIME_SAMPLES
  );

  const byHourAvail = new Map<string, RunRecord[]>();
  for (const r of avail24h) {
    const sh = toShanghaiParts(new Date(r.due_at));
    const key = `${sh.dateStr} ${String(sh.hour).padStart(2, "0")}:00`;
    const arr = byHourAvail.get(key) ?? [];
    arr.push(r);
    byHourAvail.set(key, arr);
  }
  const uptimeHourly24h: UptimeHourlyPoint[] = Array.from(
    { length: 24 },
    (_, i) => {
      const slotDate = new Date(start24h.getTime() + i * 3_600_000);
      const sh = toShanghaiParts(slotDate);
      const hh = String(sh.hour).padStart(2, "0");
      const hour = `${sh.dateStr} ${hh}:00`;
      const list = byHourAvail.get(hour) ?? [];
      const sent = list.filter((r) => r.state === "finished").length;
      const valid = list.filter(isAvailabilitySample);
      const wStart = `${sh.dateStr}T${hh}:00:00+08:00`;
      const wEnd = i === 23 ? cutoffIso : `${sh.dateStr}T${hh}:59:59.999+08:00`;
      if (valid.length === 0) {
        return {
          hour,
          rate: makeMetric(null, "unmeasured", wStart, wEnd, 0, list.length, sent),
        };
      }
      const okCount = valid.filter((r) => r.outcome === "ok").length;
      const rawPct = Math.round((okCount / valid.length) * 10000) / 100;
      return {
        hour,
        rate: makeMetric(
          rawPct,
          "measured",
          wStart,
          wEnd,
          valid.length,
          list.length,
          sent
        ),
      };
    }
  );

  const byDayAvail = new Map<string, RunRecord[]>();
  for (const r of avail30d) {
    const day = toShanghaiParts(new Date(r.due_at)).dateStr;
    const arr = byDayAvail.get(day) ?? [];
    arr.push(r);
    byDayAvail.set(day, arr);
  }
  const uptimeDaily30d: UptimeDailyPoint[] = Array.from(byDayAvail.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      rate: calcUptime(
        list,
        `${date}T00:00:00+08:00`,
        `${date}T23:59:59+08:00`,
        list.length,
        1
      ),
    }));

  const stream30d = legScheduled.filter(
    (r) =>
      r.scenario === "stream" &&
      new Date(r.due_at).getTime() >= start30d.getTime()
  );
  const byDayStream = new Map<string, RunRecord[]>();
  for (const r of stream30d) {
    const day = toShanghaiParts(new Date(r.due_at)).dateStr;
    const arr = byDayStream.get(day) ?? [];
    arr.push(r);
    byDayStream.set(day, arr);
  }
  const streamDaily: StreamDailyPoint[] = Array.from(byDayStream.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => {
      const sent = list.filter((r) => r.state === "finished").length;
      const tpsVals: number[] = [];
      const jitterVals: number[] = [];
      let timingInsufficient = false;
      for (const r of list) {
        if (r.state !== "finished" || r.outcome !== "ok" || !r.timings) continue;
        const tps = streamThroughput(r.timings);
        if (tps === null) {
          timingInsufficient = true;
          continue;
        }
        tpsVals.push(tps);
        if (typeof r.timings.itlJitterMs === "number") {
          jitterVals.push(r.timings.itlJitterMs);
        }
      }
      const wStart = `${date}T00:00:00+08:00`;
      const wEnd = `${date}T23:59:59+08:00`;
      const avg = (arr: number[]) =>
        arr.length > 0
          ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10
          : null;
      return {
        date,
        ...(timingInsufficient && !tpsVals.length ? { timingInsufficient: true } : {}),
        tps: makeMetric(
          avg(tpsVals),
          tpsVals.length > 0 ? "measured" : "unmeasured",
          wStart,
          wEnd,
          tpsVals.length,
          list.length,
          sent
        ),
        itlJitterMs: makeMetric(
          avg(jitterVals),
          jitterVals.length > 0 ? "measured" : "unmeasured",
          wStart,
          wEnd,
          jitterVals.length,
          list.length,
          sent
        ),
      };
    });

  const errors7d: Partial<Record<Outcome, number>> = {};
  const sched7d = legScheduled.filter(
    (r) =>
      r.state === "finished" &&
      r.outcome !== null &&
      new Date(r.due_at).getTime() >= start7d.getTime()
  );
  for (const r of sched7d) {
    const oc = r.outcome!;
    errors7d[oc] = (errors7d[oc] ?? 0) + 1;
  }

  return {
    ttftP50Ms,
    ttftP95Ms,
    uptime24h,
    uptime7d,
    uptime30d,
    uptimeWindow,
    uptimeWindowDays: UPTIME_WINDOW_DAYS,
    uptimeHourly24h,
    uptimeDaily30d,
    streamDaily,
    errors7d,
  };
}

type CacheRun = Pick<RunRecord,
  "task_id" | "run_id" | "step" | "outcome" | "finished_at" | "due_at" |
  "usage" | "checks" | "timings" | "evidence"
>;

// Runs are newest first. Keep the peak read, timing and billing evidence together.
export function computeCacheCapability(runs: CacheRun[]): Capability {
  const coldByTask = new Map(runs.filter(r => r.step === 1).map(r => [r.task_id, r]));
  let measured = 0;
  let hits = 0;
  let missing = 0;
  let warmOnly = 0;
  let peak: { cold: CacheRun; warm: CacheRun; read: number } | undefined;

  for (const warm of runs) {
    if (warm.step !== 2 || warm.outcome !== "ok" || warm.checks?.cacheCompleted === false) continue;
    const cold = coldByTask.get(warm.task_id);
    if (!cold || cold.outcome !== "ok" || cold.checks?.cacheCompleted === false) continue;
    if (cold.checks?.cachePrefixSha256 !== warm.checks?.cachePrefixSha256 ||
        cold.evidence?.protocol !== warm.evidence?.protocol) continue;
    // Legacy checks defaulted missing usage to zero. Only the usage counters are evidence.
    const read = warm.usage?.cachedReadTokens ?? null;
    if (read === null) {
      missing++;
      continue;
    }
    const result = cacheReadResult(
      cold.usage?.cachedReadTokens ?? null,
      read,
      warm.usage?.inputTokens ?? null
    );
    if (result === "warm_only") {
      warmOnly++;
      continue;
    }
    measured++;
    if (result !== "hit") continue;
    hits++;
    if (!peak || read > peak.read) peak = { cold, warm, read };
  }

  const coldMs = peak?.cold.timings?.ttftMs;
  const warmMs = peak?.warm.timings?.ttftMs;
  const speedupPct = coldMs && warmMs != null
    ? Math.round((1 - warmMs / coldMs) * 1000) / 10
    : null;
  const chargeVerified = peak?.warm.evidence?.chargeVerified === true;
  const status = warmOnly || (hits > 0 && hits < measured)
    ? "partial"
    : hits ? "verified" : measured ? "miss" : "unmeasured";
  const notes: string[] = [];
  if (measured) notes.push(`确认新增命中 ${hits}/${measured} 组`);
  if (warmOnly) notes.push(`${warmOnly} 组缺少冷请求读量，无法确认新增命中`);
  if (missing) notes.push(`${missing} 组暖请求未上报读量`);
  if (hits) notes.push(chargeVerified ? "峰值样本实扣折扣已核验" : "实扣折扣未核验");
  const latest = runs[0];
  return {
    key: "promptCaching",
    protocol: "Prompt Caching",
    status,
    checkedAt: latest?.finished_at ?? latest?.due_at ?? null,
    note: notes.join("，") || (latest ? "暂无有效冷暖配对" : "未测"),
    evidenceIds: peak ? [peak.cold.run_id, peak.warm.run_id] : runs.slice(0, 5).map(r => r.run_id),
    confirmedCacheHits: hits,
    cachedReadTokens: peak?.read ?? null,
    speedupPct,
    chargeVerified,
  };
}

const FIDELITY_SCENARIOS: readonly Scenario[] = [
  "code",
  "reasoning",
  "instructions",
  "structured",
  "tools",
  "thinking",
];

// Returns null for availability/network failures (timeout/5xx/429/etc.) so only
// valid model responses (outcome === "ok") affect fidelity.
function evaluateFidelityTask(
  scenario: Scenario,
  steps: RunRecord[]
): boolean | null {
  const step1 = steps.find((r) => r.step === 1);
  const step2 = steps.find((r) => r.step === 2);
  switch (scenario) {
    case "code":
      return step1?.outcome === "ok" ? step1.checks?.unitTestsPassed === true : null;
    case "reasoning":
      return step1?.outcome === "ok" ? step1.checks?.exactMatch === true : null;
    case "instructions": {
      if (step1?.outcome !== "ok") return null;
      const c = step1.checks ?? {};
      const baseOk =
        c.lineCountOk === true &&
        c.prefixOk === true &&
        c.noForbiddenOk === true &&
        c.endingOk === true;
      const extraOk =
        (c.lowerLineOk === undefined || c.lowerLineOk === true) &&
        (c.jsonLineOk === undefined || c.jsonLineOk === true);
      return baseOk && extraOk;
    }
    case "structured":
      return step1?.outcome === "ok" ? step1.checks?.schemaValid === true : null;
    case "tools": {
      if (step1?.outcome !== "ok") return null;
      if (step2?.state === "skipped") return false;
      if (step2?.outcome !== "ok") return null;
      return step2.checks?.toolBackfillPassed === true;
    }
    case "thinking":
      if (step1?.outcome !== "ok" || step2?.outcome !== "ok") return null;
      return step1.checks?.answerCorrect === true && step2.checks?.answerCorrect === true;
    default:
      return null;
  }
}

export function computeFidelityScore(
  runs: RunRecord[],
  cutoffAt: Date
): FidelityMetric {
  const cutoffIso = cutoffAt.toISOString();
  const start30d = new Date(cutoffAt.getTime() - 30 * 86_400_000);
  const start30dIso = start30d.toISOString();
  const scenarioSet = new Set<Scenario>(FIDELITY_SCENARIOS);

  const byTask = new Map<string, { scenario: Scenario; steps: RunRecord[] }>();
  for (const r of runs) {
    if (r.source !== "scheduled") continue;
    if (!scenarioSet.has(r.scenario)) continue;
    if (r.state !== "finished" && r.state !== "skipped") continue;
    if (r.outcome === "invalid_probe") continue;
    if (new Date(r.due_at).getTime() < start30d.getTime()) continue;
    const entry = byTask.get(r.task_id) ?? { scenario: r.scenario, steps: [] };
    entry.steps.push(r);
    byTask.set(r.task_id, entry);
  }

  const byScenario = new Map<Scenario, { passed: number; total: number }>();
  let totalTasks = 0;
  for (const { scenario, steps } of byTask.values()) {
    const verdict = evaluateFidelityTask(scenario, steps);
    if (verdict === null) continue;
    totalTasks++;
    const cur = byScenario.get(scenario) ?? { passed: 0, total: 0 };
    cur.total++;
    if (verdict) cur.passed++;
    byScenario.set(scenario, cur);
  }

  if (totalTasks === 0 || byScenario.size === 0) {
    return makeMetric(null, "unmeasured", start30dIso, cutoffIso, 0, 0, 0);
  }

  const rates = Array.from(byScenario.values()).map((s) => s.passed / s.total);
  const rawAvg = rates.reduce((a, b) => a + b, 0) / rates.length;
  const score = scoreFidelityPct(rawAvg, totalTasks);
  return {
    ...makeMetric(score, "measured", start30dIso, cutoffIso, totalTasks, totalTasks, totalTasks),
    macroPassRatePct: Math.round(rawAvg * 10000) / 100,
  };
}

type ThinkingRun = Pick<RunRecord,
  "run_id" | "task_id" | "scenario" | "step" | "state" | "outcome" |
  "checks" | "usage" | "due_at" | "finished_at"
>;

export function computeThinkingCapability(runs: ThinkingRun[]): Capability {
  const base = { key: "extendedThinking", protocol: "Extended Thinking" } as const;
  const attempts = runs.filter((r) => r.scenario === "thinking" && r.state === "finished");
  // Never combine steps from different probes, even when the new pair is incomplete.
  const latest = attempts.sort((a, b) => b.due_at.localeCompare(a.due_at))[0];
  if (!latest) {
    return { ...base, status: "unmeasured", checkedAt: null, note: "未测", evidenceIds: [] };
  }
  const pair = attempts.filter((r) => r.task_id === latest.task_id);
  const answered = pair.filter((r) => r.outcome === "ok");
  const correct = answered.filter((r) => r.checks?.answerCorrect === true).length;
  const evidence = answered.filter((r) =>
    r.checks?.thinkingEffort === (r.step === 1 ? "low" : "high") &&
    ((r.usage?.reasoningTokens ?? 0) > 0 || r.checks?.reasoningBlock === true)
  ).length;
  const rejected = pair.filter((r) => r.checks?.effortRejected === true).length;
  const status = evidence === 2 && correct === 2 ? "verified"
    : rejected === 2 ? "unsupported"
    : evidence > 0 ? "partial" : "inconclusive";
  return {
    ...base, status,
    checkedAt: latest.finished_at ?? latest.due_at,
    note: `回复 ${answered.length}/2 · 答对 ${correct} 档 · 有推理证据 ${evidence}/2`,
    thinking: { correct, answered: answered.length, evidence },
    evidenceIds: pair.map((r) => r.run_id),
  };
}

function computeCapabilities(
  runs: RunRecord[],
  configuredProtocols: ProtocolKey[]
): Capability[] {
  const relayFinished = runs.filter((r) => r.state === "finished");
  const caps: Capability[] = [];

  const protoLabels: Record<ProtocolKey, string> = {
    openaiChat: "OpenAI Chat Completions",
    openaiResponses: "OpenAI Responses API",
    anthropicNative: "Anthropic Messages",
    geminiNative: "Gemini generateContent",
  };

  for (const pk of [
    "openaiChat",
    "openaiResponses",
    "anthropicNative",
    "geminiNative",
  ] as const) {
    const configured = configuredProtocols.includes(pk);
    const protoRuns = relayFinished.filter(
      (r) =>
        (r.scenario === "native" || r.scenario === "heartbeat") &&
        (r.checks?.protocol === pk || r.evidence?.protocol === pk)
    );

    if (protoRuns.length === 0) {
      caps.push({
        key: pk,
        protocol: protoLabels[pk],
        status: "unmeasured",
        checkedAt: null,
        note: configured ? "已配置协议，待探针验证" : "未配置或未实测",
        evidenceIds: [],
      });
    } else {
      const okRuns = protoRuns.filter(
        (r) =>
          r.outcome === "ok" &&
          (r.checks?.nativePassed === true || r.checks?.echoMatched === true)
      );
      const latest = protoRuns[0];
      const status =
        okRuns.length === protoRuns.length
          ? "verified"
          : okRuns.length > 0
            ? "partial"
            : protoRuns.length >= 2
              ? "unsupported"
              : "partial";
      caps.push({
        key: pk,
        protocol: protoLabels[pk],
        status,
        checkedAt: latest.finished_at ?? latest.due_at,
        note:
          status === "verified"
            ? `${protoLabels[pk]} 实测通过（${okRuns.length}/${protoRuns.length}）`
            : status === "unsupported"
              ? `连续 ${protoRuns.length} 次验证失败`
              : `部分通过（${okRuns.length}/${protoRuns.length}）`,
        evidenceIds: protoRuns.slice(0, 5).map((r) => r.run_id),
      });
    }
  }

  caps.push(computeCacheCapability(relayFinished.filter((r) => r.scenario === "cache")));

  // Tool Calling
  const toolRuns = relayFinished.filter((r) => r.scenario === "tools");
  if (toolRuns.length === 0) {
    caps.push({
      key: "toolCalling",
      protocol: "Tool Calling",
      status: "unmeasured",
      checkedAt: null,
      note: "未测",
      evidenceIds: [],
    });
  } else {
    const step2Ok = toolRuns.filter(
      (r) =>
        r.step === 2 &&
        r.outcome === "ok" &&
        r.checks?.toolBackfillPassed === true
    );
    const step1Ok = toolRuns.filter(
      (r) =>
        r.step === 1 &&
        r.outcome === "ok" &&
        r.checks?.calledBothTools === true
    );
    const step1Single = toolRuns.filter(
      (r) =>
        r.step === 1 &&
        r.outcome === "ok" &&
        r.checks?.calledAnyTool === true
    );
    const status =
      step2Ok.length > 0 || step1Ok.length > 0
        ? "verified"
        : step1Single.length > 0
          ? "partial"
          : "unmeasured";
    caps.push({
      key: "toolCalling",
      protocol: "Tool Calling",
      status,
      checkedAt: toolRuns[0].finished_at ?? toolRuns[0].due_at,
      note:
        step2Ok.length > 0
          ? "工具调用及同线路结果回填通过"
          : step1Ok.length > 0
            ? "双工具并行调用透传通过"
            : step1Single.length > 0
              ? "支持单工具调用，待完整回填复核"
              : "工具调用暂未通过",
      evidenceIds: toolRuns.slice(0, 5).map((r) => r.run_id),
    });
  }

  // Structured Output (only grade valid model responses; 503/timeout stay unmeasured)
  const structRuns = relayFinished.filter((r) => r.scenario === "structured");
  const structOkRuns = structRuns.filter((r) => r.outcome === "ok");
  if (structOkRuns.length === 0) {
    caps.push({
      key: "structuredOutput",
      protocol: "Structured Outputs",
      status: "unmeasured",
      checkedAt: null,
      note: "未测",
      evidenceIds: [],
    });
  } else {
    const ok = structOkRuns.filter((r) => r.checks?.schemaValid === true);
    const status = ok.length > 0 ? "verified" : "partial";
    caps.push({
      key: "structuredOutput",
      protocol: "Structured Outputs",
      status,
      checkedAt: structOkRuns[0].finished_at ?? structOkRuns[0].due_at,
      note:
        status === "verified"
          ? `严格 JSON Schema 通过（${ok.length}/${structOkRuns.length}）`
          : "Schema 校验未通过，留作观察",
      evidenceIds: structOkRuns.slice(0, 5).map((r) => r.run_id),
    });
  }

  caps.push(computeThinkingCapability(runs));

  // Streaming Smoothness (only grade valid model responses; 503/timeout stay unmeasured)
  const streamRuns = relayFinished.filter((r) => r.scenario === "stream");
  const streamOkRuns = streamRuns.filter((r) => r.outcome === "ok");
  if (streamOkRuns.length === 0) {
    caps.push({
      key: "streamingSmoothness",
      protocol: "SSE Streaming",
      status: "unmeasured",
      checkedAt: null,
      note: "未测",
      evidenceIds: [],
    });
  } else {
    const ok = streamOkRuns.filter((r) => r.checks?.complete === true);
    const status = ok.length > 0 ? "verified" : "partial";
    caps.push({
      key: "streamingSmoothness",
      protocol: "SSE Streaming",
      status,
      checkedAt: streamOkRuns[0].finished_at ?? streamOkRuns[0].due_at,
      note:
        status === "verified"
          ? `定长流完整（${ok.length}/${streamOkRuns.length}）`
          : "存在截断或流中断",
      evidenceIds: streamOkRuns.slice(0, 5).map((r) => r.run_id),
    });
  }

  return caps;
}

export async function buildSnapshotPayload(
  cutoffAt: Date = new Date(),
  region: ProbeRegion = GUANGZHOU
): Promise<{ payload: Snapshot; warnings: string[] }> {
  const snapshotId = crypto.randomUUID();
  const cutoffIso = cutoffAt.toISOString();
  const start30d = new Date(cutoffAt.getTime() - 30 * 86_400_000);
  const start24h = new Date(cutoffAt.getTime() - 24 * 3_600_000);
  const start7d = new Date(cutoffAt.getTime() - 7 * 86_400_000);
  const start30dMysql = toMysqlUtc(start30d);
  const cutoffMysql = toMysqlUtc(cutoffAt);

  return withTransaction(
    async (conn) => {
      // All models enter the public catalog; homeVisible filters the homepage.
      const modelsRows = await connRows<
        RowDataPacket & {
          id: string;
          display_name: string;
          short_name: string;
          vendor: string;
          home_visible: number | boolean;
          display_order: number;
          external_source_keys: unknown;
        }
      >(
        conn,
        `SELECT id, display_name, short_name, vendor, home_visible, display_order, external_source_keys
         FROM models
         WHERE probe_enabled = 1 OR home_visible = 1
         ORDER BY display_order ASC, id ASC`
      );

      const stationsRows = await connRows<
        RowDataPacket & {
          id: string;
          slug: string;
          name: string;
          website_url: string | null;
          channel_type: ChannelType;
          channel_label: string | null;
          summary: string | null;
          highlights: unknown;
          source_kind: SourceKind;
        }
      >(
        conn,
        `SELECT id, slug, name, website_url, channel_type, channel_label, summary, highlights, source_kind
         FROM stations
         WHERE enabled = 1
         ORDER BY (pin_order IS NULL) ASC, pin_order ASC, name ASC, slug ASC`
      );

      const rawMappingsRows = await connRows<
        RowDataPacket & {
          station_id: string;
          model_id: string;
          vendor: string;
          protocols: unknown;
          relay_secret_ref: string | null;
          api_base_urls: unknown;
          api_keys: unknown;
        }
      >(
        conn,
        `SELECT sm.station_id, sm.model_id, m.vendor, sm.protocols, sm.relay_secret_ref, s.api_base_urls, s.api_keys
         FROM station_models sm
         JOIN stations s ON s.id = sm.station_id
         JOIN models m ON m.id = sm.model_id
         WHERE s.enabled = 1 AND sm.enabled = 1
           AND s.api_base_urls IS NOT NULL
           AND (sm.relay_secret_ref IS NOT NULL OR s.api_keys IS NOT NULL)`
      );
      const mappingsRows = rawMappingsRows.filter(
        (r) =>
          Boolean(
            resolveEffectiveBaseUrl({
              modelVendor: r.vendor,
              stationApiBaseUrlsRaw: r.api_base_urls,
            })
          ) &&
          Boolean(
            resolveEffectiveRelaySecret({
              stationId: r.station_id,
              modelId: r.model_id,
              modelVendor: r.vendor,
              modelSecretRef: r.relay_secret_ref,
              stationApiKeysRaw: r.api_keys,
            })
          )
      );

      const runsRaw = await connRows<
        RowDataPacket & {
          run_id: string;
          task_id: string;
          station_id: string;
          model_id: string;
          scenario: Scenario;
          source: TaskSource;
          method_version: string;
          due_at: Date | string;
          step: number;
          state: RunState;
          started_at: Date | string | null;
          finished_at: Date | string | null;
          outcome: Outcome | null;
          http_code: number | null;
          timings: unknown;
          usage: unknown;
          checks: unknown;
          evidence: unknown;
        }
      >(
        conn,
        `SELECT
           r.id AS run_id,
           t.id AS task_id,
           t.station_id,
           t.model_id,
           t.scenario,
           t.source,
           t.method_version,
           t.due_at,
           r.step,
           r.state,
           r.started_at,
           r.finished_at,
           r.outcome,
           r.http_code,
           r.timings,
           r.\`usage\`,
           r.checks,
           r.evidence
         FROM probe_runs r
         JOIN probe_tasks t ON t.id = r.task_id
         WHERE t.region = ? AND t.source IN ('scheduled', 'manual')
           AND t.due_at >= ? AND t.due_at <= ?
         ORDER BY COALESCE(r.finished_at, r.started_at, t.due_at) DESC`,
        [region, start30dMysql, cutoffMysql]
      );

      const plannedTasksRows = await connRows<
        RowDataPacket & {
          station_id: string;
          model_id: string;
          scenario: Scenario;
          due_at: Date | string;
        }
      >(
        conn,
        `SELECT station_id, model_id, scenario, due_at
         FROM probe_tasks
         WHERE region = ? AND due_at >= ? AND due_at <= ? AND source = 'scheduled'`,
        [region, start30dMysql, cutoffMysql]
      );

      const models: PublicModel[] = modelsRows.map((m) => ({
        id: m.id,
        displayName: m.display_name,
        shortName: m.short_name,
        vendor: m.vendor,
        homeVisible: Boolean(m.home_visible),
        displayOrder: Number(m.display_order),
      }));

      const { officialModels, warnings } = await loadOfficialModelsForSnapshot(
        conn,
        modelsRows.map((m) => ({
          id: m.id,
          externalSourceKeys: parseJsonCol<ExternalSourceKeys | null>(
            m.external_source_keys,
            null
          ),
        })),
        cutoffAt
      );

      const priceRows = await connRows<
        RowDataPacket & {
          station_id: string;
          model_id: string;
          price_currency: string;
          input_price: string | number;
          output_price: string | number;
          cache_input_price: string | number | null;
        }
      >(
        conn,
        `SELECT sm.station_id, sm.model_id, s.price_currency,
                sm.input_price, sm.output_price, sm.cache_input_price
         FROM station_models sm
         JOIN stations s ON s.id = sm.station_id
         WHERE s.enabled = 1
           AND sm.input_price IS NOT NULL
           AND sm.output_price IS NOT NULL
         ORDER BY sm.model_id ASC`
      );

      const trimDec = (v: string | number) =>
        String(v).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
      const checkedDate = cutoffAt.toISOString().slice(0, 10);
      const stationWebsiteById = new Map(
        stationsRows.map((s) => [s.id, s.website_url ?? ""])
      );
      const pricesByStation = new Map<string, ListedPrice[]>();
      for (const pr of priceRows) {
        const list = pricesByStation.get(pr.station_id) ?? [];
        list.push({
          modelId: pr.model_id,
          planLabel: "站方标价",
          currency: pr.price_currency,
          unit: "per1mTokens",
          inputAmount: trimDec(pr.input_price),
          outputAmount: trimDec(pr.output_price),
          cacheInputAmount:
            pr.cache_input_price !== null ? trimDec(pr.cache_input_price) : null,
          requestAmount: null,
          sourceUrl: stationWebsiteById.get(pr.station_id) ?? "",
          checkedAt: checkedDate,
        });
        pricesByStation.set(pr.station_id, list);
      }

      const mappingByStation = new Map<string, string[]>();
      for (const mp of mappingsRows) {
        const arr = mappingByStation.get(mp.station_id) ?? [];
        arr.push(mp.model_id);
        mappingByStation.set(mp.station_id, arr);
      }

      const stations: PublicStation[] = stationsRows.map((s) => ({
        slug: s.slug,
        name: s.name,
        websiteUrl: s.website_url,
        channelType: s.channel_type,
        channelLabel: s.channel_label,
        summary: s.summary,
        highlights: parseJsonCol<string[]>(s.highlights, []),
        sourceKind: s.source_kind,
        prices: pricesByStation.get(s.id) ?? [],
        modelIds: (mappingByStation.get(s.id) ?? []).sort(),
      }));

      const stationById = new Map(stationsRows.map((s) => [s.id, s]));

      const parsedRuns: RunRecord[] = runsRaw.map((r) => ({
        run_id: r.run_id,
        task_id: r.task_id,
        station_id: r.station_id,
        model_id: r.model_id,
        scenario: r.scenario,
        source: r.source,
        method_version: r.method_version,
        due_at: fromMysqlUtc(r.due_at),
        step: Number(r.step),
        leg: "relay",
        state: r.state,
        started_at: r.started_at ? fromMysqlUtc(r.started_at) : null,
        finished_at: r.finished_at ? fromMysqlUtc(r.finished_at) : null,
        outcome: r.outcome,
        http_code: r.http_code === null ? null : Number(r.http_code),
        timings: parseJsonCol<Timings | null>(r.timings, null),
        usage: parseJsonCol<Usage | null>(r.usage, null),
        checks: parseJsonCol<Record<string, unknown> | null>(r.checks, null),
        evidence: parseJsonCol<{
          summary?: string;
          protocol?: string;
          chargeVerified?: boolean;
        } | null>(r.evidence, null),
      }));

      const runsByPair = new Map<string, RunRecord[]>();
      for (const r of parsedRuns) {
        const k = `${r.station_id}::${r.model_id}`;
        const arr = runsByPair.get(k) ?? [];
        arr.push(r);
        runsByPair.set(k, arr);
      }

      const startWindow = new Date(
        cutoffAt.getTime() - UPTIME_WINDOW_DAYS * 86_400_000
      );
      const plannedByPair = new Map<
        string,
        {
          hb7dRelay: number;
          avail7dRelay: number;
          avail30dRelay: number;
          availWindowRelay: number;
        }
      >();
      for (const pt of plannedTasksRows) {
        const k = `${pt.station_id}::${pt.model_id}`;
        const cur = plannedByPair.get(k) ?? {
          hb7dRelay: 0,
          avail7dRelay: 0,
          avail30dRelay: 0,
          availWindowRelay: 0,
        };
        const dueMs = new Date(fromMysqlUtc(pt.due_at)).getTime();
        cur.avail30dRelay++;
        if (dueMs >= startWindow.getTime()) {
          cur.availWindowRelay++;
        }
        if (dueMs >= start7d.getTime()) {
          cur.avail7dRelay++;
          if (pt.scenario === "heartbeat") {
            cur.hb7dRelay++;
          }
        }
        plannedByPair.set(k, cur);
      }

      const officialTtftByModel = new Map(
        officialModels.map((model) => [model.modelId, model.metrics.ttftP50Ms?.value])
      );
      const observations: Observation[] = [];
      for (const mp of mappingsRows) {
        const st = stationById.get(mp.station_id);
        if (!st) continue;
        const configuredProtocols = parseJsonCol<ProtocolKey[]>(
          mp.protocols,
          []
        );
        const k = `${mp.station_id}::${mp.model_id}`;
        const pairRuns = runsByPair.get(k) ?? [];
        const planned = plannedByPair.get(k) ?? {
          hb7dRelay: 0,
          avail7dRelay: 0,
          avail30dRelay: 0,
          availWindowRelay: 0,
        };

        const relay = computeRelayMetrics(
          pairRuns,
          cutoffAt,
          planned.hb7dRelay,
          planned.avail7dRelay,
          planned.avail30dRelay,
          planned.availWindowRelay
        );
        normalizeRelayTtft(
          relay,
          officialTtftByModel.get(mp.model_id) ?? null,
          `${st.slug}:${mp.model_id}`
        );
        const latencyRankEligible = evaluateLatencyRankEligibility(
          pairRuns,
          cutoffAt
        );
        const fidelityScore = computeFidelityScore(pairRuns, cutoffAt);
        const capabilities = computeCapabilities(pairRuns, configuredProtocols);

        const recentTraces: Trace[] = pairRuns
          .filter((r) => r.state === "finished" && r.outcome !== null)
          .slice(0, 20)
          .map((r) => ({
            id: r.run_id,
            pairId: `${r.task_id}:${r.step}`,
            scenario: r.scenario,
            step: r.step,
            source: r.source,
            leg: "relay",
            at: r.finished_at ?? r.started_at ?? r.due_at,
            outcome: r.outcome!,
            httpCode: r.http_code,
            ttftMs:
              typeof r.timings?.ttftMs === "number" ? r.timings.ttftMs : null,
            usage: r.usage ?? null,
            summary: r.evidence?.summary ?? "",
          }));

        observations.push({
          stationSlug: st.slug,
          modelId: mp.model_id,
          relay,
          fidelityScore,
          latencyRankEligible,
          capabilities,
          recentTraces,
        });
      }

      const homeModelCount =
        models.filter((m) => m.homeVisible).length || models.length;
      const obsByStationSlug = new Map<string, Observation[]>();
      for (const obs of observations) {
        const list = obsByStationSlug.get(obs.stationSlug) ?? [];
        list.push(obs);
        obsByStationSlug.set(obs.stationSlug, list);
      }
      for (const st of stations) {
        st.overallScore = computeStationOverallScore({
          observations: obsByStationSlug.get(st.slug) ?? [],
          prices: st.prices,
          officialModels,
          totalModels: homeModelCount,
        });
      }

      const enabledStationIds = new Set(stationsRows.map((s) => s.id));
      const runs24h = parsedRuns.filter(
        (r) =>
          r.source === "scheduled" &&
          r.state === "finished" &&
          enabledStationIds.has(r.station_id) &&
          new Date(r.finished_at ?? r.due_at).getTime() >= start24h.getTime()
      );
      const monitoredStationsSet = new Set(runs24h.map((r) => r.station_id));

      return {
        payload: {
          schemaVersion: 2,
          snapshotId,
          asOf: cutoffIso,
          methodVersion: CURRENT_METHOD_VERSION,
          region,
          stats: {
            monitoredStations: monitoredStationsSet.size,
            modelCount: models.length,
            probes24h: runs24h.length,
          },
          models,
          stations,
          observations,
          officialModels,
        },
        warnings,
      };
    },
    { consistentSnapshot: true }
  );
}

export async function createSnapshotPreview(
  cutoffAt: Date = new Date(),
  region: ProbeRegion = GUANGZHOU
): Promise<SnapshotPreviewResponse> {
  const { payload, warnings } = await buildSnapshotPayload(cutoffAt, region);
  await execSql(
    `INSERT INTO snapshots (id, region, cutoff_at, method_version, state, payload, published_at)
     VALUES (?, ?, ?, ?, 'preview', ?, NULL)`,
    [
      payload.snapshotId,
      region,
      toMysqlUtc(payload.asOf),
      payload.methodVersion,
      JSON.stringify(payload),
    ]
  );
  return {
    previewId: payload.snapshotId,
    snapshot: payload,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

export async function publishSnapshot(
  previewId: string
): Promise<SnapshotPublishResponse> {
  return withTransaction(async (conn) => {
    const [candidate] = await connRows<RowDataPacket & { region: ProbeRegion }>(
      conn,
      `SELECT region FROM snapshots WHERE id = ?`,
      [previewId]
    );
    if (!candidate) throw new ApiError(404, "NOT_FOUND", "候选快照不存在");
    const { region } = candidate;
    const [head] = await connRows<RowDataPacket & { snapshot_id: string | null }>(
      conn,
      `SELECT snapshot_id FROM snapshot_head WHERE region = ? FOR UPDATE`,
      [region]
    );
    const currentHeadId = head.snapshot_id;

    const targetRows = await connRows<
      RowDataPacket & {
        id: string;
        cutoff_at: Date | string;
        state: "preview" | "published";
      }
    >(
      conn,
      `SELECT id, cutoff_at, state FROM snapshots WHERE id = ? FOR UPDATE`,
      [previewId]
    );
    if (targetRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "候选快照不存在");
    }
    const target = targetRows[0];
    const targetCutoffIso = fromMysqlUtc(target.cutoff_at);

    if (target.state === "published") {
      return {
        snapshotId: target.id,
        asOf: targetCutoffIso,
      };
    }

    if (currentHeadId) {
      const curRows = await connRows<RowDataPacket & { cutoff_at: Date | string }>(
        conn,
        `SELECT cutoff_at FROM snapshots WHERE id = ? FOR UPDATE`,
        [currentHeadId]
      );
      if (curRows.length > 0) {
        const curCutoffMs = new Date(fromMysqlUtc(curRows[0].cutoff_at)).getTime();
        const targetCutoffMs = new Date(targetCutoffIso).getTime();
        if (targetCutoffMs <= curCutoffMs) {
          throw new ApiError(
            409,
            "STALE_PREVIEW",
            "已有更新或同截止点版本发布，当前预览已过期，请重新生成预览"
          );
        }
      }
    }

    await connExec(
      conn,
      `UPDATE snapshots SET state = 'published', published_at = ? WHERE id = ?`,
      [toMysqlUtc(new Date()), previewId]
    );
    await connExec(
      conn,
      `UPDATE snapshot_head SET snapshot_id = ? WHERE region = ?`,
      [previewId, region]
    );

    return {
      snapshotId: target.id,
      asOf: targetCutoffIso,
    };
  });
}

/** Gate automatic publication only. Manual previews and releases remain independent. */
export async function isAutoPublishDue(now: Date, region: ProbeRegion): Promise<boolean> {
  const hour = new Date(now);
  hour.setUTCMinutes(0, 0, 0);
  const [head] = await queryRows(
    `SELECT s.cutoff_at FROM snapshot_head h JOIN snapshots s ON s.id=h.snapshot_id
     WHERE h.region=?`, [region]
  );
  if (head && head.cutoff_at >= hour) return false;

  // Old results must not trigger publication while this hour's heartbeat is running.
  const [batch] = await queryRows(
    `SELECT MIN(due_at) AS first_due,
            COUNT(CASE WHEN state IN ('queued','leased','running') THEN 1 END) AS pending
     FROM probe_tasks WHERE region=? AND source='scheduled' AND scenario='heartbeat'
       AND due_at BETWEEN ? AND ?`,
    [region, toMysqlUtc(hour), toMysqlUtc(now)]
  );
  if (batch.first_due) {
    return Number(batch.pending) === 0 ||
      now.getTime() - batch.first_due.getTime() >= 10 * 60_000;
  }

  // Preserve result-driven publication in regions without scheduled heartbeats.
  const [result] = await queryRows(
    `SELECT 1 FROM probe_tasks t JOIN probe_runs r ON r.task_id=t.id
     WHERE t.region=? AND r.state='finished' AND r.finished_at > ? LIMIT 1`,
    [region, head?.cutoff_at ?? "1970-01-01"]
  );
  return Boolean(result);
}

export async function buildAndPublishSnapshot(
  cutoffAt: Date = new Date(),
  region: ProbeRegion = GUANGZHOU
): Promise<SnapshotPublishResponse> {
  const { previewId } = await createSnapshotPreview(cutoffAt, region);
  return publishSnapshot(previewId);
}

export { readPublishedSnapshot, sanitizePublicSnapshot } from "./public-snapshot";

export async function listSnapshots(limit = 20, region: ProbeRegion = GUANGZHOU): Promise<SnapshotHistoryItem[]> {
  const rows = await queryRows<
    RowDataPacket & {
      id: string;
      cutoff_at: Date | string;
      method_version: string;
      state: "preview" | "published";
      published_at: Date | string | null;
    }
  >(
    `SELECT id, cutoff_at, method_version, state, published_at
     FROM snapshots
     WHERE region = ?
     ORDER BY cutoff_at DESC
     LIMIT ?`,
    [region, limit]
  );
  return rows.map((r) => ({
    id: r.id,
    cutoffAt: fromMysqlUtc(r.cutoff_at),
    methodVersion: r.method_version,
    state: r.state,
    publishedAt: r.published_at ? fromMysqlUtc(r.published_at) : null,
  }));
}
