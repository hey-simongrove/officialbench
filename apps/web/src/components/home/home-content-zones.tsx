"use client";

import React, { useMemo } from "react";
import {
  ArrowRight,
  ChevronRight,
  Layers,
  Cpu,
  Scale,
} from "lucide-react";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  OFFICIAL_DIRECT_SLUG,
  PROTOCOL_KEYS,
  type CapabilityKey,
  type CapabilityStatus,
} from "@ob/contracts/public";
import {
  aggregateStationCapability,
  hasConfirmedCacheHit,
} from "@ob/contracts/format-metric";
import {
  formatIsoShort,
  formatPublicStationName,
  getHomeModelMeta,
  pickTraceSample,
} from "@/components/home/home-snapshot-helpers";
import { ScenarioCharts } from "@/components/home/scenario-charts";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import { formatOutcomeL, formatScenarioL } from "@/i18n/format";

interface HomeContentZonesProps {
  selectedModel: string;
  onSelectModel: (model: string) => void;
}

export function HomeContentZones({
  selectedModel,
  onSelectModel,
}: HomeContentZonesProps) {
  const snapshot = useSnapshot();
  const { dict } = useI18n();
  const t = dict.zones;
  const stations = snapshot?.stations ?? [];
  const observations = snapshot?.observations ?? [];

  const capabilityStats = useMemo(() => {
    const obsByStation = new Map<string, typeof observations>();
    for (const o of observations) {
      const list = obsByStation.get(o.stationSlug) ?? [];
      list.push(o);
      obsByStation.set(o.stationSlug, list);
    }

    function tally(key: CapabilityKey | "native") {
      const counts = { verified: 0, partial: 0, unsupported: 0, unmeasured: 0, inconclusive: 0, miss: 0 };
      for (const st of stations) {
        const rows = obsByStation.get(st.slug) ?? [];
        if (key !== "native") {
          counts[aggregateStationCapability(rows, key).status]++;
          continue;
        }
        const statuses = PROTOCOL_KEYS.map((k) => aggregateStationCapability(rows, k).status);
        const priority: CapabilityStatus[] = ["verified", "partial", "unsupported", "inconclusive"];
        counts[priority.find((status) => statuses.includes(status)) ?? "unmeasured"]++;
      }
      return {
        verifiedCount: counts.verified,
        partialCount: counts.partial,
        unsupportedCount: counts.unsupported + counts.miss,
        unmeasured: counts.unmeasured,
        inconclusive: counts.inconclusive,
        total: stations.length - counts.unmeasured - counts.inconclusive,
      };
    }

    const pairs = observations.flatMap((obs) =>
      obs.capabilities.filter((cap) => cap.key === "extendedThinking" && cap.thinking)
    );
    const thinkingNote = pairs.length ? fmt(t.thinkingPairs, {
      total: pairs.length,
      correct: pairs.filter((cap) => cap.thinking?.correct === 2).length,
      evidence: pairs.filter((cap) => cap.thinking?.evidence === 2).length,
      inconclusive: pairs.filter((cap) => cap.status === "inconclusive").length,
    }) : null;
    const stationBySlug = new Map(stations.map((s) => [s.slug, s]));
    const cacheEvidence = observations
      .filter((o) => o.modelId === selectedModel)
      .flatMap((o) =>
        o.capabilities
          .filter(
            (c) =>
              c.key === "promptCaching" &&
              hasConfirmedCacheHit(c) &&
              c.cachedReadTokens != null
          )
          .map((c) => ({ station: stationBySlug.get(o.stationSlug), cap: c }))
      )[0];

    const cacheNote =
      cacheEvidence?.station && cacheEvidence.cap.cachedReadTokens != null
        ? fmt(t.capCacheNote, {
            station: formatPublicStationName(cacheEvidence.station),
            tokens: cacheEvidence.cap.cachedReadTokens,
            speedup:
              cacheEvidence.cap.speedupPct != null
                ? fmt(t.capCacheNoteSpeedup, {
                    sign: cacheEvidence.cap.speedupPct > 0 ? "-" : "+",
                    pct: Math.abs(cacheEvidence.cap.speedupPct).toFixed(1),
                  })
                : "",
          })
        : null;

    return [
      {
        key: "anthropicNative",
        title: t.capNativeTitle,
        subtitle: t.capNativeSub,
        ...tally("native"),
        note: null,
      },
      {
        key: "toolCalling",
        title: t.capToolsTitle,
        subtitle: t.capToolsSub,
        ...tally("toolCalling"),
        note: null,
      },
      {
        key: "extendedThinking",
        title: t.capThinkingTitle,
        subtitle: t.capThinkingSub,
        ...tally("extendedThinking"),
        note: thinkingNote,
      },
      {
        key: "promptCaching",
        title: t.capCacheTitle,
        subtitle: t.capCacheSub,
        ...tally("promptCaching"),
        note: cacheNote ? fmt(t.capCacheMeasured, { model: getHomeModelMeta(snapshot, selectedModel).shortName, note: cacheNote }) : null,
      },
    ];
  }, [stations, observations, snapshot, selectedModel, t]);

  const verificationSteps = useMemo(() => {
    const l1Sample = pickTraceSample(snapshot, selectedModel, [
      "heartbeat",
      "stream",
    ]);
    const l2Sample = pickTraceSample(snapshot, selectedModel, [
      "cache",
      "tools",
      "structured",
      "native",
      "thinking",
    ]);
    const l3Sample = pickTraceSample(snapshot, selectedModel, [
      "code",
      "reasoning",
      "instructions",
    ]);

    return [
      {
        id: "connectivity",
        icon: Layers,
        title: t.step1Title,
        summary: t.step1Summary,
        recordLabel: t.step1Label,
        recordMeta: l1Sample
          ? `${l1Sample.displayName} · ${getHomeModelMeta(snapshot, l1Sample.obs.modelId).shortName} · ${formatIsoShort(l1Sample.trace.at)}`
          : t.stepWaitingTrace,
        recordBody: l1Sample
          ? `${formatScenarioL(l1Sample.trace.scenario, dict)} · HTTP ${l1Sample.trace.httpCode ?? "—"} · ${l1Sample.trace.ttftMs !== null ? `TTFT ${l1Sample.trace.ttftMs} ms` : "TTFT —"} · ${formatOutcomeL(l1Sample.trace.outcome, dict)}`
          : t.stepNoTrace,
        href: l1Sample ? `/providers/${l1Sample.station.slug}` : "/methodology",
        linkLabel: t.step1Link,
      },
      {
        id: "protocol-billing",
        icon: Cpu,
        title: t.step2Title,
        summary: t.step2Summary,
        recordLabel: t.step2Label,
        recordMeta: l2Sample
          ? `${l2Sample.displayName} · ${getHomeModelMeta(snapshot, l2Sample.obs.modelId).shortName} · ${formatIsoShort(l2Sample.trace.at)}`
          : t.stepWaitingTrace,
        recordBody: l2Sample
          ? l2Sample.trace.usage
            ? `${formatScenarioL(l2Sample.trace.scenario, dict)} · Input ${l2Sample.trace.usage.inputTokens ?? "—"} / Output ${l2Sample.trace.usage.outputTokens ?? "—"} tok`
            : `${formatScenarioL(l2Sample.trace.scenario, dict)} · ${l2Sample.trace.summary || formatOutcomeL(l2Sample.trace.outcome, dict)}`
          : t.stepNoTrace,
        href: "/matrix",
        linkLabel: t.step2Link,
      },
      {
        id: "fidelity-blind",
        icon: Scale,
        title: t.step3Title,
        summary: t.step3Summary,
        recordLabel: t.step3Label,
        recordMeta: l3Sample
          ? `${l3Sample.displayName} · ${getHomeModelMeta(snapshot, l3Sample.obs.modelId).shortName} · ${formatIsoShort(l3Sample.trace.at)}`
          : t.step3OfficialMeta,
        recordBody: l3Sample
          ? `${formatScenarioL(l3Sample.trace.scenario, dict)} · ${formatOutcomeL(l3Sample.trace.outcome, dict)} · ${l3Sample.trace.summary || t.stepDeterministicDone}`
          : t.step3OfficialBody,
        href: l3Sample
          ? `/providers/${l3Sample.station.slug}`
          : `/providers/${OFFICIAL_DIRECT_SLUG}`,
        linkLabel: l3Sample ? t.step3LinkSample : t.step3LinkOfficial,
      },
    ];
  }, [snapshot, selectedModel, dict, t]);


  return (
    <div>
      <ScenarioCharts
        selectedModel={selectedModel}
        onSelectModel={onSelectModel}
      />

      <section
        id="capabilities"
        aria-label={t.capabilitiesTitle}
        className="border-b border-border/60 py-10 sm:py-12 scroll-mt-14"
      >
        <div className="mx-auto max-w-[1440px] px-5 sm:px-8 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {t.capabilitiesTitle}
              </h2>
              <span className="text-[13px] text-muted-foreground">
                {fmt(t.capabilitiesSubtitle, { count: stations.length })}
              </span>
            </div>
            <LocaleLink
              href="/matrix"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 transition-colors shrink-0"
            >
              <span>{t.capabilitiesMatrixLink}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </LocaleLink>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {capabilityStats.map((cap) => {
              const denom = Math.max(1, cap.total);
              const verifiedPct = Math.round((cap.verifiedCount / denom) * 100);
              const partialPct = Math.round((cap.partialCount / denom) * 100);

              return (
                <LocaleLink
                  key={cap.key}
                  href={`/matrix?cap=${cap.key}`}
                  className="group flex flex-col justify-between rounded-xl border border-border bg-card p-5 space-y-3.5 hover:border-indigo-500/50 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                        {cap.title}
                      </h3>
                      <span className={`font-mono text-base font-bold tabular-nums ${cap.total ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                        {cap.key === "promptCaching"
                          ? cap.total
                            ? fmt(t.capCacheHitCount, {
                                hit: cap.verifiedCount + cap.partialCount,
                                total: cap.total,
                              })
                            : t.capCacheNoData
                          : cap.total
                            ? fmt(t.capPassCount, { pass: cap.verifiedCount, total: cap.total })
                            : cap.inconclusive ? dict.status.capability.inconclusive : t.capPending}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {cap.subtitle}
                    </p>
                    {cap.note && (
                      <p className="pt-0.5 text-xs text-indigo-700 dark:text-indigo-300 tabular-nums">
                        {cap.note}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="bg-emerald-500"
                        style={{ width: `${verifiedPct}%` }}
                      />
                      <div
                        className="bg-amber-400"
                        style={{ width: `${partialPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground font-mono tabular-nums">
                      <span>
                        {cap.key === "promptCaching"
                          ? fmt(t.capCacheBreakdown, {
                              verified: cap.verifiedCount,
                              partial: cap.partialCount,
                              miss: cap.unsupportedCount,
                              unmeasured: stations.length - cap.total,
                            })
                          : [
                              cap.total && fmt(t.capBreakdown, {
                                verified: cap.verifiedCount,
                                partial: cap.partialCount,
                                unsupported: cap.unsupportedCount,
                              }),
                              cap.inconclusive && `${cap.inconclusive} ${dict.status.capability.inconclusive}`,
                              cap.unmeasured && `${cap.unmeasured} ${dict.status.capability.unmeasured}`,
                            ].filter(Boolean).join(" · ")}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 font-sans transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                    </div>
                  </div>
                </LocaleLink>
              );
            })}
          </div>
        </div>
      </section>

      <section
        id="methodology-summary"
        aria-label={t.methodologyTitle}
        className="border-b border-border/60 py-10 sm:py-12 scroll-mt-14"
      >
        <div className="mx-auto max-w-[1440px] px-5 sm:px-8 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {t.methodologyTitle}
              </h2>
              <span className="text-[13px] text-muted-foreground">
                {t.methodologySubtitle}
              </span>
            </div>
            <LocaleLink
              href="/methodology"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 transition-colors shrink-0"
            >
              <span>{t.methodologyFullLink}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </LocaleLink>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {verificationSteps.map((step) => {
              const Icon = step.icon;
              return (
                <article
                  key={step.id}
                  className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 space-y-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground">
                        {step.title}
                      </h3>
                      <Icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    </div>
                    <p className="text-[13px] leading-relaxed text-muted-foreground">
                      {step.summary}
                    </p>
                  </div>

                  <div className="space-y-2.5 rounded-lg border border-border/80 bg-secondary/35 p-3">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                      <span>{step.recordLabel}</span>
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {step.recordMeta}
                    </div>
                    <div className="font-mono text-xs font-medium text-foreground tabular-nums leading-relaxed">
                      {step.recordBody}
                    </div>
                    <div className="pt-1.5 border-t border-border/60">
                      <LocaleLink
                        href={step.href}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 transition-colors"
                      >
                        <span>{step.linkLabel}</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </LocaleLink>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section
        id="intake"
        aria-label={t.intakeTitle}
        className="py-10 sm:py-12 scroll-mt-14"
      >
        <div className="mx-auto max-w-[1440px] px-5 sm:px-8">
          <div className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                {t.intakeTitle}
              </h2>
              <span className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {t.intakeBadge}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-center">
              {[
                { val: t.intakeRule1Val, label: t.intakeRule1Label },
                { val: t.intakeRule2Val, label: t.intakeRule2Label },
                { val: t.intakeRule3Val, label: t.intakeRule3Label },
                { val: t.intakeRule4Val, label: t.intakeRule4Label },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-border/70 bg-secondary/35 px-2.5 py-3"
                >
                  <div className="font-mono text-sm font-bold text-foreground tabular-nums">
                    {stat.val}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
