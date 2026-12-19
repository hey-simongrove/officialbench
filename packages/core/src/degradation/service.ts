import type { RowDataPacket } from "mysql2/promise";
import { execSql, fromMysqlUtc, parseJsonCol, queryRows, toMysqlUtc } from "../db";
import {
  BENCHGECKO_ATTRIBUTION,
  getDegradationConfig,
  matchesUtcCron,
  type BenchGeckoAttribution,
} from "./config";
import {
  computeBatchHash,
  evaluateDriftDrop,
  extractNewFindingEvents,
  isDuplicateBatch,
  isVendorOutage,
  normalizeModelSlug,
  normalizeVendorKey,
  type DegradationEventType,
  type DetectedEvent,
  type EnabledModelTarget,
} from "./detector";
import {
  fetchBenchGeckoDrift,
  fetchBenchGeckoFindings,
  fetchBenchGeckoModels,
  fetchVendorStatuspage,
  type StatusVendor,
  type VendorStatusResult,
} from "./fetchers";

export interface ModelDegradationOverviewItem {
  modelId: string;
  displayName: string;
  vendor: string;
  vendorKey: StatusVendor | null;
  driftScore: number | null;
  baselineScore: number | null;
  deltaPoints: number | null;
  deltaPct: number | null;
  benchAvgScore: number | null;
  benchRank: number | null;
  driftStatus: string;
  flippedAnswers: number | null;
  refusals: number | null;
  runDate: string | null;
  asOf: string | null;
  healthStatus:
    | "healthy"
    | "suspected_degradation"
    | "serving_outage"
    | "untracked";
  vendorStatus: VendorStatusResult | null;
  historyCount: number;
}

export interface ModelDriftHistoryPoint {
  runDate: string;
  asOf: string;
  driftScore: number | null;
  benchAvgScore: number | null;
  driftStatus: string;
  flippedAnswers: number | null;
  refusals: number | null;
  collectedAt: string;
}

export interface DegradationEventItem {
  id: number;
  eventKey: string;
  eventType: DegradationEventType;
  modelId: string | null;
  displayName: string | null;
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
  detectedAt: string;
}

export interface DegradationSyncSummary {
  enabledModels: number;
  snapshotsWritten: number;
  snapshotsSkippedDuplicate: number;
  eventsCreated: number;
  vendorsChecked: number;
  asOf: string | null;
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function formatDateOnly(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export async function loadEnabledModelsForDegradation(): Promise<EnabledModelTarget[]> {
  const rows = await queryRows<
    RowDataPacket & { id: string; vendor: string; display_name: string }
  >(
    `SELECT id, vendor, display_name
     FROM models
     WHERE probe_enabled = 1
     ORDER BY id ASC`
  );
  return rows.map((r) => ({
    id: r.id,
    vendor: r.vendor,
    displayName: r.display_name,
    slug: normalizeModelSlug(r.id),
    vendorKey: normalizeVendorKey(r.vendor),
  }));
}

async function upsertVendorStatus(
  status: VendorStatusResult,
  checkedAt: Date
): Promise<void> {
  const updatedDate = status.updatedAt ? new Date(status.updatedAt) : null;
  const updatedSql =
    updatedDate && !Number.isNaN(updatedDate.getTime())
      ? toMysqlUtc(updatedDate)
      : null;

  await execSql(
    `INSERT INTO vendor_statuspage_snapshots
      (vendor, indicator, unresolved_count, summary, updated_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       indicator = VALUES(indicator),
       unresolved_count = VALUES(unresolved_count),
       summary = VALUES(summary),
       updated_at = VALUES(updated_at),
       checked_at = VALUES(checked_at)`,
    [
      status.vendor,
      status.indicator,
      status.unresolvedCount,
      status.summary.slice(0, 255),
      updatedSql,
      toMysqlUtc(checkedAt),
    ]
  );
}

export async function syncOfficialStatuspages(
  now: Date = new Date()
): Promise<Map<StatusVendor, VendorStatusResult>> {
  const enabled = await loadEnabledModelsForDegradation();
  const vendors = Array.from(
    new Set(
      enabled
        .map((m) => m.vendorKey)
        .filter((v): v is StatusVendor => v !== null)
    )
  );
  const results = new Map<StatusVendor, VendorStatusResult>();

  for (const vendor of vendors) {
    try {
      const status = await fetchVendorStatuspage(vendor);
      await upsertVendorStatus(status, status.collectedAt ?? now);
      results.set(vendor, status);
    } catch (err) {
      console.error(
        `[degradation:statuspage] failed for ${vendor}:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  return results;
}

async function loadCachedVendorStatuses(forAttribution = false): Promise<
  Map<StatusVendor, VendorStatusResult>
> {
  const rows = await queryRows<
    RowDataPacket & {
      vendor: StatusVendor;
      indicator: string;
      unresolved_count: number;
      summary: string;
      updated_at: Date | string | null;
    }
  >(
    `SELECT vendor, indicator, unresolved_count, summary, updated_at
     FROM vendor_statuspage_snapshots
     ${forAttribution ? "WHERE checked_at >= UTC_TIMESTAMP() - INTERVAL 2 HOUR" : ""}`
  );
  const map = new Map<StatusVendor, VendorStatusResult>();
  for (const r of rows) {
    map.set(r.vendor, {
      vendor: r.vendor,
      indicator: r.indicator,
      unresolvedCount: Number(r.unresolved_count) || 0,
      summary: r.summary,
      updatedAt: r.updated_at ? fromMysqlUtc(r.updated_at) : null,
    });
  }
  return map;
}

async function insertDegradationEvent(
  event: DetectedEvent,
  detectedAt: Date
): Promise<boolean> {
  const res = await execSql(
    `INSERT IGNORE INTO model_degradation_events
      (event_key, event_type, model_id, vendor, title, summary, source_url,
       drift_score, baseline_score, drop_points, drop_pct,
       statuspage_indicator, statuspage_summary, detected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      event.eventKey,
      event.eventType,
      event.modelId,
      event.vendor,
      event.title,
      event.summary,
      event.sourceUrl,
      event.driftScore,
      event.baselineScore,
      event.dropPoints,
      event.dropPct,
      event.statuspageIndicator,
      event.statuspageSummary,
      toMysqlUtc(detectedAt),
    ]
  );
  return res.affectedRows > 0;
}

interface LocalConsensusBatch {
  score: number;
  passed: number;
  total: number;
  runDate: string;
}

function evalDeterministicTask(
  scenario: string,
  steps: Array<{
    step: number;
    state: string;
    outcome: string | null;
    checks: Record<string, unknown>;
  }>
): boolean | null {
  const s1 = steps.find((s) => s.step === 1);
  const s2 = steps.find((s) => s.step === 2);
  switch (scenario) {
    case "code":
      return s1?.outcome === "ok" ? s1.checks.unitTestsPassed === true : null;
    case "reasoning":
      return s1?.outcome === "ok" ? s1.checks.exactMatch === true : null;
    case "instructions": {
      if (s1?.outcome !== "ok") return null;
      const c = s1.checks;
      return (
        c.lineCountOk === true &&
        c.prefixOk === true &&
        c.noForbiddenOk === true &&
        c.endingOk === true &&
        (c.lowerLineOk === undefined || c.lowerLineOk === true) &&
        (c.jsonLineOk === undefined || c.jsonLineOk === true)
      );
    }
    case "structured":
      return s1?.outcome === "ok" ? s1.checks.schemaValid === true : null;
    case "tools": {
      if (s1?.outcome !== "ok") return null;
      if (s2?.state === "skipped") return false;
      if (s2?.outcome !== "ok") return null;
      return s2.checks.toolBackfillPassed === true;
    }
    case "thinking": {
      const okSteps = steps.filter(
        (s) => s.state === "finished" && s.outcome === "ok"
      );
      if (okSteps.length === 0) return null;
      return okSteps.every((s) => s.checks.answerCorrect === true);
    }
    default:
      return null;
  }
}

/**
 * Fallback consensus drift score from OfficialBench's own multi-station deterministic probes
 * for enabled models that BenchGecko's weekly model-drift-index does not cover yet.
 */
async function loadLocalConsensusByModel(
  modelIds: string[]
): Promise<Map<string, LocalConsensusBatch>> {
  const out = new Map<string, LocalConsensusBatch>();
  if (modelIds.length === 0) return out;

  const placeholders = modelIds.map(() => "?").join(",");
  const rows = await queryRows<
    RowDataPacket & {
      task_id: string;
      model_id: string;
      scenario: string;
      run_date: Date | string;
      step: number;
      state: string;
      outcome: string | null;
      checks: unknown;
    }
  >(
    `SELECT t.id AS task_id, t.model_id, t.scenario, DATE(t.due_at) AS run_date,
            r.step, r.state, r.outcome, r.checks
     FROM probe_runs r
     JOIN probe_tasks t ON t.id = r.task_id
     WHERE t.model_id IN (${placeholders})
       AND t.scenario IN ('code','reasoning','instructions','structured','tools','thinking')
       AND r.state IN ('finished','skipped')
       AND (r.outcome IS NULL OR r.outcome <> 'invalid_probe')
       AND t.due_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)
     ORDER BY t.model_id ASC, run_date DESC, t.id ASC, r.step ASC`,
    modelIds
  );

  const byTask = new Map<
    string,
    {
      modelId: string;
      runDate: string;
      scenario: string;
      steps: Array<{
        step: number;
        state: string;
        outcome: string | null;
        checks: Record<string, unknown>;
      }>;
    }
  >();

  for (const r of rows) {
    const runDate = formatDateOnly(r.run_date);
    if (!runDate) continue;
    const entry = byTask.get(r.task_id) ?? {
      modelId: r.model_id,
      runDate,
      scenario: r.scenario,
      steps: [],
    };
    entry.steps.push({
      step: Number(r.step),
      state: r.state,
      outcome: r.outcome,
      checks: parseJsonCol<Record<string, unknown>>(r.checks, {}),
    });
    byTask.set(r.task_id, entry);
  }

  // Group evaluated tasks by model -> date, then pick the latest valid date per model
  const byModelDate = new Map<
    string,
    Map<string, { passed: number; total: number }>
  >();
  for (const task of byTask.values()) {
    const verdict = evalDeterministicTask(task.scenario, task.steps);
    if (verdict === null) continue;
    let dateMap = byModelDate.get(task.modelId);
    if (!dateMap) {
      dateMap = new Map();
      byModelDate.set(task.modelId, dateMap);
    }
    const cur = dateMap.get(task.runDate) ?? { passed: 0, total: 0 };
    cur.total++;
    if (verdict) cur.passed++;
    dateMap.set(task.runDate, cur);
  }

  for (const [modelId, dateMap] of byModelDate.entries()) {
    const latestDate = Array.from(dateMap.keys()).sort().pop();
    if (!latestDate) continue;
    const stat = dateMap.get(latestDate);
    if (!stat || stat.total === 0) continue;
    out.set(modelId, {
      score: Math.round((stat.passed / stat.total) * 1000) / 10,
      passed: stat.passed,
      total: stat.total,
      runDate: latestDate,
    });
  }

  return out;
}

export async function syncBenchGeckoDegradation(
  now: Date = new Date()
): Promise<DegradationSyncSummary> {
  const cfg = getDegradationConfig();
  const enabled = await loadEnabledModelsForDegradation();
  if (enabled.length === 0) {
    return {
      enabledModels: 0,
      snapshotsWritten: 0,
      snapshotsSkippedDuplicate: 0,
      eventsCreated: 0,
      vendorsChecked: 0,
      asOf: null,
    };
  }

  const enabledBySlug = new Map(enabled.map((m) => [m.slug, m]));
  const [driftRes, findingsRes, modelsRes, localConsensus] = await Promise.all([
    fetchBenchGeckoDrift(cfg.benchGeckoBaseUrl),
    fetchBenchGeckoFindings(cfg.benchGeckoBaseUrl),
    fetchBenchGeckoModels(cfg.benchGeckoBaseUrl),
    loadLocalConsensusByModel(enabled.map((m) => m.id)),
  ]);

  const driftBySlug = new Map(
    driftRes.results.map((r) => [normalizeModelSlug(r.model_slug), r])
  );
  const baselineBySlug = new Map(
    modelsRes.data.map((m) => [normalizeModelSlug(m.slug), m])
  );

  let snapshotsWritten = 0;
  let snapshotsSkippedDuplicate = 0;
  let eventsCreated = 0;
  const freshStatusCache = new Map<StatusVendor, VendorStatusResult>();

  for (const target of enabled) {
    const drift = driftBySlug.get(target.slug) ?? null;
    const baseModel = baselineBySlug.get(target.slug) ?? null;
    const consensus = !drift ? (localConsensus.get(target.id) ?? null) : null;
    if (!drift && !baseModel && !consensus) continue;

    const batchInput = {
      modelId: target.id,
      driftScore: drift?.exact_answers_pct ?? consensus?.score ?? null,
      benchAvgScore: baseModel?.avg_score ?? null,
      benchRank: baseModel?.rank ?? null,
      driftStatus: drift?.status ?? (consensus ? "consensus" : "untracked"),
      flippedAnswers: drift?.flipped_answers ?? null,
      refusals: drift?.refusals ?? null,
      runDate: drift?.run_date || consensus?.runDate || modelsRes.as_of,
      asOf: drift ? driftRes.as_of : modelsRes.as_of,
    };
    const contentHash = computeBatchHash(batchInput);

    const existingRows = await queryRows<
      RowDataPacket & { content_hash: string }
    >(
      `SELECT content_hash FROM model_drift_snapshots
       WHERE model_id = ? AND content_hash = ?
       LIMIT 1`,
      [target.id, contentHash]
    );
    const existingSet = new Set(existingRows.map((r) => r.content_hash));
    if (isDuplicateBatch(existingSet, contentHash)) {
      snapshotsSkippedDuplicate++;
      continue;
    }

    // Load up to 4 prior non-null drift scores BEFORE inserting the new snapshot
    const priorRows = await queryRows<RowDataPacket & { drift_score: number }>(
      `SELECT drift_score
       FROM model_drift_snapshots
       WHERE model_id = ? AND drift_score IS NOT NULL
       ORDER BY run_date DESC, id DESC
       LIMIT 4`,
      [target.id]
    );
    const recentScores = priorRows
      .map((r) => toNum(r.drift_score))
      .filter((v): v is number => v !== null);

    await execSql(
      `INSERT INTO model_drift_snapshots
        (model_id, drift_score, bench_avg_score, bench_rank, drift_status,
         flipped_answers, refusals, run_date, as_of, content_hash, collected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        batchInput.modelId,
        batchInput.driftScore,
        batchInput.benchAvgScore,
        batchInput.benchRank,
        batchInput.driftStatus,
        batchInput.flippedAnswers,
        batchInput.refusals,
        batchInput.runDate,
        batchInput.asOf,
        contentHash,
        toMysqlUtc(now),
      ]
    );
    snapshotsWritten++;
    if (batchInput.driftScore !== null) {
      await execSql(
        `DELETE FROM model_drift_snapshots
         WHERE model_id = ? AND drift_status = 'untracked' AND drift_score IS NULL`,
        [target.id]
      );
    }

    // Real-time Statuspage cross-attribution only when a drop is detected
    if (batchInput.driftScore !== null && recentScores.length > 0) {
      const prelim = evaluateDriftDrop({
        modelId: target.id,
        modelName: target.displayName,
        vendor: target.vendor,
        driftScore: batchInput.driftScore,
        recentScores,
        thresholdPoints: cfg.driftDropThreshold,
        thresholdPct: cfg.driftDropPctThreshold,
        statuspage: null,
        runDate: batchInput.runDate,
        sourceUrl: drift?.model_url ?? "https://benchgecko.ai/gecko-tests/model-drift-index",
      });

      if (prelim) {
        let vendorStatus: VendorStatusResult | null = null;
        if (target.vendorKey) {
          if (freshStatusCache.has(target.vendorKey)) {
            vendorStatus = freshStatusCache.get(target.vendorKey) ?? null;
          } else {
            try {
              vendorStatus = await fetchVendorStatuspage(target.vendorKey);
              await upsertVendorStatus(vendorStatus, vendorStatus.collectedAt ?? now);
              freshStatusCache.set(target.vendorKey, vendorStatus);
            } catch (err) {
              console.error(
                `[degradation:attribution] live statuspage check failed for ${target.vendorKey}:`,
                err instanceof Error ? err.message : err
              );
              const cached = await loadCachedVendorStatuses(true);
              vendorStatus = cached.get(target.vendorKey) ?? null;
            }
          }
        }

        const attributed = evaluateDriftDrop({
          modelId: target.id,
          modelName: target.displayName,
          vendor: target.vendor,
          driftScore: batchInput.driftScore,
          recentScores,
          thresholdPoints: cfg.driftDropThreshold,
          thresholdPct: cfg.driftDropPctThreshold,
          statuspage: vendorStatus,
          runDate: batchInput.runDate,
          sourceUrl: drift?.model_url ?? "https://benchgecko.ai/gecko-tests/model-drift-index",
        });

        if (attributed && (await insertDegradationEvent(attributed, now))) {
          eventsCreated++;
        }
      }
    }
  }

  // Filter and store new Findings for enabled models only
  const existingKeysRows = await queryRows<RowDataPacket & { event_key: string }>(
    `SELECT event_key FROM model_degradation_events WHERE event_type = 'UPSTREAM_FINDING'`
  );
  const existingKeys = new Set(existingKeysRows.map((r) => r.event_key));
  const newFindings = extractNewFindingEvents(
    findingsRes.data,
    enabledBySlug,
    existingKeys
  );
  for (const ev of newFindings) {
    if (await insertDegradationEvent(ev, now)) {
      eventsCreated++;
    }
  }

  return {
    enabledModels: enabled.length,
    snapshotsWritten,
    snapshotsSkippedDuplicate,
    eventsCreated,
    vendorsChecked: freshStatusCache.size,
    asOf: driftRes.as_of,
  };
}

/**
 * Cron-driven scheduler hook called from apps/worker/src/control.ts every minute.
 */
export async function runScheduledDegradationSync(
  now: Date = new Date(),
  force = false,
  previousMinute = Math.floor(now.getTime() / 60000) - 1
): Promise<{ statuspagesChecked: number; benchGecko: DegradationSyncSummary | null }> {
  const cfg = getDegradationConfig();
  let statuspagesChecked = 0;
  let benchGecko: DegradationSyncSummary | null = null;

  const due = (cron: string) => {
    if (force) return true;
    const minute = Math.floor(now.getTime() / 60000);
    for (let i = Math.max(previousMinute + 1, minute - 360); i <= minute; i++) {
      if (matchesUtcCron(cron, new Date(i * 60000))) return true;
    }
    return false;
  };

  if (due(cfg.statuspagePollCron)) {
    const res = await syncOfficialStatuspages(now);
    statuspagesChecked = res.size;
  }

  if (due(cfg.benchGeckoPollCron)) {
    benchGecko = await syncBenchGeckoDegradation(now);
  }

  return { statuspagesChecked, benchGecko };
}

export async function getDegradationModelsOverview(): Promise<{
  attribution: BenchGeckoAttribution;
  vendors: VendorStatusResult[];
  models: ModelDegradationOverviewItem[];
}> {
  const [enabled, vendorMap, allSnaps, recentEvents] = await Promise.all([
    loadEnabledModelsForDegradation(),
    loadCachedVendorStatuses(),
    queryRows<
      RowDataPacket & {
        id: number;
        model_id: string;
        drift_score: number | null;
        bench_avg_score: number | null;
        bench_rank: number | null;
        drift_status: string;
        flipped_answers: number | null;
        refusals: number | null;
        run_date: Date | string;
        as_of: Date | string;
      }
    >(
      `SELECT id, model_id, drift_score, bench_avg_score, bench_rank,
              drift_status, flipped_answers, refusals, run_date, as_of
       FROM model_drift_snapshots
       ORDER BY run_date DESC, id DESC`
    ),
    queryRows<
      RowDataPacket & {
        model_id: string | null;
        event_type: DegradationEventType;
        detected_at: Date | string;
      }
    >(
      `SELECT model_id, event_type, detected_at
       FROM model_degradation_events
       WHERE detected_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY)
       ORDER BY detected_at DESC`
    ),
  ]);

  const snapsByModel = new Map<string, typeof allSnaps>();
  for (const s of allSnaps) {
    const arr = snapsByModel.get(s.model_id) ?? [];
    arr.push(s);
    snapsByModel.set(s.model_id, arr);
  }

  const latestAlertByModel = new Map<string, DegradationEventType>();
  for (const e of recentEvents) {
    if (
      e.model_id &&
      !latestAlertByModel.has(e.model_id) &&
      (e.event_type === "SUSPECTED_DEGRADATION" || e.event_type === "SERVING_OUTAGE")
    ) {
      latestAlertByModel.set(e.model_id, e.event_type);
    }
  }

  const models: ModelDegradationOverviewItem[] = enabled.map((m) => {
    const list = snapsByModel.get(m.id) ?? [];
    const scoredList = list.filter((r) => toNum(r.drift_score) !== null);
    const latestScored = scoredList[0] ?? null;
    const latestAny = list[0] ?? null;
    const latestDrift = toNum(latestScored?.drift_score);
    const priorDrifts = scoredList
      .slice(1)
      .map((r) => toNum(r.drift_score))
      .filter((v): v is number => v !== null)
      .slice(0, 4);

    const baselineScore =
      priorDrifts.length > 0
        ? Math.round(
            (priorDrifts.reduce((a, b) => a + b, 0) / priorDrifts.length) * 100
          ) / 100
        : latestDrift;

    const deltaPoints =
      latestDrift !== null && baselineScore !== null
        ? Math.round((latestDrift - baselineScore) * 100) / 100
        : null;
    const deltaPct =
      latestDrift !== null && baselineScore !== null && baselineScore > 0
        ? Math.round(((latestDrift - baselineScore) / baselineScore) * 10000) / 100
        : null;

    const vendorStatus = m.vendorKey ? vendorMap.get(m.vendorKey) ?? null : null;
    const recentAlert = latestAlertByModel.get(m.id);

    let healthStatus: ModelDegradationOverviewItem["healthStatus"] = "untracked";
    if (isVendorOutage(vendorStatus)) {
      healthStatus = "serving_outage";
    } else if (recentAlert === "SUSPECTED_DEGRADATION") {
      healthStatus = "suspected_degradation";
    } else if (latestDrift !== null) {
      healthStatus = "healthy";
    }

    return {
      modelId: m.id,
      displayName: m.displayName,
      vendor: m.vendor,
      vendorKey: m.vendorKey,
      driftScore: latestDrift,
      baselineScore,
      deltaPoints,
      deltaPct,
      benchAvgScore: toNum(latestAny?.bench_avg_score ?? latestScored?.bench_avg_score),
      benchRank: toNum(latestAny?.bench_rank ?? latestScored?.bench_rank),
      driftStatus: latestScored?.drift_status ?? latestAny?.drift_status ?? "untracked",
      flippedAnswers: toNum(latestScored?.flipped_answers),
      refusals: toNum(latestScored?.refusals),
      runDate: formatDateOnly(latestScored?.run_date ?? latestAny?.run_date),
      asOf: formatDateOnly(latestScored?.as_of ?? latestAny?.as_of),
      healthStatus,
      vendorStatus,
      historyCount: scoredList.length,
    };
  });

  return {
    attribution: BENCHGECKO_ATTRIBUTION,
    vendors: Array.from(vendorMap.values()),
    models,
  };
}

export async function getModelDriftHistory(
  modelId: string,
  limit = 60
): Promise<{
  attribution: BenchGeckoAttribution;
  modelId: string;
  history: ModelDriftHistoryPoint[];
}> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = await queryRows<
    RowDataPacket & {
      run_date: Date | string;
      as_of: Date | string;
      drift_score: number | null;
      bench_avg_score: number | null;
      drift_status: string;
      flipped_answers: number | null;
      refusals: number | null;
      collected_at: Date | string;
    }
  >(
    `SELECT run_date, as_of, drift_score, bench_avg_score, drift_status,
            flipped_answers, refusals, collected_at
     FROM model_drift_snapshots
     WHERE model_id = ?
     ORDER BY run_date ASC, id ASC
     LIMIT ?`,
    [modelId, safeLimit]
  );

  return {
    attribution: BENCHGECKO_ATTRIBUTION,
    modelId,
    history: rows.map((r) => ({
      runDate: formatDateOnly(r.run_date) ?? "",
      asOf: formatDateOnly(r.as_of) ?? "",
      driftScore: toNum(r.drift_score),
      benchAvgScore: toNum(r.bench_avg_score),
      driftStatus: r.drift_status,
      flippedAnswers: toNum(r.flipped_answers),
      refusals: toNum(r.refusals),
      collectedAt: fromMysqlUtc(r.collected_at),
    })),
  };
}

export async function getDegradationEvents(opts?: {
  modelId?: string;
  eventType?: DegradationEventType;
  limit?: number;
}): Promise<{
  attribution: BenchGeckoAttribution;
  events: DegradationEventItem[];
}> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(opts?.limit ?? 50)));
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (opts?.modelId) {
    clauses.push("e.model_id = ?");
    params.push(opts.modelId);
  }
  if (opts?.eventType) {
    clauses.push("e.event_type = ?");
    params.push(opts.eventType);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  params.push(safeLimit);

  const rows = await queryRows<
    RowDataPacket & {
      id: number;
      event_key: string;
      event_type: DegradationEventType;
      model_id: string | null;
      display_name: string | null;
      vendor: string;
      title: string;
      summary: string;
      source_url: string | null;
      drift_score: number | null;
      baseline_score: number | null;
      drop_points: number | null;
      drop_pct: number | null;
      statuspage_indicator: string | null;
      statuspage_summary: string | null;
      detected_at: Date | string;
    }
  >(
    `SELECT e.id, e.event_key, e.event_type, e.model_id, m.display_name,
            e.vendor, e.title, e.summary, e.source_url,
            e.drift_score, e.baseline_score, e.drop_points, e.drop_pct,
            e.statuspage_indicator, e.statuspage_summary, e.detected_at
     FROM model_degradation_events e
     LEFT JOIN models m ON m.id = e.model_id
     ${where}
     ORDER BY e.detected_at DESC, e.id DESC
     LIMIT ?`,
    params
  );

  return {
    attribution: BENCHGECKO_ATTRIBUTION,
    events: rows.map((r) => ({
      id: Number(r.id),
      eventKey: r.event_key,
      eventType: r.event_type,
      modelId: r.model_id,
      displayName: r.display_name,
      vendor: r.vendor,
      title: r.title,
      summary: r.summary,
      sourceUrl: r.source_url,
      driftScore: toNum(r.drift_score),
      baselineScore: toNum(r.baseline_score),
      dropPoints: toNum(r.drop_points),
      dropPct: toNum(r.drop_pct),
      statuspageIndicator: r.statuspage_indicator,
      statuspageSummary: r.statuspage_summary,
      detectedAt: fromMysqlUtc(r.detected_at),
    })),
  };
}
