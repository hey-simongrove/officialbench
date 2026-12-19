import { readFileSync } from "node:fs";
import mysql, {
  type Pool,
  type PoolConnection,
  type ResultSetHeader,
  type RowDataPacket,
} from "mysql2/promise";

declare global {
  var __officialbenchMysqlPool: Pool | undefined;
}

export type DbConn = PoolConnection;

export function getPool(): Pool {
  if (!globalThis.__officialbenchMysqlPool) {
    const uri = process.env.DATABASE_URL;
    if (!uri) {
      throw new Error("DATABASE_URL is not configured");
    }
    globalThis.__officialbenchMysqlPool = mysql.createPool({
      uri,
      // Some managed MySQL instances issue certificates under an instance-specific CA.
      ssl: process.env.DATABASE_CA_PATH
        ? { ca: readFileSync(process.env.DATABASE_CA_PATH), rejectUnauthorized: true }
        : undefined,
      // 本地开发连接远程 MySQL 时，压缩快照等大结果集。
      compress: process.env.NODE_ENV === "development",
      waitForConnections: true,
      connectionLimit: 10,
      timezone: "Z",
      charset: "utf8mb4",
      dateStrings: false,
      multipleStatements: false,
    });
  }
  return globalThis.__officialbenchMysqlPool;
}

/**
 * Formats a JS Date or ISO string into MySQL UTC DATETIME(6): 'YYYY-MM-DD HH:MM:SS.ffffff'
 */
export function toMysqlUtc(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const iso = d.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return iso.replace("T", " ").replace("Z", "000");
}

/**
 * Normalizes a MySQL DATETIME(6) value (Date or string) into UTC ISO 8601 string.
 */
export function fromMysqlUtc(val: Date | string): string {
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  if (s.endsWith("Z") || s.includes("+")) return new Date(s).toISOString();
  return new Date(`${s.replace(" ", "T")}Z`).toISOString();
}

/**
 * Parses a MySQL JSON column value (mysql2 may return an object or a JSON string).
 */
export function parseJsonCol<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export async function queryRows<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params?: unknown[]
): Promise<T[]> {
  const [rows] = await getPool().query<T[]>(sql, params);
  return rows;
}

export async function execSql(
  sql: string,
  params?: unknown[]
): Promise<ResultSetHeader> {
  const [header] = await getPool().query<ResultSetHeader>(sql, params);
  return header;
}

export async function connRows<T extends RowDataPacket = RowDataPacket>(
  conn: PoolConnection,
  sql: string,
  params?: unknown[]
): Promise<T[]> {
  const [rows] = await conn.query<T[]>(sql, params);
  return rows;
}

export async function connExec(
  conn: PoolConnection,
  sql: string,
  params?: unknown[]
): Promise<ResultSetHeader> {
  const [header] = await conn.query<ResultSetHeader>(sql, params);
  return header;
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>,
  options?: { consistentSnapshot?: boolean }
): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.query("SET time_zone = '+00:00'");
    if (options?.consistentSnapshot) {
      await conn.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await conn.query("START TRANSACTION WITH CONSISTENT SNAPSHOT");
    } else {
      await conn.beginTransaction();
    }
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

export function isMysqlDuplicateError(err: unknown): boolean {
  const e = err as { errno?: number; code?: string } | null;
  return e?.errno === 1062 || e?.code === "ER_DUP_ENTRY";
}

export async function closePool(): Promise<void> {
  if (globalThis.__officialbenchMysqlPool) {
    await globalThis.__officialbenchMysqlPool.end();
    globalThis.__officialbenchMysqlPool = undefined;
  }
}
