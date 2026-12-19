import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { closePool } from "@ob/core/db";
import { runExternalSync } from "@ob/core/external-baseline/sync";
import { runScheduledDegradationSync } from "@ob/core/degradation";
import { everyMinute } from "./loop";

// Recover cron slots crossed during a slow fetch or a service handoff.
const cursor = process.env.STATE_DIRECTORY && process.env.STATE_DIRECTORY + "/last-minute";
let last = cursor && existsSync(cursor) ? Number(readFileSync(cursor, "utf8")) : 0;

async function sync() {
  const now = new Date();
  const minute = Math.floor(now.getTime() / 60000);
  if (last < minute) {
    const result = await runScheduledDegradationSync(now, !last, last);
    if (result.statuspagesChecked || result.benchGecko) {
      console.log("[sync] statuspages", result.statuspagesChecked, "drift", result.benchGecko?.snapshotsWritten);
    }
    if (cursor) writeFileSync(cursor, String(minute));
    last = minute;
  }
  for (const s of await runExternalSync({ now })) {
    console.log("[sync]", s.source, s.jobType, s.status, s.recordsWritten);
  }
}

everyMinute(sync).finally(closePool);
