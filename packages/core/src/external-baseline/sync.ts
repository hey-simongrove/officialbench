import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { ExternalSourceKeys } from "@ob/contracts/op";
import type { ExternalSourceId, LlmStatusVendorKey } from "@ob/contracts/public";
import {
  connExec,
  connRows,
  execSql,
  fromMysqlUtc,
  getPool,
  parseJsonCol,
  queryRows,
  toMysqlUtc,
  withTransaction,
} from "../db";
import {
  fetchLiteLlmCatalog,
  LITELLM_PRICING_URL,
} from "./fetchers/litellm";
import {
  fetchLlmStatusCurrent,
  fetchLlmStatusDaily,
} from "./fetchers/llmstatus";
import {
  fetchOpenRouterCatalog,
  fetchOpenRouterModelEndpoints,
} from "./fetchers/openrouter";
import {
  normalizeLiteLlmEntry,
  normalizeLlmStatusCurrent,
  normalizeLlmStatusDaily,
  normalizeOpenRouterBenchmarkPeers,
  normalizeOpenRouterCatalogModel,
  normalizeOpenRouterCatalogProfile,
  normalizeOpenRouterEndpointList,
  normalizeOpenRouterEndpoints,
  utcDateStr,
} from "./normalize";
import { capSyncDiagnostics } from "./retention";

export type ExternalJobType =
  | "catalog"
  | "endpoints"
  | "pricing"
  | "vendor_current"
  | "vendor_daily";

export interface SyncRunSummary {
  source: ExternalSourceId;
  jobType: ExternalJobType;
  status: "ok" | "partial" | "error" | "skipped";
  recordsWritten: number;
  warnings: string[];
  errorMessage: string | null;
  dryRunMatches?: Array<{ modelId: string; upstreamKey: string; fields: string[] }>;
}

export interface RunExternalSyncOptions {
  now?: Date;
  dryRun?: boolean;
  force?: boolean;
  sources?: ExternalSourceId[];
  fixtureDir?: string;
}

interface ModelSyncRow extends RowDataPacket {
  id: string;
  vendor: string;
  external_source_keys: unknown;
}

interface ParsedModelSync {
  id: string;
  vendor: string;
  keys: ExternalSourceKeys;
}

const CADENCE_MS: Record<string, number> = {
  "openrouter:endpoints": 30 * 60_000,
  "openrouter:catalog": 24 * 3_600_000,
  "litellm:pricing": 24 * 3_600_000,
  "llmstatus:vendor_current": 5 * 60_000,
  "llmstatus:vendor_daily": 24 * 3_600_000,
  "llmstatus:vendor_daily_retry": 60 * 60_000,
};

export function isExternalSyncEnabled(): boolean {
  return process.env.EXTERNAL_SYNC_ENABLED === "1";
}

/**
 * Floors `now` (UTC) to the deterministic schedule slot start for slot-merged sync diagnostics:
 * - llmstatus:vendor_current -> 5m
 * - openrouter:endpoints -> 30m
 * - llmstatus:vendor_daily -> 1h (hourly retry slot)
 * - openrouter:catalog / litellm:pricing -> 1d (UTC 00:00)
 */
export function computeSlotStart(
  source: ExternalSourceId,
  jobType: ExternalJobType,
  now: Date
): Date {
  const ms = now.getTime();
  if (source === "llmstatus" && jobType === "vendor_current") {
    return new Date(Math.floor(ms / (5 * 60_000)) * (5 * 60_000));
  }
  if (source === "openrouter" && jobType === "endpoints") {
    return new Date(Math.floor(ms / (30 * 60_000)) * (30 * 60_000));
  }
  if (source === "llmstatus" && jobType === "vendor_daily") {
    return new Date(Math.floor(ms / 3_600_000) * 3_600_000);
  }
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(dayStart);
}

async function loadMappedModels(): Promise<ParsedModelSync[]> {
  const rows = await queryRows<ModelSyncRow>(
    `SELECT id, vendor, external_source_keys
     FROM models
     WHERE probe_enabled = 1 OR home_visible = 1
     ORDER BY display_order ASC, id ASC`
  );
  const out: ParsedModelSync[] = [];
  for (const r of rows) {
    const keys = parseJsonCol<ExternalSourceKeys | null>(
      r.external_source_keys,
      null
    );
    if (!keys) continue;
    out.push({ id: r.id, vendor: r.vendor, keys });
  }
  return out;
}

/**
 * Due check based strictly on `last_attempt_at` (all statuses, §4.2.1):
 * - Errors obey source cadence (never retry every minute)
 * - llmstatus:vendor_daily retries hourly on partial/error within same UTC day,
 *   and runs after UTC 00:10 on a new UTC day.
 */
async function isJobDue(
  source: ExternalSourceId,
  jobType: ExternalJobType,
  now: Date
): Promise<boolean> {
  const rows = await queryRows<
    RowDataPacket & { last_attempt_at: Date | string; status: string }
  >(
    `SELECT last_attempt_at, status FROM external_sync_runs
     WHERE source = ? AND job_type = ?
     ORDER BY last_attempt_at DESC LIMIT 1`,
    [source, jobType]
  );

  if (rows.length === 0) return true;

  const lastAttempt = new Date(fromMysqlUtc(rows[0].last_attempt_at));
  const elapsed = now.getTime() - lastAttempt.getTime();

  if (source === "llmstatus" && jobType === "vendor_daily") {
    const lastDay = utcDateStr(lastAttempt);
    const today = utcDateStr(now);
    if (lastDay === today) {
      if (rows[0].status === "partial" || rows[0].status === "error") {
        return elapsed >= CADENCE_MS["llmstatus:vendor_daily_retry"];
      }
      return false;
    }
    const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    return utcMinutes >= 10;
  }

  const interval = CADENCE_MS[`${source}:${jobType}`] ?? 30 * 60_000;
  return elapsed >= interval;
}

async function upsertSyncRunSlot(params: {
  source: ExternalSourceId;
  jobType: ExternalJobType;
  now: Date;
  status: "ok" | "partial" | "error";
  recordsWritten: number;
  warnings: string[];
  errorMessage: string | null;
}): Promise<void> {
  const slotStart = computeSlotStart(params.source, params.jobType, params.now);
  const slotMysql = toMysqlUtc(slotStart);
  const nowMysql = toMysqlUtc(params.now);
  const isSuccess = params.status === "ok" || params.status === "partial";
  const { warningsJson, errorText } = capSyncDiagnostics(
    params.warnings,
    params.errorMessage
  );

  await execSql(
    `INSERT INTO external_sync_runs (
       job_type, source, slot_start,
       status, attempts, last_attempt_at, last_success_at,
       records_written, warnings, error_message
     ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       status = VALUES(status),
       attempts = attempts + 1,
       last_attempt_at = VALUES(last_attempt_at),
       last_success_at = IF(VALUES(status) IN ('ok', 'partial'), VALUES(last_success_at), last_success_at),
       records_written = VALUES(records_written),
       warnings = VALUES(warnings),
       error_message = VALUES(error_message)`,
    [
      params.jobType,
      params.source,
      slotMysql,
      params.status,
      nowMysql,
      isSuccess ? nowMysql : null,
      params.recordsWritten,
      warningsJson,
      errorText,
    ]
  );
}

/**
 * In-transaction version pruning: keeps only the 2 newest valid versions per
 * (subject_key, source, window_label) so snapshots never grow append-only (§4.2.1).
 */
async function pruneSnapshotVersions(
  conn: PoolConnection,
  subjectKey: string,
  source: ExternalSourceId,
  windowLabel: string,
  keepCount = 2
): Promise<void> {
  const keepRows = await connRows<RowDataPacket & { id: number | string }>(
    conn,
    `SELECT id FROM external_official_snapshots
     WHERE subject_key = ? AND source = ? AND window_label = ?
     ORDER BY collected_at DESC, id DESC
     LIMIT ?`,
    [subjectKey, source, windowLabel, keepCount]
  );
  if (keepRows.length < keepCount) return;
  const keepIds = keepRows.map((r) => r.id);
  const placeholders = keepIds.map(() => "?").join(",");
  await connExec(
    conn,
    `DELETE FROM external_official_snapshots
     WHERE subject_key = ? AND source = ? AND window_label = ?
       AND id NOT IN (${placeholders})`,
    [subjectKey, source, windowLabel, ...keepIds]
  );
}

/**
 * In-transaction version pruning for pricing: keeps only the 2 most recent
 * distinct effective_date rows per (model_id, source) (§4.2.1).
 */
async function prunePricingVersions(
  conn: PoolConnection,
  modelId: string,
  source: ExternalSourceId,
  keepCount = 2
): Promise<void> {
  const keepRows = await connRows<RowDataPacket & { id: number | string }>(
    conn,
    `SELECT id FROM external_official_pricing
     WHERE model_id = ? AND source = ?
     ORDER BY effective_date DESC, id DESC
     LIMIT ?`,
    [modelId, source, keepCount]
  );
  if (keepRows.length < keepCount) return;
  const keepIds = keepRows.map((r) => r.id);
  const placeholders = keepIds.map(() => "?").join(",");
  await connExec(
    conn,
    `DELETE FROM external_official_pricing
     WHERE model_id = ? AND source = ?
       AND id NOT IN (${placeholders})`,
    [modelId, source, ...keepIds]
  );
}

/* ========================= OPENROUTER ========================= */

async function syncOpenRouterCatalog(
  models: ParsedModelSync[],
  now: Date,
  opts: RunExternalSyncOptions
): Promise<SyncRunSummary> {
  const mapped = models.filter((m) => Boolean(m.keys.openrouter));
  if (mapped.length === 0) {
    return {
      source: "openrouter",
      jobType: "catalog",
      status: "skipped",
      recordsWritten: 0,
      warnings: [],
      errorMessage: null,
    };
  }
  const warnings: string[] = [];
  const dryRunMatches: Array<{
    modelId: string;
    upstreamKey: string;
    fields: string[];
  }> = [];
  let written = 0;

  try {
    const res = await fetchOpenRouterCatalog({ fixtureDir: opts.fixtureDir });
    if (res.notModified) {
      if (!opts.dryRun) {
        await upsertSyncRunSlot({
          source: "openrouter",
          jobType: "catalog",
          now,
          status: "ok",
          recordsWritten: 0,
          warnings: ["304 not modified"],
          errorMessage: null,
        });
      }
      return {
        source: "openrouter",
        jobType: "catalog",
        status: "ok",
        recordsWritten: 0,
        warnings: ["304 not modified"],
        errorMessage: null,
      };
    }

    const dataArr = Array.isArray((res.data as Record<string, unknown>)?.data)
      ? ((res.data as Record<string, unknown>).data as Array<Record<string, unknown>>)
      : [];
    const byId = new Map<string, Record<string, unknown>>();
    for (const item of dataArr) {
      if (typeof item?.id === "string") byId.set(item.id, item);
    }

    const effDate = utcDateStr(now);
    const checkedMysql = toMysqlUtc(now);

    for (const m of mapped) {
      const key = m.keys.openrouter!;
      const raw = byId.get(key);
      if (!raw) {
        warnings.push(`model_not_found:${m.id}:${key}`);
        continue;
      }
      const norm = normalizeOpenRouterCatalogModel(raw, key);
      if (!norm) {
        warnings.push(`normalize_failed:${m.id}:${key}`);
        continue;
      }

      const fields = Object.entries(norm)
        .filter(([k, v]) => k !== "rawTrimmed" && k !== "upstreamModelKey" && v !== null)
        .map(([k]) => k);
      dryRunMatches.push({ modelId: m.id, upstreamKey: key, fields });

      const profile = normalizeOpenRouterCatalogProfile(raw, key, now.toISOString());

      if (!opts.dryRun) {
        const subjectKey = `model:${m.id}`;
        await withTransaction(async (conn) => {
          await connExec(
            conn,
            `INSERT INTO external_official_pricing (
               model_id, source, upstream_model_key, effective_date, checked_at,
               input_usd_per_1m, output_usd_per_1m, cache_read_usd_per_1m, cache_write_usd_per_1m,
               context_window, max_output_tokens
             ) VALUES (?, 'openrouter', ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               upstream_model_key = VALUES(upstream_model_key),
               checked_at = VALUES(checked_at),
               input_usd_per_1m = VALUES(input_usd_per_1m),
               output_usd_per_1m = VALUES(output_usd_per_1m),
               cache_read_usd_per_1m = VALUES(cache_read_usd_per_1m),
               cache_write_usd_per_1m = VALUES(cache_write_usd_per_1m),
               context_window = VALUES(context_window),
               max_output_tokens = VALUES(max_output_tokens)`,
            [
              m.id,
              key,
              effDate,
              checkedMysql,
              norm.channelInputUsdPer1M,
              norm.channelOutputUsdPer1M,
              norm.cacheReadUsdPer1M,
              norm.cacheWriteUsdPer1M,
              norm.contextWindow,
              norm.maxOutputTokens,
            ]
          );
          await prunePricingVersions(conn, m.id, "openrouter", 2);

          if (profile) {
            await connExec(
              conn,
              `INSERT INTO external_official_snapshots (
                 subject_key, model_id, source, upstream_model_key, upstream_provider,
                 collected_at, source_at, window_label, metrics, raw_payload
               ) VALUES (?, ?, 'openrouter', ?, 'openrouter', ?, NULL, 'catalog_profile', '{}', ?)
               ON DUPLICATE KEY UPDATE
                 upstream_model_key = VALUES(upstream_model_key),
                 raw_payload = VALUES(raw_payload)`,
              [subjectKey, m.id, key, checkedMysql, JSON.stringify(profile)]
            );
            await pruneSnapshotVersions(
              conn,
              subjectKey,
              "openrouter",
              "catalog_profile",
              2
            );
          }
        });
        written++;
      }
    }

    const peers = normalizeOpenRouterBenchmarkPeers(dataArr);
    if (!opts.dryRun && peers.length > 0) {
      await withTransaction(async (conn) => {
        await connExec(
          conn,
          `DELETE FROM external_benchmark_peers WHERE source = 'openrouter'`
        );
        for (const p of peers) {
          await connExec(
            conn,
            `INSERT INTO external_benchmark_peers (
               upstream_model_key, source, lab, display_name,
               input_usd_per_1m, output_usd_per_1m, blended_usd_per_1m,
               artificial_analysis, collected_at
             ) VALUES (?, 'openrouter', ?, ?, ?, ?, ?, ?, ?)`,
            [
              p.upstreamModelKey,
              p.lab,
              p.displayName,
              p.inputUsdPer1M,
              p.outputUsdPer1M,
              p.blendedUsdPer1M,
              JSON.stringify(p.artificialAnalysis),
              checkedMysql,
            ]
          );
        }
      });
    }

    const status =
      written === 0 && !opts.dryRun && warnings.length > 0
        ? "error"
        : warnings.length > 0
          ? "partial"
          : "ok";
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "openrouter",
        jobType: "catalog",
        now,
        status,
        recordsWritten: written,
        warnings,
        errorMessage: null,
      });
    }
    return {
      source: "openrouter",
      jobType: "catalog",
      status,
      recordsWritten: written,
      warnings,
      errorMessage: null,
      dryRunMatches,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "openrouter",
        jobType: "catalog",
        now,
        status: "error",
        recordsWritten: written,
        warnings,
        errorMessage: msg,
      });
    }
    return {
      source: "openrouter",
      jobType: "catalog",
      status: "error",
      recordsWritten: written,
      warnings,
      errorMessage: msg,
    };
  }
}

async function syncOpenRouterEndpoints(
  models: ParsedModelSync[],
  now: Date,
  opts: RunExternalSyncOptions
): Promise<SyncRunSummary> {
  const mapped = models.filter((m) => Boolean(m.keys.openrouter));
  if (mapped.length === 0) {
    return {
      source: "openrouter",
      jobType: "endpoints",
      status: "skipped",
      recordsWritten: 0,
      warnings: [],
      errorMessage: null,
    };
  }
  const warnings: string[] = [];
  const dryRunMatches: Array<{
    modelId: string;
    upstreamKey: string;
    fields: string[];
  }> = [];
  let written = 0;
  const collectedMysql = toMysqlUtc(now);

  try {
    for (const m of mapped) {
      const key = m.keys.openrouter!;
      try {
        const res = await fetchOpenRouterModelEndpoints(key, {
          fixtureDir: opts.fixtureDir,
        });
        if (res.notModified) {
          warnings.push(`304:${m.id}`);
          continue;
        }
        const norm = normalizeOpenRouterEndpoints(res.data, m.vendor, key);
        if (!norm) {
          warnings.push(`no_first_party_endpoint:${m.id}:${key}`);
          continue;
        }
        const fields = Object.entries(norm.metrics)
          .filter(([, v]) => v !== null && v !== undefined)
          .map(([k]) => k);
        dryRunMatches.push({
          modelId: m.id,
          upstreamKey: `${key} [${norm.upstreamProvider}]`,
          fields,
        });

        const allEndpoints = normalizeOpenRouterEndpointList(res.data);

        if (!opts.dryRun) {
          const subjectKey = `model:${m.id}`;
          const endpointRaw = JSON.stringify({ endpoints: allEndpoints });
          await withTransaction(async (conn) => {
            const mergedMetrics: Record<string, number | null | undefined> = {
              ...norm.metrics,
            };
            const perfKeys = [
              "ttftP50Ms",
              "ttftP75Ms",
              "ttftP90Ms",
              "ttftP95Ms",
              "ttftP99Ms",
              "tpsP50",
              "tpsP95",
            ] as const;
            if (perfKeys.some((k) => mergedMetrics[k] === null || mergedMetrics[k] === undefined)) {
              const prevRows = await connRows<RowDataPacket & { metrics: unknown }>(
                conn,
                `SELECT metrics
                 FROM external_official_snapshots
                 WHERE subject_key = ? AND source = 'openrouter' AND window_label = 'endpoint_30m_1d'
                 ORDER BY collected_at DESC
                 LIMIT 1`,
                [subjectKey]
              );
              const prev = parseJsonCol<Record<string, unknown>>(prevRows[0]?.metrics, {});
              for (const k of perfKeys) {
                if (
                  (mergedMetrics[k] === null || mergedMetrics[k] === undefined) &&
                  typeof prev[k] === "number" &&
                  Number.isFinite(prev[k])
                ) {
                  mergedMetrics[k] = prev[k];
                }
              }
            }

            await connExec(
              conn,
              `INSERT INTO external_official_snapshots (
                 subject_key, model_id, source, upstream_model_key, upstream_provider,
                 collected_at, source_at, window_label, metrics, raw_payload
               ) VALUES (?, ?, 'openrouter', ?, ?, ?, NULL, 'endpoint_30m_1d', ?, ?)
               ON DUPLICATE KEY UPDATE
                 upstream_model_key = VALUES(upstream_model_key),
                 upstream_provider = VALUES(upstream_provider),
                 metrics = VALUES(metrics),
                 raw_payload = VALUES(raw_payload)`,
              [
                subjectKey,
                m.id,
                key,
                norm.upstreamProvider,
                collectedMysql,
                JSON.stringify(mergedMetrics),
                endpointRaw,
              ]
            );
            await pruneSnapshotVersions(
              conn,
              subjectKey,
              "openrouter",
              "endpoint_30m_1d",
              2
            );
          });
          written++;
        }
      } catch (innerErr) {
        warnings.push(
          `endpoint_error:${m.id}:${innerErr instanceof Error ? innerErr.message : String(innerErr)}`
        );
      }
    }

    const status =
      !opts.dryRun && written === 0 && warnings.length > 0
        ? "error"
        : warnings.length > 0
          ? "partial"
          : "ok";
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "openrouter",
        jobType: "endpoints",
        now,
        status,
        recordsWritten: written,
        warnings,
        errorMessage: null,
      });
    }
    return {
      source: "openrouter",
      jobType: "endpoints",
      status,
      recordsWritten: written,
      warnings,
      errorMessage: null,
      dryRunMatches,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "openrouter",
        jobType: "endpoints",
        now,
        status: "error",
        recordsWritten: written,
        warnings,
        errorMessage: msg,
      });
    }
    return {
      source: "openrouter",
      jobType: "endpoints",
      status: "error",
      recordsWritten: written,
      warnings,
      errorMessage: msg,
    };
  }
}

/* ========================= LITELLM ========================= */

async function syncLiteLlmPricing(
  models: ParsedModelSync[],
  now: Date,
  opts: RunExternalSyncOptions
): Promise<SyncRunSummary> {
  const mapped = models.filter((m) => Boolean(m.keys.litellm));
  if (mapped.length === 0) {
    return {
      source: "litellm",
      jobType: "pricing",
      status: "skipped",
      recordsWritten: 0,
      warnings: [],
      errorMessage: null,
    };
  }
  const warnings: string[] = [];
  const dryRunMatches: Array<{
    modelId: string;
    upstreamKey: string;
    fields: string[];
  }> = [];
  let written = 0;

  try {
    const res = await fetchLiteLlmCatalog({ fixtureDir: opts.fixtureDir });
    if (res.notModified) {
      if (!opts.dryRun) {
        await upsertSyncRunSlot({
          source: "litellm",
          jobType: "pricing",
          now,
          status: "ok",
          recordsWritten: 0,
          warnings: ["304 not modified"],
          errorMessage: null,
        });
      }
      return {
        source: "litellm",
        jobType: "pricing",
        status: "ok",
        recordsWritten: 0,
        warnings: ["304 not modified"],
        errorMessage: null,
      };
    }

    if (!res.data || typeof res.data !== "object" || Array.isArray(res.data)) {
      throw new Error(`Invalid LiteLLM JSON root from ${LITELLM_PRICING_URL}`);
    }
    const catalog = res.data as Record<string, unknown>;
    const effDate = utcDateStr(now);
    const checkedMysql = toMysqlUtc(now);

    for (const m of mapped) {
      const key = m.keys.litellm!;
      if (!(key in catalog)) {
        warnings.push(`model_not_found:${m.id}:${key}`);
        continue;
      }
      const norm = normalizeLiteLlmEntry(catalog[key], key);
      if (!norm) {
        warnings.push(`normalize_failed:${m.id}:${key}`);
        continue;
      }

      const fields = Object.entries(norm)
        .filter(([k, v]) => k !== "rawTrimmed" && k !== "upstreamModelKey" && v !== null)
        .map(([k]) => k);
      dryRunMatches.push({ modelId: m.id, upstreamKey: key, fields });

      if (!opts.dryRun) {
        await withTransaction(async (conn) => {
          await connExec(
            conn,
            `INSERT INTO external_official_pricing (
               model_id, source, upstream_model_key, effective_date, checked_at,
               input_usd_per_1m, output_usd_per_1m, cache_read_usd_per_1m, cache_write_usd_per_1m,
               context_window, max_output_tokens
             ) VALUES (?, 'litellm', ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               upstream_model_key = VALUES(upstream_model_key),
               checked_at = VALUES(checked_at),
               input_usd_per_1m = VALUES(input_usd_per_1m),
               output_usd_per_1m = VALUES(output_usd_per_1m),
               cache_read_usd_per_1m = VALUES(cache_read_usd_per_1m),
               cache_write_usd_per_1m = VALUES(cache_write_usd_per_1m),
               context_window = VALUES(context_window),
               max_output_tokens = VALUES(max_output_tokens)`,
            [
              m.id,
              key,
              effDate,
              checkedMysql,
              norm.inputUsdPer1M,
              norm.outputUsdPer1M,
              norm.cacheReadUsdPer1M,
              norm.cacheWriteUsdPer1M,
              norm.contextWindow,
              norm.maxOutputTokens,
            ]
          );
          await prunePricingVersions(conn, m.id, "litellm", 2);
        });
        written++;
      }
    }

    const status =
      !opts.dryRun && written === 0 && warnings.length > 0
        ? "error"
        : warnings.length > 0
          ? "partial"
          : "ok";
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "litellm",
        jobType: "pricing",
        now,
        status,
        recordsWritten: written,
        warnings,
        errorMessage: null,
      });
    }
    return {
      source: "litellm",
      jobType: "pricing",
      status,
      recordsWritten: written,
      warnings,
      errorMessage: null,
      dryRunMatches,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "litellm",
        jobType: "pricing",
        now,
        status: "error",
        recordsWritten: written,
        warnings,
        errorMessage: msg,
      });
    }
    return {
      source: "litellm",
      jobType: "pricing",
      status: "error",
      recordsWritten: written,
      warnings,
      errorMessage: msg,
    };
  }
}

/* ========================= LLMSTATUS (DEDUPED BY VENDOR) ========================= */

async function syncLlmStatusCurrent(
  models: ParsedModelSync[],
  now: Date,
  opts: RunExternalSyncOptions
): Promise<SyncRunSummary> {
  const mapped = models.filter((m) => Boolean(m.keys.llmstatus));
  if (mapped.length === 0) {
    return {
      source: "llmstatus",
      jobType: "vendor_current",
      status: "skipped",
      recordsWritten: 0,
      warnings: [],
      errorMessage: null,
    };
  }
  const warnings: string[] = [];
  const dryRunMatches: Array<{
    modelId: string;
    upstreamKey: string;
    fields: string[];
  }> = [];
  let written = 0;

  try {
    // Strictly ONE global GET per run covering all vendors
    const res = await fetchLlmStatusCurrent({ fixtureDir: opts.fixtureDir });
    if (res.notModified) {
      if (!opts.dryRun) {
        await upsertSyncRunSlot({
          source: "llmstatus",
          jobType: "vendor_current",
          now,
          status: "ok",
          recordsWritten: 0,
          warnings: ["304 not modified"],
          errorMessage: null,
        });
      }
      return {
        source: "llmstatus",
        jobType: "vendor_current",
        status: "ok",
        recordsWritten: 0,
        warnings: ["304 not modified"],
        errorMessage: null,
      };
    }

    const vendorKeys = Array.from(
      new Set(mapped.map((m) => m.keys.llmstatus as LlmStatusVendorKey))
    );
    const normByVendor = new Map<
      LlmStatusVendorKey,
      NonNullable<ReturnType<typeof normalizeLlmStatusCurrent>>
    >();
    for (const vk of vendorKeys) {
      const norm = normalizeLlmStatusCurrent(res.data, vk);
      if (!norm) {
        warnings.push(`vendor_not_found:${vk}`);
      } else {
        if (norm.warnings.length > 0) warnings.push(...norm.warnings);
        normByVendor.set(vk, norm);
      }
    }

    for (const m of mapped) {
      const vk = m.keys.llmstatus as LlmStatusVendorKey;
      const norm = normByVendor.get(vk);
      if (!norm) continue;
      const fields = Object.entries(norm.metrics)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k]) => k);
      dryRunMatches.push({ modelId: m.id, upstreamKey: vk, fields });
    }

    const collectedMysql = toMysqlUtc(now);
    if (!opts.dryRun && normByVendor.size > 0) {
      await withTransaction(async (conn) => {
        // Write strictly ONE deduplicated vendor row per vendorKey (model_id = NULL)
        for (const [vk, norm] of normByVendor.entries()) {
          const subjectKey = `vendor:${vk}`;
          await connExec(
            conn,
            `INSERT INTO external_official_snapshots (
               subject_key, model_id, source, upstream_model_key, upstream_provider,
               collected_at, source_at, window_label, metrics, raw_payload
             ) VALUES (?, NULL, 'llmstatus', ?, ?, ?, ?, 'vendor_current', ?, ?)
             ON DUPLICATE KEY UPDATE
               source_at = VALUES(source_at),
               metrics = VALUES(metrics),
               raw_payload = VALUES(raw_payload)`,
            [
              subjectKey,
              vk,
              vk,
              collectedMysql,
              norm.sourceAt ? toMysqlUtc(new Date(norm.sourceAt)) : null,
              JSON.stringify(norm.metrics),
              JSON.stringify(norm.rawPayload),
            ]
          );
          await pruneSnapshotVersions(
            conn,
            subjectKey,
            "llmstatus",
            "vendor_current",
            2
          );
          written++;
        }
      });
    }

    const status =
      !opts.dryRun && written === 0
        ? "error"
        : warnings.length > 0
          ? "partial"
          : "ok";
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "llmstatus",
        jobType: "vendor_current",
        now,
        status,
        recordsWritten: written,
        warnings,
        errorMessage: null,
      });
    }
    return {
      source: "llmstatus",
      jobType: "vendor_current",
      status,
      recordsWritten: written,
      warnings,
      errorMessage: null,
      dryRunMatches,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "llmstatus",
        jobType: "vendor_current",
        now,
        status: "error",
        recordsWritten: written,
        warnings,
        errorMessage: msg,
      });
    }
    return {
      source: "llmstatus",
      jobType: "vendor_current",
      status: "error",
      recordsWritten: written,
      warnings,
      errorMessage: msg,
    };
  }
}

async function syncLlmStatusDaily(
  models: ParsedModelSync[],
  now: Date,
  opts: RunExternalSyncOptions
): Promise<SyncRunSummary> {
  const mapped = models.filter((m) => Boolean(m.keys.llmstatus));
  if (mapped.length === 0) {
    return {
      source: "llmstatus",
      jobType: "vendor_daily",
      status: "skipped",
      recordsWritten: 0,
      warnings: [],
      errorMessage: null,
    };
  }
  const warnings: string[] = [];
  const dryRunMatches: Array<{
    modelId: string;
    upstreamKey: string;
    fields: string[];
  }> = [];
  let written = 0;

  try {
    // Strictly ONE global GET per run covering all vendors
    const res = await fetchLlmStatusDaily({ fixtureDir: opts.fixtureDir });
    if (res.notModified) {
      if (!opts.dryRun) {
        await upsertSyncRunSlot({
          source: "llmstatus",
          jobType: "vendor_daily",
          now,
          status: "ok",
          recordsWritten: 0,
          warnings: ["304 not modified"],
          errorMessage: null,
        });
      }
      return {
        source: "llmstatus",
        jobType: "vendor_daily",
        status: "ok",
        recordsWritten: 0,
        warnings: ["304 not modified"],
        errorMessage: null,
      };
    }

    const vendorKeys = Array.from(
      new Set(mapped.map((m) => m.keys.llmstatus as LlmStatusVendorKey))
    );
    const normByVendor = new Map<
      LlmStatusVendorKey,
      NonNullable<ReturnType<typeof normalizeLlmStatusDaily>>
    >();
    let anyMissingYesterday = false;

    for (const vk of vendorKeys) {
      const norm = normalizeLlmStatusDaily(res.data, vk, now);
      if (!norm) {
        warnings.push(`vendor_daily_not_found:${vk}`);
        continue;
      }
      if (norm.missingYesterday) {
        anyMissingYesterday = true;
        warnings.push(`missing_utc_yesterday:${vk}:${norm.utcYesterday}`);
      }
      warnings.push(...norm.warnings);
      normByVendor.set(vk, norm);
    }

    for (const m of mapped) {
      const vk = m.keys.llmstatus as LlmStatusVendorKey;
      const norm = normByVendor.get(vk);
      if (!norm) continue;
      const fields = Object.entries(norm.metrics)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k]) => k);
      dryRunMatches.push({ modelId: m.id, upstreamKey: vk, fields });
    }

    const collectedMysql = toMysqlUtc(now);
    if (!opts.dryRun && normByVendor.size > 0) {
      await withTransaction(async (conn) => {
        // Write strictly ONE deduplicated vendor row per vendorKey (model_id = NULL)
        for (const [vk, norm] of normByVendor.entries()) {
          const subjectKey = `vendor:${vk}`;
          await connExec(
            conn,
            `INSERT INTO external_official_snapshots (
               subject_key, model_id, source, upstream_model_key, upstream_provider,
               collected_at, source_at, window_label, metrics, raw_payload
             ) VALUES (?, NULL, 'llmstatus', ?, ?, ?, NULL, 'vendor_daily', ?, ?)
             ON DUPLICATE KEY UPDATE
               metrics = VALUES(metrics),
               raw_payload = VALUES(raw_payload)`,
            [
              subjectKey,
              vk,
              vk,
              collectedMysql,
              JSON.stringify(norm.metrics),
              JSON.stringify(norm.rawPayload),
            ]
          );
          await pruneSnapshotVersions(
            conn,
            subjectKey,
            "llmstatus",
            "vendor_daily",
            2
          );
          written++;
        }
      });
    }

    const status =
      !opts.dryRun && written === 0
        ? "error"
        : anyMissingYesterday || warnings.length > 0
          ? "partial"
          : "ok";
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "llmstatus",
        jobType: "vendor_daily",
        now,
        status,
        recordsWritten: written,
        warnings,
        errorMessage: null,
      });
    }
    return {
      source: "llmstatus",
      jobType: "vendor_daily",
      status,
      recordsWritten: written,
      warnings,
      errorMessage: null,
      dryRunMatches,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!opts.dryRun) {
      await upsertSyncRunSlot({
        source: "llmstatus",
        jobType: "vendor_daily",
        now,
        status: "error",
        recordsWritten: written,
        warnings,
        errorMessage: msg,
      });
    }
    return {
      source: "llmstatus",
      jobType: "vendor_daily",
      status: "error",
      recordsWritten: written,
      warnings,
      errorMessage: msg,
    };
  }
}

/* ========================= ORCHESTRATOR ========================= */

export async function runExternalSync(
  opts: RunExternalSyncOptions = {}
): Promise<SyncRunSummary[]> {
  const now = opts.now ?? new Date();
  const sources = new Set<ExternalSourceId>(
    opts.sources && opts.sources.length > 0
      ? opts.sources
      : ["openrouter", "litellm", "llmstatus"]
  );

  // Acquire single-connection MySQL advisory lock (short non-blocking)
  const lockConn = await getPool().getConnection();
  let lockAcquired = false;
  try {
    if (!opts.dryRun) {
      const [rows] = await lockConn.query<
        (RowDataPacket & { locked: number | null })[]
      >(`SELECT GET_LOCK('officialbench_external_sync', 0) AS locked`);
      lockAcquired = Number(rows[0]?.locked) === 1;
      if (!lockAcquired) {
        return [
          {
            source: "openrouter",
            jobType: "endpoints",
            status: "skipped",
            recordsWritten: 0,
            warnings: ["sync lock held by another worker"],
            errorMessage: null,
          },
        ];
      }
    }

    const models = await loadMappedModels();
    const summaries: SyncRunSummary[] = [];

    const runIfDue = async (
      source: ExternalSourceId,
      jobType: ExternalJobType,
      fn: () => Promise<SyncRunSummary>
    ) => {
      if (!sources.has(source)) return;
      if (!opts.force && !opts.dryRun) {
        const due = await isJobDue(source, jobType, now);
        if (!due) return;
      }
      summaries.push(await fn());
    };

    await runIfDue("openrouter", "catalog", () =>
      syncOpenRouterCatalog(models, now, opts)
    );
    await runIfDue("openrouter", "endpoints", () =>
      syncOpenRouterEndpoints(models, now, opts)
    );
    await runIfDue("litellm", "pricing", () =>
      syncLiteLlmPricing(models, now, opts)
    );
    await runIfDue("llmstatus", "vendor_current", () =>
      syncLlmStatusCurrent(models, now, opts)
    );
    await runIfDue("llmstatus", "vendor_daily", () =>
      syncLlmStatusDaily(models, now, opts)
    );

    return summaries;
  } finally {
    if (lockAcquired) {
      await lockConn
        .query(`SELECT RELEASE_LOCK('officialbench_external_sync')`)
        .catch(() => {});
    }
    lockConn.release();
  }
}
