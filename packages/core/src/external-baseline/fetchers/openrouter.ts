import fs from "node:fs/promises";
import path from "node:path";
import { safePublicGetJson } from "./http";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

export function buildOpenRouterEndpointsUrl(upstreamModelKey: string): string {
  const segments = upstreamModelKey
    .split("/")
    .map((s) => encodeURIComponent(s));
  return `https://openrouter.ai/api/v1/models/${segments.join("/")}/endpoints`;
}

export async function fetchOpenRouterCatalog(opts?: {
  fixtureDir?: string;
  etag?: string | null;
}): Promise<{ data: unknown; notModified: boolean; etag: string | null }> {
  if (opts?.fixtureDir) {
    const raw = await fs.readFile(
      path.join(opts.fixtureDir, "openrouter-models.json"),
      "utf8"
    );
    return { data: JSON.parse(raw), notModified: false, etag: null };
  }
  const res = await safePublicGetJson(OPENROUTER_MODELS_URL, {
    etag: opts?.etag,
  });
  return { data: res.data, notModified: res.notModified, etag: res.etag };
}

export async function fetchOpenRouterModelEndpoints(
  upstreamModelKey: string,
  opts?: { fixtureDir?: string; etag?: string | null }
): Promise<{
  url: string;
  data: unknown;
  notModified: boolean;
  etag: string | null;
}> {
  const url = buildOpenRouterEndpointsUrl(upstreamModelKey);
  if (opts?.fixtureDir) {
    const raw = await fs.readFile(
      path.join(opts.fixtureDir, "openrouter-endpoints.json"),
      "utf8"
    );
    const all = JSON.parse(raw) as Record<string, unknown>;
    if (!(upstreamModelKey in all)) {
      throw new Error(`Fixture missing OpenRouter endpoints for ${upstreamModelKey}`);
    }
    return { url, data: all[upstreamModelKey], notModified: false, etag: null };
  }
  const res = await safePublicGetJson(url, {
    etag: opts?.etag,
    bearerToken: process.env.OPENROUTER_API_KEY?.trim() || null,
  });
  return { url, data: res.data, notModified: res.notModified, etag: res.etag };
}
