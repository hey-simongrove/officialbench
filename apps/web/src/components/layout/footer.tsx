"use client";

import React from "react";
import { ArrowUpRight, Mail, ShieldCheck } from "lucide-react";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { OfficialBenchMark } from "@/components/brand/officialbench-mark";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";

const CONTACT_EMAIL = "heysimongrove@gmail.com";

interface FooterLinkItem {
  href: string;
  label: string;
  accent?: boolean;
}

export function Footer() {
  const { dict } = useI18n();
  const t = dict.footer;
  const nav = dict.nav;

  const linkColumns: Array<{ title: string; links: FooterLinkItem[] }> = [
    {
      title: nav.leaderboard,
      links: [
        { href: "/rankings/fidelity", label: nav.rankFidelity },
        { href: "/rankings/ttft", label: nav.rankTtft },
        { href: "/rankings/uptime", label: nav.rankUptime },
        { href: "/rankings/price", label: nav.rankPrice },
        { href: "/rankings/overall", label: nav.rankOverall },
      ],
    },
    {
      title: t.colModelsViews,
      links: [
        { href: "/models", label: nav.modelCatalog },
        { href: "/models/compare", label: nav.modelCompare },
        { href: "/degradation", label: nav.modelDegradation },
        { href: "/#scatter", label: nav.viewScatter },
        { href: "/#scenarios", label: nav.viewScenarios },
      ],
    },
    {
      title: nav.stations,
      links: [
        { href: "/providers", label: nav.allStations },
        { href: "/#leaderboard", label: nav.filterStations },
        {
          href: `/providers/${OFFICIAL_DIRECT_SLUG}`,
          label: nav.officialBaseline,
        },
        { href: "/submit", label: t.operatorJoin, accent: true },
      ],
    },
    {
      title: nav.evaluation,
      links: [
        { href: "/matrix", label: nav.matrixFull },
        { href: "/methodology", label: nav.methodologyLink },
        { href: "/disclaimer", label: nav.intakeRules },
        { href: "/submit?tab=feedback", label: nav.reportFeedback },
      ],
    },
  ];

  return (
    <footer className="mt-16 border-t border-border/80 bg-card/50">
      <div className="mx-auto max-w-[1440px] px-5 pt-12 pb-8 sm:px-8">
        {/* Main 12-Col Grid: Brand & Contact + 4 Navigation Columns */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-4">
            <LocaleLink
              href="/"
              className="inline-flex items-center gap-2.5 group focus:outline-none"
            >
              <OfficialBenchMark className="h-[22px] w-[22px] transition-transform duration-200 group-hover:scale-105" />
              <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                OfficialBench
                <ShieldCheck
                  aria-hidden
                  className="size-4 fill-sky-500/10 text-sky-700 dark:text-sky-300"
                />
              </span>
            </LocaleLink>

            <p className="max-w-xs text-[13px] leading-relaxed text-muted-foreground">
              {t.description}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/80 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-indigo-500/40 hover:text-foreground"
              >
                <Mail className="h-3.5 w-3.5 shrink-0 text-indigo-600/80 dark:text-indigo-400/80" />
                <span>{CONTACT_EMAIL}</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-8 grid grid-cols-2 gap-8 sm:grid-cols-4">
            {linkColumns.map((col) => (
              <div key={col.title} className="space-y-3.5">
                <div className="text-xs font-semibold tracking-tight text-foreground">
                  {col.title}
                </div>
                <ul className="space-y-2.5 text-[13px] text-muted-foreground">
                  {col.links.map((link) => (
                    <li key={`${col.title}-${link.href}`}>
                      <LocaleLink
                        href={link.href}
                        className={
                          link.accent
                            ? "group inline-flex items-center gap-1 font-medium text-indigo-600 transition-colors hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                            : "transition-colors hover:text-foreground"
                        }
                      >
                        <span>{link.label}</span>
                        {link.accent && (
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        )}
                      </LocaleLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="mt-10 flex flex-col gap-2 border-t border-border/70 pt-5 text-xs leading-relaxed text-muted-foreground md:flex-row md:justify-between md:gap-6">
          <p className="md:shrink-0">{t.copyright}</p>
          <p className="md:text-right">{t.disclaimer}</p>
        </div>
      </div>
    </footer>
  );
}
