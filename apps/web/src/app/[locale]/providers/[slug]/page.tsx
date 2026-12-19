import { BreadcrumbData } from "@/components/structured-data";
import { formatPublicStationName } from "@/components/home/home-snapshot-helpers";
import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readPageSnapshot } from "@/server/currency";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { ProviderDetailClient } from "@/components/provider/provider-detail-client";
import { OfficialDetailClient } from "@/components/official/official-detail-client";
import { Card } from "@ob/ui/card";
import Link from "next/link";
import { Button } from "@ob/ui/button";
import {
  fmt,
  getDictionary,
  localizeHref,
  normalizeLocale,
} from "@/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ snapshotId?: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { snapshotId } = await searchParams;
  const { snapshot } = await readPageSnapshot(snapshotId);
  const path = `/providers/${encodeURIComponent(slug)}`;
  if (!snapshot) return { robots: { index: false } };
  if (slug === OFFICIAL_DIRECT_SLUG) {
    return pageMetadata(locale, path, dict.officialDetail.title, dict.providersPage.officialDesc);
  }
  const station = snapshot.stations.find((s) => s.slug === slug);
  if (!station) notFound();
  const name = formatPublicStationName(station);
  return pageMetadata(
    locale, path, fmt(dict.meta.providerTitle, { name }),
    fmt(dict.meta.providerDescription, { name }), [name, dict.meta.relay, "TTFT"]
  );
}

export default async function ProviderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ snapshotId?: string; model?: string }>;
}) {
  const { locale: rawLocale, slug } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { snapshotId, model } = await searchParams;
  const { snapshot } = await readPageSnapshot(snapshotId);

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-14">
        <Card className="p-10 text-center space-y-3">
          <h1 className="text-base font-semibold">
            {snapshotId
              ? dict.providerDetail.snapshotUnavailable
              : dict.common.noData}
          </h1>
          <p className="text-xs text-muted-foreground">
            {dict.providerDetail.snapshotReadOnlyNote}
          </p>
          <Button asChild size="sm" variant="outline">
            <Link href={localizeHref("/", locale)}>
              {dict.common.backHome}
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  if (slug === OFFICIAL_DIRECT_SLUG) {
    return (
      <>
        <BreadcrumbData locale={locale} section="providers" name={dict.officialDetail.title} />
        <OfficialDetailClient snapshot={snapshot} initialModelId={model} />
      </>
    );
  }

  const station = snapshot.stations.find((s) => s.slug === slug);
  if (!station) {
    notFound();
  }

  return (
    <>
      <BreadcrumbData locale={locale} section="providers" name={formatPublicStationName(station)} />
      <ProviderDetailClient snapshot={snapshot} station={station} />
    </>
  );
}
