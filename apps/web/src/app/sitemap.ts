import type { MetadataRoute } from "next";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { RANKING_METRICS } from "@/components/rankings/ranking-config";
import {
  buildModelDetailHref,
  canonicalComparison,
  comparisonPartner,
} from "@/components/models/model-helpers";
import { LOCALES } from "@/i18n";
import { loadModelsPageBundle } from "@/server/model-profiles";
import { pageUrl } from "@/server/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { snapshot, profiles } = await loadModelsPageBundle();
  const paths = new Set([
    "/", "/models", "/providers", "/matrix", "/degradation", "/methodology",
    "/disclaimer", "/submit", ...RANKING_METRICS.map((m) => `/rankings/${m}`),
  ]);
  if (snapshot) {
    paths.add(`/providers/${OFFICIAL_DIRECT_SLUG}`);
    for (const station of snapshot.stations) {
      paths.add(`/providers/${encodeURIComponent(station.slug)}`);
    }
    for (const model of snapshot.models) {
      paths.add(buildModelDetailHref(model, profiles[model.id]));
      // Only include comparisons linked from the catalog, not every permutation.
      const partner = comparisonPartner(model, snapshot.models);
      if (partner) paths.add(canonicalComparison(model, partner, profiles));
    }
  }
  return Array.from(paths).flatMap((path) =>
    LOCALES.map((locale) => ({ url: pageUrl(path, locale) }))
  );
}
