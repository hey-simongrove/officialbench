import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SLOT = 600_000;
const WINDOW = 288; // 48 hours
interface Trial {
  first: number;
  slots: number[];
  live: boolean;
}

// Credit at most one validated sample per slot. Missing polls count against coverage.
export function advanceTrial(previous: Trial | undefined, now: number): Trial {
  const slot = Math.floor(now / SLOT);
  const first = previous?.first ?? now;
  const slots = (previous?.slots ?? []).filter(s => s > slot - WINDOW && s < slot);
  slots.push(slot);
  const live = previous?.live || (now - first >= WINDOW * SLOT && slots.length >= Math.ceil(WINDOW * 0.95));
  return { first, slots, live };
}

export function allowGeminiPublication(now: Date): boolean {
  const dir = process.env.STATE_DIRECTORY;
  if (!dir) return false;
  const file = join(dir, "gemini-trial.json");
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const trial = advanceTrial(previous, now.getTime());
  writeFileSync(file + ".tmp", JSON.stringify(trial), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  console.log("[sync] gemini", trial.live ? "live" : "shadow", trial.slots.length, "valid slots");
  return trial.live;
}
