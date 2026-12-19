import { pageMetadata } from "@/server/seo";
import React, { Suspense } from "react";
import type { Metadata } from "next";
import { MatrixClient } from "@/components/matrix/matrix-client";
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
  return pageMetadata(locale, "/matrix", dict.meta.matrix, dict.matrix.subtitle);
}

export default async function MatrixPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const dict = getDictionary(normalizeLocale(rawLocale));

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1400px] px-4 py-12 text-xs font-mono text-muted-foreground">
          {dict.common.loadingMatrix}
        </div>
      }
    >
      <MatrixClient />
    </Suspense>
  );
}
