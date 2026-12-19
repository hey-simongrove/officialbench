/**
 * Retention, on-demand storage, 90-day batch purge, and 90-day read-window
 * verification suite for t141u (guanzhi-impl.md §4.2.1 & §9).
 * Runs strictly against local Homebrew MySQL `officialbench_test` (.env.test).
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { closePool, execSql, parseJsonCol, queryRows, toMysqlUtc } from "@ob/core/db";
import {
  applyOfficialReadWindow,
  capSyncDiagnostics,
  RETENTION_MS,
  runRetentionPurge,
} from "@ob/core/external-baseline/retention";
import { runExternalSync } from "@ob/core/external-baseline/sync";
import {
  buildAndPublishSnapshot,
  buildSnapshotPayload,
  readPublishedSnapshot,
} from "@ob/core/snapshot";
import type { Snapshot } from "@ob/contracts/public";

const FIXTURES_DIR = path.resolve(process.cwd(), "tests/fixtures/external-baseline");

function assertTestDb() {
  const url = process.env.DATABASE_URL || "";
  const isLocal = url.includes("127.0.0.1") || url.includes("localhost");
  if (!isLocal || !url.includes("officialbench_test")) {
    throw new Error("Refusing to run retention tests outside local officialbench_test!");
  }
}

async function clearExtAndSnapshots() {
  await execSql(
    `INSERT INTO snapshot_head (region, snapshot_id) VALUES ('cn-guangzhou', NULL), ('us-new-york', NULL)
     ON DUPLICATE KEY UPDATE snapshot_id = NULL`
  );
  await execSql(`DELETE FROM snapshots`);
  await execSql(`DELETE FROM external_official_snapshots`);
  await execSql(`DELETE FROM external_official_pricing`);
  await execSql(`DELETE FROM external_sync_runs`);
}

async function main() {
  assertTestDb();

  try {
    // ------------------------------------------------------------------
    // 0. Diagnostics byte cap (<= 1024 UTF-8 bytes)
    // ------------------------------------------------------------------
    const bigWarnings = Array.from({ length: 40 }, (_, i) => `warn_${i}_${"x".repeat(60)}`);
    const bigErr = "E".repeat(900);
    const capped = capSyncDiagnostics(bigWarnings, bigErr, 1024);
    const totalBytes =
      (capped.warningsJson ? Buffer.byteLength(capped.warningsJson, "utf8") : 0) +
      (capped.errorText ? Buffer.byteLength(capped.errorText, "utf8") : 0);
    assert.ok(totalBytes <= 1024, `Expected <= 1024 bytes, got ${totalBytes}`);
    console.log(`[PASS] diagnostics cap (${totalBytes} B <= 1024 B)`);

    // ------------------------------------------------------------------
    // 1. On-demand storage, vendor deduplication, version pruning & slot merging
    // ------------------------------------------------------------------
    await clearExtAndSnapshots();

    const t0 = new Date("2026-12-06T08:10:00.000Z");
    const t1 = new Date("2026-12-07T08:10:00.000Z");
    const t2 = new Date("2026-12-08T08:10:00.000Z");
    const t2SameDay = new Date("2026-12-08T08:12:00.000Z"); // same 5m/30m/1h/1d slot as t2!

    await runExternalSync({ now: t0, force: true, fixtureDir: FIXTURES_DIR });
    await runExternalSync({ now: t1, force: true, fixtureDir: FIXTURES_DIR });
    const r2 = await runExternalSync({ now: t2, force: true, fixtureDir: FIXTURES_DIR });
    assert.ok(r2.every((x) => x.status === "ok" || x.status === "partial"));

    // Verify vendor deduplication on LLMStatus: 3 vendors (openai, anthropic, gemini), NOT 5 models!
    const llmCurRes = r2.find((x) => x.jobType === "vendor_current");
    const llmDailyRes = r2.find((x) => x.jobType === "vendor_daily");
    assert.equal(llmCurRes?.recordsWritten, 3, "LLMStatus vendor_current must write 3 vendor rows");
    assert.equal(llmDailyRes?.recordsWritten, 3, "LLMStatus vendor_daily must write 3 vendor rows");

    // After 3 runs across 3 days:
    // - OpenRouter endpoints: 5 models * 2 versions = 10 rows (raw_payload = '{}')
    // - LLMStatus vendor_current: 3 vendors * 2 versions = 6 rows (model_id IS NULL)
    // - LLMStatus vendor_daily: 3 vendors * 2 versions = 6 rows (model_id IS NULL, NO daily[90]!)
    // - Pricing (litellm + openrouter): 5 models * 2 sources * 2 days = 20 rows (raw_payload = '{}')
    const snapCounts = await queryRows<RowDataPacket>(
      `SELECT source, window_label, COUNT(*) AS cnt,
              SUM(model_id IS NULL) AS null_model_cnt,
              MAX(OCTET_LENGTH(CAST(raw_payload AS CHAR))) AS max_raw_bytes
       FROM external_official_snapshots
       GROUP BY source, window_label`
    );
    const byKey = new Map(snapCounts.map((r) => [`${r.source}:${r.window_label}`, r]));
    assert.equal(Number(byKey.get("openrouter:endpoint_30m_1d")?.cnt), 10);
    assert.equal(Number(byKey.get("openrouter:endpoint_30m_1d")?.null_model_cnt), 0);
    assert.equal(Number(byKey.get("openrouter:endpoint_30m_1d")?.max_raw_bytes), 2); // "{}"

    assert.equal(Number(byKey.get("llmstatus:vendor_current")?.cnt), 6);
    assert.equal(Number(byKey.get("llmstatus:vendor_current")?.null_model_cnt), 6);

    assert.equal(Number(byKey.get("llmstatus:vendor_daily")?.cnt), 6);
    assert.equal(Number(byKey.get("llmstatus:vendor_daily")?.null_model_cnt), 6);
    assert.ok(
      Number(byKey.get("llmstatus:vendor_daily")?.max_raw_bytes) < 1024,
      "vendor_daily must discard daily[90] and stay compact (<1KB)"
    );

    const dailyRawCheck = await queryRows<RowDataPacket>(
      `SELECT raw_payload FROM external_official_snapshots WHERE window_label = 'vendor_daily' LIMIT 1`
    );
    const dailyPayload = parseJsonCol<Record<string, unknown>>(dailyRawCheck[0].raw_payload, {});
    assert.equal("daily" in dailyPayload, false, "vendor_daily must not store raw daily[90] array");
    assert.ok(dailyPayload.dailyCoverage, "vendor_daily must retain dailyCoverage");

    // Verify pricing version pruning (<= 2 days per model*source)
    const priceCounts = await queryRows<RowDataPacket>(
      `SELECT COUNT(*) AS cnt FROM external_official_pricing`
    );
    assert.equal(Number(priceCounts[0].cnt), 20);

    // Verify same-slot re-run merges into existing external_sync_runs row (attempts increments)
    const runsBefore = await queryRows<RowDataPacket>(`SELECT COUNT(*) AS cnt FROM external_sync_runs`);
    await runExternalSync({ now: t2SameDay, force: true, fixtureDir: FIXTURES_DIR });
    const runsAfter = await queryRows<RowDataPacket>(`SELECT COUNT(*) AS cnt FROM external_sync_runs`);
    assert.equal(
      Number(runsAfter[0].cnt),
      Number(runsBefore[0].cnt),
      "Same-slot rerun must merge into existing slot row without inserting new row"
    );

    // Verify same-slot FAILURE does NOT erase last_success_at AND does NOT refresh snapshot collected_at
    const beforeFailRow = await queryRows<RowDataPacket>(
      `SELECT last_success_at, attempts FROM external_sync_runs
       WHERE source = 'litellm' AND job_type = 'pricing'
       ORDER BY slot_start DESC LIMIT 1`
    );
    const beforePriceChecked = await queryRows<RowDataPacket>(
      `SELECT MAX(checked_at) AS max_checked FROM external_official_pricing WHERE source = 'litellm'`
    );
    const badDir = path.resolve(process.cwd(), "tests/fixtures/does-not-exist-t141u");
    const failRes = await runExternalSync({
      now: new Date("2026-12-08T08:13:00.000Z"),
      force: true,
      sources: ["litellm"],
      fixtureDir: badDir,
    });
    assert.equal(failRes[0].status, "error");
    const afterFailRow = await queryRows<RowDataPacket>(
      `SELECT last_success_at, attempts, status FROM external_sync_runs
       WHERE source = 'litellm' AND job_type = 'pricing'
       ORDER BY slot_start DESC LIMIT 1`
    );
    assert.equal(afterFailRow[0].status, "error");
    assert.equal(
      Number(afterFailRow[0].attempts),
      Number(beforeFailRow[0].attempts) + 1
    );
    assert.ok(afterFailRow[0].last_success_at, "Same-slot failure must preserve last_success_at");
    const afterPriceChecked = await queryRows<RowDataPacket>(
      `SELECT MAX(checked_at) AS max_checked FROM external_official_pricing WHERE source = 'litellm'`
    );
    assert.equal(
      String(afterPriceChecked[0].max_checked),
      String(beforePriceChecked[0].max_checked),
      "Failed sync must not refresh pricing checked_at"
    );

    // Verify isJobDue respects cadence even after error (1 minute later must NOT rerun litellm)
    const dueAfterFail = await runExternalSync({
      now: new Date("2026-12-08T08:14:00.000Z"),
      force: false,
      sources: ["litellm"],
      fixtureDir: FIXTURES_DIR,
    });
    assert.equal(dueAfterFail.length, 0, "Failed job must obey source cadence, not retry every minute");

    console.log("[PASS] on-demand storage, vendor dedup, 2-version pruning, slot merging, failure isolation");

    // ------------------------------------------------------------------
    // 2. Snapshot DTO consistency + 90-day read window (before purge)
    // ------------------------------------------------------------------
    const pub1 = await buildAndPublishSnapshot(t2);
    const snapHeadNow = await readPublishedSnapshot(null, t2);
    assert.ok(snapHeadNow);
    assert.equal(snapHeadNow.officialModels.length, 5);
    const opusNow = snapHeadNow.officialModels.find((o) => o.modelId === "claude-opus-5-5");
    const fableNow = snapHeadNow.officialModels.find((o) => o.modelId === "claude-fable-5-2");
    assert.ok(opusNow?.vendorData && fableNow?.vendorData);
    assert.equal(opusNow.vendorData.vendorKey, "anthropic");
    assert.equal(fableNow.vendorData.vendorKey, "anthropic");
    assert.equal(
      opusNow.vendorData.metrics.uptime30dPct?.value,
      fableNow.vendorData.metrics.uptime30dPct?.value,
      "Models sharing a vendor must read the exact same deduplicated vendor record"
    );
    // Verify Gemini stored incidents exclude >90d incidents (fixture had 2026-08-10 incidents >90d before 2026-12-08)
    const gemNow = snapHeadNow.officialModels.find((o) => o.modelId === "gemini-4-neon");
    assert.ok(gemNow?.vendorData?.incidents);
    for (const inc of gemNow.vendorData.incidents) {
      assert.ok(
        new Date(inc.startedAt).getTime() > t2.getTime() - RETENTION_MS,
        `Incident ${inc.id} (${inc.startedAt}) should not exceed 90d window`
      );
    }

    // Advance fixed clock to T_FUTURE = t2 + 90 days + 1 hour:
    // Protected head is STILL readable (relay intact), but ALL official metrics/daily/incidents are >= 90d old -> stripped!
    const tFuture = new Date(t2.getTime() + RETENTION_MS + 3_600_000);
    const headAtFuture = await readPublishedSnapshot(null, tFuture);
    assert.ok(headAtFuture, "Protected head must still be readable even when >90d old");
    for (const om of headAtFuture.officialModels) {
      assert.equal(om.availability, "unavailable");
      assert.equal(Object.keys(om.metrics).length, 0);
      assert.equal(om.vendorData, null);
    }

    // Mixed incident boundary test on applyOfficialReadWindow
    const tCheck = new Date("2026-12-08T12:00:00.000Z");
    const exact90dIso = new Date(tCheck.getTime() - RETENTION_MS).toISOString();
    const inside89dIso = new Date(tCheck.getTime() - RETENTION_MS + 86_400_000).toISOString();
    const syntheticSnap: Snapshot = {
      ...snapHeadNow,
      officialModels: [
        {
          ...gemNow!,
          vendorData: {
            ...gemNow!.vendorData!,
            incidents: [
              {
                id: "inc-in",
                vendorKey: "gemini",
                status: "degraded",
                startedAt: inside89dIso,
                endedAt: null,
                durationSeconds: null,
                peakLatencyMs: 500,
                description: "inside 90d",
                url: "https://llmstatus.net/gemini/incidents/inc-in",
              },
              {
                id: "inc-exp",
                vendorKey: "gemini",
                status: "outage",
                startedAt: exact90dIso,
                endedAt: null,
                durationSeconds: null,
                peakLatencyMs: 900,
                description: "exact 90d expired",
                url: "https://llmstatus.net/gemini/incidents/inc-exp",
              },
            ],
          },
        },
      ],
    };
    const windowed = applyOfficialReadWindow(syntheticSnap, tCheck);
    assert.deepEqual(
      windowed.officialModels[0].vendorData?.incidents?.map((i) => i.id),
      ["inc-in"],
      "Incident at exact 90d boundary must be filtered out while 89d incident remains"
    );

    // Snapshot build at tFuture (BEFORE purge runs!) must also exclude >= 90d external rows
    const { payload: builtAtFuture } = await buildSnapshotPayload(tFuture);
    for (const om of builtAtFuture.officialModels) {
      assert.equal(om.availability, "unavailable");
      assert.equal(Object.keys(om.metrics).length, 0);
      assert.equal(om.vendorData, null);
    }

    console.log("[PASS] 90-day query & public read window (head, archived, boundary incidents)");

    // ------------------------------------------------------------------
    // 3. 90-day batch purge (boundary, 5001 multi-batch, head protection, published expiry)
    // ------------------------------------------------------------------
    const fixedNow = new Date("2027-06-01T00:00:00.000Z");
    const exactExpired = new Date(fixedNow.getTime() - RETENTION_MS); // <= cutoff -> DELETE
    const justInside = new Date(fixedNow.getTime() - RETENTION_MS + 1000); // > cutoff -> KEEP

    // Clean ext tables & insert exact boundary rows
    await execSql(`DELETE FROM external_official_snapshots`);
    await execSql(`DELETE FROM external_official_pricing`);
    await execSql(`DELETE FROM external_sync_runs`);

    await execSql(
      `INSERT INTO external_official_snapshots
         (subject_key, model_id, source, upstream_model_key, upstream_provider, collected_at, source_at, window_label, metrics, raw_payload)
       VALUES
         ('vendor:openai', NULL, 'llmstatus', 'openai', 'openai', ?, ?, 'vendor_current', '{}', '{}'),
         ('vendor:openai', NULL, 'llmstatus', 'openai', 'openai', ?, ?, 'vendor_current', '{}', '{}')`,
      [
        toMysqlUtc(exactExpired),
        toMysqlUtc(exactExpired),
        toMysqlUtc(justInside),
        toMysqlUtc(justInside),
      ]
    );

    await execSql(
      `INSERT INTO external_official_pricing
         (model_id, source, upstream_model_key, effective_date, checked_at, input_usd_per_1m)
       VALUES
         ('gpt-6-2-sol', 'litellm', 'gpt-6.2-sol', '2027-03-02', ?, 2.0),
         ('gpt-6-2-sol', 'litellm', 'gpt-6.2-sol', '2027-03-03', ?, 2.0)`,
      [toMysqlUtc(exactExpired), toMysqlUtc(justInside)]
    );

    // Insert 5001 expired sync_runs + 1 in-window row to verify 5000-row batching & continuation
    const baseExpMs = exactExpired.getTime() - 6_000_000;
    const chunkSize = 500;
    for (let start = 0; start < 5001; start += chunkSize) {
      const end = Math.min(5001, start + chunkSize);
      const vals: string[] = [];
      const params: unknown[] = [];
      for (let i = start; i < end; i++) {
        const ts = toMysqlUtc(new Date(baseExpMs + i * 1000));
        vals.push(`('vendor_current', 'llmstatus', ?, 'ok', 1, ?, ?, 3)`);
        params.push(ts, ts, ts);
      }
      await execSql(
        `INSERT INTO external_sync_runs
           (job_type, source, slot_start, status, attempts, last_attempt_at, last_success_at, records_written)
         VALUES ${vals.join(",")}`,
        params
      );
    }
    const keepSyncTs = toMysqlUtc(justInside);
    await execSql(
      `INSERT INTO external_sync_runs
         (job_type, source, slot_start, status, attempts, last_attempt_at, last_success_at, records_written)
       VALUES ('vendor_current', 'llmstatus', ?, 'ok', 1, ?, ?, 3)`,
      [keepSyncTs, keepSyncTs, keepSyncTs]
    );

    // Setup public snapshots covering preview/published expired/in-window + protected expired head
    const expiredHeadId = pub1.snapshotId;
    await execSql(
      `UPDATE snapshots SET cutoff_at = ?, published_at = ? WHERE id = ?`,
      [toMysqlUtc(exactExpired), toMysqlUtc(exactExpired), expiredHeadId]
    );

    const expiredPreviewId = crypto.randomUUID();
    const keepPreviewId = crypto.randomUUID();
    const expiredPublishedId = crypto.randomUUID();
    const keepPublishedId = crypto.randomUUID();
    const samplePayloadStr = JSON.stringify(snapHeadNow);

    await execSql(
      `INSERT INTO snapshots (id, region, cutoff_at, method_version, state, payload, published_at) VALUES
         (?, 'cn-guangzhou', ?, 'v2-relay-public-official', 'preview', ?, NULL),
         (?, 'cn-guangzhou', ?, 'v2-relay-public-official', 'preview', ?, NULL),
         (?, 'cn-guangzhou', ?, 'v2-relay-public-official', 'published', ?, ?),
         (?, 'cn-guangzhou', ?, 'v2-relay-public-official', 'published', ?, ?)`,
      [
        expiredPreviewId,
        toMysqlUtc(exactExpired),
        samplePayloadStr,
        keepPreviewId,
        toMysqlUtc(justInside),
        samplePayloadStr,
        expiredPublishedId,
        toMysqlUtc(exactExpired),
        samplePayloadStr,
        toMysqlUtc(exactExpired),
        keepPublishedId,
        toMysqlUtc(justInside),
        samplePayloadStr,
        toMysqlUtc(justInside),
      ]
    );

    // BEFORE purge runs: expired non-head published snapshot MUST already return null on public read!
    const expReadBeforePurge = await readPublishedSnapshot(expiredPublishedId, fixedNow);
    assert.equal(expReadBeforePurge, null, "Expired non-head published snapshot must return null even before purge");
    const keepReadBeforePurge = await readPublishedSnapshot(keepPublishedId, fixedNow);
    assert.ok(keepReadBeforePurge, "In-window published snapshot must remain readable");

    const keepPayloadBefore = await queryRows<RowDataPacket>(
      `SELECT CAST(payload AS CHAR) AS raw FROM snapshots WHERE id = ?`,
      [keepPublishedId]
    );

    // Test maxBatches=1 stops cleanly with hasMore=true (continuation across ticks)
    const prevSyncFlag = process.env.EXTERNAL_SYNC_ENABLED;
    process.env.EXTERNAL_SYNC_ENABLED = "0"; // Purge must work even when sync is disabled!
    const partialPurge = await runRetentionPurge({
      now: fixedNow,
      batchSize: 5000,
      maxBatches: 1,
    });
    assert.equal(partialPurge.skipped, false);
    assert.equal(partialPurge.batchesRun, 1);
    assert.equal(partialPurge.hasMore, true, "Should signal hasMore=true when hitting maxBatches");

    // Full purge drains remaining 5001 sync_runs + boundary ext rows + expired non-head snapshots
    const fullPurge = await runRetentionPurge({
      now: fixedNow,
      batchSize: 5000,
      maxBatches: 10,
    });
    if (prevSyncFlag === undefined) delete process.env.EXTERNAL_SYNC_ENABLED;
    else process.env.EXTERNAL_SYNC_ENABLED = prevSyncFlag;

    assert.equal(fullPurge.skipped, false);
    assert.equal(fullPurge.hasMore, false);
    assert.equal(
      partialPurge.externalSnapshotsDeleted + fullPurge.externalSnapshotsDeleted,
      1
    );
    assert.equal(
      partialPurge.externalPricingDeleted + fullPurge.externalPricingDeleted,
      1
    );
    assert.equal(
      partialPurge.externalSyncRunsDeleted + fullPurge.externalSyncRunsDeleted,
      5001
    );
    assert.equal(
      partialPurge.publicSnapshotsDeleted + fullPurge.publicSnapshotsDeleted,
      2,
      "Must delete expiredPreviewId + expiredPublishedId, and KEEP expiredHeadId + keepPreviewId + keepPublishedId"
    );

    // Confirm remaining rows
    const remExtSnap = await queryRows<RowDataPacket>(`SELECT COUNT(*) AS cnt FROM external_official_snapshots`);
    const remExtPrice = await queryRows<RowDataPacket>(`SELECT COUNT(*) AS cnt FROM external_official_pricing`);
    const remSync = await queryRows<RowDataPacket>(`SELECT COUNT(*) AS cnt FROM external_sync_runs`);
    assert.equal(Number(remExtSnap[0].cnt), 1);
    assert.equal(Number(remExtPrice[0].cnt), 1);
    assert.equal(Number(remSync[0].cnt), 1);

    const remPub = await queryRows<RowDataPacket>(`SELECT id FROM snapshots`);
    const remIds = new Set(remPub.map((r) => String(r.id)));
    assert.equal(remIds.has(expiredHeadId), true, "Current head must be protected from purge");
    assert.equal(remIds.has(keepPreviewId), true);
    assert.equal(remIds.has(keepPublishedId), true);
    assert.equal(remIds.has(expiredPreviewId), false);
    assert.equal(remIds.has(expiredPublishedId), false);

    // Confirm in-window snapshot payload bytes were untouched (immutable!)
    const keepPayloadAfter = await queryRows<RowDataPacket>(
      `SELECT CAST(payload AS CHAR) AS raw FROM snapshots WHERE id = ?`,
      [keepPublishedId]
    );
    assert.equal(keepPayloadAfter[0].raw, keepPayloadBefore[0].raw);

    // Now rotate head to keepPublishedId -> old expiredHeadId becomes non-head and MUST be purged on next tick!
    await execSql(`UPDATE snapshot_head SET snapshot_id = ? WHERE region = 'cn-guangzhou'`, [
      keepPublishedId,
    ]);
    const afterHeadSwitchPurge = await runRetentionPurge({
      now: fixedNow,
      batchSize: 5000,
      maxBatches: 10,
    });
    assert.equal(afterHeadSwitchPurge.publicSnapshotsDeleted, 1);
    const oldHeadCheck = await queryRows<RowDataPacket>(
      `SELECT id FROM snapshots WHERE id = ?`,
      [expiredHeadId]
    );
    assert.equal(oldHeadCheck.length, 0, "Former head must be purged after head rotation");

    console.log("[PASS] 90-day batch purge (5001 multi-batch, head protection, post-rotation expiry, immutability)");
    console.log("ALL T141U RETENTION & ON-DEMAND STORAGE TESTS PASSED");
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error("RETENTION TEST FAILED:", err);
  process.exit(1);
});
