import { pageMetadata } from "@/server/seo";
import React, { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RankingPageClient } from "@/components/rankings/ranking-page-client";
import {
  getRankingMeta,
  isRankingMetric,
} from "@/components/rankings/ranking-config";
import { getDictionary, normalizeLocale } from "@/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; metric: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, metric } = await params;
  if (!isRankingMetric(metric)) return {};
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const meta = getRankingMeta(metric, dict);
  return pageMetadata(
    locale, `/rankings/${metric}`, `${dict.meta.relay} · ${meta.title}`, meta.subtitle,
    [dict.meta.relay, meta.title]
  );
}

export default async function RankingMetricPage({
  params,
}: {
  params: Promise<{ locale: string; metric: string }>;
}) {
  const { locale: rawLocale, metric } = await params;
  if (!isRankingMetric(metric)) notFound();
  const dict = getDictionary(normalizeLocale(rawLocale));

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1400px] px-4 py-12 text-xs font-mono text-muted-foreground">
          {dict.common.loading}
        </div>
      }
    >
      <RankingPageClient metric={metric} />
    </Suspense>
  );
}
