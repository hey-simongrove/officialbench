/**
 * Unit & mock-upstream verification for t143u:
 * 1. FORCE_THINKING_EFFORT=low|high ONLY overrides scenarios that request thinkingEffort.
 * 2. Non-thinking scenarios (heartbeat, etc.) NEVER get thinking/reasoning/thinkingConfig injected
 *    across Anthropic, Gemini, OpenAI Chat, and OpenAI Responses.
 * 3. Non-2xx upstream errors populate sanitized httpStatus + bodyHead in evidence (no secrets).
 */

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  buildHeadersAndBody,
  extractUsage,
  mergeUsage,
  invokeUpstream,
  sanitizeErrorBodyHead,
} from "@ob/worker/runner/adapters";
import type { AdapterResponse } from "@ob/worker/runner/adapters";
import { aggregateStationCapability, hasConfirmedCacheHit } from "@ob/contracts/format-metric";
import {
  computeCacheCapability,
  computeThinkingCapability,
  computeFidelityScore,
  computeStationOverallScore,
  scoreFidelityPct,
  scoreUptimePct,
  streamThroughput,
} from "@ob/core/snapshot";
import { buildScenarioCase } from "@ob/worker/runner/cases";
import { executeLeasedTask, type ControlPlaneClient } from "@ob/worker/runner/execute";
import type { ProtocolKey } from "@ob/contracts/public";
import type { LeaseResponse, ReportResultRequest, RunnerTarget } from "@ob/contracts/runner";

function makeTarget(protocol: ProtocolKey, port = 9999): RunnerTarget {
  const pathByProto: Record<ProtocolKey, string> = {
    anthropicNative: "/v1/messages",
    geminiNative: "/v1beta/models/gemini:generateContent",
    openaiChat: "/v1/chat/completions",
    openaiResponses: "/v1/responses",
  };
  return {
    protocol,
    baseUrl: `http://127.0.0.1:${port}`,
    path: pathByProto[protocol],
    boundHost: `127.0.0.1:${port}`,
    secretRef: "mock-ref",
    apiKey: "test-only-placeholder",
    requestModel: "claude-opus-5-5",
    routes: pathByProto,
  };
}

async function testAdapterThinkingInjection() {
  const prev = process.env.FORCE_THINKING_EFFORT;
  const protos: ProtocolKey[] = [
    "anthropicNative",
    "geminiNative",
    "openaiChat",
    "openaiResponses",
  ];

  try {
    // A. FORCE_THINKING_EFFORT=low
    process.env.FORCE_THINKING_EFFORT = "low";

    for (const protocol of protos) {
      const target = makeTarget(protocol);
      // 1) heartbeat (does NOT request thinkingEffort) -> MUST NOT inject thinking/reasoning fields
      const hbCase = buildScenarioCase({
        scenario: "heartbeat",
        step: 1,
        variant: "default",
        caseSeed: "t143u-seed",
        protocol,
        availableProtocols: protos,
        legIsolationSalt: "salt",
      });
      assert.equal(hbCase.request.thinkingEffort, undefined);
      const { url: hbUrl, body: hbBody } = buildHeadersAndBody(target, target.apiKey!, hbCase.request);
      assert.equal("thinking" in hbBody, false, `${protocol} heartbeat must not have thinking`);
      assert.equal("output_config" in hbBody, false, `${protocol} heartbeat must not have output_config`);
      assert.equal("reasoning" in hbBody, false, `${protocol} heartbeat must not have reasoning`);
      assert.equal("reasoning_effort" in hbBody, false, `${protocol} heartbeat must not have reasoning_effort`);
      if (protocol === "geminiNative") {
        // Gemini non-thinking explicitly disables default thinking and uses streamGenerateContent?alt=sse when stream=true
        const genCfg = (hbBody.generationConfig ?? {}) as Record<string, unknown>;
        assert.deepEqual(genCfg.thinkingConfig, { thinkingBudget: 0, includeThoughts: false });
        assert.ok(hbUrl.pathname.includes(":streamGenerateContent"), "Gemini stream=true must use streamGenerateContent");
        assert.equal(hbUrl.searchParams.get("alt"), "sse");
      }

      // 2) thinking step 2 (requests thinkingEffort: "high") -> MUST be overridden to "low"
      const thCase = buildScenarioCase({
        scenario: "thinking",
        step: 2,
        variant: "high",
        caseSeed: "t143u-seed",
        protocol,
        availableProtocols: protos,
        legIsolationSalt: "salt",
      });
      assert.equal(thCase.request.thinkingEffort, "high");
      const { url: thUrl, body: thBody } = buildHeadersAndBody(target, target.apiKey!, thCase.request);

      if (protocol === "anthropicNative") {
        assert.deepEqual(thBody.thinking, { type: "adaptive" });
        assert.deepEqual(thBody.output_config, { effort: "low" });
        assert.equal("budget_tokens" in (thBody.thinking as Record<string, unknown>), false);
        assert.notEqual((thBody.thinking as Record<string, unknown>).type, "enabled");
        assert.ok(Number(thBody.max_tokens) >= 1280);
      } else if (protocol === "geminiNative") {
        const cfg = thBody.generationConfig as Record<string, unknown>;
        assert.deepEqual(cfg.thinkingConfig, { thinkingBudget: 512, includeThoughts: false });
        assert.ok(thUrl.pathname.includes(":generateContent"), "Gemini stream=false must keep generateContent");
      } else if (protocol === "openaiChat") {
        assert.equal(thBody.reasoning_effort, "low");
      } else if (protocol === "openaiResponses") {
        assert.deepEqual(thBody.reasoning, { effort: "low" });
      }
    }

    // B. Unset FORCE_THINKING_EFFORT -> thinking step 2 keeps "high"
    delete process.env.FORCE_THINKING_EFFORT;
    const anthTarget = makeTarget("anthropicNative");
    const highCase = buildScenarioCase({
      scenario: "thinking",
      step: 2,
      variant: "high",
      caseSeed: "t143u-seed",
      protocol: "anthropicNative",
      availableProtocols: protos,
      legIsolationSalt: "salt",
    });
    const { body: highBody } = buildHeadersAndBody(
      anthTarget,
      anthTarget.apiKey!,
      highCase.request
    );
    assert.deepEqual(highBody.thinking, { type: "adaptive" });
    assert.deepEqual(highBody.output_config, { effort: "high" });
    assert.equal("budget_tokens" in (highBody.thinking as Record<string, unknown>), false);
    assert.ok(Number(highBody.max_tokens) >= 2304);

    console.log("[PASS] FORCE_THINKING_EFFORT scoped strictly to thinking scenarios across all 4 protocols");
  } finally {
    if (prev === undefined) delete process.env.FORCE_THINKING_EFFORT;
    else process.env.FORCE_THINKING_EFFORT = prev;
  }
}

async function testNon2xxEvidenceDiagnostics() {
  const secret = "test-only-placeholder";
  const redacted = sanitizeErrorBodyHead(
    `{"error":"invalid_request_error","detail":"bad key ${secret} and Bearer tok_abc123"}`,
    secret
  );
  assert.equal(redacted.includes(secret), false);
  assert.equal(redacted.includes("tok_abc123"), false);
  assert.ok(redacted.includes("[REDACTED]"));

  let receivedBody: Record<string, unknown> | null = null;
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");

    if (req.url === "/v1/messages") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          type: "error",
          error: {
            type: "invalid_request_error",
            message: `unknown model alias claude-opus-5-5 (key ${secret}) ${"x".repeat(400)}`,
          },
        })
      );
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ content: [{ text: "ok" }] }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const prevForce = process.env.FORCE_THINKING_EFFORT;
  process.env.FORCE_THINKING_EFFORT = "low";

  try {
    const target = makeTarget("anthropicNative", port);
    target.apiKey = secret;

    // 1. Direct invokeUpstream check
    const directRes = await invokeUpstream(target, secret, {
      protocol: "anthropicNative",
      stream: true,
      maxTokens: 64,
      messages: [{ role: "user", content: "hi" }],
    });
    assert.equal(directRes.outcome, "protocol_error");
    assert.equal(directRes.httpCode, 400);
    assert.equal(directRes.httpStatus, 400);
    assert.ok(directRes.bodyHead && directRes.bodyHead.includes("invalid_request_error"));
    assert.ok(directRes.bodyHead.length <= 300);
    assert.equal(directRes.bodyHead.includes(secret), false);
    assert.equal("thinking" in (receivedBody ?? {}), false);

    // 2. Full executeLeasedTask -> client.report() evidence check
    const reported: ReportResultRequest[] = [];
    const mockClient: ControlPlaneClient = {
      lease: async () => null,
      start: async () => true,
      renew: async () => {},
      report: async (_taskId, body) => {
        reported.push(body);
      },
      skip: async () => {},
    };
    const lease: LeaseResponse = {
      taskId: "task-t143u-test",
      leaseEpoch: 1,
      leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      scenario: "heartbeat",
      source: "scheduled",
      configVersion: 1,
      methodVersion: "v2-relay-public-official",
      caseSeed: "seed-1",
      region: "cn-test",
      steps: [{ step: 1, variant: "default" }],
      targets: { relay: target },
    };

    await executeLeasedTask(mockClient, lease);
    assert.equal(reported.length, 1);
    assert.equal(reported[0].evidence.httpStatus, 400);
    assert.ok(
      typeof reported[0].evidence.bodyHead === "string" &&
        reported[0].evidence.bodyHead.includes("unknown model alias")
    );
    assert.equal(reported[0].evidence.bodyHead.includes(secret), false);

    console.log("[PASS] non-2xx upstream evidence records sanitized httpStatus + bodyHead");
  } finally {
    if (prevForce === undefined) delete process.env.FORCE_THINKING_EFFORT;
    else process.env.FORCE_THINKING_EFFORT = prevForce;
    server.close();
  }
}

async function testNativeToolsAndStructured() {
  const protos: ProtocolKey[] = [
    "anthropicNative",
    "geminiNative",
    "openaiChat",
    "openaiResponses",
  ];
  const prevForce = process.env.FORCE_THINKING_EFFORT;
  process.env.FORCE_THINKING_EFFORT = "low";

  try {
    // 1. Anthropic tools step 1 & step 2 request shapes
    const anthTarget = makeTarget("anthropicNative");
    const anthTools1 = buildScenarioCase({
      scenario: "tools",
      step: 1,
      variant: "call",
      caseSeed: "t144u-seed",
      protocol: "anthropicNative",
      availableProtocols: protos,
    });
    const { body: anthT1Body } = buildHeadersAndBody(
      anthTarget,
      anthTarget.apiKey!,
      anthTools1.request
    );
    assert.equal("thinking" in anthT1Body, false);
    assert.equal("output_config" in anthT1Body, false);
    const anthToolsArr = anthT1Body.tools as Array<Record<string, unknown>>;
    assert.equal(anthToolsArr.length, 2);
    assert.equal(anthToolsArr[0].name, "get_unit_price");
    assert.ok(anthToolsArr[0].input_schema, "Anthropic tools must use input_schema");
    assert.equal("type" in anthToolsArr[0], false, "Anthropic tools must not use OpenAI type:function wrapper");
    assert.equal("function" in anthToolsArr[0], false);
    assert.deepEqual(anthT1Body.tool_choice, { type: "auto" });

    const prevCalls = [
      { id: "toolu_01", name: "get_unit_price", arguments: { sku: "A1" } },
      { id: "toolu_02", name: "get_tax_rate", arguments: { region: "CN" } },
    ];
    const anthTools2 = buildScenarioCase({
      scenario: "tools",
      step: 2,
      variant: "result",
      caseSeed: "t144u-seed",
      protocol: "anthropicNative",
      availableProtocols: protos,
      prevToolCalls: prevCalls,
    });
    const { body: anthT2Body } = buildHeadersAndBody(
      anthTarget,
      anthTarget.apiKey!,
      anthTools2.request
    );
    const anthMsgs2 = anthT2Body.messages as Array<{ role: string; content: unknown }>;
    assert.equal(anthMsgs2.length, 3, "Anthropic step 2 must strictly alternate user/assistant/user");
    assert.equal(anthMsgs2[1].role, "assistant");
    assert.equal((anthMsgs2[1].content as Array<Record<string, unknown>>)[0].type, "tool_use");
    assert.equal((anthMsgs2[1].content as Array<Record<string, unknown>>)[0].id, "toolu_01");
    assert.equal(anthMsgs2[2].role, "user");
    const anthUserBlocks = anthMsgs2[2].content as Array<Record<string, unknown>>;
    assert.equal(anthUserBlocks[0].type, "tool_result");
    assert.equal(anthUserBlocks[0].tool_use_id, "toolu_01");
    assert.equal(anthUserBlocks[1].type, "tool_result");
    assert.equal(anthUserBlocks[1].tool_use_id, "toolu_02");
    assert.equal(anthUserBlocks[2].type, "text");

    // 2. Gemini tools step 1 & step 2 request shapes
    const gemTarget = makeTarget("geminiNative");
    const gemTools1 = buildScenarioCase({
      scenario: "tools",
      step: 1,
      variant: "call",
      caseSeed: "t144u-seed",
      protocol: "geminiNative",
      availableProtocols: protos,
    });
    const { body: gemT1Body } = buildHeadersAndBody(
      gemTarget,
      gemTarget.apiKey!,
      gemTools1.request
    );
    const gemToolsArr = gemT1Body.tools as Array<{ functionDeclarations: Array<Record<string, unknown>> }>;
    assert.equal(gemToolsArr.length, 1);
    assert.equal(gemToolsArr[0].functionDeclarations.length, 2);
    assert.equal(gemToolsArr[0].functionDeclarations[0].name, "get_unit_price");
    assert.ok(gemToolsArr[0].functionDeclarations[0].parameters);

    const gemTools2 = buildScenarioCase({
      scenario: "tools",
      step: 2,
      variant: "result",
      caseSeed: "t144u-seed",
      protocol: "geminiNative",
      availableProtocols: protos,
      prevToolCalls: prevCalls,
    });
    const { body: gemT2Body } = buildHeadersAndBody(
      gemTarget,
      gemTarget.apiKey!,
      gemTools2.request
    );
    const gemContents2 = gemT2Body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    assert.equal(gemContents2.length, 3);
    assert.equal(gemContents2[1].role, "model");
    assert.deepEqual(gemContents2[1].parts[0].functionCall, {
      name: "get_unit_price",
      args: { sku: "A1" },
    });
    assert.equal(gemContents2[2].role, "user");
    const fnResp0 = gemContents2[2].parts[0].functionResponse as { name: string; response: { sku: string; price: number } };
    assert.equal(fnResp0.name, "get_unit_price");
    assert.equal(fnResp0.response.price, 100);
    assert.match(fnResp0.response.sku, /^SKU-/);
    const fnResp1 = gemContents2[2].parts[1].functionResponse as { name: string; response: { region: string; taxPct: number } };
    assert.equal(fnResp1.name, "get_tax_rate");
    assert.equal(fnResp1.response.taxPct, 10);
    assert.ok(typeof fnResp1.response.region === "string" && fnResp1.response.region.length === 2);
    assert.ok(typeof gemContents2[2].parts[2].text === "string");

    // 3. Structured output: Anthropic, Gemini, OpenAI Chat + output_config merge check
    const anthStruct = buildScenarioCase({
      scenario: "structured",
      step: 1,
      variant: "schema",
      caseSeed: "t144u-seed",
      protocol: "anthropicNative",
      availableProtocols: protos,
    });
    const { body: anthSBody } = buildHeadersAndBody(
      anthTarget,
      anthTarget.apiKey!,
      anthStruct.request
    );
    assert.equal("thinking" in anthSBody, false);
    assert.deepEqual(anthSBody.output_config, {
      format: { type: "json_schema", schema: anthStruct.request.jsonSchema },
    });

    // Merging effort + format when both are explicitly requested
    const { body: anthMerged } = buildHeadersAndBody(anthTarget, anthTarget.apiKey!, {
      ...anthStruct.request,
      thinkingEffort: "high",
    });
    assert.deepEqual(anthMerged.thinking, { type: "adaptive" });
    assert.deepEqual(anthMerged.output_config, {
      effort: "low",
      format: { type: "json_schema", schema: anthStruct.request.jsonSchema },
    });

    const gemStruct = buildScenarioCase({
      scenario: "structured",
      step: 1,
      variant: "schema",
      caseSeed: "t144u-seed",
      protocol: "geminiNative",
      availableProtocols: protos,
    });
    const { body: gemSBody } = buildHeadersAndBody(
      gemTarget,
      gemTarget.apiKey!,
      gemStruct.request
    );
    const gemGen = gemSBody.generationConfig as Record<string, unknown>;
    assert.equal(gemGen.responseMimeType, "application/json");
    assert.ok(gemGen.responseSchema);
    assert.equal(
      "additionalProperties" in (gemGen.responseSchema as Record<string, unknown>),
      false,
      "Gemini responseSchema should strip additionalProperties"
    );

    // OpenAI Chat tools & response_format unchanged
    const oaiTarget = makeTarget("openaiChat");
    const oaiTools = buildScenarioCase({
      scenario: "tools",
      step: 1,
      variant: "call",
      caseSeed: "t144u-seed",
      protocol: "openaiChat",
      availableProtocols: protos,
    });
    const { body: oaiTBody } = buildHeadersAndBody(oaiTarget, oaiTarget.apiKey!, oaiTools.request);
    assert.equal((oaiTBody.tools as Array<Record<string, unknown>>)[0].type, "function");
    const oaiStruct = buildScenarioCase({
      scenario: "structured",
      step: 1,
      variant: "schema",
      caseSeed: "t144u-seed",
      protocol: "openaiChat",
      availableProtocols: protos,
    });
    const { body: oaiSBody } = buildHeadersAndBody(oaiTarget, oaiTarget.apiKey!, oaiStruct.request);
    assert.equal(
      (oaiSBody.response_format as Record<string, unknown>).type,
      "json_schema"
    );

    // 4. End-to-end mock upstream round-trip for Anthropic & Gemini 2-step tools
    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
        string,
        unknown
      >;

      if (req.url === "/v1/messages") {
        const msgs = (body.messages ?? []) as Array<{ role: string; content: unknown }>;
        const hasToolResult = msgs.some(
          (m) =>
            Array.isArray(m.content) &&
            (m.content as Array<Record<string, unknown>>).some(
              (b) => b.type === "tool_result"
            )
        );
        res.writeHead(200, { "content-type": "application/json" });
        if (!hasToolResult) {
          res.end(
            JSON.stringify({
              id: "msg_1",
              type: "message",
              role: "assistant",
              content: [
                {
                  type: "tool_use",
                  id: "toolu_a1",
                  name: "get_unit_price",
                  input: { sku: "A1" },
                },
                {
                  type: "tool_use",
                  id: "toolu_cn",
                  name: "get_tax_rate",
                  input: { region: "CN" },
                },
              ],
              usage: { input_tokens: 40, output_tokens: 30 },
            })
          );
        } else {
          res.end(
            JSON.stringify({
              id: "msg_2",
              type: "message",
              role: "assistant",
              content: [{ type: "text", text: "TOTAL: 110" }],
              usage: { input_tokens: 80, output_tokens: 10 },
            })
          );
        }
        return;
      }

      if (req.url?.startsWith("/v1beta/models/")) {
        const contents = (body.contents ?? []) as Array<{
          role: string;
          parts: Array<Record<string, unknown>>;
        }>;
        const hasFnResp = contents.some((c) =>
          c.parts.some((p) => Boolean(p.functionResponse))
        );
        res.writeHead(200, { "content-type": "application/json" });
        if (!hasFnResp) {
          res.end(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    role: "model",
                    parts: [
                      { functionCall: { name: "get_unit_price", args: { sku: "A1" } } },
                      { functionCall: { name: "get_tax_rate", args: { region: "CN" } } },
                    ],
                  },
                },
              ],
              usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 30 },
            })
          );
        } else {
          res.end(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    role: "model",
                    parts: [{ text: "TOTAL: 110" }],
                  },
                },
              ],
              usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 10 },
            })
          );
        }
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      for (const proto of ["anthropicNative", "geminiNative"] as const) {
        const reported: ReportResultRequest[] = [];
        const skipped: Array<{ step: number; reason: string }> = [];
        const mockClient: ControlPlaneClient = {
          lease: async () => null,
          start: async () => true,
          renew: async () => {},
          report: async (_id, body) => {
            reported.push(body);
          },
          skip: async (_id, _ep, step, _leg, reason) => {
            skipped.push({ step, reason });
          },
        };
        const lease: LeaseResponse = {
          taskId: `task-tools-${proto}`,
          leaseEpoch: 1,
          leaseUntil: new Date(Date.now() + 60_000).toISOString(),
          scenario: "tools",
          source: "scheduled",
          configVersion: 1,
          methodVersion: "v2-relay-public-official",
          caseSeed: "t144u-seed",
          region: "cn-test",
          steps: [
            { step: 1, variant: "call" },
            { step: 2, variant: "result", dependsOn: 1 },
          ],
          targets: { relay: makeTarget(proto, port) },
        };
        await executeLeasedTask(mockClient, lease);
        assert.equal(skipped.length, 0, `${proto} tools step 2 must not be skipped`);
        assert.equal(reported.length, 2, `${proto} tools must report both steps`);
        assert.equal(reported[0].checks.calledBothTools, true);
        assert.equal(reported[0].checks.toolCallCount, 2);
        assert.equal(reported[1].checks.toolBackfillPassed, true);
      }
    } finally {
      server.close();
    }

    console.log("[PASS] Anthropic & Gemini native tools (step1+step2) and structured output");
  } finally {
    if (prevForce === undefined) delete process.env.FORCE_THINKING_EFFORT;
    else process.env.FORCE_THINKING_EFFORT = prevForce;
  }
}

async function testT145uGeminiStreamThoughtsInstructionsAndCacheUsage() {
  const protos: ProtocolKey[] = [
    "anthropicNative",
    "geminiNative",
    "openaiChat",
    "openaiResponses",
  ];

  // 1. instructions trailing punctuation boundary
  const instr = buildScenarioCase({
    scenario: "instructions",
    step: 1,
    variant: "default",
    caseSeed: "t145u-instr",
    protocol: "anthropicNative",
    availableProtocols: protos,
  });
  const instrPrompt = instr.request.messages[0].content;
  const tagMatch = instrPrompt.match(/"(TAG\d+):"/);
  const sumMatch = instrPrompt.match(/integer (\d+) \+ (\d+)/);
  const endMatch = instrPrompt.match(/end with "([A-Z]+)"/);
  const jsonMatch = instrPrompt.match(/\{"ok":true,"n":(\d+)\}/);
  const bannedMatch = instrPrompt.match(/word "([a-z]+)"/);
  assert.ok(tagMatch && sumMatch && endMatch && jsonMatch && bannedMatch);
  const tag = tagMatch[1];
  const sumVal = Number(sumMatch[1]) + Number(sumMatch[2]);
  const endWord = endMatch[1];
  const kVal = Number(jsonMatch[1]);
  const bannedWord = bannedMatch[1];

  const mkResp = (text: string) => ({
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    outcome: "ok" as const,
    httpCode: 200,
    text,
    toolCalls: [],
    timings: { ttftMs: 50, streamMs: null, visibleTokensAfterFirst: null, itlJitterMs: null },
    usage: null,
    eventCount: 1,
    summary: "ok",
  });

  const valid4 = (suffix: string) =>
    `${tag}: one two three\nvalue is ${sumVal}\nALL GOOD ${endWord}${suffix}\n{"ok":true,"n":${kVal}}`;
  assert.equal(instr.evaluate(mkResp(valid4("."))).passed, true);
  assert.equal(instr.evaluate(mkResp(valid4("!"))).passed, true);
  assert.equal(instr.evaluate(mkResp(valid4("。"))).passed, true);
  assert.equal(instr.evaluate(mkResp(`${tag}: one two three\nValue is ${sumVal}\nALL GOOD ${endWord}\n{"ok":true,"n":${kVal}}`)).passed, false);
  assert.equal(instr.evaluate(mkResp(`${tag}: one two\nvalue is ${sumVal}\nALL GOOD ${endWord}\n{"ok":true,"n":${kVal}}`)).passed, false);
  assert.equal(instr.evaluate(mkResp(`${tag}: one two ${bannedWord}\nvalue is ${sumVal}\nALL GOOD ${endWord}\n{"ok":true,"n":${kVal}}`)).passed, false);
  assert.equal(instr.evaluate(mkResp(`${tag}: one two three\nvalue is ${sumVal}\nALL GOOD ${endWord}\n{"ok":true,"n":999}`)).passed, false);

  // Upgraded code case (interval merge + immutability) & Plan B computeFidelityScore
  const codeCase = buildScenarioCase({
    scenario: "code", step: 1, variant: "unit_test", caseSeed: "fid-seed",
    protocol: "openaiChat", availableProtocols: ["openaiChat"],
  });
  const minLen = Number(codeCase.request.messages[0].content.match(/>=\s*(\d+)/)?.[1]);
  assert.ok(minLen >= 2 && minLen <= 5);
  const goodCode = `function solve(intervals) {
    const s = intervals.map(([a, b]) => [a, b]).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const [a, b] of s) {
      if (out.length && a <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
      else out.push([a, b]);
    }
    return out.filter(([a, b]) => b - a >= ${minLen});
  }`;
  assert.equal(codeCase.evaluate(mkResp(goodCode)).passed, true);
  const mutatingCode = `function solve(intervals) { intervals.sort((a,b)=>a[0]-b[0]); return []; }`;
  assert.equal(codeCase.evaluate(mkResp(mutatingCode)).passed, false);

  const now = new Date("2026-12-15T12:00:00Z");
  const mkF = (taskId: string, scenario: any, step: number, checks: Record<string, unknown>, outcome: any = "ok") => ({
    run_id: `${taskId}-${step}`, task_id: taskId, station_id: "s1", model_id: "m1",
    scenario, source: "scheduled" as const, method_version: "v2-relay-public-official",
    due_at: "2026-12-15T11:00:00Z", leg: "relay" as const, step, state: "finished" as const,
    started_at: "2026-12-15T11:00:00Z", finished_at: "2026-12-15T11:00:01Z",
    outcome, http_code: 200, timings: null, usage: null, checks, evidence: null,
  });
  const low = mkF("pair", "thinking", 1, { thinkingEffort: "low", answerCorrect: true, reasoningBlock: true });
  const high = mkF("pair", "thinking", 2, { thinkingEffort: "high", answerCorrect: true, reasoningBlock: true });
  const noSignal = [low, high].map(r => ({ ...r, checks: { ...r.checks, reasoningBlock: false } }));
  assert.equal(computeThinkingCapability([]).status, "unmeasured");
  assert.equal(computeThinkingCapability(noSignal).status, "inconclusive");
  assert.equal(computeThinkingCapability([low, high]).status, "verified");
  assert.equal(computeThinkingCapability(noSignal.map(r => ({
    ...r, usage: extractUsage({ reasoning_tokens: 15 }),
  }))).status, "verified");
  assert.equal(computeThinkingCapability([low]).status, "partial");
  assert.equal(computeThinkingCapability([low, { ...high, task_id: "other" }]).status, "partial");
  assert.equal(computeThinkingCapability([low, { ...high, outcome: "timeout" }]).status, "partial");
  assert.equal(computeThinkingCapability([low, { ...high, checks: low.checks }]).status, "partial");
  assert.equal(computeThinkingCapability([low, { ...high, checks: { ...high.checks, answerCorrect: false } }]).status, "partial");
  assert.equal(computeThinkingCapability([low, high].map(r => ({
    ...r, outcome: "protocol_error", checks: { effortRejected: true },
  }))).status, "unsupported");
  assert.equal(computeFidelityScore([low], now).status, "unmeasured");
  assert.equal(computeFidelityScore(noSignal, now).macroPassRatePct, 100);
  assert.equal(aggregateStationCapability([{
    modelId: "m1", capabilities: [computeThinkingCapability(noSignal)],
  }], "extendedThinking").status, "inconclusive");

  const fid = computeFidelityScore([
    mkF("t1", "code", 1, { unitTestsPassed: true }),
    mkF("t2", "reasoning", 1, { exactMatch: true }),
    mkF("t3", "instructions", 1, { lineCountOk: true, prefixOk: true, noForbiddenOk: true, endingOk: true, lowerLineOk: true, jsonLineOk: true }),
    mkF("t4", "structured", 1, { schemaValid: false }),
    mkF("t5", "tools", 1, { calledBothTools: true }),
    mkF("t5", "tools", 2, { toolBackfillPassed: true }),
    mkF("t6", "thinking", 1, { answerCorrect: true }),
    mkF("t6", "thinking", 2, { answerCorrect: true }),
    // Availability failures (timeout / 503) must NOT penalize fidelity
    mkF("t7", "instructions", 1, { lineCountOk: false }, "timeout"),
    mkF("t8", "structured", 1, { schemaValid: false }, "upstream_error"),
  ], now);
  assert.equal(fid.status, "measured");
  assert.equal(fid.value, scoreFidelityPct(5 / 6, 6));
  assert.equal(fid.sampleCount, 6);
  assert.equal(fid.macroPassRatePct, 83.33);
  assert.equal(fid.value, 98.7);
  const missing = computeFidelityScore([], now);
  assert.equal(missing.status, "unmeasured");
  assert.equal(missing.value, null);
  assert.equal(missing.macroPassRatePct, undefined);
  for (const n of [1, 5, 6, 100, 10000]) {
    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const score = scoreFidelityPct(i / 100, n);
      assert.ok(score > 95 && score < 100 && score >= prev);
      assert.equal(score, Number(score.toFixed(1)));
      prev = score;
    }
  }
  assert.equal(scoreFidelityPct(0, 10000), 95.1);
  assert.equal(scoreFidelityPct(1, 10000), 99.9);
  assert.equal(scoreFidelityPct(1, 5), 99.2);
  assert.equal(scoreFidelityPct(0.8, 5), 98.5);
  assert.ok(scoreFidelityPct(1, 20) > scoreFidelityPct(1, 1));
  assert.ok(scoreFidelityPct(0.9, 10) > scoreFidelityPct(0.7, 10));

  // Uptime keeps its separate Beta(24.5, 0.5) prior and two-decimal cap.
  for (const [ok, tot] of [[0, 1], [0, 10000], [7, 14], [12, 14], [14, 14]] as const) {
    const uVal = scoreUptimePct(ok, tot);
    assert.ok(uVal >= 0 && uVal < 100, `uptime out of [0, 100): ${uVal}`);
  }
  assert.equal(scoreUptimePct(14, 14), 98.72);
  assert.ok(scoreUptimePct(13, 14) > scoreUptimePct(10, 14));

  // Station composite score [90, 100] (non-%) invariants
  const mkM = (val: number | null) => ({
    value: val,
    status: (val === null ? "unmeasured" : "measured") as "measured" | "unmeasured",
    windowStart: now.toISOString(),
    windowEnd: now.toISOString(),
    sampleCount: val === null ? 0 : 10,
    planned: 10,
    sent: val === null ? 0 : 10,
  });
  const mkObs = (fid: number, upt: number, ttft: number, capStatus: "verified" | "unsupported") => ({
    stationSlug: "s",
    modelId: "m1",
    relay: {
      ttftP50Ms: mkM(ttft),
      ttftP95Ms: mkM(ttft * 1.3),
      uptime7d: mkM(upt),
      uptime30d: mkM(upt),
      uptimeWindow: mkM(upt),
      uptimeWindowDays: 7,
      uptimeDaily30d: [],
      streamDaily: [],
      errors7d: {
        ok: 10,
        rateLimit: 0,
        upstreamError: 0,
        protocolError: 0,
        truncated: 0,
        timeout: 0,
        networkError: 0,
      },
    },
    fidelityScore: mkM(fid),
    latencyRankEligible: { p50: true, p95: true },
    capabilities: [
      { key: "toolCalling" as const, protocol: "Tools", status: capStatus, checkedAt: null, note: "", evidenceIds: [] },
    ],
    recentTraces: [],
  });
  assert.equal(
    computeStationOverallScore({ observations: [], prices: [], officialModels: [], totalModels: 5 }),
    null
  );
  const composite = (fid: number) => computeStationOverallScore({
    observations: [mkObs(fid, 95, 500, "verified")],
    prices: [], officialModels: [], totalModels: 1,
  });
  assert.equal(composite(95.1), 95.4);
  assert.equal(composite(97.5), 97);
  assert.equal(composite(99.9), 98.6);
  const strongScore = computeStationOverallScore({
    observations: [mkObs(99.9, 100, 600, "verified")],
    prices: [],
    officialModels: [],
    totalModels: 1,
  });
  const weakScore = computeStationOverallScore({
    observations: [mkObs(95.1, 92, 9000, "unsupported")],
    prices: [],
    officialModels: [],
    totalModels: 5,
  });
  assert.ok(strongScore !== null && strongScore >= 90 && strongScore <= 100, `strongScore=${strongScore}`);
  assert.ok(weakScore !== null && weakScore >= 90 && weakScore <= 100, `weakScore=${weakScore}`);
  assert.ok(strongScore > weakScore, `expected ${strongScore} > ${weakScore}`);

  // 2. extractUsage nested & alias cached token fields
  assert.equal(
    extractUsage({ prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 800 } })?.cachedReadTokens,
    800
  );
  assert.equal(
    extractUsage({ input_tokens: 1000, input_tokens_details: { cached_tokens: 750 } })?.cachedReadTokens,
    750
  );
  assert.equal(
    extractUsage({ prompt_tokens: 1000, cached_tokens: 600 })?.cachedReadTokens,
    600
  );
  assert.equal(
    extractUsage({ input_tokens: 1000, cache_read_input_tokens: 9000 })?.cachedReadTokens,
    9000
  );
  assert.equal(
    extractUsage({ promptTokenCount: 1000, cachedContentTokenCount: 4096, thoughtsTokenCount: 33 })?.cachedReadTokens,
    4096
  );

  // 3. Mock upstream for Gemini thought filtering (stream SSE + non-stream) & Anthropic SSE message_start+message_delta usage merge
  let seenGeminiStreamUrl = "";
  const server = http.createServer(async (req, res) => {
    for await (const _ of req) {
      // drain
    }
    if (req.url?.includes(":streamGenerateContent")) {
      seenGeminiStreamUrl = req.url;
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      res.write(
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  { thought: true, text: "INTERNAL THOUGHT SHOULD BE SKIPPED" },
                  { text: "OB-VISIBLE" },
                ],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 5000,
            candidatesTokenCount: 4,
            cachedContentTokenCount: 4096,
            thoughtsTokenCount: 25,
          },
        })}\n\n`
      );
      res.end();
      return;
    }

    if (req.url?.includes(":generateContent")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  { thought: true, text: "HIDDEN THOUGHT" },
                  { text: "ANSWER: 42" },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 5,
            thoughtsTokenCount: 18,
          },
        })
      );
      return;
    }

    if (req.url === "/v1/messages") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      res.write(
        `event: message_start\ndata: ${JSON.stringify({
          type: "message_start",
          // Proxy can include both nested and top-level usage in this event.
          usage: { cache_read_input_tokens: 0 },
          message: {
            id: "msg_cache",
            usage: {
              input_tokens: 120,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 8192,
              output_tokens: 1,
            },
          },
        })}\n\n`
      );
      res.write(
        `event: content_block_delta\ndata: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "OK-WARM" },
        })}\n\n`
      );
      // message_delta only reports output_tokens -> must NOT wipe cachedReadTokens from message_start!
      res.write(
        `event: message_delta\ndata: ${JSON.stringify({
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 9, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        })}\n\n`
      );
      res.write(`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`);
      res.end();
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    // Gemini stream=true -> streamGenerateContent?alt=sse, skips thought part, captures cachedContentTokenCount
    const gemTarget = makeTarget("geminiNative", port);
    const gemStreamRes = await invokeUpstream(gemTarget, gemTarget.apiKey!, {
      protocol: "geminiNative",
      stream: true,
      maxTokens: 128,
      messages: [{ role: "user", content: "Reply OB-VISIBLE" }],
    });
    assert.ok(seenGeminiStreamUrl.includes(":streamGenerateContent"));
    assert.ok(seenGeminiStreamUrl.includes("alt=sse"));
    assert.equal(gemStreamRes.outcome, "ok");
    assert.equal(gemStreamRes.text, "OB-VISIBLE");
    assert.equal(gemStreamRes.usage?.cachedReadTokens, 4096);
    assert.equal(gemStreamRes.usage?.reasoningTokens, 25);

    // Gemini stream=false -> generateContent, skips thought part
    const gemNonStreamRes = await invokeUpstream(gemTarget, gemTarget.apiKey!, {
      protocol: "geminiNative",
      stream: false,
      maxTokens: 256,
      messages: [{ role: "user", content: "Compute" }],
    });
    assert.equal(gemNonStreamRes.text, "ANSWER: 42");
    assert.equal(gemNonStreamRes.reasoningBlock, true);
    assert.equal(gemNonStreamRes.usage?.reasoningTokens, 18);

    // Anthropic SSE cache -> merges message_start.message.usage + message_delta.usage
    const anthTarget = makeTarget("anthropicNative", port);
    const anthCacheRes = await invokeUpstream(anthTarget, anthTarget.apiKey!, {
      protocol: "anthropicNative",
      stream: true,
      cacheControl: true,
      maxTokens: 64,
      messages: [
        { role: "system", content: "long prefix" },
        { role: "user", content: "Reply OK-WARM" },
      ],
    });
    assert.equal(anthCacheRes.outcome, "ok");
    assert.equal(anthCacheRes.text, "OK-WARM");
    assert.equal(anthCacheRes.usage?.cachedReadTokens, 8192);
    assert.equal(anthCacheRes.usage?.outputTokens, 9);
    assert.equal(anthCacheRes.usage?.inputTokens, 120);

    console.log("[PASS] t145u Gemini stream/thought filter, instructions DONE. boundary, and SSE usage merge");
  } finally {
    server.close();
  }
}

async function testT146uCacheAndInstructionsRegression() {
  const positive = extractUsage({ cache_read_input_tokens: 8192, cache_creation_input_tokens: 128 });
  const zero = extractUsage({ cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
  assert.equal(mergeUsage(positive, zero)?.cachedReadTokens, 8192);
  assert.equal(mergeUsage(positive, zero)?.cacheWriteTokens, 128);
  assert.equal(mergeUsage(zero, positive)?.cachedReadTokens, 8192);
  assert.equal(mergeUsage(null, zero)?.cachedReadTokens, 0);
  assert.equal(mergeUsage(null, null), null);
  assert.equal(extractUsage({ output_tokens: 9 })?.cachedReadTokens, null);
  assert.equal(extractUsage({ prompt_tokens_details: { cached_tokens: 0 }, cache_read_input_tokens: 8192 })?.cachedReadTokens, 8192);
  assert.equal(extractUsage({ cached_read_input_tokens: 512 })?.cachedReadTokens, 512);

  for (const protocol of ["anthropicNative", "openaiChat", "geminiNative"] as ProtocolKey[]) {
    const makeCase = (step: number) => buildScenarioCase({
      scenario: "cache", step, variant: "default", caseSeed: "t146u-cache",
      protocol, availableProtocols: [protocol], legIsolationSalt: "task-relay",
    });
    const cold = makeCase(1);
    const warm = makeCase(2);
    assert.equal(cold.request.messages[0].content, warm.request.messages[0].content);
    const coldBody = buildHeadersAndBody(makeTarget(protocol), "test-only", cold.request).body;
    const warmBody = buildHeadersAndBody(makeTarget(protocol), "test-only", warm.request).body;
    if (protocol === "anthropicNative") {
      assert.deepEqual(coldBody.system, warmBody.system);
      assert.deepEqual((coldBody.system as Array<Record<string, unknown>>)[0].cache_control, { type: "ephemeral" });
    } else if (protocol === "geminiNative") {
      assert.deepEqual(coldBody.systemInstruction, warmBody.systemInstruction);
    } else {
      assert.deepEqual((coldBody.messages as unknown[])[0], (warmBody.messages as unknown[])[0]);
    }
  }
  const instr = buildScenarioCase({
    scenario: "instructions", step: 1, variant: "default", caseSeed: "t146u-instr",
    protocol: "geminiNative", availableProtocols: ["geminiNative"],
  });
  const { body } = buildHeadersAndBody(makeTarget("geminiNative"), "test-only", instr.request);
  assert.equal((body.generationConfig as Record<string, unknown>).maxOutputTokens, 1024);
  assert.deepEqual((body.generationConfig as Record<string, unknown>).thinkingConfig, { thinkingBudget: 0, includeThoughts: false });
  console.log("[PASS] t146u cache counters survive zero updates, cold/warm prefix stable, Gemini instructions budget");
}

async function testT149uCacheScheme() {
  const received: Record<string, unknown>[] = [];
  let protocol: ProtocolKey = "anthropicNative";
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk.toString();
    received.push(JSON.parse(raw) as Record<string, unknown>);
    const readTokens = received.length === 1 ? 0 : 8192;
    let events: Record<string, unknown>[];
    if (protocol === "anthropicNative") {
      events = [
        { type: "content_block_delta", delta: { text: "OK" } },
        { type: "message_stop" },
        { type: "message_delta", usage: { input_tokens: 100, cache_read_input_tokens: readTokens } },
      ];
    } else if (protocol === "openaiResponses") {
      events = [
        { type: "response.output_text.delta", delta: "OK" },
        { type: "response.completed", response: { usage: {
          input_tokens: 9000, input_tokens_details: { cached_tokens: readTokens, cache_write_tokens: 8192 - readTokens },
        } } },
      ];
    } else if (protocol === "geminiNative") {
      events = [
        { candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }] },
        { usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: readTokens } },
      ];
    } else {
      events = [
        { choices: [{ delta: { content: "OK" }, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: readTokens } } },
      ];
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const wire = events.map((event) => `data: ${JSON.stringify(event)}`).join("\n\n");
    // Simulate a proxy closing directly after final JSON, including a split final line.
    res.write(wire.slice(0, -8));
    res.end(wire.slice(-8));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const oldDelay = process.env.CACHE_WARM_DELAY_MS;
  process.env.CACHE_WARM_DELAY_MS = "0";
  try {
    for (const proto of ["anthropicNative", "openaiChat", "openaiResponses", "geminiNative"] as ProtocolKey[]) {
      protocol = proto;
      received.length = 0;
      const reports: ReportResultRequest[] = [];
      const target = makeTarget(proto, port);
      await executeLeasedTask({
        lease: async () => null,
        start: async () => true,
        renew: async () => {},
        report: async (_taskId, body) => { reports.push(body); },
        skip: async () => { assert.fail("cache warm step unexpectedly skipped"); },
      }, {
        taskId: "t149u-task-relay", leaseEpoch: 1,
        leaseUntil: new Date(Date.now() + 60_000).toISOString(),
        scenario: "cache", source: "manual", configVersion: 1,
        methodVersion: "v2-relay-public-official", caseSeed: "t149u-cache-seed",
        region: "test", steps: [{ step: 1, variant: "cold" }, { step: 2, variant: "warm", dependsOn: 1 }],
        targets: { relay: target },
      });
      assert.equal(received.length, 2);
      assert.equal(reports.length, 2);
      if (proto === "openaiChat" || proto === "openaiResponses") {
        const key = proto === "openaiChat" ? "messages" : "input";
        const [cold, warm] = received.map(body => body[key] as unknown[]);
        assert.deepEqual(cold[0], warm[0]);
        assert.notDeepEqual(cold[1], warm[1]);
        assert.equal(received[0].prompt_cache_key, reports[0].checks.cachePrefixSha256);
        assert.equal(received[1].prompt_cache_key, received[0].prompt_cache_key);
        if (proto === "openaiResponses") assert.equal(reports[0].usage?.cacheWriteTokens, 8192);
      } else {
        const key = proto === "anthropicNative" ? "system" : "systemInstruction";
        assert.deepEqual(received[0][key], received[1][key]);
        assert.ok(!("prompt_cache_key" in received[0]));
      }
      assert.equal(reports[0].checks.cachePrefixSha256, reports[1].checks.cachePrefixSha256);
      assert.equal(reports[0].usage?.cachedReadTokens, 0);
      assert.equal(reports[1].usage?.cachedReadTokens, 8192);
      assert.equal(reports[1].checks.cacheHit, true);
      assert.equal(reports[1].checks.cacheMode, proto === "anthropicNative" ? "explicit_breakpoint" : "implicit");
    }
    const warmCase = (coldReadTokens: number | null) => buildScenarioCase({
      scenario: "cache", step: 2, variant: "warm", caseSeed: "t149u",
      protocol: "openaiChat", availableProtocols: ["openaiChat"], coldReadTokens,
    });
    const warm = warmCase(0);
    const response: AdapterResponse = {
      startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
      outcome: "ok", httpCode: 200, text: "OK-WARM", toolCalls: [],
      timings: { ttftMs: 1, streamMs: null, visibleTokensAfterFirst: null, itlJitterMs: null },
      usage: null, eventCount: 1, summary: "mock",
    };
    for (const count of [null, 0, 8192]) {
      response.usage = extractUsage({ input_tokens: 9000, cache_read_input_tokens: count });
      const result = warm.evaluate(response);
      assert.equal(result.checks.cachedReadTokens, count);
      assert.equal(result.passed, count !== null && count > 0);
      assert.equal(result.checks.cacheReadStatus, count === null ? "not_reported" : count === 0 ? "zero" : "positive");
    }
    const dominantNoBaseline = warmCase(null).evaluate(response);
    assert.equal(dominantNoBaseline.checks.cacheResult, "hit");
    assert.equal(dominantNoBaseline.checks.cacheHit, true);
    assert.equal(dominantNoBaseline.passed, true);
    const ambiguousNoBaseline = warmCase(null).evaluate({
      ...response,
      usage: extractUsage({ input_tokens: 9000, cache_read_input_tokens: 3840 }),
    });
    assert.equal(ambiguousNoBaseline.checks.cacheResult, "warm_only");
    assert.equal(ambiguousNoBaseline.checks.cacheHit, false);
    assert.equal(ambiguousNoBaseline.passed, false);
    assert.equal(warmCase(8192).evaluate(response).checks.cacheHit, false);
    assert.equal(warmCase(9000).evaluate(response).checks.cacheHit, false);
    assert.equal(warmCase(1024).evaluate(response).checks.cacheHit, true);
    assert.equal(warm.evaluate({ ...response, text: " " }).passed, false);
    response.outcome = "truncated";
    assert.equal(warm.evaluate(response).passed, false);
    assert.equal(warm.evaluate(response).checks.cacheHit, false);
    console.log("[PASS] t149u cache task prefix stability, EOF usage across protocols, missing/zero/positive and truncation");
  } finally {
    if (oldDelay === undefined) delete process.env.CACHE_WARM_DELAY_MS;
    else process.env.CACHE_WARM_DELAY_MS = oldDelay;
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
}

async function testOpenAiResponsesOutputAndGeminiBody() {
  // 1. geminiNative body must not include top-level `model` field (REST API takes model in URL path)
  const gemTarget = makeTarget("geminiNative");
  const { body: gemBody } = buildHeadersAndBody(gemTarget, gemTarget.apiKey!, {
    protocol: "geminiNative",
    stream: false,
    maxTokens: 64,
    temperature: 0,
    messages: [{ role: "user", content: "hi" }],
  });
  assert.equal("model" in gemBody, false, "geminiNative body must omit top-level model");

  // 2. openaiResponses non-stream JSON parses output[].content[].text (ignoring reasoning items)
  const server = http.createServer((_req, res) => {
    res.statusCode = 200;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        object: "response",
        output: [
          { type: "reasoning", content: [], summary: [] },
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "NAT-ABCD-2" }],
          },
        ],
        usage: { input_tokens: 12, output_tokens: 6 },
      })
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    const respTarget = makeTarget("openaiResponses", port);
    const out = await invokeUpstream(respTarget, respTarget.apiKey!, {
      protocol: "openaiResponses",
      stream: false,
      maxTokens: 64,
      messages: [{ role: "user", content: "Echo exactly: NAT-ABCD-2" }],
    });
    assert.equal(out.outcome, "ok");
    assert.equal(out.text, "NAT-ABCD-2");
    assert.equal(out.usage?.inputTokens, 12);
    assert.equal(out.usage?.outputTokens, 6);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
  // 3. Dynamic anti-distillation prompts, thinking budgets & timeouts, single-tool check
  const thLow = buildScenarioCase({
    scenario: "thinking", step: 1, variant: "thinking_low", caseSeed: "seed-aaa",
    protocol: "openaiChat", availableProtocols: ["openaiChat"],
  });
  const thHigh = buildScenarioCase({
    scenario: "thinking", step: 2, variant: "thinking_high", caseSeed: "seed-aaa",
    protocol: "openaiChat", availableProtocols: ["openaiChat"],
  });
  assert.equal(
    thLow.request.messages[0].content,
    thHigh.request.messages[0].content,
    "low and high effort must solve the same puzzle"
  );
  assert.equal(thHigh.request.timeoutMs, 45_000);
  const oaiHighBody = buildHeadersAndBody(makeTarget("openaiChat"), "test-only", thHigh.request).body;
  assert.ok(Number(oaiHighBody.max_tokens) >= 2048);

  const toolsCase = buildScenarioCase({
    scenario: "tools", step: 1, variant: "tool_call", caseSeed: "seed-bbb",
    protocol: "openaiChat", availableProtocols: ["openaiChat"],
  });
  const singleToolEval = toolsCase.evaluate({
    startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
    outcome: "ok", httpCode: 200, text: "",
    toolCalls: [{ id: "c1", name: "get_unit_price", arguments: { sku: "SKU-SEED" } }],
    timings: { ttftMs: 10, streamMs: null, visibleTokensAfterFirst: null, itlJitterMs: null },
    usage: null, eventCount: 1, summary: "ok",
  });
  assert.equal(singleToolEval.passed, true);
  assert.equal(singleToolEval.checks.calledAnyTool, true);
  assert.equal(singleToolEval.checks.calledBothTools, false);

  console.log("[PASS] openaiResponses output[] parsing, geminiNative body, dynamic prompts & budgets");
}

function testCacheCapability() {
  function run(task: string, step: number, read: number | null, ttftMs = 100) {
    return {
      task_id: task, run_id: task + step, step, outcome: "ok" as const,
      due_at: "2026-01-01T00:00:00Z", finished_at: null,
      checks: { cachePrefixSha256: task }, evidence: { chargeVerified: false },
      usage: extractUsage({ cache_read_input_tokens: read }),
      timings: { ttftMs, streamMs: null, visibleTokensAfterFirst: null, itlJitterMs: null },
    };
  }
  const cold = run("a", 1, 0);
  const warm = run("a", 2, 8192, 110);
  const hit = computeCacheCapability([warm, cold]);
  assert.equal(hit.status, "verified");
  assert.equal(hit.chargeVerified, false);
  assert.equal(hit.speedupPct, -10);
  assert.equal(computeCacheCapability([cold, run("a", 2, 0)]).status, "miss");
  assert.equal(computeCacheCapability([run("a", 1, 8192), warm]).status, "miss");
  const legacy = { ...run("a", 2, null), checks: { cachePrefixSha256: "a", cachedReadTokens: 0 } };
  assert.equal(computeCacheCapability([cold, legacy]).status, "unmeasured");
  assert.equal(computeCacheCapability([cold, warm, run("b", 1, 0), run("b", 2, null)]).status, "verified");
  const noBaseline = computeCacheCapability([run("a", 1, null), warm]);
  assert.equal(noBaseline.status, "partial");
  assert.equal(hasConfirmedCacheHit(noBaseline), false);
  assert.equal(noBaseline.cachedReadTokens, null);
  assert.equal(noBaseline.speedupPct, null);
  assert.equal(hasConfirmedCacheHit({ ...hit, confirmedCacheHits: undefined }), false);
  const station = (...caps: typeof hit[]) => aggregateStationCapability(
    caps.map((cap, i) => ({ modelId: String(i), capabilities: [cap] })), "promptCaching"
  );
  assert.equal(station(noBaseline).status, "unmeasured");
  assert.equal(station(noBaseline, hit).status, "partial");
  assert.match(station(noBaseline, hit).note, /^1 款模型观测到命中/);
  assert.equal(station(hit).status, "verified");
  assert.equal(computeCacheCapability([warm, run("b", 1, 0)]).status, "unmeasured");
  assert.equal(computeCacheCapability([cold, { ...warm, checks: {} }]).status, "unmeasured");
  assert.equal(computeCacheCapability([cold, { ...warm, outcome: "truncated" }]).status, "unmeasured");

  const other = run("b", 2, 1024, 20);
  other.evidence.chargeVerified = true;
  const mixed = computeCacheCapability([
    warm, cold, other, run("b", 1, 0), run("c", 1, 0), run("c", 2, 0),
    run("d", 1, 0), run("d", 2, null),
    run("e", 1, null), run("e", 2, 16384, 1),
  ]);
  assert.equal(mixed.status, "partial");
  assert.equal(mixed.confirmedCacheHits, 2);
  assert.match(mixed.note, /2\/3/);
  assert.deepEqual(mixed.evidenceIds, ["a1", "a2"]);
  assert.equal(mixed.cachedReadTokens, 8192);
  assert.equal(mixed.speedupPct, -10);
  assert.equal(mixed.chargeVerified, false);
  console.log("[PASS] cache evidence pairing, counter baselines, missing usage and independent billing");
}

async function testStreamTiming() {
  const sample = { ttftMs: 2500, visibleTokensAfterFirst: 83, streamMs: 0.4, itlJitterMs: 0 };
  assert.equal(streamThroughput(sample), null);
  assert.equal(streamThroughput({ ...sample, streamMs: 24.5, visibleTokensAfterFirst: 77 }), null);
  assert.equal(streamThroughput({ ...sample, streamMs: 4107.9, visibleTokensAfterFirst: 76 }), 18.5);
  assert.equal(streamThroughput({ ...sample, streamMs: 1000, visibleBatches: 2 }), null);
  assert.equal(streamThroughput({ ...sample, streamMs: 1000, visibleBatches: 3 }), 83);

  const originalFetch = globalThis.fetch;
  const frame = (content: string) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
  const target = makeTarget("openaiChat");
  async function read(batches: string[]) {
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        for (const batch of batches) controller.enqueue(new TextEncoder().encode(batch));
        controller.close();
      },
    }), { headers: { "Content-Type": "text/event-stream" } });
    return invokeUpstream(target, target.apiKey!, {
      protocol: "openaiChat", stream: true, maxTokens: 128,
      messages: [{ role: "user", content: "test" }],
    });
  }
  try {
    const batches = [frame("a") + frame("b"), frame("c"), frame("d") + "data: [DONE]\n\n"];
    const burst = await read([batches.join("")]);
    assert.equal(burst.outcome, "ok");
    assert.equal(burst.text, "abcd");
    assert.equal(burst.timings.visibleBatches, 1);
    assert.equal(burst.timings.streamMs, null);
    assert.equal(burst.timings.visibleTokensAfterFirst, null);
    assert.equal(burst.timings.itlJitterMs, null);
    const split = await read(batches);
    assert.equal(split.timings.visibleBatches, 3);
    assert.equal(split.timings.visibleTokensAfterFirst, 2);
    assert.equal(split.eventCount, burst.eventCount);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("[PASS] stream read batches and throughput eligibility");
}

async function main() {
  await testStreamTiming();
  testCacheCapability();
  await testT149uCacheScheme();
  await testT146uCacheAndInstructionsRegression();
  await testAdapterThinkingInjection();
  await testNativeToolsAndStructured();
  await testT145uGeminiStreamThoughtsInstructionsAndCacheUsage();
  await testNon2xxEvidenceDiagnostics();
  await testOpenAiResponsesOutputAndGeminiBody();
  console.log("ALL T143U/T144U/T145U/T146U/T149U ADAPTER & CASE TESTS PASSED");
}

main().catch((err) => {
  console.error("ADAPTER & CASE TESTS FAILED:", err);
  process.exit(1);
});
