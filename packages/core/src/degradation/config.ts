export interface BenchGeckoAttribution {
  source: "BenchGecko";
  label: "Source: BenchGecko";
  url: "https://benchgecko.ai";
  license: "CC BY 4.0";
}

export const BENCHGECKO_ATTRIBUTION: BenchGeckoAttribution = {
  source: "BenchGecko",
  label: "Source: BenchGecko",
  url: "https://benchgecko.ai",
  license: "CC BY 4.0",
};

export interface DegradationConfig {
  benchGeckoBaseUrl: string;
  benchGeckoPollCron: string;
  statuspagePollCron: string;
  driftDropThreshold: number;
  driftDropPctThreshold: number;
}

export function getDegradationConfig(): DegradationConfig {
  const baseUrl = (
    process.env.BENCHGECKO_BASE_URL || "https://benchgecko.ai"
  ).replace(/\/+$/, "");
  const dropPts = Number(process.env.DRIFT_DROP_THRESHOLD ?? "5.0");
  const dropPct = Number(process.env.DRIFT_DROP_PCT_THRESHOLD ?? "10");

  return {
    benchGeckoBaseUrl: baseUrl,
    benchGeckoPollCron: (
      process.env.BENCHGECKO_POLL_CRON || "0 */6 * * *"
    ).trim(),
    statuspagePollCron: (
      process.env.STATUSPAGE_POLL_CRON || "*/30 * * * *"
    ).trim(),
    driftDropThreshold: Number.isFinite(dropPts) && dropPts > 0 ? dropPts : 5.0,
    driftDropPctThreshold:
      Number.isFinite(dropPct) && dropPct > 0 ? dropPct : 10,
  };
}

function matchCronField(field: string, value: number): boolean {
  if (field === "*") return true;
  for (const part of field.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("*/")) {
      const step = Number(trimmed.slice(2));
      if (Number.isInteger(step) && step > 0 && value % step === 0) return true;
    } else if (trimmed.includes("-")) {
      const [loStr, hiStr] = trimmed.split("-");
      const lo = Number(loStr);
      const hi = Number(hiStr);
      if (Number.isInteger(lo) && Number.isInteger(hi) && value >= lo && value <= hi) {
        return true;
      }
    } else {
      const exact = Number(trimmed);
      if (Number.isInteger(exact) && value === exact) return true;
    }
  }
  return false;
}

/**
 * Lightweight 5-field UTC cron matcher (`min hour dom month dow`) for 1-minute worker ticks.
 */
export function matchesUtcCron(expr: string, date: Date): boolean {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = parts;
  return (
    matchCronField(minF, date.getUTCMinutes()) &&
    matchCronField(hourF, date.getUTCHours()) &&
    matchCronField(domF, date.getUTCDate()) &&
    matchCronField(monF, date.getUTCMonth() + 1) &&
    matchCronField(dowF, date.getUTCDay())
  );
}
