"use client";

import React from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ob/ui/tooltip";
import { cn } from "@ob/contracts/utils";
import { useI18n } from "@/components/i18n/i18n-provider";

export interface UptimeSlot {
  label: string;
  value: number | null;
  sampleCount?: number;
}

interface UptimeBarProps {
  daily?: number[];
  slots?: UptimeSlot[];
  compact?: boolean;
  className?: string;
}

export function UptimeBar({
  daily = [],
  slots,
  compact = true,
  className,
}: UptimeBarProps) {
  const { dict } = useI18n();
  const items: UptimeSlot[] = slots
    ? slots
    : (compact ? daily.slice(-18) : daily).map((val, idx, arr) => ({
        label: `T-${arr.length - idx}d`,
        value: val,
      }));

  const isSlotGrid = Boolean(slots);

  return (
    <div
      className={cn(
        isSlotGrid
          ? "grid w-full gap-[2.5px] sm:gap-[3px]"
          : cn(
              "flex items-center",
              compact ? "gap-[2px] h-4" : "gap-[3px] h-7 w-full"
            ),
        className
      )}
      style={
        isSlotGrid
          ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }
          : undefined
      }
      aria-label={
        isSlotGrid
          ? dict.common.uptime24hBarLabel
          : dict.common.uptimeDailyBarLabel
      }
    >
      {items.map((slot, idx) => {
        const val = slot.value;
        const barColor =
          val === null
            ? "bg-[#E2EFE8] hover:bg-[#CFE4D9] dark:bg-[#0D2B20] dark:hover:bg-[#143D2D]"
            : val >= 99.5
              ? "bg-[#00C875] hover:bg-[#14DC88]"
              : val >= 98.0
                ? "bg-[#F59E0B] hover:bg-[#FBBF24]"
                : "bg-[#FF2B55] hover:bg-[#FF4D6F]";

        return (
          <Tooltip key={idx}>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  "block transition-colors cursor-default",
                  isSlotGrid
                    ? "w-full h-[14px] sm:h-[15px] rounded-[2.5px]"
                    : compact
                      ? "w-[3px] h-3.5 rounded-[1.5px]"
                      : "flex-1 h-full min-w-[4px] rounded-[1.5px]",
                  barColor
                )}
              />
            </TooltipTrigger>
            <TooltipContent side="top" className="font-mono text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{slot.label}</span>
                <span className="font-semibold tabular-nums">
                  {val === null ? dict.common.noSample : `${val.toFixed(2)}%`}
                  {val !== null && slot.sampleCount
                    ? ` (n=${slot.sampleCount})`
                    : ""}
                </span>
              </div>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
