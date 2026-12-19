import { BenchmarkGuide } from "@/components/home/benchmark-guide";
import { WebsiteData } from "@/components/structured-data";
import { pageMetadata } from "@/server/seo";
import React, { Suspense } from "react";
import type { Metadata } from "next";
import { HomeExperience } from "@/components/home/home-experience";
import { getDictionary, normalizeLocale } from "@/i18n";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { siteTitle, siteDescription, keywords } = dict.meta;
  return pageMetadata(locale, "/", siteTitle, siteDescription, keywords.split(", "));
}

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1400px] px-4 py-12 text-xs font-mono text-muted-foreground">
          {dict.common.loadingOfficialBench}
        </div>
      }
    >
      <WebsiteData locale={locale} />
      <HomeExperience />
      <BenchmarkGuide locale={locale} />
    </Suspense>
  );
}
