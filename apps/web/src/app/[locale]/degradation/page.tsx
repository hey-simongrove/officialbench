import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import {
  getDegradationEvents,
  getDegradationModelsOverview,
  getModelDriftHistory,
  type ModelDriftHistoryPoint,
} from "@ob/core/degradation";
import { DegradationMonitorClient } from "@/components/degradation/degradation-monitor-client";
import { getDictionary, normalizeLocale } from "@/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  return pageMetadata(locale, "/degradation", dict.meta.degradation, dict.degradation.subtitle);
}

export default async function DegradationPage() {
  const [overview, eventsRes] = await Promise.all([
    getDegradationModelsOverview(),
    getDegradationEvents({ limit: 30 }),
  ]);

  const historyEntries = await Promise.all(
    overview.models.map(async (m) => {
      const h = await getModelDriftHistory(m.modelId, 30);
      return [m.modelId, h.history] as const;
    })
  );
  const histories: Record<string, ModelDriftHistoryPoint[]> =
    Object.fromEntries(historyEntries);

  return (
    <DegradationMonitorClient
      attribution={overview.attribution}
      vendors={overview.vendors}
      models={overview.models}
      histories={histories}
      events={eventsRes.events}
    />
  );
}
