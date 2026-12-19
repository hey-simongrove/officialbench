import type { Leg, ProtocolKey } from "@ob/contracts/public";
import type {
  LeaseResponse,
  ReportResultRequest,
  RunnerTarget,
} from "@ob/contracts/runner";
import { invokeUpstream, type ToolCallResult } from "./adapters";
import { buildScenarioCase } from "./cases";

export interface ControlPlaneClient {
  lease(): Promise<LeaseResponse | null>;
  start(taskId: string, leaseEpoch: number, step: number, legs: Leg[]): Promise<boolean>;
  renew(taskId: string, leaseEpoch: number): Promise<void>;
  report(taskId: string, body: ReportResultRequest): Promise<void>;
  skip(
    taskId: string,
    leaseEpoch: number,
    step: number,
    leg: Leg,
    reason: string
  ): Promise<void>;
}

export function createHttpControlClient(
  baseUrl: string,
  token: string,
  runnerId: string
): ControlPlaneClient {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const headers = {
    authorization: `Bearer ${token}`,
    "x-runner-id": runnerId,
    "content-type": "application/json",
  };

  return {
    async lease() {
      const res = await fetch(`${cleanBase}/api/runner/lease`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers,
        body: "{}",
      });
      if (res.status === 204) return null;
      if (!res.ok) throw new Error(`lease failed: HTTP ${res.status}`);
      return (await res.json()) as LeaseResponse;
    },
    async start(taskId, leaseEpoch, step, legs) {
      const res = await fetch(`${cleanBase}/api/runner/tasks/${taskId}/start`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers,
        body: JSON.stringify({ leaseEpoch, step, legs }),
      });
      if (res.status === 409) return false;
      if (!res.ok) throw new Error(`start failed: HTTP ${res.status}`);
      return true;
    },
    async renew(taskId, leaseEpoch) {
      const res = await fetch(`${cleanBase}/api/runner/tasks/${taskId}/renew`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers,
        body: JSON.stringify({ leaseEpoch }),
      });
      if (!res.ok && res.status !== 409) {
        throw new Error(`renew failed: HTTP ${res.status}`);
      }
    },
    async report(taskId, body) {
      const res = await fetch(`${cleanBase}/api/runner/tasks/${taskId}/result`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers,
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`result failed: HTTP ${res.status}`);
    },
    async skip(taskId, leaseEpoch, step, leg, reason) {
      const res = await fetch(`${cleanBase}/api/runner/tasks/${taskId}/skip`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers,
        body: JSON.stringify({ leaseEpoch, step, leg, reason }),
      });
      if (!res.ok) throw new Error(`skip failed: HTTP ${res.status}`);
    },
  };
}

const DEFAULT_HEARTBEAT_RECHECK_DELAY_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Executes a relay-only leased task step by step.
 */
export async function executeLeasedTask(
  client: ControlPlaneClient,
  lease: LeaseResponse
): Promise<void> {
  const renewInterval = setInterval(() => {
    client.renew(lease.taskId, lease.leaseEpoch).catch(() => console.error("[runner] renew failed", lease.taskId));
  }, 30_000);

  const stepPassed = new Map<number, boolean>();
  let coldReadTokens: number | null = null;
  let prevToolCalls: ToolCallResult[] | undefined;

  try {
    for (const stepDef of lease.steps) {
      if (stepDef.dependsOn !== undefined) {
        if (stepPassed.get(stepDef.dependsOn) !== true) {
          await client.skip(
            lease.taskId,
            lease.leaseEpoch,
            stepDef.step,
            "relay",
            `前置步骤 ${stepDef.dependsOn} 未通过`
          );
          continue;
        }
      }

      if (lease.scenario === "cache" && stepDef.step === 2) {
        const delayMs = Number(process.env.CACHE_WARM_DELAY_MS ?? "3000");
        if (delayMs > 0) await sleep(delayMs);
      }

      const started = await client.start(
        lease.taskId,
        lease.leaseEpoch,
        stepDef.step,
        ["relay"]
      );
      if (!started) {
        return;
      }

      const target: RunnerTarget = lease.targets.relay;
      const secret = target.apiKey;
      if (!secret) {
        await client.report(lease.taskId, {
          leaseEpoch: lease.leaseEpoch,
          step: stepDef.step,
          leg: "relay",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          outcome: "invalid_probe",
          httpCode: null,
          timings: {
            ttftMs: null,
            streamMs: null,
            visibleTokensAfterFirst: null,
            itlJitterMs: null,
          },
          usage: null,
          checks: {},
          evidence: { summary: "租约缺少可用内存态凭证" },
        });
        stepPassed.set(stepDef.step, false);
        continue;
      }

      const availableProtocols = Object.keys(target.routes) as ProtocolKey[];
      const builtCase = buildScenarioCase({
        scenario: lease.scenario,
        step: stepDef.step,
        variant: stepDef.variant,
        caseSeed: lease.caseSeed,
        protocol: target.protocol,
        availableProtocols,
        legIsolationSalt: `${lease.taskId.slice(0, 8)}-relay`,
        prevToolCalls,
        coldReadTokens,
      });

      let upstreamRes = await invokeUpstream(target, secret, builtCase.request);
      let evalRes = builtCase.evaluate(upstreamRes);
      let finalOutcome = evalRes.overrideOutcome ?? upstreamRes.outcome;
      let rechecked = false;

      if (
        lease.scenario === "heartbeat" &&
        finalOutcome !== "ok" &&
        finalOutcome !== "invalid_probe"
      ) {
        const retryDelayMs = Number(
          process.env.HEARTBEAT_RECHECK_DELAY_MS ??
            String(DEFAULT_HEARTBEAT_RECHECK_DELAY_MS)
        );
        if (retryDelayMs > 0) await sleep(retryDelayMs);
        rechecked = true;
        upstreamRes = await invokeUpstream(target, secret, builtCase.request);
        evalRes = builtCase.evaluate(upstreamRes);
        finalOutcome = evalRes.overrideOutcome ?? upstreamRes.outcome;
      }

      if (lease.scenario === "cache" && stepDef.step === 1) {
        coldReadTokens = upstreamRes.usage?.cachedReadTokens ?? null;
      }
      if (lease.scenario === "tools" && stepDef.step === 1) {
        prevToolCalls = upstreamRes.toolCalls;
      }

      stepPassed.set(stepDef.step, finalOutcome === "ok" && evalRes.passed);

      const summary = rechecked
        ? `${evalRes.summary}（10s 复检${finalOutcome === "ok" ? "通过" : "仍失败"}）`
        : evalRes.summary;

      await client.report(lease.taskId, {
        leaseEpoch: lease.leaseEpoch,
        step: stepDef.step,
        leg: "relay",
        startedAt: upstreamRes.startedAt,
        finishedAt: upstreamRes.finishedAt,
        outcome: finalOutcome,
        httpCode: upstreamRes.httpCode,
        timings: upstreamRes.timings,
        usage: upstreamRes.usage,
        checks: rechecked
          ? { ...evalRes.checks, rechecked: true }
          : evalRes.checks,
        evidence: {
          summary,
          protocol: builtCase.request.protocol,
          eventCount: upstreamRes.eventCount,
          chargeVerified: false,
          ...(upstreamRes.httpStatus !== undefined
            ? { httpStatus: upstreamRes.httpStatus }
            : {}),
          ...(upstreamRes.bodyHead !== undefined
            ? { bodyHead: upstreamRes.bodyHead }
            : {}),
        },
      });
    }
  } finally {
    clearInterval(renewInterval);
  }
}
