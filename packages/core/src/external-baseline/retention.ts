import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type {
  OfficialDatum,
  OfficialModelMetricKey,
  OfficialModelSummary,
  OfficialVendorData,
  OfficialVendorMetricKey,
  Snapshot,
} from "@ob/contracts/public";
import { connExec, connRows, getPool, toMysqlUtc, withTransaction } from "../db";

export const RETENTION_DAYS = 90;
export const RETENTION_MS = RETENTION_DAYS * 86_400_000;

export const PURGE_BATCH_LIMIT = 5000;
export const PURGE_MAX_BATCHES_PER_TICK = 10;

// Per-row / per-snapshot JSON byte budgets from guanzhi-impl.md §4.2.1
export const VENDOR_CURRENT_ROW_BUDGET_BYTES = 524_288;
export const SYNC_RUN_DIAGNOSTICS_BUDGET_BYTES = 1024;
export const OFFICIAL_MODELS_SNAPSHOT_BUDGET_BYTES = 2_097_152;
export const MAX_INCIDENT_ID_UTF8_BYTES = 128;

// Staleness thresholds from guanzhi-impl.md §5.4
export const OPENROUTER_PERF_STALE_MS = 2 * 3_600_000;
export const PRICING_STALE_MS = 48 * 3_600_000;
export const LLMSTATUS_CURRENT_STALE_MS = 15 * 60_000;
export const LLMSTATUS_DAILY_STALE_MS = 48 * 3_600_000;

/**
 * Checks whether an ISO timestamp is strictly inside the rolling 90-day window
 * relative to `refMs`: `ts > refMs - 90d` (and `<= upperMs` if supplied).
 * Timestamps at or older than exactly 90 days (`ts <= refMs - 90d`) are expired.
 */
export function isWithinRetentionWindow(
  iso: string | null | undefined,
  refMs: number,
  upperMs?: number
): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  if (t <= refMs - RETENTION_MS) return false;
  if (upperMs !== undefined && t > upperMs) return false;
  return true;
}

export function utf8Truncate(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  let end = Math.min(text.length, maxBytes);
  while (end > 0 && Buffer.byteLength(text.slice(0, end), "utf8") > maxBytes) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * Caps combined warnings JSON + error_message UTF-8 byte length to <= budgetBytes (1024 B).
 */
export function capSyncDiagnostics(
  warnings: string[],
  errorMessage: string | null,
  budgetBytes = SYNC_RUN_DIAGNOSTICS_BUDGET_BYTES
): { warningsJson: string | null; errorText: string | null } {
  const errBudget = errorMessage ? Math.min(384, Math.floor(budgetBytes / 2)) : 0;
  const errorText = errorMessage
    ? utf8Truncate(errorMessage.replace(/\s+/g, " ").trim(), errBudget)
    : null;
  const errBytes = errorText ? Buffer.byteLength(errorText, "utf8") : 0;
  const warnBudget = Math.max(0, budgetBytes - errBytes);

  if (warnings.length === 0 || warnBudget < 4) {
    return { warningsJson: null, errorText };
  }

  const kept: string[] = [];
  for (const w of warnings) {
    const clean = utf8Truncate(w.replace(/\s+/g, " ").trim(), 160);
    const candidate = [...kept, clean];
    if (Buffer.byteLength(JSON.stringify(candidate), "utf8") > warnBudget) {
      const rem = warnings.length - kept.length;
      const summary = `+${rem} more`;
      while (
        kept.length > 0 &&
        Buffer.byteLength(JSON.stringify([...kept, summary]), "utf8") > warnBudget
      ) {
        kept.pop();
      }
      if (Buffer.byteLength(JSON.stringify([...kept, summary]), "utf8") <= warnBudget) {
        kept.push(summary);
      }
      break;
    }
    kept.push(clean);
  }

  return {
    warningsJson: kept.length > 0 ? JSON.stringify(kept) : null,
    errorText,
  };
}

function datumMaxStaleMs(d: OfficialDatum): number {
  if (d.sourceId === "openrouter" && d.measurementKind === "platform_endpoint") {
    return OPENROUTER_PERF_STALE_MS;
  }
  if (d.measurementKind === "catalog") {
    return PRICING_STALE_MS;
  }
  if (d.measurementKind === "vendor_daily") {
    return LLMSTATUS_DAILY_STALE_MS;
  }
  return LLMSTATUS_CURRENT_STALE_MS;
}

function effectiveDatumTime(
  d: OfficialDatum,
  dailyWindowEnd?: string | null
): string {
  if (d.measurementKind === "vendor_daily" && dailyWindowEnd) {
    return dailyWindowEnd;
  }
  return d.sourceAt ?? d.collectedAt;
}

function isOlderThanMs(iso: string | null | undefined, nowMs: number, maxAgeMs: number): boolean {
  if (!iso) return true;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return true;
  return nowMs - t > maxAgeMs;
}

/**
 * Enforces the §4.2.1 90-day read window (and live staleness recomputation against `now`)
 * on any published snapshot (both head and archived IDs) without mutating stored payload bytes.
 */
export function applyOfficialReadWindow(
  snapshot: Snapshot,
  now: Date = new Date()
): Snapshot {
  const nowMs = now.getTime();
  const nextOfficial: OfficialModelSummary[] = (snapshot.officialModels ?? []).map(
    (item) => {
      const nextMetrics: Partial<Record<OfficialModelMetricKey, OfficialDatum>> = {};
      const timestamps: string[] = [];

      for (const [k, datum] of Object.entries(item.metrics) as Array<
        [OfficialModelMetricKey, OfficialDatum | undefined]
      >) {
        if (!datum) continue;
        const refIso = effectiveDatumTime(datum);
        if (!isWithinRetentionWindow(refIso, nowMs)) continue;
        const stale = datum.stale || isOlderThanMs(refIso, nowMs, datumMaxStaleMs(datum));
        nextMetrics[k] = stale === datum.stale ? datum : { ...datum, stale };
        timestamps.push(datum.collectedAt);
      }

      let nextVendor: OfficialVendorData | null = null;
      if (item.vendorData) {
        const vd = item.vendorData;
        const nextVMetrics: Partial<Record<OfficialVendorMetricKey, OfficialDatum>> = {};

        // 1. Current status + probe latency
        const curRefIso = vd.current ? (vd.current.sourceAt ?? vd.current.collectedAt) : null;
        const curValid = curRefIso ? isWithinRetentionWindow(curRefIso, nowMs) : false;
        const nextCurrent =
          curValid && vd.current
            ? {
                ...vd.current,
                stale:
                  vd.current.stale ||
                  isOlderThanMs(curRefIso, nowMs, LLMSTATUS_CURRENT_STALE_MS),
              }
            : null;
        const nextStatus = curValid ? vd.vendorStatus : null;

        if (curValid && vd.metrics.vendorProbeLatencyMs) {
          const d = vd.metrics.vendorProbeLatencyMs;
          const refIso = effectiveDatumTime(d);
          if (isWithinRetentionWindow(refIso, nowMs)) {
            const stale =
              d.stale || isOlderThanMs(refIso, nowMs, LLMSTATUS_CURRENT_STALE_MS);
            nextVMetrics.vendorProbeLatencyMs = { ...d, stale };
            timestamps.push(d.collectedAt);
          }
        }

        // 2. Daily summary (7d/30d/90d) checked by windowEnd
        const dailyWinEnd = vd.dailyCoverage?.["7d"]?.windowEnd ?? null;
        const dailyValid = dailyWinEnd
          ? isWithinRetentionWindow(dailyWinEnd, nowMs)
          : false;
        const nextDailyCoverage = dailyValid ? vd.dailyCoverage : null;
        if (dailyValid) {
          for (const mKey of ["uptime7dPct", "uptime30dPct", "uptime90dPct"] as const) {
            const d = vd.metrics[mKey];
            if (!d) continue;
            const refIso = effectiveDatumTime(d, dailyWinEnd);
            if (!isWithinRetentionWindow(refIso, nowMs)) continue;
            const stale =
              d.stale || isOlderThanMs(refIso, nowMs, LLMSTATUS_DAILY_STALE_MS);
            nextVMetrics[mKey] = { ...d, stale };
            timestamps.push(d.collectedAt);
          }
        }

        // 3. Incident coverage & 30d count & 90d incident list
        const incCovRefIso = vd.incidentCoverage
          ? (vd.incidentCoverage.sourceAt ?? vd.incidentCoverage.collectedAt)
          : null;
        const incCovValid = incCovRefIso
          ? isWithinRetentionWindow(incCovRefIso, nowMs)
          : false;
        const nextIncCov =
          incCovValid && vd.incidentCoverage
            ? {
                ...vd.incidentCoverage,
                stale:
                  vd.incidentCoverage.stale ||
                  isOlderThanMs(incCovRefIso, nowMs, LLMSTATUS_CURRENT_STALE_MS),
              }
            : null;

        if (incCovValid && vd.metrics.incidents30dCount) {
          const d = vd.metrics.incidents30dCount;
          const refIso = effectiveDatumTime(d);
          if (isWithinRetentionWindow(refIso, nowMs)) {
            const stale =
              d.stale || isOlderThanMs(refIso, nowMs, LLMSTATUS_CURRENT_STALE_MS);
            nextVMetrics.incidents30dCount = { ...d, stale };
            timestamps.push(d.collectedAt);
          }
        }

        const nextIncidents =
          incCovValid && Array.isArray(vd.incidents)
            ? vd.incidents.filter((inc) =>
                isWithinRetentionWindow(inc.startedAt, nowMs)
              )
            : null;

        const hasAnyVendorInfo =
          nextStatus !== null ||
          nextCurrent !== null ||
          nextDailyCoverage !== null ||
          nextIncCov !== null ||
          Object.keys(nextVMetrics).length > 0;

        if (hasAnyVendorInfo) {
          nextVendor = {
            ...vd,
            vendorStatus: nextStatus,
            metrics: nextVMetrics,
            current: nextCurrent,
            dailyCoverage: nextDailyCoverage,
            incidents: nextIncidents,
            incidents30dComplete: incCovValid ? vd.incidents30dComplete : false,
            incidentCoverage: nextIncCov,
          };
        }
      }

      const modelList = Object.values(nextMetrics).filter(Boolean) as OfficialDatum[];
      const vendorList = nextVendor
        ? (Object.values(nextVendor.metrics).filter(Boolean) as OfficialDatum[])
        : [];
      const allDatums = [...modelList, ...vendorList];

      let availability: OfficialModelSummary["availability"];
      if (allDatums.length === 0 && !nextVendor?.vendorStatus) {
        availability = "unavailable";
      } else if (allDatums.length > 0 && allDatums.every((d) => d.stale)) {
        availability = "stale";
      } else if (modelList.length === 0) {
        availability = "partial";
      } else {
        availability = allDatums.some((d) => d.stale) ? "partial" : "available";
      }

      const updatedAt =
        timestamps.length > 0 ? timestamps.sort().pop()! : null;

      return {
        modelId: item.modelId,
        updatedAt,
        availability,
        metrics: nextMetrics,
        vendorData: nextVendor,
        ...(item.profile ? { profile: item.profile } : {}),
      };
    }
  );

  return {
    ...snapshot,
    officialModels: nextOfficial,
  };
}

export interface RetentionPurgeSummary {
  skipped: boolean;
  reason?: string;
  cutoffIso: string;
  externalSnapshotsDeleted: number;
  externalPricingDeleted: number;
  externalSyncRunsDeleted: number;
  publicSnapshotsDeleted: number;
  batchesRun: number;
  hasMore: boolean;
}

export interface RunRetentionPurgeOptions {
  now?: Date;
  batchSize?: number;
  maxBatches?: number;
}

async function deleteTableBatchByIds(
  conn: PoolConnection,
  table: "external_official_snapshots" | "external_official_pricing" | "external_sync_runs",
  timeCol: "collected_at" | "checked_at" | "last_attempt_at",
  cutoffMysql: string,
  batchSize: number
): Promise<number> {
  const rows = await connRows<RowDataPacket & { id: number | string }>(
    conn,
    `SELECT id FROM ${table}
     WHERE ${timeCol} <= ?
     ORDER BY ${timeCol} ASC, id ASC
     LIMIT ?`,
    [cutoffMysql, batchSize]
  );
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");
  const res: ResultSetHeader = await connExec(
    conn,
    `DELETE FROM ${table} WHERE id IN (${placeholders})`,
    ids
  );
  return res.affectedRows;
}

/**
 * Deletes one batch of expired non-head public snapshots.
 * Always locks regional snapshot heads FIRST in the exact same lock order
 * as publishSnapshot() so concurrent publishing can never lose its active head.
 */
async function deletePublicSnapshotsBatch(
  cutoffMysql: string,
  batchSize: number
): Promise<number> {
  return withTransaction(async (conn) => {
    await connRows(conn, `SELECT region FROM snapshot_head ORDER BY region FOR UPDATE`);

    const previewRows = await connRows<RowDataPacket & { id: string }>(
      conn,
      `SELECT id FROM snapshots
       WHERE state = 'preview'
         AND cutoff_at <= ?
         AND NOT EXISTS (SELECT 1 FROM snapshot_head h WHERE h.snapshot_id = snapshots.id)
       ORDER BY cutoff_at ASC, id ASC
       LIMIT ?`,
      [cutoffMysql, batchSize]
    );

    const remaining = batchSize - previewRows.length;
    let publishedRows: Array<RowDataPacket & { id: string }> = [];
    if (remaining > 0) {
      publishedRows = await connRows<RowDataPacket & { id: string }>(
        conn,
        `SELECT id FROM snapshots
         WHERE state = 'published'
           AND published_at IS NOT NULL
           AND published_at <= ?
           AND NOT EXISTS (SELECT 1 FROM snapshot_head h WHERE h.snapshot_id = snapshots.id)
         ORDER BY published_at ASC, id ASC
         LIMIT ?`,
        [cutoffMysql, remaining]
      );
    }

    const ids = [...previewRows, ...publishedRows].map((r) => r.id);
    if (ids.length === 0) return 0;

    const placeholders = ids.map(() => "?").join(",");
    const res = await connExec(
      conn,
      `DELETE FROM snapshots
       WHERE id IN (${placeholders})
         AND NOT EXISTS (SELECT 1 FROM snapshot_head h WHERE h.snapshot_id = snapshots.id)
         AND (
           (state = 'preview' AND cutoff_at <= ?)
           OR (state = 'published' AND published_at IS NOT NULL AND published_at <= ?)
         )`,
      [...ids, cutoffMysql, cutoffMysql]
    );
    return res.affectedRows;
  });
}

/**
 * Batch-purges rows >= 90 days old across all 3 external tables AND non-head public snapshots.
 * Protected by a MySQL advisory lock, capped at `batchSize` (<= 5000) per short transaction
 * and `maxBatches` (<= 10) per tick. Returns `hasMore=true` if backlog remains.
 */
export async function runRetentionPurge(
  opts: RunRetentionPurgeOptions = {}
): Promise<RetentionPurgeSummary> {
  const now = opts.now ?? new Date();
  const batchSize = Math.max(
    1,
    Math.min(PURGE_BATCH_LIMIT, Math.trunc(opts.batchSize ?? PURGE_BATCH_LIMIT))
  );
  const maxBatches = Math.max(
    1,
    Math.min(
      PURGE_MAX_BATCHES_PER_TICK,
      Math.trunc(opts.maxBatches ?? PURGE_MAX_BATCHES_PER_TICK)
    )
  );
  const expireBefore = new Date(now.getTime() - RETENTION_MS);
  const cutoffIso = expireBefore.toISOString();
  const cutoffMysql = toMysqlUtc(expireBefore);

  const lockConn = await getPool().getConnection();
  let lockAcquired = false;
  try {
    const [lockRows] = await lockConn.query<
      (RowDataPacket & { locked: number | null })[]
    >(`SELECT GET_LOCK('officialbench_retention_purge', 0) AS locked`);
    lockAcquired = Number(lockRows[0]?.locked) === 1;
    if (!lockAcquired) {
      return {
        skipped: true,
        reason: "purge lock held by another worker",
        cutoffIso,
        externalSnapshotsDeleted: 0,
        externalPricingDeleted: 0,
        externalSyncRunsDeleted: 0,
        publicSnapshotsDeleted: 0,
        batchesRun: 0,
        hasMore: false,
      };
    }

    let batchesRun = 0;
    let hasMore = false;
    let externalSnapshotsDeleted = 0;
    let externalPricingDeleted = 0;
    let externalSyncRunsDeleted = 0;
    let publicSnapshotsDeleted = 0;

    const drainExt = async (
      table: "external_official_snapshots" | "external_official_pricing" | "external_sync_runs",
      timeCol: "collected_at" | "checked_at" | "last_attempt_at"
    ): Promise<number> => {
      let total = 0;
      while (batchesRun < maxBatches) {
        const deleted = await withTransaction((conn) =>
          deleteTableBatchByIds(conn, table, timeCol, cutoffMysql, batchSize)
        );
        if (deleted === 0) break;
        total += deleted;
        batchesRun += 1;
        if (deleted < batchSize) break;
      }
      if (batchesRun >= maxBatches) {
        const [rem] = await lockConn.query<RowDataPacket[]>(
          `SELECT 1 FROM ${table} WHERE ${timeCol} <= ? LIMIT 1`,
          [cutoffMysql]
        );
        if (rem.length > 0) hasMore = true;
      }
      return total;
    };

    externalSnapshotsDeleted = await drainExt("external_official_snapshots", "collected_at");
    externalPricingDeleted = await drainExt("external_official_pricing", "checked_at");
    externalSyncRunsDeleted = await drainExt("external_sync_runs", "last_attempt_at");

    while (batchesRun < maxBatches) {
      const deleted = await deletePublicSnapshotsBatch(cutoffMysql, batchSize);
      if (deleted === 0) break;
      publicSnapshotsDeleted += deleted;
      batchesRun += 1;
      if (deleted < batchSize) break;
    }

    if (batchesRun >= maxBatches && !hasMore) {
      const [rem] = await lockConn.query<RowDataPacket[]>(
        `SELECT s.id
         FROM snapshots s
         LEFT JOIN snapshot_head h ON h.region = s.region AND h.snapshot_id = s.id
         WHERE h.snapshot_id IS NULL
           AND (
             (s.state = 'preview' AND s.cutoff_at <= ?)
             OR (s.state = 'published' AND s.published_at IS NOT NULL AND s.published_at <= ?)
           )
         LIMIT 1`,
        [cutoffMysql, cutoffMysql]
      );
      if (rem.length > 0) hasMore = true;
    }

    return {
      skipped: false,
      cutoffIso,
      externalSnapshotsDeleted,
      externalPricingDeleted,
      externalSyncRunsDeleted,
      publicSnapshotsDeleted,
      batchesRun,
      hasMore,
    };
  } finally {
    if (lockAcquired) {
      await lockConn
        .query(`SELECT RELEASE_LOCK('officialbench_retention_purge')`)
        .catch(() => {});
    }
    lockConn.release();
  }
}
