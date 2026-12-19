import { pageMetadata } from "@/server/seo";
import { turnstileSiteKey } from "@/server/turnstile";
import React, { Suspense } from "react";
import type { Metadata } from "next";
import { SubmitClient } from "@/components/submit/submit-client";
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
  return pageMetadata(locale, "/submit", dict.meta.submit, dict.submit.subtitle);
}

export default async function SubmitPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const dict = getDictionary(normalizeLocale(rawLocale));

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[900px] px-4 py-12 text-xs font-mono text-muted-foreground">
          {dict.common.loading}
        </div>
      }
    >
      <SubmitClient siteKey={turnstileSiteKey} />
    </Suspense>
  );
}
