import fs from "node:fs/promises";
import path from "node:path";
import { safePublicGetJson } from "./http";

export const LLMSTATUS_CURRENT_URL = "https://llmstatus.net/api/status?daily=0";
export const LLMSTATUS_DAILY_URL = "https://llmstatus.net/api/daily";

export async function fetchLlmStatusCurrent(opts?: {
  fixtureDir?: string;
  etag?: string | null;
}): Promise<{
  url: string;
  data: unknown;
  notModified: boolean;
  etag: string | null;
}> {
  if (opts?.fixtureDir) {
    const raw = await fs.readFile(
      path.join(opts.fixtureDir, "llmstatus-status.json"),
      "utf8"
    );
    return {
      url: LLMSTATUS_CURRENT_URL,
      data: JSON.parse(raw),
      notModified: false,
      etag: null,
    };
  }
  const res = await safePublicGetJson(LLMSTATUS_CURRENT_URL, {
    etag: opts?.etag,
  });
  return {
    url: LLMSTATUS_CURRENT_URL,
    data: res.data,
    notModified: res.notModified,
    etag: res.etag,
  };
}

export async function fetchLlmStatusDaily(opts?: {
  fixtureDir?: string;
  etag?: string | null;
}): Promise<{
  url: string;
  data: unknown;
  notModified: boolean;
  etag: string | null;
}> {
  if (opts?.fixtureDir) {
    const raw = await fs.readFile(
      path.join(opts.fixtureDir, "llmstatus-daily.json"),
      "utf8"
    );
    return {
      url: LLMSTATUS_DAILY_URL,
      data: JSON.parse(raw),
      notModified: false,
      etag: null,
    };
  }
  const res = await safePublicGetJson(LLMSTATUS_DAILY_URL, {
    etag: opts?.etag,
  });
  return {
    url: LLMSTATUS_DAILY_URL,
    data: res.data,
    notModified: res.notModified,
    etag: res.etag,
  };
}
