import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@ob/ui/card";
import { Button } from "@ob/ui/button";
import { loadModelsPageBundle } from "@/server/model-profiles";
import { buildModelCompareHref } from "@/components/models/model-helpers";
import { getDictionary, localizeHref, normalizeLocale } from "@/i18n";

export const dynamic = "force-dynamic";

export const metadata = { robots: { index: false } };

export default async function ModelsCompareRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ a?: string; b?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const { a, b } = await searchParams;
  const { snapshot, profiles } = await loadModelsPageBundle();

  if (!snapshot || snapshot.models.length < 2) {
    return (
      <div className="mx-auto max-w-[960px] px-4 py-12">
        <Card className="p-8 text-center space-y-3 text-xs text-muted-foreground">
          <p>{dict.modelCompare.needTwoModels}</p>
          <Button asChild size="sm" variant="outline">
            <Link href={localizeHref("/models", locale)}>
              {dict.common.backModels}
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const models = snapshot.models;
  const byId = new Map(models.map((m) => [m.id, m]));

  const modelA = (a && byId.get(a)) || models[0];

  const modelB =
    (b && b !== modelA.id && byId.get(b)) ||
    models.find((m) => m.id !== modelA.id && m.vendor !== modelA.vendor) ||
    models.find((m) => m.id !== modelA.id) ||
    models[0];

  redirect(
    localizeHref(
      buildModelCompareHref(
        modelA,
        profiles[modelA.id],
        modelB,
        profiles[modelB.id]
      ),
      locale
    )
  );
}
