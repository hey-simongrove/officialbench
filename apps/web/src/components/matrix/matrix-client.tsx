"use client";

import React, { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  OFFICIAL_DIRECT_SLUG,
  PUBLIC_CAPABILITY_KEYS,
  type CapabilityKey,
  type OfficialVendorData,
} from "@ob/contracts/public";
import {
  aggregateStationCapability,
  findOfficialModel,
  formatOfficialPriceValue,
  formatTokensCount,
} from "@ob/contracts/format-metric";
import { CapabilityStatusBadge } from "@/components/capability-status";
import { VendorStatusCard } from "@/components/official/official-overview-card";
import { formatPublicStationName } from "@/components/home/home-snapshot-helpers";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import { formatCapabilityHeaderL } from "@/i18n/format";
import { Card } from "@ob/ui/card";

export function MatrixClient() {
  const snapshot = useSnapshot();
  const { dict } = useI18n();
  const t = dict.matrix;
  const searchParams = useSearchParams();
  const capParam = searchParams.get("cap");
  const highlightCap =
    capParam && PUBLIC_CAPABILITY_KEYS.includes(capParam as CapabilityKey)
      ? (capParam as CapabilityKey)
      : null;

  const uniqueVendors = useMemo(() => {
    const map = new Map<string, OfficialVendorData>();
    for (const om of snapshot?.officialModels ?? []) {
      if (om.vendorData && !map.has(om.vendorData.vendorKey)) {
        map.set(om.vendorData.vendorKey, om.vendorData);
      }
    }
    return Array.from(map.values());
  }, [snapshot]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="text-xs text-muted-foreground">{t.subtitle}</p>
      </div>

      {!snapshot ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {dict.common.noData}
        </Card>
      ) : (
        <>
          {snapshot.stations.length === 0 ? (
            <Card className="p-10 text-center text-xs text-muted-foreground">
              {dict.common.noStations}
            </Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t.colStation}</th>
                    {PUBLIC_CAPABILITY_KEYS.map((key) => (
                      <th
                        key={key}
                        className={`px-3 py-3 font-medium ${
                          highlightCap === key
                            ? "text-indigo-600 dark:text-indigo-400"
                            : ""
                        }`}
                      >
                        {formatCapabilityHeaderL(key, dict)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {snapshot.stations.map((st) => {
                    const stObs = snapshot.observations.filter(
                      (o) => o.stationSlug === st.slug
                    );
                    return (
                      <tr key={st.slug} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <LocaleLink
                            href={`/providers/${st.slug}`}
                            className="font-medium hover:text-indigo-600"
                          >
                            {formatPublicStationName(st)}
                          </LocaleLink>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {fmt(t.modelCount, { count: st.modelIds.length })}
                          </div>
                        </td>
                        {PUBLIC_CAPABILITY_KEYS.map((key) => {
                          const agg = aggregateStationCapability(stObs, key);
                          return (
                            <td key={key} className="px-3 py-3 align-top">
                              <CapabilityStatusBadge
                                status={agg.status}
                                note={agg.note}
                              />
                              {agg.checkedAt && (
                                <div className="mt-1 text-[10px] font-mono text-muted-foreground">
                                  {agg.checkedAt.slice(0, 10)}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}

          {snapshot.models.length > 0 && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    {t.officialTitle}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t.officialSubtitle}
                  </p>
                </div>
                <LocaleLink
                  href={`/providers/${OFFICIAL_DIRECT_SLUG}`}
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {t.officialLink}
                </LocaleLink>
              </div>

              {uniqueVendors.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {uniqueVendors.map((vd) => (
                    <VendorStatusCard
                      key={vd.vendorKey}
                      vendorData={vd}
                      compact
                    />
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {snapshot.models.map((m) => {
                  const off = findOfficialModel(snapshot, m.id);
                  const met = off?.metrics ?? {};
                  return (
                    <Card key={m.id} className="p-4 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <LocaleLink
                          href={`/providers/${OFFICIAL_DIRECT_SLUG}?model=${encodeURIComponent(m.id)}`}
                          className="font-semibold text-sm hover:text-indigo-600"
                        >
                          {m.displayName}
                        </LocaleLink>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {m.vendor}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-muted-foreground tabular-nums">
                        {(met.inputUsdPer1M || met.outputUsdPer1M) && (
                          <span>
                            {t.priceLabel}{" "}
                            <b className="text-foreground">
                              {met.inputUsdPer1M
                                ? formatOfficialPriceValue(met.inputUsdPer1M)
                                : "—"}{" "}
                              /{" "}
                              {met.outputUsdPer1M
                                ? formatOfficialPriceValue(met.outputUsdPer1M)
                                : "—"}
                            </b>
                            /1M
                          </span>
                        )}
                        {met.contextWindow && (
                          <span>
                            {t.contextLabel}{" "}
                            <b className="text-foreground">
                              {formatTokensCount(met.contextWindow.value)}
                            </b>
                          </span>
                        )}
                        {met.uptime1dPct && (
                          <span>
                            24h{" "}
                            <b className="text-foreground">
                              {met.uptime1dPct.value.toFixed(1)}%
                            </b>
                          </span>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
