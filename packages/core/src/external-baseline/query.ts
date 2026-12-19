import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
  ExternalSourceKeys,
  ModelExternalSyncStatus,
} from "@ob/contracts/op";
import type {
  LlmStatusVendorKey,
  OfficialDatum,
  OfficialEndpointInfo,
  OfficialIncident,
  OfficialModelMetricKey,
  OfficialModelProfile,
  OfficialModelSummary,
  OfficialVendorData,
  OfficialVendorMetricKey,
  VendorCurrentMeta,
  VendorIncidentCoverage,
  VendorStatus,
  VendorWindowCoverage,
} from "@ob/contracts/public";
import { connRows, fromMysqlUtc, parseJsonCol, queryRows, toMysqlUtc } from "../db";
import { LITELLM_PRICING_URL } from "./fetchers/litellm";
import {
  LLMSTATUS_CURRENT_URL,
  LLMSTATUS_DAILY_URL,
} from "./fetchers/llmstatus";
import {
  buildOpenRouterEndpointsUrl,
  OPENROUTER_MODELS_URL,
} from "./fetchers/openrouter";
import {
  isWithinRetentionWindow,
  LLMSTATUS_CURRENT_STALE_MS,
  LLMSTATUS_DAILY_STALE_MS,
  OFFICIAL_MODELS_SNAPSHOT_BUDGET_BYTES,
  OPENROUTER_PERF_STALE_MS,
  PRICING_STALE_MS,
  RETENTION_MS,
} from "./retention";

interface SnapshotExtRow extends RowDataPacket {
  subject_key: string;
  model_id: string | null;
  source: string;
  upstream_model_key: string;
  upstream_provider: string;
  collected_at: Date | string;
  source_at: Date | string | null;
  window_label: string;
  metrics: unknown;
  raw_payload: unknown;
}

interface PricingExtRow extends RowDataPacket {
  model_id: string;
  source: string;
  upstream_model_key: string;
  effective_date: Date | string;
  checked_at: Date | string;
  input_usd_per_1m: string | number | null;
  output_usd_per_1m: string | number | null;
  cache_read_usd_per_1m: string | number | null;
  cache_write_usd_per_1m: string | number | null;
  context_window: number | null;
  max_output_tokens: number | null;
}

function toFiniteNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function isOlderThan(refIso: string | null, cutoffMs: number, maxAgeMs: number): boolean {
  if (!refIso) return true;
  const t = new Date(refIso).getTime();
  if (Number.isNaN(t)) return true;
  return cutoffMs - t > maxAgeMs;
}

async function fetchLatestSubjectSnapshot(
  conn: PoolConnection,
  subjectKey: string,
  source: string,
  windowLabel: string,
  floorMysql: string,
  cutoffMysql: string,
  preferredUpstreamKey?: string | null
): Promise<SnapshotExtRow | null> {
  const rows = await connRows<SnapshotExtRow>(
    conn,
    preferredUpstreamKey
      ? `SELECT subject_key, model_id, source, upstream_model_key, upstream_provider,
                collected_at, source_at, window_label, metrics, raw_payload
         FROM external_official_snapshots
         WHERE subject_key = ?
           AND source = ?
           AND window_label = ?
           AND collected_at > ?
           AND collected_at <= ?
         ORDER BY (upstream_model_key = ?) DESC, collected_at DESC
         LIMIT 1`
      : `SELECT subject_key, model_id, source, upstream_model_key, upstream_provider,
                collected_at, source_at, window_label, metrics, raw_payload
         FROM external_official_snapshots
         WHERE subject_key = ?
           AND source = ?
           AND window_label = ?
           AND collected_at > ?
           AND collected_at <= ?
         ORDER BY collected_at DESC
         LIMIT 1`,
    preferredUpstreamKey
      ? [subjectKey, source, windowLabel, floorMysql, cutoffMysql, preferredUpstreamKey]
      : [subjectKey, source, windowLabel, floorMysql, cutoffMysql]
  );
  return rows[0] ?? null;
}

async function fetchLatestPricing(
  conn: PoolConnection,
  modelId: string,
  source: string,
  floorMysql: string,
  cutoffMysql: string,
  preferredUpstreamKey?: string | null
): Promise<PricingExtRow | null> {
  const rows = await connRows<PricingExtRow>(
    conn,
    preferredUpstreamKey
      ? `SELECT model_id, source, upstream_model_key, effective_date, checked_at,
                input_usd_per_1m, output_usd_per_1m, cache_read_usd_per_1m, cache_write_usd_per_1m,
                context_window, max_output_tokens
         FROM external_official_pricing
         WHERE model_id = ?
           AND source = ?
           AND checked_at > ?
           AND checked_at <= ?
         ORDER BY (upstream_model_key = ?) DESC, checked_at DESC
         LIMIT 1`
      : `SELECT model_id, source, upstream_model_key, effective_date, checked_at,
                input_usd_per_1m, output_usd_per_1m, cache_read_usd_per_1m, cache_write_usd_per_1m,
                context_window, max_output_tokens
         FROM external_official_pricing
         WHERE model_id = ?
           AND source = ?
           AND checked_at > ?
           AND checked_at <= ?
         ORDER BY checked_at DESC
         LIMIT 1`,
    preferredUpstreamKey
      ? [modelId, source, floorMysql, cutoffMysql, preferredUpstreamKey]
      : [modelId, source, floorMysql, cutoffMysql]
  );
  return rows[0] ?? null;
}

/**
 * Loads official baseline summaries for snapshot construction using indexed LIMIT 1
 * queries strictly bounded to `(cutoffAt - 90d, cutoffAt]` and aligned to current OP mappings.
 */
export async function loadOfficialModelsForSnapshot(
  conn: PoolConnection,
  models: Array<{
    id: string;
    externalSourceKeys: ExternalSourceKeys | null;
  }>,
  cutoffAt: Date
): Promise<{
  officialModels: OfficialModelSummary[];
  warnings: string[];
}> {
  const cutoffMs = cutoffAt.getTime();
  const floorDate = new Date(cutoffMs - RETENTION_MS);
  const cutoffMysql = toMysqlUtc(cutoffAt);
  const floorMysql = toMysqlUtc(floorDate);

  // Deduplicated vendor lookup cache (one indexed LIMIT 1 query per unique vendorKey)
  const vendorCurrentCache = new Map<LlmStatusVendorKey, SnapshotExtRow | null>();
  const vendorDailyCache = new Map<LlmStatusVendorKey, SnapshotExtRow | null>();

  const uniqueVendors = new Set<LlmStatusVendorKey>();
  for (const m of models) {
    const vk = m.externalSourceKeys?.llmstatus as LlmStatusVendorKey | null | undefined;
    if (vk) uniqueVendors.add(vk);
  }
  for (const vk of uniqueVendors) {
    const subjectKey = `vendor:${vk}`;
    vendorCurrentCache.set(
      vk,
      await fetchLatestSubjectSnapshot(
        conn,
        subjectKey,
        "llmstatus",
        "vendor_current",
        floorMysql,
        cutoffMysql
      )
    );
    vendorDailyCache.set(
      vk,
      await fetchLatestSubjectSnapshot(
        conn,
        subjectKey,
        "llmstatus",
        "vendor_daily",
        floorMysql,
        cutoffMysql
      )
    );
  }

  const warnings: string[] = [];
  const officialModels: OfficialModelSummary[] = [];

  for (const m of models) {
    const metrics: Partial<Record<OfficialModelMetricKey, OfficialDatum>> = {};
    const timestamps: string[] = [];
    const mappedOr = m.externalSourceKeys?.openrouter ?? null;
    const mappedLt = m.externalSourceKeys?.litellm ?? null;

    // 1. OpenRouter endpoint metrics + catalog profile
    let profile: OfficialModelProfile | null = null;
    if (mappedOr) {
      const orProfileRow = await fetchLatestSubjectSnapshot(
        conn,
        `model:${m.id}`,
        "openrouter",
        "catalog_profile",
        floorMysql,
        cutoffMysql,
        mappedOr
      );
      if (orProfileRow) {
        const parsedProfile = parseJsonCol<OfficialModelProfile | null>(
          orProfileRow.raw_payload,
          null
        );
        if (parsedProfile && typeof parsedProfile.upstreamId === "string") {
          profile = {
            ...parsedProfile,
            endpoints: Array.isArray(parsedProfile.endpoints) ? parsedProfile.endpoints : [],
            collectedAt: fromMysqlUtc(orProfileRow.collected_at),
          };
        }
      }

      const orEp = await fetchLatestSubjectSnapshot(
        conn,
        `model:${m.id}`,
        "openrouter",
        "endpoint_30m_1d",
        floorMysql,
        cutoffMysql,
        mappedOr
      );
      if (orEp) {
        const collectedAt = fromMysqlUtc(orEp.collected_at);
        if (isWithinRetentionWindow(collectedAt, cutoffMs, cutoffMs)) {
          const epRaw = parseJsonCol<{ endpoints?: OfficialEndpointInfo[] }>(
            orEp.raw_payload,
            {}
          );
          if (profile && Array.isArray(epRaw.endpoints) && epRaw.endpoints.length > 0) {
            profile = { ...profile, endpoints: epRaw.endpoints };
          }
          const stale = isOlderThan(collectedAt, cutoffMs, OPENROUTER_PERF_STALE_MS);
          const parsed = parseJsonCol<Record<string, unknown>>(orEp.metrics, {});
          const sourceUrl = buildOpenRouterEndpointsUrl(orEp.upstream_model_key);

          const addOrMetric = (
            key: OfficialModelMetricKey,
            unit: OfficialDatum["unit"],
            windowLabel: string
          ) => {
            const val = toFiniteNum(parsed[key]);
            if (val === null) return;
            metrics[key] = {
              value: val,
              unit,
              collectedAt,
              sourceAt: null,
              windowLabel,
              sampleCount: null,
              sourceId: "openrouter",
              sourceUrl,
              upstreamModelKey: orEp.upstream_model_key,
              upstreamProvider: orEp.upstream_provider,
              stale,
              scope: "model",
              measurementKind: "platform_endpoint",
            };
          };

          addOrMetric("ttftP50Ms", "ms", "30m");
          addOrMetric("ttftP75Ms", "ms", "30m");
          addOrMetric("ttftP90Ms", "ms", "30m");
          addOrMetric("ttftP95Ms", "ms", "30m");
          addOrMetric("ttftP99Ms", "ms", "30m");
          addOrMetric("tpsP50", "tok/s", "30m");
          addOrMetric("tpsP95", "tok/s", "30m");
          addOrMetric("uptime30mPct", "percent", "30m");
          addOrMetric("uptime1dPct", "percent", "1d");
          timestamps.push(collectedAt);
        }
      }
    }

    // 2. LiteLLM pricing + context/max_output (prefer exact OP mapping, fallback to latest stored row)
    if (mappedLt) {
      const lt = await fetchLatestPricing(
        conn,
        m.id,
        "litellm",
        floorMysql,
        cutoffMysql,
        mappedLt
      );
      if (lt) {
        const checkedAt = fromMysqlUtc(lt.checked_at);
        if (isWithinRetentionWindow(checkedAt, cutoffMs, cutoffMs)) {
          const stale = isOlderThan(checkedAt, cutoffMs, PRICING_STALE_MS);
          const addLt = (
            key: OfficialModelMetricKey,
            rawVal: unknown,
            unit: OfficialDatum["unit"]
          ) => {
            const val = toFiniteNum(rawVal);
            if (val === null) return;
            metrics[key] = {
              value: val,
              unit,
              collectedAt: checkedAt,
              sourceAt: null,
              windowLabel: null,
              sampleCount: null,
              sourceId: "litellm",
              sourceUrl: LITELLM_PRICING_URL,
              upstreamModelKey: lt.upstream_model_key,
              upstreamProvider: null,
              stale,
              scope: "model",
              measurementKind: "catalog",
            };
          };
          addLt("inputUsdPer1M", lt.input_usd_per_1m, "USD/1M");
          addLt("outputUsdPer1M", lt.output_usd_per_1m, "USD/1M");
          addLt("cacheReadUsdPer1M", lt.cache_read_usd_per_1m, "USD/1M");
          addLt("cacheWriteUsdPer1M", lt.cache_write_usd_per_1m, "USD/1M");
          addLt("contextWindow", lt.context_window, "tokens");
          addLt("maxOutputTokens", lt.max_output_tokens, "tokens");
          timestamps.push(checkedAt);
        }
      }
    }

    // 3. OpenRouter catalog channel pricing & fallback context/maxOutput
    if (mappedOr) {
      const orCat = await fetchLatestPricing(
        conn,
        m.id,
        "openrouter",
        floorMysql,
        cutoffMysql,
        mappedOr
      );
      if (orCat) {
        const checkedAt = fromMysqlUtc(orCat.checked_at);
        if (isWithinRetentionWindow(checkedAt, cutoffMs, cutoffMs)) {
          const stale = isOlderThan(checkedAt, cutoffMs, PRICING_STALE_MS);
          const addOrCat = (
            key: OfficialModelMetricKey,
            rawVal: unknown,
            unit: OfficialDatum["unit"]
          ) => {
            const val = toFiniteNum(rawVal);
            if (val === null || metrics[key]) return;
            metrics[key] = {
              value: val,
              unit,
              collectedAt: checkedAt,
              sourceAt: null,
              windowLabel: null,
              sampleCount: null,
              sourceId: "openrouter",
              sourceUrl: OPENROUTER_MODELS_URL,
              upstreamModelKey: orCat.upstream_model_key,
              upstreamProvider: null,
              stale,
              scope: "model",
              measurementKind: "catalog",
            };
          };
          addOrCat("channelInputUsdPer1M", orCat.input_usd_per_1m, "USD/1M");
          addOrCat("channelOutputUsdPer1M", orCat.output_usd_per_1m, "USD/1M");
          addOrCat("contextWindow", orCat.context_window, "tokens");
          addOrCat("maxOutputTokens", orCat.max_output_tokens, "tokens");
          timestamps.push(checkedAt);
        }
      }
    }

    // 4. LLMStatus vendorData (deduplicated vendor row lookup)
    const vendorKey = (m.externalSourceKeys?.llmstatus ?? null) as
      | LlmStatusVendorKey
      | null;
    let vendorData: OfficialVendorData | null = null;

    if (vendorKey) {
      const curRow = vendorCurrentCache.get(vendorKey) ?? null;
      const dailyRow = vendorDailyCache.get(vendorKey) ?? null;

      if (curRow || dailyRow) {
        const vMetrics: Partial<Record<OfficialVendorMetricKey, OfficialDatum>> = {};
        let vendorStatus: VendorStatus | null = null;
        let latencySemantics: "api_probe" | "unspecified" =
          vendorKey === "gemini" ? "unspecified" : "api_probe";
        let currentMeta: VendorCurrentMeta | null = null;
        let incidents: OfficialIncident[] | null = null;
        let incidents30dComplete = false;
        let incidentCoverage: VendorIncidentCoverage | null = null;
        let dailyCoverage: Record<"7d" | "30d" | "90d", VendorWindowCoverage> | null =
          null;

        if (curRow) {
          const collectedAt = fromMysqlUtc(curRow.collected_at);
          const sourceAt = curRow.source_at ? fromMysqlUtc(curRow.source_at) : null;
          const raw = parseJsonCol<Record<string, unknown>>(curRow.raw_payload, {});
          const parsedM = parseJsonCol<Record<string, unknown>>(curRow.metrics, {});
          const curEffective = sourceAt ?? collectedAt;

          if (raw.latencySemantics === "api_probe" || raw.latencySemantics === "unspecified") {
            latencySemantics = raw.latencySemantics;
          }

          if (isWithinRetentionWindow(curEffective, cutoffMs)) {
            const currentStale = isOlderThan(
              curEffective,
              cutoffMs,
              LLMSTATUS_CURRENT_STALE_MS
            );

            if (
              parsedM.vendorStatus === "operational" ||
              parsedM.vendorStatus === "degraded" ||
              parsedM.vendorStatus === "outage" ||
              parsedM.vendorStatus === "unknown"
            ) {
              vendorStatus = parsedM.vendorStatus;
            }

            currentMeta = {
              collectedAt,
              sourceAt,
              sourceId: "llmstatus",
              sourceUrl: LLMSTATUS_CURRENT_URL,
              stale: currentStale,
              description:
                typeof raw.description === "string" ? raw.description : null,
            };

            const probeLat = toFiniteNum(parsedM.vendorProbeLatencyMs);
            if (probeLat !== null) {
              vMetrics.vendorProbeLatencyMs = {
                value: probeLat,
                unit: "ms",
                collectedAt,
                sourceAt,
                windowLabel: "current",
                sampleCount: null,
                sourceId: "llmstatus",
                sourceUrl: LLMSTATUS_CURRENT_URL,
                upstreamModelKey: vendorKey,
                upstreamProvider: vendorKey,
                stale: currentStale,
                scope: "vendor",
                measurementKind: "vendor_probe",
              };
            }
            timestamps.push(collectedAt);
          }

          const rawIncCov = raw.incidentCoverage as
            | Record<string, unknown>
            | null
            | undefined;
          const incUpdatedAt =
            typeof rawIncCov?.sourceAt === "string"
              ? rawIncCov.sourceAt
              : typeof raw.updatedAt === "string"
                ? raw.updatedAt
                : null;
          const incEffective = incUpdatedAt ?? collectedAt;

          if (isWithinRetentionWindow(incEffective, cutoffMs)) {
            const incStale = isOlderThan(
              incEffective,
              cutoffMs,
              LLMSTATUS_CURRENT_STALE_MS
            );

            if (Array.isArray(raw.incidents)) {
              incidents = (raw.incidents as OfficialIncident[]).filter((inc) =>
                isWithinRetentionWindow(inc.startedAt, cutoffMs)
              );
            }
            incidents30dComplete = Boolean(raw.incidents30dComplete);
            if (rawIncCov && typeof rawIncCov === "object") {
              incidentCoverage = {
                sourceLimit: 50,
                returnedCount: Number(rawIncCov.returnedCount ?? 0),
                oldestReturnedAt:
                  typeof rawIncCov.oldestReturnedAt === "string"
                    ? rawIncCov.oldestReturnedAt
                    : null,
                windowStart: String(rawIncCov.windowStart ?? ""),
                windowEnd: String(rawIncCov.windowEnd ?? ""),
                collectedAt,
                sourceAt: incUpdatedAt,
                sourceId: "llmstatus",
                sourceUrl: LLMSTATUS_CURRENT_URL,
                stale: incStale,
              };
            }

            const incCount = toFiniteNum(parsedM.incidents30dCount);
            if (incCount !== null) {
              vMetrics.incidents30dCount = {
                value: incCount,
                unit: "count",
                collectedAt,
                sourceAt: incUpdatedAt,
                windowLabel: "30d",
                sampleCount: null,
                sourceId: "llmstatus",
                sourceUrl: LLMSTATUS_CURRENT_URL,
                upstreamModelKey: vendorKey,
                upstreamProvider: vendorKey,
                stale: incStale,
                scope: "vendor",
                measurementKind: "vendor_incident",
              };
            }
          }
        }

        if (dailyRow) {
          const collectedAt = fromMysqlUtc(dailyRow.collected_at);
          const raw = parseJsonCol<Record<string, unknown>>(dailyRow.raw_payload, {});
          const parsedM = parseJsonCol<Record<string, unknown>>(dailyRow.metrics, {});
          const cov = raw.dailyCoverage as
            | Record<"7d" | "30d" | "90d", VendorWindowCoverage>
            | undefined;

          if (cov && cov["7d"] && cov["30d"] && cov["90d"]) {
            const winEnd = cov["7d"].windowEnd;
            if (isWithinRetentionWindow(winEnd, cutoffMs)) {
              dailyCoverage = cov;
              const dailyStale = isOlderThan(
                winEnd,
                cutoffMs,
                LLMSTATUS_DAILY_STALE_MS
              );

              const addDaily = (
                mKey: "uptime7dPct" | "uptime30dPct" | "uptime90dPct",
                wKey: "7d" | "30d" | "90d"
              ) => {
                const val = toFiniteNum(parsedM[mKey]);
                if (val === null) return;
                vMetrics[mKey] = {
                  value: val,
                  unit: "percent",
                  collectedAt,
                  sourceAt: null,
                  windowLabel: wKey,
                  sampleCount: cov[wKey].checks,
                  sourceId: "llmstatus",
                  sourceUrl: LLMSTATUS_DAILY_URL,
                  upstreamModelKey: vendorKey,
                  upstreamProvider: vendorKey,
                  stale: dailyStale,
                  scope: "vendor",
                  measurementKind: "vendor_daily",
                };
              };
              addDaily("uptime7dPct", "7d");
              addDaily("uptime30dPct", "30d");
              addDaily("uptime90dPct", "90d");
              timestamps.push(collectedAt);
            }
          }
        }

        const hasVendor =
          vendorStatus !== null ||
          currentMeta !== null ||
          dailyCoverage !== null ||
          incidentCoverage !== null ||
          Object.keys(vMetrics).length > 0;

        if (hasVendor) {
          vendorData = {
            scope: "vendor",
            vendorKey,
            vendorStatus,
            latencySemantics,
            metrics: vMetrics,
            current: currentMeta,
            dailyCoverage,
            incidents,
            incidents30dComplete,
            incidentCoverage,
          };
        }
      }
    }

    const modelMetricList = Object.values(metrics).filter(Boolean) as OfficialDatum[];
    const vendorMetricList = vendorData
      ? (Object.values(vendorData.metrics).filter(Boolean) as OfficialDatum[])
      : [];
    const allDatums = [...modelMetricList, ...vendorMetricList];

    let availability: OfficialModelSummary["availability"];
    if (allDatums.length === 0 && !vendorData?.vendorStatus) {
      availability = "unavailable";
      warnings.push(`官直公开数据缺失：${m.id}`);
    } else if (allDatums.length > 0 && allDatums.every((d) => d.stale)) {
      availability = "stale";
      warnings.push(`官直公开数据已过期：${m.id}`);
    } else if (modelMetricList.length === 0) {
      availability = "partial";
    } else {
      const hasAnyStale = allDatums.some((d) => d.stale);
      availability = hasAnyStale ? "partial" : "available";
    }

    const updatedAt =
      timestamps.length > 0 ? timestamps.sort().pop()! : null;

    officialModels.push({
      modelId: m.id,
      updatedAt,
      availability,
      metrics,
      vendorData,
      ...(profile ? { profile } : {}),
    });
  }

  // Enforce §4.2.1 per-snapshot officialModels JSON byte budget (2,097,152 B)
  if (
    Buffer.byteLength(JSON.stringify(officialModels), "utf8") >
    OFFICIAL_MODELS_SNAPSHOT_BUDGET_BYTES
  ) {
    warnings.push("官直快照超出字节预算，已降级省略事故明细以保障中转快照发布");
    for (const om of officialModels) {
      if (om.vendorData) {
        om.vendorData.incidents = null;
        om.vendorData.incidents30dComplete = false;
        delete om.vendorData.metrics.incidents30dCount;
        if (om.availability === "available") om.availability = "partial";
      }
    }
  }

  return { officialModels, warnings };
}

/**
 * Returns lightweight per-model sync status for OP /op/models GET responses.
 * Uses slot-merged `last_attempt_at` / `last_success_at`.
 */
export async function loadModelExternalSyncStatuses(
  models: Array<{ id: string; externalSourceKeys: ExternalSourceKeys | null }>
): Promise<Record<string, ModelExternalSyncStatus>> {
  const runs = await queryRows<
    RowDataPacket & {
      source: string;
      job_type: string;
      last_attempt_at: Date | string;
      last_success_at: Date | string | null;
      status: string;
      warnings: unknown;
      error_message: string | null;
    }
  >(
    `SELECT source, job_type, last_attempt_at, last_success_at, status, warnings, error_message
     FROM external_sync_runs
     ORDER BY last_attempt_at DESC
     LIMIT 50`
  );

  const latestBySource = new Map<
    string,
    {
      status: string;
      checkedAt: string;
      message: string | null;
    }
  >();
  const lastSuccessBySource = new Map<string, string>();

  for (const r of runs) {
    const t = fromMysqlUtc(r.last_attempt_at);
    if (!latestBySource.has(r.source)) {
      const warns = parseJsonCol<string[]>(r.warnings, []);
      latestBySource.set(r.source, {
        status: r.status,
        checkedAt: t,
        message: r.error_message || (warns.length > 0 ? warns[0] : null),
      });
    }
    if (r.last_success_at) {
      const suc = fromMysqlUtc(r.last_success_at);
      const prev = lastSuccessBySource.get(r.source);
      if (!prev || suc > prev) {
        lastSuccessBySource.set(r.source, suc);
      }
    }
  }

  const out: Record<string, ModelExternalSyncStatus> = {};
  for (const m of models) {
    const keys = m.externalSourceKeys;
    const configuredSources: string[] = [];
    if (keys?.openrouter) configuredSources.push("openrouter");
    if (keys?.litellm) configuredSources.push("litellm");
    if (keys?.llmstatus) configuredSources.push("llmstatus");

    if (configuredSources.length === 0) {
      out[m.id] = {
        status: "never",
        checkedAt: null,
        lastSuccessAt: null,
        message: "未配置公开源映射",
      };
      continue;
    }

    const activeRuns = configuredSources
      .map((s) => ({ source: s, info: latestBySource.get(s) }))
      .filter((x) => Boolean(x.info));

    if (activeRuns.length === 0) {
      out[m.id] = {
        status: "never",
        checkedAt: null,
        lastSuccessAt: null,
        message: "尚未执行公开源同步",
      };
      continue;
    }

    const statuses = activeRuns.map((x) => x.info!.status);
    const checkedAt = activeRuns
      .map((x) => x.info!.checkedAt)
      .sort()
      .pop()!;
    const lastSuccessAt =
      configuredSources
        .map((s) => lastSuccessBySource.get(s))
        .filter((x): x is string => Boolean(x))
        .sort()
        .pop() ?? null;

    let status: ModelExternalSyncStatus["status"] = "ok";
    if (statuses.every((s) => s === "error")) {
      status = "error";
    } else if (statuses.some((s) => s === "error" || s === "partial")) {
      status = "partial";
    }
    const messages = activeRuns
      .map((x) => (x.info!.message ? `${x.source}: ${x.info!.message}` : null))
      .filter((x): x is string => Boolean(x));

    out[m.id] = {
      status,
      checkedAt,
      lastSuccessAt,
      message: messages.length > 0 ? messages.join("; ").slice(0, 300) : null,
    };
  }

  return out;
}

/**
 * Loads latest OpenRouter catalog profiles + endpoint lists + openrouter keys
 * directly from DB for the requested models (used by web model detail/compare pages).
 */
export async function loadLatestModelProfilesFromDb(
  modelIds: string[]
): Promise<{
  profiles: Record<string, OfficialModelProfile>;
  openrouterKeys: Record<string, string>;
}> {
  if (!process.env.DATABASE_URL || modelIds.length === 0) {
    return { profiles: {}, openrouterKeys: {} };
  }
  const placeholders = modelIds.map(() => "?").join(",");
  const modelRows = await queryRows<
    RowDataPacket & { id: string; external_source_keys: unknown }
  >(
    `SELECT id, external_source_keys FROM models WHERE id IN (${placeholders})`,
    modelIds
  );

  const openrouterKeys: Record<string, string> = {};
  for (const r of modelRows) {
    const keys = parseJsonCol<ExternalSourceKeys | null>(r.external_source_keys, null);
    if (keys?.openrouter) openrouterKeys[r.id] = keys.openrouter;
  }

  const snapRows = await queryRows<SnapshotExtRow>(
    `SELECT subject_key, model_id, source, upstream_model_key, upstream_provider,
            collected_at, source_at, window_label, metrics, raw_payload
     FROM external_official_snapshots
     WHERE model_id IN (${placeholders})
       AND source = 'openrouter'
       AND window_label IN ('catalog_profile', 'endpoint_30m_1d')
     ORDER BY collected_at DESC, id DESC`,
    modelIds
  );

  const profiles: Record<string, OfficialModelProfile> = {};
  const endpointsByModel: Record<string, OfficialEndpointInfo[]> = {};

  for (const r of snapRows) {
    const mid = r.model_id;
    if (!mid) continue;
    if (r.window_label === "catalog_profile" && !profiles[mid]) {
      const p = parseJsonCol<OfficialModelProfile | null>(r.raw_payload, null);
      if (p && typeof p.upstreamId === "string") {
        profiles[mid] = {
          ...p,
          endpoints: Array.isArray(p.endpoints) ? p.endpoints : [],
          collectedAt: fromMysqlUtc(r.collected_at),
        };
      }
    } else if (r.window_label === "endpoint_30m_1d" && !endpointsByModel[mid]) {
      const raw = parseJsonCol<{ endpoints?: OfficialEndpointInfo[] }>(r.raw_payload, {});
      if (Array.isArray(raw.endpoints) && raw.endpoints.length > 0) {
        endpointsByModel[mid] = raw.endpoints;
      }
    }
  }

  for (const [mid, eps] of Object.entries(endpointsByModel)) {
    if (profiles[mid]) {
      profiles[mid] = { ...profiles[mid], endpoints: eps };
    }
  }

  return { profiles, openrouterKeys };
}

export interface StoredBenchmarkPeer {
  upstreamModelKey: string;
  lab: string;
  displayName: string;
  inputUsdPer1M: number | null;
  outputUsdPer1M: number | null;
  blendedUsdPer1M: number | null;
  artificialAnalysis: Record<string, number>;
  collectedAt: string;
}

/**
 * Loads multi-lab benchmark peers persisted in MySQL by the scheduled OpenRouter catalog sync.
 */
export async function loadBenchmarkPeersFromDb(): Promise<StoredBenchmarkPeer[]> {
  if (!process.env.DATABASE_URL) return [];
  const rows = await queryRows<
    RowDataPacket & {
      upstream_model_key: string;
      lab: string;
      display_name: string;
      input_usd_per_1m: string | number | null;
      output_usd_per_1m: string | number | null;
      blended_usd_per_1m: string | number | null;
      artificial_analysis: unknown;
      collected_at: Date | string;
    }
  >(
    `SELECT upstream_model_key, lab, display_name,
            input_usd_per_1m, output_usd_per_1m, blended_usd_per_1m,
            artificial_analysis, collected_at
     FROM external_benchmark_peers
     WHERE source = 'openrouter'
     ORDER BY upstream_model_key ASC`
  );

  return rows.map((r) => ({
    upstreamModelKey: r.upstream_model_key,
    lab: r.lab,
    displayName: r.display_name,
    inputUsdPer1M: toFiniteNum(r.input_usd_per_1m),
    outputUsdPer1M: toFiniteNum(r.output_usd_per_1m),
    blendedUsdPer1M: toFiniteNum(r.blended_usd_per_1m),
    artificialAnalysis: parseJsonCol<Record<string, number>>(
      r.artificial_analysis,
      {}
    ),
    collectedAt: fromMysqlUtc(r.collected_at),
  }));
}
