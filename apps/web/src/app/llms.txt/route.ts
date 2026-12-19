import { getDictionary, LOCALE_META, LOCALES } from "@/i18n";
import { getRankingMeta, RANKING_METRICS } from "@/components/rankings/ranking-config";
import { pageUrl, site } from "@/server/seo";

export const dynamic = "force-static";

export function GET() {
  const sections = LOCALES.map((locale) => {
    const dict = getDictionary(locale);
    const link = (path: string, name: string) => `- [${name}](${pageUrl(path, locale)})`;
    return [
      `## ${LOCALE_META[locale].label}`,
      "",
      link("/", dict.meta.siteTitle),
      ...(["providers", "models", "matrix", "degradation", "methodology"] as const)
        .map((key) => link(`/${key}`, dict.meta[key])),
      ...RANKING_METRICS.map((key) => link(`/rankings/${key}`, getRankingMeta(key, dict).title)),
      link("/disclaimer", dict.nav.intakeRules),
    ].join("\n");
  });
  return new Response([
    "# OfficialBench",
    "> Independent benchmarks comparing LLM API relays with official APIs. Results depend on the model, endpoint and measurement window. Missing measurements are not failures.",
    ...sections,
    `## Index\n\n- [All published pages](${new URL("/sitemap.xml", site)})`,
  ].join("\n\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
