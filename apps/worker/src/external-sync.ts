import type { ExternalSourceId } from "@ob/contracts/public";
import { closePool } from "@ob/core/db";
import {
  isExternalSyncEnabled,
  runExternalSync,
} from "@ob/core/external-baseline/sync";
import { runScheduledDegradationSync } from "@ob/core/degradation";

function getArgValue(prefix: string): string | undefined {
  const found = process.argv.find((a) => a.startsWith(prefix));
  if (!found) return undefined;
  return found.slice(prefix.length);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const once = process.argv.includes("--once") || dryRun;
  const force = process.argv.includes("--force") || once;
  const fixtureDir = getArgValue("--fixtures=");
  const sourceArg = getArgValue("--source=");
  const sources = sourceArg
    ? (sourceArg
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as ExternalSourceId[])
    : undefined;

  if (!dryRun && !isExternalSyncEnabled() && !process.argv.includes("--force")) {
    console.log(
      "[external-sync] EXTERNAL_SYNC_ENABLED is not '1'; skipping (pass EXTERNAL_SYNC_ENABLED=1 or --dry-run / --force)."
    );
    await closePool();
    return;
  }

  const degradationOnly = process.argv.includes("--degradation");
  if (degradationOnly) {
    const deg = await runScheduledDegradationSync(new Date(), true);
    console.log(
      `[external-sync] degradation statuspages=${deg.statuspagesChecked} enabled=${deg.benchGecko?.enabledModels ?? 0} snapshots=${deg.benchGecko?.snapshotsWritten ?? 0} dup=${deg.benchGecko?.snapshotsSkippedDuplicate ?? 0} events=${deg.benchGecko?.eventsCreated ?? 0}`
    );
    await closePool();
    return;
  }

  const summaries = await runExternalSync({
    dryRun,
    force,
    sources,
    fixtureDir,
  });

  for (const s of summaries) {
    console.log(
      `[external-sync] source=${s.source} job=${s.jobType} status=${s.status} written=${s.recordsWritten} warnings=${s.warnings.length}${s.errorMessage ? ` error=${s.errorMessage}` : ""}`
    );
    if (dryRun && s.dryRunMatches && s.dryRunMatches.length > 0) {
      for (const m of s.dryRunMatches) {
        console.log(
          `  match model=${m.modelId} key=${m.upstreamKey} fields=[${m.fields.join(",")}]`
        );
      }
    }
    if (s.warnings.length > 0) {
      console.log(`  warnings: ${s.warnings.slice(0, 6).join(" | ")}`);
    }
  }

  const allFailed =
    summaries.length > 0 && summaries.every((s) => s.status === "error");
  await closePool();
  if (allFailed) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error("[external-sync] fatal:", err);
  await closePool();
  process.exit(1);
});
