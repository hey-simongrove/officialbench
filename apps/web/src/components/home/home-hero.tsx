"use client";

import React, { useRef } from "react";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { PUBLIC_CAPABILITY_KEYS } from "@ob/contracts/public";
import { useSnapshot } from "@/components/snapshot-provider";
import { formatProbes24h } from "@/components/home/home-snapshot-helpers";
import { MorphingHeadline } from "@/components/home/morphing-headline";
import {
  HeroPointerState,
  MantaStage,
} from "@/components/home/manta-stage";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";

const timeZones = {
  "zh-cn": "Asia/Shanghai",
  "zh-tw": "Asia/Taipei",
  ja: "Asia/Tokyo",
  en: "America/New_York",
  es: "Europe/Madrid",
} as const;

interface HomeHeroProps {
  selectedModel: string;
  children?: React.ReactNode;
}

export function HomeHero({ selectedModel, children }: HomeHeroProps) {
  const snapshot = useSnapshot();
  const { locale, dict } = useI18n();
  const t = dict.hero;
  const sectionRef = useRef<HTMLElement>(null);
  const pointerRef = useRef<HeroPointerState>({ active: false, nx: 0, ny: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = sectionRef.current;
    if (!el || e.pointerType !== "mouse") return;
    const rect = el.getBoundingClientRect();
    pointerRef.current = {
      active: true,
      nx: (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5,
      ny: (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5,
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current = { active: false, nx: 0, ny: 0 };
  };

  const metrics = [
    {
      label: t.metricBaselineLabel,
      value: t.metricBaselineValue,
      unit: t.metricBaselineUnit,
    },
    {
      label: t.metricCapabilitiesLabel,
      value: String(PUBLIC_CAPABILITY_KEYS.length),
      unit: t.metricCapabilitiesUnit,
    },
    {
      label: t.metricProbesLabel,
      value: snapshot ? formatProbes24h(snapshot.stats.probes24h) : "—",
      unit: t.metricProbesUnit,
    },
  ];

  const isLatin = locale === "en" || locale === "es";

  return (
    <section
      ref={sectionRef}
      aria-label={t.ariaLabel}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="hero-water relative isolate w-full overflow-hidden border-b border-border/60"
    >
      <MantaStage
        selectedModel={selectedModel}
        pointerRef={pointerRef}
      />

      {/* Readability veil: the scene keeps flowing behind the copy, only quieter */}
      <div
        aria-hidden="true"
        className="hero-veil pointer-events-none absolute inset-x-0 top-0 z-[4] h-[430px] lg:h-[540px]"
      />

      <div className="pointer-events-none relative z-10 mx-auto flex h-[650px] max-w-[1440px] flex-col px-5 pt-11 sm:px-8 lg:h-[530px] lg:justify-center lg:pt-0">
        <div className="pointer-events-auto max-w-full lg:max-w-[54%]">
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <LocaleLink
              href="/methodology"
              title={dict.nav.methodologyLink}
              className="inline-flex items-center gap-1 rounded-full border border-sky-700/15 bg-sky-500/5 py-1 pl-2.5 pr-1.5 font-medium text-sky-800 transition-colors hover:bg-sky-500/10 dark:border-sky-300/20 dark:text-sky-300"
            >
              <ShieldCheck className="size-3.5 shrink-0 fill-sky-500/10" aria-hidden />
              <span className="text-balance">{t.platformBadge}</span>
              <ChevronRight className="size-3 shrink-0" aria-hidden />
            </LocaleLink>
            {snapshot && (
              <time dateTime={snapshot.asOf} className="text-muted-foreground tabular-nums">
                {t.updated} {new Intl.DateTimeFormat(locale, {
                  month: "2-digit",
                  day: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                  timeZone: timeZones[locale],
                  timeZoneName: "short",
                }).format(new Date(snapshot.asOf))}
              </time>
            )}
          </div>

          <MorphingHeadline
            key={locale}
            headlines={t.headlines}
            stacked={isLatin}
            intervalMs={2400}
            className={
              isLatin
                ? "relative select-none whitespace-nowrap text-[clamp(2rem,8vw,3.4rem)] font-semibold leading-[1.12] tracking-[-0.03em] text-foreground lg:text-[clamp(2.4rem,3.8vw,3.6rem)]"
                : "relative select-none whitespace-nowrap text-[clamp(2rem,9vw,3.5rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-foreground lg:text-[clamp(2.5rem,4vw,3.75rem)]"
            }
          />

          <p className="mt-5 max-w-[32em] text-[17px] leading-[1.65] text-muted-foreground lg:text-[19px]">
            {t.subtitle}
          </p>

          <dl className="mt-8 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-[15px] text-muted-foreground">
            {metrics.map((m) => (
              <div key={m.label}>
                <dt className="sr-only">{m.label}</dt>
                <dd>
                  <span className="font-semibold tabular-nums text-foreground">
                    {m.value}
                  </span>{" "}
                  {m.unit}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {children && <div className="relative z-10">{children}</div>}
    </section>
  );
}
