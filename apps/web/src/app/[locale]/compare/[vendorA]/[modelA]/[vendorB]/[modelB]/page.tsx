import { BreadcrumbData } from "@/components/structured-data";
import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@ob/ui/card";
import { Button } from "@ob/ui/button";
import {
  loadBenchmarkPeers,
  loadModelsPageBundle,
} from "@/server/model-profiles";
import { ModelCompareClient } from "@/components/models/model-compare-client";
import { canonicalComparison, resolveModelByRoute } from "@/components/models/model-helpers";
import {
  fmt,
  getDictionary,
  localizeHref,
  normalizeLocale,
} from "@/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{
    locale: string;
    vendorA: string;
    modelA: string;
    vendorB: string;
    modelB: string;
  }>;
}): Promise<Metadata> {
  const { locale: rawLocale, vendorA, modelA, vendorB, modelB } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { snapshot, profiles } = await loadModelsPageBundle();
  if (!snapshot || snapshot.models.length < 2) return { robots: { index: false } };
  const a = resolveModelByRoute(snapshot.models, profiles, vendorA, modelA);
  const b = resolveModelByRoute(snapshot.models, profiles, vendorB, modelB);
  if (!a || !b) notFound();
  if (a.id === b.id) return { robots: { index: false } };
  return pageMetadata(
    locale, canonicalComparison(a, b, profiles),
    `${a.displayName} ${dict.modelCompare.vs} ${b.displayName} | ${dict.meta.comparison}`,
    fmt(dict.modelCompare.heroDesc, {
      modelA: a.displayName, vendorA: a.vendor, modelB: b.displayName, vendorB: b.vendor,
    }),
    [a.displayName, b.displayName, dict.meta.comparison]
  );
}

export default async function CompareTwoModelsPage({
  params,
}: {
  params: Promise<{
    locale: string;
    vendorA: string;
    modelA: string;
    vendorB: string;
    modelB: string;
  }>;
}) {
  const { locale: rawLocale, vendorA, modelA, vendorB, modelB } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { snapshot, currency, profiles } = await loadModelsPageBundle();

  if (!snapshot || snapshot.models.length < 2) {
    return (
      <div className="mx-auto max-w-[960px] px-4 py-12">
        <Card className="p-8 text-center space-y-3 text-xs text-muted-foreground">
          <p>{dict.modelCompare.needTwoModels}</p>
          <Button asChild size="sm" variant="outline">
            <Link href={localizeHref("/models", locale)}>
              {dict.common.backModels}
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const resolvedA = resolveModelByRoute(
    snapshot.models,
    profiles,
    vendorA,
    modelA
  );
  const resolvedB = resolveModelByRoute(
    snapshot.models,
    profiles,
    vendorB,
    modelB
  );

  if (!resolvedA || !resolvedB) {
    notFound();
  }

  const finalB =
    resolvedB.id !== resolvedA.id
      ? resolvedB
      : snapshot.models.find((m) => m.id !== resolvedA.id) ?? resolvedB;

  const benchmarkPeers = await loadBenchmarkPeers(snapshot, profiles, currency);

  return (
    <>
      <BreadcrumbData locale={locale} section="models" name={`${resolvedA.displayName} ${dict.modelCompare.vs} ${finalB.displayName}`} />
      <ModelCompareClient
        snapshot={snapshot}
        currency={currency}
        profiles={profiles}
        benchmarkPeers={benchmarkPeers}
        initialModelA={resolvedA.id}
        initialModelB={finalB.id}
      />
    </>
  );
}
