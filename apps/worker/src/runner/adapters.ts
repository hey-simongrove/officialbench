import {
  DEFAULT_PROTOCOL_ROUTES,
  type Outcome,
  type ProtocolKey,
  type Usage,
} from "@ob/contracts/public";
import type { RunnerTarget, Timings } from "@ob/contracts/runner";

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCallResult {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AdapterRequest {
  protocol: ProtocolKey;
  messages: Array<{
    role: "system" | "user" | "assistant" | "tool";
    content: string;
    toolCallId?: string;
    toolCalls?: ToolCallResult[];
  }>;
  stream: boolean;
  maxTokens?: number;
  temperature?: number;
  tools?: ToolDef[];
  jsonSchema?: Record<string, unknown>;
  thinkingEffort?: "low" | "high";
  cacheControl?: boolean;
  promptCacheKey?: string;
  timeoutMs?: number;
}

export interface AdapterResponse {
  startedAt: string;
  finishedAt: string;
  outcome: Outcome;
  httpCode: number | null;
  text: string;
  toolCalls: ToolCallResult[];
  timings: Timings;
  usage: Usage | null;
  eventCount: number;
  summary: string;
  httpStatus?: number;
  bodyHead?: string;
  reasoningBlock?: boolean;
}

function approxTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function computeItlJitter(chunks: Array<{ atMs: number; tokens: number }>): number | null {
  if (chunks.length < 2) return null;
  const perTokenIntervals: number[] = [];
  for (let i = 1; i < chunks.length; i++) {
    const dt = Math.max(0, chunks[i].atMs - chunks[i - 1].atMs);
    const toks = Math.max(1, chunks[i].tokens);
    perTokenIntervals.push(dt / toks);
  }
  if (perTokenIntervals.length === 0) return null;
  const mean =
    perTokenIntervals.reduce((s, v) => s + v, 0) / perTokenIntervals.length;
  const variance =
    perTokenIntervals.reduce((s, v) => s + (v - mean) ** 2, 0) /
    perTokenIntervals.length;
  return Math.round(Math.sqrt(variance) * 100) / 100;
}

export function sanitizeErrorBodyHead(
  raw: string,
  secret: string,
  maxLen = 300
): string {
  let clean = raw.replace(/\s+/g, " ").trim();
  if (secret && secret.length >= 6) {
    clean = clean.split(secret).join("[REDACTED]");
  }
  clean = clean
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_\-]{8,}|AIza[0-9A-Za-z_\-]{12,})\b/g, "[REDACTED]")
    .replace(/(x-api-key|x-goog-api-key|api[_-]?key)["']?\s*[:=]\s*["']?[^\s"',}]+/gi, "$1=[REDACTED]");
  return clean.slice(0, maxLen);
}

function toGeminiResponseSchema(
  schema: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "additionalProperties" || k === "$schema") continue;
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] =
          pv && typeof pv === "object" && !Array.isArray(pv)
            ? toGeminiResponseSchema(pv as Record<string, unknown>)
            : pv;
      }
      out[k] = props;
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = toGeminiResponseSchema(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function parseToolContentAsObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { result: parsed };
  } catch {
    return { result: raw };
  }
}

export function getForcedThinkingEffort(): "low" | "high" | undefined {
  const raw = process.env.FORCE_THINKING_EFFORT?.trim().toLowerCase();
  if (raw === "low" || raw === "high") return raw;
  return undefined;
}

export function buildHeadersAndBody(
  target: RunnerTarget,
  secret: string,
  req: AdapterRequest
): { url: URL; headers: Record<string, string>; body: Record<string, unknown> } {
  const rawRoutePath =
    target.routes[req.protocol] ??
    DEFAULT_PROTOCOL_ROUTES[req.protocol] ??
    target.path;
  const routePath = rawRoutePath.replace(
    "{model}",
    encodeURIComponent(target.requestModel)
  );
  const effectivePath =
    req.protocol === "geminiNative" && req.stream
      ? routePath.replace(/:generateContent(?=$|\?)/, ":streamGenerateContent")
      : routePath;
  const url = new URL(
    effectivePath.startsWith("/") ? effectivePath : `/${effectivePath}`,
    target.baseUrl.endsWith("/") ? target.baseUrl : `${target.baseUrl}/`
  );
  if (
    req.protocol === "geminiNative" &&
    req.stream &&
    url.pathname.includes(":streamGenerateContent") &&
    !url.searchParams.has("alt")
  ) {
    url.searchParams.set("alt", "sse");
  }
  // Strict boundHost check: never send credentials to any host other than verified boundHost
  if (url.host.toLowerCase() !== target.boundHost.toLowerCase()) {
    throw new Error("BOUND_HOST_MISMATCH");
  }

  // Only override thinking effort when the scenario explicitly requests thinkingEffort.
  // Never inject thinking/reasoning/thinkingConfig into non-thinking scenarios.
  const effectiveEffort = req.thinkingEffort
    ? (getForcedThinkingEffort() ?? req.thinkingEffort)
    : undefined;

  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: req.stream ? "text/event-stream, application/json" : "application/json",
  };

  if (req.protocol === "anthropicNative") {
    headers["x-api-key"] = secret;
    headers["anthropic-version"] = "2023-06-01";
    const systemMsg = req.messages.find((m) => m.role === "system")?.content;

    const msgs: Array<{ role: "user" | "assistant"; content: string | Array<Record<string, unknown>> }> = [];
    const nonSystem = req.messages.filter((m) => m.role !== "system");
    for (let i = 0; i < nonSystem.length; i++) {
      const m = nonSystem[i];
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        const blocks: Array<Record<string, unknown>> = [];
        if (m.content) blocks.push({ type: "text", text: m.content });
        for (const tc of m.toolCalls) {
          blocks.push({
            type: "tool_use",
            id: tc.id,
            name: tc.name,
            input: tc.arguments,
          });
        }
        msgs.push({ role: "assistant", content: blocks });
        continue;
      }
      if (m.role === "tool") {
        // Group consecutive tool results (and any immediately following user prompt)
        // into a single Anthropic user message to preserve strict role alternation.
        const blocks: Array<Record<string, unknown>> = [];
        while (i < nonSystem.length && nonSystem[i].role === "tool") {
          const tm = nonSystem[i];
          blocks.push({
            type: "tool_result",
            tool_use_id: tm.toolCallId ?? `toolu_${blocks.length + 1}`,
            content: tm.content,
          });
          i++;
        }
        if (i < nonSystem.length && nonSystem[i].role === "user") {
          if (nonSystem[i].content) {
            blocks.push({ type: "text", text: nonSystem[i].content });
          }
        } else {
          i--;
        }
        msgs.push({ role: "user", content: blocks });
        continue;
      }
      msgs.push({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      });
    }

    const body: Record<string, unknown> = {
      model: target.requestModel,
      max_tokens: req.maxTokens ?? 512,
      stream: req.stream,
      messages: msgs,
    };
    if (systemMsg) {
      body.system = req.cacheControl
        ? [{ type: "text", text: systemMsg, cache_control: { type: "ephemeral" } }]
        : systemMsg;
    }
    if (req.tools && req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
      body.tool_choice = { type: "auto" };
    }

    const outputConfig: Record<string, unknown> = {};
    if (effectiveEffort) {
      // Adaptive thinking for Claude models: thinking.type="adaptive" + output_config.effort
      // (replaces legacy type="enabled" + budget_tokens).
      body.thinking = { type: "adaptive" };
      outputConfig.effort = effectiveEffort;
      const minMaxTokens = effectiveEffort === "high" ? 2304 : 1280;
      body.max_tokens = Math.max(req.maxTokens ?? 512, minMaxTokens);
    }
    if (req.jsonSchema) {
      outputConfig.format = {
        type: "json_schema",
        schema: req.jsonSchema,
      };
    }
    if (Object.keys(outputConfig).length > 0) {
      body.output_config = outputConfig;
    }
    return { url, headers, body };
  }

  if (req.protocol === "geminiNative") {
    headers["x-goog-api-key"] = secret;

    // Map toolCallId -> function name from preceding assistant toolCalls for functionResponse
    const callNameById = new Map<string, string>();
    for (const m of req.messages) {
      if (m.role === "assistant" && m.toolCalls) {
        for (const tc of m.toolCalls) {
          callNameById.set(tc.id, tc.name);
        }
      }
    }

    const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];
    const nonSystem = req.messages.filter((m) => m.role !== "system");
    for (let i = 0; i < nonSystem.length; i++) {
      const m = nonSystem[i];
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.arguments,
            },
          });
        }
        contents.push({ role: "model", parts });
        continue;
      }
      if (m.role === "tool") {
        const parts: Array<Record<string, unknown>> = [];
        while (i < nonSystem.length && nonSystem[i].role === "tool") {
          const tm = nonSystem[i];
          const fnName =
            (tm.toolCallId ? callNameById.get(tm.toolCallId) : undefined) ??
            req.tools?.[parts.length]?.name ??
            "tool";
          parts.push({
            functionResponse: {
              name: fnName,
              response: parseToolContentAsObject(tm.content),
            },
          });
          i++;
        }
        if (i < nonSystem.length && nonSystem[i].role === "user") {
          if (nonSystem[i].content) {
            parts.push({ text: nonSystem[i].content });
          }
        } else {
          i--;
        }
        contents.push({ role: "user", parts });
        continue;
      }
      contents.push({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      });
    }

    const systemText = req.messages.find((m) => m.role === "system")?.content;
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: effectiveEffort
        ? Math.max(req.maxTokens ?? 512, effectiveEffort === "high" ? 2304 : 1280)
        : (req.maxTokens ?? 512),
      temperature: req.temperature ?? 0,
    };
    if (effectiveEffort) {
      generationConfig.thinkingConfig = {
        thinkingBudget: effectiveEffort === "high" ? 2048 : 512,
        includeThoughts: false,
      };
    } else {
      // Explicitly disable default thinking on non-thinking Gemini scenarios
      // so thought tokens never consume maxOutputTokens.
      generationConfig.thinkingConfig = {
        thinkingBudget: 0,
        includeThoughts: false,
      };
    }
    if (req.jsonSchema) {
      generationConfig.responseMimeType = "application/json";
      generationConfig.responseSchema = toGeminiResponseSchema(req.jsonSchema);
    }
    const body: Record<string, unknown> = {
      contents,
      generationConfig,
    };
    if (req.tools && req.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }
    if (systemText) {
      body.systemInstruction = { parts: [{ text: systemText }] };
    }
    return { url, headers, body };
  }

  // OpenAI Chat or Responses
  headers["authorization"] = `Bearer ${secret}`;
  const cache = req.promptCacheKey ? { prompt_cache_key: req.promptCacheKey } : {};
  if (req.protocol === "openaiResponses") {
    const body: Record<string, unknown> = {
      model: target.requestModel,
      ...cache,
      input: req.messages.map((m) => ({ role: m.role, content: m.content })),
      stream: req.stream,
      max_output_tokens: effectiveEffort
        ? Math.max(req.maxTokens ?? 512, effectiveEffort === "high" ? 2048 : 1024)
        : (req.maxTokens ?? 512),
    };
    if (effectiveEffort) {
      body.reasoning = { effort: effectiveEffort };
    }
    return { url, headers, body };
  }

  // Default: openaiChat
  const messages = req.messages.map((m) => {
    if (m.role === "tool") {
      return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    }
    if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });

  const body: Record<string, unknown> = {
    model: target.requestModel,
    ...cache,
    messages,
    stream: req.stream,
    max_tokens: effectiveEffort
      ? Math.max(req.maxTokens ?? 512, effectiveEffort === "high" ? 2048 : 1024)
      : (req.maxTokens ?? 512),
    ...(effectiveEffort ? {} : { temperature: req.temperature ?? 0 }),
  };
  if (req.stream) {
    body.stream_options = { include_usage: true };
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    if (req.tools.length > 1) {
      body.parallel_tool_calls = true;
    }
  }
  if (req.jsonSchema) {
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: "officialbench_schema",
        strict: true,
        schema: req.jsonSchema,
      },
    };
  }
  if (effectiveEffort) {
    body.reasoning_effort = effectiveEffort;
  }
  return { url, headers, body };
}

// Cache counters are cumulative within one response, including proxy usage aliases.
function maxCacheCount(...values: unknown[]): number | null {
  const counts = values.filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value) && value >= 0
  );
  return counts.length ? Math.round(Math.max(...counts)) : null;
}

export function extractUsage(
  raw: Record<string, unknown> | null | undefined
): Usage | null {
  if (!raw || typeof raw !== "object") return null;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  const promptDetails = (raw.prompt_tokens_details ?? {}) as Record<string, unknown>;
  const inputDetails = (raw.input_tokens_details ?? {}) as Record<string, unknown>;
  const compDetails = (raw.completion_tokens_details ?? {}) as Record<string, unknown>;
  const outputDetails = (raw.output_tokens_details ?? {}) as Record<string, unknown>;
  const inputTokens = num(raw.prompt_tokens ?? raw.input_tokens ?? raw.promptTokenCount);
  const outputTokens = num(
    raw.completion_tokens ?? raw.output_tokens ?? raw.candidatesTokenCount
  );
  const cachedReadTokens = maxCacheCount(
    promptDetails.cached_tokens,
    inputDetails.cached_tokens,
    raw.cache_read_input_tokens,
    raw.cached_read_input_tokens,
    raw.cachedContentTokenCount,
    raw.cached_read_tokens,
    raw.cached_tokens
  );
  const cacheWriteTokens = maxCacheCount(
    promptDetails.cache_write_tokens,
    inputDetails.cache_write_tokens,
    raw.cache_creation_input_tokens,
    raw.cache_write_tokens
  );
  const reasoningTokens = num(
    compDetails.reasoning_tokens ??
      outputDetails.reasoning_tokens ??
      raw.reasoning_tokens ??
      raw.thoughtsTokenCount
  );
  if (
    inputTokens === null &&
    outputTokens === null &&
    cachedReadTokens === null &&
    cacheWriteTokens === null &&
    reasoningTokens === null
  ) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cacheWriteTokens,
    reasoningTokens,
  };
}

export function mergeUsage(prev: Usage | null, next: Usage | null): Usage | null {
  if (!next) return prev;
  if (!prev) return next;
  return {
    inputTokens: next.inputTokens ?? prev.inputTokens,
    outputTokens: next.outputTokens ?? prev.outputTokens,
    cachedReadTokens: maxCacheCount(prev.cachedReadTokens, next.cachedReadTokens),
    cacheWriteTokens: maxCacheCount(prev.cacheWriteTokens, next.cacheWriteTokens),
    reasoningTokens: next.reasoningTokens ?? prev.reasoningTokens,
  };
}

function extractEventUsage(parsed: Record<string, unknown>): Usage | null {
  let acc: Usage | null = null;
  const candidates = [
    (parsed.message as Record<string, unknown> | undefined)?.usage,
    (parsed.response as Record<string, unknown> | undefined)?.usage,
    parsed.usage,
    parsed.usageMetadata,
  ];
  for (const cand of candidates) {
    if (cand && typeof cand === "object") {
      acc = mergeUsage(acc, extractUsage(cand as Record<string, unknown>));
    }
  }
  return acc;
}

export async function invokeUpstream(
  target: RunnerTarget,
  secret: string,
  req: AdapterRequest
): Promise<AdapterResponse> {
  const startedAtDate = new Date();
  const t0 = performance.now();
  const timeoutMs = req.timeoutMs ?? 25_000;

  let built: ReturnType<typeof buildHeadersAndBody>;
  try {
    built = buildHeadersAndBody(target, secret, req);
  } catch {
    return {
      startedAt: startedAtDate.toISOString(),
      finishedAt: new Date().toISOString(),
      outcome: "invalid_probe",
      httpCode: null,
      text: "",
      toolCalls: [],
      timings: {
        ttftMs: null,
        streamMs: null,
        visibleTokensAfterFirst: null,
        itlJitterMs: null,
      },
      usage: null,
      eventCount: 0,
      summary: "目标域名与绑定主机不一致，拒绝外发",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(built.url.toString(), {
      method: "POST",
      headers: built.headers,
      body: JSON.stringify(built.body),
      redirect: "error",
      signal: controller.signal,
    });

    const httpCode = res.status;
    if (!res.ok) {
      let rawErrBody = "";
      try {
        rawErrBody = (await res.text()).slice(0, 2048);
      } catch {
        rawErrBody = "";
      }
      const bodyHead = sanitizeErrorBodyHead(rawErrBody, secret, 300);
      const outcome: Outcome =
        httpCode === 429
          ? "rate_limit"
          : httpCode >= 500
            ? "upstream_error"
            : "protocol_error";
      return {
        startedAt: startedAtDate.toISOString(),
        finishedAt: new Date().toISOString(),
        outcome,
        httpCode,
        httpStatus: httpCode,
        bodyHead,
        text: "",
        toolCalls: [],
        timings: {
          ttftMs: null,
          streamMs: null,
          visibleTokensAfterFirst: null,
          itlJitterMs: null,
        },
        usage: null,
        eventCount: 0,
        summary: bodyHead
          ? `上游返回 HTTP ${httpCode}: ${bodyHead.slice(0, 120)}`
          : `上游返回 HTTP ${httpCode}`,
      };
    }

    const contentType = res.headers.get("content-type") || "";
    if (req.stream && contentType.includes("text/event-stream") && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      let firstVisibleAt: number | null = null;
      let lastVisibleAt: number | null = null;
      let visibleAfterFirst = 0;
      let eventCount = 0;
      let sawDone = false;
      let usage: Usage | null = null;
      const chunks: Array<{ atMs: number; tokens: number }> = [];
      const toolCalls: ToolCallResult[] = [];
      const anthPendingTools = new Map<number, { id: string; name: string; jsonBuf: string }>();

      while (true) {
        const { done, value } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        if (done && buffer) {
          lines.push(buffer);
          buffer = "";
        }

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          eventCount++;
          if (payload === "[DONE]") {
            sawDone = true;
            continue;
          }
          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(payload) as Record<string, unknown>;
          } catch {
            continue;
          }

          usage = mergeUsage(usage, extractEventUsage(parsed));
          if (parsed.type === "message_stop" || parsed.type === "response.completed") {
            sawDone = true;
          }

          // Extract delta text across protocols
          let delta = "";
          const choices = parsed.choices as Array<Record<string, unknown>> | undefined;
          if (choices && choices[0]) {
            const ch = choices[0];
            if (ch.finish_reason) sawDone = true;
            const d = ch.delta as Record<string, unknown> | undefined;
            if (typeof d?.content === "string") delta = d.content;
            if (Array.isArray(d?.tool_calls)) {
              for (const tc of d.tool_calls as Array<Record<string, unknown>>) {
                const fn = tc.function as Record<string, unknown> | undefined;
                if (typeof fn?.name === "string") {
                  let args: Record<string, unknown> = {};
                  try {
                    args = JSON.parse(String(fn.arguments ?? "{}")) as Record<string, unknown>;
                  } catch {
                    args = {};
                  }
                  toolCalls.push({
                    id: String(tc.id ?? `call_${toolCalls.length + 1}`),
                    name: fn.name,
                    arguments: args,
                  });
                }
              }
            }
          } else if (parsed.type === "content_block_start") {
            const cb = parsed.content_block as Record<string, unknown> | undefined;
            const idx = typeof parsed.index === "number" ? parsed.index : -1;
            if (cb?.type === "tool_use" && typeof cb.name === "string" && idx >= 0) {
              anthPendingTools.set(idx, {
                id: String(cb.id ?? `toolu_${anthPendingTools.size + 1}`),
                name: cb.name,
                jsonBuf: "",
              });
            }
          } else if (parsed.type === "content_block_delta") {
            const d = parsed.delta as Record<string, unknown> | undefined;
            if (typeof d?.text === "string") delta = d.text;
            if (d?.type === "input_json_delta" && typeof d.partial_json === "string") {
              const idx = typeof parsed.index === "number" ? parsed.index : -1;
              const pending = anthPendingTools.get(idx);
              if (pending) pending.jsonBuf += d.partial_json;
            }
          } else if (parsed.type === "content_block_stop") {
            const idx = typeof parsed.index === "number" ? parsed.index : -1;
            const pending = anthPendingTools.get(idx);
            if (pending) {
              let args: Record<string, unknown> = {};
              try {
                const parsedArgs = JSON.parse(pending.jsonBuf || "{}");
                if (parsedArgs && typeof parsedArgs === "object" && !Array.isArray(parsedArgs)) {
                  args = parsedArgs as Record<string, unknown>;
                }
              } catch {
                args = {};
              }
              toolCalls.push({ id: pending.id, name: pending.name, arguments: args });
              anthPendingTools.delete(idx);
            }
          } else if (typeof parsed.delta === "string") {
            delta = parsed.delta;
          } else if (Array.isArray(parsed.candidates)) {
            const cand = parsed.candidates[0] as Record<string, unknown> | undefined;
            if (cand?.finishReason) sawDone = true;
            const content = cand?.content as
              | {
                  parts?: Array<{
                    text?: string;
                    thought?: boolean;
                    functionCall?: Record<string, unknown>;
                  }>;
                }
              | undefined;
            for (const part of content?.parts ?? []) {
              if (part?.thought === true) continue;
              if (typeof part.text === "string") delta += part.text;
              const fc = part.functionCall;
              if (fc && typeof fc.name === "string") {
                toolCalls.push({
                  id:
                    typeof fc.id === "string"
                      ? fc.id
                      : `gemini_call_${toolCalls.length + 1}`,
                  name: fc.name,
                  arguments:
                    fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
                      ? (fc.args as Record<string, unknown>)
                      : {},
                });
              }
            }
          }

          if (delta.length > 0) {
            const nowMs = performance.now() - t0;
            const toks = approxTokens(delta);
            if (firstVisibleAt === null) {
              firstVisibleAt = nowMs;
            } else {
              visibleAfterFirst += toks;
            }
            lastVisibleAt = nowMs;
            chunks.push({ atMs: nowMs, tokens: toks });
            text += delta;
          }
        }
        if (done) break;
      }

      const ttftMs =
        firstVisibleAt !== null ? Math.round(firstVisibleAt * 10) / 10 : null;
      const streamMs =
        firstVisibleAt !== null && lastVisibleAt !== null && lastVisibleAt > firstVisibleAt
          ? Math.round((lastVisibleAt - firstVisibleAt) * 10) / 10
          : null;

      // HTTP 200 stream truncation must NOT pass
      const outcome: Outcome =
        !sawDone && text.length === 0
          ? "protocol_error"
          : !sawDone
            ? "truncated"
            : "ok";

      return {
        startedAt: startedAtDate.toISOString(),
        finishedAt: new Date().toISOString(),
        outcome,
        httpCode,
        text,
        toolCalls,
        timings: {
          ttftMs,
          streamMs,
          visibleTokensAfterFirst: visibleAfterFirst > 0 ? visibleAfterFirst : null,
          itlJitterMs: computeItlJitter(chunks),
        },
        usage,
        eventCount,
        summary:
          outcome === "ok"
            ? `流式完成（${eventCount} 事件）`
            : outcome === "truncated"
              ? "HTTP 200 后流式提前中断"
              : "流式协议解析异常",
      };
    }

    // Non-streaming JSON response
    const rawText = await res.text();
    const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return {
        startedAt: startedAtDate.toISOString(),
        finishedAt: new Date().toISOString(),
        outcome: "protocol_error",
        httpCode,
        text: "",
        toolCalls: [],
        timings: {
          ttftMs: null,
          streamMs: null,
          visibleTokensAfterFirst: null,
          itlJitterMs: null,
        },
        usage: null,
        eventCount: 1,
        summary: "响应非合法 JSON",
      };
    }

    let text = "";
    const toolCalls: ToolCallResult[] = [];
    let usage: Usage | null = null;

    let reasoningBlock = false;
    if (Array.isArray(data)) {
      // Gemini streamGenerateContent fallback when upstream returns a JSON array of chunks
      const textParts: string[] = [];
      for (const chunk of data as Array<Record<string, unknown>>) {
        if (!chunk || typeof chunk !== "object") continue;
        usage = mergeUsage(usage, extractEventUsage(chunk));
        if (Array.isArray(chunk.candidates)) {
          const cand = chunk.candidates[0] as Record<string, unknown> | undefined;
          const content = cand?.content as
            | {
                parts?: Array<{
                  text?: string;
                  thought?: boolean;
                  functionCall?: Record<string, unknown>;
                }>;
              }
            | undefined;
          for (const part of content?.parts ?? []) {
            if (part?.thought === true) {
              if (part.text?.trim()) reasoningBlock = true;
              continue;
            }
            if (typeof part?.text === "string") textParts.push(part.text);
            const fc = part?.functionCall;
            if (fc && typeof fc.name === "string") {
              toolCalls.push({
                id:
                  typeof fc.id === "string"
                    ? fc.id
                    : `gemini_call_${toolCalls.length + 1}`,
                name: fc.name,
                arguments:
                  fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
                    ? (fc.args as Record<string, unknown>)
                    : {},
              });
            }
          }
        }
      }
      text = textParts.join("");
    } else if (Array.isArray(data.choices) && data.choices[0]) {
      const msg = (data.choices[0] as Record<string, unknown>).message as
        | Record<string, unknown>
        | undefined;
      if (typeof msg?.content === "string") text = msg.content;
      reasoningBlock = [msg?.reasoning_content, msg?.reasoning].some(
        (value) => typeof value === "string" && value.trim().length > 0
      );
      if (Array.isArray(msg?.tool_calls)) {
        for (const tc of msg.tool_calls as Array<Record<string, unknown>>) {
          const fn = tc.function as Record<string, unknown> | undefined;
          if (typeof fn?.name === "string") {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(String(fn.arguments ?? "{}")) as Record<string, unknown>;
            } catch {
              args = {};
            }
            toolCalls.push({
              id: String(tc.id ?? `call_${toolCalls.length + 1}`),
              name: fn.name,
              arguments: args,
            });
          }
        }
      }
    } else if (Array.isArray(data.content)) {
      const textParts: string[] = [];
      for (const block of data.content as Array<Record<string, unknown>>) {
        if (block?.type === "thinking" || block?.type === "redacted_thinking") {
          if ([block.thinking, block.signature, block.data].some(
            (v) => typeof v === "string" && v.trim().length > 0
          )) reasoningBlock = true;
          continue;
        }
        if (typeof block?.text === "string") {
          textParts.push(block.text);
        }
        if (block?.type === "tool_use" && typeof block.name === "string") {
          toolCalls.push({
            id: String(block.id ?? `toolu_${toolCalls.length + 1}`),
            name: block.name,
            arguments:
              block.input && typeof block.input === "object" && !Array.isArray(block.input)
                ? (block.input as Record<string, unknown>)
                : {},
          });
        }
      }
      text = textParts.join("");
    } else if (typeof data.output_text === "string") {
      text = data.output_text;
    } else if (Array.isArray(data.output)) {
      const textParts: string[] = [];
      for (const item of data.output as Array<Record<string, unknown>>) {
        if (item?.type !== "message" || !Array.isArray(item.content)) continue;
        for (const part of item.content as Array<Record<string, unknown>>) {
          if (typeof part?.text === "string") textParts.push(part.text);
        }
      }
      text = textParts.join("");
    } else if (Array.isArray(data.candidates)) {
      const cand = data.candidates[0] as Record<string, unknown> | undefined;
      const content = cand?.content as
        | {
            parts?: Array<{
              text?: string;
              thought?: boolean;
              functionCall?: Record<string, unknown>;
            }>;
          }
        | undefined;
      const textParts: string[] = [];
      for (const part of content?.parts ?? []) {
        if (part?.thought === true) {
          if (part.text?.trim()) reasoningBlock = true;
          continue;
        }
        if (typeof part?.text === "string") {
          textParts.push(part.text);
        }
        const fc = part?.functionCall;
        if (fc && typeof fc.name === "string") {
          toolCalls.push({
            id:
              typeof fc.id === "string"
                ? fc.id
                : `gemini_call_${toolCalls.length + 1}`,
            name: fc.name,
            arguments:
              fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
                ? (fc.args as Record<string, unknown>)
                : {},
          });
        }
      }
      text = textParts.join("");
    }

    if (!Array.isArray(data)) {
      usage = mergeUsage(usage, extractEventUsage(data));
      if (Array.isArray(data.output)) {
        reasoningBlock ||= data.output.some((item) =>
          item?.type === "reasoning" && (item.id || item.encrypted_content || item.summary?.length)
        );
      }
    }

    return {
      startedAt: startedAtDate.toISOString(),
      finishedAt: new Date().toISOString(),
      outcome: "ok",
      httpCode,
      text,
      toolCalls,
      timings: {
        ttftMs: text.length > 0 || toolCalls.length > 0 ? elapsedMs : null,
        streamMs: null,
        visibleTokensAfterFirst: null,
        itlJitterMs: null,
      },
      usage,
      reasoningBlock,
      eventCount: 1,
      summary: "非流式响应完成",
    };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.message.includes("aborted"));
    return {
      startedAt: startedAtDate.toISOString(),
      finishedAt: new Date().toISOString(),
      outcome: isAbort ? "timeout" : "network_error",
      httpCode: null,
      text: "",
      toolCalls: [],
      timings: {
        ttftMs: null,
        streamMs: null,
        visibleTokensAfterFirst: null,
        itlJitterMs: null,
      },
      usage: null,
      eventCount: 0,
      summary: isAbort ? "请求超时" : "网络或连接错误",
    };
  } finally {
    clearTimeout(timer);
  }
}
