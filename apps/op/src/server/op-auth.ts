import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import {
  OP_SESSION_COOKIE,
  buildSessionCookieOptions,
  createOpSession,
  deleteOpSessionToken,
  validateOpSessionToken,
  verifyBearerRunnerAuth,
  verifyOriginHeader,
  verifyOwnerCredentials,
} from "@ob/core/auth";

export {
  OP_SESSION_COOKIE,
  buildSessionCookieOptions,
  createOpSession,
  deleteOpSessionToken,
  validateOpSessionToken,
  verifyOwnerCredentials,
};

export async function isOpAuthenticatedServer(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(OP_SESSION_COOKIE)?.value;
  return validateOpSessionToken(token);
}

export async function isOpAuthenticatedRequest(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(OP_SESSION_COOKIE)?.value;
  return validateOpSessionToken(token);
}

export function verifySameOrigin(req: NextRequest): boolean {
  if (process.env.OP_ORIGIN) {
    return req.headers.get("origin") === process.env.OP_ORIGIN;
  }
  return verifyOriginHeader(
    req.headers.get("origin"),
    req.headers.get("x-forwarded-host") || req.headers.get("host")
  );
}

export function verifyRunnerAuth(req: NextRequest) {
  return verifyBearerRunnerAuth(
    req.headers.get("authorization"),
    req.headers.get("x-runner-id")
  );
}
