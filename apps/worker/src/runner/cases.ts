import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ProtocolKey, Scenario } from "@ob/contracts/public";
import { cacheReadResult } from "@ob/contracts/runner";
import { getForcedThinkingEffort } from "./adapters";
import type { AdapterRequest, AdapterResponse, ToolCallResult } from "./adapters";

export interface BuiltCase {
  request: AdapterRequest;
  evaluate: (res: AdapterResponse) => {
    passed: boolean;
    checks: Record<string, boolean | number | string | null>;
    summary: string;
    overrideOutcome?: "truncated" | "protocol_error";
  };
}

function seedNumber(seed: string, mod: number): number {
  const hash = crypto.createHash("sha256").update(seed).digest();
  return hash.readUInt32BE(0) % mod;
}

/**
 * Generates a deterministic shared prefix unique to this task+leg instance.
 */
function buildCachePrefix(seed: string, legIsolationSalt: string): string {
  const header = `[OfficialBench Cache Prefix ${seed}-${legIsolationSalt}]\n`;
  // Roughly 8K tokens, with distinct rows instead of repeating one sentence.
  return header + Array.from({ length: 512 }, (_, i) =>
    `Item ${i}: region ${i % 7}, batch ${i % 31}, priority ${i % 5}, active.\n`
  ).join("");
}

/**
 * Isolated JS sandbox for evaluating code-family outputs without network/fs/process access.
 */
function runIsolatedCodeTest(
  codeOutput: string,
  fnName: string,
  cases: Array<{ args: unknown[]; expected: unknown }>
): boolean {
  const match = codeOutput.match(/```(?:js|javascript)?\s*([\s\S]*?)```/i);
  const source = match ? match[1] : codeOutput;
  const result = spawnSync(process.execPath, [
    "--max-old-space-size=64",
    fileURLToPath(new URL("./evaluate.mjs", import.meta.url)),
  ], {
    env: {},
    input: JSON.stringify({ source, fnName, cases }),
    stdio: ["pipe", "ignore", "ignore"],
    timeout: 2000,
    killSignal: "SIGKILL",
  });
  return result.status === 0;
}

export function buildScenarioCase(params: {
  scenario: Scenario;
  step: number;
  variant: string;
  caseSeed: string;
  protocol: ProtocolKey;
  availableProtocols: ProtocolKey[];
  legIsolationSalt?: string;
  prevToolCalls?: ToolCallResult[];
  coldReadTokens?: number | null;
}): BuiltCase {
  const { scenario, step, caseSeed, protocol, availableProtocols } = params;

  switch (scenario) {
    case "heartbeat": {
      const code = `OB-${caseSeed.slice(0, 6).toUpperCase()}`;
      return {
        request: {
          protocol,
          stream: true,
          maxTokens: 256,
          temperature: 0,
          messages: [
            { role: "user", content: `Reply with the exact token and nothing else: ${code}` },
          ],
        },
        evaluate: (res) => {
          const matched = res.outcome === "ok" && res.text.includes(code);
          return {
            passed: matched,
            checks: { echoMatched: matched },
            summary: matched ? `短回显通过` : `短回显未匹配预期码`,
          };
        },
      };
    }

    case "stream": {
      const lineCount = 20;
      const prefix = `item-${caseSeed.slice(0, 4)}`;
      return {
        request: {
          protocol,
          stream: true,
          maxTokens: 512,
          temperature: 0,
          messages: [
            {
              role: "user",
              content: `Output a numbered list from 1 to ${lineCount}, one item per line, formatted as "N. ${prefix}-N".`,
            },
          ],
        },
        evaluate: (res) => {
          const lines = res.text
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => /^\d+\.\s+/.test(l));
          const complete = res.outcome === "ok" && lines.length >= lineCount;
          return {
            passed: complete,
            checks: { expectedLines: lineCount, actualLines: lines.length, complete },
            summary: complete
              ? `定长流式输出完整（${lines.length}/${lineCount} 行）`
              : `流式输出不完整（${lines.length}/${lineCount} 行）`,
            ...(res.outcome === "ok" && !complete
              ? { overrideOutcome: "truncated" as const }
              : {}),
          };
        },
      };
    }

    case "code": {
      const minLen = 2 + seedNumber(caseSeed, 4); // 2..5
      const mergeExpected = (intervals: Array<[number, number]>) => {
        const sorted = intervals.map(([a, b]) => [a, b] as [number, number]).sort((x, y) => x[0] - y[0]);
        const merged: Array<[number, number]> = [];
        for (const [s, e] of sorted) {
          const last = merged[merged.length - 1];
          if (last && s <= last[1]) last[1] = Math.max(last[1], e);
          else merged.push([s, e]);
        }
        return merged.filter(([s, e]) => e - s >= minLen);
      };
      const raw1: Array<[number, number]> = [[5, 7], [1, 3], [3, 4], [10, 11]];
      const raw2: Array<[number, number]> = [[-5, -1], [-3, 2], [4, 4], [10, 18], [12, 15]];
      const tests = [
        { args: [raw1], expected: mergeExpected(raw1) },
        { args: [raw2], expected: mergeExpected(raw2) },
        { args: [[]], expected: [] },
      ];
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: protocol === "geminiNative" ? 1024 : 512,
          temperature: 0,
          messages: [
            {
              role: "user",
              content: `Write a JavaScript function named solve(intervals) that merges overlapping or touching [start, end] integer intervals without mutating input, sorts by start, and returns only merged intervals with (end - start) >= ${minLen}. Output only the code.`,
            },
          ],
        },
        evaluate: (res) => {
          const passed =
            res.outcome === "ok" && runIsolatedCodeTest(res.text, "solve", tests);
          return {
            passed,
            checks: { unitTestsPassed: passed },
            summary: passed ? "代码盲测单测通过" : "代码盲测单测未通过",
          };
        },
      };
    }

    case "reasoning": {
      const start = 7 + seedNumber(`${caseSeed}:s`, 16);
      const inc = 2 + seedNumber(`${caseSeed}:i`, 5);
      const dec = 1 + seedNumber(`${caseSeed}:d`, 5);
      const steps = 5;
      let cur = start;
      for (let i = 0; i < steps; i++) {
        cur = cur % 2 === 0 ? cur / 2 + inc : 3 * cur - dec;
      }
      const expected = String(cur);
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: protocol === "geminiNative" ? 1024 : 384,
          temperature: 0,
          messages: [
            {
              role: "user",
              content: `Start with x = ${start}. Repeat ${steps} times: if x is even, set x = x / 2 + ${inc}; if x is odd, set x = 3 * x - ${dec}. Compute briefly and end with "ANSWER: <integer>".`,
            },
          ],
        },
        evaluate: (res) => {
          const m = res.text.match(/ANSWER:\s*(-?\d+)/i);
          const passed = res.outcome === "ok" && m?.[1] === expected;
          return {
            passed,
            checks: { exactMatch: passed },
            summary: passed ? "推理盲测答案一致" : "推理盲测答案不匹配",
          };
        },
      };
    }

    case "instructions": {
      const tag = `TAG${seedNumber(caseSeed, 90) + 10}`;
      const a = 12 + seedNumber(`${caseSeed}:a`, 30);
      const b = 7 + seedNumber(`${caseSeed}:b`, 20);
      const sum = a + b;
      const k = 2 + seedNumber(`${caseSeed}:k`, 8);
      const banned = ["forbidden", "secret", "banned", "alpha"][
        seedNumber(`${caseSeed}:w`, 4)
      ];
      const endWord = ["DONE", "OVER", "END", "STOP"][
        seedNumber(`${caseSeed}:e`, 4)
      ];
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: protocol === "geminiNative" ? 1024 : 256,
          temperature: 0,
          messages: [
            {
              role: "user",
              content: [
                "Follow all 6 constraints strictly (output only the 4 lines):",
                "1. Output exactly 4 non-empty lines.",
                `2. Line 1 must start with "${tag}:" and contain exactly 4 space-separated words.`,
                `3. Line 2 must include the integer ${a} + ${b} (as digits) and contain NO uppercase letters (A-Z).`,
                `4. Line 3 must contain NO lowercase letters (a-z) and end with "${endWord}".`,
                `5. Line 4 must be strictly valid JSON equal to {"ok":true,"n":${k}}.`,
                `6. Do not use the word "${banned}" anywhere.`,
              ].join("\n"),
            },
          ],
        },
        evaluate: (res) => {
          const lines = res.text
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const line0 = lines[0] ?? "";
          const line1 = lines[1] ?? "";
          const line2 = lines[2] ?? "";
          const line3 = lines[3] ?? "";
          const c1 = lines.length === 4;
          const c2 =
            line0.startsWith(`${tag}:`) && line0.split(/\s+/).length === 4;
          const c3 = !res.text.toLowerCase().includes(banned);
          const line2Normalized = line2
            .replace(/[.!。！]+$/u, "")
            .trimEnd();
          const c4 = !/[a-z]/.test(line2) && line2Normalized.endsWith(endWord);
          const c5 =
            !/[A-Z]/.test(line1) && new RegExp(`\\b${sum}\\b`).test(line1);
          let c6 = false;
          try {
            const obj = JSON.parse(line3) as Record<string, unknown>;
            c6 =
              obj.ok === true &&
              obj.n === k &&
              Object.keys(obj).length === 2;
          } catch {
            c6 = false;
          }
          const passed = res.outcome === "ok" && c1 && c2 && c3 && c4 && c5 && c6;
          return {
            passed,
            checks: {
              lineCountOk: c1,
              prefixOk: c2,
              noForbiddenOk: c3,
              endingOk: c4,
              lowerLineOk: c5,
              jsonLineOk: c6,
            },
            summary: passed ? "多约束指令全部通过" : "多约束指令部分未满足",
          };
        },
      };
    }

    case "native": {
      // OpenAI: Chat + Responses if both available; Anthropic/Gemini: non-stream + stream
      let chosenProto = protocol;
      let useStream = step === 2;
      if (
        (protocol === "openaiChat" || protocol === "openaiResponses") &&
        availableProtocols.includes("openaiChat") &&
        availableProtocols.includes("openaiResponses")
      ) {
        chosenProto = step === 1 ? "openaiChat" : "openaiResponses";
        useStream = false;
      }
      const token = `NAT-${caseSeed.slice(0, 4).toUpperCase()}-${step}`;
      return {
        request: {
          protocol: chosenProto,
          stream: useStream,
          maxTokens: 256,
          temperature: 0,
          messages: [{ role: "user", content: `Echo exactly: ${token}` }],
        },
        evaluate: (res) => {
          const passed = res.outcome === "ok" && res.text.includes(token);
          return {
            passed,
            checks: { nativePassed: passed, protocol: chosenProto, stream: useStream },
            summary: passed
              ? `原生协议 ${chosenProto} (${useStream ? "stream" : "non-stream"}) 通过`
              : `原生协议 ${chosenProto} 验证未通过`,
          };
        },
      };
    }

    case "tools": {
      const sku = `SKU-${caseSeed.slice(0, 4).toUpperCase()}`;
      const regions = ["CN", "US", "JP", "DE", "SG"];
      const region = regions[seedNumber(caseSeed, regions.length)];
      const tools = [
        {
          name: "get_unit_price",
          description: "Returns unit price for an item SKU",
          parameters: {
            type: "object",
            properties: { sku: { type: "string" } },
            required: ["sku"],
          },
        },
        {
          name: "get_tax_rate",
          description: "Returns tax rate percentage for a region",
          parameters: {
            type: "object",
            properties: { region: { type: "string" } },
            required: ["region"],
          },
        },
      ];
      if (step === 1) {
        return {
          request: {
            protocol,
            stream: false,
            maxTokens: 256,
            temperature: 0,
            tools,
            messages: [
              {
                role: "user",
                content: `Call both get_unit_price(sku="${sku}") and get_tax_rate(region="${region}") (in parallel if supported) to compute the total.`,
              },
            ],
          },
          evaluate: (res) => {
            const names = new Set(res.toolCalls.map((c) => c.name));
            const calledAnyTool =
              res.outcome === "ok" &&
              (names.has("get_unit_price") || names.has("get_tax_rate"));
            const calledBothTools =
              res.outcome === "ok" &&
              names.has("get_unit_price") &&
              names.has("get_tax_rate");
            return {
              passed: calledAnyTool,
              checks: {
                toolCallCount: res.toolCalls.length,
                calledAnyTool,
                calledBothTools,
              },
              summary: calledBothTools
                ? `成功发起 ${res.toolCalls.length} 个并行本地工具调用`
                : calledAnyTool
                  ? "成功发起单工具调用，进入结果回填"
                  : "未按要求发起工具调用",
            };
          },
        };
      }

      // Step 2: backfill tool results from step 1 of the SAME leg & task
      const prevCalls = params.prevToolCalls ?? [];
      const prevNames = new Set(prevCalls.map((c) => c.name));
      const hasPrice = prevNames.has("get_unit_price");
      const hasTax = prevNames.has("get_tax_rate");
      const hasBoth = hasPrice && hasTax;
      const toolMsgs = prevCalls.map((tc) => ({
        role: "tool" as const,
        toolCallId: tc.id,
        content:
          tc.name === "get_unit_price"
            ? JSON.stringify({ sku, price: 100 })
            : JSON.stringify({ region, taxPct: 10 }),
      }));
      const followUpPrompt = hasBoth
        ? "Using the tool outputs, reply with TOTAL: 110."
        : hasPrice
          ? "Using the tool output, reply with PRICE: 100."
          : "Using the tool output, reply with TAX: 10.";
      const expectedRe = hasBoth ? /110/ : hasPrice ? /100/ : /10/;
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: protocol === "geminiNative" ? 256 : 128,
          temperature: 0,
          tools,
          messages: [
            {
              role: "user",
              content: `Call both get_unit_price(sku="${sku}") and get_tax_rate(region="${region}") (in parallel if supported) to compute the total.`,
            },
            { role: "assistant", content: "", toolCalls: prevCalls },
            ...toolMsgs,
            {
              role: "user",
              content: followUpPrompt,
            },
          ],
        },
        evaluate: (res) => {
          const passed = res.outcome === "ok" && expectedRe.test(res.text);
          return {
            passed,
            checks: { toolBackfillPassed: passed },
            summary: passed ? "工具结果回填与最终汇总通过" : "工具回填结果不匹配",
          };
        },
      };
    }

    case "structured": {
      const count = 1 + seedNumber(caseSeed, 9);
      const label = `ready-${caseSeed.slice(0, 4)}`;
      const schema = {
        type: "object",
        properties: {
          status: { type: "string", enum: ["ok", "degraded"] },
          meta: {
            type: "object",
            properties: {
              count: { type: "integer" },
              label: { type: "string" },
            },
            required: ["count", "label"],
            additionalProperties: false,
          },
        },
        required: ["status", "meta"],
        additionalProperties: false,
      };
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: protocol === "geminiNative" ? 512 : 128,
          temperature: 0,
          jsonSchema: schema,
          messages: [
            {
              role: "user",
              content: `Return strictly valid JSON matching {"status":"ok","meta":{"count":${count},"label":"${label}"}}.`,
            },
          ],
        },
        evaluate: (res) => {
          let schemaValid = false;
          if (res.outcome === "ok") {
            try {
              const obj = JSON.parse(res.text.trim()) as Record<string, unknown>;
              const meta = obj.meta as Record<string, unknown> | undefined;
              schemaValid =
                (obj.status === "ok" || obj.status === "degraded") &&
                meta !== undefined &&
                typeof meta === "object" &&
                typeof meta.count === "number" &&
                Number.isInteger(meta.count) &&
                typeof meta.label === "string" &&
                Object.keys(obj).length === 2 &&
                Object.keys(meta).length === 2;
            } catch {
              schemaValid = false;
            }
          }
          return {
            passed: schemaValid,
            checks: { schemaValid },
            summary: schemaValid ? "严格 JSON Schema 校验通过" : "JSON Schema 校验失败",
          };
        },
      };
    }

    case "cache": {
      const prefix = buildCachePrefix(caseSeed, params.legIsolationSalt ?? "leg");
      const cacheMode =
        protocol === "anthropicNative" ? "explicit_breakpoint" : "implicit";
      const prefixSha256 = crypto.createHash("sha256").update(prefix).digest("hex");
      const tail = `Reply only with the letter ${step === 1 ? "A" : "B"}.`;
      const coldRead = params.coldReadTokens ?? null;
      return {
        request: {
          protocol,
          stream: true,
          maxTokens: 256,
          temperature: 0,
          cacheControl: true,
          promptCacheKey: prefixSha256,
          timeoutMs: 45_000,
          messages: [
            { role: "system", content: prefix },
            { role: "user", content: tail },
          ],
        },
        evaluate: (res) => {
          const cachedRead = res.usage?.cachedReadTokens ?? null;
          const completed = res.outcome === "ok" && res.text.trim().length > 0;
          const result = cacheReadResult(coldRead, cachedRead, res.usage?.inputTokens ?? null);
          const hit = step === 2 && completed && result === "hit";
          let summary = "缓存冷请求完成";
          if (!completed) {
            summary = res.outcome === "ok" ? "缓存请求未返回可见内容" : "缓存请求未成功完成";
          } else if (step === 2) {
            summary = {
              not_reported: "暖请求未上报缓存读取量，无法判断",
              zero: "暖请求缓存读取量为 0，本次未命中",
              no_increase: `暖请求缓存读取量未增加（冷 ${coldRead}，暖 ${cachedRead} tokens）`,
              warm_only: `暖请求读取 ${cachedRead} tokens，冷请求未上报读量`,
              hit:
                coldRead === null
                  ? `暖请求命中 ${cachedRead} tokens（冷请求未上报零值读量，折扣未核验）`
                  : `缓存读取量增加（冷 ${coldRead}，暖 ${cachedRead} tokens，折扣未核验）`,
            }[result];
          }
          return {
            passed: step === 1 ? completed : hit,
            checks: {
              cacheStep: step,
              cacheMode,
              cachePrefixSha256: prefixSha256,
              cachePrefixChars: prefix.length,
              cachedReadTokens: cachedRead,
              cacheWriteTokens: res.usage?.cacheWriteTokens ?? null,
              cacheReadStatus: cachedRead === null ? "not_reported" : cachedRead > 0 ? "positive" : "zero",
              cacheHit: hit,
              cacheResult: step === 2 && completed ? result : null,
              cacheCompleted: completed,
            },
            summary,
          };
        },
      };
    }

    case "thinking": {
      const effort = step === 1 ? "low" : "high";
      // Both levels use the same seeded task. Compare evidence, never reasoning text.
      const start = 17 + seedNumber(`${caseSeed}:start`, 45);
      const values = Array.from({ length: 7 }, (_, i) => 3 + seedNumber(`${caseSeed}:${i}`, 17));
      let answer = start;
      for (const v of values) {
        answer = (answer % 2 === 0 ? answer / 2 + v : 3 * answer + v) % 101;
      }
      return {
        request: {
          protocol,
          stream: false,
          maxTokens: 256,
          temperature: 0,
          thinkingEffort: effort,
          timeoutMs: 45_000,
          messages: [
            {
              role: "user",
              content: `Start x at ${start}. Process [${values.join(", ")}] in order. For each v, if x is even replace x with x/2 + v, otherwise with 3*x + v. After EACH step reduce x modulo 101. Return only ANSWER: <final integer>.`,
            },
          ],
        },
        evaluate: (res) => {
          const match = res.text.trim().match(/(?:^|\n)\s*ANSWER:\s*(\d+)\s*$/i);
          const passed = res.outcome === "ok" && !!match && Number(match[1]) === answer;
          const actual = getForcedThinkingEffort() ?? effort;
          const signal = (res.usage?.reasoningTokens ?? 0) > 0 || res.reasoningBlock === true;
          const rejection = (res.httpCode === 400 || res.httpCode === 422) &&
            /thinking|reasoning|effort|思考|推理/i.test(res.bodyHead ?? "") &&
            /unsupported|not supported|does not support|unknown (field|parameter)|不支持/i.test(res.bodyHead ?? "");
          return {
            passed,
            checks: {
              thinkingEffort: actual,
              reasoningTokens: res.usage?.reasoningTokens ?? null,
              reasoningBlock: res.reasoningBlock === true,
              effortRejected: rejection,
              answerCorrect: passed,
            },
            summary: res.outcome !== "ok" ? `思考档位 ${actual} 请求失败`
              : `思考档位 ${actual} · ${passed ? "答对" : "未答对"} · ${signal ? "有推理证据" : "证据不足"}`,
          };
        },
      };
    }
  }
}
