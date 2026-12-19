import { setTimeout as delay } from "node:timers/promises";

export async function everyMinute(run: () => Promise<void>) {
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  while (!stop.signal.aborted) {
    const next = Date.now() + 60_000;
    try {
      await run();
    } catch (err) {
      console.error("[worker] cycle failed", err instanceof Error ? err.message : "unknown");
    }
    await delay(Math.max(0, next - Date.now()), undefined, { signal: stop.signal }).catch(() => {});
  }
}
