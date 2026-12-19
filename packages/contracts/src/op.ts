import type {
  ChannelType,
  LlmStatusVendorKey,
  Outcome,
  ProtocolKey,
  Scenario,
  Snapshot,
  SourceKind,
  TaskSource,
  Trace,
} from "./public";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}

export type OfficialSourceKind =
  | "pricing"
  | "catalog"
  | "deprecation"
  | "counting"
  | "status";

export interface OfficialSource {
  kind: OfficialSourceKind;
  url: string;
  checkedAt: string;
  summary: string;
}

export interface ExternalSourceKeys {
  openrouter?: string | null;
  litellm?: string | null;
  llmstatus?: LlmStatusVendorKey | null;
}

export interface ModelExternalSyncStatus {
  status: "never" | "ok" | "partial" | "error";
  checkedAt: string | null;
  lastSuccessAt: string | null;
  message: string | null;
}

export interface ModelAdmin {
  id: string;
  apiModel: string;
  displayName: string;
  shortName: string;
  vendor: string;
  officialVersion: string | null;
  officialSources: OfficialSource[];
  probeEnabled: boolean;
  homeVisible: boolean;
  displayOrder: number;
  externalSourceKeys: ExternalSourceKeys | null;
  externalSync: ModelExternalSyncStatus;
  revision: number;
}

export type PriceCurrency = "USD" | "CNY";

export type StationVendorKey = "openai" | "anthropic" | "google";
export type StationConfigSlot = "default" | StationVendorKey;

export const STATION_VENDOR_KEYS: readonly StationVendorKey[] = [
  "openai",
  "anthropic",
  "google",
] as const;

export const STATION_CONFIG_SLOTS: readonly StationConfigSlot[] = [
  "default",
  "openai",
  "anthropic",
  "google",
] as const;

export const STATION_VENDOR_LABELS: Record<StationVendorKey, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
};

export type StationApiBaseUrls = Partial<Record<StationConfigSlot, string>>;
export type StationApiKeys = Partial<Record<StationConfigSlot, string>>;

export function normalizeStationVendorKey(
  vendor: string
): StationVendorKey | null {
  const v = vendor.trim().toLowerCase();
  if (v.includes("openai")) return "openai";
  if (v.includes("anthropic") || v.includes("claude")) return "anthropic";
  if (v.includes("google") || v.includes("gemini")) return "google";
  return null;
}

export interface StationModelAdmin {
  stationId: string;
  modelId: string;
  apiModel: string;
  displayName: string;
  vendor: string;
  probeEnabled: boolean;
  protocols: ProtocolKey[];
  configured: boolean;
  apiKey: string | null;
  inputPrice: string | null;
  outputPrice: string | null;
  cacheInputPrice: string | null;
  enabled: boolean;
  configVersion: number;
}

export interface StationAdmin {
  id: string;
  slug: string;
  name: string;
  websiteUrl: string | null;
  pricingUrl: string | null;
  channelType: ChannelType;
  channelLabel: string | null;
  summary: string | null;
  highlights: string[];
  sourceKind: SourceKind;
  priceCurrency: PriceCurrency;
  apiBaseUrls: StationApiBaseUrls;
  apiRoutes: Partial<Record<ProtocolKey, string>>;
  apiKeys?: StationApiKeys;
  enabled: boolean;
  pinOrder: number | null;
  revision: number;
  mappings?: StationModelAdmin[];
}

export type ProbeTaskState =
  | "queued"
  | "leased"
  | "running"
  | "done"
  | "incomplete";

export type ReviewState = "open" | "confirmed" | "closed";

export interface ProbeListItem {
  taskId: string;
  stationId: string;
  stationSlug: string;
  modelId: string;
  scenario: Scenario;
  dueAt: string;
  state: ProbeTaskState;
  source: TaskSource;
  configVersion: number;
  relayOutcome: Outcome | null;
}

export interface ReviewAdmin {
  id: string;
  originalTaskId: string;
  retestTaskId: string | null;
  reason: string;
  state: ReviewState;
  note: string | null;
  updatedAt: string;
}

export interface ProbeDetail {
  taskId: string;
  stationId: string;
  stationSlug: string;
  modelId: string;
  scenario: Scenario;
  source: TaskSource;
  state: ProbeTaskState;
  dueAt: string;
  region: string;
  methodVersion: string;
  configVersion: number;
  parentTaskId: string | null;
  traces: Trace[];
  reviews: ReviewAdmin[];
}

export interface SnapshotPreviewResponse {
  previewId: string;
  snapshot: Snapshot;
  warnings?: string[];
}

export interface SnapshotPublishResponse {
  snapshotId: string;
  asOf: string;
}

export interface SnapshotHistoryItem {
  id: string;
  cutoffAt: string;
  methodVersion: string;
  state: "preview" | "published";
  publishedAt: string | null;
}
