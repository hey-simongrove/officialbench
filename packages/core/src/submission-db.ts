import { createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import mysql, { type PoolConnection, type RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import {
  apiTypes,
  paymentMethods,
  refunds,
  invoices,
  credentialPattern,
} from "@ob/contracts/submissions";
import { getPool } from "./db";
import { ApiError } from "./validation";

declare global {
  var __officialbenchSubmissionPool: mysql.Pool | undefined;
}

function pool() {
  const uri = process.env.SUBMISSION_DATABASE_URL;
  if (!uri) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SUBMISSION_DATABASE_URL is required in production");
    }
    return getPool();
  }
  return (globalThis.__officialbenchSubmissionPool ??= mysql.createPool({
    uri,
    connectionLimit: 5,
    timezone: "Z",
    charset: "utf8mb4",
  }));
}

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().default("");
const submissionSchema = z.object({
  siteName: z.string().trim().min(1).max(160),
  websiteUrl: z
    .string()
    .trim()
    .max(512)
    .refine((value) => {
      const url = URL.parse(value);
      return (
        url &&
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        url.hostname.includes(".") &&
        !isIP(url.hostname) &&
        !/\.(localhost|internal|local|lan)$/i.test(url.hostname)
      );
    }, "请填写公开域名的 HTTPS 网址"),
  apiTypes: z.array(z.enum(apiTypes)).max(apiTypes.length).default([]),
  groups: z
    .array(z.string().trim().min(1).max(100))
    .max(20, "最多填写 20 个分组")
    .default([]),
  description: optionalText(500),
  paymentMethods: z
    .array(z.enum(paymentMethods))
    .max(paymentMethods.length)
    .default([]),
  refundPolicy: z.enum(refunds).default("暂不说明"),
  invoicePolicy: z.enum(invoices).default("暂不说明"),
  paymentNote: optionalText(300),
  email: z.string().trim().max(254).email("请填写有效的联系邮箱"),
  qq: optionalText(12).refine(
    (v) => !v || /^[1-9]\d{4,11}$/.test(v),
    "请填写有效的 QQ 号",
  ),
  extraInfo: optionalText(1000),
  turnstileToken: z.string().trim().min(1).max(2048),
});

export function parseSubmission(body: unknown) {
  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const reason =
      issue.path[0] === "turnstileToken"
        ? "请完成人机验证"
        : "请检查必填项、格式和字数限制";
    throw new ApiError(
      422,
      "INVALID_SUBMISSION",
      /^[\u4e00-\u9fff]/.test(issue.message) ? issue.message : reason,
    );
  }
  return parsed.data;
}

function digest(credential: string) {
  return createHash("sha256").update(credential).digest("hex");
}

function shanghaiDate(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function previousDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00+08:00`);
  value.setDate(value.getDate() - days);
  return shanghaiDate(value);
}

function attemptsLimit() {
  const value = Number.parseInt(process.env.SUBMISSION_DAILY_LIMIT ?? "5", 10);
  return Number.isInteger(value) && value > 0 ? Math.min(value, 100) : 5;
}

export function hashSubmissionIp(ip: string) {
  const secret = process.env.SUBMISSION_IP_HASH_SECRET || process.env.TURNSTILE_SECRET_KEY;
  if (!secret) throw new Error("SUBMISSION_IP_HASH_SECRET is not configured");
  return createHmac("sha256", secret).update(ip).digest("hex");
}

export async function insertSubmission(
  input: z.infer<typeof submissionSchema>,
  ipHash: string,
) {
  const credential = randomBytes(32).toString("hex");
  const created = new Date();
  const expiresAt = new Date(created.getTime() + 30 * 86400000);
  const today = shanghaiDate(created);
  const conn = await pool().getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT IGNORE INTO station_submission_rate_limits (ip_hash, quota_date, attempts)
       VALUES (?, ?, 0)`,
      [ipHash, today],
    );
    const [limits] = await conn.execute<RowDataPacket[]>(
      `SELECT DATE_FORMAT(quota_date, '%Y-%m-%d') AS quota_date, attempts FROM station_submission_rate_limits
       WHERE ip_hash = ? FOR UPDATE`,
      [ipHash],
    );
    if (String(limits[0].quota_date).slice(0, 10) !== today) {
      await conn.execute(
        `UPDATE station_submission_rate_limits SET quota_date = ?, attempts = 0
         WHERE ip_hash = ?`,
        [today, ipHash],
      );
      limits[0].attempts = 0;
    }
    if (Number(limits[0].attempts) >= attemptsLimit()) {
      await conn.rollback();
      return { limited: true as const };
    }
    await conn.execute(
      "UPDATE station_submission_rate_limits SET attempts = attempts + 1 WHERE ip_hash = ?",
      [ipHash],
    );
    await conn.execute(
      `INSERT INTO station_submissions
      (credential, site_name, website_url, api_types, groups_json, description,
       payment_methods, refund_policy, invoice_policy, payment_note, email, qq,
       extra_info, created_at, updated_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        digest(credential),
        input.siteName,
        input.websiteUrl,
        JSON.stringify(input.apiTypes),
        JSON.stringify(input.groups),
        input.description,
        JSON.stringify(input.paymentMethods),
        input.refundPolicy,
        input.invoicePolicy,
        input.paymentNote,
        input.email,
        input.qq,
        input.extraInfo,
        created,
        created,
        expiresAt,
      ],
    );
    await conn.execute(
      "DELETE FROM station_submission_rate_limits WHERE quota_date < ?",
      [previousDate(today, 30)],
    );
    await conn.commit();
    return { limited: false as const, credential, expiresAt };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

export async function lookupSubmission(credential: unknown) {
  if (typeof credential !== "string" || !credentialPattern.test(credential)) {
    throw new ApiError(422, "INVALID_CREDENTIAL", "请填写 64 位查询凭证");
  }
  const [rows] = await pool().execute<RowDataPacket[]>(
    `SELECT site_name, status, admin_note, created_at, updated_at, expires_at
       FROM station_submissions WHERE credential = ? AND expires_at > UTC_TIMESTAMP(6)`,
    [digest(credential)],
  );
  if (!rows.length)
    throw new ApiError(
      404,
      "SUBMISSION_NOT_FOUND",
      "申请不存在或查询凭证已过期",
    );
  return rows[0];
}
