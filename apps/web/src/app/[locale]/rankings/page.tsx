import { permanentRedirect } from "next/navigation";
import { localizeHref, normalizeLocale } from "@/i18n";

export default async function RankingsIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  permanentRedirect(localizeHref("/rankings/fidelity", normalizeLocale(locale)));
}
