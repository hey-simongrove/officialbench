import { GUANGZHOU, NEW_YORK, type ProbeRegion } from "@ob/contracts/probe-region";
import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { execSql, queryRows, toMysqlUtc } from "./db";

export const OP_SESSION_COOKIE = "ob_op_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function sha256Bin(input: string): Buffer {
  return crypto.createHash("sha256").update(input, "utf8").digest();
}

export function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface OpAdminRow extends RowDataPacket {
  id: string;
  username: string;
  password_hash: string;
  disabled: number | boolean;
}

/**
 * Authenticates an OP admin strictly against the MySQL 8 `op_admins` table.
 * Empty table fails cleanly with `false` (no implicit default user or env fallback).
 */
export async function verifyOwnerCredentials(
  username: string,
  password: string
): Promise<boolean> {
  const cleanUser = username.trim();
  if (!cleanUser || !password) return false;

  const rows = await queryRows<OpAdminRow>(
    `SELECT id, username, password_hash, disabled
     FROM op_admins
     WHERE username = ?
     LIMIT 1`,
    [cleanUser]
  );
  if (rows.length === 0) return false;
  const admin = rows[0];
  if (Boolean(admin.disabled)) return false;

  return verifyPasswordHash(password, admin.password_hash);
}

/**
 * Creates or updates an OP admin in `op_admins` with a salted slow scrypt hash.
 * Never persists or returns plaintext passwords.
 */
export async function upsertOpAdmin(params: {
  username: string;
  password: string;
  disabled?: boolean;
}): Promise<{ id: string; username: string; created: boolean }> {
  const cleanUser = params.username.trim();
  if (!cleanUser || cleanUser.length > 128) {
    throw new Error("用户名不能为空且不能超过 128 字符");
  }
  if (!params.password || params.password.length < 8) {
    throw new Error("密码长度至少 8 位");
  }

  const passwordHash = hashPassword(params.password);
  const nowMysql = toMysqlUtc(new Date());
  const disabledFlag = params.disabled ? 1 : 0;

  const existing = await queryRows<RowDataPacket & { id: string }>(
    `SELECT id FROM op_admins WHERE username = ? LIMIT 1`,
    [cleanUser]
  );

  if (existing.length > 0) {
    await execSql(
      `UPDATE op_admins
       SET password_hash = ?, disabled = ?, updated_at = ?
       WHERE id = ?`,
      [passwordHash, disabledFlag, nowMysql, existing[0].id]
    );
    await execSql("DELETE FROM op_sessions");
    return { id: existing[0].id, username: cleanUser, created: false };
  }

  const id = crypto.randomUUID();
  await execSql(
    `INSERT INTO op_admins (id, username, password_hash, disabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, cleanUser, passwordHash, disabledFlag, nowMysql, nowMysql]
  );
  return { id, username: cleanUser, created: true };
}

export async function createOpSession(): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256Bin(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await execSql(
    `INSERT INTO op_sessions (token_hash, expires_at) VALUES (?, ?)`,
    [tokenHash, toMysqlUtc(expiresAt)]
  );
  await execSql(`DELETE FROM op_sessions WHERE expires_at <= ?`, [
    toMysqlUtc(new Date()),
  ]).catch(() => {});
  return { token, expiresAt };
}

export async function validateOpSessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const tokenHash = sha256Bin(token);
  const rows = await queryRows<RowDataPacket>(
    `SELECT expires_at FROM op_sessions WHERE token_hash = ? AND expires_at > ? AND EXISTS (SELECT 1 FROM op_admins WHERE disabled = 0)`,
    [tokenHash, toMysqlUtc(new Date())]
  );
  return rows.length > 0;
}

export async function deleteOpSessionToken(token: string | undefined): Promise<void> {
  if (!token) return;
  const tokenHash = sha256Bin(token);
  await execSql(`DELETE FROM op_sessions WHERE token_hash = ?`, [tokenHash]);
}

export function verifyOriginHeader(
  origin: string | null,
  host: string | null
): boolean {
  if (!origin) return true;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

export function buildSessionCookieOptions(expiresAt: Date) {
  const isProd = process.env.NODE_ENV === "production";
  const forceInsecure = process.env.OP_COOKIE_INSECURE === "1";
  return {
    name: OP_SESSION_COOKIE,
    httpOnly: true,
    sameSite: "strict" as const,
    secure: isProd && !forceInsecure,
    path: "/",
    expires: expiresAt,
  };
}

export function verifyBearerRunnerAuth(
  authorization: string | null,
  runnerIdHeader: string | null
): { ok: false } | { ok: true; runnerId: string; region: ProbeRegion } {
  if (!authorization?.startsWith("Bearer ")) return { ok: false };
  const provided = Buffer.from(authorization.slice("Bearer ".length).trim());
  const guangzhouToken = process.env.RUNNER_AUTH_TOKEN
    || (process.env.NODE_ENV === "production" ? "" : "local-dev-runner-token");
  const newYorkToken = process.env.RUNNER_AUTH_TOKEN_NEW_YORK;
  if (guangzhouToken && guangzhouToken === newYorkToken) return { ok: false };

  const tokens = [[GUANGZHOU, guangzhouToken], [NEW_YORK, newYorkToken]] as const;
  for (const [region, token] of tokens) {
    if (!token) continue;
    const expected = Buffer.from(token);
    if (provided.length === expected.length && crypto.timingSafeEqual(provided, expected)) {
      const runnerId = runnerIdHeader?.trim() || "runner-default";
      return { ok: true, runnerId: `${region}:${runnerId}`, region };
    }
  }
  return { ok: false };
}
