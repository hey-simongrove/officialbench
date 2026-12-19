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
import {
  BENCHGECKO_ATTRIBUTION,
  getDegradationEvents,
  getDegradationModelsOverview,
  getModelDriftHistory,
} from "@ob/core/degradation";
import { ModelDetailClient } from "@/components/models/model-detail-client";
import { buildModelDetailHref, resolveModelByRoute } from "@/components/models/model-helpers";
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
  params: Promise<{ locale: string; vendor: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, vendor, slug } = await params;
  const locale = normalizeLocale(rawLocale);
  const { snapshot, profiles } = await loadModelsPageBundle();
  if (!snapshot) return { robots: { index: false } };
  const model = resolveModelByRoute(snapshot.models, profiles, vendor, slug);
  if (!model) notFound();
  const { meta } = getDictionary(locale);
  const name = model.displayName;
  return pageMetadata(
    locale, buildModelDetailHref(model, profiles[model.id]),
    fmt(meta.modelTitle, { name }), fmt(meta.modelDescription, { name, vendor: model.vendor }),
    [name, model.vendor, meta.models]
  );
}

export default async function ModelDetailByVendorSlugPage({
  params,
}: {
  params: Promise<{ locale: string; vendor: string; slug: string }>;
}) {
  const { locale: rawLocale, vendor, slug } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);

  const bundle = await loadModelsPageBundle();
  if (!bundle.snapshot) {
    return (
      <div className="mx-auto max-w-[960px] px-4 py-12">
        <Card className="p-8 text-center space-y-3 text-xs text-muted-foreground">
          <p>{dict.common.noSnapshot}</p>
          <Button asChild size="sm" variant="outline">
            <Link href={localizeHref("/models", locale)}>
              {dict.common.backModels}
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const matched = resolveModelByRoute(
    bundle.snapshot.models,
    bundle.profiles,
    vendor,
    slug
  );
  if (!matched) {
    notFound();
  }

  const [benchmarkPeers, degradation] = await Promise.all([
    loadBenchmarkPeers(bundle.snapshot, bundle.profiles, bundle.currency),
    Promise.all([
      getDegradationModelsOverview(),
      getModelDriftHistory(matched.id, 30),
      getDegradationEvents({ modelId: matched.id, limit: 10 }),
    ])
      .then(([ov, hist, ev]) => ({
        attribution: ov.attribution,
        overview: ov.models.find((m) => m.modelId === matched.id) ?? null,
        history: hist.history,
        events: ev.events,
      }))
      .catch(() => ({
        attribution: BENCHGECKO_ATTRIBUTION,
        overview: null,
        history: [],
        events: [],
      })),
  ]);

  return (
    <>
      <BreadcrumbData locale={locale} section="models" name={matched.displayName} />
      <ModelDetailClient
        snapshot={bundle.snapshot}
        currency={bundle.currency}
        model={matched}
        profile={bundle.profiles[matched.id] ?? null}
        allProfiles={bundle.profiles}
        benchmarkPeers={benchmarkPeers}
        degradation={degradation}
      />
    </>
  );
}
