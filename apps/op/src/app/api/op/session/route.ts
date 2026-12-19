import { NextRequest, NextResponse } from "next/server";
import {
  OP_SESSION_COOKIE,
  buildSessionCookieOptions,
  createOpSession,
  deleteOpSessionToken,
  isOpAuthenticatedRequest,
  verifyOwnerCredentials,
  verifySameOrigin,
} from "@/server/op-auth";
import { parseJsonBody } from "@/server/op-guard";
import { ApiError, apiErrorResponse } from "@ob/core/validation";

export async function GET(req: NextRequest) {
  try {
    const authenticated = await isOpAuthenticatedRequest(req);
    return NextResponse.json({ authenticated });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOrigin(req)) {
      throw new ApiError(403, "FORBIDDEN_ORIGIN", "禁止跨源登录请求");
    }
    const body = await parseJsonBody<{ username?: string; password?: string }>(req);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!(await verifyOwnerCredentials(username, password))) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "用户名或密码错误");
    }

    const { token, expiresAt } = await createOpSession();
    const res = NextResponse.json({ authenticated: true });
    res.cookies.set({
      ...buildSessionCookieOptions(expiresAt),
      value: token,
    });
    return res;
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    if (!verifySameOrigin(req)) {
      throw new ApiError(403, "FORBIDDEN_ORIGIN", "禁止跨源请求");
    }
    const token = req.cookies.get(OP_SESSION_COOKIE)?.value;
    await deleteOpSessionToken(token);
    const res = NextResponse.json({ authenticated: false });
    res.cookies.set({
      ...buildSessionCookieOptions(new Date(0)),
      value: "",
      maxAge: 0,
    });
    return res;
  } catch (err) {
    return apiErrorResponse(err);
  }
}
