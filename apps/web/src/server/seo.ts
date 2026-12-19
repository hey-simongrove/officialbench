import type { Metadata } from "next";
import { buildLocaleAlternates, LOCALES, localizeHref, type Locale } from "@/i18n";

export const site = new URL(process.env.SITE_URL || "https://officialbench.com");

export function pageUrl(path: string, locale: Locale) {
  return new URL(localizeHref(path, locale), site).href;
}

const ogLocale = {
  "zh-cn": "zh_CN",
  "zh-tw": "zh_TW",
  en: "en_US",
  es: "es_ES",
  ja: "ja_JP",
};

export function pageMetadata(
  locale: Locale,
  path: string,
  heading: string,
  description: string,
  keywords: string[] = [heading]
): Metadata {
  const title = path === "/" ? heading : `${heading} — OfficialBench`;
  const images = [{ url: "/share.png", width: 1200, height: 630, alt: "OfficialBench" }];
  return {
    title,
    description,
    keywords: ["OfficialBench", ...keywords],
    alternates: buildLocaleAlternates(path, locale),
    openGraph: {
      type: "website",
      siteName: "OfficialBench",
      url: pageUrl(path, locale),
      locale: ogLocale[locale],
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => ogLocale[l]),
      title,
      description,
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
