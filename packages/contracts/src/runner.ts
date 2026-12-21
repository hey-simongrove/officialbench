import type { Leg, Outcome, ProtocolKey, Scenario, TaskSource, Usage } from "./public";

// A relay may already read a shared system prefix on the cold request.
// Some gateways omit cached_tokens on a cold miss (0), so a warm read covering
// the bulk of our ~8K unique prefix still confirms a hit.
export function cacheReadResult(
  cold: number | null,
  warm: number | null,
  warmInputTokens?: number | null
) {
  if (warm === null) return "not_reported";
  if (warm === 0) return "zero";
  if (cold === null) {
    if (
      warm >= 6000 &&
      warmInputTokens != null &&
      warm >= warmInputTokens * 0.6
    ) {
      return "hit";
    }
    return "warm_only";
  }
  return warm > cold ? "hit" : "no_increase";
}

export interface RunnerStep {
  step: number;
  variant: string;
  dependsOn?: number;
}

export interface RunnerTarget {
  protocol: ProtocolKey;
  baseUrl: string;
  path: string;
  boundHost: string;
  secretRef: string;
  /** In-memory decrypted credential handed by control plane for an active lease; never persisted or logged. */
  apiKey?: string;
  requestModel: string;
  routes: Partial<Record<ProtocolKey, string>>;
}

export interface LeaseResponse {
  taskId: string;
  leaseEpoch: number;
  leaseUntil: string;
  scenario: Scenario;
  source: TaskSource;
  configVersion: number;
  methodVersion: string;
  caseSeed: string;
  region: string;
  steps: RunnerStep[];
  targets: {
    relay: RunnerTarget;
  };
}

export interface StartTaskRequest {
  leaseEpoch: number;
  step: number;
  legs: Leg[];
}

export interface RenewTaskRequest {
  leaseEpoch: number;
}

export interface Timings {
  ttftMs: number | null;
  streamMs: number | null;
  /** Visible body reads, not SSE event count. Absent on legacy runs. */
  visibleBatches?: number;
  visibleTokensAfterFirst: number | null;
  itlJitterMs: number | null;
}

export interface ReportResultRequest {
  leaseEpoch: number;
  step: number;
  leg: Leg;
  startedAt: string;
  finishedAt: string;
  outcome: Outcome;
  httpCode: number | null;
  timings: Timings;
  usage: Usage | null;
  checks: Record<string, boolean | number | string | null>;
  evidence: {
    summary: string;
    protocol?: string;
    eventCount?: number;
    chargeVerified?: boolean;
    httpStatus?: number;
    bodyHead?: string;
    [key: string]: unknown;
  };
}

export type RunState = "started" | "finished" | "unknown" | "skipped";
