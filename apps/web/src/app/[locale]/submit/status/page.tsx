import { SubmissionProgress } from "@/components/submit/submission-progress";
import { getDictionary, normalizeLocale } from "@/i18n";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { submit } = getDictionary(normalizeLocale((await params).locale));
  return {
    title: submit.lookup + " — OfficialBench",
    robots: { index: false, follow: false },
    referrer: "no-referrer" as const,
  };
}
export default function StatusPage() {
  return <SubmissionProgress />;
}
