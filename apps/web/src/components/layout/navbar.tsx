"use client";

import React, { useState, useEffect, useMemo } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Activity,
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  Flag,
  LayoutGrid,
  Menu,
  Moon,
  Scale,
  ScatterChart,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@ob/ui/button";
import { CommandSearch } from "@/components/layout/command-search";
import { OfficialBenchMark } from "@/components/brand/officialbench-mark";
import { VendorLogo } from "@/components/brand/vendor-logo";
import { useSnapshot } from "@/components/snapshot-provider";
import { getHomeUptimeWindowDays } from "@/components/home/home-snapshot-helpers";
import type { NavModelEntry } from "@/server/model-profiles";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { fmt, stripLocalePrefix } from "@/i18n";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { cn } from "@ob/contracts/utils";

type NavGroupId = "leaderboard" | "models" | "stations" | "evaluation";

interface NavMenuItem {
  href: string;
  title: string;
  desc: string;
  badge?: string;
  monoDesc?: boolean;
  largeIcon?: boolean;
  icon: React.ReactNode;
  iconClassName?: string;
}

interface NavMenuColumn {
  heading?: string;
  items: NavMenuItem[];
}

interface NavMenuGroup {
  id: NavGroupId;
  href: string;
  label: string;
  columns: NavMenuColumn[];
}

export function Navbar({ models = [] }: { models?: NavModelEntry[] }) {
  const rawPathname = usePathname();
  const { pathname } = stripLocalePrefix(rawPathname || "/");
  const snapshot = useSnapshot();
  const { dict } = useI18n();
  const t = dict.nav;
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<NavGroupId | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpenMenu(null);
    setMobileMenuOpen(false);
  }, [rawPathname]);

  const navGroups = useMemo<NavMenuGroup[]>(() => {
    const uptimeDays = getHomeUptimeWindowDays(snapshot);

    const modelItems: NavMenuItem[] = models.map((m) => {
      const intel = m.intelligenceIndex;
      const badge =
        intel !== null && Number.isFinite(intel)
          ? fmt(t.modelIntelScore, {
              score: Number.isInteger(intel) ? String(intel) : intel.toFixed(1),
            })
          : undefined;
      return {
        href: m.href,
        title: m.displayName,
        desc: m.createdAt ? m.createdAt.slice(0, 10) : m.vendor,
        badge,
        monoDesc: Boolean(m.createdAt),
        largeIcon: true,
        icon: <VendorLogo vendor={m.vendor} />,
      };
    });

    return [
      {
        id: "leaderboard",
        href: "/",
        label: t.leaderboard,
        columns: [
          {
            heading: t.groupSubRankings,
            items: [
              {
                href: "/rankings/fidelity",
                title: t.rankFidelity,
                desc: t.rankFidelityDesc,
                icon: <ShieldCheck className="h-4 w-4" />,
              },
              {
                href: "/rankings/ttft",
                title: t.rankTtft,
                desc: t.rankTtftDesc,
                icon: <Zap className="h-4 w-4" />,
              },
              {
                href: "/rankings/uptime",
                title: t.rankUptime,
                desc: fmt(t.rankUptimeDesc, { days: uptimeDays }),
                icon: <Activity className="h-4 w-4" />,
              },
              {
                href: "/rankings/price",
                title: t.rankPrice,
                desc: t.rankPriceDesc,
                icon: <Wallet className="h-4 w-4" />,
              },
            ],
          },
          {
            heading: t.groupViews,
            items: [
              {
                href: "/#scatter",
                title: t.viewScatter,
                desc: t.viewScatterDesc,
                icon: <ScatterChart className="h-4 w-4" />,
              },
              {
                href: "/#scenarios",
                title: t.viewScenarios,
                desc: t.viewScenariosDesc,
                icon: <BarChart3 className="h-4 w-4" />,
              },
              {
                href: "/rankings/overall",
                title: t.rankOverall,
                desc: t.rankOverallDesc,
                icon: <Award className="h-4 w-4" />,
              },
            ],
          },
        ],
      },
      {
        id: "models",
        href: "/models",
        label: t.models,
        columns: [
          {
            heading: t.groupFlagshipModels,
            items:
              modelItems.length > 0
                ? modelItems
                : [
                    {
                      href: "/models",
                      title: t.modelCatalog,
                      desc: t.modelCatalogDesc,
                      icon: <LayoutGrid className="h-4 w-4" />,
                    },
                  ],
          },
          {
            heading: t.groupModelTools,
            items: [
              {
                href: "/models",
                title: t.modelCatalog,
                desc: t.modelCatalogDesc,
                icon: <LayoutGrid className="h-4 w-4" />,
              },
              {
                href: "/models/compare",
                title: t.modelCompare,
                desc: t.modelCompareDesc,
                icon: <ArrowLeftRight className="h-4 w-4" />,
              },
              {
                href: "/degradation",
                title: t.modelDegradation,
                desc: t.modelDegradationDesc,
                icon: <Activity className="h-4 w-4" />,
              },
            ],
          },
        ],
      },
      {
        id: "stations",
        href: "/providers",
        label: t.stations,
        columns: [
          {
            heading: t.groupBrowseStations,
            items: [
              {
                href: "/providers",
                title: t.allStations,
                desc: t.allStationsDesc,
                icon: <Building2 className="h-4 w-4" />,
              },
              {
                href: "/#leaderboard",
                title: t.filterStations,
                desc: t.filterStationsDesc,
                icon: <SlidersHorizontal className="h-4 w-4" />,
              },
              {
                href: `/providers/${OFFICIAL_DIRECT_SLUG}`,
                title: t.officialBaseline,
                desc: t.officialBaselineDesc,
                icon: <ShieldCheck className="h-4 w-4" />,
                iconClassName: "text-indigo-600 dark:text-indigo-400",
              },
            ],
          },
          {
            heading: t.groupStationOwners,
            items: [
              {
                href: "/submit",
                title: t.nominateStation,
                desc: t.nominateStationDesc,
                icon: <Send className="h-4 w-4" />,
              },
              {
                href: "/submit?tab=feedback",
                title: t.reportFeedback,
                desc: t.reportFeedbackDesc,
                icon: <Flag className="h-4 w-4" />,
              },
            ],
          },
        ],
      },
      {
        id: "evaluation",
        href: "/methodology",
        label: t.evaluation,
        columns: [
          {
            items: [
              {
                href: "/matrix",
                title: t.matrixFull,
                desc: t.matrixFullDesc,
                icon: <Table2 className="h-4 w-4" />,
              },
              {
                href: "/methodology",
                title: t.methodologyLink,
                desc: t.methodologyLinkDesc,
                icon: <BookOpen className="h-4 w-4" />,
              },
              {
                href: "/disclaimer",
                title: t.intakeRules,
                desc: t.intakeRulesDesc,
                icon: <Scale className="h-4 w-4" />,
              },
            ],
          },
        ],
      },
    ];
  }, [snapshot, models, t]);

  const isActive = (id: NavGroupId) => {
    if (id === "leaderboard") {
      return pathname === "/" || pathname.startsWith("/rankings");
    }
    if (id === "models") {
      return (
        pathname.startsWith("/models") ||
        pathname.startsWith("/compare/") ||
        pathname.startsWith("/degradation")
      );
    }
    if (id === "stations") {
      return pathname.startsWith("/providers") || pathname.startsWith("/submit");
    }
    return pathname.startsWith("/matrix") || pathname.startsWith("/methodology") || pathname === "/disclaimer";
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="flex h-13 w-full items-center justify-between px-3 sm:gap-4 sm:px-6 lg:px-8">
          {/* Far Left: Clean Geometric O+B Logo Mark + Brand Name */}
          <LocaleLink
            href="/"
            className="flex items-center gap-1.5 sm:gap-2.5 group focus:outline-none shrink-0"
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

          {/* Wide open center whitespace */}
          <div className="flex-1" />

          {/* Far Right: Search + Mega-Menu Nav Links + Language + Currency + Theme + Submit */}
          <div className="flex items-center gap-1.5 max-[350px]:gap-0 sm:gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-8 items-center justify-between gap-2 rounded-lg border border-border/70 bg-card/80 px-2.5 text-xs text-muted-foreground transition-colors hover:border-input hover:text-foreground cursor-pointer sm:w-44"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Search className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span className="hidden sm:inline truncate">
                  {t.searchPlaceholder}
                </span>
              </span>
              <kbd className="hidden sm:inline-flex h-4 items-center rounded border border-border/80 bg-muted/70 px-1 font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>

            <nav className="hidden lg:flex items-center gap-0.5 ml-1">
              {navGroups.map((group) => {
                const active = isActive(group.id);
                const isOpen = openMenu === group.id;
                return (
                  <div
                    key={group.id}
                    className="relative"
                    onMouseEnter={() => setOpenMenu(group.id)}
                    onMouseLeave={() => setOpenMenu(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setOpenMenu(null);
                    }}
                  >
                    <LocaleLink
                      href={group.href}
                      onFocus={() => setOpenMenu(group.id)}
                      onClick={() => setOpenMenu(null)}
                      aria-expanded={isOpen}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] transition-colors",
                        isOpen
                          ? "bg-secondary/80 font-medium text-foreground"
                          : active
                            ? "font-medium text-foreground hover:bg-secondary/60"
                            : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                      )}
                    >
                      <span>{group.label}</span>
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 opacity-60 transition-transform duration-150 motion-reduce:transition-none",
                          isOpen && "rotate-180 opacity-90"
                        )}
                      />
                    </LocaleLink>

                    <div
                      className={cn(
                        "absolute right-0 top-full pt-2 z-50 transition-[opacity,transform,visibility] duration-150",
                        isOpen
                          ? "pointer-events-auto visible opacity-100 translate-y-0"
                          : "pointer-events-none invisible opacity-0 -translate-y-1"
                      )}
                    >
                      <div
                        className={cn(
                          "rounded-2xl border border-border/80 bg-popover shadow-xl",
                          group.columns.length === 1
                            ? "w-[288px] p-2.5"
                            : "w-[516px] p-4"
                        )}
                      >
                        <div
                          className={cn(
                            "grid",
                            group.columns.length === 1
                              ? "grid-cols-1"
                              : "grid-cols-2 gap-x-4"
                          )}
                        >
                          {group.columns.map((col, colIdx) => (
                            <div key={col.heading ?? colIdx} className="min-w-0">
                              {col.heading && (
                                <div className="px-2.5 pb-2 text-[11px] font-medium text-muted-foreground">
                                  {col.heading}
                                </div>
                              )}
                              <div className="space-y-0.5">
                                {col.items.map((item) => (
                                  <LocaleLink
                                    key={`${colIdx}-${item.href}-${item.title}`}
                                    href={item.href}
                                    onClick={() => setOpenMenu(null)}
                                    className="group/item flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-secondary/70"
                                  >
                                    <span
                                      className={cn(
                                        "flex shrink-0 items-center justify-center rounded-lg border border-border/40 bg-secondary/70 text-muted-foreground transition-colors group-hover/item:bg-background group-hover/item:text-foreground",
                                        item.largeIcon ? "h-9 w-9" : "h-8 w-8",
                                        item.iconClassName
                                      )}
                                    >
                                      {item.icon}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
                                        {item.title}
                                      </span>
                                      <span className="mt-1 flex items-center gap-1.5 min-w-0">
                                        {item.badge && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-indigo-500/20 bg-indigo-500/[0.08] px-1.5 py-[1px] font-mono text-[10px] font-medium leading-4 text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-indigo-300 tabular-nums">
                                            <Sparkles className="h-2.5 w-2.5 text-amber-500 shrink-0" />
                                            {item.badge}
                                          </span>
                                        )}
                                        <span
                                          className={cn(
                                            "truncate text-[11px] leading-snug text-muted-foreground",
                                            item.monoDesc &&
                                              "font-mono tabular-nums text-muted-foreground/85"
                                          )}
                                        >
                                          {item.desc}
                                        </span>
                                      </span>
                                    </span>
                                  </LocaleLink>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </nav>

            <LanguageSwitcher />

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={t.themeAria}
            >
              {mounted && theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </Button>

            <LocaleLink
              href="/submit"
              className={cn(
                "hidden sm:inline-flex items-center rounded-full px-3 py-1.5 text-[13px] transition-colors",
                pathname === "/submit"
                  ? "font-medium text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              )}
            >
              {t.submit}
            </LocaleLink>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 lg:hidden"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={t.menuAria}
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        {/* Mobile dropdown */}
        {mobileMenuOpen && (
          <div className="lg:hidden max-h-[calc(100vh-3.5rem)] overflow-y-auto border-t border-border bg-card px-4 sm:px-6 py-3 space-y-3">
            {navGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                <LocaleLink
                  href={group.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "block rounded-md px-2.5 py-1.5 text-sm font-medium",
                    isActive(group.id)
                      ? "bg-secondary text-foreground"
                      : "text-foreground/90 hover:bg-secondary/60"
                  )}
                >
                  {group.label}
                </LocaleLink>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pl-2">
                  {group.columns
                    .flatMap((c) => c.items)
                    .map((item) => (
                      <LocaleLink
                        key={`m-${group.id}-${item.href}-${item.title}`}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                      >
                        <span
                          className={cn(
                            "shrink-0 opacity-75",
                            item.iconClassName
                          )}
                        >
                          {item.icon}
                        </span>
                        <span className="truncate">{item.title}</span>
                      </LocaleLink>
                    ))}
                </div>
              </div>
            ))}
            <div className="pt-2 border-t border-border space-y-2">
              <div className="px-2.5 text-xs font-medium text-muted-foreground">
                {t.languageSection}
              </div>
              <div className="px-2.5">
                <LanguageSwitcher compact />
              </div>
            </div>
            <div className="pt-2 border-t border-border">
              <LocaleLink
                href="/submit"
                onClick={() => setMobileMenuOpen(false)}
                className="block rounded-md px-2.5 py-2 text-sm font-medium text-indigo-600 dark:text-indigo-400"
              >
                {t.submitMobile}
              </LocaleLink>
            </div>
          </div>
        )}
      </header>

      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}
