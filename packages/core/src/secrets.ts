import crypto from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  connExec,
  connRows,
  execSql,
  queryRows,
  toMysqlUtc,
  withTransaction,
} from "./db";

export interface SecretOwner {
  stationId: string;
  modelId: string;
}

export interface SecretStore {
  putSecret(
    secretValue: string,
    owner: SecretOwner,
    conn?: PoolConnection
  ): Promise<string>;
  getSecret(secretRef: string, expectedOwner?: SecretOwner): Promise<string>;
}

const REF_PREFIX_MYSQL = "mysql:";

interface MasterKeySpec {
  version: string;
  key: Buffer;
}

function parseMasterKey(
  rawBase64: string | undefined,
  version: string | undefined
): MasterKeySpec {
  const cleanVer = (version ?? "").trim();
  if (!cleanVer || cleanVer.length > 64) {
    throw new Error("SECRET_MASTER_KEY_VERSION is missing or invalid");
  }
  const raw = (rawBase64 ?? "").trim();
  if (!raw) {
    throw new Error("SECRET_MASTER_KEY is missing");
  }
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error(
      "SECRET_MASTER_KEY must decode to exactly 32 bytes (AES-256-GCM)"
    );
  }
  return { version: cleanVer, key: buf };
}

export function getActiveMasterKey(): MasterKeySpec {
  return parseMasterKey(
    process.env.SECRET_MASTER_KEY,
    process.env.SECRET_MASTER_KEY_VERSION
  );
}

function getMasterKeyForVersion(version: string): Buffer {
  const active = getActiveMasterKey();
  if (active.version === version) return active.key;
  if (
    process.env.SECRET_MASTER_KEY_PREVIOUS &&
    process.env.SECRET_MASTER_KEY_PREVIOUS_VERSION
  ) {
    const prev = parseMasterKey(
      process.env.SECRET_MASTER_KEY_PREVIOUS,
      process.env.SECRET_MASTER_KEY_PREVIOUS_VERSION
    );
    if (prev.version === version) return prev.key;
  }
  throw new Error(`No master key available for version: ${version}`);
}

function buildAadV3(id: string, stationId: string, modelId: string): Buffer {
  return Buffer.from(
    `officialbench:cred:v3:${id}:${stationId}:${modelId}`,
    "utf8"
  );
}

function encryptAesGcm(
  plaintext: string,
  id: string,
  master: MasterKeySpec,
  owner: SecretOwner
): { ciphertext: Buffer; nonce: Buffer; authTag: Buffer; keyVersion: string } {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", master.key, nonce);
  cipher.setAAD(buildAadV3(id, owner.stationId, owner.modelId));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return { ciphertext, nonce, authTag, keyVersion: master.version };
}

interface EncryptedCredRow extends RowDataPacket {
  id: string;
  station_id: string;
  model_id: string;
  ciphertext: Buffer;
  nonce: Buffer;
  auth_tag: Buffer;
  key_version: string;
}

function decryptAesGcm(
  row: EncryptedCredRow,
  expectedOwner?: SecretOwner
): string {
  if (
    expectedOwner &&
    (row.station_id !== expectedOwner.stationId ||
      row.model_id !== expectedOwner.modelId)
  ) {
    throw new Error("Model credential ownership mismatch");
  }

  const key = getMasterKeyForVersion(row.key_version);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, row.nonce);
  decipher.setAAD(buildAadV3(row.id, row.station_id, row.model_id));
  decipher.setAuthTag(row.auth_tag);
  const plaintext = Buffer.concat([
    decipher.update(row.ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

class MysqlSecretStore implements SecretStore {
  async putSecret(
    secretValue: string,
    owner: SecretOwner,
    conn?: PoolConnection
  ): Promise<string> {
    if (!secretValue || secretValue.trim().length === 0) {
      throw new Error("Secret value cannot be empty");
    }
    const master = getActiveMasterKey();
    const id = crypto.randomUUID();
    const enc = encryptAesGcm(secretValue, id, master, owner);
    const nowMysql = toMysqlUtc(new Date());

    const sql = `INSERT INTO encrypted_credentials
      (id, station_id, model_id, ciphertext, nonce, auth_tag, key_version, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    const params = [
      id,
      owner.stationId,
      owner.modelId,
      enc.ciphertext,
      enc.nonce,
      enc.authTag,
      enc.keyVersion,
      nowMysql,
    ];

    if (conn) {
      await connExec(conn, sql, params);
    } else {
      await execSql(sql, params);
    }

    return `${REF_PREFIX_MYSQL}${id}`;
  }

  async getSecret(
    secretRef: string,
    expectedOwner?: SecretOwner
  ): Promise<string> {
    if (!secretRef.startsWith(REF_PREFIX_MYSQL)) {
      throw new Error("Unsupported secretRef backend");
    }
    const id = secretRef.slice(REF_PREFIX_MYSQL.length);
    if (!id) throw new Error("Invalid mysql secretRef");

    const rows = await queryRows<EncryptedCredRow>(
      `SELECT id, station_id, model_id, ciphertext, nonce, auth_tag, key_version
       FROM encrypted_credentials
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    if (rows.length === 0) {
      throw new Error("Credential record not found");
    }
    return decryptAesGcm(rows[0], expectedOwner);
  }
}

export async function rotateEncryptedCredentials(): Promise<{ rotated: number }> {
  const active = getActiveMasterKey();
  return withTransaction(async (conn) => {
    const rows = await connRows<EncryptedCredRow>(
      conn,
      `SELECT id, station_id, model_id, ciphertext, nonce, auth_tag, key_version
       FROM encrypted_credentials
       WHERE key_version <> ?
       FOR UPDATE`,
      [active.version]
    );
    let rotated = 0;
    for (const row of rows) {
      const plaintext = decryptAesGcm(row);
      const enc = encryptAesGcm(plaintext, row.id, active, {
        stationId: row.station_id,
        modelId: row.model_id,
      });
      await connExec(
        conn,
        `UPDATE encrypted_credentials
         SET ciphertext = ?, nonce = ?, auth_tag = ?, key_version = ?
         WHERE id = ?`,
        [enc.ciphertext, enc.nonce, enc.authTag, enc.keyVersion, row.id]
      );
      rotated++;
    }
    return { rotated };
  });
}

let cachedStore: SecretStore | null = null;

export function getSecretStore(): SecretStore {
  if (cachedStore) return cachedStore;
  const backend = (process.env.SECRET_BACKEND || "mysql").toLowerCase();
  if (backend === "mysql") {
    cachedStore = new MysqlSecretStore();
    return cachedStore;
  }
  throw new Error(
    `Unsupported SECRET_BACKEND: ${backend} (production and local testing use SECRET_BACKEND=mysql)`
  );
}
