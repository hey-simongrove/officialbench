import { notFound, permanentRedirect } from "next/navigation";
import { loadModelsPageBundle } from "@/server/model-profiles";
import { buildModelDetailHref } from "@/components/models/model-helpers";
import { localizeHref, normalizeLocale } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function ModelLegacyIdRedirectPage({
  params,
}: {
  params: Promise<{ locale: string; vendor: string }>;
}) {
  const { locale: rawLocale, vendor } = await params;
  const locale = normalizeLocale(rawLocale);
  const { snapshot, profiles } = await loadModelsPageBundle();

  const model = snapshot?.models.find((m) => m.id === vendor);
  if (!model) {
    notFound();
  }

  permanentRedirect(localizeHref(buildModelDetailHref(model, profiles[model.id]), locale));
}
