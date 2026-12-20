"use client";

import React from "react";
import { CheckCircle2, AlertTriangle, XCircle, MinusCircle } from "lucide-react";
import { type CapabilityStatus as PublicCapabilityStatus } from "@ob/contracts/public";
import { Badge } from "@ob/ui/badge";
import { cn } from "@ob/contracts/utils";
import { useI18n } from "@/components/i18n/i18n-provider";
import { formatCapabilityStatusL } from "@/i18n/format";

export function CapabilityStatusIcon({
  status,
  className,
}: {
  status: PublicCapabilityStatus;
  className?: string;
}) {
  if (status === "verified") {
    return (
      <CheckCircle2
        className={cn(
          "h-4 w-4 text-emerald-600 dark:text-emerald-400",
          className
        )}
      />
    );
  }
  if (status === "partial") {
    return (
      <AlertTriangle
        className={cn(
          "h-4 w-4 text-amber-500 dark:text-amber-400",
          className
        )}
      />
    );
  }
  if (status === "unmeasured" || status === "inconclusive" || status === "miss") {
    return (
      <MinusCircle
        className={cn(
          "h-4 w-4 text-slate-300 dark:text-slate-600",
          className
        )}
      />
    );
  }
  return (
    <XCircle
      className={cn(
        "h-4 w-4 text-red-500/80 dark:text-red-400/80",
        className
      )}
    />
  );
}

export function CapabilityStatusBadge({
  status,
  note,
}: {
  status: PublicCapabilityStatus;
  note?: string;
}) {
  const { dict } = useI18n();
  const variant =
    status === "verified"
      ? "baseline"
      : status === "partial"
        ? "warning"
        : status === "unsupported"
          ? "danger"
          : "outline";

  return (
    <Badge variant={variant} title={note} className="text-[11px] font-normal">
      {formatCapabilityStatusL(status, dict)}
    </Badge>
  );
}
