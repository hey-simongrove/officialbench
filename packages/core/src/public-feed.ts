import { readFile, stat } from "node:fs/promises";
import path from "node:path";

// Only accept fresh files from the isolated public feed receiver.
export async function readPublicFeed(name: "litellm") {
  if (!process.env.PUBLIC_FEED_DIR) return;
  const file = path.join(process.env.PUBLIC_FEED_DIR, name + ".json");
  try {
    const { mtimeMs } = await stat(file);
    const ttl = 26 * 3600_000;
    if (Date.now() - mtimeMs <= ttl) {
      return { data: JSON.parse(await readFile(file, "utf8")), collectedAt: new Date(mtimeMs) };
    }
  } catch {
    // A missing or invalid cache falls back to the upstream HTTPS source.
  }
}
