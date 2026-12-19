import type { NextRequest } from "next/server";
import { ApiError } from "@ob/core/validation";
import { isOpAuthenticatedRequest, verifySameOrigin } from "./op-auth";

export async function requireOpAuth(
  req: NextRequest,
  isWrite = false
): Promise<void> {
  if (isWrite && !verifySameOrigin(req)) {
    throw new ApiError(403, "FORBIDDEN_ORIGIN", "禁止跨源写操作");
  }
  const authed = await isOpAuthenticatedRequest(req);
  if (!authed) {
    throw new ApiError(401, "UNAUTHORIZED", "请先登录站长后台");
  }
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: NextRequest
): Promise<T> {
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("not object");
    }
    return body as T;
  } catch {
    throw new ApiError(422, "INVALID_JSON", "请求体必须为有效 JSON 对象");
  }
}
