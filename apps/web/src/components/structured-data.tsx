import { getDictionary, LOCALES, LOCALE_META, type Locale } from "@/i18n";
import { pageUrl, site } from "@/server/seo";

function JsonLd({ data }: { data: object }) {
  const json = JSON.stringify({ "@context": "https://schema.org", ...data });
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json.replace(/</g, "\\u003c") }}
    />
  );
}

export function WebsiteData({ locale }: { locale: Locale }) {
  return <JsonLd data={{
    "@type": "WebSite",
    "@id": `${site}#website`,
    url: site.href,
    name: "OfficialBench",
    description: getDictionary(locale).meta.siteDescription,
    inLanguage: LOCALES.map((l) => LOCALE_META[l].htmlLang),
    publisher: {
      "@type": "Organization",
      name: "OfficialBench",
      url: site.href,
      logo: new URL("/icon.svg", site).href,
    },
  }} />;
}

export function BreadcrumbData({ locale, section, name }: {
  locale: Locale;
  section: "models" | "providers";
  name: string;
}) {
  return <JsonLd data={{
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "OfficialBench", item: pageUrl("/", locale) },
      { "@type": "ListItem", position: 2, name: getDictionary(locale).meta[section], item: pageUrl(`/${section}`, locale) },
      { "@type": "ListItem", position: 3, name },
    ],
  }} />;
}
