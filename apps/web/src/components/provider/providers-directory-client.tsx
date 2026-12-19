"use client";

import React, { useMemo } from "react";
import { ArrowRight, ChevronRight, Send, ShieldCheck } from "lucide-react";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { cn, getStationGlyphId } from "@ob/contracts/utils";
import { Card } from "@ob/ui/card";
import { Button } from "@ob/ui/button";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  channelBadgeClass,
  formatPublicStationName,
  getHomeUptimeWindowDays,
} from "@/components/home/home-snapshot-helpers";
import { StationGlyph } from "@/components/brand/station-marks";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import { formatChannelLabelL } from "@/i18n/format";

export function ProvidersDirectoryClient() {
  const snapshot = useSnapshot();
  const { locale, dict } = useI18n();
  const t = dict.providersPage;
  const uptimeDays = getHomeUptimeWindowDays(snapshot);

  const stationCards = useMemo(() => {
    const stations = snapshot?.stations ?? [];
    const observations = snapshot?.observations ?? [];
    return stations.map((station) => {
      const stObs = observations.filter((o) => o.stationSlug === station.slug);
      const uptimes = stObs
        .map((o) => {
          const m = o.relay.uptimeWindow ?? o.relay.uptime7d;
          return m.status === "measured" ? m.value : null;
        })
        .filter((v): v is number => v !== null && v !== undefined);
      const avgUptime =
        uptimes.length > 0
          ? uptimes.reduce((acc, v) => acc + v, 0) / uptimes.length
          : null;
      return { station, avgUptime };
    });
  }, [snapshot]);

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-xs text-muted-foreground max-w-2xl">
            {t.subtitle}
          </p>
        </div>
        <Button asChild size="sm" variant="baseline" className="h-8 text-xs">
          <LocaleLink href="/submit">
            <Send className="h-3.5 w-3.5 mr-1.5" />
            {t.submitBtn}
          </LocaleLink>
        </Button>
      </div>

      {/* Official Direct Baseline Banner */}
      <LocaleLink
        href={`/providers/${OFFICIAL_DIRECT_SLUG}`}
        className="group flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.04] px-4 py-3.5 transition-colors hover:border-indigo-500/45"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/20 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {t.officialTitle}
            </div>
            <p className="text-xs text-muted-foreground">{t.officialDesc}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 shrink-0">
          <span>{t.viewDetails}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </LocaleLink>

      {!snapshot ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {dict.common.noData}
        </Card>
      ) : stationCards.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {dict.common.noStations}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {stationCards.map(({ station, avgUptime }) => {
            const name = formatPublicStationName(station);
            const chLabel = formatChannelLabelL(station, locale, dict);
            return (
              <LocaleLink
                key={station.slug}
                href={`/providers/${station.slug}`}
                className="group block"
              >
                <Card className="h-full p-5 flex flex-col justify-between gap-4 transition-colors group-hover:border-indigo-500/45">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-secondary/70 text-foreground">
                          <StationGlyph id={getStationGlyphId(station.slug)} />
                        </span>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-semibold tracking-tight text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {name}
                          </h2>
                          <span
                            className={cn(
                              "mt-0.5 inline-block rounded border px-1.5 py-0 text-[10px] font-medium leading-4",
                              channelBadgeClass(station.channelType)
                            )}
                          >
                            {chLabel}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </div>

                    <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
                      {station.summary ||
                        fmt(dict.common.defaultStationSummary, { name })}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 border-t border-border/70 pt-3 text-[11px]">
                    <div>
                      <div className="text-muted-foreground">
                        {t.overallLabel}
                      </div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                        {station.overallScore != null
                          ? station.overallScore.toFixed(1)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">
                        {fmt(t.uptimeLabel, { days: uptimeDays })}
                      </div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                        {avgUptime !== null ? `${avgUptime.toFixed(2)}%` : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground truncate">
                        {dict.nav.models}
                      </div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                        {fmt(t.modelsCovered, {
                          count: station.modelIds.length,
                        })}
                      </div>
                    </div>
                  </div>
                </Card>
              </LocaleLink>
            );
          })}
        </div>
      )}
    </div>
  );
}
