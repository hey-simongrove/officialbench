import { GUANGZHOU, isProbeRegion } from "@ob/contracts/probe-region";
import type { Scenario } from "@ob/contracts/public";
import { everyMinute } from "./loop";
import { closePool, execSql, queryRows } from "@ob/core/db";
import { utcDateStr } from "@ob/core/external-baseline/normalize";
import { runRetentionPurge } from "@ob/core/external-baseline/retention";
import {
  isExternalSyncEnabled,
  runExternalSync,
} from "@ob/core/external-baseline/sync";
import { runScheduledDegradationSync } from "@ob/core/degradation";
import { buildAndPublishSnapshot } from "@ob/core/snapshot";
import { reapExpiredLeases, scheduleDueSlots } from "@ob/core/tasks";

const enabledRegions = [...new Set((process.env.PROBE_REGIONS || GUANGZHOU)
  .split(",")
  .map((region) => region.trim())
  .map((region) => {
    if (!isProbeRegion(region)) throw new Error(`Invalid probe region: ${region}`);
    return region;
  }))];

function parseScenariosArg(): Scenario[] | undefined {
  const idx = process.argv.indexOf("--scenarios");
  const raw =
    idx !== -1 && idx + 1 < process.argv.length
      ? process.argv[idx + 1]
      : process.env.CONTROL_SCENARIOS;
  if (!raw || !raw.trim()) return undefined;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as Scenario[];
}

async function tick(
  publishNow: boolean,
  purgeNow: boolean,
  scenarios?: Scenario[]
): Promise<{ purgeHasMore: boolean; purgeSucceeded: boolean }> {
  const now = new Date();

  if (isExternalSyncEnabled()) {
    try {
      const ext = await runExternalSync({ now });
      if (ext.length > 0) {
        const summary = ext
          .map((s) => `${s.source}/${s.jobType}:${s.status}(${s.recordsWritten})`)
          .join(" ");
        console.log(`[control] external-sync ${summary}`);
      }
    } catch (err) {
      console.error("[control] external-sync error (non-blocking):", err);
    }

    try {
      const deg = await runScheduledDegradationSync(now);
      if (deg.statuspagesChecked > 0 || deg.benchGecko) {
        console.log(
          `[control] degradation-sync statuspages=${deg.statuspagesChecked} snapshots=${deg.benchGecko?.snapshotsWritten ?? 0} dup=${deg.benchGecko?.snapshotsSkippedDuplicate ?? 0} events=${deg.benchGecko?.eventsCreated ?? 0}`
        );
      }
    } catch (err) {
      console.error("[control] degradation-sync error (non-blocking):", err);
    }
  }

  // Daily 90-day retention purge runs even when EXTERNAL_SYNC_ENABLED=0 or sync fails
  let purgeHasMore = false;
  let purgeSucceeded = false;
  if (purgeNow) {
    try {
      await execSql(
        "DELETE FROM station_submission_rate_limits WHERE quota_date < DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR) - INTERVAL 30 DAY"
      );
    } catch (err) {
      console.error("[control] submission quota cleanup failed:", err);
    }
    try {
      const p = await runRetentionPurge({ now });
      if (!p.skipped) {
        purgeHasMore = p.hasMore;
        purgeSucceeded = true;
        console.log(
          `[control] retention-purge cutoff=${p.cutoffIso} extSnap=${p.externalSnapshotsDeleted} extPrice=${p.externalPricingDeleted} syncRuns=${p.externalSyncRunsDeleted} pubSnap=${p.publicSnapshotsDeleted} batches=${p.batchesRun} hasMore=${p.hasMore}`
        );
      } else {
        console.log(`[control] retention-purge skipped (${p.reason ?? "locked"})`);
      }
    } catch (err) {
      console.error("[control] retention-purge error (non-blocking):", err);
    }
  }

  const reaped = await reapExpiredLeases(now);
  console.log(`[control] requeued=${reaped.requeued} incomplete=${reaped.markedIncomplete}`);
  for (const region of enabledRegions) {
    const scheduled = await scheduleDueSlots({ now, scenarios, region });
    console.log(`[control] ${region} scheduled=${scheduled.createdTasks}`);
    if (publishNow) {
      const [ready] = await queryRows(
        `SELECT 1 FROM probe_tasks t JOIN probe_runs r ON r.task_id=t.id
         WHERE t.region=? AND r.state='finished'
         AND NOT EXISTS (SELECT 1 FROM snapshot_head h JOIN snapshots s ON h.snapshot_id=s.id
           WHERE h.region=t.region AND s.published_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%d %H:00:00'))
         AND r.finished_at > COALESCE((SELECT s.cutoff_at FROM snapshot_head h
           JOIN snapshots s ON h.snapshot_id=s.id WHERE h.region=?), '1970-01-01')
         LIMIT 1`, [region, region]
      );
      if (!ready) continue;
      const pub = await buildAndPublishSnapshot(now, region);
      console.log(`[control] ${region} published snapshot=${pub.snapshotId} asOf=${pub.asOf}`);
    }
  }

  return { purgeHasMore, purgeSucceeded };
}

async function main() {
  const once = process.argv.includes("--once");
  const publishFlag = process.argv.includes("--publish");
  const purgeFlag = process.argv.includes("--purge");
  const scenarios = parseScenariosArg();
  if (once) {
    await tick(publishFlag, purgeFlag, scenarios);
    await closePool();
    return;
  }

  let lastPurgedUtcDay = "";
  let purgeBacklog = false;

  const loop = async () => {
    const now = new Date();
    const shouldPublish = process.env.CONTROL_AUTO_PUBLISH !== "0";
    const todayUtc = utcDateStr(now);
    const shouldPurge = purgeBacklog || todayUtc !== lastPurgedUtcDay;
    try {
      const { purgeHasMore, purgeSucceeded } = await tick(
        shouldPublish,
        shouldPurge,
        scenarios
      );
      if (shouldPurge && purgeSucceeded) {
        purgeBacklog = purgeHasMore;
        if (!purgeHasMore) {
          lastPurgedUtcDay = todayUtc;
        }
      }
    } catch (err) {
      console.error("[control] tick error:", err instanceof Error ? err.message : "unknown");
    }
  };

  await everyMinute(loop);
  await closePool();
}

main().catch(async (err) => {
  console.error("[control] fatal:", err);
  await closePool();
  process.exit(1);
});
