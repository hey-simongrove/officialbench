"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  Search,
  Server,
  Cpu,
  ArrowRight,
  GitCompare,
  Table2,
  BookOpen,
  Send,
  Sparkles,
  Compass,
  ShieldCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@ob/ui/dialog";
import { Badge } from "@ob/ui/badge";
import { useSnapshot } from "@/components/snapshot-provider";
import { OFFICIAL_DIRECT_SLUG } from "@ob/contracts/public";
import { formatPublicStationName } from "@/components/home/home-snapshot-helpers";
import { useI18n } from "@/components/i18n/i18n-provider";
import { fmt } from "@/i18n";
import { formatChannelLabelL } from "@/i18n/format";

interface CommandSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandSearch({ open, onOpenChange }: CommandSearchProps) {
  const router = useRouter();
  const snapshot = useSnapshot();
  const { locale, dict, lp } = useI18n();
  const t = dict.search;
  const [query, setQuery] = useState("");

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [open, onOpenChange]);

  const navigate = (href: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(lp(href));
  };

  const stations = snapshot?.stations ?? [];
  const models = snapshot?.models ?? [];
  const hasOfficialModels = models.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-w-xl p-0 overflow-hidden gap-0 border-border bg-popover"
      >
        <DialogTitle className="sr-only">{t.dialogTitle}</DialogTitle>
        <Command className="flex h-full w-full flex-col overflow-hidden bg-transparent">
          <div className="flex items-center border-b border-border px-3.5">
            <Search className="mr-2.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder={t.inputPlaceholder}
              className="flex h-11 w-full bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden sm:inline-flex h-5 items-center rounded border border-border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>
          <Command.List className="max-h-[380px] overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-xs text-muted-foreground">
              {fmt(t.empty, { query })}
            </Command.Empty>

            <Command.Group
              heading={fmt(t.stationsGroup, { count: stations.length })}
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {hasOfficialModels && (
                <Command.Item
                  value={`official-direct ${t.officialTitle} ${t.officialBadge}`}
                  onSelect={() => navigate(`/providers/${OFFICIAL_DIRECT_SLUG}`)}
                  className="flex items-center justify-between rounded-md px-2.5 py-2 text-sm cursor-pointer aria-selected:bg-accent aria-selected:text-accent-foreground"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    <span className="font-medium truncate">
                      {t.officialTitle}
                    </span>
                    <span className="text-xs text-muted-foreground truncate hidden sm:inline">
                      {t.officialDesc}
                    </span>
                  </div>
                  <Badge variant="baseline" className="text-[10px]">
                    {t.officialBadge}
                  </Badge>
                </Command.Item>
              )}

              {stations.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  {snapshot ? dict.common.noStations : dict.common.noData}
                </div>
              ) : (
                stations.map((s) => {
                  const displayName = formatPublicStationName(s);
                  const chLabel = formatChannelLabelL(s, locale, dict);
                  return (
                    <Command.Item
                      key={s.slug}
                      value={`${displayName} ${s.slug} ${chLabel}`}
                      onSelect={() => navigate(`/providers/${s.slug}`)}
                      className="flex items-center justify-between rounded-md px-2.5 py-2 text-sm cursor-pointer aria-selected:bg-accent aria-selected:text-accent-foreground"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Server className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium truncate">
                          {displayName}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground truncate hidden sm:inline">
                          {s.slug}
                        </span>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">
                        {chLabel}
                      </Badge>
                    </Command.Item>
                  );
                })
              )}
            </Command.Group>

            {models.length > 0 && (
              <Command.Group
                heading={fmt(t.modelsGroup, { count: models.length })}
                className="mt-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {models.map((m) => (
                  <Command.Item
                    key={m.id}
                    value={`${m.displayName} ${m.shortName} ${m.vendor} ${m.id}`}
                    onSelect={() =>
                      navigate(`/models/${encodeURIComponent(m.id)}`)
                    }
                    className="flex items-center justify-between rounded-md px-2.5 py-2 text-sm cursor-pointer aria-selected:bg-accent aria-selected:text-accent-foreground"
                  >
                    <div className="flex items-center gap-2.5">
                      <Cpu className="h-3.5 w-3.5 text-indigo-500" />
                      <span className="font-medium">{m.displayName}</span>
                      <span className="text-xs text-muted-foreground">
                        {m.vendor}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {m.id}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group
              heading={t.sectionsGroup}
              className="mt-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {[
                { label: t.sectionScatter, href: "/#scatter", icon: Compass },
                { label: t.sectionScenarios, href: "/#scenarios", icon: Compass },
                { label: t.sectionModels, href: "/models", icon: Sparkles },
                {
                  label: t.sectionCompare,
                  href: "/models/compare",
                  icon: GitCompare,
                },
                { label: t.sectionMatrix, href: "/matrix", icon: Table2 },
                {
                  label: t.sectionMethodology,
                  href: "/methodology",
                  icon: BookOpen,
                },
                { label: t.sectionSubmit, href: "/submit", icon: Send },
              ].map((item) => (
                <Command.Item
                  key={item.href}
                  value={item.label}
                  onSelect={() => navigate(item.href)}
                  className="flex items-center justify-between rounded-md px-2.5 py-2 text-sm cursor-pointer aria-selected:bg-accent aria-selected:text-accent-foreground"
                >
                  <div className="flex items-center gap-2.5">
                    <item.icon className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{item.label}</span>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
          <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3.5 py-2 text-[11px] text-muted-foreground">
            <span>{t.footerHint}</span>
            <span className="font-mono">
              {snapshot
                ? `Snapshot ${snapshot.snapshotId.slice(0, 8)}`
                : t.snapshotNone}
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
