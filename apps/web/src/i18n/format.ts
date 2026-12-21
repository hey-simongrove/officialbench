import {
  MIN_UPTIME_SAMPLES,
  type CapabilityKey,
  type CapabilityStatus,
  type ChannelType,
  type Metric,
  type OfficialDatum,
  type OfficialModelMetricKey,
  type OfficialVendorData,
  type Outcome,
  type Observation,
  type Scenario,
  type VendorStatus,
  type VendorWindowCoverage,
} from "@ob/contracts/public";
import { getLatestStreamPoint } from "@ob/contracts/format-metric";
import { LOCALE_META, fmt, type Dictionary, type Locale } from "./index";
import {
  containsTestWording,
  formatPublicStationName,
} from "@/components/home/home-snapshot-helpers";

export function formatMetricStatusL(
  metric: Metric | null | undefined,
  dict: Dictionary
): string {
  if (!metric) return dict.common.unmeasured;
  if (metric.status === "insufficient_samples") {
    return fmt(dict.common.collectingProgress, {
      count: metric.sampleCount,
      min: MIN_UPTIME_SAMPLES,
    });
  }
  return dict.status.metric[metric.status] ?? dict.common.unmeasured;
}

export function formatFidelityDetailL(obs: Observation, dict: Dictionary): string | undefined {
  const metric = obs.fidelityScore;
  if (!metric?.sampleCount) return undefined;
  if (metric.macroPassRatePct == null) return `n=${metric.sampleCount}`;
  return fmt(dict.scatter.fidelityTitle, {
    rate: metric.macroPassRatePct,
    count: metric.sampleCount,
  });
}

/** Failed scheduled requests must not look like an untested mapping. */
export function formatMissingProbeL(
  obs: Observation,
  field: "ttft" | "fidelity" | "tps",
  dict: Dictionary
): string {
  if (field === "tps" && getLatestStreamPoint(obs)?.timingInsufficient) {
    return dict.common.insufficientStreamTiming;
  }
  const metric = field === "ttft" ? obs.relay.ttftP50Ms
    : field === "tps" ? getLatestStreamPoint(obs)?.tps : obs.fidelityScore;
  if (metric?.status !== "unmeasured") return formatMetricStatusL(metric, dict);

  const scenarios = field === "fidelity"
    ? ["code", "reasoning", "instructions", "structured", "tools", "thinking"]
    : [field === "ttft" ? "heartbeat" : "stream"];
  const start = Date.parse(metric.windowStart);
  const end = Date.parse(metric.windowEnd);
  const trace = obs.recentTraces.find((t) => {
    if (t.source !== "scheduled" || !scenarios.includes(t.scenario)) return false;
    const at = Date.parse(t.at);
    return at >= start && at <= end;
  });
  if (trace && trace.outcome !== "ok") {
    return trace.httpCode && trace.httpCode >= 400
      ? `HTTP ${trace.httpCode}`
      : formatOutcomeL(trace.outcome, dict);
  }
  return trace || metric.sent > 0 ? dict.common.noValidSample : dict.common.unmeasured;
}

export function formatCapabilityStatusL(
  status: CapabilityStatus,
  dict: Dictionary
): string {
  return dict.status.capability[status] ?? dict.common.unmeasured;
}

export function formatCapabilityShortL(
  status: CapabilityStatus,
  dict: Dictionary
): string {
  return dict.status.capabilityShort[status] ?? dict.common.unmeasured;
}

export function formatVendorStatusL(
  status: VendorStatus,
  dict: Dictionary
): string {
  return dict.status.vendor[status] ?? dict.status.vendor.unknown;
}

export function formatChannelLabelL(
  station: { channelLabel: string | null; channelType: ChannelType },
  locale: Locale,
  dict: Dictionary
): string {
  // Custom Chinese channel labels from DB are preserved on zh-cn; other locales use canonical translated labels.
  if (locale === "zh-cn") {
    const raw = station.channelLabel?.trim();
    if (raw && !containsTestWording(raw)) return raw;
  }
  return dict.status.channel[station.channelType] ?? dict.status.channel.fallback;
}

export function formatStationSummaryL(
  station: {
    name: string;
    slug: string;
    summary: string | null;
    channelType: ChannelType;
  },
  locale: Locale,
  dict: Dictionary
): string {
  if (locale === "zh-cn") {
    const raw = station.summary?.trim();
    if (raw && !containsTestWording(raw) && !raw.includes("打通探测")) {
      return raw;
    }
  }
  return fmt(dict.common.defaultStationSummary, {
    name: formatPublicStationName(station),
  });
}

export function formatScenarioL(scenario: Scenario, dict: Dictionary): string {
  return dict.status.scenario[scenario] ?? scenario;
}

export function formatOutcomeL(outcome: Outcome, dict: Dictionary): string {
  return dict.status.outcome[outcome] ?? outcome;
}

export function formatCapabilityNameL(
  key: CapabilityKey,
  dict: Dictionary
): string {
  return dict.status.capabilityNames[key] ?? key;
}

export function formatCapabilityHeaderL(
  key: CapabilityKey,
  dict: Dictionary
): string {
  return dict.status.capabilityHeaders[key] ?? key;
}

export function formatOfficialMetricLabelL(
  key: OfficialModelMetricKey,
  dict: Dictionary
): string {
  return dict.status.officialMetrics[key] ?? key;
}

export function formatModalityL(mod: string, dict: Dictionary): string {
  return (dict.status.modalities as Record<string, string>)[mod] ?? mod;
}

export function formatBenchmarkMetaL(
  key: string,
  dict: Dictionary
): { label: string; shortLabel: string; description: string } {
  const map = dict.status.benchmarks as unknown as Record<
    string,
    { label: string; shortLabel: string; description: string } | string
  >;
  const entry = map[key];
  if (entry && typeof entry === "object") return entry;
  return {
    label: key.replace(/_index$/, "").replace(/_/g, " "),
    shortLabel: key,
    description: dict.status.benchmarks.fallbackDescription,
  };
}

export function formatParameterLabelL(param: string, dict: Dictionary): string {
  return (dict.status.parameters as Record<string, string>)[param] ?? param;
}

export function formatDesignArenaCategoryL(
  cat: string,
  dict: Dictionary
): string {
  return (dict.status.designArena as Record<string, string>)[cat] ?? cat;
}

export function formatReleaseDateL(
  iso: string | null | undefined,
  locale: Locale
): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(LOCALE_META[locale].htmlLang, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatDurationSecondsL(
  sec: number | null,
  dict: Dictionary
): string {
  if (sec === null || !Number.isFinite(sec)) return dict.common.ongoing;
  if (sec < 60) return fmt(dict.common.durationSeconds, { n: Math.round(sec) });
  const mins = Math.round(sec / 60);
  if (mins < 60) return fmt(dict.common.durationMinutes, { n: mins });
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0
    ? fmt(dict.common.durationHoursMins, { h: hours, m: rem })
    : fmt(dict.common.durationHours, { h: hours });
}

export function formatVendorUptimeL(
  datum: OfficialDatum | undefined,
  cov: VendorWindowCoverage | undefined,
  dict: Dictionary
): string | null {
  if (!datum) return null;
  const pct = `${datum.value.toFixed(datum.value === 100 ? 1 : 2)}%`;
  if (cov && cov.coverageDays < cov.expectedDays) {
    return `${pct} ${fmt(dict.common.daysCoverage, {
      days: cov.coverageDays,
      expected: cov.expectedDays,
    })}`;
  }
  return pct;
}

export function formatIncidentCountTextL(
  vendorData: OfficialVendorData | null | undefined,
  dict: Dictionary
): string | null {
  if (!vendorData) return null;
  const countDatum = vendorData.metrics.incidents30dCount;
  if (!countDatum) return null;
  const n = Math.round(countDatum.value);
  if (!vendorData.incidents30dComplete) {
    return fmt(dict.common.incidentsTruncated, { n });
  }
  return fmt(dict.common.incidentsCount, { n });
}

export function formatPriceLineL(
  p: {
    currency: string;
    unit: "per1mTokens" | "perRequest";
    inputAmount: string | null;
    outputAmount: string | null;
    requestAmount: string | null;
  },
  dict: Dictionary
): string {
  if (p.unit === "perRequest") {
    return `${p.currency} ${p.requestAmount ?? "—"}${dict.common.perRequestUnit}`;
  }
  const parts: string[] = [];
  if (p.inputAmount !== null) {
    parts.push(`${dict.common.priceInPrefix} ${p.currency} ${p.inputAmount}`);
  }
  if (p.outputAmount !== null) {
    parts.push(`${dict.common.priceOutPrefix} ${p.currency} ${p.outputAmount}`);
  }
  return `${parts.join(" / ")} /1M tok`;
}
