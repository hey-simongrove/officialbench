import { runRetentionPurge } from "@ob/core/external-baseline/retention";
/**
 * Relay-only + public official baseline E2E verification suite (t136u).
 * MUST ONLY run against local Homebrew MySQL `officialbench_test` (.env.test)
 * with ALLOW_MOCK_UPSTREAM=1. Never touches paid APIs or cloud databases.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { RowDataPacket } from "mysql2/promise";
import {
  applyStationModel,
  createModel,
  createStation,
  getStation,
  reorderModels,
  reorderPinnedStations,
  setStationEnabled,
  setStationPinned,
  updateModel,
  updateStation,
  upsertStationModel,
} from "@ob/core/catalog";
import { closePool, execSql, parseJsonCol, queryRows } from "@ob/core/db";
import { runExternalSync } from "@ob/core/external-baseline/sync";
import { rotateEncryptedCredentials } from "@ob/core/secrets";
import {
  buildAndPublishSnapshot,
  isAutoPublishDue,
  createSnapshotPreview,
  publishSnapshot,
  readPublishedSnapshot,
} from "@ob/core/snapshot";
import {
  CURRENT_METHOD_VERSION,
  leaseNextTask,
  renewTaskLease,
  reportTaskResult,
  scheduleDueSlots,
  skipTaskStepLeg,
  startTaskStep,
} from "@ob/core/tasks";
import { executeLeasedTask, type ControlPlaneClient } from "@ob/worker/runner/execute";
import { getHomeModelTabs } from "../apps/web/src/components/home/home-snapshot-helpers";
import type { Leg } from "@ob/contracts/public";
import type { ReportResultRequest } from "@ob/contracts/runner";

function assertTestDatabase() {
  const url = process.env.DATABASE_URL || "";
  const isLocal = url.includes("127.0.0.1") || url.includes("localhost");
  if (!isLocal || !url.includes("officialbench_test")) {
    throw new Error(
      "Refusing to run destructive E2E outside local officialbench_test database!"
    );
  }
  if (process.env.ALLOW_MOCK_UPSTREAM !== "1") {
    throw new Error("ALLOW_MOCK_UPSTREAM=1 is required for mock E2E verification.");
  }
}

let relayCalls = 0;
const observedAuthByModel = new Map<string, string[]>();
const observedUpstreamByModel = new Map<string, string[]>();

function startMockRelayUpstream(tag: string): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      relayCalls += 1;
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
        string,
        unknown
      >;
      const reqModel = String(body.model ?? "");
      const auth = String(req.headers.authorization ?? "");
      const list = observedAuthByModel.get(reqModel) ?? [];
      list.push(auth);
      observedAuthByModel.set(reqModel, list);
      const upList = observedUpstreamByModel.get(reqModel) ?? [];
      upList.push(tag);
      observedUpstreamByModel.set(reqModel, upList);

      const messages = (body.messages ?? body.input ?? []) as Array<{
        role: string;
        content: string;
      }>;
      const lastUser =
        [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

      let answer = "OK";
      if (lastUser.includes("Reply with the exact token")) {
        answer = lastUser.split(":").pop()?.trim() ?? "OB-TEST";
      } else if (lastUser.includes("Echo exactly:")) {
        answer = lastUser.split("Echo exactly:").pop()?.trim() ?? "NAT";
      } else if (lastUser.includes("numbered list from 1 to")) {
        answer = Array.from({ length: 20 }, (_, i) => `${i + 1}. item-${i + 1}`).join("\n");
      }

      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
        const chunk1 = {
          id: "chatcmpl-mock",
          choices: [{ delta: { content: answer } }],
        };
        const chunk2 = {
          id: "chatcmpl-mock",
          choices: [{ delta: {}, finish_reason: "stop" }],
          usage: {
            prompt_tokens: 48,
            completion_tokens: 12,
            prompt_tokens_details: { cached_tokens: 0 },
          },
        };
        res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
        res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-mock",
          choices: [{ message: { role: "assistant", content: answer } }],
          usage: { prompt_tokens: 48, completion_tokens: 12 },
        })
      );
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, port: addr.port });
    });
  });
}

async function resetTestTables() {
  await execSql(
    `INSERT INTO snapshot_head (region, snapshot_id) VALUES ('cn-guangzhou', NULL), ('us-new-york', NULL)
     ON DUPLICATE KEY UPDATE snapshot_id = NULL`
  );
  const tables = [
    "snapshots",
    "reviews",
    "probe_runs",
    "probe_tasks",
    "station_models",
    "encrypted_credentials",
    "stations",
    "external_official_pricing",
    "external_official_snapshots",
    "external_sync_runs",
    "models",
  ];
  for (const t of tables) {
    await execSql(`DELETE FROM ${t}`);
  }
}

async function main() {
  assertTestDatabase();
  const { server, port } = await startMockRelayUpstream("default");
  const { server: googleServer, port: googlePort } = await startMockRelayUpstream("google");

  try {
    await resetTestTables();

    // 1. Create 4 models covering all 4 (probe_enabled, home_visible) combinations
    await createModel({
      id: "claude-opus-5-5",
      displayName: "Claude Opus 5.5",
      shortName: "Opus 5.5",
      vendor: "Anthropic",
      probeEnabled: true,
      homeVisible: true,
      displayOrder: 10,
      externalSourceKeys: {
        openrouter: "anthropic/claude-opus-5.5",
        litellm: "claude-opus-5-5",
        llmstatus: "anthropic",
      },
    });
    await createModel({
      id: "gpt-6-2-sol",
      displayName: "GPT-6.2 Sol",
      shortName: "GPT-6.2 Sol",
      vendor: "OpenAI",
      probeEnabled: false,
      homeVisible: true,
      displayOrder: 20,
      externalSourceKeys: {
        openrouter: "openai/gpt-6.2-sol",
        litellm: "gpt-6.2-sol",
        llmstatus: "openai",
      },
    });
    await createModel({
      id: "gemini-4-neon",
      apiModel: "gemini-4.0-neon",
      displayName: "Gemini 4 Neon",
      shortName: "Gemini 4",
      vendor: "Google",
      probeEnabled: true,
      homeVisible: false,
      displayOrder: 30,
      externalSourceKeys: {
        openrouter: "google/gemini-4-neon",
        litellm: "gemini/gemini-4-neon",
        llmstatus: "gemini",
      },
    });
    await createModel({
      id: "gpt-6-2-astra",
      displayName: "GPT-6.2 Astra",
      shortName: "GPT-6.2 Astra",
      vendor: "OpenAI",
      probeEnabled: false,
      homeVisible: false,
      displayOrder: 40,
      externalSourceKeys: {
        openrouter: "openai/gpt-6.2-astra",
        litellm: "gpt-6.2-astra",
        llmstatus: "openai",
      },
    });

    // Reject invalid llmstatus update
    await assert.rejects(
      () =>
        updateModel("claude-opus-5-5", {
          expectedRevision: 1,
          externalSourceKeys: { llmstatus: "openai" },
        }),
      /不一致/
    );

    // 3. Run fixture-backed external sync (only models where probe_enabled=1 OR home_visible=1)
    const fixturesDir = path.resolve(
      process.cwd(),
      "tests/fixtures/external-baseline"
    );
    const syncResults = await runExternalSync({
      force: true,
      fixtureDir: fixturesDir,
    });
    assert.ok(syncResults.every((r) => r.status === "ok" || r.status === "partial"));

    // Confirm gpt-6-2-astra (0,0) was NOT synced
    const astraRows = await queryRows<RowDataPacket>(
      `SELECT COUNT(*) AS cnt FROM external_official_snapshots WHERE model_id = 'gpt-6-2-astra'`
    );
    assert.equal(Number(astraRows[0].cnt), 0);

    // 4. Create station with master-slave API Base URLs & API Keys
    const st = await createStation({
      slug: "mock-relay-station",
      name: "Mock Relay Station",
      channelType: "pure-official",
      channelLabel: "纯官转",
      summary: "Local mock verification station",
      priceCurrency: "USD",
      apiBaseUrls: {
        default: `http://127.0.0.1:${port}`,
        google: `http://127.0.0.1:${googlePort}`,
      },
      apiRoutes: { openaiChat: "/v1/chat/completions" },
      apiKeys: {
        default: "sk-station-default-0000",
        anthropic: "sk-station-anthropic-9999",
      },
    });
    assert.equal(st.apiBaseUrls.default, `http://127.0.0.1:${port}`);
    assert.equal(st.apiBaseUrls.google, `http://127.0.0.1:${googlePort}`);
    assert.equal(st.apiKeys?.default, "••••••••");
    assert.equal(st.apiKeys?.anthropic, "••••••••");
    await setStationEnabled(st.id, {
      enabled: true,
      expectedRevision: st.revision,
    });

    // claude-opus-5-5: default URL + model-level API key overriding station anthropic & default keys
    const opusSm = await upsertStationModel(st.id, "claude-opus-5-5", {
      protocols: ["openaiChat"],
      apiKey: "sk-opus-key-1111",
      inputPrice: "5",
      outputPrice: "25",
      cacheInputPrice: "0.5",
      expectedVersion: 0,
    });
    assert.equal(opusSm.inputPrice, "5");
    assert.equal(opusSm.outputPrice, "25");
    assert.equal(opusSm.cacheInputPrice, "0.5");
    await applyStationModel(st.id, "claude-opus-5-5", {
      enabled: true,
      expectedVersion: opusSm.configVersion,
    });

    // gpt-6-2-sol: default URL + model-level API key
    const solSm = await upsertStationModel(st.id, "gpt-6-2-sol", {
      protocols: ["openaiChat"],
      apiKey: "sk-sol-key-2222",
      inputPrice: "5",
      outputPrice: "25",
      expectedVersion: 0,
    });
    await applyStationModel(st.id, "gpt-6-2-sol", {
      enabled: true,
      expectedVersion: solSm.configVersion,
    });

    // gemini-4-neon: google vendor URL override + falls back to station default master key
    const gemSm = await upsertStationModel(st.id, "gemini-4-neon", {
      protocols: ["openaiChat"],
      inputPrice: "5",
      outputPrice: "25",
      expectedVersion: 0,
    });
    assert.equal(gemSm.apiKey, null);
    assert.equal(gemSm.configured, true);
    await applyStationModel(st.id, "gemini-4-neon", {
      enabled: true,
      expectedVersion: gemSm.configVersion,
    });

    // Credential rotation preserves decryption (2 station keys + 2 model keys = 4)
    const prevKey = process.env.SECRET_MASTER_KEY!;
    const prevVersion = process.env.SECRET_MASTER_KEY_VERSION || "v1";
    const nextKey = crypto.randomBytes(32).toString("base64");
    process.env.SECRET_MASTER_KEY = nextKey;
    process.env.SECRET_MASTER_KEY_VERSION = "v2";
    process.env.SECRET_MASTER_KEY_PREVIOUS = prevKey;
    process.env.SECRET_MASTER_KEY_PREVIOUS_VERSION = prevVersion;
    const rot = await rotateEncryptedCredentials();
    assert.equal(rot.rotated, 4);

    process.env.SECRET_MASTER_KEY = prevKey;
    process.env.SECRET_MASTER_KEY_VERSION = prevVersion;
    process.env.SECRET_MASTER_KEY_PREVIOUS = nextKey;
    process.env.SECRET_MASTER_KEY_PREVIOUS_VERSION = "v2";
    const rotBack = await rotateEncryptedCredentials();
    assert.equal(rotBack.rotated, 4);
    delete process.env.SECRET_MASTER_KEY_PREVIOUS;
    delete process.env.SECRET_MASTER_KEY_PREVIOUS_VERSION;

    const loadedSt = await getStation(st.id);
    assert.equal(loadedSt.apiKeys?.default, "••••••••");
    assert.equal(
      loadedSt.mappings?.find((m) => m.modelId === "gemini-4-neon")?.configured,
      true
    );

    // Clear & re-set credential on gpt-6-2-sol
    const solSmRows = await queryRows<RowDataPacket>(
      `SELECT config_version FROM station_models WHERE station_id = ? AND model_id = 'gpt-6-2-sol'`,
      [st.id]
    );
    const cleared = await upsertStationModel(st.id, "gpt-6-2-sol", {
      apiKey: "",
      expectedVersion: Number(solSmRows[0].config_version),
    });
    await upsertStationModel(st.id, "gpt-6-2-sol", {
      apiKey: "sk-sol-key-2222",
      expectedVersion: cleared.configVersion,
    });

    // 5. Schedule due slots -> ONLY probe_enabled=1 models (claude-opus-5-5 & gemini-4-neon)
    const now = new Date();
    const sched = await scheduleDueSlots({ now });
    assert.ok(sched.createdTasks > 0);
    const nyStart = new Date(now);
    nyStart.setUTCMinutes(0, 0, 0);
    const nySchedule = await scheduleDueSlots({ now: nyStart, region: "us-new-york" });
    assert.equal(await isAutoPublishDue(new Date(+nyStart + 599_999), "us-new-york"), false);
    assert.equal(await isAutoPublishDue(new Date(+nyStart + 600_000), "us-new-york"), true);
    assert.equal(await isAutoPublishDue(now, "cn-guangzhou"), false);
    assert.equal(nySchedule.createdTasks, sched.createdTasks);
    assert.equal((await scheduleDueSlots({ now, region: "us-new-york" })).createdTasks, 0);
    const nyLease = await leaseNextTask("ny-e2e-worker", now, "us-new-york");
    assert.equal(nyLease?.region, "us-new-york");
    const taskModels = await queryRows<RowDataPacket>(
      `SELECT DISTINCT model_id, source FROM probe_tasks`
    );
    const scheduledModelIds = new Set(taskModels.map((r) => String(r.model_id)));
    assert.equal(scheduledModelIds.has("claude-opus-5-5"), true);
    assert.equal(scheduledModelIds.has("gemini-4-neon"), true);
    assert.equal(scheduledModelIds.has("gpt-6-2-sol"), false, "(0,1) must not generate tasks");
    assert.equal(scheduledModelIds.has("gpt-6-2-astra"), false, "(0,0) must not generate tasks");
    assert.ok(taskModels.every((r) => String(r.source) !== "calibration"));

    // 6. Execute leased tasks via relay-only runner
    const controlClient: ControlPlaneClient = {
      lease: () => leaseNextTask("e2e-worker", now),
      start: async (taskId: string, leaseEpoch: number, step: number, legs: Leg[]) => {
        await startTaskStep(taskId, "e2e-worker", { leaseEpoch, step, legs });
        return true;
      },
      renew: async (taskId: string, leaseEpoch: number) => {
        await renewTaskLease(taskId, "e2e-worker", leaseEpoch);
      },
      report: async (taskId: string, body: ReportResultRequest) => {
        await reportTaskResult(taskId, "e2e-worker", body);
      },
      skip: async (taskId: string, leaseEpoch: number, step: number, leg: Leg) => {
        await skipTaskStepLeg(taskId, "e2e-worker", leaseEpoch, step, leg, "skipped");
      },
    };

    let executed = 0;
    while (executed < 12) {
      const leased = await controlClient.lease();
      if (!leased) break;
      assert.equal(leased.region, "cn-guangzhou");
      assert.equal("official" in leased.targets, false);
      await executeLeasedTask(controlClient, leased);
      executed += 1;
      if (executed <= 2) {
        assert.equal(leased.scenario, "heartbeat");
        assert.equal(await isAutoPublishDue(now, "cn-guangzhou"), executed === 2);
      }
    }
    assert.ok(executed > 0);
    assert.ok(relayCalls > 0);

    // Verify master-slave URL & API Key precedence:
    // - claude-opus-5-5 -> default URL + model key
    // - gemini-4.0-neon -> google vendor URL + default master key
    assert.ok(
      (observedAuthByModel.get("claude-opus-5-5") ?? []).length > 0 &&
        (observedAuthByModel.get("claude-opus-5-5") ?? []).every(
          (a) => a === "Bearer sk-opus-key-1111"
        )
    );
    assert.ok(
      (observedUpstreamByModel.get("claude-opus-5-5") ?? []).every(
        (u) => u === "default"
      )
    );
    assert.ok(
      (observedAuthByModel.get("gemini-4.0-neon") ?? []).length > 0 &&
        (observedAuthByModel.get("gemini-4.0-neon") ?? []).every(
          (a) => a === "Bearer sk-station-default-0000"
        )
    );
    assert.ok(
      (observedUpstreamByModel.get("gemini-4.0-neon") ?? []).every(
        (u) => u === "google"
      )
    );

    // 7. Reject forged official leg in reportTaskResult
    const anyTask = await queryRows<RowDataPacket>(
      `SELECT id, lease_epoch FROM probe_tasks WHERE region='cn-guangzhou' AND lease_epoch > 0 LIMIT 1`
    );
    await assert.rejects(
      () =>
        reportTaskResult(String(anyTask[0].id), "e2e-worker", {
          leaseEpoch: Number(anyTask[0].lease_epoch),
          step: 1,
          leg: "official" as unknown as "relay",
          outcome: "ok",
          httpCode: 200,
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          timings: {
            ttftMs: 100,
            streamMs: 200,
            itlJitterMs: null,
            visibleTokensAfterFirst: null,
          },
          usage: null,
          checks: {},
          evidence: { summary: "forged" },
        }),
      /relay/i
    );

    // 8. Build & publish v2 snapshot
    assert.equal(await readPublishedSnapshot(null, now, "us-new-york"), null);
    const [gzHead, nyHead] = await Promise.all([
      buildAndPublishSnapshot(now),
      buildAndPublishSnapshot(now, "us-new-york"),
    ]);
    const nySnapshot = await readPublishedSnapshot(null, now, "us-new-york");
    assert.equal(nySnapshot?.snapshotId, nyHead.snapshotId);
    assert.equal(nySnapshot?.region, "us-new-york");
    assert.equal(nySnapshot?.stats.probes24h, 0);
    assert.equal(await readPublishedSnapshot(gzHead.snapshotId, now, "us-new-york"), null);
    const readBack = await readPublishedSnapshot();
    assert.ok(readBack);
    assert.equal(readBack.snapshotId, gzHead.snapshotId);
    assert.equal(readBack.region, "cn-guangzhou");
    assert.equal(await isAutoPublishDue(now, "cn-guangzhou"), false);
    for (const { relay } of readBack.observations) {
      const hours = relay.uptimeHourly24h!;
      assert.equal(hours.length, 24);
      assert.equal(Date.parse(hours[0].rate.windowStart), Date.parse(relay.uptime24h!.windowStart));
      assert.equal(hours[23].rate.windowEnd, now.toISOString());
      assert.equal(hours[22].rate.value, null);
      assert.equal(relay.uptime24h!.sampleCount, hours.reduce((n, h) => n + h.rate.sampleCount, 0));
    }
    assert.ok(readBack.stats.probes24h > 0);
    assert.equal(readBack.schemaVersion, 2);
    assert.equal(readBack.methodVersion, CURRENT_METHOD_VERSION);

    // Dual switch visibility checks in snapshot:
    const snapModelIds = readBack.models.map((m) => m.id);
    assert.ok(snapModelIds.includes("claude-opus-5-5"));
    assert.ok(snapModelIds.includes("gpt-6-2-sol"));
    assert.ok(snapModelIds.includes("gemini-4-neon"));
    assert.ok(!snapModelIds.includes("gpt-6-2-astra"));

    // Home tabs strictly include homeVisible=true only
    const homeTabIds = getHomeModelTabs(readBack).map((t) => t.id);
    assert.deepEqual(homeTabIds, ["claude-opus-5-5", "gpt-6-2-sol"]);

    // OfficialModels populated with LiteLLM + OpenRouter + LLMStatus
    const opusOff = readBack.officialModels.find((o) => o.modelId === "claude-opus-5-5");
    assert.ok(opusOff);
    assert.equal(opusOff.metrics.inputUsdPer1M?.value, 4);
    assert.equal(opusOff.vendorData?.vendorKey, "anthropic");

    const gemOff = readBack.officialModels.find((o) => o.modelId === "gemini-4-neon");
    assert.ok(gemOff);
    assert.equal(gemOff.vendorData?.latencySemantics, "unspecified");

    // Observations include the regional fidelity score without private comparison fields
    assert.ok(readBack.observations.length >= 1);
    for (const o of readBack.observations) {
      const rec = o as unknown as Record<string, unknown>;
      assert.equal("official" in rec, false);
      assert.equal("fidelityScore" in rec, true);
      assert.equal("fidelityDelta" in rec, false);
      assert.equal("alert" in rec, false);
    }

    // Verify snapshot includes both model-keyed and station-vendor-fallback models
    const snapStation = readBack.stations.find((s) => s.slug === "mock-relay-station");
    assert.ok(snapStation);
    assert.ok(snapStation.modelIds.includes("claude-opus-5-5"));
    assert.ok(snapStation.modelIds.includes("gemini-4-neon"));
    const opusPrice = snapStation.prices.find((p) => p.modelId === "claude-opus-5-5");
    assert.equal(opusPrice?.inputAmount, "5");
    assert.equal(opusPrice?.outputAmount, "25");
    assert.equal(opusPrice?.cacheInputAmount, "0.5");
    const gemPrice = snapStation.prices.find((p) => p.modelId === "gemini-4-neon");
    assert.equal(gemPrice?.inputAmount, "5");
    assert.equal(gemPrice?.outputAmount, "25");

    // Verify clearing master default key disables models relying on it (gemini-4-neon), while claude-opus-5-5 stays enabled
    const stBeforeClear = await getStation(st.id);
    const stAfterClear = await updateStation(st.id, {
      expectedRevision: stBeforeClear.revision,
      apiKeys: { default: null, anthropic: "sk-station-anthropic-9999" },
    });
    assert.equal(stAfterClear.apiKeys?.default, undefined);
    const gemAfterClear = stAfterClear.mappings?.find((m) => m.modelId === "gemini-4-neon");
    assert.equal(gemAfterClear?.enabled, false);
    assert.equal(gemAfterClear?.configured, false);
    const opusAfterClear = stAfterClear.mappings?.find((m) => m.modelId === "claude-opus-5-5");
    assert.equal(opusAfterClear?.enabled, true);

    // Verify apiModel is freely mutable while PK id stays immutable
    const solBefore = await queryRows<RowDataPacket>(
      `SELECT revision FROM models WHERE id = 'gpt-6-2-sol'`
    );
    await assert.rejects(
      () =>
        updateModel("gpt-6-2-sol", {
          expectedRevision: Number(solBefore[0].revision),
          id: "gpt-6-3-sol",
        }),
      /不可修改|MODEL_ID_IMMUTABLE/i
    );
    const updatedSol = await updateModel("gpt-6-2-sol", {
      expectedRevision: Number(solBefore[0].revision),
      apiModel: "gpt-6.3-sol",
    });
    assert.equal(updatedSol.id, "gpt-6-2-sol");
    assert.equal(updatedSol.apiModel, "gpt-6.3-sol");
    const stAfterUpdate = await getStation(st.id);
    const solMapping = stAfterUpdate.mappings?.find((m) => m.modelId === "gpt-6-2-sol");
    assert.equal(solMapping?.apiModel, "gpt-6.3-sol");
    assert.equal(solMapping?.apiKey, "••••••••");

    // Verify model reordering
    const reorderedModels = await reorderModels([
      "gemini-4-neon",
      "gpt-6-2-sol",
      "claude-opus-5-5",
      "gpt-6-2-astra",
    ]);
    assert.deepEqual(
      reorderedModels.map((m) => m.id),
      ["gemini-4-neon", "gpt-6-2-sol", "claude-opus-5-5", "gpt-6-2-astra"]
    );
    assert.deepEqual(
      reorderedModels.map((m) => m.displayOrder),
      [10, 20, 30, 40]
    );

    // Verify station multi-pinning (newest pinned goes first) + pinned-only reorder
    const stB = await createStation({
      slug: "beta-relay",
      name: "Beta Relay",
      channelType: "hybrid",
    });
    const stC = await createStation({
      slug: "charlie-relay",
      name: "Charlie Relay",
      channelType: "hybrid",
    });
    const pinned1 = await setStationPinned(stB.id, { pinned: true });
    assert.equal(pinned1[0].id, stB.id);
    assert.equal(pinned1[0].pinOrder, 1);

    const pinned2 = await setStationPinned(stC.id, { pinned: true });
    assert.deepEqual(
      pinned2.slice(0, 2).map((s) => [s.id, s.pinOrder]),
      [
        [stC.id, 1],
        [stB.id, 2],
      ]
    );
    assert.equal(pinned2[2].pinOrder, null);

    await assert.rejects(
      () => reorderPinnedStations([st.id, stC.id]),
      /已置顶/
    );
    const reorderedPinned = await reorderPinnedStations([stB.id, stC.id]);
    assert.deepEqual(
      reorderedPinned.slice(0, 2).map((s) => [s.id, s.pinOrder]),
      [
        [stB.id, 1],
        [stC.id, 2],
      ]
    );

    const afterUnpin = await setStationPinned(stB.id, { pinned: false });
    assert.equal(afterUnpin[0].id, stC.id);
    assert.equal(afterUnpin[0].pinOrder, 1);
    assert.equal(afterUnpin.find((s) => s.id === stB.id)?.pinOrder, null);

    // 9. Fresh preview publishes cleanly (cutoff slightly after previous publish)
    const v2Preview = await createSnapshotPreview(new Date(now.getTime() + 5_000));
    await publishSnapshot(v2Preview.snapshot.snapshotId);

    const afterRetention = new Date(Date.now() + 91 * 86_400_000);
    const purge = await runRetentionPurge({ now: afterRetention });
    assert.equal(purge.publicSnapshotsDeleted, 1);
    assert.equal(await readPublishedSnapshot(gzHead.snapshotId, afterRetention), null);
    assert.equal(
      (await readPublishedSnapshot(null, afterRetention))?.snapshotId,
      v2Preview.previewId
    );
    assert.equal(
      (await readPublishedSnapshot(null, afterRetention, "us-new-york"))?.snapshotId,
      nyHead.snapshotId
    );

    console.log("ALL RELAY-ONLY + GUANZHI V2 E2E VERIFICATIONS PASSED");
  } finally {
    server.close();
    googleServer.close();
    await closePool();
  }
}

main().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
