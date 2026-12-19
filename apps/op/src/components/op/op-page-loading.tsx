"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { Card } from "@ob/ui/card";
import { OpShell } from "./op-shell";

export function OpPageLoading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <OpShell title={title} subtitle={subtitle}>
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
          <span>正在加载数据...</span>
        </div>

        <div className="space-y-2.5 animate-pulse">
          <div className="h-9 rounded-md bg-muted/70" />
          <div className="h-14 rounded-md bg-muted/50" />
          <div className="h-14 rounded-md bg-muted/50" />
          <div className="h-14 rounded-md bg-muted/40" />
        </div>
      </Card>
    </OpShell>
  );
}
