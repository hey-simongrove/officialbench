"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, AlertCircle, CheckCircle2, Info } from "lucide-react";
import {
  OFFICIAL_DIRECT_SLUG,
  type OfficialDatum,
  type OfficialModelMetricKey,
  type Snapshot,
} from "@ob/contracts/public";
import {
  findOfficialModel,
  formatOfficialDatumValue,
} from "@ob/contracts/format-metric";
import { vendorStatusClass } from "@/components/official/official-overview-card";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import {
  formatDurationSecondsL,
  formatIncidentCountTextL,
  formatOfficialMetricLabelL,
  formatVendorStatusL,
  formatVendorUptimeL,
} from "@/i18n/format";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { Button } from "@ob/ui/button";
import { cn } from "@ob/contracts/utils";

const SOURCE_LABELS: Record<string, string> = {
  openrouter: "OpenRouter",
  litellm: "LiteLLM",
  llmstatus: "llmstatus.net",
};

const DISPLAY_METRIC_ORDER: OfficialModelMetricKey[] = [
  "inputUsdPer1M",
  "outputUsdPer1M",
  "cacheReadUsdPer1M",
  "cacheWriteUsdPer1M",
  "contextWindow",
  "maxOutputTokens",
  "uptime30mPct",
  "uptime1dPct",
  "ttftP50Ms",
  "ttftP75Ms",
  "ttftP90Ms",
  "ttftP95Ms",
  "ttftP99Ms",
  "tpsP50",
  "tpsP95",
  "channelInputUsdPer1M",
  "channelOutputUsdPer1M",
];

function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export function OfficialDetailClient({
  snapshot,
  initialModelId,
}: {
  snapshot: Snapshot;
  initialModelId?: string;
}) {
  const router = useRouter();
  const { dict, lp } = useI18n();
  const t = dict.officialDetail;
  const models = snapshot.models;

  const resolvedInitial = useMemo(() => {
    if (initialModelId && models.some((m) => m.id === initialModelId)) {
      return initialModelId;
    }
    return models[0]?.id ?? "";
  }, [initialModelId, models]);

  const [selectedModelId, setSelectedModelId] = useState(resolvedInitial);

  const activeModel =
    models.find((m) => m.id === selectedModelId) ?? models[0] ?? null;
  const official = activeModel
    ? findOfficialModel(snapshot, activeModel.id)
    : null;

  const metricEntries = useMemo(() => {
    if (!official) return [];
    const list: Array<{ key: OfficialModelMetricKey; datum: OfficialDatum }> =
      [];
    for (const key of DISPLAY_METRIC_ORDER) {
      const datum = official.metrics[key];
      if (datum) list.push({ key, datum });
    }
    return list;
  }, [official]);

  const selectModel = (modelId: string) => {
    setSelectedModelId(modelId);
    router.replace(
      lp(`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(modelId)}`),
      { scroll: false }
    );
  };

  const vendorData = official?.vendorData ?? null;
  const incidentSummary = formatIncidentCountTextL(vendorData, dict);

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
            {activeModel && (
              <Badge variant="baseline" className="font-mono text-xs">
                {activeModel.displayName}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {fmt(t.subtitle, {
              id: snapshot.snapshotId.slice(0, 8),
              asOf: snapshot.asOf.slice(0, 19),
            })}
          </p>
        </div>
        <div className="flex gap-2">
          {activeModel && (
            <Button asChild size="sm" variant="outline">
              <LocaleLink
                href={`/?model=${encodeURIComponent(activeModel.id)}#leaderboard`}
              >
                {t.viewRelaysBtn}
              </LocaleLink>
            </Button>
          )}
          <Button asChild size="sm" variant="outline">
            <LocaleLink href="/methodology">{t.methodologyBtn}</LocaleLink>
          </Button>
        </div>
      </div>

      {models.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">
          {dict.common.noModels}
        </Card>
      ) : (
        <>
          <div
            role="tablist"
            aria-label={t.selectModelAria}
            className="flex flex-wrap items-center gap-1.5"
          >
            {models.map((m) => {
              const active = m.id === activeModel?.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectModel(m.id)}
                  className={cn(
                    "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    active
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {m.displayName}
                </button>
              );
            })}
          </div>

          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div>
                <h2 className="text-base font-semibold">
                  {fmt(t.paramsTitle, {
                    model: activeModel?.displayName ?? "",
                  })}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t.paramsSubtitle}
                </p>
              </div>
              {official?.updatedAt && (
                <span className="font-mono text-xs text-muted-foreground">
                  {fmt(t.lastCollected, {
                    time: official.updatedAt.slice(0, 19),
                  })}
                </span>
              )}
            </div>

            {metricEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
                {t.noParams}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {metricEntries.map(({ key, datum }) => (
                  <div
                    key={key}
                    className="rounded-lg border border-border/70 bg-secondary/20 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {formatOfficialMetricLabelL(key, dict)}
                      </span>
                    </div>
                    <div className="font-mono text-lg font-semibold tabular-nums text-foreground">
                      {formatOfficialDatumValue(datum)}
                    </div>
                    <div className="text-[11px] text-muted-foreground space-y-0.5">
                      <div>
                        {fmt(t.sourcePrefix, {
                          source: SOURCE_LABELS[datum.sourceId] ?? datum.sourceId,
                        })}
                        {datum.windowLabel
                          ? fmt(t.windowPrefix, { window: datum.windowLabel })
                          : ""}
                        {datum.upstreamProvider
                          ? fmt(t.channelPrefix, {
                              provider: datum.upstreamProvider,
                            })
                          : ""}
                      </div>
                      <div className="font-mono text-[10px]">
                        {fmt(t.collectedAt, {
                          time: datum.collectedAt.slice(0, 19),
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div>
                <h2 className="text-base font-semibold">
                  {t.vendorSectionTitle}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t.vendorSectionSubtitle}
                </p>
              </div>
              {vendorData?.vendorStatus && (
                <span
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium",
                    vendorStatusClass(vendorData.vendorStatus)
                  )}
                >
                  {formatVendorStatusL(vendorData.vendorStatus, dict)}
                </span>
              )}
            </div>

            {!vendorData ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center text-xs text-muted-foreground">
                {t.noVendorData}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
                  {(["7d", "30d", "90d"] as const).map((win) => {
                    const metricKey =
                      win === "7d"
                        ? "uptime7dPct"
                        : win === "30d"
                          ? "uptime30dPct"
                          : "uptime90dPct";
                    const datum = vendorData.metrics[metricKey];
                    const cov = vendorData.dailyCoverage?.[win];
                    const formatted = formatVendorUptimeL(datum, cov, dict);
                    if (!formatted) return null;
                    const days = win === "7d" ? 7 : win === "30d" ? 30 : 90;
                    return (
                      <div
                        key={win}
                        className="rounded-lg border border-border/70 bg-secondary/20 p-3 space-y-1"
                      >
                        <div className="text-muted-foreground">
                          {fmt(t.uptimeDaysLabel, { days })}
                        </div>
                        <div className="font-mono text-lg font-semibold text-foreground">
                          {formatted}
                        </div>
                        {cov && (
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {cov.windowStart.slice(0, 10)} ~{" "}
                            {cov.windowEnd.slice(0, 10)} · {cov.checks} checks
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {incidentSummary && (
                    <div className="rounded-lg border border-border/70 bg-secondary/20 p-3 space-y-1">
                      <div className="text-muted-foreground">
                        {t.incidents30dLabel}
                      </div>
                      <div className="font-mono text-lg font-semibold text-foreground">
                        {incidentSummary}
                      </div>
                      {vendorData.incidentCoverage && (
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {fmt(t.asOfDate, {
                            date: vendorData.incidentCoverage.windowEnd.slice(
                              0,
                              10
                            ),
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!vendorData.incidents30dComplete && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    <Info className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{t.truncationNotice}</span>
                  </div>
                )}

                {(() => {
                  const winStart = vendorData.incidentCoverage?.windowStart;
                  const recent30d = (vendorData.incidents ?? []).filter(
                    (inc) => !winStart || inc.startedAt >= winStart
                  );
                  return (
                    <div className="space-y-2">
                      <h3 className="text-xs font-medium text-muted-foreground">
                        {fmt(t.incidentsListTitle, { count: recent30d.length })}
                      </h3>
                      {recent30d.length === 0 ? (
                        <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/15 px-3 py-3 text-xs text-muted-foreground">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          <span>{t.noIncidents}</span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {recent30d.map((inc) => (
                            <div
                              key={inc.id}
                              className="rounded-lg border border-border/70 px-3.5 py-2.5 text-xs flex flex-wrap items-start justify-between gap-2"
                            >
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded border px-1.5 py-0 text-[11px] font-medium",
                                      inc.status === "outage"
                                        ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                    )}
                                  >
                                    <AlertCircle className="h-3 w-3" />
                                    {inc.status === "outage"
                                      ? dict.modelDetail.incidentOutage
                                      : dict.modelDetail.incidentDegraded}
                                  </span>
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    {inc.startedAt.slice(0, 19)}Z
                                    {inc.endedAt
                                      ? ` → ${inc.endedAt.slice(0, 19)}Z`
                                      : t.ongoingArrow}
                                  </span>
                                  <span className="font-mono text-[11px] text-foreground">
                                    {fmt(t.durationPrefix, {
                                      duration: formatDurationSecondsL(
                                        inc.durationSeconds,
                                        dict
                                      ),
                                    })}
                                  </span>
                                  {inc.peakLatencyMs !== null && (
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      {fmt(t.peakLatency, {
                                        ms: Math.round(inc.peakLatencyMs),
                                      })}
                                    </span>
                                  )}
                                </div>
                                {inc.description && (
                                  <p className="text-muted-foreground leading-relaxed">
                                    {inc.description}
                                  </p>
                                )}
                              </div>
                              {isSafeExternalUrl(inc.url) && (
                                <a
                                  href={inc.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline shrink-0"
                                >
                                  <span>{t.originalRecord}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="border-t border-border/60 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                {t.attributionPrefix}{" "}
                <a
                  href="https://llmstatus.net"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  llmstatus.net
                </a>
                {t.attributionSuffix}
              </span>
              <LocaleLink href="/methodology" className="hover:text-foreground">
                {t.viewFullMethodology}
              </LocaleLink>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
