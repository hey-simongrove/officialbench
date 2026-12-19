import { pageMetadata } from "@/server/seo";
import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Database,
  Globe,
  Scale,
  Send,
  ShieldCheck,
  Table2,
} from "lucide-react";
import { readPageSnapshot } from "@/server/currency";
import { Card } from "@ob/ui/card";
import { Badge } from "@ob/ui/badge";
import { Button } from "@ob/ui/button";
import { cn } from "@ob/contracts/utils";
import {
  fmt,
  getDictionary,
  localizeHref,
  normalizeLocale,
} from "@/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  return pageMetadata(locale, "/methodology", dict.meta.methodology, dict.methodology.lead);
}

function cacheToneClass(tone: string): string {
  switch (tone) {
    case "emerald":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "amber":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "indigo":
      return "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
    default:
      return "border-border bg-secondary text-muted-foreground";
  }
}

export default async function MethodologyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = normalizeLocale(rawLocale);
  const dict = getDictionary(locale);
  const m = dict.methodology;
  const { snapshot } = await readPageSnapshot();

  return (
    <div className="mx-auto max-w-[1120px] px-4 sm:px-6 lg:px-8 py-10 space-y-10">
      {/* Header & Spec Summary */}
      <header className="space-y-6 border-b border-border pb-8">
        <div className="space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {m.eyebrow}
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
            {m.title}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {m.lead}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {snapshot
              ? fmt(m.activeMeta, {
                  region: snapshot.region,
                  asOf: snapshot.asOf.replace("T", " ").slice(0, 16),
                })
              : m.noSnapshotMeta}
          </p>
        </div>

        {/* 4 Key Parameters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {m.kpiSpecs.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-border bg-card p-4 space-y-1"
            >
              <div className="font-mono text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {kpi.value}
              </div>
              <div className="text-xs font-medium text-foreground">
                {kpi.label}
              </div>
              <div className="text-[11px] leading-snug text-muted-foreground">
                {kpi.note}
              </div>
            </div>
          ))}
        </div>

        {/* Section Quick TOC */}
        <nav aria-label="Sections" className="flex flex-wrap gap-1.5">
          {m.toc.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="rounded-full border border-border/80 bg-secondary/40 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-indigo-500/40 hover:text-foreground"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      {/* Module 1: Automated Probe Matrix & Schedule */}
      <section id="schedule" className="scroll-mt-20 space-y-4">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{m.sec1Title}</span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.sec1Intro}
          </p>
        </div>

        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium whitespace-nowrap">
                  {m.sec1Cols.track}
                </th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">
                  {m.sec1Cols.scenario}
                </th>
                <th className="px-4 py-3 font-medium">{m.sec1Cols.cadence}</th>
                <th className="px-4 py-3 font-medium">{m.sec1Cols.output}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {m.sec1Rows.map((row) => (
                <tr key={row.scenario} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="inline-flex rounded-md border border-border bg-secondary/60 px-2 py-0.5 text-[11px] font-medium text-foreground">
                      {row.track}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground whitespace-nowrap">
                    {row.scenario}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground leading-relaxed">
                    {row.cadence}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground leading-relaxed">
                    {row.output}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      {/* Module 2: Mathematical Scoring Models, Weights & Eligibility Gates */}
      <section id="scoring" className="scroll-mt-20 space-y-4">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Calculator className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{m.sec2Title}</span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.sec2Intro}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {m.formulas.map((f) => (
            <Card key={f.name} className="p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-foreground">
                  {f.name}
                </h3>
                <pre className="overflow-x-auto rounded-lg border border-border/70 bg-muted/50 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                  {f.formula}
                </pre>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {f.desc}
              </p>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 6-Dimension Composite Score Weights */}
          <Card className="p-5 space-y-3.5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">
                {m.weightsTitle}
              </h3>
              <p className="text-xs text-muted-foreground">{m.weightsNote}</p>
            </div>
            <div className="space-y-2.5">
              {m.weights.map((w) => (
                <div key={w.label} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      {w.label}
                    </span>
                    <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {w.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-indigo-500/85"
                      style={{ width: `${Math.min(100, w.pct * 3)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {w.detail}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* 7-Day Latency Eligibility Gates */}
          <Card className="p-5 space-y-3.5 flex flex-col justify-between">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                {m.gatesTitle}
              </h3>
              <ul className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                {m.gates.map((gate) => (
                  <li key={gate} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{gate}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/40 px-3.5 py-2.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              168h Window · ≥126 Slots · ≥6 Days · P50 ≥84 · P95 ≥120
            </div>
          </Card>
        </div>
      </section>

      {/* Module 3: Prompt Caching Paired Protocol */}
      <section id="caching" className="scroll-mt-20 space-y-4">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{m.sec3Title}</span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.sec3Intro}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {m.cacheSteps.map((s) => (
            <Card key={s.step} className="p-4 space-y-1.5">
              <div className="font-mono text-[10px] font-semibold tracking-wider text-indigo-600 dark:text-indigo-400">
                {s.step}
              </div>
              <h3 className="text-xs font-semibold text-foreground">
                {s.title}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {s.desc}
              </p>
            </Card>
          ))}
        </div>

        <Card id="billing" className="p-5 scroll-mt-20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {m.cacheStatuses.map((st) => (
              <div key={st.label} className="space-y-1.5">
                <span
                  className={cn(
                    "inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium",
                    cacheToneClass(st.tone)
                  )}
                >
                  {st.label}
                </span>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {st.desc}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </section>

      {/* Module 4: Missing-Data Contract & Error Isolation */}
      <section id="contract" className="scroll-mt-20 space-y-4">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{m.sec4Title}</span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.sec4Intro}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {m.contracts.map((item) => (
            <Card key={item.title} className="p-5 space-y-1.5">
              <h3 className="text-sm font-semibold text-foreground">
                {item.title}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {item.desc}
              </p>
            </Card>
          ))}
        </div>
      </section>

      {/* Module 5: Official Direct Baselines & External Data Sources */}
      <section id="official" className="scroll-mt-20 space-y-4">
        <div className="space-y-1.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{m.sec5Title}</span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {m.sec5Intro}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {m.sources.map((src) => (
            <Card key={src.name} className="p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {src.name}
                </h3>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {src.stale}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {src.scope}
              </p>
            </Card>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">
          {m.attributionPrefix}{" "}
          <a
            href="https://llmstatus.net"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            llmstatus.net
          </a>
          {m.attributionSuffix}
        </p>
      </section>

      {/* Module 6: Independence & Open Verification */}
      <section id="governance" className="scroll-mt-20">
        <Card className="p-6 space-y-4 border-indigo-500/20 bg-indigo-500/[0.03]">
          <div className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Scale className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2>{m.sec6Title}</h2>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            {m.sec6Items.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Button asChild size="sm" variant="baseline" className="h-8 text-xs">
              <Link href={localizeHref("/submit?tab=feedback", locale)}>
                <Send className="h-3.5 w-3.5 mr-1.5" />
                {m.ctaSubmit}
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 text-xs">
              <Link href={localizeHref("/matrix", locale)}>
                <Table2 className="h-3.5 w-3.5 mr-1.5" />
                {m.ctaMatrix}
                <ArrowRight className="h-3 w-3 ml-1" />
              </Link>
            </Button>
          </div>
        </Card>
      </section>
    </div>
  );
}
