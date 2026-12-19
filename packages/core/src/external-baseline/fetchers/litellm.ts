import { readPublicFeed } from "../../public-feed";
import fs from "node:fs/promises";
import path from "node:path";
import { safePublicGetJson } from "./http";

export const LITELLM_PRICING_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

export async function fetchLiteLlmCatalog(opts?: {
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
      path.join(opts.fixtureDir, "litellm-prices.json"),
      "utf8"
    );
    return {
      url: LITELLM_PRICING_URL,
      data: JSON.parse(raw),
      notModified: false,
      etag: null,
    };
  }
  const feed = await readPublicFeed("litellm");
  if (feed) {
    return { url: LITELLM_PRICING_URL, data: feed.data, notModified: false, etag: null };
  }
  const res = await safePublicGetJson(LITELLM_PRICING_URL, {
    etag: opts?.etag,
  });
  return {
    url: LITELLM_PRICING_URL,
    data: res.data,
    notModified: res.notModified,
    etag: res.etag,
  };
}
