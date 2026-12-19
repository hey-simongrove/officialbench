import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, ChevronRight, Sparkles } from "lucide-react";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { Button } from "@ob/ui/button";
import { loadModelsPageBundle } from "@/server/model-profiles";
import {
  buildModelAggregateView,
  buildModelCompareHref,
  buildModelDetailHref,
  comparisonPartner,
  formatContextShort,
  formatLatencyAuto,
  formatPriceOrDash,
  getVendorAccent,
} from "@/components/models/model-helpers";
import {
  fmt,
  getDictionary,
  localizeHref,
  normalizeLocale,
} from "@/i18n";
import { formatModalityL } from "@/i18n/format";
import { cn } from "@ob/contracts/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  return pageMetadata(locale, "/models", dict.meta.models, dict.modelsPage.subtitle);
}

export default async function ModelsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const t = dict.modelsPage;

  const { snapshot, currency, profiles } = await loadModelsPageBundle();
  const models = snapshot?.models ?? [];

  const defaultModelA = models[0];
  const defaultModelB = defaultModelA && comparisonPartner(defaultModelA, models);

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-xs text-muted-foreground max-w-2xl">
            {t.subtitle}
          </p>
        </div>
        {defaultModelA && defaultModelB && (
          <Button asChild size="sm" variant="baseline" className="h-8 text-xs">
            <Link
              href={localizeHref(
                buildModelCompareHref(
                  defaultModelA,
                  profiles[defaultModelA.id],
                  defaultModelB,
                  profiles[defaultModelB.id]
                ),
                locale
              )}
            >
              <ArrowLeftRight className="h-3.5 w-3.5 mr-1.5" />
              {t.compareBtn}
            </Link>
          </Button>
        )}
      </div>

      {!snapshot || models.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          {snapshot ? dict.common.noModels : dict.common.noData}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {models.map((m) => {
            const profile = profiles[m.id] ?? null;
            const view = buildModelAggregateView(snapshot, m, profile);
            const accent = getVendorAccent(m.vendor);
            const aaScore = profile?.artificialAnalysis?.intelligence_index;
            const partner = comparisonPartner(m, models);
            const detailHref = localizeHref(
              buildModelDetailHref(m, profile),
              locale
            );

            return (
              <Card
                key={m.id}
                className="p-5 flex flex-col justify-between gap-4 hover:border-indigo-500/40 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={detailHref}
                        className="text-base font-semibold text-foreground hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                      >
                        {m.displayName}
                      </Link>
                      <div className="font-mono text-[11px] text-muted-foreground truncate mt-0.5">
                        {profile?.upstreamId ?? m.id}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "rounded-md border px-2 py-0.5 text-[11px] font-medium shrink-0",
                        accent.badge
                      )}
                    >
                      {m.vendor}
                    </span>
                  </div>

                  {profile?.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {profile.description}
                    </p>
                  )}

                  {/* Key metrics grid */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs tabular-nums">
                    <div className="rounded-lg border border-border/70 bg-secondary/20 px-2.5 py-2">
                      <div className="text-[10px] text-muted-foreground">
                        {t.priceLabel}
                      </div>
                      <div className="font-mono font-semibold mt-0.5">
                        {formatPriceOrDash(view.inputPer1M, currency)} /{" "}
                        {formatPriceOrDash(view.outputPer1M, currency)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-secondary/20 px-2.5 py-2">
                      <div className="text-[10px] text-muted-foreground">
                        {t.contextLabel}
                      </div>
                      <div className="font-mono font-semibold mt-0.5">
                        {formatContextShort(view.contextWindow)} /{" "}
                        {formatContextShort(view.maxOutputTokens)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-secondary/20 px-2.5 py-2">
                      <div className="text-[10px] text-muted-foreground">
                        {t.aaScoreLabel}
                      </div>
                      <div className="font-mono font-semibold mt-0.5 flex items-center gap-1">
                        {aaScore !== undefined ? (
                          <>
                            <Sparkles className="h-3 w-3 text-amber-500" />
                            {aaScore.toFixed(1)}
                          </>
                        ) : (
                          "—"
                        )}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-secondary/20 px-2.5 py-2">
                      <div className="text-[10px] text-muted-foreground">
                        {t.speedRelayLabel}
                      </div>
                      <div className="font-mono font-semibold mt-0.5">
                        {view.tpsP50 !== null
                          ? `${view.tpsP50.toFixed(0)} tok/s`
                          : formatLatencyAuto(view.ttftP50Ms)}
                        <span className="text-[10px] font-normal text-muted-foreground ml-1">
                          {fmt(t.relayCountSuffix, {
                            count: view.relayRows.length,
                          })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {profile && profile.inputModalities.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {profile.inputModalities.map((mod) => (
                        <Badge
                          key={mod}
                          variant="outline"
                          className="text-[10px] font-normal py-0"
                        >
                          {formatModalityL(mod, dict)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                  <Button
                    asChild
                    size="sm"
                    variant="baseline"
                    className="h-7 text-xs flex-1"
                  >
                    <Link href={detailHref}>
                      {t.detailBtn}
                      <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                    </Link>
                  </Button>
                  {partner && (
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                    >
                      <Link
                        href={localizeHref(
                          buildModelCompareHref(
                            m,
                            profile,
                            partner,
                            profiles[partner.id]
                          ),
                          locale
                        )}
                      >
                        {t.compareShortBtn}
                      </Link>
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
