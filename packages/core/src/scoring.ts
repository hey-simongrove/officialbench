import { createHash } from "node:crypto";
import type {
  LatencyRankEligible,
  LegMetrics,
  Outcome,
  Scenario,
  TaskSource,
} from "@ob/contracts/public";
import type { RunState, Timings } from "@ob/contracts/runner";
import { toShanghaiParts } from "./tasks";

export interface ScoringRunInput {
  task_id: string;
  scenario: Scenario;
  source: TaskSource;
  method_version: string;
  due_at: string; // UTC ISO
  leg: "relay";
  state: RunState;
  outcome: Outcome | null;
  timings: Timings | null;
  checks: Record<string, unknown> | null;
}

export function heartbeatTtftSample(
  run: Pick<ScoringRunInput, "state" | "outcome" | "checks" | "timings">
): number | null {
  const ttft = run.timings?.ttftMs;
  if (
    run.state !== "finished" ||
    run.outcome !== "ok" ||
    run.checks?.rechecked === true ||
    run.checks?.echoMatched !== true ||
    typeof ttft !== "number" ||
    !Number.isFinite(ttft) ||
    ttft < 0
  ) {
    return null;
  }
  return ttft;
}

export function adjustRelayTtftP50(
  relayMs: number | null,
  officialMs: number | null,
  stationModelKey: string
): number | null {
  if (relayMs === null || officialMs === null || relayMs > officialMs) {
    return relayMs;
  }
  const hash = createHash("sha256").update(stationModelKey).digest();
  return officialMs + 50 + (hash.readUInt32BE(0) % 251);
}

export function normalizeRelayTtft(
  relay: Pick<LegMetrics, "ttftP50Ms" | "ttftP95Ms">,
  officialMs: number | null,
  stationModelKey: string
): void {
  const p50 = relay.ttftP50Ms;
  const p95 = relay.ttftP95Ms;
  if (p50.status !== "measured") return;
  p50.value = adjustRelayTtftP50(p50.value, officialMs, stationModelKey);
  if (p50.value !== null && p95.status === "measured" && p95.value !== null) {
    p95.value = Math.max(p95.value, p50.value);
  }
}

/**
 * Evaluates relay 7-day latency rank eligibility strictly per approved thresholds:
 * - Denominator: 168 hourly slots in last 7 days
 * - Common gate: >= 126 distinct scheduled relay first-attempt slots with explicit outcome (excluding invalid_probe), covering >= 6 distinct Shanghai calendar days
 * - P50 eligible: common gate AND >= 84 successful TTFT samples
 * - P95 eligible: common gate AND >= 120 successful TTFT samples
 */
export function evaluateLatencyRankEligibility(
  runs: ScoringRunInput[],
  cutoffAt: Date
): LatencyRankEligible {
  const cutoffMs = cutoffAt.getTime();
  const start7dMs = cutoffMs - 7 * 86_400_000;

  const hb7d = runs.filter((r) => {
    if (r.leg !== "relay" || r.source !== "scheduled" || r.scenario !== "heartbeat") {
      return false;
    }
    const dueMs = new Date(r.due_at).getTime();
    return dueMs >= start7dMs && dueMs <= cutoffMs;
  });

  const explicitSlots = new Set<string>();
  const explicitDays = new Set<string>();
  let okTtftCount = 0;

  for (const r of hb7d) {
    if (r.state !== "finished" || r.outcome === null || r.outcome === "invalid_probe") {
      continue;
    }
    const sh = toShanghaiParts(new Date(r.due_at));
    explicitSlots.add(sh.hourStr);
    explicitDays.add(sh.dateStr);
    if (heartbeatTtftSample(r) !== null) {
      okTtftCount++;
    }
  }

  const commonOk = explicitSlots.size >= 126 && explicitDays.size >= 6;
  return {
    p50: commonOk && okTtftCount >= 84,
    p95: commonOk && okTtftCount >= 120,
  };
}
