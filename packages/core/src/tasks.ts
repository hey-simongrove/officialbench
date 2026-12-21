import { GUANGZHOU, type ProbeRegion } from "@ob/contracts/probe-region";
import crypto from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
  ProbeDetail,
  ProbeListItem,
  ProbeTaskState,
  ReviewAdmin,
  ReviewState,
} from "@ob/contracts/op";
import {
  DEFAULT_PROTOCOL_ROUTES,
  type Leg,
  type Outcome,
  type ProtocolKey,
  type Scenario,
  type TaskSource,
  type Trace,
  type Usage,
} from "@ob/contracts/public";
import type {
  LeaseResponse,
  ReportResultRequest,
  RunnerStep,
  RunnerTarget,
  RunState,
  StartTaskRequest,
} from "@ob/contracts/runner";
import {
  buildActiveConfigSnapshot,
  inferDefaultProtocols,
  resolveEffectiveBaseUrl,
  resolveEffectiveRelaySecret,
  type ActiveConfigSnapshot,
} from "./catalog";
import { getSecretStore, type SecretOwner } from "./secrets";
import {
  connExec,
  connRows,
  execSql,
  fromMysqlUtc,
  isMysqlDuplicateError,
  parseJsonCol,
  queryRows,
  toMysqlUtc,
  withTransaction,
} from "./db";
import { ApiError } from "./validation";

export const CURRENT_METHOD_VERSION = "v4-paired-thinking";
export const DEFAULT_LEASE_SECONDS = 120;
export const DEFAULT_MAX_CONCURRENT_PER_STATION = 2;

const VALID_OUTCOMES = new Set<Outcome>([
  "ok",
  "rate_limit",
  "upstream_error",
  "protocol_error",
  "truncated",
  "timeout",
  "network_error",
  "invalid_probe",
]);

export function getScenarioSteps(scenario: Scenario): RunnerStep[] {
  switch (scenario) {
    case "heartbeat":
      return [{ step: 1, variant: "echo" }];
    case "stream":
      return [{ step: 1, variant: "numbered_list" }];
    case "code":
      return [{ step: 1, variant: "unit_test" }];
    case "reasoning":
      return [{ step: 1, variant: "unique_answer" }];
    case "instructions":
      return [{ step: 1, variant: "multi_constraint" }];
    case "native":
      return [
        { step: 1, variant: "native_primary" },
        { step: 2, variant: "native_secondary" },
      ];
    case "tools":
      return [
        { step: 1, variant: "tool_call" },
        { step: 2, variant: "tool_result", dependsOn: 1 },
      ];
    case "structured":
      return [{ step: 1, variant: "strict_schema" }];
    case "cache":
      return [
        { step: 1, variant: "cache_cold" },
        { step: 2, variant: "cache_warm", dependsOn: 1 },
      ];
    case "thinking":
      return [
        { step: 1, variant: "thinking_low" },
        { step: 2, variant: "thinking_high" },
      ];
  }
}

export function toShanghaiParts(date: Date): {
  dateStr: string;
  hourStr: string;
  hour: number;
  weekday: number;
} {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hourRaw = get("hour");
  const hour = Number(hourRaw === "24" ? "00" : hourRaw);
  const hourPad = String(hour).padStart(2, "0");
  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekday = wdMap[get("weekday")] ?? 0;
  const dateStr = `${year}-${month}-${day}`;
  return {
    dateStr,
    hourStr: `${dateStr}T${hourPad}`,
    hour,
    weekday,
  };
}

interface EligibleMappingRow extends RowDataPacket {
  station_id: string;
  station_slug: string;
  model_id: string;
  api_model: string;
  vendor: string;
  protocols: unknown;
  relay_secret_ref: string | null;
  api_keys: unknown;
  config_version: number;
  api_base_urls: unknown;
  api_routes: unknown;
}

function isValidTaskConfig(cfg: unknown): cfg is ActiveConfigSnapshot {
  if (!cfg || typeof cfg !== "object") return false;
  const c = cfg as Record<string, unknown>;
  return c.formatVersion === 2 && Boolean(c.relay && typeof c.relay === "object");
}

async function listEligibleMappings(): Promise<
  Array<{
    station_id: string;
    model_id: string;
    config_version: number;
    active_config: ActiveConfigSnapshot;
  }>
> {
  const rows = await queryRows<EligibleMappingRow>(
    `SELECT
       sm.station_id,
       s.slug AS station_slug,
       sm.model_id,
       m.api_model,
       m.vendor,
       sm.protocols,
       sm.relay_secret_ref,
       s.api_keys,
       sm.config_version,
       s.api_base_urls,
       s.api_routes
     FROM station_models sm
     JOIN stations s ON s.id = sm.station_id
     JOIN models m ON m.id = sm.model_id
     WHERE s.enabled = 1
       AND m.probe_enabled = 1
       AND sm.enabled = 1
       AND (sm.relay_secret_ref IS NOT NULL OR s.api_keys IS NOT NULL)
       AND s.api_base_urls IS NOT NULL`
  );
  const out: Array<{
    station_id: string;
    model_id: string;
    config_version: number;
    active_config: ActiveConfigSnapshot;
  }> = [];
  for (const r of rows) {
    const effectiveUrl = resolveEffectiveBaseUrl({
      modelVendor: r.vendor,
      stationApiBaseUrlsRaw: r.api_base_urls,
    });
    if (!effectiveUrl) continue;

    const effective = resolveEffectiveRelaySecret({
      stationId: r.station_id,
      modelId: r.model_id,
      modelVendor: r.vendor,
      modelSecretRef: r.relay_secret_ref,
      stationApiKeysRaw: r.api_keys,
    });
    if (!effective) continue;

    const parsedProtocols = parseJsonCol<ProtocolKey[]>(r.protocols, []);
    const protocols =
      parsedProtocols.length > 0
        ? parsedProtocols
        : inferDefaultProtocols(r.model_id, r.vendor);
    const configVersion = Number(r.config_version);
    out.push({
      station_id: r.station_id,
      model_id: r.model_id,
      config_version: configVersion,
      active_config: buildActiveConfigSnapshot({
        configVersion,
        stationId: r.station_id,
        stationSlug: r.station_slug,
        modelId: r.model_id,
        apiModel: r.api_model,
        protocols,
        apiBaseUrl: effectiveUrl.baseUrl,
        apiRoutes: r.api_routes,
        verifiedHost: effectiveUrl.host,
        secretRef: effective.secretRef,
      }),
    });
  }
  return out;
}

export interface ScheduleOptions {
  region?: ProbeRegion;
  now?: Date;
  scenarios?: Scenario[];
  includeDaily?: boolean;
}

export async function scheduleDueSlots(
  opts: ScheduleOptions = {}
): Promise<{ createdTasks: number }> {
  const now = opts.now ?? new Date();
  const sh = toShanghaiParts(now);
  const eligible = await listEligibleMappings();
  if (eligible.length === 0) {
    return { createdTasks: 0 };
  }

  const dailyScenarios: Scenario[] = [
    "stream",
    "code",
    "reasoning",
    "instructions",
    "native",
    "tools",
    "structured",
    "cache",
    "thinking",
  ];

  const scenariosToSchedule: Array<{ scenario: Scenario; slotStart: string }> = [];
  if (opts.scenarios) {
    for (const sc of opts.scenarios) {
      scenariosToSchedule.push({
        scenario: sc,
        slotStart: sc === "heartbeat" ? sh.hourStr : sh.dateStr,
      });
    }
  } else {
    scenariosToSchedule.push({ scenario: "heartbeat", slotStart: sh.hourStr });
    const runDaily = opts.includeDaily ?? true;
    if (runDaily) {
      for (const sc of dailyScenarios) {
        scenariosToSchedule.push({ scenario: sc, slotStart: sh.dateStr });
      }
    }
  }

  const region = opts.region ?? GUANGZHOU;
  const nowMysql = toMysqlUtc(now);
  const values: unknown[][] = [];
  for (const row of eligible) {
    for (const item of scenariosToSchedule) {
      const slotKey = `${region}/${row.station_id}/${row.model_id}/${item.scenario}/${item.slotStart}`;
      const caseSeed = crypto
        .createHash("sha256")
        .update(`${item.scenario}:${item.slotStart}:${row.model_id}`)
        .digest("hex")
        .slice(0, 16);
      const taskId = crypto.randomUUID();

      values.push([
        taskId, slotKey, row.station_id, row.model_id, item.scenario, "scheduled",
        nowMysql, region, CURRENT_METHOD_VERSION, row.config_version,
        JSON.stringify(row.active_config), caseSeed, "queued", 0, nowMysql,
      ]);
    }
  }

  // Keep the unique slot constraint as the idempotency guard, without one round trip per slot.
  let createdTasks = 0;
  for (let i = 0; i < values.length; i += 100) {
    const result = await execSql(
      `INSERT IGNORE INTO probe_tasks (
         id, slot_key, station_id, model_id, scenario, source, due_at,
         region, method_version, config_version, config, case_seed, state,
         lease_epoch, created_at
       ) VALUES ?`,
      [values.slice(i, i + 100)]
    );
    createdTasks += result.affectedRows;
  }
  return { createdTasks };
}

export async function reapExpiredLeases(now: Date = new Date()): Promise<{
  requeued: number;
  markedIncomplete: number;
}> {
  return withTransaction(async (conn) => {
    const expiredRows = await connRows<
      RowDataPacket & { id: string; state: ProbeTaskState }
    >(
      conn,
      `SELECT id, state FROM probe_tasks
       WHERE state IN ('leased', 'running') AND lease_until < ?
       FOR UPDATE SKIP LOCKED`,
      [toMysqlUtc(now)]
    );

    let requeued = 0;
    let markedIncomplete = 0;

    for (const row of expiredRows) {
      const runs = await connRows<RowDataPacket & { id: string; state: RunState }>(
        conn,
        `SELECT id, state FROM probe_runs WHERE task_id = ?`,
        [row.id]
      );
      if (runs.length === 0) {
        await connExec(
          conn,
          `UPDATE probe_tasks
           SET state = 'queued', lease_owner = NULL, lease_until = NULL
           WHERE id = ?`,
          [row.id]
        );
        requeued++;
      } else {
        await connExec(
          conn,
          `UPDATE probe_runs
           SET state = 'unknown'
           WHERE task_id = ? AND state = 'started'`,
          [row.id]
        );
        await connExec(
          conn,
          `UPDATE probe_tasks
           SET state = 'incomplete', lease_owner = NULL, lease_until = NULL
           WHERE id = ?`,
          [row.id]
        );
        markedIncomplete++;
      }
    }

    return { requeued, markedIncomplete };
  });
}

async function checkLiveEligibility(
  conn: PoolConnection,
  stationId: string,
  modelId: string,
  config: ActiveConfigSnapshot
): Promise<{ relayOk: boolean; secretOwner?: SecretOwner }> {
  if (!isValidTaskConfig(config)) {
    return { relayOk: false };
  }

  const rows = await connRows<
    RowDataPacket & {
      station_enabled: number | boolean;
      model_probe_enabled: number | boolean;
      model_api_model: string;
      model_vendor: string;
      mapping_enabled: number | boolean;
      config_version: number;
      station_api_base_urls: unknown;
      relay_secret_ref: string | null;
      station_api_keys: unknown;
    }
  >(
    conn,
    `SELECT
       s.enabled AS station_enabled,
       m.probe_enabled AS model_probe_enabled,
       m.api_model AS model_api_model,
       m.vendor AS model_vendor,
       sm.enabled AS mapping_enabled,
       sm.config_version AS config_version,
       s.api_base_urls AS station_api_base_urls,
       sm.relay_secret_ref AS relay_secret_ref,
       s.api_keys AS station_api_keys
     FROM station_models sm
     JOIN stations s ON s.id = sm.station_id
     JOIN models m ON m.id = sm.model_id
     WHERE sm.station_id = ? AND sm.model_id = ?`,
    [stationId, modelId]
  );

  if (rows.length === 0) {
    return { relayOk: false };
  }
  const r = rows[0];
  const effectiveUrl = resolveEffectiveBaseUrl({
    modelVendor: r.model_vendor,
    stationApiBaseUrlsRaw: r.station_api_base_urls,
  });
  const effective = resolveEffectiveRelaySecret({
    stationId,
    modelId,
    modelVendor: r.model_vendor,
    modelSecretRef: r.relay_secret_ref,
    stationApiKeysRaw: r.station_api_keys,
  });
  const relayOk =
    Boolean(r.station_enabled) &&
    Boolean(r.model_probe_enabled) &&
    Boolean(r.mapping_enabled) &&
    Number(r.config_version) === config.configVersion &&
    config.apiModel === r.model_api_model &&
    Boolean(effectiveUrl) &&
    effectiveUrl!.baseUrl === config.relay.baseUrl &&
    effectiveUrl!.host === config.relay.boundHost &&
    Boolean(effective) &&
    effective!.secretRef === config.relay.secretRef;

  return { relayOk, secretOwner: relayOk ? effective!.owner : undefined };
}

function buildTarget(
  protocol: ProtocolKey,
  baseUrl: string,
  routes: Partial<Record<ProtocolKey, string>>,
  boundHost: string,
  secretRef: string,
  requestModel: string,
  apiKey: string
): RunnerTarget {
  const path = routes[protocol] ?? DEFAULT_PROTOCOL_ROUTES[protocol];
  return {
    protocol,
    baseUrl,
    path,
    boundHost,
    secretRef,
    apiKey,
    requestModel,
    routes,
  };
}

interface TaskRow extends RowDataPacket {
  id: string;
  station_id: string;
  model_id: string;
  scenario: Scenario;
  source: TaskSource;
  config_version: number;
  method_version: string;
  case_seed: string;
  region: string;
  config: unknown;
  state: ProbeTaskState;
  lease_owner: string | null;
  lease_epoch: number;
  lease_until: Date | string | null;
}

export async function leaseNextTask(
  runnerId: string,
  now: Date = new Date(),
  region: ProbeRegion = GUANGZHOU
): Promise<LeaseResponse | null> {
  await reapExpiredLeases(now);

  const maxPerStation = Math.max(
    1,
    Number(process.env.MAX_CONCURRENT_PER_STATION ?? DEFAULT_MAX_CONCURRENT_PER_STATION) ||
      DEFAULT_MAX_CONCURRENT_PER_STATION
  );

  return withTransaction(async (conn) => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const taskRows = await connRows<TaskRow>(
        conn,
        `SELECT t.id, t.station_id, t.model_id, t.scenario, t.source, t.config_version,
                t.method_version, t.case_seed, t.region, t.config, t.state, t.lease_owner,
                t.lease_epoch, t.lease_until
         FROM probe_tasks t
         WHERE t.region = ? AND t.state = 'queued'
           AND t.due_at <= ?
           AND (
             SELECT COUNT(*)
             FROM probe_tasks a
             WHERE a.region = t.region AND a.station_id = t.station_id
               AND a.state IN ('leased', 'running')
           ) < ?
         ORDER BY (t.scenario = 'heartbeat' AND t.source = 'scheduled') DESC, t.due_at ASC, t.id ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED`,
        [region, toMysqlUtc(now), maxPerStation]
      );

      if (taskRows.length === 0) return null;
      const task = taskRows[0];
      const parsedConfig = parseJsonCol<unknown>(task.config, null);

      if (!isValidTaskConfig(parsedConfig)) {
        await connExec(
          conn,
          `UPDATE probe_tasks SET state = 'incomplete' WHERE id = ?`,
          [task.id]
        );
        continue;
      }

      const elig = await checkLiveEligibility(
        conn,
        task.station_id,
        task.model_id,
        parsedConfig
      );

      if (!elig.relayOk) {
        await connExec(
          conn,
          `UPDATE probe_tasks SET state = 'incomplete' WHERE id = ?`,
          [task.id]
        );
        continue;
      }

      const secretStore = getSecretStore();
      let relayApiKey: string;
      try {
        relayApiKey = await secretStore.getSecret(
          parsedConfig.relay.secretRef,
          elig.secretOwner
        );
      } catch {
        await connExec(
          conn,
          `UPDATE probe_tasks SET state = 'incomplete' WHERE id = ?`,
          [task.id]
        );
        continue;
      }

      const nextEpoch = Number(task.lease_epoch) + 1;
      const leaseUntil = new Date(now.getTime() + DEFAULT_LEASE_SECONDS * 1000);
      await connExec(
        conn,
        `UPDATE probe_tasks
         SET state = 'leased', lease_owner = ?, lease_epoch = ?, lease_until = ?
         WHERE id = ?`,
        [runnerId, nextEpoch, toMysqlUtc(leaseUntil), task.id]
      );

      const primaryProto = parsedConfig.protocols[0] ?? "openaiChat";
      const relayTarget = buildTarget(
        primaryProto,
        parsedConfig.relay.baseUrl,
        parsedConfig.relay.routes,
        parsedConfig.relay.boundHost,
        parsedConfig.relay.secretRef,
        parsedConfig.apiModel,
        relayApiKey
      );

      return {
        taskId: task.id,
        leaseEpoch: nextEpoch,
        leaseUntil: leaseUntil.toISOString(),
        scenario: task.scenario,
        source: task.source,
        configVersion: Number(task.config_version),
        methodVersion: task.method_version,
        caseSeed: task.case_seed,
        region: task.region,
        steps: getScenarioSteps(task.scenario),
        targets: {
          relay: relayTarget,
        },
      };
    }

    return null;
  });
}

export async function startTaskStep(
  taskId: string,
  runnerId: string,
  body: StartTaskRequest
): Promise<{ started: true }> {
  const { leaseEpoch, step, legs } = body;
  if (!Number.isInteger(leaseEpoch) || leaseEpoch < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "leaseEpoch 无效");
  }
  if (!Number.isInteger(step) || step < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "step 无效");
  }
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "legs 不能为空");
  }
  for (const leg of legs) {
    if (leg !== "relay") {
      throw new ApiError(
        422,
        "OFFICIAL_LEG_REMOVED",
        `仅允许 relay 线路，已拒绝 leg=${String(leg)}`
      );
    }
  }

  return withTransaction(async (conn) => {
    const taskRows = await connRows<TaskRow>(
      conn,
      `SELECT * FROM probe_tasks WHERE id = ? FOR UPDATE`,
      [taskId]
    );
    if (taskRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "任务不存在");
    }
    const task = taskRows[0];
    const leaseUntilMs = task.lease_until
      ? new Date(fromMysqlUtc(task.lease_until)).getTime()
      : 0;
    if (
      Number(task.lease_epoch) !== leaseEpoch ||
      task.lease_owner !== runnerId ||
      (task.state !== "leased" && task.state !== "running") ||
      leaseUntilMs <= Date.now()
    ) {
      throw new ApiError(409, "LEASE_EXPIRED", "租约已过期或不属于当前 runner");
    }

    const validSteps = getScenarioSteps(task.scenario);
    if (!validSteps.some((s) => s.step === step)) {
      throw new ApiError(422, "INVALID_STEP", "step 不在当前场景定义内");
    }

    const config = parseJsonCol<unknown>(task.config, null);
    if (!isValidTaskConfig(config)) {
      await connExec(
        conn,
        `UPDATE probe_tasks SET state = 'incomplete' WHERE id = ?`,
        [taskId]
      );
      throw new ApiError(409, "INVALID_CONFIG", "任务配置无效，已拒绝执行");
    }

    const elig = await checkLiveEligibility(
      conn,
      task.station_id,
      task.model_id,
      config
    );
    if (!elig.relayOk) {
      await connExec(
        conn,
        `INSERT IGNORE INTO probe_runs (id, task_id, step, state)
         VALUES (?, ?, ?, 'skipped')`,
        [crypto.randomUUID(), taskId, step]
      );
      await connExec(
        conn,
        `UPDATE probe_tasks SET state = 'incomplete' WHERE id = ?`,
        [taskId]
      );
      throw new ApiError(409, "ELIGIBILITY_REVOKED", "目标已停用或绑定失效，禁止外发");
    }

    const existing = await connRows<RowDataPacket & { id: string }>(
      conn,
      `SELECT id FROM probe_runs WHERE task_id = ? AND step = ?`,
      [taskId, step]
    );
    if (existing.length > 0) {
      throw new ApiError(409, "ALREADY_STARTED", "该步骤已启动，禁止重复外发");
    }

    const nowMysql = toMysqlUtc(new Date());
    try {
      await connExec(
        conn,
        `INSERT INTO probe_runs (id, task_id, step, state, started_at)
         VALUES (?, ?, ?, 'started', ?)`,
        [crypto.randomUUID(), taskId, step, nowMysql]
      );
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        throw new ApiError(409, "ALREADY_STARTED", "该步骤已启动，禁止重复外发");
      }
      throw err;
    }

    await connExec(
      conn,
      `UPDATE probe_tasks SET state = 'running' WHERE id = ?`,
      [taskId]
    );

    return { started: true };
  });
}

export async function renewTaskLease(
  taskId: string,
  runnerId: string,
  leaseEpoch: number
): Promise<{ leaseUntil: string }> {
  return withTransaction(async (conn) => {
    const rows = await connRows<TaskRow>(
      conn,
      `SELECT state, lease_owner, lease_epoch, lease_until
       FROM probe_tasks WHERE id = ? FOR UPDATE`,
      [taskId]
    );
    if (rows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "任务不存在");
    }
    const t = rows[0];
    const leaseUntilMs = t.lease_until
      ? new Date(fromMysqlUtc(t.lease_until)).getTime()
      : 0;
    if (
      Number(t.lease_epoch) !== leaseEpoch ||
      t.lease_owner !== runnerId ||
      (t.state !== "leased" && t.state !== "running") ||
      leaseUntilMs <= Date.now()
    ) {
      throw new ApiError(409, "LEASE_EXPIRED", "租约无效或已过期");
    }
    const nextUntil = new Date(Date.now() + DEFAULT_LEASE_SECONDS * 1000);
    await connExec(
      conn,
      `UPDATE probe_tasks SET lease_until = ? WHERE id = ?`,
      [toMysqlUtc(nextUntil), taskId]
    );
    return { leaseUntil: nextUntil.toISOString() };
  });
}

function sanitizeUsage(raw: Usage | null): Usage | null {
  if (!raw) return null;
  const numOrNull = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  return {
    inputTokens: numOrNull(raw.inputTokens),
    outputTokens: numOrNull(raw.outputTokens),
    cachedReadTokens: numOrNull(raw.cachedReadTokens),
    cacheWriteTokens: numOrNull(raw.cacheWriteTokens),
    reasoningTokens: numOrNull(raw.reasoningTokens),
  };
}

function sanitizeTimings(raw: ReportResultRequest["timings"]) {
  const numOrNull = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0
      ? Math.round(v * 100) / 100
      : null;
  return {
    ttftMs: numOrNull(raw?.ttftMs),
    streamMs: numOrNull(raw?.streamMs),
    ...(raw?.visibleBatches !== undefined
      ? { visibleBatches: numOrNull(raw.visibleBatches) ?? 0 }
      : {}),
    visibleTokensAfterFirst: numOrNull(raw?.visibleTokensAfterFirst),
    itlJitterMs: numOrNull(raw?.itlJitterMs),
  };
}

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(",")}]`;
  const entries = Object.entries(val as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(",")}}`;
}

export async function reportTaskResult(
  taskId: string,
  runnerId: string,
  body: ReportResultRequest
): Promise<{ accepted: true; taskState: ProbeTaskState }> {
  if (!Number.isInteger(body.leaseEpoch) || body.leaseEpoch < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "leaseEpoch 无效");
  }
  if (!Number.isInteger(body.step) || body.step < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "step 无效");
  }
  if (body.leg !== "relay") {
    throw new ApiError(
      422,
      "OFFICIAL_LEG_REMOVED",
      `仅允许提交 relay 线路结果，已拒绝 leg=${String(body.leg)}`
    );
  }
  if (!VALID_OUTCOMES.has(body.outcome)) {
    throw new ApiError(422, "VALIDATION_ERROR", "outcome 无效");
  }

  const timings = sanitizeTimings(body.timings);
  const usage = sanitizeUsage(body.usage);
  const checks =
    body.checks && typeof body.checks === "object" && !Array.isArray(body.checks)
      ? body.checks
      : {};
  const evidence =
    body.evidence &&
    typeof body.evidence === "object" &&
    !Array.isArray(body.evidence)
      ? {
          summary: String(body.evidence.summary ?? "").slice(0, 400),
          protocol:
            typeof body.evidence.protocol === "string"
              ? body.evidence.protocol
              : undefined,
          eventCount:
            typeof body.evidence.eventCount === "number"
              ? body.evidence.eventCount
              : undefined,
          chargeVerified: Boolean(body.evidence.chargeVerified),
          ...(typeof body.evidence.httpStatus === "number" &&
          Number.isInteger(body.evidence.httpStatus) &&
          body.evidence.httpStatus >= 100 &&
          body.evidence.httpStatus <= 599
            ? { httpStatus: body.evidence.httpStatus }
            : {}),
          ...(typeof body.evidence.bodyHead === "string"
            ? { bodyHead: body.evidence.bodyHead.slice(0, 300) }
            : {}),
        }
      : { summary: "" };
  const httpCode =
    body.httpCode === null || body.httpCode === undefined
      ? null
      : Number.isInteger(body.httpCode) &&
          body.httpCode >= 100 &&
          body.httpCode <= 599
        ? body.httpCode
        : null;

  return withTransaction(async (conn) => {
    const taskRows = await connRows<TaskRow>(
      conn,
      `SELECT * FROM probe_tasks WHERE id = ? FOR UPDATE`,
      [taskId]
    );
    if (taskRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "任务不存在");
    }
    const task = taskRows[0];
    if (
      Number(task.lease_epoch) !== body.leaseEpoch ||
      task.lease_owner !== runnerId
    ) {
      throw new ApiError(409, "LEASE_MISMATCH", "租约 epoch 或归属不匹配");
    }

    const runRows = await connRows<
      RowDataPacket & {
        id: string;
        state: RunState;
        outcome: Outcome | null;
        http_code: number | null;
        timings: unknown;
        usage: unknown;
        checks: unknown;
      }
    >(
      conn,
      `SELECT id, state, outcome, http_code, timings, \`usage\`, checks
       FROM probe_runs WHERE task_id = ? AND step = ? FOR UPDATE`,
      [taskId, body.step]
    );

    if (runRows.length === 0) {
      throw new ApiError(409, "NOT_STARTED", "该线路尚未登记 start");
    }

    const run = runRows[0];
    if (run.state === "finished") {
      const existingTimings = parseJsonCol(run.timings, null);
      const existingUsage = parseJsonCol(run.usage, null);
      const existingChecks = parseJsonCol(run.checks, {});
      const same =
        run.outcome === body.outcome &&
        (run.http_code === null ? null : Number(run.http_code)) === httpCode &&
        stableStringify(existingTimings) === stableStringify(timings) &&
        stableStringify(existingUsage) === stableStringify(usage) &&
        stableStringify(existingChecks) === stableStringify(checks);
      if (same) {
        return { accepted: true, taskState: task.state };
      }
      throw new ApiError(409, "CONFLICTING_RESULT", "重复回传内容不一致");
    }

    if (run.state !== "started") {
      throw new ApiError(
        409,
        "INVALID_RUN_STATE",
        `当前状态 ${run.state} 不允许回报结果`
      );
    }

    await connExec(
      conn,
      `UPDATE probe_runs
       SET state = 'finished', started_at = ?, finished_at = ?,
           outcome = ?, http_code = ?, timings = ?,
           \`usage\` = ?, checks = ?, evidence = ?
       WHERE id = ?`,
      [
        toMysqlUtc(body.startedAt || new Date()),
        toMysqlUtc(body.finishedAt || new Date()),
        body.outcome,
        httpCode,
        JSON.stringify(timings),
        usage ? JSON.stringify(usage) : null,
        JSON.stringify(checks),
        JSON.stringify(evidence),
        run.id,
      ]
    );

    const nextTaskState = await maybeFinalizeTask(conn, {
      id: task.id,
      scenario: task.scenario,
      state: task.state,
    });
    return { accepted: true, taskState: nextTaskState };
  });
}

export async function skipTaskStepLeg(
  taskId: string,
  runnerId: string,
  leaseEpoch: number,
  step: number,
  leg: Leg,
  reason: string
): Promise<{ skipped: true; taskState: ProbeTaskState }> {
  if (leg !== "relay") {
    throw new ApiError(422, "OFFICIAL_LEG_REMOVED", "仅允许 relay 线路");
  }
  return withTransaction(async (conn) => {
    const taskRows = await connRows<TaskRow>(
      conn,
      `SELECT * FROM probe_tasks WHERE id = ? FOR UPDATE`,
      [taskId]
    );
    if (taskRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "任务不存在");
    }
    const task = taskRows[0];
    if (Number(task.lease_epoch) !== leaseEpoch || task.lease_owner !== runnerId) {
      throw new ApiError(409, "LEASE_MISMATCH", "租约不匹配");
    }

    await connExec(
      conn,
      `INSERT IGNORE INTO probe_runs (id, task_id, step, state, evidence)
       VALUES (?, ?, ?, 'skipped', ?)`,
      [
        crypto.randomUUID(),
        taskId,
        step,
        JSON.stringify({ summary: reason.slice(0, 200) }),
      ]
    );

    const nextTaskState = await maybeFinalizeTask(conn, {
      id: task.id,
      scenario: task.scenario,
      state: task.state,
    });
    return { skipped: true, taskState: nextTaskState };
  });
}

async function maybeFinalizeTask(
  conn: PoolConnection,
  task: {
    id: string;
    scenario: Scenario;
    state: ProbeTaskState;
  }
): Promise<ProbeTaskState> {
  const steps = getScenarioSteps(task.scenario);
  const expectedCount = steps.length;
  const runs = await connRows<RowDataPacket & { state: RunState }>(
    conn,
    `SELECT state FROM probe_runs WHERE task_id = ?`,
    [task.id]
  );

  const terminalRuns = runs.filter(
    (r) =>
      r.state === "finished" || r.state === "skipped" || r.state === "unknown"
  );
  if (terminalRuns.length < expectedCount) {
    return task.state;
  }

  const hasUnknown = terminalRuns.some((r) => r.state === "unknown");
  const hasAnyFinished = terminalRuns.some((r) => r.state === "finished");
  const finalState: ProbeTaskState =
    !hasUnknown && hasAnyFinished ? "done" : "incomplete";

  await connExec(conn, `UPDATE probe_tasks SET state = ? WHERE id = ?`, [
    finalState,
    task.id,
  ]);
  return finalState;
}

/* ============================= OP PROBES & RETESTS ============================= */

export async function listProbes(params: {
  stationId?: string;
  modelId?: string;
  source?: TaskSource;
  cursor?: string;
  limit?: number;
}): Promise<{ items: ProbeListItem[]; nextCursor?: string }> {
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const conds: string[] = [`t.source IN ('scheduled', 'manual')`];
  const vals: unknown[] = [];

  if (params.stationId) {
    conds.push(`t.station_id = ?`);
    vals.push(params.stationId);
  }
  if (params.modelId) {
    conds.push(`t.model_id = ?`);
    vals.push(params.modelId);
  }
  if (params.source) {
    conds.push(`t.source = ?`);
    vals.push(params.source);
  }
  if (params.cursor) {
    conds.push(`t.due_at < ?`);
    vals.push(toMysqlUtc(params.cursor));
  }

  const where = `WHERE ${conds.join(" AND ")}`;
  vals.push(limit + 1);

  const rows = await queryRows<
    RowDataPacket & {
      id: string;
      station_id: string;
      station_slug: string;
      model_id: string;
      scenario: Scenario;
      due_at: Date | string;
      state: ProbeTaskState;
      source: TaskSource;
      config_version: number;
      relay_outcome: Outcome | null;
    }
  >(
    `SELECT
       t.id, t.station_id, s.slug AS station_slug, t.model_id, t.scenario,
       t.due_at, t.state, t.source, t.config_version,
       (SELECT r.outcome FROM probe_runs r WHERE r.task_id = t.id ORDER BY r.step DESC LIMIT 1) AS relay_outcome
     FROM probe_tasks t
     JOIN stations s ON s.id = t.station_id
     ${where}
     ORDER BY t.due_at DESC, t.created_at DESC
     LIMIT ?`,
    vals
  );

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const items: ProbeListItem[] = slice.map((r) => ({
    taskId: r.id,
    stationId: r.station_id,
    stationSlug: r.station_slug,
    modelId: r.model_id,
    scenario: r.scenario,
    dueAt: fromMysqlUtc(r.due_at),
    state: r.state,
    source: r.source,
    configVersion: Number(r.config_version),
    relayOutcome: r.relay_outcome,
  }));

  return {
    items,
    ...(hasMore && slice.length > 0
      ? { nextCursor: fromMysqlUtc(slice[slice.length - 1].due_at) }
      : {}),
  };
}

export async function getProbeDetail(taskId: string): Promise<ProbeDetail> {
  const tRows = await queryRows<
    RowDataPacket & {
      id: string;
      station_id: string;
      station_slug: string;
      model_id: string;
      scenario: Scenario;
      source: TaskSource;
      state: ProbeTaskState;
      due_at: Date | string;
      region: string;
      method_version: string;
      config_version: number;
      parent_task_id: string | null;
    }
  >(
    `SELECT t.*, s.slug AS station_slug
     FROM probe_tasks t
     JOIN stations s ON s.id = t.station_id
     WHERE t.id = ?`,
    [taskId]
  );
  if (tRows.length === 0) {
    throw new ApiError(404, "NOT_FOUND", "探针任务不存在");
  }
  const t = tRows[0];

  const runRows = await queryRows<
    RowDataPacket & {
      id: string;
      step: number;
      state: RunState;
      started_at: Date | string | null;
      finished_at: Date | string | null;
      outcome: Outcome | null;
      http_code: number | null;
      timings: unknown;
      usage: unknown;
      evidence: unknown;
    }
  >(
    `SELECT id, step, state, started_at, finished_at, outcome, http_code, timings, \`usage\`, evidence
     FROM probe_runs
     WHERE task_id = ?
     ORDER BY step ASC`,
    [taskId]
  );

  const traces: Trace[] = runRows
    .filter((r) => r.state === "finished" && r.outcome !== null)
    .map((r) => {
      const timings = parseJsonCol<{ ttftMs?: number | null } | null>(
        r.timings,
        null
      );
      const usage = parseJsonCol<Usage | null>(r.usage, null);
      const evidence = parseJsonCol<{ summary?: string } | null>(
        r.evidence,
        null
      );
      return {
        id: r.id,
        pairId: `${t.id}:${r.step}`,
        scenario: t.scenario,
        step: Number(r.step),
        source: t.source,
        leg: "relay",
        at: fromMysqlUtc(r.finished_at ?? r.started_at ?? t.due_at),
        outcome: r.outcome!,
        httpCode: r.http_code === null ? null : Number(r.http_code),
        ttftMs: typeof timings?.ttftMs === "number" ? timings.ttftMs : null,
        usage,
        summary: evidence?.summary ?? "",
      };
    });

  const revRows = await queryRows<
    RowDataPacket & {
      id: string;
      original_task_id: string;
      retest_task_id: string | null;
      reason: string;
      state: ReviewState;
      note: string | null;
      updated_at: Date | string;
    }
  >(
    `SELECT * FROM reviews
     WHERE original_task_id = ? OR retest_task_id = ?
     ORDER BY updated_at DESC`,
    [taskId, taskId]
  );

  const reviews: ReviewAdmin[] = revRows.map((r) => ({
    id: r.id,
    originalTaskId: r.original_task_id,
    retestTaskId: r.retest_task_id,
    reason: r.reason,
    state: r.state,
    note: r.note,
    updatedAt: fromMysqlUtc(r.updated_at),
  }));

  return {
    taskId: t.id,
    stationId: t.station_id,
    stationSlug: t.station_slug,
    modelId: t.model_id,
    scenario: t.scenario,
    source: t.source,
    state: t.state,
    dueAt: fromMysqlUtc(t.due_at),
    region: t.region,
    methodVersion: t.method_version,
    configVersion: Number(t.config_version),
    parentTaskId: t.parent_task_id,
    traces,
    reviews,
  };
}

export async function createManualRetest(input: {
  parentTaskId: string;
  reason: string;
  clientRequestId: string;
}): Promise<{ taskId: string; reviewId: string }> {
  const parentTaskId = input.parentTaskId?.trim();
  const reason = input.reason?.trim();
  const clientRequestId = input.clientRequestId?.trim();
  if (!parentTaskId || !reason || !clientRequestId) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "parentTaskId, reason, clientRequestId 均为必填"
    );
  }

  const slotKey = `manual:${clientRequestId}`;

  return withTransaction(async (conn) => {
    const existingTask = await connRows<RowDataPacket & { id: string }>(
      conn,
      `SELECT id FROM probe_tasks WHERE slot_key = ?`,
      [slotKey]
    );
    if (existingTask.length > 0) {
      const taskId = existingTask[0].id;
      const rev = await connRows<RowDataPacket & { id: string }>(
        conn,
        `SELECT id FROM reviews WHERE retest_task_id = ? LIMIT 1`,
        [taskId]
      );
      return { taskId, reviewId: rev[0]?.id ?? "" };
    }

    const parentRows = await connRows<
      RowDataPacket & {
        id: string;
        station_id: string;
        model_id: string;
        scenario: Scenario;
        region: ProbeRegion;
      }
    >(
      conn,
      `SELECT id, station_id, model_id, scenario, region FROM probe_tasks WHERE id = ?`,
      [parentTaskId]
    );
    if (parentRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "原探针任务不存在");
    }
    const parent = parentRows[0];

    const mapRows = await connRows<
      RowDataPacket & {
        station_slug: string;
        api_model: string;
        vendor: string;
        protocols: unknown;
        relay_secret_ref: string | null;
        api_keys: unknown;
        config_version: number;
        enabled: number | boolean;
        api_base_urls: unknown;
        api_routes: unknown;
      }
    >(
      conn,
      `SELECT
         s.slug AS station_slug,
         m.api_model,
         m.vendor,
         sm.protocols,
         sm.relay_secret_ref,
         s.api_keys,
         sm.config_version,
         sm.enabled,
         s.api_base_urls,
         s.api_routes
       FROM station_models sm
       JOIN stations s ON s.id = sm.station_id
       JOIN models m ON m.id = sm.model_id
       WHERE sm.station_id = ? AND sm.model_id = ?`,
      [parent.station_id, parent.model_id]
    );
    const mp = mapRows[0];
    const effectiveUrl = mp
      ? resolveEffectiveBaseUrl({
          modelVendor: mp.vendor,
          stationApiBaseUrlsRaw: mp.api_base_urls,
        })
      : null;
    const effective = mp
      ? resolveEffectiveRelaySecret({
          stationId: parent.station_id,
          modelId: parent.model_id,
          modelVendor: mp.vendor,
          modelSecretRef: mp.relay_secret_ref,
          stationApiKeysRaw: mp.api_keys,
        })
      : null;
    if (!mp || !mp.enabled || !effective || !effectiveUrl) {
      throw new ApiError(
        409,
        "ELIGIBILITY_REVOKED",
        "该站×模型当前无有效绑定配置，无法复核"
      );
    }

    const parsedProtocols = parseJsonCol<ProtocolKey[]>(mp.protocols, []);
    const protocols =
      parsedProtocols.length > 0
        ? parsedProtocols
        : inferDefaultProtocols(parent.model_id, mp.vendor);
    const activeConfig = buildActiveConfigSnapshot({
      configVersion: Number(mp.config_version),
      stationId: parent.station_id,
      stationSlug: mp.station_slug,
      modelId: parent.model_id,
      apiModel: mp.api_model,
      protocols,
      apiBaseUrl: effectiveUrl.baseUrl,
      apiRoutes: mp.api_routes,
      verifiedHost: effectiveUrl.host,
      secretRef: effective.secretRef,
    });

    const elig = await checkLiveEligibility(
      conn,
      parent.station_id,
      parent.model_id,
      activeConfig
    );
    if (!elig.relayOk) {
      throw new ApiError(
        409,
        "ELIGIBILITY_REVOKED",
        "该站点或模型当前已停用探测或绑定失效，禁止复核付费"
      );
    }

    const taskId = crypto.randomUUID();
    const reviewId = crypto.randomUUID();
    const caseSeed = crypto.randomBytes(8).toString("hex");
    const nowMysql = toMysqlUtc(new Date());

    try {
      await connExec(
        conn,
        `INSERT INTO probe_tasks (
           id, slot_key, station_id, model_id, scenario, source, parent_task_id,
           due_at, region, method_version, config_version, config, case_seed,
           state, lease_epoch, created_at
         )
         VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?)`,
        [
          taskId,
          slotKey,
          parent.station_id,
          parent.model_id,
          parent.scenario,
          parent.id,
          nowMysql,
          parent.region,
          CURRENT_METHOD_VERSION,
          Number(mapRows[0].config_version),
          JSON.stringify(activeConfig),
          caseSeed,
          nowMysql,
        ]
      );
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        const dup = await connRows<RowDataPacket & { id: string }>(
          conn,
          `SELECT id FROM probe_tasks WHERE slot_key = ?`,
          [slotKey]
        );
        if (dup.length > 0) {
          const rev = await connRows<RowDataPacket & { id: string }>(
            conn,
            `SELECT id FROM reviews WHERE retest_task_id = ? LIMIT 1`,
            [dup[0].id]
          );
          return { taskId: dup[0].id, reviewId: rev[0]?.id ?? "" };
        }
      }
      throw err;
    }

    await connExec(
      conn,
      `INSERT INTO reviews (id, original_task_id, retest_task_id, reason, state, updated_at)
       VALUES (?, ?, ?, ?, 'open', ?)`,
      [reviewId, parent.id, taskId, reason, nowMysql]
    );

    return { taskId, reviewId };
  });
}

export async function updateReview(
  reviewId: string,
  input: { state?: unknown; note?: unknown }
): Promise<ReviewAdmin> {
  const validStates = new Set<ReviewState>(["open", "confirmed", "closed"]);
  if (
    typeof input.state !== "string" ||
    !validStates.has(input.state as ReviewState)
  ) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "state 必须为 open / confirmed / closed"
    );
  }
  const note =
    typeof input.note === "string" && input.note.trim().length > 0
      ? input.note.trim()
      : null;

  const nowMysql = toMysqlUtc(new Date());
  const res = await execSql(
    `UPDATE reviews SET state = ?, note = ?, updated_at = ? WHERE id = ?`,
    [input.state, note, nowMysql, reviewId]
  );
  if (res.affectedRows === 0) {
    throw new ApiError(404, "NOT_FOUND", "复核记录不存在");
  }

  const rows = await queryRows<
    RowDataPacket & {
      id: string;
      original_task_id: string;
      retest_task_id: string | null;
      reason: string;
      state: ReviewState;
      note: string | null;
      updated_at: Date | string;
    }
  >(`SELECT * FROM reviews WHERE id = ?`, [reviewId]);

  const r = rows[0];
  return {
    id: r.id,
    originalTaskId: r.original_task_id,
    retestTaskId: r.retest_task_id,
    reason: r.reason,
    state: r.state,
    note: r.note,
    updatedAt: fromMysqlUtc(r.updated_at),
  };
}
