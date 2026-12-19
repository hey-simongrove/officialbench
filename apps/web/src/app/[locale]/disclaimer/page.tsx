import { pageMetadata } from "@/server/seo";
import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, localizeHref, normalizeLocale } from "@/i18n";

type PageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const locale = normalizeLocale((await params).locale);
  const { nav, disclaimer } = getDictionary(locale);
  return pageMetadata(locale, "/disclaimer", nav.intakeRules, disclaimer.intro);
}

export default async function DisclaimerPage({ params }: PageProps) {
  const locale = normalizeLocale((await params).locale);
  const { nav, disclaimer } = getDictionary(locale);
  const links = [
    { href: "/methodology", label: nav.methodologyLink },
    { href: "/submit?tab=feedback", label: nav.reportFeedback },
    { href: "/submit", label: nav.nominateStation },
  ];

  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
      <header className="space-y-3 border-b border-border pb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{nav.intakeRules}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{disclaimer.intro}</p>
      </header>

      <div className="divide-y divide-border">
        {disclaimer.sections.map(({ title, body }) => (
          <section key={title} className="space-y-2 py-5">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
          </section>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 border-t border-border pt-5">
        {links.map(({ href, label }) => (
          <Link
            key={href}
            href={localizeHref(href, locale)}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-secondary dark:text-indigo-300"
          >
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}
