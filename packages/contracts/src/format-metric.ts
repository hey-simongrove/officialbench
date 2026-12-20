import {
  METRIC_STATUS_LABELS,
  MIN_UPTIME_SAMPLES,
  type Capability,
  type DisplayCurrency,
  type Metric,
  type Observation,
  type OfficialDatum,
  type OfficialModelSummary,
  type OfficialVendorData,
  type Snapshot,
  type VendorWindowCoverage,
} from "./public";

export function formatMetricValue(
  metric: Metric | null | undefined,
  unit: "ms" | "%" | "tps"
): string {
  if (!metric) return "未测";
  if (metric.status === "insufficient_samples") {
    return `采集中 (${metric.sampleCount}/${MIN_UPTIME_SAMPLES})`;
  }
  if (metric.status !== "measured" || metric.value === null) {
    return METRIC_STATUS_LABELS[metric.status] ?? "未测";
  }
  const v = metric.value;
  switch (unit) {
    case "ms":
      return `${Math.round(v)} ms`;
    case "%":
      return `${v.toFixed(1)}%`;
    case "tps":
      return `${v.toFixed(1)} tok/s`;
  }
}

export function formatMetricCoverage(metric: Metric | null | undefined): string {
  if (!metric) return "n=0";
  return `n=${metric.sampleCount} · sent ${metric.sent}/${metric.planned}`;
}

export function findObservation(
  snapshot: Snapshot | null,
  stationSlug: string,
  modelId: string
): Observation | null {
  if (!snapshot) return null;
  return (
    snapshot.observations.find(
      (o) => o.stationSlug === stationSlug && o.modelId === modelId
    ) ?? null
  );
}

export function findOfficialModel(
  snapshot: Snapshot | null,
  modelId: string
): OfficialModelSummary | null {
  if (!snapshot) return null;
  return (
    (snapshot.officialModels ?? []).find((o) => o.modelId === modelId) ?? null
  );
}

export function getLatestStreamPoint(obs: Observation | null) {
  if (!obs || obs.relay.streamDaily.length === 0) return null;
  return obs.relay.streamDaily[obs.relay.streamDaily.length - 1];
}

export function formatTokensCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `${Math.round(tokens)}`;
}

export function getCurrencySymbol(currency: string | null | undefined): "¥" | "$" {
  return currency?.toUpperCase() === "USD" ? "$" : "¥";
}

export function formatCurrencyPer1M(
  value: number,
  currency: DisplayCurrency = "USD"
): string {
  const sym = getCurrencySymbol(currency);
  if (value === 0) return `${sym}0`;
  if (value < 0.1) return `${sym}${value.toFixed(3)}`;
  return `${sym}${Number(value.toFixed(2))}`;
}

export function formatUsdPer1M(value: number): string {
  return formatCurrencyPer1M(value, "USD");
}

export function formatOfficialPriceValue(datum: OfficialDatum): string {
  const currency: DisplayCurrency = datum.unit === "CNY/1M" ? "CNY" : "USD";
  return formatCurrencyPer1M(datum.value, currency);
}

export function formatOfficialDatumValue(datum: OfficialDatum): string {
  switch (datum.unit) {
    case "USD/1M":
      return `${formatCurrencyPer1M(datum.value, "USD")}/1M`;
    case "CNY/1M":
      return `${formatCurrencyPer1M(datum.value, "CNY")}/1M`;
    case "tokens":
      return formatTokensCount(datum.value);
    case "ms":
      return `${Math.round(datum.value)} ms`;
    case "tok/s":
      return `${datum.value.toFixed(1)} tok/s`;
    case "percent":
      return `${datum.value.toFixed(datum.value === 100 ? 1 : 2)}%`;
    case "count":
      return `${Math.round(datum.value)}`;
  }
}

export function formatVendorUptime(
  datum: OfficialDatum | undefined,
  cov: VendorWindowCoverage | undefined
): string | null {
  if (!datum) return null;
  const pct = `${datum.value.toFixed(datum.value === 100 ? 1 : 2)}%`;
  if (cov && cov.coverageDays < cov.expectedDays) {
    return `${pct} (${cov.coverageDays}/${cov.expectedDays}天)`;
  }
  return pct;
}

export function formatIncidentCountText(
  vendorData: OfficialVendorData | null | undefined
): string | null {
  if (!vendorData) return null;
  const countDatum = vendorData.metrics.incidents30dCount;
  if (!countDatum) return null;
  const n = Math.round(countDatum.value);
  if (!vendorData.incidents30dComplete) {
    return `≥${n} 次（受上游 50 条上限截断）`;
  }
  return `${n} 次`;
}

export function formatDurationSeconds(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "持续中";
  if (sec < 60) return `${Math.round(sec)} 秒`;
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours} 小时 ${rem} 分` : `${hours} 小时`;
}

// A partial result can have warm usage without a cold baseline.
export function hasConfirmedCacheHit(cap: Capability | null | undefined): boolean {
  return (cap?.confirmedCacheHits ?? 0) > 0;
}

export function aggregateStationCapability(
  observations: Pick<Observation, "modelId" | "capabilities">[],
  key: Capability["key"]
): {
  status: Capability["status"];
  checkedAt: string | null;
  note: string;
  items: Array<{ modelId: string; cap: Capability }>;
} {
  const items: Array<{ modelId: string; cap: Capability }> = [];
  for (const obs of observations) {
    for (const cap of obs.capabilities) {
      if (cap.key === key) {
        items.push({ modelId: obs.modelId, cap });
      }
    }
  }
  if (items.length === 0) {
    return { status: "unmeasured", checkedAt: null, note: "未测", items: [] };
  }
  const statuses = items.map((x) => x.cap.status);
  const latestChecked =
    items
      .map((x) => x.cap.checkedAt)
      .filter((x): x is string => Boolean(x))
      .sort()
      .pop() ?? null;

  if (key === "promptCaching") {
    const hits = items.filter(({ cap }) => hasConfirmedCacheHit(cap)).length;
    const misses = statuses.filter((s) => s === "miss").length;
    const measured = hits + misses;
    const activeStatuses = statuses.filter((s) => s !== "unmeasured");
    return {
      status: !measured
        ? "unmeasured"
        : !hits
          ? "miss"
          : activeStatuses.every((s) => s === "verified")
            ? "verified"
            : "partial",
      checkedAt: latestChecked,
      note: `${hits} 款模型观测到命中，${misses} 款未见命中，${items.length - measured} 款证据不足`,
      items,
    };
  }

  const measuredItems = items.filter(
    ({ cap }) => cap.status !== "unmeasured" && cap.status !== "inconclusive"
  );
  if (measuredItems.length === 0) {
    const pending = items.find(({ cap }) => cap.status === "inconclusive") ?? items[0];
    return {
      status: pending.cap.status,
      checkedAt: latestChecked,
      note: pending.cap.note,
      items,
    };
  }

  const measuredStatuses = measuredItems.map((x) => x.cap.status);
  if (measuredStatuses.every((s) => s === "verified")) {
    return {
      status: "verified",
      checkedAt: latestChecked,
      note: measuredItems[0].cap.note,
      items,
    };
  }
  if (measuredStatuses.every((s) => s === "unsupported")) {
    return {
      status: "unsupported",
      checkedAt: latestChecked,
      note: measuredItems[0].cap.note,
      items,
    };
  }
  const partialItem =
    measuredItems.find((x) => x.cap.status === "partial") ?? measuredItems[0];
  return {
    status: "partial",
    checkedAt: latestChecked,
    note: partialItem.cap.note,
    items,
  };
}

export function formatPriceLine(p: {
  currency: string;
  unit: "per1mTokens" | "perRequest";
  inputAmount: string | null;
  outputAmount: string | null;
  requestAmount: string | null;
}): string {
  if (p.unit === "perRequest") {
    return `${p.currency} ${p.requestAmount ?? "—"}/次`;
  }
  const parts: string[] = [];
  if (p.inputAmount !== null) parts.push(`入 ${p.currency} ${p.inputAmount}`);
  if (p.outputAmount !== null) parts.push(`出 ${p.currency} ${p.outputAmount}`);
  return `${parts.join(" / ")} /1M tok`;
}
