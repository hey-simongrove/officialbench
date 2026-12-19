import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import { ProvidersDirectoryClient } from "@/components/provider/providers-directory-client";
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
  return pageMetadata(locale, "/providers", dict.meta.providers, dict.providersPage.subtitle);
}

export default function ProvidersDirectoryPage() {
  return <ProvidersDirectoryClient />;
}
