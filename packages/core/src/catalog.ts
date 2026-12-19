import crypto from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  STATION_CONFIG_SLOTS,
  normalizeStationVendorKey,
  type ExternalSourceKeys,
  type ModelAdmin,
  type ModelExternalSyncStatus,
  type OfficialSource,
  type PriceCurrency,
  type StationAdmin,
  type StationApiBaseUrls,
  type StationApiKeys,
  type StationConfigSlot,
  type StationModelAdmin,
} from "@ob/contracts/op";
import {
  DEFAULT_PROTOCOL_ROUTES,
  PROTOCOL_KEYS,
  type ChannelType,
  type ProtocolKey,
  type SourceKind,
} from "@ob/contracts/public";
import {
  connExec,
  connRows,
  execSql,
  parseJsonCol,
  queryRows,
  withTransaction,
} from "./db";
import { loadModelExternalSyncStatuses } from "./external-baseline/query";
import { getSecretStore, type SecretOwner } from "./secrets";
import {
  ApiError,
  requireNonEmptyString,
  validateApiModel,
  validateChannelType,
  validateDisplayOrder,
  validateEndpointBaseUrl,
  validateEndpointRoutes,
  validateExternalSourceKeysApi,
  validateModelId,
  validateOfficialSources,
  validatePublicHttpUrl,
  validateSlug,
  validateSourceKind,
} from "./validation";

export interface ActiveConfigSnapshot {
  formatVersion: 2;
  configVersion: number;
  stationId: string;
  stationSlug: string;
  modelId: string;
  apiModel: string;
  protocols: ProtocolKey[];
  relay: {
    baseUrl: string;
    routes: Partial<Record<ProtocolKey, string>>;
    boundHost: string;
    secretRef: string;
  };
}

interface StationRow extends RowDataPacket {
  id: string;
  slug: string;
  name: string;
  website_url: string | null;
  pricing_url: string | null;
  channel_type: ChannelType;
  channel_label: string | null;
  summary: string | null;
  highlights: unknown;
  source_kind: SourceKind;
  price_currency: PriceCurrency;
  api_base_urls: unknown;
  api_routes: unknown;
  api_keys: unknown;
  enabled: number | boolean;
  pin_order: number | null;
  revision: number;
}

interface ModelRow extends RowDataPacket {
  id: string;
  api_model: string;
  display_name: string;
  short_name: string;
  vendor: string;
  official_version: string | null;
  official_sources: unknown;
  probe_enabled: number | boolean;
  home_visible: number | boolean;
  display_order: number;
  external_source_keys: unknown;
  revision: number;
}

interface StationModelRow extends RowDataPacket {
  station_id: string;
  model_id: string;
  protocols: unknown;
  relay_secret_ref: string | null;
  input_price: string | number | null;
  output_price: string | number | null;
  cache_input_price: string | number | null;
  enabled: number | boolean;
  config_version: number;
}

interface CatalogStationModelJoinRow extends RowDataPacket {
  model_id: string;
  api_model: string;
  display_name: string;
  vendor: string;
  probe_enabled: number | boolean;
  protocols: unknown;
  relay_secret_ref: string | null;
  input_price: string | number | null;
  output_price: string | number | null;
  cache_input_price: string | number | null;
  enabled: number | boolean | null;
  config_version: number | null;
}

const DEFAULT_SYNC_STATUS: ModelExternalSyncStatus = {
  status: "never",
  checkedAt: null,
  lastSuccessAt: null,
  message: null,
};

function toModelAdmin(
  r: ModelRow,
  syncStatus?: ModelExternalSyncStatus
): ModelAdmin {
  return {
    id: r.id,
    apiModel: r.api_model,
    displayName: r.display_name,
    shortName: r.short_name,
    vendor: r.vendor,
    officialVersion: r.official_version,
    officialSources: parseJsonCol<OfficialSource[]>(r.official_sources, []),
    probeEnabled: Boolean(r.probe_enabled),
    homeVisible: Boolean(r.home_visible),
    displayOrder: Number(r.display_order),
    externalSourceKeys: parseJsonCol<ExternalSourceKeys | null>(
      r.external_source_keys,
      null
    ),
    externalSync: syncStatus ?? DEFAULT_SYNC_STATUS,
    revision: Number(r.revision),
  };
}

export function inferDefaultProtocols(modelId: string, vendor: string): ProtocolKey[] {
  const v = vendor.toLowerCase();
  const id = modelId.toLowerCase();
  if (v.includes("anthropic") || id.includes("claude")) {
    return ["anthropicNative"];
  }
  if (v.includes("google") || id.includes("gemini")) {
    return ["geminiNative"];
  }
  return ["openaiChat"];
}

export function buildActiveConfigSnapshot(params: {
  configVersion: number;
  stationId: string;
  stationSlug: string;
  modelId: string;
  apiModel: string;
  protocols: ProtocolKey[];
  apiBaseUrl: string;
  apiRoutes: unknown;
  verifiedHost: string;
  secretRef: string;
}): ActiveConfigSnapshot {
  const relayRoutes: Record<ProtocolKey, string> = {
    ...DEFAULT_PROTOCOL_ROUTES,
    ...parseJsonCol<Partial<Record<ProtocolKey, string>>>(params.apiRoutes, {}),
  };
  return {
    formatVersion: 2,
    configVersion: params.configVersion,
    stationId: params.stationId,
    stationSlug: params.stationSlug,
    modelId: params.modelId,
    apiModel: params.apiModel,
    protocols: params.protocols,
    relay: {
      baseUrl: params.apiBaseUrl,
      routes: relayRoutes,
      boundHost: params.verifiedHost,
      secretRef: params.secretRef,
    },
  };
}

function formatDecimalPrice(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

export function stationSecretModelId(slot: StationConfigSlot): string {
  return `vendor:${slot}`;
}

export function resolveEffectiveBaseUrl(params: {
  modelVendor: string;
  stationApiBaseUrlsRaw: unknown;
}): { baseUrl: string; host: string; source: StationConfigSlot } | null {
  const urls = parseJsonCol<StationApiBaseUrls>(params.stationApiBaseUrlsRaw, {});
  const vendorKey = normalizeStationVendorKey(params.modelVendor);
  const slots: StationConfigSlot[] = vendorKey ? [vendorKey, "default"] : ["default"];
  for (const slot of slots) {
    const raw = urls[slot];
    if (typeof raw !== "string" || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      return {
        baseUrl: raw.trim().replace(/\/+$/, ""),
        host: parsed.host.toLowerCase(),
        source: slot,
      };
    } catch {
      continue;
    }
  }
  return null;
}

export function resolveEffectiveRelaySecret(params: {
  stationId: string;
  modelId: string;
  modelVendor: string;
  modelSecretRef: string | null | undefined;
  stationApiKeysRaw: unknown;
}): { secretRef: string; owner: SecretOwner; source: "model" | StationConfigSlot } | null {
  if (params.modelSecretRef) {
    return {
      secretRef: params.modelSecretRef,
      owner: { stationId: params.stationId, modelId: params.modelId },
      source: "model",
    };
  }
  const stationRefs = parseJsonCol<StationApiKeys>(params.stationApiKeysRaw, {});
  const vendorKey = normalizeStationVendorKey(params.modelVendor);
  const slots: StationConfigSlot[] = vendorKey ? [vendorKey, "default"] : ["default"];
  for (const slot of slots) {
    const ref = stationRefs[slot];
    if (typeof ref === "string" && ref.trim().length > 0) {
      return {
        secretRef: ref,
        owner: {
          stationId: params.stationId,
          modelId: stationSecretModelId(slot),
        },
        source: slot,
      };
    }
  }
  return null;
}

async function decryptStationApiKeys(
  stationId: string,
  rawRefs: unknown
): Promise<StationApiKeys> {
  const refs = parseJsonCol<StationApiKeys>(rawRefs, {});
  const out: StationApiKeys = {};
  for (const slot of STATION_CONFIG_SLOTS) {
    const ref = refs[slot];
    if (!ref) continue;
    try {
      out[slot] = await getSecretStore().getSecret(ref, {
        stationId,
        modelId: stationSecretModelId(slot),
      });
    } catch {
      // ignore undecryptable ref
    }
  }
  return out;
}

function parseStationApiBaseUrlsInput(raw: unknown): StationApiBaseUrls {
  if (raw === null || raw === undefined) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "apiBaseUrls 必须为对象", {
      apiBaseUrls: "API Base URL 必须为对象",
    });
  }
  const obj = raw as Record<string, unknown>;
  const out: StationApiBaseUrls = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!STATION_CONFIG_SLOTS.includes(k as StationConfigSlot)) {
      throw new ApiError(422, "VALIDATION_ERROR", `不支持的 URL 键: ${k}`, {
        apiBaseUrls: "仅支持 default / openai / anthropic / google",
      });
    }
    if (v === null || v === undefined) continue;
    if (typeof v !== "string") {
      throw new ApiError(422, "VALIDATION_ERROR", `${k} API Base URL 必须为字符串`, {
        [`apiBaseUrls.${k}`]: "API Base URL 必须为字符串",
      });
    }
    const trimmed = v.trim();
    if (!trimmed) continue;
    try {
      out[k as StationConfigSlot] = validateEndpointBaseUrl(trimmed).baseUrl;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "URL 格式无效";
      throw new ApiError(422, "VALIDATION_ERROR", msg, {
        [`apiBaseUrls.${k}`]: msg,
      });
    }
  }
  return out;
}

function parseStationApiKeysInput(raw: unknown): StationApiKeys {
  if (raw === null || raw === undefined) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "apiKeys 必须为对象", {
      apiKeys: "API Key 必须为对象",
    });
  }
  const obj = raw as Record<string, unknown>;
  const out: StationApiKeys = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!STATION_CONFIG_SLOTS.includes(k as StationConfigSlot)) {
      throw new ApiError(422, "VALIDATION_ERROR", `不支持的 API Key 键: ${k}`, {
        apiKeys: "仅支持 default / openai / anthropic / google",
      });
    }
    if (v === null || v === undefined) continue;
    if (typeof v !== "string") {
      throw new ApiError(422, "VALIDATION_ERROR", `${k} API Key 必须为字符串`, {
        [`apiKeys.${k}`]: "API Key 必须为字符串",
      });
    }
    const trimmed = v.trim();
    if (trimmed) out[k as StationConfigSlot] = trimmed;
  }
  return out;
}

async function decryptStationModelApiKey(
  secretRef: string | null,
  stationId: string,
  modelId: string
): Promise<string | null> {
  if (!secretRef) return null;
  try {
    return await getSecretStore().getSecret(secretRef, { stationId, modelId });
  } catch {
    return null;
  }
}

async function loadStationModelsForStation(
  stationId: string,
  stationApiKeysRaw: unknown,
  conn?: PoolConnection
): Promise<StationModelAdmin[]> {
  const sql = `SELECT
      m.id AS model_id,
      m.api_model,
      m.display_name,
      m.vendor,
      m.probe_enabled,
      sm.protocols,
      sm.relay_secret_ref,
      sm.input_price,
      sm.output_price,
      sm.cache_input_price,
      sm.enabled,
      sm.config_version
    FROM models m
    LEFT JOIN station_models sm
      ON sm.model_id = m.id AND sm.station_id = ?
    ORDER BY m.display_order ASC, m.id ASC`;
  const rows = conn
    ? await connRows<CatalogStationModelJoinRow>(conn, sql, [stationId])
    : await queryRows<CatalogStationModelJoinRow>(sql, [stationId]);

  return Promise.all(
    rows.map(async (r) => {
      const parsedProtocols = parseJsonCol<ProtocolKey[]>(r.protocols, []);
      const apiKey = await decryptStationModelApiKey(
        r.relay_secret_ref,
        stationId,
        r.model_id
      );
      const effective = resolveEffectiveRelaySecret({
        stationId,
        modelId: r.model_id,
        modelVendor: r.vendor,
        modelSecretRef: r.relay_secret_ref,
        stationApiKeysRaw,
      });
      return {
        stationId,
        modelId: r.model_id,
        apiModel: r.api_model,
        displayName: r.display_name,
        vendor: r.vendor,
        probeEnabled: Boolean(r.probe_enabled),
        protocols:
          parsedProtocols.length > 0
            ? parsedProtocols
            : inferDefaultProtocols(r.model_id, r.vendor),
        configured: Boolean(effective),
        apiKey,
        inputPrice: formatDecimalPrice(r.input_price),
        outputPrice: formatDecimalPrice(r.output_price),
        cacheInputPrice: formatDecimalPrice(r.cache_input_price),
        enabled: Boolean(r.enabled),
        configVersion: Number(r.config_version ?? 0),
      };
    })
  );
}

function toStationAdmin(
  r: StationRow,
  mappings?: StationModelAdmin[],
  apiKeys?: StationApiKeys
): StationAdmin {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    websiteUrl: r.website_url,
    pricingUrl: r.pricing_url,
    channelType: r.channel_type,
    channelLabel: r.channel_label,
    summary: r.summary,
    highlights: parseJsonCol<string[]>(r.highlights, []),
    sourceKind: r.source_kind,
    priceCurrency: r.price_currency === "CNY" ? "CNY" : "USD",
    apiBaseUrls: parseJsonCol<StationApiBaseUrls>(r.api_base_urls, {}),
    apiRoutes: parseJsonCol<Partial<Record<ProtocolKey, string>>>(
      r.api_routes,
      {}
    ),
    ...(apiKeys ? { apiKeys } : {}),
    enabled: Boolean(r.enabled),
    pinOrder:
      r.pin_order === null || r.pin_order === undefined
        ? null
        : Number(r.pin_order),
    revision: Number(r.revision),
    ...(mappings ? { mappings } : {}),
  };
}

function parseHighlights(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "highlights 必须为字符串数组");
  }
  return raw
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter((x) => x.length > 0);
}

export async function listModels(): Promise<ModelAdmin[]> {
  const rows = await queryRows<ModelRow>(
    `SELECT id, api_model, display_name, short_name, vendor, official_version, official_sources,
            probe_enabled, home_visible, display_order, external_source_keys, revision
     FROM models ORDER BY display_order ASC, id ASC`
  );
  const parsed = rows.map((r) => ({
    id: r.id,
    externalSourceKeys: parseJsonCol<ExternalSourceKeys | null>(
      r.external_source_keys,
      null
    ),
  }));
  const syncMap = await loadModelExternalSyncStatuses(parsed);
  return rows.map((r) => toModelAdmin(r, syncMap[r.id]));
}

export async function createModel(input: Record<string, unknown>): Promise<ModelAdmin> {
  const id = validateModelId(input.id);
  const apiModel =
    typeof input.apiModel === "string" && input.apiModel.trim()
      ? validateApiModel(input.apiModel)
      : id;
  const displayName = requireNonEmptyString(input.displayName, "displayName", "显示名");
  const shortName = requireNonEmptyString(input.shortName, "shortName", "简称");
  const vendor = requireNonEmptyString(input.vendor, "vendor", "厂商");
  const officialVersion =
    typeof input.officialVersion === "string" && input.officialVersion.trim()
      ? input.officialVersion.trim()
      : null;
  const officialSources = validateOfficialSources(input.officialSources);

  if (input.probeEnabled !== undefined && typeof input.probeEnabled !== "boolean") {
    throw new ApiError(422, "VALIDATION_ERROR", "probeEnabled 必须为布尔值");
  }
  if (input.homeVisible !== undefined && typeof input.homeVisible !== "boolean") {
    throw new ApiError(422, "VALIDATION_ERROR", "homeVisible 必须为布尔值");
  }
  const probeEnabled = input.probeEnabled === true;
  const homeVisible = input.homeVisible === true;
  const displayOrder =
    input.displayOrder !== undefined
      ? validateDisplayOrder(input.displayOrder)
      : 100;
  const externalSourceKeys = validateExternalSourceKeysApi(
    input.externalSourceKeys,
    vendor
  );

  await execSql(
    `INSERT INTO models (
       id, api_model, display_name, short_name, vendor, official_version, official_sources,
       probe_enabled, home_visible, display_order, external_source_keys, revision
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      id,
      apiModel,
      displayName,
      shortName,
      vendor,
      officialVersion,
      JSON.stringify(officialSources),
      probeEnabled ? 1 : 0,
      homeVisible ? 1 : 0,
      displayOrder,
      externalSourceKeys ? JSON.stringify(externalSourceKeys) : null,
    ]
  );

  return {
    id,
    apiModel,
    displayName,
    shortName,
    vendor,
    officialVersion,
    officialSources,
    probeEnabled,
    homeVisible,
    displayOrder,
    externalSourceKeys,
    externalSync: DEFAULT_SYNC_STATUS,
    revision: 1,
  };
}

export async function updateModel(
  modelId: string,
  input: Record<string, unknown>
): Promise<ModelAdmin> {
  const expectedRevision = Number(input.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "expectedRevision 必填");
  }
  if (input.id !== undefined && input.id !== modelId) {
    throw new ApiError(422, "MODEL_ID_IMMUTABLE", "模型内部主键 ID 不可修改，请修改 apiModel", {
      id: "内部主键不可修改",
    });
  }

  return withTransaction(async (conn) => {
    const curRows = await connRows<ModelRow>(
      conn,
      `SELECT id, api_model, display_name, short_name, vendor, official_version, official_sources,
              probe_enabled, home_visible, display_order, external_source_keys, revision
       FROM models WHERE id = ? FOR UPDATE`,
      [modelId]
    );
    if (curRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "模型不存在");
    }
    const cur = curRows[0];
    if (Number(cur.revision) !== expectedRevision) {
      throw new ApiError(409, "REVISION_CONFLICT", "模型版本冲突，请刷新重试");
    }

    const apiModel =
      input.apiModel !== undefined
        ? validateApiModel(input.apiModel)
        : cur.api_model;
    const displayName =
      input.displayName !== undefined
        ? requireNonEmptyString(input.displayName, "displayName", "显示名")
        : cur.display_name;
    const shortName =
      input.shortName !== undefined
        ? requireNonEmptyString(input.shortName, "shortName", "简称")
        : cur.short_name;
    const vendor =
      input.vendor !== undefined
        ? requireNonEmptyString(input.vendor, "vendor", "厂商")
        : cur.vendor;
    const officialVersion =
      input.officialVersion !== undefined
        ? typeof input.officialVersion === "string" && input.officialVersion.trim()
          ? input.officialVersion.trim()
          : null
        : cur.official_version;
    const officialSources =
      input.officialSources !== undefined
        ? validateOfficialSources(input.officialSources)
        : parseJsonCol<OfficialSource[]>(cur.official_sources, []);

    if (input.probeEnabled !== undefined && typeof input.probeEnabled !== "boolean") {
      throw new ApiError(422, "VALIDATION_ERROR", "probeEnabled 必须为布尔值");
    }
    if (input.homeVisible !== undefined && typeof input.homeVisible !== "boolean") {
      throw new ApiError(422, "VALIDATION_ERROR", "homeVisible 必须为布尔值");
    }
    const probeEnabled =
      input.probeEnabled !== undefined
        ? (input.probeEnabled as boolean)
        : Boolean(cur.probe_enabled);
    const homeVisible =
      input.homeVisible !== undefined
        ? (input.homeVisible as boolean)
        : Boolean(cur.home_visible);
    const displayOrder =
      input.displayOrder !== undefined
        ? validateDisplayOrder(input.displayOrder)
        : Number(cur.display_order);

    const curKeys = parseJsonCol<ExternalSourceKeys | null>(
      cur.external_source_keys,
      null
    );
    const externalSourceKeys =
      input.externalSourceKeys !== undefined
        ? validateExternalSourceKeysApi(input.externalSourceKeys, vendor)
        : input.vendor !== undefined
          ? validateExternalSourceKeysApi(curKeys, vendor)
          : curKeys;

    const res = await connExec(
      conn,
      `UPDATE models
       SET api_model = ?, display_name = ?, short_name = ?, vendor = ?,
           official_version = ?, official_sources = ?,
           probe_enabled = ?, home_visible = ?, display_order = ?,
           external_source_keys = ?, revision = revision + 1
       WHERE id = ? AND revision = ?`,
      [
        apiModel,
        displayName,
        shortName,
        vendor,
        officialVersion,
        JSON.stringify(officialSources),
        probeEnabled ? 1 : 0,
        homeVisible ? 1 : 0,
        displayOrder,
        externalSourceKeys ? JSON.stringify(externalSourceKeys) : null,
        modelId,
        expectedRevision,
      ]
    );
    if (res.affectedRows !== 1) {
      throw new ApiError(409, "REVISION_CONFLICT", "模型版本冲突，请刷新重试");
    }

    const updated = await connRows<ModelRow>(
      conn,
      `SELECT id, api_model, display_name, short_name, vendor, official_version, official_sources,
              probe_enabled, home_visible, display_order, external_source_keys, revision
       FROM models WHERE id = ?`,
      [modelId]
    );
    const syncMap = await loadModelExternalSyncStatuses([
      { id: modelId, externalSourceKeys },
    ]);
    return toModelAdmin(updated[0], syncMap[modelId]);
  });
}

export async function reorderModels(rawIds: unknown): Promise<ModelAdmin[]> {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "modelIds 必须为非空数组");
  }
  const ids: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== "string" || !item.trim() || ids.includes(item.trim())) {
      throw new ApiError(422, "VALIDATION_ERROR", "modelIds 包含无效或重复 ID");
    }
    ids.push(item.trim());
  }

  await withTransaction(async (conn) => {
    for (let i = 0; i < ids.length; i++) {
      await connExec(
        conn,
        `UPDATE models SET display_order = ?, revision = revision + 1 WHERE id = ?`,
        [(i + 1) * 10, ids[i]]
      );
    }
  });
  return listModels();
}

/* ============================= STATIONS ============================= */

export async function listStations(): Promise<StationAdmin[]> {
  const rows = await queryRows<StationRow>(
    `SELECT * FROM stations
     ORDER BY (pin_order IS NULL) ASC, pin_order ASC, name ASC, slug ASC`
  );
  return rows.map((r) => toStationAdmin(r));
}

export async function getStation(id: string): Promise<StationAdmin> {
  const stRows = await queryRows<StationRow>(`SELECT * FROM stations WHERE id = ?`, [
    id,
  ]);
  if (stRows.length === 0) {
    throw new ApiError(404, "NOT_FOUND", "站点不存在");
  }
  const st = stRows[0];
  const [apiKeys, mappings] = await Promise.all([
    decryptStationApiKeys(id, st.api_keys),
    loadStationModelsForStation(id, st.api_keys),
  ]);
  return toStationAdmin(st, mappings, apiKeys);
}

function parsePriceCurrency(val: unknown): PriceCurrency {
  const s = typeof val === "string" ? val.trim().toUpperCase() : "";
  if (s !== "USD" && s !== "CNY") {
    throw new ApiError(422, "VALIDATION_ERROR", "币种仅支持 USD 或 CNY", {
      priceCurrency: "请选择 USD 或 CNY",
    });
  }
  return s;
}

export async function createStation(
  input: Record<string, unknown>
): Promise<StationAdmin> {
  const slug = validateSlug(input.slug);
  const name = requireNonEmptyString(input.name, "name", "站名");
  const websiteUrl = validatePublicHttpUrl(input.websiteUrl, "websiteUrl");
  const pricingUrl = validatePublicHttpUrl(input.pricingUrl, "pricingUrl");
  const channelType = validateChannelType(input.channelType ?? "hybrid");
  const channelLabel =
    typeof input.channelLabel === "string" && input.channelLabel.trim()
      ? input.channelLabel.trim()
      : null;
  const summary =
    typeof input.summary === "string" && input.summary.trim()
      ? input.summary.trim()
      : null;
  const highlights = parseHighlights(input.highlights);
  const sourceKind = validateSourceKind(input.sourceKind ?? "editor");
  const priceCurrency = parsePriceCurrency(input.priceCurrency ?? "USD");

  const apiBaseUrls = parseStationApiBaseUrlsInput(input.apiBaseUrls);
  const hasAnyUrl = Object.keys(apiBaseUrls).length > 0;
  const apiRoutes: Partial<Record<ProtocolKey, string>> = hasAnyUrl
    ? validateEndpointRoutes(input.apiRoutes ?? DEFAULT_PROTOCOL_ROUTES)
    : {};
  const desiredApiKeys = parseStationApiKeysInput(input.apiKeys);

  const id = crypto.randomUUID();
  await withTransaction(async (conn) => {
    await connExec(
      conn,
      `INSERT INTO stations (
         id, slug, name, website_url, pricing_url, channel_type, channel_label,
         summary, highlights, source_kind, price_currency, api_base_urls, api_routes,
         api_keys, enabled, revision
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 1)`,
      [
        id,
        slug,
        name,
        websiteUrl,
        pricingUrl,
        channelType,
        channelLabel,
        summary,
        JSON.stringify(highlights),
        sourceKind,
        priceCurrency,
        hasAnyUrl ? JSON.stringify(apiBaseUrls) : null,
        hasAnyUrl ? JSON.stringify(apiRoutes) : null,
      ]
    );

    const apiKeyRefs: StationApiKeys = {};
    for (const slot of STATION_CONFIG_SLOTS) {
      const key = desiredApiKeys[slot];
      if (!key) continue;
      apiKeyRefs[slot] = await getSecretStore().putSecret(
        key,
        { stationId: id, modelId: stationSecretModelId(slot) },
        conn
      );
    }
    if (Object.keys(apiKeyRefs).length > 0) {
      await connExec(
        conn,
        `UPDATE stations SET api_keys = ? WHERE id = ?`,
        [JSON.stringify(apiKeyRefs), id]
      );
    }
  });

  return {
    id,
    slug,
    name,
    websiteUrl,
    pricingUrl,
    channelType,
    channelLabel,
    summary,
    highlights,
    sourceKind,
    priceCurrency,
    apiBaseUrls,
    apiRoutes,
    apiKeys: desiredApiKeys,
    enabled: false,
    pinOrder: null,
    revision: 1,
    mappings: [],
  };
}

export async function updateStation(
  id: string,
  input: Record<string, unknown>
): Promise<StationAdmin> {
  const expectedRevision = Number(input.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "expectedRevision 必填");
  }

  await withTransaction(async (conn) => {
    const curRows = await connRows<StationRow>(
      conn,
      `SELECT * FROM stations WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (curRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "站点不存在");
    }
    const cur = curRows[0];
    if (Number(cur.revision) !== expectedRevision) {
      throw new ApiError(409, "REVISION_CONFLICT", "站点版本冲突，请刷新重试");
    }

    if (input.slug !== undefined && input.slug !== cur.slug) {
      throw new ApiError(422, "SLUG_IMMUTABLE", "已有站点的 slug 不可修改");
    }

    const name =
      input.name !== undefined
        ? requireNonEmptyString(input.name, "name", "站名")
        : cur.name;
    const websiteUrl =
      input.websiteUrl !== undefined
        ? validatePublicHttpUrl(input.websiteUrl, "websiteUrl")
        : cur.website_url;
    const pricingUrl =
      input.pricingUrl !== undefined
        ? validatePublicHttpUrl(input.pricingUrl, "pricingUrl")
        : cur.pricing_url;
    const channelType =
      input.channelType !== undefined
        ? validateChannelType(input.channelType)
        : cur.channel_type;
    const channelLabel =
      input.channelLabel !== undefined
        ? typeof input.channelLabel === "string" && input.channelLabel.trim()
          ? input.channelLabel.trim()
          : null
        : cur.channel_label;
    const summary =
      input.summary !== undefined
        ? typeof input.summary === "string" && input.summary.trim()
          ? input.summary.trim()
          : null
        : cur.summary;
    const highlights =
      input.highlights !== undefined
        ? parseHighlights(input.highlights)
        : parseJsonCol<string[]>(cur.highlights, []);
    const sourceKind =
      input.sourceKind !== undefined
        ? validateSourceKind(input.sourceKind)
        : cur.source_kind;
    const priceCurrency =
      input.priceCurrency !== undefined
        ? parsePriceCurrency(input.priceCurrency)
        : cur.price_currency === "CNY"
          ? "CNY"
          : "USD";

    const hasApiBaseUrlsField =
      "apiBaseUrls" in input && input.apiBaseUrls !== undefined;
    const curApiBaseUrls = parseJsonCol<StationApiBaseUrls>(cur.api_base_urls, {});
    const nextApiBaseUrls = hasApiBaseUrlsField
      ? parseStationApiBaseUrlsInput(input.apiBaseUrls)
      : curApiBaseUrls;
    const hasAnyUrl = Object.keys(nextApiBaseUrls).length > 0;

    let apiRoutes = parseJsonCol<Partial<Record<ProtocolKey, string>>>(
      cur.api_routes,
      {}
    );
    if (!hasAnyUrl) {
      apiRoutes = {};
    } else if (input.apiRoutes !== undefined) {
      apiRoutes = validateEndpointRoutes(input.apiRoutes);
    } else if (Object.keys(apiRoutes).length === 0) {
      apiRoutes = { ...DEFAULT_PROTOCOL_ROUTES };
    }

    const hasApiKeysField = "apiKeys" in input && input.apiKeys !== undefined;
    const curApiKeyRefs = parseJsonCol<StationApiKeys>(cur.api_keys, {});
    let nextApiKeyRefs: StationApiKeys = { ...curApiKeyRefs };

    if (hasApiKeysField) {
      const desired = parseStationApiKeysInput(input.apiKeys);
      const curPlain = await decryptStationApiKeys(id, cur.api_keys);
      nextApiKeyRefs = {};
      for (const slot of STATION_CONFIG_SLOTS) {
        const nextVal = desired[slot];
        if (!nextVal) continue;
        if (nextVal === curPlain[slot] && curApiKeyRefs[slot]) {
          nextApiKeyRefs[slot] = curApiKeyRefs[slot];
        } else {
          nextApiKeyRefs[slot] = await getSecretStore().putSecret(
            nextVal,
            { stationId: id, modelId: stationSecretModelId(slot) },
            conn
          );
        }
      }
    }

    const serializedApiBaseUrls = hasAnyUrl ? JSON.stringify(nextApiBaseUrls) : null;
    const serializedApiKeys =
      Object.keys(nextApiKeyRefs).length > 0 ? JSON.stringify(nextApiKeyRefs) : null;

    const res = await connExec(
      conn,
      `UPDATE stations
       SET name = ?, website_url = ?, pricing_url = ?, channel_type = ?, channel_label = ?,
           summary = ?, highlights = ?, source_kind = ?, price_currency = ?,
           api_base_urls = ?, api_routes = ?, api_keys = ?,
           revision = revision + 1
       WHERE id = ? AND revision = ?`,
      [
        name,
        websiteUrl,
        pricingUrl,
        channelType,
        channelLabel,
        summary,
        JSON.stringify(highlights),
        sourceKind,
        priceCurrency,
        serializedApiBaseUrls,
        hasAnyUrl ? JSON.stringify(apiRoutes) : null,
        serializedApiKeys,
        id,
        expectedRevision,
      ]
    );
    if (res.affectedRows !== 1) {
      throw new ApiError(409, "REVISION_CONFLICT", "站点版本冲突，请刷新重试");
    }

    if (hasApiBaseUrlsField || hasApiKeysField) {
      const enabledRows = await connRows<
        RowDataPacket & {
          model_id: string;
          vendor: string;
          relay_secret_ref: string | null;
        }
      >(
        conn,
        `SELECT sm.model_id, m.vendor, sm.relay_secret_ref
         FROM station_models sm
         JOIN models m ON m.id = sm.model_id
         WHERE sm.station_id = ? AND sm.enabled = 1`,
        [id]
      );
      const toDisable = enabledRows
        .filter((r) => {
          const hasUrl = Boolean(
            resolveEffectiveBaseUrl({
              modelVendor: r.vendor,
              stationApiBaseUrlsRaw: nextApiBaseUrls,
            })
          );
          const hasKey = Boolean(
            resolveEffectiveRelaySecret({
              stationId: id,
              modelId: r.model_id,
              modelVendor: r.vendor,
              modelSecretRef: r.relay_secret_ref,
              stationApiKeysRaw: nextApiKeyRefs,
            })
          );
          return !hasUrl || !hasKey;
        })
        .map((r) => r.model_id);
      if (toDisable.length > 0) {
        await connExec(
          conn,
          `UPDATE station_models
           SET enabled = 0, config_version = config_version + 1
           WHERE station_id = ? AND model_id IN (${toDisable.map(() => "?").join(",")})`,
          [id, ...toDisable]
        );
      }
    }
  });

  return getStation(id);
}

export async function setStationEnabled(
  id: string,
  input: Record<string, unknown>
): Promise<StationAdmin> {
  const expectedRevision = Number(input.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new ApiError(422, "VALIDATION_ERROR", "expectedRevision 必填");
  }
  if (typeof input.enabled !== "boolean") {
    throw new ApiError(422, "VALIDATION_ERROR", "enabled 必须为布尔值");
  }
  const enabled: boolean = input.enabled;

  return withTransaction(async (conn) => {
    const curRows = await connRows<StationRow>(
      conn,
      `SELECT * FROM stations WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (curRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "站点不存在");
    }
    const cur = curRows[0];
    if (Number(cur.revision) !== expectedRevision) {
      throw new ApiError(409, "REVISION_CONFLICT", "站点版本冲突");
    }

    if (enabled) {
      const urls = parseJsonCol<StationApiBaseUrls>(cur.api_base_urls, {});
      if (Object.values(urls).every((v) => !v)) {
        throw new ApiError(
          422,
          "MISSING_ENDPOINT",
          "启用站点前须至少配置一个 API Base URL"
        );
      }
    }

    const res = await connExec(
      conn,
      `UPDATE stations SET enabled = ?, revision = revision + 1 WHERE id = ? AND revision = ?`,
      [enabled ? 1 : 0, id, expectedRevision]
    );
    if (res.affectedRows !== 1) {
      throw new ApiError(409, "REVISION_CONFLICT", "站点版本冲突");
    }

    const updated = await connRows<StationRow>(
      conn,
      `SELECT * FROM stations WHERE id = ?`,
      [id]
    );
    return toStationAdmin(updated[0]);
  });
}

export async function setStationPinned(
  id: string,
  input: Record<string, unknown>
): Promise<StationAdmin[]> {
  if (typeof input.pinned !== "boolean") {
    throw new ApiError(422, "VALIDATION_ERROR", "pinned 必须为布尔值");
  }
  const pinned: boolean = input.pinned;

  await withTransaction(async (conn) => {
    const curRows = await connRows<StationRow>(
      conn,
      `SELECT id, pin_order FROM stations WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (curRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "站点不存在");
    }

    if (pinned) {
      await connExec(
        conn,
        `UPDATE stations SET pin_order = pin_order + 1 WHERE pin_order IS NOT NULL AND id <> ?`,
        [id]
      );
      await connExec(
        conn,
        `UPDATE stations SET pin_order = 1, revision = revision + 1 WHERE id = ?`,
        [id]
      );
    } else {
      await connExec(
        conn,
        `UPDATE stations SET pin_order = NULL, revision = revision + 1 WHERE id = ?`,
        [id]
      );
      const rest = await connRows<RowDataPacket & { id: string }>(
        conn,
        `SELECT id FROM stations WHERE pin_order IS NOT NULL ORDER BY pin_order ASC, id ASC FOR UPDATE`
      );
      for (let i = 0; i < rest.length; i++) {
        await connExec(conn, `UPDATE stations SET pin_order = ? WHERE id = ?`, [
          i + 1,
          rest[i].id,
        ]);
      }
    }
  });

  return listStations();
}

export async function reorderPinnedStations(
  rawIds: unknown
): Promise<StationAdmin[]> {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "stationIds 必须为非空数组");
  }
  const ids: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== "string" || !item.trim() || ids.includes(item.trim())) {
      throw new ApiError(422, "VALIDATION_ERROR", "stationIds 包含无效或重复 ID");
    }
    ids.push(item.trim());
  }

  await withTransaction(async (conn) => {
    const pinnedRows = await connRows<RowDataPacket & { id: string }>(
      conn,
      `SELECT id FROM stations WHERE pin_order IS NOT NULL FOR UPDATE`
    );
    const pinnedSet = new Set(pinnedRows.map((r) => r.id));
    if (ids.some((id) => !pinnedSet.has(id))) {
      throw new ApiError(422, "VALIDATION_ERROR", "仅支持对已置顶的站点进行排序");
    }
    for (let i = 0; i < ids.length; i++) {
      await connExec(
        conn,
        `UPDATE stations SET pin_order = ?, revision = revision + 1 WHERE id = ?`,
        [i + 1, ids[i]]
      );
    }
  });

  return listStations();
}

/* ============================= STATION_MODELS ============================= */

function parseStationModelPrice(input: Record<string, unknown>): {
  provided: boolean;
  inputPrice: string | null;
  outputPrice: string | null;
  cacheInputPrice: string | null;
} {
  const hasAnyKey =
    "inputPrice" in input ||
    "outputPrice" in input ||
    "cacheInputPrice" in input;
  if (!hasAnyKey) {
    return {
      provided: false,
      inputPrice: null,
      outputPrice: null,
      cacheInputPrice: null,
    };
  }

  const rawIn =
    input.inputPrice !== null && input.inputPrice !== undefined
      ? String(input.inputPrice).trim()
      : "";
  const rawOut =
    input.outputPrice !== null && input.outputPrice !== undefined
      ? String(input.outputPrice).trim()
      : "";
  const rawCacheIn =
    input.cacheInputPrice !== null && input.cacheInputPrice !== undefined
      ? String(input.cacheInputPrice).trim()
      : "";

  if (!rawIn && !rawOut && !rawCacheIn) {
    return {
      provided: true,
      inputPrice: null,
      outputPrice: null,
      cacheInputPrice: null,
    };
  }

  const inNum = Number(rawIn);
  const outNum = Number(rawOut);
  if (!rawIn || !Number.isFinite(inNum) || inNum < 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "输入单价必须为非负数字", {
      inputPrice: "请输入有效的非负数字",
    });
  }
  if (!rawOut || !Number.isFinite(outNum) || outNum < 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "输出单价必须为非负数字", {
      outputPrice: "请输入有效的非负数字",
    });
  }
  if (rawCacheIn) {
    const cacheInNum = Number(rawCacheIn);
    if (!Number.isFinite(cacheInNum) || cacheInNum < 0) {
      throw new ApiError(422, "VALIDATION_ERROR", "输入缓存单价必须为非负数字", {
        cacheInputPrice: "请输入有效的非负数字",
      });
    }
  }

  return {
    provided: true,
    inputPrice: rawIn,
    outputPrice: rawOut,
    cacheInputPrice: rawCacheIn || null,
  };
}

export async function upsertStationModel(
  stationId: string,
  modelId: string,
  input: Record<string, unknown>
): Promise<StationModelAdmin> {
  const expectedVersion =
    input.expectedVersion !== undefined ? Number(input.expectedVersion) : undefined;
  if (
    expectedVersion !== undefined &&
    (!Number.isInteger(expectedVersion) || expectedVersion < 0)
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "expectedVersion 必须为非负整数");
  }

  let explicitProtocols: ProtocolKey[] | null = null;
  if (input.protocols !== undefined) {
    if (!Array.isArray(input.protocols) || input.protocols.length === 0) {
      throw new ApiError(422, "VALIDATION_ERROR", "至少选择一个协议", {
        protocols: "协议列表不能为空",
      });
    }
    explicitProtocols = [];
    for (const p of input.protocols) {
      if (typeof p !== "string" || !PROTOCOL_KEYS.includes(p as ProtocolKey)) {
        throw new ApiError(422, "VALIDATION_ERROR", `无效协议: ${String(p)}`);
      }
      if (!explicitProtocols.includes(p as ProtocolKey)) {
        explicitProtocols.push(p as ProtocolKey);
      }
    }
  }

  const priceParsed = parseStationModelPrice(input);
  const hasApiKeyField = "apiKey" in input && input.apiKey !== undefined;
  let desiredApiKey: string | null = null;
  if (hasApiKeyField) {
    if (input.apiKey !== null && typeof input.apiKey !== "string") {
      throw new ApiError(422, "VALIDATION_ERROR", "API Key 必须为字符串", {
        apiKey: "API Key 必须为字符串",
      });
    }
    const trimmed = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    desiredApiKey = trimmed.length > 0 ? trimmed : null;
  }

  return withTransaction(async (conn) => {
    const stRows = await connRows<StationRow>(
      conn,
      `SELECT * FROM stations WHERE id = ?`,
      [stationId]
    );
    if (stRows.length === 0) throw new ApiError(404, "NOT_FOUND", "站点不存在");
    const st = stRows[0];

    const mdRows = await connRows<ModelRow>(
      conn,
      `SELECT * FROM models WHERE id = ?`,
      [modelId]
    );
    if (mdRows.length === 0) throw new ApiError(404, "NOT_FOUND", "模型不存在");
    const md = mdRows[0];

    const curRows = await connRows<StationModelRow>(
      conn,
      `SELECT * FROM station_models WHERE station_id = ? AND model_id = ? FOR UPDATE`,
      [stationId, modelId]
    );
    const cur = curRows[0] ?? null;

    if (expectedVersion !== undefined) {
      const actualVer = cur ? Number(cur.config_version) : 0;
      if (actualVer !== expectedVersion) {
        throw new ApiError(409, "VERSION_CONFLICT", "配置版本冲突，请刷新重试");
      }
    }

    const protocols =
      explicitProtocols ??
      (cur ? parseJsonCol<ProtocolKey[]>(cur.protocols, []) : []);
    const finalProtocols =
      protocols.length > 0 ? protocols : inferDefaultProtocols(md.id, md.vendor);

    const curPlainKey = cur
      ? await decryptStationModelApiKey(cur.relay_secret_ref, stationId, modelId)
      : null;

    let nextSecretRef: string | null = cur?.relay_secret_ref ?? null;
    let nextEnabled = cur ? Boolean(cur.enabled) : false;
    let resolvedApiKey: string | null = curPlainKey;

    const stationFallback = resolveEffectiveRelaySecret({
      stationId,
      modelId,
      modelVendor: md.vendor,
      modelSecretRef: null,
      stationApiKeysRaw: st.api_keys,
    });

    if (hasApiKeyField) {
      if (desiredApiKey === null) {
        nextSecretRef = null;
        if (!stationFallback) nextEnabled = false;
        resolvedApiKey = null;
      } else if (desiredApiKey !== curPlainKey || !cur?.relay_secret_ref) {
        nextSecretRef = await getSecretStore().putSecret(
          desiredApiKey,
          { stationId, modelId },
          conn
        );
        resolvedApiKey = desiredApiKey;
      }
    }

    const nextInputPrice = priceParsed.provided
      ? priceParsed.inputPrice
      : formatDecimalPrice(cur?.input_price);
    const nextOutputPrice = priceParsed.provided
      ? priceParsed.outputPrice
      : formatDecimalPrice(cur?.output_price);
    const nextCacheInputPrice = priceParsed.provided
      ? priceParsed.cacheInputPrice
      : formatDecimalPrice(cur?.cache_input_price);

    let nextConfigVersion: number;
    if (!cur) {
      nextConfigVersion = 1;
      await connExec(
        conn,
        `INSERT INTO station_models (
           station_id, model_id, protocols, relay_secret_ref,
           input_price, output_price, cache_input_price,
           enabled, config_version
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          stationId,
          modelId,
          JSON.stringify(finalProtocols),
          nextSecretRef,
          nextInputPrice,
          nextOutputPrice,
          nextCacheInputPrice,
          nextEnabled ? 1 : 0,
          nextConfigVersion,
        ]
      );
    } else {
      nextConfigVersion = Number(cur.config_version) + 1;
      await connExec(
        conn,
        `UPDATE station_models
         SET protocols = ?, relay_secret_ref = ?,
             input_price = ?, output_price = ?, cache_input_price = ?,
             enabled = ?, config_version = ?
         WHERE station_id = ? AND model_id = ?`,
        [
          JSON.stringify(finalProtocols),
          nextSecretRef,
          nextInputPrice,
          nextOutputPrice,
          nextCacheInputPrice,
          nextEnabled ? 1 : 0,
          nextConfigVersion,
          stationId,
          modelId,
        ]
      );
    }

    return {
      stationId,
      modelId: md.id,
      apiModel: md.api_model,
      displayName: md.display_name,
      vendor: md.vendor,
      probeEnabled: Boolean(md.probe_enabled),
      protocols: finalProtocols,
      configured: Boolean(nextSecretRef || stationFallback),
      apiKey: resolvedApiKey,
      inputPrice: formatDecimalPrice(nextInputPrice),
      outputPrice: formatDecimalPrice(nextOutputPrice),
      cacheInputPrice: formatDecimalPrice(nextCacheInputPrice),
      enabled: nextEnabled,
      configVersion: nextConfigVersion,
    };
  });
}

export async function applyStationModel(
  stationId: string,
  modelId: string,
  input: Record<string, unknown>
): Promise<{ enabled: boolean; configVersion: number }> {
  const expectedVersion =
    input.expectedVersion !== undefined ? Number(input.expectedVersion) : undefined;
  if (
    expectedVersion !== undefined &&
    (!Number.isInteger(expectedVersion) || expectedVersion < 0)
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "expectedVersion 无效");
  }
  if (typeof input.enabled !== "boolean") {
    throw new ApiError(422, "VALIDATION_ERROR", "enabled 必须为布尔值");
  }
  const enabled: boolean = input.enabled;

  return withTransaction(async (conn) => {
    const stRows = await connRows<StationRow>(
      conn,
      `SELECT * FROM stations WHERE id = ?`,
      [stationId]
    );
    const mdRows = await connRows<ModelRow>(
      conn,
      `SELECT * FROM models WHERE id = ?`,
      [modelId]
    );
    if (stRows.length === 0 || mdRows.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "站点或模型不存在");
    }
    const st = stRows[0];
    const md = mdRows[0];

    const curRows = await connRows<StationModelRow>(
      conn,
      `SELECT * FROM station_models WHERE station_id = ? AND model_id = ? FOR UPDATE`,
      [stationId, modelId]
    );
    const cur = curRows[0] ?? null;
    const actualVer = cur ? Number(cur.config_version) : 0;
    if (expectedVersion !== undefined && actualVer !== expectedVersion) {
      throw new ApiError(409, "VERSION_CONFLICT", "配置版本已更新，请刷新重试");
    }

    if (!enabled) {
      if (!cur) {
        return { enabled: false, configVersion: 0 };
      }
      const nextConfigVersion = Number(cur.config_version) + 1;
      await connExec(
        conn,
        `UPDATE station_models
         SET enabled = 0, config_version = ?
         WHERE station_id = ? AND model_id = ?`,
        [nextConfigVersion, stationId, modelId]
      );
      return { enabled: false, configVersion: nextConfigVersion };
    }

    const effectiveUrl = resolveEffectiveBaseUrl({
      modelVendor: md.vendor,
      stationApiBaseUrlsRaw: st.api_base_urls,
    });
    if (!effectiveUrl) {
      throw new ApiError(
        422,
        "MISSING_ENDPOINT",
        "请先在站点基础资料中配置主 URL 或对应厂商的 API Base URL"
      );
    }

    const effective = resolveEffectiveRelaySecret({
      stationId,
      modelId,
      modelVendor: md.vendor,
      modelSecretRef: cur?.relay_secret_ref,
      stationApiKeysRaw: st.api_keys,
    });
    if (!effective) {
      throw new ApiError(
        422,
        "MODEL_CREDENTIAL_REQUIRED",
        "请先为此模型或站点基础资料配置主 Key / 对应厂商的 API Key"
      );
    }

    if (!cur) {
      const defaultProtocols = inferDefaultProtocols(md.id, md.vendor);
      await connExec(
        conn,
        `INSERT INTO station_models (
           station_id, model_id, protocols, relay_secret_ref,
           enabled, config_version
         )
         VALUES (?, ?, ?, NULL, 1, 1)`,
        [stationId, modelId, JSON.stringify(defaultProtocols)]
      );
      return { enabled: true, configVersion: 1 };
    }

    const nextConfigVersion = Number(cur.config_version) + 1;
    await connExec(
      conn,
      `UPDATE station_models
       SET enabled = 1, config_version = ?
       WHERE station_id = ? AND model_id = ?`,
      [nextConfigVersion, stationId, modelId]
    );

    return { enabled: true, configVersion: nextConfigVersion };
  });
}
