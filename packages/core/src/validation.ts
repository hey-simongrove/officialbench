import type {
  ApiErrorBody,
  ExternalSourceKeys,
  OfficialSource,
} from "@ob/contracts/op";
import {
  OFFICIAL_DIRECT_SLUG,
  PROTOCOL_KEYS,
  type ChannelType,
  type ProtocolKey,
  type SourceKind,
} from "@ob/contracts/public";
import { validateExternalSourceKeys as parseExtKeys } from "./external-baseline/normalize";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function apiErrorResponse(err: unknown): Response {
  const json = (body: ApiErrorBody, status: number) =>
    Response.json(body, { status });

  if (err instanceof ApiError) {
    return json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.fields ? { fields: err.fields } : {}),
        },
      },
      err.status
    );
  }
  const dbErr = err as { errno?: number; code?: string };
  if (dbErr?.errno === 1062 || dbErr?.code === "ER_DUP_ENTRY") {
    return json(
      { error: { code: "CONFLICT", message: "记录已存在或唯一键冲突" } },
      409
    );
  }
  if (
    dbErr?.errno === 1406 ||
    dbErr?.errno === 1366 ||
    dbErr?.errno === 1292 ||
    dbErr?.code === "ER_DATA_TOO_LONG"
  ) {
    return json(
      { error: { code: "INVALID_INPUT", message: "参数格式或长度无效" } },
      422
    );
  }
  return json(
    { error: { code: "INTERNAL_ERROR", message: "服务内部错误" } },
    500
  );
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const API_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._/:+-]{0,127}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "[::1]" ||
    h === "0.0.0.0" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function isMockUpstreamAllowed(): boolean {
  return process.env.ALLOW_MOCK_UPSTREAM === "1";
}

export function validateSlug(slug: unknown, allowReserved = false): string {
  if (
    typeof slug !== "string" ||
    slug.trim().length > 128 ||
    !SLUG_RE.test(slug.trim())
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "slug 格式无效", {
      slug: "限 1–128 个小写 ASCII 字母、数字和短横线",
    });
  }
  const s = slug.trim();
  if (!allowReserved && s === OFFICIAL_DIRECT_SLUG) {
    throw new ApiError(422, "VALIDATION_ERROR", "slug 为保留标识", {
      slug: `${OFFICIAL_DIRECT_SLUG} 为官方直连保留标识`,
    });
  }
  return s;
}

export function validateModelId(id: unknown): string {
  if (
    typeof id !== "string" ||
    id.trim().length > 128 ||
    !SLUG_RE.test(id.trim())
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "modelId 格式无效", {
      id: "限 1–128 个小写 ASCII 字母、数字和短横线",
    });
  }
  return id.trim();
}

export function validateApiModel(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (
    !s ||
    s.length > 128 ||
    s.includes("..") ||
    s.includes("://") ||
    !API_MODEL_RE.test(s)
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "apiModel 格式无效", {
      apiModel: "限 1–128 个 ASCII 字母、数字及 . _ / : + - 字符",
    });
  }
  return s;
}

export function requireNonEmptyString(
  val: unknown,
  field: string,
  label: string
): string {
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", `${label}不能为空`, {
      [field]: `${label}必填`,
    });
  }
  return val.trim();
}

export function validatePublicHttpUrl(
  val: unknown,
  field: string
): string | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val !== "string") {
    throw new ApiError(422, "VALIDATION_ERROR", "URL 格式无效", {
      [field]: "必须为有效 HTTP(S) 链接",
    });
  }
  try {
    const u = new URL(val.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") {
      throw new Error("protocol");
    }
    return u.toString();
  } catch {
    throw new ApiError(422, "VALIDATION_ERROR", "URL 格式无效", {
      [field]: "必须为有效 HTTP(S) 链接",
    });
  }
}

export function validateEndpointBaseUrl(raw: unknown): {
  baseUrl: string;
  host: string;
} {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "baseUrl 必填", {
      baseUrl: "必须填写 API Base URL",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new ApiError(422, "VALIDATION_ERROR", "baseUrl 不是合法 URL", {
      baseUrl: "请输入合法的 URL",
    });
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "baseUrl 不能包含用户信息、查询串或片段",
      { baseUrl: "不允许包含 userinfo、query 或 fragment" }
    );
  }

  const allowMock = isMockUpstreamAllowed();
  const isLocal = isPrivateOrLocalHostname(parsed.hostname);

  if (allowMock && isLocal) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new ApiError(422, "VALIDATION_ERROR", "协议无效", {
        baseUrl: "仅允许 http/https",
      });
    }
  } else {
    if (parsed.protocol !== "https:") {
      throw new ApiError(422, "VALIDATION_ERROR", "必须使用 HTTPS", {
        baseUrl: "公网端点必须使用 HTTPS",
      });
    }
    if (isLocal) {
      throw new ApiError(422, "VALIDATION_ERROR", "拒绝私网或本机地址", {
        baseUrl: "不允许私网或本机地址",
      });
    }
  }

  const normalized = parsed.toString().replace(/\/+$/, "");
  return { baseUrl: normalized, host: parsed.host.toLowerCase() };
}

export function validateEndpointRoutes(
  raw: unknown
): Partial<Record<ProtocolKey, string>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "routes 必须为对象", {
      routes: "routes 必须为协议到相对路径的映射",
    });
  }
  const out: Partial<Record<ProtocolKey, string>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!PROTOCOL_KEYS.includes(k as ProtocolKey)) {
      throw new ApiError(422, "VALIDATION_ERROR", `不支持的协议键: ${k}`, {
        routes: `不允许的协议键 ${k}`,
      });
    }
    if (v === null || v === undefined || v === "") continue;
    if (typeof v !== "string") {
      throw new ApiError(422, "VALIDATION_ERROR", "路径必须为字符串", {
        routes: `${k} 路径必须为字符串`,
      });
    }
    const trimmed = v.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("://")) {
      throw new ApiError(
        422,
        "VALIDATION_ERROR",
        "routes 仅接受同域相对路径",
        { routes: `${k} 必须是以 / 开头的同域相对路径` }
      );
    }
    out[k as ProtocolKey] = trimmed;
  }
  return out;
}

export function validateChannelType(val: unknown): ChannelType {
  if (
    val !== "pure-official" &&
    val !== "hybrid" &&
    val !== "reverse-pool"
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "channelType 无效", {
      channelType: "仅支持 pure-official / hybrid / reverse-pool",
    });
  }
  return val;
}

export function validateSourceKind(val: unknown): SourceKind {
  if (val !== "station" && val !== "editor" && val !== "official") {
    throw new ApiError(422, "VALIDATION_ERROR", "sourceKind 无效", {
      sourceKind: "仅支持 station / editor / official",
    });
  }
  return val;
}

export function validateDisplayOrder(val: unknown): number {
  const n = Number(val);
  if (!Number.isInteger(n) || n < 0 || n > 100000) {
    throw new ApiError(422, "VALIDATION_ERROR", "displayOrder 须为 0–100000 的整数", {
      displayOrder: "须为 0–100000 的整数",
    });
  }
  return n;
}

export function validateExternalSourceKeysApi(
  raw: unknown,
  vendor: string
): ExternalSourceKeys | null {
  try {
    return parseExtKeys(raw, vendor);
  } catch (err) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "externalSourceKeys 无效",
      { externalSourceKeys: err instanceof Error ? err.message : "格式无效" }
    );
  }
}

export function validateOfficialSources(raw: unknown): OfficialSource[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(422, "VALIDATION_ERROR", "officialSources 必须为数组");
  }
  const validKinds = new Set(["pricing", "catalog", "deprecation", "counting", "status"]);
  return raw.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new ApiError(422, "VALIDATION_ERROR", `来源第 ${idx + 1} 行格式无效`);
    }
    const s = item as Record<string, unknown>;
    if (typeof s.kind !== "string" || !validKinds.has(s.kind)) {
      throw new ApiError(422, "VALIDATION_ERROR", "来源类型无效");
    }
    const url = validatePublicHttpUrl(s.url, `officialSources.${idx}.url`);
    if (!url) {
      throw new ApiError(422, "VALIDATION_ERROR", "来源 URL 必填");
    }
    if (typeof s.checkedAt !== "string" || !DATE_RE.test(s.checkedAt.trim())) {
      throw new ApiError(422, "VALIDATION_ERROR", "核对日期需为 YYYY-MM-DD");
    }
    const summary = requireNonEmptyString(s.summary, `officialSources.${idx}.summary`, "摘要");
    return {
      kind: s.kind as OfficialSource["kind"],
      url,
      checkedAt: s.checkedAt.trim(),
      summary,
    };
  });
}
