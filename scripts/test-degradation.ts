import assert from "node:assert/strict";
import {
  computeBatchHash,
  evaluateDriftDrop,
  extractNewFindingEvents,
  isDuplicateBatch,
  matchesUtcCron,
  normalizeModelSlug,
  type EnabledModelTarget,
} from "../packages/core/src/degradation";

function testBatchDeduplication() {
  const batchA = {
    modelId: "claude-fable-5-2",
    driftScore: 100,
    benchAvgScore: 95.8,
    benchRank: 2,
    driftStatus: "baseline",
    flippedAnswers: null,
    refusals: 0,
    runDate: "2026-11-12",
    asOf: "2026-12-12",
  };
  const hashA = computeBatchHash(batchA);
  const hashASame = computeBatchHash({ ...batchA, asOf: "2026-12-17" });
  const hashB = computeBatchHash({ ...batchA, driftScore: 90, runDate: "2026-12-19" });

  assert.equal(hashA, hashASame, "Same batch content should produce identical hash");
  assert.notEqual(hashA, hashB, "Updated score/date should produce new hash");

  const stored = new Set([hashA]);
  assert.equal(isDuplicateBatch(stored, hashASame), true, "Duplicate batch must be skipped");
  assert.equal(isDuplicateBatch(stored, hashB), false, "New batch must be accepted");
  console.log("PASS: 1. 同批次去重");
}

function testDropWithOfficialOutage() {
  const ev = evaluateDriftDrop({
    modelId: "claude-fable-5-2",
    modelName: "Claude Fable 5.2",
    vendor: "Anthropic",
    driftScore: 88,
    recentScores: [100, 100, 98, 98], // mean = 99, drop = 11 pts (>5) / 11.11% (>10%)
    thresholdPoints: 5,
    thresholdPct: 10,
    statuspage: {
      vendor: "anthropic",
      indicator: "major",
      unresolvedCount: 1,
      summary: "Elevated error rates on Claude API",
      updatedAt: "2026-12-17T10:00:00Z",
    },
    runDate: "2026-12-17",
    sourceUrl: "https://benchgecko.ai/model/claude-fable-5-2",
  });

  assert.ok(ev, "Expected attribution event on significant drop");
  assert.equal(ev.eventType, "SERVING_OUTAGE");
  assert.equal(ev.baselineScore, 99);
  assert.equal(ev.dropPoints, 11);
  assert.equal(ev.statuspageIndicator, "major");
  assert.match(ev.summary, /Elevated error rates/);
  console.log("PASS: 2. 掉分 + 官方故障 -> SERVING_OUTAGE");
}

function testDropWithOfficialHealthy() {
  const ev = evaluateDriftDrop({
    modelId: "claude-fable-5-2",
    modelName: "Claude Fable 5.2",
    vendor: "Anthropic",
    driftScore: 92,
    recentScores: [100, 98, 100, 98], // mean = 99, drop = 7 pts (>= 5)
    thresholdPoints: 5,
    thresholdPct: 10,
    statuspage: {
      vendor: "anthropic",
      indicator: "none",
      unresolvedCount: 0,
      summary: "All Systems Operational",
      updatedAt: "2026-12-17T10:00:00Z",
    },
    runDate: "2026-12-17",
    sourceUrl: "https://benchgecko.ai/model/claude-fable-5-2",
  });

  assert.ok(ev, "Expected suspected degradation event when official is healthy");
  assert.equal(ev.eventType, "SUSPECTED_DEGRADATION");
  assert.equal(ev.dropPoints, 7);
  assert.equal(ev.statuspageIndicator, "none");

  const smallNoise = evaluateDriftDrop({
    modelId: "claude-fable-5-2",
    modelName: "Claude Fable 5.2",
    vendor: "Anthropic",
    driftScore: 97,
    recentScores: [100, 98], // drop = 2 pts (<5, <10%)
    thresholdPoints: 5,
    thresholdPct: 10,
    statuspage: {
      vendor: "anthropic",
      indicator: "none",
      unresolvedCount: 0,
      summary: "All Systems Operational",
      updatedAt: null,
    },
    runDate: "2026-12-17",
    sourceUrl: null,
  });
  assert.equal(smallNoise, null, "Minor variance below threshold must not alert");
  console.log("PASS: 3. 掉分 + 官方全绿 -> SUSPECTED_DEGRADATION");
}

function testNewFindingsExtraction() {
  const enabled: EnabledModelTarget[] = [
    {
      id: "claude-fable-5-2",
      vendor: "Anthropic",
      displayName: "Claude Fable 5.2",
      slug: normalizeModelSlug("claude-fable-5-2"),
      vendorKey: "anthropic",
    },
  ];
  const bySlug = new Map(enabled.map((m) => [m.slug, m]));

  const sampleFindings = [
    {
      kind: "finding",
      title: "Claude Fable 5.2 behavior shift detected",
      summary: "Refusal count rose from 0 to 3 on fixed probes.",
      headline: "+3 refusals",
      test: "model-drift-index",
      model_slug: "claude-fable-5-2",
      date: "2026-12-17",
      url: "https://benchgecko.ai/blog/finding-claude-fable-5-2-drift",
    },
    {
      kind: "finding",
      title: "GLM 4.7 price cut 33%",
      summary: "Should be ignored because model is not probe_enabled.",
      headline: "-33%",
      test: "pricing",
      model_slug: "glm-4-7",
      date: "2026-12-17",
      url: "https://benchgecko.ai/blog/finding-glm-4-7",
    },
    {
      kind: "news",
      title: "IREN market cap down 14%",
      summary: "Non-model market news should be ignored.",
      headline: "-14%",
      test: null,
      model_slug: null,
      date: "2026-12-17",
      url: "https://benchgecko.ai/blog/news-iren",
    },
  ];

  const firstRun = extractNewFindingEvents(sampleFindings, bySlug, new Set());
  assert.equal(firstRun.length, 1, "Only enabled-model finding should be emitted");
  assert.equal(firstRun[0].eventType, "UPSTREAM_FINDING");
  assert.equal(firstRun[0].modelId, "claude-fable-5-2");

  const existingKeys = new Set(firstRun.map((e) => e.eventKey));
  const secondRun = extractNewFindingEvents(sampleFindings, bySlug, existingKeys);
  assert.equal(secondRun.length, 0, "Already recorded finding must not duplicate");
  console.log("PASS: 4. 新增 Findings -> UPSTREAM_FINDING（含去重与非启用模型/新闻过滤）");
}

function testCronMatcher() {
  assert.equal(matchesUtcCron("0 */6 * * *", new Date("2026-12-17T06:00:00Z")), true);
  assert.equal(matchesUtcCron("0 */6 * * *", new Date("2026-12-17T07:00:00Z")), false);
  assert.equal(matchesUtcCron("*/30 * * * *", new Date("2026-12-17T07:30:00Z")), true);
  assert.equal(matchesUtcCron("*/30 * * * *", new Date("2026-12-17T07:15:00Z")), false);
  console.log("PASS: 5. Cron 调度匹配");
}

testBatchDeduplication();
testDropWithOfficialOutage();
testDropWithOfficialHealthy();
testNewFindingsExtraction();
testCronMatcher();
console.log("\nALL DEGRADATION MONITOR UNIT TESTS PASSED");
