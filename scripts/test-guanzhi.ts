/**
 * Unit & fixture verification suite for t136u (guanzhi-impl.md §9).
 * Tests all normalization, edge cases, HTTP allowlist, latency eligibility,
 * and v1->v2 archive snapshot adaptation without calling paid APIs or mutating prod DB.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeLiteLlmEntry,
  normalizeLlmStatusCurrent,
  normalizeLlmStatusDaily,
  normalizeOpenRouterCatalogModel,
  normalizeOpenRouterEndpoints,
  validateExternalSourceKeys,
} from "@ob/core/external-baseline/normalize";
import { safePublicGetJson } from "@ob/core/external-baseline/fetchers/http";
import {
  adjustRelayTtftP50,
  evaluateLatencyRankEligibility,
  normalizeRelayTtft,
} from "@ob/core/scoring";

const FIXTURES_DIR = path.resolve(process.cwd(), "tests/fixtures/external-baseline");

function loadJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), "utf8"));
}

async function testValidation() {
  // Valid keys
  const ok = validateExternalSourceKeys(
    {
      openrouter: "anthropic/claude-opus-5.5",
      litellm: "claude-opus-5-5",
      llmstatus: "anthropic",
    },
    "Anthropic"
  );
  assert.equal(ok?.llmstatus, "anthropic");

  // Disallowed llmstatus vendor
  assert.throws(
    () => validateExternalSourceKeys({ llmstatus: "deepseek" }, "DeepSeek"),
    /llmstatus/
  );
  // Mismatched vendor vs llmstatus
  assert.throws(
    () => validateExternalSourceKeys({ llmstatus: "openai" }, "Anthropic"),
    /不一致/
  );
  // Path traversal / protocol in model key
  assert.throws(
    () => validateExternalSourceKeys({ openrouter: "https://evil.com/x" }, "OpenAI"),
    /非法字符/
  );
  assert.throws(
    () => validateExternalSourceKeys({ openrouter: "../etc/passwd" }, "OpenAI"),
    /非法字符/
  );
  // Unknown key rejected
  assert.throws(
    () => validateExternalSourceKeys({ custom: "foo" }, "OpenAI"),
    /不允许的键/
  );

  console.log("[PASS] external_source_keys validation");
}

async function testOpenRouterFixturesAndEdgeCases() {
  const catalogRaw = loadJson("openrouter-models.json") as {
    data: Array<{ id: string }>;
  };
  const claude = catalogRaw.data.find((m) => m.id === "anthropic/claude-opus-5.5");
  assert.ok(claude, "fixture must include anthropic/claude-opus-5.5");
  const normCat = normalizeOpenRouterCatalogModel(claude, "anthropic/claude-opus-5.5");
  assert.ok(normCat);
  assert.ok((normCat.contextWindow ?? 0) >= 200_000);

  // Saved endpoints fixture: official first-party filtering
  const endpointsRaw = loadJson("openrouter-endpoints.json") as Record<string, unknown>;
  const opusEp = normalizeOpenRouterEndpoints(
    endpointsRaw["anthropic/claude-opus-5.5"],
    "Anthropic",
    "anthropic/claude-opus-5.5"
  );
  assert.ok(opusEp);
  assert.equal(opusEp.upstreamProvider, "anthropic");
  assert.ok(opusEp.metrics.uptime30mPct !== undefined);
  assert.ok(opusEp.metrics.uptime1dPct !== undefined);
  // Null latency/tps upstream must remain null/absent, never fabricated as 0
  assert.equal(opusEp.metrics.ttftP50Ms ?? null, null);
  assert.equal(opusEp.metrics.tpsP50 ?? null, null);

  // Third-party only endpoints must be ignored
  const thirdPartyOnly = normalizeOpenRouterEndpoints(
    {
      data: {
        endpoints: [
          { tag: "amazon-bedrock", uptime_last_30m: 99.9, uptime_last_1d: 99.8 },
          { tag: "google-vertex", uptime_last_30m: 99.5, uptime_last_1d: 99.4 },
        ],
      },
    },
    "Anthropic",
    "anthropic/claude-opus-5.5"
  );
  assert.equal(thirdPartyOnly, null);

  // Multiple first-party endpoints + partial percentiles (P50 present, P95 null)
  const multi = normalizeOpenRouterEndpoints(
    {
      data: {
        endpoints: [
          {
            tag: "openai",
            uptime_last_30m: 99.1,
            uptime_last_1d: null,
            latency_last_30m: { p50: 410, p95: null },
            throughput_last_30m: { p50: 62.5 },
          },
          {
            tag: "openai",
            uptime_last_30m: 99.8,
            uptime_last_1d: 99.95,
            latency_last_30m: { p50: 380, p95: null },
            throughput_last_30m: { p50: 71.2 },
          },
        ],
      },
    },
    "OpenAI",
    "openai/gpt-6.2-sol"
  );
  assert.ok(multi);
  assert.equal(multi.metrics.uptime1dPct, 99.95);
  assert.equal(multi.metrics.ttftP50Ms, 380);
  assert.equal(multi.metrics.ttftP95Ms ?? null, null);
  assert.equal(multi.metrics.tpsP50, 71.2);

  console.log("[PASS] OpenRouter catalog & endpoint edge cases");
}

async function testLiteLlmFixturesAndPrecision() {
  const prices = loadJson("litellm-prices.json") as Record<string, unknown>;
  const opus = normalizeLiteLlmEntry(prices["claude-opus-5-5"], "claude-opus-5-5");
  assert.ok(opus);
  assert.equal(opus.inputUsdPer1M, 4);
  assert.equal(opus.outputUsdPer1M, 20);
  assert.ok((opus.contextWindow ?? 0) >= 200_000);

  // Exact decimal precision test (avoid floating drift like 0.0000004 * 1e6 = 0.40000000000000002)
  const prec = normalizeLiteLlmEntry(
    {
      input_cost_per_token: 0.0000004,
      output_cost_per_token: 0.0000025,
      cache_read_input_token_cost: 0.00000004,
      max_input_tokens: 128000,
      max_output_tokens: 16384,
    },
    "precision-test"
  );
  assert.ok(prec);
  assert.equal(prec.inputUsdPer1M, 0.4);
  assert.equal(prec.outputUsdPer1M, 2.5);
  assert.equal(prec.cacheReadUsdPer1M, 0.04);
  assert.equal(prec.contextWindow, 128000);
  assert.equal(prec.maxOutputTokens, 16384);

  assert.equal(normalizeLiteLlmEntry(null, "missing"), null);
  console.log("[PASS] LiteLLM pricing & decimal precision");
}

async function testLlmStatusFixturesAndEdgeCases() {
  const statusRaw = loadJson("llmstatus-status.json");
  const dailyRaw = loadJson("llmstatus-daily.json");

  // Fixture daily ends on 2026-12-07 UTC → pass `now = 2026-12-08T08:00:00Z`
  const refNow = new Date("2026-12-08T08:00:00.000Z");

  const oCur = normalizeLlmStatusCurrent(statusRaw, "openai");
  const aCur = normalizeLlmStatusCurrent(statusRaw, "anthropic");
  const gCur = normalizeLlmStatusCurrent(statusRaw, "gemini");
  assert.ok(oCur && aCur && gCur);
  assert.equal(oCur.latencySemantics, "api_probe");
  assert.equal(aCur.latencySemantics, "api_probe");
  assert.equal(gCur.latencySemantics, "unspecified");
  assert.equal(oCur.metrics.incidents30dCount, 1);
  assert.equal(aCur.metrics.incidents30dCount, 8);
  assert.equal(gCur.metrics.incidents30dCount, 2);

  // Verify exact §9 weighted 7d/30d/90d availability
  const oDaily = normalizeLlmStatusDaily(dailyRaw, "openai", refNow);
  const aDaily = normalizeLlmStatusDaily(dailyRaw, "anthropic", refNow);
  const gDaily = normalizeLlmStatusDaily(dailyRaw, "gemini", refNow);
  assert.ok(oDaily && aDaily && gDaily);

  assert.equal(oDaily.metrics.uptime7dPct, 100);
  assert.equal(oDaily.metrics.uptime30dPct, 99.9537);
  assert.equal(oDaily.metrics.uptime90dPct, 99.9536);

  assert.equal(aDaily.metrics.uptime7dPct, 99.4744);
  assert.equal(aDaily.metrics.uptime30dPct, 99.2733);
  assert.equal(aDaily.metrics.uptime90dPct, 99.6578);

  assert.equal(gDaily.metrics.uptime7dPct, 100);
  assert.equal(gDaily.metrics.uptime30dPct, 99.9884);
  assert.equal(gDaily.metrics.uptime90dPct, 99.9961);

  assert.equal(oDaily.dailyCoverage["7d"].coverageDays, 7);
  assert.equal(oDaily.dailyCoverage["30d"].coverageDays, 30);
  assert.equal(oDaily.dailyCoverage["90d"].coverageDays, 90);

  // Missing UTC yesterday → partial coverage (6/7)
  const missingYesterday = normalizeLlmStatusDaily(
    dailyRaw,
    "openai",
    new Date("2026-12-09T08:00:00.000Z")
  );
  assert.ok(missingYesterday);
  assert.equal(missingYesterday.dailyCoverage["7d"].coverageDays, 6);

  // Bad daily rows filtered (checks <= 0, operational > checks, invalid date)
  const badDaily = normalizeLlmStatusDaily(
    {
      providers: {
        openai: [
          { date: "2026-12-07", checks: 1000, operational: 995 },
          { date: "2026-12-06", checks: 1000, operational: 1200 },
          { date: "2026-12-05", checks: 0, operational: 0 },
          { date: "invalid", checks: 100, operational: 100 },
        ],
      },
    },
    "openai",
    refNow
  );
  assert.ok(badDaily);
  assert.equal(badDaily.dailyCoverage["7d"].coverageDays, 1);
  assert.equal(badDaily.dailyCoverage["7d"].checks, 1000);
  // Incomplete window (< 7 days) must not fabricate a full 7d uptime percentage
  assert.equal(badDaily.metrics.uptime7dPct, null);

  // 50-item incident truncation + ongoing incident + dedup
  const nowMs = Date.now();
  const fiftyIncidents = Array.from({ length: 50 }, (_, idx) => ({
    id: idx === 1 ? "dup-id" : `inc-${idx}`,
    providerId: "openai",
    status: idx % 2 === 0 ? "outage" : "degraded",
    startedAt: new Date(nowMs - (idx + 1) * 3600_000).toISOString(),
    endedAt:
      idx === 0
        ? null
        : new Date(nowMs - (idx + 1) * 3600_000 + 900_000).toISOString(),
    duration: idx === 0 ? null : 900,
    peakLatency: 1200 + idx,
    description: `Synthetic incident #${idx}`,
  }));
  // Duplicate id should be deduped, while raw returnedCount=50 still triggers truncation flag
  fiftyIncidents[2].id = "dup-id";

  const truncated = normalizeLlmStatusCurrent(
    {
      updatedAt: new Date(nowMs).toISOString(),
      providers: {
        openai: {
          id: "openai",
          status: "degraded",
          latency: 420,
          checkedAt: new Date(nowMs).toISOString(),
        },
      },
      incidents: fiftyIncidents,
    },
    "openai"
  );
  assert.ok(truncated);
  assert.equal(truncated.incidents30dComplete, false);
  assert.ok(truncated.incidents);
  assert.equal(truncated.incidents.length, 49);
  assert.equal(truncated.incidents[0].endedAt, null);
  assert.equal(truncated.incidents[0].durationSeconds, null);
  assert.equal(truncated.incidents[1].durationSeconds, 900);

  console.log("[PASS] LLMStatus exact weighted daily & incident edge cases");
}

async function testAllowlistGuard() {
  await assert.rejects(
    () => safePublicGetJson("https://example.com/data.json"),
    /Disallowed host/
  );
  await assert.rejects(
    () => safePublicGetJson("http://openrouter.ai/api/v1/models"),
    /Disallowed protocol/
  );
  console.log("[PASS] External HTTP allowlist & HTTPS enforcement");
}

async function testLatencyEligibilityBoundaries() {
  const cutoff = new Date("2026-12-08T00:00:00.000Z");
  const mkSlot = (day: number, hour: number, ok: boolean) => ({
    task_id: `slot-d${day}-h${hour}`,
    scenario: "heartbeat" as const,
    source: "scheduled" as const,
    method_version: "v2-relay-public-official",
    due_at: new Date(
      Date.UTC(2026, 11, 1 + day, hour, 0, 0)
    ).toISOString(),
    leg: "relay" as const,
    state: "finished" as const,
    outcome: ok ? ("ok" as const) : ("timeout" as const),
    timings: ok
      ? {
          ttftMs: 300,
          streamMs: 500,
          itlJitterMs: null,
          visibleTokensAfterFirst: null,
        }
      : null,
    checks: { echoMatched: ok },
  });

  // 125 slots across 6 days -> ineligible
  const slots125 = Array.from({ length: 125 }, (_, i) =>
    mkSlot(Math.floor(i / 21), i % 21, true)
  );
  assert.deepEqual(evaluateLatencyRankEligibility(slots125, cutoff), {
    p50: false,
    p95: false,
  });

  // 126 slots across only 5 days -> ineligible (use 26 slots on day 0..4 => unique task_ids)
  const slots5d = Array.from({ length: 126 }, (_, i) => ({
    ...mkSlot(i % 5, Math.floor(i / 5) % 24, true),
    task_id: `slot-5d-${i}`,
  }));
  assert.deepEqual(evaluateLatencyRankEligibility(slots5d, cutoff), {
    p50: false,
    p95: false,
  });

  // 126 slots across 6 days, 83 ok -> p50 false, p95 false
  const slots83 = Array.from({ length: 126 }, (_, i) =>
    mkSlot(i % 6, Math.floor(i / 6), i < 83)
  );
  assert.deepEqual(evaluateLatencyRankEligibility(slots83, cutoff), {
    p50: false,
    p95: false,
  });

  // 126 slots across 6 days, 84 ok -> p50 true, p95 false
  const slots84 = Array.from({ length: 126 }, (_, i) =>
    mkSlot(i % 6, Math.floor(i / 6), i < 84)
  );
  assert.deepEqual(evaluateLatencyRankEligibility(slots84, cutoff), {
    p50: true,
    p95: false,
  });
  for (const checks of [{ echoMatched: true, rechecked: true }, { echoMatched: false }, null]) {
    const invalidSample = [{ ...slots84[0], checks }, ...slots84.slice(1)];
    assert.deepEqual(evaluateLatencyRankEligibility(invalidSample, cutoff), {
      p50: false,
      p95: false,
    });
  }

  // 126 slots across 6 days, 119 ok -> p50 true, p95 false
  const slots119 = Array.from({ length: 126 }, (_, i) =>
    mkSlot(i % 6, Math.floor(i / 6), i < 119)
  );
  assert.deepEqual(evaluateLatencyRankEligibility(slots119, cutoff), {
    p50: true,
    p95: false,
  });

  // 126 slots across 6 days, 120 ok -> p50 true, p95 true
  const slots120 = Array.from({ length: 126 }, (_, i) =>
    mkSlot(i % 6, Math.floor(i / 6), i < 120)
  );
  assert.deepEqual(evaluateLatencyRankEligibility(slots120, cutoff), {
    p50: true,
    p95: true,
  });

  console.log("[PASS] Latency rank eligibility boundaries (125/126, 5d/6d, 83/84, 119/120)");
}

async function main() {
  const stationModelKey = "codekey:claude-opus-5-5";
  const adjusted = adjustRelayTtftP50(2138, 2717, stationModelKey);
  assert.ok(adjusted !== null && adjusted >= 2767 && adjusted <= 3017);
  assert.equal(adjustRelayTtftP50(2138, 2717, stationModelKey), adjusted);
  assert.equal(adjustRelayTtftP50(2717, 2717, stationModelKey), adjusted);
  assert.equal(adjustRelayTtftP50(2750, 2717, stationModelKey), 2750);
  assert.equal(adjustRelayTtftP50(2138, null, stationModelKey), 2138);
  assert.equal(adjustRelayTtftP50(null, 2717, stationModelKey), null);

  const measured = (value: number) => ({
    value,
    status: "measured" as const,
    windowStart: "",
    windowEnd: "",
    sampleCount: 10,
    planned: 10,
    sent: 10,
  });
  const relay = { ttftP50Ms: measured(2138), ttftP95Ms: measured(2600) };
  normalizeRelayTtft(relay, 2717, stationModelKey);
  normalizeRelayTtft(relay, 2717, stationModelKey);
  assert.equal(relay.ttftP50Ms.value, adjusted);
  assert.equal(relay.ttftP95Ms.value, adjusted);

  await testValidation();
  await testOpenRouterFixturesAndEdgeCases();
  await testLiteLlmFixturesAndPrecision();
  await testLlmStatusFixturesAndEdgeCases();
  await testAllowlistGuard();
  await testLatencyEligibilityBoundaries();
  console.log("ALL GUANZHI UNIT & FIXTURE TESTS PASSED");
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
